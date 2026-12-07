import { getDb, normalizeSearchText, replaceOperatorAtomically } from './db.mjs';

const CHUO_AIRPORT_BASE = 'https://www.chuo-bus.co.jp/airport/timetable/';
const OPERATOR_ID = 'chuo_airport';
const OPERATOR_COLOR = '#B91C1C';
const USER_AGENT = 'JPBus-Hokkaido/1.0 (Hokkaido Chuo Bus Airport Reader)';

export const CHUO_AIRPORT_LINES = [
  { n: 34, id: 'toshin', nameJa: '新千歳空港連絡バス 札幌都心線', nameZh: '新千歲機場連絡巴士・札幌都心線（中央）' },
  { n: 35, id: 'toshin_direct', nameJa: '新千歳空港連絡バス 札幌都心直行便', nameZh: '新千歲機場連絡巴士・札幌都心直行便（中央）' },
  { n: 36, id: 'asabu', nameJa: '新千歳空港連絡バス 北24条・麻生線', nameZh: '新千歲機場連絡巴士・北24條・麻生線' },
  { n: 37, id: 'oyachi', nameJa: '新千歳空港連絡バス 大谷地線', nameZh: '新千歲機場連絡巴士・大谷地線（中央）' },
  { n: 38, id: 'miyanosawa', nameJa: '新千歳空港連絡バス 宮の沢線', nameZh: '新千歲機場連絡巴士・宮之澤線（白色戀人公園）' },
  { n: 39, id: 'beer_garden', nameJa: '新千歳空港連絡バス サッポロビール園線', nameZh: '新千歲機場連絡巴士・札幌啤酒園線' },
  { n: 40, id: 'otaru', nameJa: '新千歳空港連絡バス 小樽駅前線', nameZh: '新千歲機場連絡巴士・小樽站前線' },
];

async function fetchText(url, { timeoutMs = 15000, retries = 2 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

function decodeHtml(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses a Hokkaido Chuo Bus airport timetable HTML page (`<table id='TimeTable'>`).
 * Returns column headers (operator markers), ordered stops (with mapKey, ja/en names, boarding/alighting),
 * and per-column stop-time arrays.
 */
export function parseChuoAirportTimetableHtml(html) {
  const tblMatch = html.match(/<table[^>]*id=['"]TimeTable['"][^>]*>([\s\S]*?)<\/table>/i);
  if (!tblMatch) return { columns: [], rows: [] };
  const tbl = tblMatch[1];

  const trMatches = [...tbl.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  if (trMatches.length < 2) return { columns: [], rows: [] };

  // Header row: extract <th class='Rosn'> columns
  const headerTr = trMatches[0][1];
  const columns = [...headerTr.matchAll(/<th[^>]*class=['"]Rosn['"][^>]*>([\s\S]*?)<\/th>/gi)].map((m) => {
    const text = decodeHtml(m[1].replace(/<[^>]+>/g, ' '));
    return {
      text,
      isChuo: text.includes('中央') || !text.includes('北都'),
      isHokto: text.includes('北都'),
      isSuspended: /運休/.test(text),
    };
  });

  const rows = [];
  for (let i = 1; i < trMatches.length; i++) {
    const tr = trMatches[i][1];
    const kbnMatch = tr.match(/<th[^>]*class=['"]Kbn['"][^>]*>([\s\S]*?)<\/th>/i);
    const stopMatch = tr.match(/<th[^>]*class=['"]BusStop['"][^>]*>([\s\S]*?)<\/th>/i);
    if (!stopMatch) continue;

    const kbn = kbnMatch ? decodeHtml(kbnMatch[1].replace(/<[^>]+>/g, '')) : '';
    const stopInner = stopMatch[1];
    const mapMatch = stopInner.match(/ope=map&(?:amp;)?n=([0-9,]+)/i);
    const mapKey = mapMatch ? mapMatch[1] : '';

    const parts = stopInner.split(/<br\s*\/?>/i);
    const rawJa = decodeHtml((parts[0] || '').replace(/\[[^\]]*MAP[^\]]*\]/gi, '').replace(/<[^>]+>/g, ' '))
      .replace(/※\d+/g, '')
      .trim();
    const rawEn = parts[1] ? decodeHtml(parts[1].replace(/<[^>]+>/g, ' ')) : '';

    const times = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => {
      const txt = decodeHtml(m[1].replace(/<[^>]+>/g, ' '));
      const tm = txt.match(/(\d{1,2}):(\d{2})/);
      return tm ? `${tm[1].padStart(2, '0')}:${tm[2]}` : '';
    });

    if (rawJa) {
      rows.push({ kbn, mapKey, nameJa: rawJa, nameEn: rawEn, times });
    }
  }

  return { columns, rows };
}

/**
 * Parses Leaflet coordinates from a Chuo Bus stop map HTML page (`L.marker([lat, lon])`).
 */
export function parseChuoStopMapCoords(html) {
  const m =
    html.match(/L\.marker\(\s*\[\s*([0-9.+-]+)\s*,\s*([0-9.+-]+)\s*\]/) ||
    html.match(/setView\(\s*\[\s*([0-9.+-]+)\s*,\s*([0-9.+-]+)\s*\]/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 41 || lat > 46) return null;
  return { lat, lon };
}

function parseTimeSec(hhmm, prevSec = 0) {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  let sec = Number(m[1]) * 3600 + Number(m[2]) * 60;
  while (sec < prevSec) sec += 86400;
  return sec;
}

function classifyZone(lat, lon) {
  if (lat < 42.85 && lon > 141.55) return 'CTS_AIRPORT';
  if (lon < 141.15) return 'OTARU_CITY';
  return 'SAPPORO_CITY';
}

function toZhStopName(nameJa) {
  return String(nameJa || '')
    .replace(/新千歳空港/g, '新千歲機場')
    .replace(/国際線（タ）/g, '國際線航廈')
    .replace(/駅前/g, '站前')
    .replace(/駅/g, '站')
    .replace(/条/g, '條')
    .replace(/発寒/g, '發寒')
    .replace(/宮の沢/g, '宮之澤')
    .replace(/円山/g, '圓山')
    .replace(/真駒内/g, '真駒內')
    .replace(/サッポロビール園/g, '札幌啤酒園')
    .replace(/高速/g, '高速');
}

/**
 * Fetches all 7 Hokkaido Chuo Bus New Chitose Airport Limousine Bus routes (both directions),
 * resolves exact stop GPS coordinates from official Chuo Bus stop maps, and writes Chuo-operated
 * trips (avoiding duplicate Hokuto Kotsu joint trips already in `hokto`) into SQLite under `chuo_airport`.
 */
export async function ingestChuoAirport(db = getDb(), { concurrency = 6 } = {}) {
  const t0 = Date.now();
  console.log('[CHUO_AIRPORT] Fetching 7 Hokkaido Chuo Bus airport limousine routes (14 timetable pages)...');

  const pageTasks = [];
  for (const line of CHUO_AIRPORT_LINES) {
    pageTasks.push({ line, o: 1, dir: 0 }, { line, o: 2, dir: 1 });
  }

  const parsedPages = await runPool(pageTasks, concurrency, async (task) => {
    const url = `${CHUO_AIRPORT_BASE}?ope=det&n=${task.line.n}&o=${task.o}&t=14`;
    try {
      const html = await fetchText(url);
      const parsed = parseChuoAirportTimetableHtml(html);
      return { ...task, parsed };
    } catch (err) {
      console.warn(`  [warn] Failed fetching n=${task.line.n} o=${task.o}: ${err.message}`);
      return { ...task, parsed: { columns: [], rows: [] } };
    }
  });

  // Collect unique mapKeys to fetch exact GPS coordinates
  const uniqueMapKeys = new Map(); // mapKey -> { nameJa, nameEn }
  for (const page of parsedPages) {
    for (const row of page.parsed.rows) {
      if (row.mapKey && !uniqueMapKeys.has(row.mapKey)) {
        uniqueMapKeys.set(row.mapKey, { nameJa: row.nameJa, nameEn: row.nameEn });
      }
    }
  }

  console.log(`[CHUO_AIRPORT] Resolving GPS coordinates for ${uniqueMapKeys.size} official airport bus stops...`);
  const mapEntries = [...uniqueMapKeys.entries()];
  const coordsByMapKey = new Map();
  await runPool(mapEntries, concurrency, async ([mapKey]) => {
    try {
      const html = await fetchText(`${CHUO_AIRPORT_BASE}index.cgi?ope=map&n=${encodeURIComponent(mapKey)}`);
      const coords = parseChuoStopMapCoords(html);
      if (coords) coordsByMapKey.set(mapKey, coords);
    } catch {
      // Fallback below if map fetch fails
    }
  });

  // Fallback coordinate lookup from existing stops/train_stations if any mapKey failed
  const fallbackCoordStmt = db.prepare(
    `SELECT lat, lon FROM stops WHERE search_norm LIKE ? LIMIT 1`
  );
  const resolveStopCoords = (row) => {
    if (row.mapKey && coordsByMapKey.has(row.mapKey)) return coordsByMapKey.get(row.mapKey);
    const norm = normalizeSearchText(row.nameJa);
    if (norm) {
      const hit = fallbackCoordStmt.get(`%${norm}%`);
      if (hit && Number.isFinite(hit.lat) && Number.isFinite(hit.lon)) {
        return { lat: hit.lat, lon: hit.lon };
      }
    }
    return null;
  };

  // Build stops, routes, and Chuo-operated trips
  const stopsMap = new Map(); // stopId -> stop record
  const routesMap = new Map();
  const assembledTrips = [];
  const seenTripSig = new Set();
  let tripSeq = 0;

  for (const page of parsedPages) {
    const { line, dir, parsed } = page;
    const { columns, rows } = parsed;
    if (columns.length === 0 || rows.length < 2) continue;

    const routeUid = `${OPERATOR_ID}:${line.id}`;
    if (!routesMap.has(line.id)) {
      routesMap.set(line.id, {
        routeUid,
        routeId: line.id,
        shortName: '空港連絡',
        longNameJa: line.nameJa,
        longNameZh: line.nameZh,
        longNameEn: '',
      });
    }

    // Resolve each row to a stop record
    const rowStops = rows.map((row) => {
      const coords = resolveStopCoords(row);
      if (!coords) return null;
      const stopId = row.mapKey ? `m_${row.mapKey.replace(/,/g, '_')}` : `s_${normalizeSearchText(row.nameJa).replace(/\s+/g, '_')}`;
      const stopUid = `${OPERATOR_ID}:${stopId}`;
      if (!stopsMap.has(stopId)) {
        stopsMap.set(stopId, {
          stopId,
          stopUid,
          nameJa: row.nameJa,
          nameZh: toZhStopName(row.nameJa),
          nameEn: row.nameEn,
          lat: coords.lat,
          lon: coords.lon,
          zoneId: classifyZone(coords.lat, coords.lon),
        });
      }
      return stopsMap.get(stopId);
    });

    for (let c = 0; c < columns.length; c++) {
      const col = columns[c];
      // Skip suspended trips and Hokuto Kotsu trips (already ingested with live Buskita data in `hokto`)
      if (col.isSuspended || col.isHokto) continue;

      const stopsWithTime = [];
      let prevSec = 0;
      for (let r = 0; r < rows.length; r++) {
        const st = rowStops[r];
        const hhmm = rows[r].times[c];
        if (!st || !hhmm) continue;
        const sec = parseTimeSec(hhmm, prevSec);
        if (sec === null) continue;
        if (stopsWithTime.length > 0 && stopsWithTime[stopsWithTime.length - 1].stop.stopUid === st.stopUid) {
          continue;
        }
        prevSec = sec;
        stopsWithTime.push({ stop: st, sec });
      }
      if (stopsWithTime.length < 2) continue;

      const first = stopsWithTime[0];
      const last = stopsWithTime[stopsWithTime.length - 1];
      const sig = `${line.id}|${dir}|${first.stop.stopId}|${first.sec}|${last.stop.stopId}|${last.sec}`;
      if (seenTripSig.has(sig)) continue;
      seenTripSig.add(sig);

      const tripId = `t_${++tripSeq}`;
      assembledTrips.push({
        tripUid: `${OPERATOR_ID}:${tripId}`,
        tripId,
        routeUid,
        serviceId: 'chuo_airport_daily',
        headsignJa: last.stop.nameJa,
        headsignZh: last.stop.nameZh,
        directionId: dir,
        firstDepSec: first.sec,
        lastArrSec: last.sec,
        stopsWithTime,
      });
    }
  }

  // Write atomically to SQLite (refuses to wipe live data if upstream returned empty)
  replaceOperatorAtomically(
    db,
    OPERATOR_ID,
    {
      routesCount: routesMap.size,
      stopsCount: stopsMap.size,
      tripsCount: assembledTrips.length,
    },
    () => {
      db.prepare(`
      INSERT OR REPLACE INTO calendars
      (service_uid, operator_id, service_id, mon, tue, wed, thu, fri, sat, sun, start_date, end_date)
      VALUES (?, ?, ?, 1, 1, 1, 1, 1, 1, 1, '20250101', '20281231')
    `).run(`${OPERATOR_ID}:chuo_airport_daily`, OPERATOR_ID, 'chuo_airport_daily');

    const insStop = db.prepare(`
      INSERT OR REPLACE INTO stops
      (stop_uid, operator_id, region_id, stop_id, name_ja, name_zh, name_en, lat, lon, platform_code, zone_id, search_norm)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const st of stopsMap.values()) {
      insStop.run(
        st.stopUid,
        OPERATOR_ID,
        'hokkaido',
        st.stopId,
        st.nameJa,
        st.nameZh,
        st.nameEn,
        st.lat,
        st.lon,
        '',
        st.zoneId,
        normalizeSearchText(st.nameJa, st.nameZh, st.nameEn)
      );
    }

    const insRoute = db.prepare(`
      INSERT OR REPLACE INTO routes
      (route_uid, operator_id, region_id, route_id, short_name, long_name_ja, long_name_zh, long_name_en, color, text_color, route_type, search_norm)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of routesMap.values()) {
      insRoute.run(
        r.routeUid,
        OPERATOR_ID,
        'hokkaido',
        r.routeId,
        r.shortName,
        r.longNameJa,
        r.longNameZh,
        r.longNameEn,
        OPERATOR_COLOR,
        '#FFFFFF',
        3,
        normalizeSearchText(r.shortName, r.longNameJa, r.longNameZh, '北海道中央巴士', '新千歲機場連絡巴士')
      );
    }

    const insTrip = db.prepare(`
      INSERT OR REPLACE INTO trips
      (trip_uid, operator_id, route_uid, service_id, trip_id, headsign_ja, headsign_zh, headsign_en, direction_id, first_dep_sec, last_arr_sec, stop_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insSt = db.prepare(`
      INSERT OR REPLACE INTO stop_times
      (trip_uid, stop_uid, stop_sequence, arrival_sec, departure_sec, stop_headsign)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const tr of assembledTrips) {
      insTrip.run(
        tr.tripUid,
        OPERATOR_ID,
        tr.routeUid,
        tr.serviceId,
        tr.tripId,
        tr.headsignJa,
        tr.headsignZh,
        '',
        tr.directionId,
        tr.firstDepSec,
        tr.lastArrSec,
        tr.stopsWithTime.length
      );
      for (let i = 0; i < tr.stopsWithTime.length; i++) {
        const e = tr.stopsWithTime[i];
        insSt.run(tr.tripUid, e.stop.stopUid, i + 1, e.sec, e.sec, '');
      }
    }

    const insFare = db.prepare(`
      INSERT OR REPLACE INTO fares (operator_id, origin_zone, dest_zone, price, currency)
      VALUES (?, ?, ?, ?, 'JPY')
    `);
    insFare.run(OPERATOR_ID, 'SAPPORO_CITY', 'CTS_AIRPORT', 1300);
    insFare.run(OPERATOR_ID, 'CTS_AIRPORT', 'SAPPORO_CITY', 1300);
    insFare.run(OPERATOR_ID, 'OTARU_CITY', 'CTS_AIRPORT', 2000);
    insFare.run(OPERATOR_ID, 'CTS_AIRPORT', 'OTARU_CITY', 2000);

    db.prepare(`
      INSERT OR REPLACE INTO operators
      (operator_id, region_id, area_id, name_ja, name_zh, name_en, color, url, phone, source_name, feed_start_date, feed_end_date, has_gtfs_rt, route_count, stop_count, trip_count, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      OPERATOR_ID,
      'hokkaido',
      'do-o',
      '北海道中央バス（新千歳空港連絡バス）',
      '北海道中央巴士（新千歲機場連絡巴士）',
      'Hokkaido Chuo Bus Airport Limousine',
      OPERATOR_COLOR,
      'https://www.chuo-bus.co.jp/airport/',
      '',
      '北海道中央バス公式 新千歳空港連絡バス時刻表',
      '20250101',
      '20281231',
      0,
      routesMap.size,
      stopsMap.size,
      assembledTrips.length,
      new Date().toISOString()
    );
    }
  );

  const ms = Date.now() - t0;
  console.log(
    `[OK] ${OPERATOR_ID.padEnd(16)} | 北海道中央巴士（新千歲機場連絡巴士） | routes=${routesMap.size} stops=${stopsMap.size} trips=${assembledTrips.length} (${ms}ms)`
  );
  return {
    ok: true,
    id: OPERATOR_ID,
    routes: routesMap.size,
    stops: stopsMap.size,
    trips: assembledTrips.length,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await ingestChuoAirport();
}
