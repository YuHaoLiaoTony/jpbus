import { getDb, normalizeSearchText, replaceOperatorAtomically } from './db.mjs';
import { haversineKm } from './dynamics.mjs';

const BUSKITA_API = 'https://api.buskita.com';
const JHB_SITE_ID = 1;
const JHB_OPERATOR_ID = 'jhb';
const JHB_COLOR = '#0284C7';
const USER_AGENT = 'JPBus-Hokkaido/1.0 (JR Hokkaido Bus Reader)';

const JP_HOLIDAYS = [
  // 2025
  '20250101', '20250113', '20250211', '20250223', '20250224', '20250320',
  '20250429', '20250503', '20250504', '20250505', '20250506', '20250721',
  '20250811', '20250915', '20250923', '20251013', '20251103', '20251123', '20251124',
  // 2026
  '20260101', '20260112', '20260211', '20260223', '20260320', '20260429',
  '20260503', '20260504', '20260505', '20260506', '20260720', '20260811',
  '20260921', '20260922', '20260923', '20261012', '20261103', '20261123',
  // 2027
  '20270101', '20270111', '20270211', '20270223', '20270321', '20270322',
  '20270429', '20270503', '20270504', '20270505', '20270719', '20270811',
  '20270920', '20270923', '20271011', '20271103', '20271123',
];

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

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIdx < items.length) {
      const i = nextIdx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Extracts short route code from Buskita JHB route name, e.g.:
 *   "西野平和線[発４２]" -> "発42"
 *   "北５条線[５８]"     -> "58"
 *   "手稲線[快速６４]"   -> "快速64"
 */
export function extractJhbShortName(nameJa) {
  const s = String(nameJa || '').trim();
  const m = s.match(/[\[［]([^\]］]+)[\]］]/);
  if (m) return m[1].normalize('NFKC').trim();
  const nfkc = s.normalize('NFKC');
  if (nfkc.length <= 8) return nfkc;
  return '';
}

/**
 * Parses a Buskita timetable bucket object ({ "6": [{time: "06:43"}], ... })
 * into sorted departure seconds of day.
 */
export function parseBuskitaTimetableBucket(bucket) {
  if (!bucket || typeof bucket !== 'object') return [];
  const secs = [];
  for (const [hourKey, entries] of Object.entries(bucket)) {
    if (!Array.isArray(entries)) continue;
    const keyHr = Number(hourKey);
    for (const e of entries) {
      const timeStr = typeof e === 'string' ? e : e?.time;
      if (!timeStr) continue;
      const m = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})$/);
      if (!m) continue;
      let h = Number(m[1]);
      const min = Number(m[2]);
      if (Number.isNaN(h) || Number.isNaN(min)) continue;
      // Handle post-midnight entries stored under hour 0..3 or >= 24
      if (Number.isFinite(keyHr) && keyHr >= 24 && h < 4) {
        h += 24;
      } else if (h < 4) {
        h += 24;
      }
      secs.push(h * 3600 + min * 60);
    }
  }
  secs.sort((a, b) => a - b);
  return secs;
}

/**
 * Computes smoothly interpolated per-stop arrival/departure offsets (in seconds)
 * given an ordered array of stop coordinates and total route duration in seconds.
 */
export function interpolateStopOffsets(stopCoords, totalDurationSec) {
  const n = stopCoords.length;
  if (n === 0) return [];
  if (n === 1) return [0];

  const cumDist = [0];
  for (let i = 1; i < n; i++) {
    const a = stopCoords[i - 1];
    const b = stopCoords[i];
    const km =
      Number.isFinite(a?.lat) &&
      Number.isFinite(a?.lon) &&
      Number.isFinite(b?.lat) &&
      Number.isFinite(b?.lon)
        ? haversineKm(a.lat, a.lon, b.lat, b.lon)
        : 0.35;
    // Floor each hop at 0.14 km so closely spaced stops still get realistic dwell/travel time
    cumDist.push(cumDist[i - 1] + Math.max(0.14, km));
  }
  const totalDist = cumDist[n - 1] || 1;
  const dur = Math.max((n - 1) * 30, Math.round(totalDurationSec || (n - 1) * 90));

  const offsets = new Array(n);
  offsets[0] = 0;
  for (let i = 1; i < n - 1; i++) {
    const raw = Math.round((cumDist[i] / totalDist) * dur);
    offsets[i] = Math.max(offsets[i - 1] + 20, Math.min(dur - (n - 1 - i) * 15, raw));
  }
  offsets[n - 1] = Math.max(offsets[n - 2] + 20, dur);
  return offsets;
}

function isSapporoUrbanCoord(lat, lon) {
  return lat >= 42.94 && lat <= 43.20 && lon >= 141.15 && lon <= 141.55;
}

/**
 * Fetches JR Hokkaido Bus (JHB) stops, routes, stop sequences, and timetables
 * from Buskita JHB public JSON API and stores them into SQLite under operator_id='jhb'.
 */
export async function ingestJhb(db = getDb(), { concurrency = 8 } = {}) {
  const t0 = Date.now();
  console.log('[JHB] Fetching JR Hokkaido Bus stop dictionaries (ja / zh-Hant / en)...');

  // 1. Fetch busstop dictionaries in ja (1), en (2), zh-Hant (4)
  const [verJa, verEn, verZh] = await Promise.all([
    postBuskita('/get-busstops-version', { siteId: JHB_SITE_ID, language: 1 }),
    postBuskita('/get-busstops-version', { siteId: JHB_SITE_ID, language: 2 }),
    postBuskita('/get-busstops-version', { siteId: JHB_SITE_ID, language: 4 }),
  ]);

  const [dictJa, dictEn, dictZh] = await Promise.all([
    postBuskita('/get-busstops', {
      siteId: JHB_SITE_ID,
      language: 1,
      version: verJa?.busstopsDictionaryVersion ?? 1,
    }),
    postBuskita('/get-busstops', {
      siteId: JHB_SITE_ID,
      language: 2,
      version: verEn?.busstopsDictionaryVersion ?? 1,
    }),
    postBuskita('/get-busstops', {
      siteId: JHB_SITE_ID,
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

  // Build stop lookup tables:
  //   stopByKey: `${id}_${plat}` -> stop record
  //   firstStopById: id -> first stop record (fallback when platformNo is 'X' or missing)
  const stopByKey = new Map();
  const firstStopById = new Map();
  for (const s of dictJa?.busstops || []) {
    if (s.company_no && s.company_no !== 'jhb') continue;
    const lat = Number(s.position?.latitude);
    const lon = Number(s.position?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 41 || lat > 46) continue;
    const plat = String(s.platformNo || '0').trim();
    const stopId = `${s.id}_${plat}`;
    const stopUid = `${JHB_OPERATOR_ID}:${stopId}`;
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
      zoneId: isSapporoUrbanCoord(lat, lon) ? 'SAPPORO_URBAN' : '',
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

  // 2. Fetch full route catalog in ja (1) & zh-Hant (4)
  const [rListJa, rListZh] = await Promise.all([
    postBuskita('/get-all-route-list', { siteId: JHB_SITE_ID, language: 1 }),
    postBuskita('/get-all-route-list', { siteId: JHB_SITE_ID, language: 4 }),
  ]);

  const routeNameZhByNum = new Map();
  for (const g of rListZh?.routesSetList || []) {
    for (const item of g.route_list || []) {
      const rt = item.routes?.[0];
      if (!rt || !item.name) continue;
      const key = `${rt.routeNumber}|${rt.upDown}|${rt.startBusstopNo}`;
      routeNameZhByNum.set(key, item.name);
      if (!routeNameZhByNum.has(`num:${rt.routeNumber}`)) {
        routeNameZhByNum.set(`num:${rt.routeNumber}`, item.name);
      }
    }
  }

  // Deduplicate unique route-direction entries
  const catalogEntries = [];
  const seenCatalogKey = new Set();
  for (const g of rListJa?.routesSetList || []) {
    for (const item of g.route_list || []) {
      const rt = item.routes?.[0];
      if (!rt || rt.startCompanyNo !== 'jhb') continue;
      const key = `${rt.routeNumber}|${rt.upDown}|${rt.startBusstopNo}`;
      if (seenCatalogKey.has(key)) continue;
      seenCatalogKey.add(key);
      catalogEntries.push({
        key,
        nameJa: item.name || '',
        nameZh: routeNameZhByNum.get(key) || routeNameZhByNum.get(`num:${rt.routeNumber}`) || item.name || '',
        routeSpec: rt,
      });
    }
  }

  console.log(`[JHB] Resolving stop sequences for ${catalogEntries.length} route directions...`);

  // 3. Fetch ordered stop sequence + exact platforms for every catalog route direction
  const todayJst = new Date(Date.now() + 9 * 3600 * 1000);
  const startDateTime = `${todayJst.getUTCFullYear()}/${String(todayJst.getUTCMonth() + 1).padStart(2, '0')}/${String(todayJst.getUTCDate()).padStart(2, '0')} 10:00:00`;

  const routeDetails = await runPool(catalogEntries, concurrency, async (entry) => {
    const rt = entry.routeSpec;
    try {
      const det = await postBuskita('/get-approach-route-detail', {
        siteId: JHB_SITE_ID,
        language: 1,
        departureBusstop: rt.startBusstopNo,
        arrivalBusstop: rt.startBusstopNo,
        departureCompany: 'jhb',
        arrivalCompany: 'jhb',
        departureOption: [],
        arrivalOption: [],
        searchKind: 0,
        startDateTime,
        routes: [{ ...rt, endBusstopNo: rt.startBusstopNo }],
      });
      const r0 = det?.routes?.[0];
      const busstops = Array.isArray(r0?.busstops) ? r0.busstops : [];
      if (busstops.length < 2) return null;
      return {
        ...entry,
        nameJa: r0.name || entry.nameJa,
        upDown: rt.upDown,
        busstops,
      };
    } catch {
      return null;
    }
  });

  const validDetails = routeDetails.filter(Boolean);
  console.log(`[JHB] Resolved ${validDetails.length} valid route stop sequences.`);

  // Index platform mapping per (firstStop, lastStop, routeNameJa) and collect unique timetable queries
  const detailByEndpointAndName = new Map();
  const detailByEndpoint = new Map();
  const ttQueryMap = new Map(); // `${dep}|${arr}` -> { dep, arr, isCircular, detail }

  for (const d of validDetails) {
    const first = d.busstops[0].no;
    const last = d.busstops[d.busstops.length - 1].no;
    const isCircular = first === last && d.busstops.length >= 4;
    const queryArr = isCircular ? d.busstops[Math.floor(d.busstops.length / 2)].no : last;
    const pairKey = `${first}|${queryArr}`;

    if (!ttQueryMap.has(pairKey)) {
      ttQueryMap.set(pairKey, { dep: first, arr: queryArr, isCircular, sampleDetail: d });
    }
    const nameKey = `${pairKey}|${d.nameJa}`;
    if (!detailByEndpointAndName.has(nameKey)) {
      detailByEndpointAndName.set(nameKey, d);
    }
    if (!detailByEndpoint.has(pairKey)) {
      detailByEndpoint.set(pairKey, d);
    }
  }

  const ttQueries = [...ttQueryMap.values()];
  console.log(`[JHB] Fetching timetables for ${ttQueries.length} unique origin-destination pairs...`);

  // 4. Fetch ja + zh-Hant timetables for each unique (dep, arr) pair
  const ttResults = await runPool(ttQueries, concurrency, async (q) => {
    try {
      const [ttJa, ttZh] = await Promise.all([
        postBuskita('/get-timetable', {
          siteId: JHB_SITE_ID,
          language: 1,
          departureBusstop: q.dep,
          arrivalBusstop: q.arr,
          company: 'jhb',
        }),
        postBuskita('/get-timetable', {
          siteId: JHB_SITE_ID,
          language: 4,
          departureBusstop: q.dep,
          arrivalBusstop: q.arr,
          company: 'jhb',
        }).catch(() => null),
      ]);
      return { q, ttJa, ttZh };
    } catch {
      return null;
    }
  });

  // 5. Assemble normalized routes, trips, and stop_times
  const routesMap = new Map(); // routeId -> route record
  const usedStopUids = new Set();
  const assembledTrips = [];
  const seenTripKey = new Set();
  let tripSeq = 0;

  for (const res of ttResults) {
    if (!res?.ttJa?.routes?.length) continue;
    const { q, ttJa, ttZh } = res;
    const pairKey = `${q.dep}|${q.arr}`;
    const durArr = Array.isArray(ttJa.duration) ? ttJa.duration.filter((x) => Number.isFinite(x) && x > 0) : [];
    const baseDurMin =
      durArr.length >= 2
        ? Math.round((durArr[0] + durArr[1]) / 2)
        : durArr.length === 1
          ? durArr[0]
          : 0;

    const zhRoutes = Array.isArray(ttZh?.routes) ? ttZh.routes : [];

    for (let ri = 0; ri < ttJa.routes.length; ri++) {
      const tr = ttJa.routes[ri];
      const trZh = zhRoutes[ri] || null;
      const routeNameJa = (tr.name || q.sampleDetail?.nameJa || '').trim();
      if (!routeNameJa) continue;
      const routeNameZh = (trZh?.name || q.sampleDetail?.nameZh || routeNameJa).trim();
      const headsignJa = (tr.to || '').trim();
      const headsignZh = (trZh?.to || headsignJa).trim();

      const matchedDetail =
        detailByEndpointAndName.get(`${pairKey}|${routeNameJa}`) ||
        detailByEndpoint.get(pairKey) ||
        q.sampleDetail;

      // Build ordered stop list:
      // For circular routes (dep === detail.last), use the full loop from matchedDetail.busstops
      // For linear routes, use [dep, ...tr.busstops, arr] and attach platformNo from matchedDetail
      const platByStopId = new Map();
      if (matchedDetail?.busstops) {
        for (const bs of matchedDetail.busstops) {
          if (!platByStopId.has(bs.no) && bs.platformNo && bs.platformNo !== 'X') {
            platByStopId.set(bs.no, bs.platformNo);
          }
        }
      }

      let rawStopIds;
      let totalDurSec;
      const isLoopMatch =
        matchedDetail &&
        matchedDetail.busstops[0]?.no === matchedDetail.busstops[matchedDetail.busstops.length - 1]?.no &&
        matchedDetail.busstops.length >= 4 &&
        q.isCircular;

      if (isLoopMatch) {
        rawStopIds = matchedDetail.busstops.map((b) => ({ no: b.no, plat: b.platformNo }));
        const halfIdx = Math.floor(rawStopIds.length / 2);
        const coordsAll = rawStopIds.map((x) => resolveStop(x.no, x.plat)).filter(Boolean);
        let halfDist = 0;
        let fullDist = 0;
        for (let i = 1; i < coordsAll.length; i++) {
          const seg = Math.max(0.14, haversineKm(coordsAll[i - 1].lat, coordsAll[i - 1].lon, coordsAll[i].lat, coordsAll[i].lon));
          fullDist += seg;
          if (i <= halfIdx) halfDist += seg;
        }
        const scale = halfDist > 0 ? fullDist / halfDist : 2;
        totalDurSec = baseDurMin > 0 ? Math.round(baseDurMin * 60 * scale) : (rawStopIds.length - 1) * 90;
      } else {
        const midIds = Array.isArray(tr.busstops) ? tr.busstops : [];
        const seqIds = [q.dep, ...midIds, q.arr];
        rawStopIds = seqIds.map((id) => ({ no: id, plat: platByStopId.get(id) || '' }));
        totalDurSec = baseDurMin > 0 ? baseDurMin * 60 : (rawStopIds.length - 1) * 90;
      }

      const resolvedStops = [];
      for (const item of rawStopIds) {
        const st = resolveStop(item.no, item.plat);
        if (!st) continue;
        // Avoid consecutive duplicate identical stopUid
        if (resolvedStops.length > 0 && resolvedStops[resolvedStops.length - 1].stopUid === st.stopUid) {
          continue;
        }
        resolvedStops.push(st);
      }
      if (resolvedStops.length < 2) continue;

      const stopOffsets = interpolateStopOffsets(resolvedStops, totalDurSec);
      const shortName = extractJhbShortName(routeNameJa);
      // Canonical routeId groups outbound & inbound of the same named line
      const routeId = normalizeSearchText(routeNameJa).replace(/\s+/g, '_') || `r_${matchedDetail?.routeSpec?.routeNumber || ri}`;
      const routeUid = `${JHB_OPERATOR_ID}:${routeId}`;
      const directionId = matchedDetail?.upDown === 1 ? 1 : 0;

      if (!routesMap.has(routeId)) {
        routesMap.set(routeId, {
          routeUid,
          routeId,
          shortName,
          longNameJa: routeNameJa,
          longNameZh: routeNameZh,
          longNameEn: '',
        });
      }

      const stopSeqSig = resolvedStops.map((s) => s.id).join(',');
      const calBuckets = [
        { serviceId: 'jhb_wk', bucket: tr.timetable?.weekday },
        { serviceId: 'jhb_sat', bucket: tr.timetable?.saturday },
        { serviceId: 'jhb_sun', bucket: tr.timetable?.sunday },
      ];

      for (const { serviceId, bucket } of calBuckets) {
        const depSecs = parseBuskitaTimetableBucket(bucket);
        for (const depSec of depSecs) {
          const dedupKey = `${routeId}|${serviceId}|${depSec}|${stopSeqSig}`;
          if (seenTripKey.has(dedupKey)) continue;
          seenTripKey.add(dedupKey);

          for (const st of resolvedStops) usedStopUids.add(st.stopUid);

          const tripId = `t_${++tripSeq}`;
          assembledTrips.push({
            tripUid: `${JHB_OPERATOR_ID}:${tripId}`,
            tripId,
            routeUid,
            serviceId,
            headsignJa: headsignJa || resolvedStops[resolvedStops.length - 1].nameJa,
            headsignZh: headsignZh || resolvedStops[resolvedStops.length - 1].nameZh,
            directionId,
            firstDepSec: depSec,
            lastArrSec: depSec + stopOffsets[stopOffsets.length - 1],
            stops: resolvedStops,
            offsets: stopOffsets,
          });
        }
      }
    }
  }

  // Always include all stops in the JHB stop dictionary so search/browse finds them even if a platform is arrival-only
  const allStopsToInsert = [];
  const insertedStopUids = new Set();
  for (const st of stopByKey.values()) {
    if (usedStopUids.has(st.stopUid) || firstStopById.get(st.id)?.stopUid === st.stopUid) {
      if (!insertedStopUids.has(st.stopUid)) {
        insertedStopUids.add(st.stopUid);
        allStopsToInsert.push(st);
      }
    }
  }

  // 6. Write atomically to SQLite (refuses to wipe live data if upstream returned empty)
  replaceOperatorAtomically(
    db,
    JHB_OPERATOR_ID,
    {
      routesCount: routesMap.size,
      stopsCount: allStopsToInsert.length,
      tripsCount: assembledTrips.length,
    },
    () => {
      // Calendars (weekday / saturday / sunday + JP national holiday exceptions)
    const insCal = db.prepare(`
      INSERT OR REPLACE INTO calendars
      (service_uid, operator_id, service_id, mon, tue, wed, thu, fri, sat, sun, start_date, end_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insCal.run(`${JHB_OPERATOR_ID}:jhb_wk`, JHB_OPERATOR_ID, 'jhb_wk', 1, 1, 1, 1, 1, 0, 0, '20250101', '20281231');
    insCal.run(`${JHB_OPERATOR_ID}:jhb_sat`, JHB_OPERATOR_ID, 'jhb_sat', 0, 0, 0, 0, 0, 1, 0, '20250101', '20281231');
    insCal.run(`${JHB_OPERATOR_ID}:jhb_sun`, JHB_OPERATOR_ID, 'jhb_sun', 0, 0, 0, 0, 0, 0, 1, '20250101', '20281231');

    const insCalDate = db.prepare(`
      INSERT OR REPLACE INTO calendar_dates (operator_id, service_id, date, exception_type)
      VALUES (?, ?, ?, ?)
    `);
    for (const hDate of JP_HOLIDAYS) {
      insCalDate.run(JHB_OPERATOR_ID, 'jhb_wk', hDate, 2);
      insCalDate.run(JHB_OPERATOR_ID, 'jhb_sun', hDate, 1);
    }

    // Stops
    const insStop = db.prepare(`
      INSERT OR REPLACE INTO stops
      (stop_uid, operator_id, region_id, stop_id, name_ja, name_zh, name_en, lat, lon, platform_code, zone_id, search_norm)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const st of allStopsToInsert) {
      const searchNorm = normalizeSearchText(st.nameJa, st.nameZh, st.nameEn, st.kana);
      insStop.run(
        st.stopUid,
        JHB_OPERATOR_ID,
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

    // Routes
    const insRoute = db.prepare(`
      INSERT OR REPLACE INTO routes
      (route_uid, operator_id, region_id, route_id, short_name, long_name_ja, long_name_zh, long_name_en, color, text_color, route_type, search_norm)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of routesMap.values()) {
      const searchNorm = normalizeSearchText(r.shortName, r.longNameJa, r.longNameZh, r.longNameEn);
      insRoute.run(
        r.routeUid,
        JHB_OPERATOR_ID,
        'hokkaido',
        r.routeId,
        r.shortName,
        r.longNameJa,
        r.longNameZh,
        r.longNameEn,
        JHB_COLOR,
        '#FFFFFF',
        3,
        searchNorm
      );
    }

    // Trips & Stop Times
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
        JHB_OPERATOR_ID,
        tr.routeUid,
        tr.serviceId,
        tr.tripId,
        tr.headsignJa,
        tr.headsignZh,
        '',
        tr.directionId,
        tr.firstDepSec,
        tr.lastArrSec,
        tr.stops.length
      );
      for (let i = 0; i < tr.stops.length; i++) {
        const tSec = tr.firstDepSec + tr.offsets[i];
        insSt.run(tr.tripUid, tr.stops[i].stopUid, i + 1, tSec, tSec, '');
      }
    }

    // Standard Sapporo urban uniform bus fare (¥240 as of 2024/12 revision)
    db.prepare(`
      INSERT OR REPLACE INTO fares (operator_id, origin_zone, dest_zone, price, currency)
      VALUES (?, ?, ?, ?, ?)
    `).run(JHB_OPERATOR_ID, 'SAPPORO_URBAN', 'SAPPORO_URBAN', 240, 'JPY');

    // Operator metadata
    db.prepare(`
      INSERT OR REPLACE INTO operators
      (operator_id, region_id, area_id, name_ja, name_zh, name_en, color, url, phone, source_name, feed_start_date, feed_end_date, has_gtfs_rt, route_count, stop_count, trip_count, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      JHB_OPERATOR_ID,
      'hokkaido',
      'do-o',
      'ジェイ・アール北海道バス',
      'JR北海道巴士（札幌・西野・手稻・小樽）',
      'JR Hokkaido Bus',
      JHB_COLOR,
      'https://www.jrhokkaidobus.com/',
      '',
      'ジェイ・アール北海道バス（バスキタ！JHB 公式運行資料）',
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
    `[OK] ${JHB_OPERATOR_ID.padEnd(16)} | JR北海道巴士 | routes=${routesMap.size} stops=${allStopsToInsert.length} trips=${assembledTrips.length} (${ms}ms)`
  );
  return {
    ok: true,
    id: JHB_OPERATOR_ID,
    routes: routesMap.size,
    stops: allStopsToInsert.length,
    trips: assembledTrips.length,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await ingestJhb();
}
