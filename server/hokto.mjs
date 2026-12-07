import { getDb, normalizeSearchText, replaceOperatorAtomically } from './db.mjs';

const BUSKITA_API = 'https://api.buskita.com';
const HOKTO_SITE_ID = 19;
const HOKTO_OPERATOR_ID = 'hokto';
const HOKTO_COLOR = '#0F766E';
const USER_AGENT = 'JPBus-Hokkaido/1.0 (Hokuto Kotsu Airport Bus Reader)';

async function postBuskita(endpoint, payload, { timeoutMs = 15000, retries = 2 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${BUSKITA_API}${endpoint}`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} on ${endpoint}`);
      }
      const txt = await res.text();
      return txt ? JSON.parse(txt) : null;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

/**
 * Parses "HH:MM" into seconds of day, handling post-midnight wrap relative to prevSec.
 */
export function parseAirportTimeSec(timeStr, prevSec = 0) {
  const m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  let sec = Number(m[1]) * 3600 + Number(m[2]) * 60;
  if (Number.isNaN(sec)) return null;
  while (sec < prevSec) sec += 86400;
  return sec;
}

/**
 * Formats a clean Traditional Chinese line display name for Hokuto Kotsu airport lines.
 */
export function formatHoktoLineNameZh(lineId, rawZh, rawJa) {
  const base = (rawZh || rawJa || lineId || '').trim();
  if (lineId === 'okadama') {
    return base.includes('丘珠') ? base : `丘珠機場連絡巴士（${base}）`;
  }
  return base.includes('新千歲') ? base : `新千歲機場連絡巴士・${base}`;
}

/**
 * Fetches Hokuto Kotsu (北都交通) New Chitose Airport & Okadama Airport limousine bus
 * stops, routes, and exact stop-by-stop timetables from Buskita (siteId=19)
 * and writes them atomically into SQLite under operator_id='hokto'.
 */
export async function ingestHokto(db = getDb()) {
  const t0 = Date.now();
  console.log('[HOKTO] Fetching Hokuto Kotsu airport bus stop dictionaries (ja / zh-Hant / en)...');

  // 1. Fetch busstop dictionaries in ja (1), en (2), zh-Hant (4)
  const [verJa, verEn, verZh] = await Promise.all([
    postBuskita('/get-busstops-version', { siteId: HOKTO_SITE_ID, language: 1 }),
    postBuskita('/get-busstops-version', { siteId: HOKTO_SITE_ID, language: 2 }),
    postBuskita('/get-busstops-version', { siteId: HOKTO_SITE_ID, language: 4 }),
  ]);

  const [dictJa, dictEn, dictZh] = await Promise.all([
    postBuskita('/get-busstops', {
      siteId: HOKTO_SITE_ID,
      language: 1,
      version: verJa?.busstopsDictionaryVersion ?? 1,
    }),
    postBuskita('/get-busstops', {
      siteId: HOKTO_SITE_ID,
      language: 2,
      version: verEn?.busstopsDictionaryVersion ?? 1,
    }),
    postBuskita('/get-busstops', {
      siteId: HOKTO_SITE_ID,
      language: 4,
      version: verZh?.busstopsDictionaryVersion ?? 1,
    }),
  ]);

  const enById = new Map();
  for (const s of dictEn?.busstops || []) {
    if (!enById.has(s.id) && s.name) enById.set(s.id, s.name);
  }
  const zhById = new Map();
  for (const s of dictZh?.busstops || []) {
    if (!zhById.has(s.id) && s.name) zhById.set(s.id, s.name);
  }

  const stopByKey = new Map();
  const firstStopById = new Map();
  for (const s of dictJa?.busstops || []) {
    const lat = Number(s.position?.latitude);
    const lon = Number(s.position?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 41 || lat > 46) continue;
    const plat = String(s.platformNo || '1').trim();
    const stopId = `${s.id}_${plat}`;
    const stopUid = `${HOKTO_OPERATOR_ID}:${stopId}`;
    const isCts = lat < 42.85 && lon > 141.55;
    const isOkadama = (s.name || '').includes('丘珠') || (s.name || '').includes('栄町');
    const zoneId = isOkadama ? 'OKADAMA' : isCts ? 'CTS_AIRPORT' : 'SAPPORO_CITY';
    const rec = {
      id: s.id,
      platformCode: plat,
      stopId,
      stopUid,
      nameJa: s.name || '',
      nameZh: zhById.get(s.id) || s.name || '',
      nameEn: enById.get(s.id) || '',
      kana: s.busStopNameKana || '',
      lat,
      lon,
      zoneId,
    };
    if (!stopByKey.has(stopId)) stopByKey.set(stopId, rec);
    if (!firstStopById.has(s.id)) firstStopById.set(s.id, rec);
  }

  const resolveStop = (id, plat) => {
    if (plat && plat !== 'X') {
      const exact = stopByKey.get(`${id}_${plat}`);
      if (exact) return exact;
    }
    return firstStopById.get(id) || null;
  };

  // 2. Fetch airport bus lines and route definitions (ja + zh-Hant)
  const [routesJa, routesZh] = await Promise.all([
    postBuskita('/get-airport-bus-routes', { siteId: HOKTO_SITE_ID, language: 1 }),
    postBuskita('/get-airport-bus-routes', { siteId: HOKTO_SITE_ID, language: 4 }),
  ]);

  const lineZhById = new Map();
  for (const l of routesZh?.lines || []) {
    lineZhById.set(l.lineId, l.lineName);
  }

  const routesMap = new Map();
  const assembledTrips = [];
  const seenTripSig = new Set();
  let tripSeq = 0;

  // 3. Query stop-by-stop timetables for each airport line × direction
  for (const line of routesJa?.lines || []) {
    const lineId = line.lineId;
    const airportId = lineId === 'okadama' ? 'okadama' : 'shinchitose';
    const lineNameJa = (line.lineName || lineId).trim();
    const lineNameZh = formatHoktoLineNameZh(lineId, lineZhById.get(lineId), lineNameJa);
    const routeUid = `${HOKTO_OPERATOR_ID}:${lineId}`;

    routesMap.set(lineId, {
      routeUid,
      routeId: lineId,
      shortName: lineId === 'okadama' ? '丘珠空港' : '空港連絡',
      longNameJa: lineId === 'okadama' ? lineNameJa : `新千歳空港連絡バス ${lineNameJa}`,
      longNameZh: lineNameZh,
      longNameEn: '',
    });

    for (const dir of ['to', 'from']) {
      const lineRoutes = (routesJa.routes || []).filter(
        (r) => r.lineId === lineId && r.airportDirection === dir
      );
      if (lineRoutes.length === 0) continue;

      const queriedPairs = new Set();
      for (const lr of lineRoutes) {
        const depId = lr.busstops?.[0]?.busstopId;
        const arrId = lr.busstops?.[lr.busstops.length - 1]?.busstopId;
        if (!depId || !arrId) continue;
        const pairKey = `${depId}|${arrId}`;
        if (queriedPairs.has(pairKey)) continue;
        queriedPairs.add(pairKey);

        let tt;
        try {
          tt = await postBuskita('/get-airport-bus-timetable', {
            siteId: HOKTO_SITE_ID,
            language: 1,
            direction: dir,
            airportId,
            departureBusstopIds: [depId],
            arrivalBusstopIds: [arrId],
            lineId,
            date: null,
          });
        } catch {
          continue;
        }

        const list = tt?.timetables?.[dir] || [];
        for (const item of list) {
          const via = Array.isArray(item.viaStops) ? item.viaStops : [];
          if (via.length < 2) continue;

          const stopsWithTime = [];
          let prevSec = 0;
          for (const v of via) {
            const st = resolveStop(v.busStopId, v.platformNo);
            const tSec = parseAirportTimeSec(v.time, prevSec);
            if (!st || tSec === null) continue;
            if (
              stopsWithTime.length > 0 &&
              stopsWithTime[stopsWithTime.length - 1].stop.stopUid === st.stopUid
            ) {
              continue;
            }
            prevSec = tSec;
            stopsWithTime.push({ stop: st, sec: tSec });
          }
          if (stopsWithTime.length < 2) continue;

          const first = stopsWithTime[0];
          const last = stopsWithTime[stopsWithTime.length - 1];
          const sig = `${lineId}|${dir}|${first.stop.id}|${first.sec}|${last.stop.id}|${last.sec}|${stopsWithTime.length}`;
          if (seenTripSig.has(sig)) continue;
          seenTripSig.add(sig);

          const tripId = `t_${++tripSeq}`;
          assembledTrips.push({
            tripUid: `${HOKTO_OPERATOR_ID}:${tripId}`,
            tripId,
            routeUid,
            serviceId: 'hokto_daily',
            headsignJa: last.stop.nameJa,
            headsignZh: last.stop.nameZh,
            directionId: dir === 'to' ? 0 : 1,
            firstDepSec: first.sec,
            lastArrSec: last.sec,
            stopsWithTime,
          });
        }
      }
    }
  }

  const allStopsToInsert = [...stopByKey.values()];

  // 4. Write atomically to SQLite (refuses to wipe live data if upstream returned empty)
  replaceOperatorAtomically(
    db,
    HOKTO_OPERATOR_ID,
    {
      routesCount: routesMap.size,
      stopsCount: allStopsToInsert.length,
      tripsCount: assembledTrips.length,
    },
    () => {
      // Daily calendar (airport buses run every day of the week)
    db.prepare(`
      INSERT OR REPLACE INTO calendars
      (service_uid, operator_id, service_id, mon, tue, wed, thu, fri, sat, sun, start_date, end_date)
      VALUES (?, ?, ?, 1, 1, 1, 1, 1, 1, 1, '20250101', '20281231')
    `).run(`${HOKTO_OPERATOR_ID}:hokto_daily`, HOKTO_OPERATOR_ID, 'hokto_daily');

    const insStop = db.prepare(`
      INSERT OR REPLACE INTO stops
      (stop_uid, operator_id, region_id, stop_id, name_ja, name_zh, name_en, lat, lon, platform_code, zone_id, search_norm)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const st of allStopsToInsert) {
      const searchNorm = normalizeSearchText(st.nameJa, st.nameZh, st.nameEn, st.kana);
      insStop.run(
        st.stopUid,
        HOKTO_OPERATOR_ID,
        'hokkaido',
        st.stopId,
        st.nameJa,
        st.nameZh,
        st.nameEn,
        st.lat,
        st.lon,
        st.platformCode,
        st.zoneId,
        searchNorm
      );
    }

    const insRoute = db.prepare(`
      INSERT OR REPLACE INTO routes
      (route_uid, operator_id, region_id, route_id, short_name, long_name_ja, long_name_zh, long_name_en, color, text_color, route_type, search_norm)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of routesMap.values()) {
      const searchNorm = normalizeSearchText(
        r.shortName,
        r.longNameJa,
        r.longNameZh,
        '北都交通',
        '新千歲機場連絡巴士',
        '新千歳空港連絡バス'
      );
      insRoute.run(
        r.routeUid,
        HOKTO_OPERATOR_ID,
        'hokkaido',
        r.routeId,
        r.shortName,
        r.longNameJa,
        r.longNameZh,
        r.longNameEn,
        HOKTO_COLOR,
        '#FFFFFF',
        3,
        searchNorm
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
        HOKTO_OPERATOR_ID,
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
        const entry = tr.stopsWithTime[i];
        insSt.run(tr.tripUid, entry.stop.stopUid, i + 1, entry.sec, entry.sec, '');
      }
    }

    // Official adult fares: Sapporo <-> New Chitose Airport ¥1,300; Okadama Airport shuttle ¥100–¥210
    const insFare = db.prepare(`
      INSERT OR REPLACE INTO fares (operator_id, origin_zone, dest_zone, price, currency)
      VALUES (?, ?, ?, ?, 'JPY')
    `);
    insFare.run(HOKTO_OPERATOR_ID, 'SAPPORO_CITY', 'CTS_AIRPORT', 1300);
    insFare.run(HOKTO_OPERATOR_ID, 'CTS_AIRPORT', 'SAPPORO_CITY', 1300);
    insFare.run(HOKTO_OPERATOR_ID, 'OKADAMA', 'OKADAMA', 210);

    db.prepare(`
      INSERT OR REPLACE INTO operators
      (operator_id, region_id, area_id, name_ja, name_zh, name_en, color, url, phone, source_name, feed_start_date, feed_end_date, has_gtfs_rt, route_count, stop_count, trip_count, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      HOKTO_OPERATOR_ID,
      'hokkaido',
      'do-o',
      '北都交通（新千歳空港連絡バス）',
      '北都交通（新千歲機場連絡巴士）',
      'Hokuto Kotsu Airport Limousine Bus',
      HOKTO_COLOR,
      'https://www.hokto.co.jp/',
      '',
      '北都交通（バスキタ！公式新千歳空港連絡バス時刻表）',
      '20250101',
      '20281231',
      0,
      routesMap.size,
      allStopsToInsert.length,
      assembledTrips.length,
      new Date().toISOString()
    );
    }
  );

  const ms = Date.now() - t0;
  console.log(
    `[OK] ${HOKTO_OPERATOR_ID.padEnd(16)} | 北都交通（新千歲機場連絡巴士） | routes=${routesMap.size} stops=${allStopsToInsert.length} trips=${assembledTrips.length} (${ms}ms)`
  );
  return {
    ok: true,
    id: HOKTO_OPERATOR_ID,
    routes: routesMap.size,
    stops: allStopsToInsert.length,
    trips: assembledTrips.length,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await ingestHokto();
}
