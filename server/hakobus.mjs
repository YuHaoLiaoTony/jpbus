import { normalizeSearchText } from './db.mjs';
import { formatSecToHHMM } from './dynamics.mjs';
import { setBoundedMap } from './cache.mjs';

const HAKOBUS_BASE = 'https://hakobus.bus-navigation.jp/wgsys';
const HAKOBUS_TT_API = 'https://www.primeapps.jp/primetgm-webapp/webresources/thp';
const HAKOBUS_TT_HTML = 'https://map.hakobus.co.jp/sec/timetable';
const HAKOBUS_OPERATOR_ID = 'hakobus';
const HAKOBUS_COLOR = '#E11D48';

// Cache live route.htm responses for 15s; generationCode for 6h; static timetable HTML for 30m
const LIVE_ROUTE_CACHE_MAX = 200;
const TIMETABLE_HTML_CACHE_MAX = 250;
const liveRouteCache = new Map();
const timetableHtmlCache = new Map();
let cachedGeneration = { code: null, ts: 0 };
let sessionCookie = '';
let sessionCookieTs = 0;

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '));
}

async function ensureSessionCookie() {
  if (sessionCookie && Date.now() - sessionCookieTs < 10 * 60 * 1000) {
    return sessionCookie;
  }
  const res = await fetch(`${HAKOBUS_BASE}/wgp/search.htm?locale=ja`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JPBus-Hokkaido/1.0)' },
  });
  const setCookies =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie')].filter(Boolean);
  const cookies = setCookies.map((c) => c.split(';')[0]).filter(Boolean);
  if (cookies.length > 0) {
    sessionCookie = cookies.join('; ');
    sessionCookieTs = Date.now();
  }
  return sessionCookie;
}

async function fetchHakobusHtml(urlPath) {
  const cookie = await ensureSessionCookie();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${HAKOBUS_BASE}${urlPath}`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; JPBus-Hokkaido/1.0)',
        ...(cookie ? { Cookie: cookie } : {}),
      },
    });
    if (!res.ok) throw new Error(`Hakobus HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export function parseHakobusCatalogHtml(html) {
  const trMatches = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const routesByCd = new Map();
  let currentCd = null;

  for (const m of trMatches) {
    const trHtml = m[0];
    const trInner = m[1];
    const tds = [...trInner.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) => stripTags(x[1]));
    if (tds.length < 3) continue;

    const clickMatch = trHtml.match(/routeClick\(['"]?(\d+)['"]?\)/);
    if (clickMatch) {
      currentCd = clickMatch[1];
      const routeTitle = tds[0] || '';
      const keito = tds[1] || routeTitle;
      const dest = tds[2] || '';
      const via = tds[3] || '';
      routesByCd.set(currentCd, {
        cd: currentCd,
        title: routeTitle,
        shortName: keito.replace(/系統$/, '').normalize('NFKC'),
        keito,
        destinations: dest ? [dest] : [],
        vias: via ? [via] : [],
      });
    } else if (currentCd && routesByCd.has(currentCd)) {
      const entry = routesByCd.get(currentCd);
      // Continuation row for the reverse direction (3 cols: keito, dest, via)
      const dest = tds.length >= 3 ? tds[1] : tds[0];
      const via = tds.length >= 3 ? tds[2] : tds[1];
      if (dest && !entry.destinations.includes(dest)) entry.destinations.push(dest);
      if (via && !entry.vias.includes(via)) entry.vias.push(via);
    }
  }
  return routesByCd;
}

export function parseHakobusRouteHtml(html) {
  // Extract ordered stops with their character offsets & official busStopCode
  const stopMatches = [...html.matchAll(/id="stop_([^"]+?)_(\d+)"/g)];
  const rawStops = [];
  for (let i = 0; i < stopMatches.length; i++) {
    const m = stopMatches[i];
    const nameJa = decodeHtmlEntities(m[1]);
    const seq = Number(m[2]);
    // Slice strictly between previous stop and next stop so we never pick a neighbor's busStopCode
    const blockStart = i > 0 ? stopMatches[i - 1].index + stopMatches[i - 1][0].length : Math.max(0, m.index - 2000);
    const blockEnd = i + 1 < stopMatches.length ? stopMatches[i + 1].index : Math.min(html.length, m.index + 2000);
    const beforeSlice = html.slice(blockStart, m.index);
    const afterSlice = html.slice(m.index, blockEnd);
    const beforeMatches = [...beforeSlice.matchAll(/busStopCode=(\d+)/g)];
    const afterMatch = afterSlice.match(/busStopCode=(\d+)/);
    const busStopCode =
      (beforeMatches.length > 0 ? beforeMatches[beforeMatches.length - 1][1] : '') ||
      (afterMatch ? afterMatch[1] : '');
    rawStops.push({
      seq,
      nameJa,
      nameZh: nameJa.normalize('NFKC'),
      busStopCode,
      offset: m.index,
      timetableUrl: busStopCode
        ? `https://map.hakobus.co.jp/timetable/?busStopCode=${busStopCode}`
        : 'https://hakobus.bus-navigation.jp/',
    });
  }

  // Extract live bus blocks (heading-middle-box-min)
  const busBlocks = [
    ...html.matchAll(/heading-middle-box-min"([^>]*)>([\s\S]*?)<\/div>\s*<\/div>/g),
  ];
  const upBuses = [];
  const downBuses = [];

  for (let bIdx = 0; bIdx < busBlocks.length; bIdx++) {
    const m = busBlocks[bIdx];
    const attr = m[1] || '';
    const inner = m[2] || '';
    if (!inner.includes('bus_icon.png')) continue;

    const text = stripTags(inner);
    const isRight = /right\s*:\s*0/i.test(attr);
    const offset = m.index;

    let prevStopIdx = 0;
    let nextStopIdx = Math.max(0, rawStops.length - 1);
    for (let i = 0; i < rawStops.length; i++) {
      if (rawStops[i].offset < offset) prevStopIdx = i;
      else {
        nextStopIdx = i;
        break;
      }
    }

    const headsign =
      text.replace(/行き.*$/, '').trim() ||
      (isRight ? rawStops[rawStops.length - 1]?.nameJa : rawStops[0]?.nameJa) ||
      '';
    const delayMatch = text.match(/約?(\d+)分遅れ/);
    const delayMin = delayMatch ? Number(delayMatch[1]) : 0;
    const delayText = delayMatch ? `延誤約 ${delayMin} 分` : '官方即時定位中';

    if (isRight) {
      downBuses.push({
        idx: bIdx,
        prevStopIdx,
        nextStopIdx,
        delayMin,
        headsignJa: headsign,
        headsignZh: headsign.normalize('NFKC'),
        statusZh: delayText,
      });
    } else {
      upBuses.push({
        idx: bIdx,
        prevStopIdx: nextStopIdx,
        nextStopIdx: prevStopIdx,
        delayMin,
        headsignJa: headsign,
        headsignZh: headsign.normalize('NFKC'),
        statusZh: delayText,
      });
    }
  }

  return { rawStops, upBuses, downBuses };
}

function expandTableRowCells(trHtml) {
  const cells = [];
  const tdMatches = [...trHtml.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)];
  for (const m of tdMatches) {
    const attrs = m[1] || '';
    const spanMatch = attrs.match(/colspan\s*=\s*["']?(\d+)["']?/i);
    const span = spanMatch ? Math.max(1, Number(spanMatch[1])) : 1;
    const text = stripTags(m[2].replace(/<br\s*\/?>/gi, ' / '));
    for (let k = 0; k < span; k++) cells.push(text);
  }
  return cells;
}

/**
 * Pure parser for Hakodate Bus official stop timetable HTML
 * (https://map.hakobus.co.jp/sec/timetable/{gen}/{busStopCode}_{pole}_{week}.html).
 */
export function parseHakobusTimetableHtml(html) {
  const secNumIdx = html.indexOf('*** 番号 ***');
  const secViaIdx = html.indexOf('*** 経由 ***');
  const secDestIdx = html.indexOf('*** 行き先 ***');
  const secTimeIdx = html.indexOf('*** 時間 ***');
  if (secNumIdx === -1 || secTimeIdx === -1) {
    return { columns: [], departures: [] };
  }

  const extractFirstTr = (startIdx) => {
    if (startIdx === -1) return [];
    const m = html.slice(startIdx).match(/<tr[^>]*>([\s\S]*?)<\/tr>/i);
    return m ? expandTableRowCells(m[1]) : [];
  };

  const numCells = extractFirstTr(secNumIdx).slice(1); // skip '番号'
  const viaCells = extractFirstTr(secViaIdx).slice(1); // skip '経由'
  const destCells = extractFirstTr(secDestIdx).slice(1); // skip '行先'

  const columns = numCells.map((routeLabel, idx) => {
    const norm = routeLabel.normalize('NFKC').trim();
    const tokens = norm.split(/[\s/・]+/).filter(Boolean);
    return {
      routeLabel: norm || '一般路線',
      tokens,
      via: (viaCells[idx] || '').normalize('NFKC').trim(),
      destination: (destCells[idx] || '').normalize('NFKC').trim(),
    };
  });

  const departures = [];
  const timeSection = html.slice(secTimeIdx);
  // Each hour row starts with <TR> containing bgcolor="#cccccc" hour cell, followed by inner <TABLE> cells per column
  const hourRowParts = timeSection.split(/<TR>\s*<TD[^>]*bgcolor=["']?#cccccc["']?[^>]*>/i).slice(1);

  for (const part of hourRowParts) {
    const hourMatch = part.match(/^[\s\S]*?<B>\s*(\d{1,2})\s*<\/B>[\s\S]*?<\/TD>/i);
    if (!hourMatch) continue;
    const hour = Number(hourMatch[1]);
    if (!Number.isFinite(hour)) continue;

    const rest = part.slice(hourMatch[0].length);
    // Extract each column's inner <TABLE>...</TABLE>
    const colTables = [...rest.matchAll(/<TABLE[^>]*>([\s\S]*?)<\/TABLE>/gi)];
    for (let colIdx = 0; colIdx < Math.min(columns.length, colTables.length); colIdx++) {
      const col = columns[colIdx];
      const innerTds = [...colTables[colIdx][1].matchAll(/<TD[^>]*>([\s\S]*?)<\/TD>/gi)];
      for (const td of innerTds) {
        const raw = stripTags(td[1]).normalize('NFKC');
        const minMatch = raw.match(/\b([0-5]?\d)\b/);
        if (!minMatch) continue;
        const minute = Number(minMatch[1]);
        if (!Number.isFinite(minute) || minute < 0 || minute > 59) continue;
        const secOfDay = hour * 3600 + minute * 60;
        const hh = String(hour).padStart(2, '0');
        const mm = String(minute).padStart(2, '0');
        departures.push({
          hour,
          minute,
          secOfDay,
          timeStr: `${hh}:${mm}`,
          routeLabel: col.routeLabel,
          routeTokens: col.tokens,
          destination: col.destination || col.routeLabel,
          via: col.via,
          note: raw.replace(minMatch[1], '').trim(),
        });
      }
    }
  }

  departures.sort((a, b) => a.secOfDay - b.secOfDay);
  return { columns, departures };
}

async function getCurrentHakobusGeneration() {
  if (cachedGeneration.code && Date.now() - cachedGeneration.ts < 6 * 3600 * 1000) {
    return cachedGeneration.code;
  }
  const res = await fetch(`${HAKOBUS_TT_API}/generation`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JPBus-Hokkaido/1.0)' },
  });
  if (!res.ok) throw new Error(`Hakobus generation API HTTP ${res.status}`);
  const data = await res.json();
  const list = data.generationData || [];
  const cur = list.find((g) => g.isCurrentGeneration === 1) || list[list.length - 1];
  if (!cur?.generationCode) throw new Error('No Hakobus generationCode available');
  cachedGeneration = { code: String(cur.generationCode), ts: Date.now() };
  return cachedGeneration.code;
}

export async function getHakobusStopArrivals(db, busStopCode, { poleNo = '', jst }) {
  const gen = await getCurrentHakobusGeneration();
  const passingRes = await fetch(
    `${HAKOBUS_TT_API}/busstopcode=${encodeURIComponent(busStopCode)}/generationcode=${gen}`,
    { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JPBus-Hokkaido/1.0)' } }
  );
  if (!passingRes.ok) throw new Error(`Hakobus passingRoute HTTP ${passingRes.status}`);
  const passingJson = await passingRes.json();
  const routeData = passingJson.routeData || [];
  if (routeData.length === 0) return null;

  const stopNameJa = routeData[0].busStopName || `函館巴士站牌 ${busStopCode}`;
  const poles = [...new Set(routeData.map((r) => String(r.signpoleNo || '1')))].sort(
    (a, b) => Number(a) - Number(b)
  );
  const activePole = poleNo && poles.includes(String(Number(poleNo))) ? String(Number(poleNo)) : poles[0];
  const polePad = String(Number(activePole)).padStart(2, '0');
  const isWeekend = jst.weekday === 'sat' || jst.weekday === 'sun';
  const weekPad = isWeekend ? '02' : '01';

  const ttKey = `${gen}_${busStopCode}_${polePad}_${weekPad}`;
  let ttHtml = timetableHtmlCache.get(ttKey)?.html;
  if (!ttHtml || Date.now() - timetableHtmlCache.get(ttKey).ts > 30 * 60 * 1000) {
    const ttUrl = `${HAKOBUS_TT_HTML}/${gen}/${busStopCode}_${polePad}_${weekPad}.html`;
    const ttRes = await fetch(ttUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JPBus-Hokkaido/1.0)' },
    });
    if (!ttRes.ok) {
      // Fallback to weekday (01) if weekend file doesn't exist for this pole
      const fbUrl = `${HAKOBUS_TT_HTML}/${gen}/${busStopCode}_${polePad}_01.html`;
      const fbRes = await fetch(fbUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JPBus-Hokkaido/1.0)' },
      });
      if (!fbRes.ok) throw new Error(`Hakobus timetable HTML HTTP ${ttRes.status}`);
      ttHtml = new TextDecoder('shift_jis').decode(await fbRes.arrayBuffer());
    } else {
      ttHtml = new TextDecoder('shift_jis').decode(await ttRes.arrayBuffer());
    }
    setBoundedMap(timetableHtmlCache, ttKey, { html: ttHtml, ts: Date.now() }, TIMETABLE_HTML_CACHE_MAX);
  }

  const parsed = parseHakobusTimetableHtml(ttHtml);

  // Build lookup from short_name (e.g. "47a") -> hakobus:<routeLayoutCd>
  const routeUidByShort = new Map();
  const hkRoutes = db
    .prepare(`SELECT route_uid, short_name FROM routes WHERE operator_id = ?`)
    .all(HAKOBUS_OPERATOR_ID);
  for (const r of hkRoutes) {
    const key = (r.short_name || '').normalize('NFKC').toLowerCase().trim();
    if (key && !routeUidByShort.has(key)) routeUidByShort.set(key, r.route_uid);
  }
  const resolveRouteUid = (tokens) => {
    for (const tok of tokens) {
      const hit = routeUidByShort.get(tok.toLowerCase());
      if (hit) return hit;
    }
    return '';
  };

  const nowSec = jst.secondsOfDay;
  const upcoming = [];
  const byHour = {};
  const servingMap = new Map();

  for (const dep of parsed.departures) {
    const routeUid = resolveRouteUid(dep.routeTokens);
    const hrKey = dep.timeStr.slice(0, 2);
    if (!byHour[hrKey]) byHour[hrKey] = [];
    byHour[hrKey].push({
      time: dep.timeStr,
      minute: dep.timeStr.slice(3, 5),
      routeUid: routeUid || `hakobus:code:${dep.routeLabel}`,
      routeNameZh: `${dep.routeLabel}系統`,
      routeNameJa: `${dep.routeLabel}系統`,
      headsignZh: dep.destination,
      headsignJa: dep.destination,
      color: HAKOBUS_COLOR,
    });

    if (!servingMap.has(dep.routeLabel)) {
      servingMap.set(dep.routeLabel, {
        routeUid: routeUid || `hakobus:code:${dep.routeLabel}`,
        nameZh: `${dep.routeLabel}系統`,
        nameJa: `${dep.routeLabel}系統`,
        color: HAKOBUS_COLOR,
      });
    }

    if (dep.secOfDay >= nowSec - 60 && dep.secOfDay <= nowSec + 4 * 3600) {
      const etaMinutes = Math.max(0, Math.round((dep.secOfDay - nowSec) / 60));
      upcoming.push({
        tripUid: `hakobus:${busStopCode}:${polePad}:${dep.timeStr}:${dep.routeLabel}`,
        routeUid,
        routeShortName: dep.routeLabel,
        routeNameZh: `${dep.routeLabel}系統${dep.via ? `（經 ${dep.via}）` : ''}`,
        routeNameJa: `${dep.routeLabel}系統`,
        routeColor: HAKOBUS_COLOR,
        headsignJa: dep.destination,
        headsignZh: dep.destination,
        departureTime: dep.timeStr,
        scheduledTime: dep.timeStr,
        etaMinutes,
        delaySec: null,
        isRealtimeAdjusted: false,
        statusZh: etaMinutes <= 1 ? '即將進站' : etaMinutes <= 10 ? '即將到站' : '預定發車',
        isRunning: etaMinutes <= 10,
      });
    }
  }

  const coordMap = buildHakodateCoordLookup(db);
  const k = stopNameJa.normalize('NFKC').replace(/\s+/g, '');
  const coord = coordMap.get(k) || coordMap.get(k.replace(/前$/, '')) || { lat: 41.7736, lon: 140.7269 };

  return {
    stop: {
      stopUid: `hakobus:stop:${busStopCode}:${polePad}`,
      operatorId: HAKOBUS_OPERATOR_ID,
      operatorNameZh: '函館巴士（官方時刻與預估）',
      operatorNameJa: '函館バス',
      operatorColor: HAKOBUS_COLOR,
      areaId: 'do-nan',
      nameJa: stopNameJa,
      nameZh: stopNameJa.normalize('NFKC'),
      nameEn: '',
      lat: coord.lat,
      lon: coord.lon,
      platformCode: `${activePole}`,
    },
    jst,
    calendarFallback: false,
    externalTimetableUrl: `https://map.hakobus.co.jp/timetable/?busStopCode=${busStopCode}`,
    siblings: poles.map((p) => {
      const pp = String(Number(p)).padStart(2, '0');
      return {
        stopUid: `hakobus:stop:${busStopCode}:${pp}`,
        operatorId: HAKOBUS_OPERATOR_ID,
        operatorNameZh: '函館巴士',
        operatorColor: HAKOBUS_COLOR,
        platformCode: p,
        nameJa: stopNameJa,
        nameZh: stopNameJa.normalize('NFKC'),
      };
    }),
    servingRoutes: [...servingMap.values()],
    upcoming: upcoming.slice(0, 30),
    timetableByHour: byHour,
    totalDeparturesToday: parsed.departures.length,
  };
}

export async function syncHakobusCatalog(db) {
  try {
    const qs = new URLSearchParams({
      tabName: 'routeTab',
      from: '',
      fromType: '',
      to: '',
      toType: '',
      locale: 'ja',
      mapFlag: 'false',
      existYn: 'N',
    });
    const html = await fetchHakobusHtml(`/wgp/search.htm?${qs.toString()}`);
    const routesByCd = parseHakobusCatalogHtml(html);

    if (routesByCd.size === 0) {
      console.warn('[hakobus] No routes parsed from routeTab');
      return { ok: false, count: 0 };
    }

    db.exec('BEGIN TRANSACTION');
    try {
      db.prepare(`DELETE FROM routes WHERE operator_id = ?`).run(HAKOBUS_OPERATOR_ID);

      const insRoute = db.prepare(`
        INSERT OR REPLACE INTO routes
        (route_uid, operator_id, region_id, route_id, short_name, long_name_ja, long_name_zh, long_name_en, color, text_color, route_type, search_norm)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const r of routesByCd.values()) {
        const destSummary = r.destinations.join(' ⇄ ');
        const viaSummary = r.vias[0] || '';
        const longNameJa = destSummary
          ? `${r.title}（${destSummary}）`
          : r.title;
        const longNameZh = longNameJa.normalize('NFKC');
        const searchNorm = normalizeSearchText(
          r.shortName,
          r.title,
          r.keito,
          destSummary,
          viaSummary,
          '函館巴士',
          '函館バス',
          'hakobus',
          'hakodate'
        );

        insRoute.run(
          `${HAKOBUS_OPERATOR_ID}:${r.cd}`,
          HAKOBUS_OPERATOR_ID,
          'hokkaido',
          r.cd,
          r.shortName.slice(0, 14),
          longNameJa,
          longNameZh,
          viaSummary ? `Via: ${viaSummary}` : '',
          HAKOBUS_COLOR,
          '#FFFFFF',
          3,
          searchNorm
        );
      }

      db.prepare(`
        INSERT OR REPLACE INTO operators
        (operator_id, region_id, area_id, name_ja, name_zh, name_en, color, url, phone, source_name, feed_start_date, feed_end_date, has_gtfs_rt, route_count, stop_count, trip_count, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        HAKOBUS_OPERATOR_ID,
        'hokkaido',
        'do-nan',
        '函館バス',
        '函館巴士（函館市區即時動態）',
        'Hakodate Bus',
        HAKOBUS_COLOR,
        'https://hakobus.bus-navigation.jp/',
        '0138-51-3137',
        '函館バス公式バスロケーションシステム (Live)',
        '',
        '',
        1,
        routesByCd.size,
        0,
        routesByCd.size * 20, // ranking weight so Hakodate Bus routes appear naturally in search
        new Date().toISOString()
      );

      db.exec('COMMIT');
      console.log(`[OK] hakobus          | 函館巴士（函館市區即時動態） | routes=${routesByCd.size} (live web catalog)`);
      return { ok: true, count: routesByCd.size };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (err) {
    console.error('[ERR] syncHakobusCatalog:', err.message);
    return { ok: false, error: err.message };
  }
}

function buildHakodateCoordLookup(db) {
  const rows = db
    .prepare(
      `SELECT name_ja, AVG(lat) AS lat, AVG(lon) AS lon
       FROM stops
       WHERE operator_id IN ('hakodate_tram', 'hakodate_teisan', 'express', 'onuma')
       GROUP BY name_ja`
    )
    .all();

  const exact = new Map();
  for (const r of rows) {
    const key = r.name_ja.normalize('NFKC').replace(/\s+/g, '');
    exact.set(key, { lat: r.lat, lon: r.lon });
  }
  // Common well-known Hakodate Bus stop anchors for map visualization
  const knownAnchors = {
    函館駅前: { lat: 41.7736, lon: 140.7269 },
    棒二森屋前: { lat: 41.7718, lon: 140.7279 },
    松風町: { lat: 41.7714, lon: 140.7316 },
    新川町: { lat: 41.7745, lon: 140.7351 },
    千歳町: { lat: 41.7764, lon: 140.7369 },
    昭和橋: { lat: 41.7782, lon: 140.7385 },
    堀川町: { lat: 41.7805, lon: 140.7405 },
    千代台: { lat: 41.7834, lon: 140.7435 },
    中央病院前: { lat: 41.7867, lon: 140.7478 },
    五稜郭: { lat: 41.7897, lon: 140.7517 },
    五稜郭公園入口: { lat: 41.7924, lon: 140.7541 },
    テーオーデパート前: { lat: 41.7945, lon: 140.7495 },
    亀田支所前: { lat: 41.8067, lon: 140.7418 },
    昭和営業所前: { lat: 41.8255, lon: 140.7412 },
    昭和ターミナル: { lat: 41.8194, lon: 140.7375 },
    函館空港: { lat: 41.7701, lon: 140.8222 },
    湯の川温泉: { lat: 41.781, lon: 140.7869 },
    湯倉神社前: { lat: 41.7809, lon: 140.7905 },
    新函館北斗駅: { lat: 41.9047, lon: 140.6484 },
    五稜郭駅前: { lat: 41.7959, lon: 140.7336 },
    十字街: { lat: 41.7646, lon: 140.7155 },
    函館バスセンター: { lat: 41.7669, lon: 140.7204 },
    美原台団地: { lat: 41.8245, lon: 140.7585 },
  };
  for (const [k, v] of Object.entries(knownAnchors)) {
    if (!exact.has(k)) exact.set(k, v);
  }
  return exact;
}

function assignStopCoordinates(stops, coordMap) {
  const n = stops.length;
  const resolved = stops.map((s) => {
    const k = s.nameJa.normalize('NFKC').replace(/\s+/g, '');
    return coordMap.get(k) || coordMap.get(k.replace(/前$/, '')) || null;
  });

  // Interpolate missing stop coordinates between matched anchors
  const anchorIndices = [];
  resolved.forEach((c, i) => {
    if (c) anchorIndices.push(i);
  });

  if (anchorIndices.length === 0) {
    // Fallback gentle line around central Hakodate
    return stops.map((_, i) => ({
      lat: 41.7736 + i * 0.0012,
      lon: 140.7269 + i * 0.0008,
      approx: true,
    }));
  }

  return stops.map((_, i) => {
    if (resolved[i]) return { ...resolved[i], approx: false };
    // Find nearest left and right anchors
    let left = -1;
    let right = -1;
    for (const idx of anchorIndices) {
      if (idx < i) left = idx;
      if (idx > i && right === -1) right = idx;
    }
    if (left !== -1 && right !== -1) {
      const frac = (i - left) / (right - left);
      return {
        lat: resolved[left].lat + (resolved[right].lat - resolved[left].lat) * frac,
        lon: resolved[left].lon + (resolved[right].lon - resolved[left].lon) * frac,
        approx: true,
      };
    }
    if (left !== -1) {
      const d = i - left;
      return {
        lat: resolved[left].lat + d * 0.0015,
        lon: resolved[left].lon + d * 0.0006,
        approx: true,
      };
    }
    const d = right - i;
    return {
      lat: resolved[right].lat - d * 0.0015,
      lon: resolved[right].lon - d * 0.0006,
      approx: true,
    };
  });
}

export async function getHakobusRouteLiveDetail(db, routeLayoutCd, jst) {
  const routeUid = `${HAKOBUS_OPERATOR_ID}:${routeLayoutCd}`;
  const routeRow = db
    .prepare(
      `SELECT r.*, o.name_zh AS operator_name_zh, o.name_ja AS operator_name_ja,
              o.name_en AS operator_name_en, o.area_id, o.color AS operator_color,
              o.url AS operator_url, o.phone AS operator_phone
       FROM routes r
       JOIN operators o ON r.operator_id = o.operator_id
       WHERE r.route_uid = ?`
    )
    .get(routeUid);

  if (!routeRow) return null;

  const cached = liveRouteCache.get(routeLayoutCd);
  let html;
  if (cached && Date.now() - cached.ts < 15000) {
    html = cached.html;
  } else {
    const qs = new URLSearchParams({
      tabName: 'routeTab',
      routeLayoutCd,
      locale: 'ja',
      from: '',
      fromType: '',
      to: '',
      toType: '',
      mapFlag: 'false',
      existYn: 'N',
    });
    html = await fetchHakobusHtml(`/wgp/route.htm?${qs.toString()}`);
    setBoundedMap(liveRouteCache, routeLayoutCd, { html, ts: Date.now() }, LIVE_ROUTE_CACHE_MAX);
  }

  const { rawStops, upBuses, downBuses } = parseHakobusRouteHtml(html);

  const coordMap = buildHakodateCoordLookup(db);
  const coords = assignStopCoordinates(rawStops, coordMap);

  const buildDirection = (key, orderedIndices, liveBuses, fallbackDestJa) => {
    // Map original stop index -> position in this direction's ordered timeline
    const posByOrigIdx = new Map();
    orderedIndices.forEach((origIdx, pos) => posByOrigIdx.set(origIdx, pos));

    const stopsList = orderedIndices.map((origIdx, i) => {
      const s = rawStops[origIdx];
      const c = coords[origIdx];
      const approaching = liveBuses
        .filter((b) => b.nextStopIdx === origIdx)
        .map((b) => {
          const pc = coords[b.prevStopIdx] || c;
          return {
            id: `hakobus:${routeLayoutCd}:${key}:${b.idx}`,
            tripUid: `hakobus:${routeLayoutCd}:${b.idx}`,
            source: 'gtfs-rt',
            lat: (pc.lat + c.lat) / 2,
            lon: (pc.lon + c.lon) / 2,
            bearing: 0,
            nextStopUid: `hakobus:stop:${s.busStopCode || origIdx}`,
            nextStopNameJa: s.nameJa,
            nextStopNameZh: s.nameZh,
            etaMinutes: 1,
            delaySec: b.delayMin ? b.delayMin * 60 : null,
            statusZh: b.statusZh,
            headsignJa: b.headsignJa || fallbackDestJa,
            headsignZh: b.headsignZh || fallbackDestJa.normalize('NFKC'),
          };
        });

      // Estimate arrival countdown for downstream stops from the closest upstream live bus
      let bestLiveEta = null;
      for (const b of liveBuses) {
        const busNextPos = posByOrigIdx.get(b.nextStopIdx);
        if (busNextPos === undefined || busNextPos > i) continue;
        const stopsAway = i - busNextPos;
        const estMinutes = Math.max(1, Math.round(stopsAway * 1.8 + 1));
        if (!bestLiveEta || estMinutes < bestLiveEta.etaMinutes) {
          const arrivalSec = jst.secondsOfDay + estMinutes * 60;
          bestLiveEta = {
            tripUid: `hakobus:${routeLayoutCd}:${b.idx}`,
            arrivalSec,
            arrivalTime: formatSecToHHMM(arrivalSec),
            etaMinutes: estMinutes,
            delaySec: b.delayMin ? b.delayMin * 60 : 0,
            isRealtimeAdjusted: true,
            stopsAway,
            isRunning: true,
          };
        }
      }

      return {
        index: i,
        stopUid: s.busStopCode
          ? `hakobus:stop:${s.busStopCode}`
          : `hakobus:stop:${routeLayoutCd}_${origIdx}`,
        stopId: s.busStopCode || String(s.seq),
        sequence: i + 1,
        nameJa: s.nameJa,
        nameZh: s.nameZh,
        nameEn: '',
        lat: c.lat,
        lon: c.lon,
        platformCode: '',
        fareFromOrigin: null,
        externalTimetableUrl: s.timetableUrl,
        nextArrival: bestLiveEta,
        approachingBuses: approaching,
      };
    });

    const activeBuses = stopsList.flatMap((s) => s.approachingBuses);
    const first = stopsList[0];
    const last = stopsList[stopsList.length - 1];
    const destLabel = fallbackDestJa || last?.nameZh || '';

    return {
      key,
      labelZh: `往 ${destLabel.normalize('NFKC')}`,
      labelJa: `${destLabel} 行`,
      originZh: first?.nameZh || '',
      destinationZh: last?.nameZh || '',
      tripCountToday: 0,
      upcomingTripCount: 0,
      activeBusCount: activeBuses.length,
      activeBuses,
      stops: stopsList,
    };
  };

  const forwardIndices = rawStops.map((_, i) => i);
  const reverseIndices = [...forwardIndices].reverse();
  const firstStopName = rawStops[0]?.nameJa || '';
  const lastStopName = rawStops[rawStops.length - 1]?.nameJa || '';

  const directions =
    rawStops.length > 0
      ? [
          buildDirection('down', forwardIndices, downBuses, lastStopName),
          buildDirection('up', reverseIndices, upBuses, firstStopName),
        ]
      : [];

  return {
    route: {
      routeUid: routeRow.route_uid,
      operatorId: routeRow.operator_id,
      operatorNameZh: routeRow.operator_name_zh,
      operatorNameJa: routeRow.operator_name_ja,
      operatorNameEn: routeRow.operator_name_en,
      operatorUrl: `https://hakobus.bus-navigation.jp/wgsys/wgp/route.htm?tabName=routeTab&routeLayoutCd=${routeLayoutCd}&locale=ja`,
      operatorPhone: routeRow.operator_phone,
      areaId: routeRow.area_id,
      shortName: routeRow.short_name,
      longNameJa: routeRow.long_name_ja,
      longNameZh: routeRow.long_name_zh || routeRow.long_name_ja,
      longNameEn: routeRow.long_name_en || '',
      color: routeRow.color || HAKOBUS_COLOR,
      isLiveWebSource: true,
    },
    jst,
    calendarFallback: false,
    liveSourceLabel: '函館巴士官方即時動態（bus-navigation.jp）',
    directions,
  };
}
