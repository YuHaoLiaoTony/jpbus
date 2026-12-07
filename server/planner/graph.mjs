import { getActiveServices, haversineKm } from '../dynamics.mjs';
import { setBoundedMap } from '../cache.mjs';
import { getRegionPlugin } from '../../regions/registry.mjs';

const WALK_SPEED_M_PER_SEC = 1.28; // ~77 m/min realistic urban walking
const ROAD_DETOUR_FACTOR = 1.24; // straight-line -> sidewalk distance multiplier
const TRANSFER_MAX_STRAIGHT_M = 420;

const GRAPH_TTL_OK_MS = 3 * 3600 * 1000;
const GRAPH_TTL_DEGRADED_MS = 5 * 60 * 1000;
const GRAPH_CACHE_MAX = 6;
const RAIL_LKG_MAX_ENTRIES = 120;

// Bounded LRU cache of daily transit graphs in memory (key: regionId|dateStr|mode)
const graphCache = new Map();
// Single-flight map so concurrent requests for the same region/date/mode share one build
const graphInflight = new Map();
// Last-Known-Good external rail timetable cache (key: regionId|lineId|direction|calBucket)
const railLkgCache = new Map();

function putRailLkg(key, timetable) {
  setBoundedMap(railLkgCache, key, { timetable, savedAt: Date.now() }, RAIL_LKG_MAX_ENTRIES);
}

export function invalidateGraphCache(regionId = null) {
  if (!regionId) {
    graphCache.clear();
    return;
  }
  const prefix = `${regionId}|`;
  for (const key of [...graphCache.keys()]) {
    if (key.startsWith(prefix)) {
      graphCache.delete(key);
    }
  }
}

export function getGraphHealth() {
  const cached = [];
  for (const [key, entry] of graphCache.entries()) {
    const ageMs = Date.now() - entry.builtAt;
    cached.push({
      key,
      regionId: entry.graph.regionId || 'hokkaido',
      dateStr: entry.graph.dateStr,
      nodes: entry.graph.stats.nodes,
      routes: entry.graph.stats.routes,
      buildMs: entry.graph.stats.buildMs,
      degraded: Boolean(entry.graph.stats.externalRail?.degraded),
      externalRail: entry.graph.stats.externalRail || null,
      ageSec: Math.round(ageMs / 1000),
      ttlSec: Math.round(entry.ttlMs / 1000),
    });
  }
  return {
    cachedCount: cached.length,
    inflightCount: graphInflight.size,
    railLkgCount: railLkgCache.size,
    cached,
  };
}

export function buildGoogleMapsWalkUrl(fromLat, fromLon, toLat, toLon) {
  return `https://www.google.com/maps/dir/?api=1&travelmode=walking&origin=${fromLat.toFixed(6)},${fromLon.toFixed(6)}&destination=${toLat.toFixed(6)},${toLon.toFixed(6)}`;
}

export function walkMetrics(lat1, lon1, lat2, lon2) {
  const straightM = Math.round(haversineKm(lat1, lon1, lat2, lon2) * 1000);
  const roadM = Math.round(straightM * ROAD_DETOUR_FACTOR);
  const walkSec = Math.max(60, Math.round(roadM / WALK_SPEED_M_PER_SEC));
  return { straightM, roadM, walkSec, walkMin: Math.max(1, Math.round(walkSec / 60)) };
}

export function classifyModeFromOperator(operatorId, routeType) {
  if (
    routeType === 1 ||
    operatorId === 'sapporo_subway' ||
    operatorId === 'yui_rail' ||
    operatorId === 'toei_train' ||
    operatorId.includes('subway')
  ) {
    return 'subway';
  }
  if (
    routeType === 2 ||
    operatorId === 'jr_hokkaido' ||
    operatorId === 'donan_isaribi' ||
    operatorId === 'kumamoto_dentetsu_rail'
  ) {
    return 'train';
  }
  if (
    routeType === 0 ||
    operatorId === 'sapporo_tram' ||
    operatorId === 'hakodate_tram' ||
    operatorId === 'kumamoto_shiden' ||
    operatorId.includes('tram')
  ) {
    return 'tram';
  }
  return 'bus';
}



// === Spatial Grid Helper ===

const CELL_LAT = 0.004; // ~445m
const CELL_LON = 0.0055; // ~445m at 43°N

function cellKey(lat, lon) {
  return `${Math.floor(lat / CELL_LAT)},${Math.floor(lon / CELL_LON)}`;
}

function addNodeToGrid(grid, nodeIdx, lat, lon) {
  const key = cellKey(lat, lon);
  let bucket = grid.get(key);
  if (!bucket) {
    bucket = [];
    grid.set(key, bucket);
  }
  bucket.push(nodeIdx);
}

export function queryGridRadius(grid, nodes, lat, lon, radiusM) {
  const spanLat = Math.max(1, Math.ceil(radiusM / 420));
  const spanLon = Math.max(1, Math.ceil(radiusM / 420));
  const cLat = Math.floor(lat / CELL_LAT);
  const cLon = Math.floor(lon / CELL_LON);
  const hits = [];

  for (let dLat = -spanLat; dLat <= spanLat; dLat++) {
    for (let dLon = -spanLon; dLon <= spanLon; dLon++) {
      const bucket = grid.get(`${cLat + dLat},${cLon + dLon}`);
      if (!bucket) continue;
      for (const idx of bucket) {
        const n = nodes[idx];
        const distM = haversineKm(lat, lon, n.lat, n.lon) * 1000;
        if (distM <= radiusM) {
          hits.push({ nodeIdx: idx, distM });
        }
      }
    }
  }
  hits.sort((a, b) => a.distM - b.distM);
  return hits;
}

/**
 * Builds (and caches per region + JST date) a unified in-memory RAPTOR transit graph
 * combining regional GTFS operators + optional external rail adapter lines.
 */
export async function getOrBuildDailyGraph(
  db,
  jst,
  { regionId = 'hokkaido', includeExternalRail = true } = {}
) {
  const cacheKey = `${regionId}|${jst.dateStr}|${includeExternalRail ? 'full' : 'gtfs'}`;
  const cached = graphCache.get(cacheKey);
  if (cached && Date.now() - cached.builtAt < cached.ttlMs) {
    // Touch recency in bounded LRU cache
    setBoundedMap(graphCache, cacheKey, cached, GRAPH_CACHE_MAX);
    return cached.graph;
  }

  // Single-flight coalescing: concurrent requests share the same in-flight build
  const inflight = graphInflight.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  const buildPromise = buildDailyGraphInternal(db, jst, {
    regionId,
    includeExternalRail,
    cacheKey,
  });
  graphInflight.set(cacheKey, buildPromise);
  try {
    return await buildPromise;
  } finally {
    if (graphInflight.get(cacheKey) === buildPromise) {
      graphInflight.delete(cacheKey);
    }
  }
}

async function buildDailyGraphInternal(db, jst, { regionId, includeExternalRail, cacheKey }) {
  const t0 = Date.now();
  const region = getRegionPlugin(regionId);
  const railAdapter = region?.railAdapter || null;

  const nodes = [];
  const nodeIndexById = new Map();
  const grid = new Map();

  const registerNode = (node) => {
    const existing = nodeIndexById.get(node.id);
    if (existing !== undefined) return existing;
    const idx = nodes.length;
    nodes.push({ ...node, idx, routes: [], transfers: [] });
    nodeIndexById.set(node.id, idx);
    addNodeToGrid(grid, idx, node.lat, node.lon);
    return idx;
  };

  // 1. Register GTFS stops for this region
  const opRows = db.prepare(`SELECT * FROM operators WHERE region_id = ?`).all(regionId);
  const opMap = new Map(opRows.map((o) => [o.operator_id, o]));

  const stopRows = db
    .prepare(
      `SELECT stop_uid, operator_id, name_ja, name_zh, lat, lon, zone_id
       FROM stops WHERE region_id = ?`
    )
    .all(regionId);
  for (const s of stopRows) {
    const op = opMap.get(s.operator_id);
    registerNode({
      id: s.stop_uid,
      mode: classifyModeFromOperator(s.operator_id, null),
      operatorId: s.operator_id,
      operatorNameZh: op?.name_zh || s.operator_id,
      nameJa: s.name_ja,
      nameZh: s.name_zh || s.name_ja,
      lat: s.lat,
      lon: s.lon,
      zoneId: s.zone_id || '',
      stationId: null,
      stopUid: s.stop_uid,
    });
  }

  // 2. Register external rail / subway stations if region defines a railAdapter
  const railNodeByName = new Map();
  const railOperatorIds = railAdapter?.railOperatorIds || [];
  if (railOperatorIds.length > 0) {
    const ph = railOperatorIds.map(() => '?').join(',');
    const trainRows = db
      .prepare(
        `SELECT station_id, operator_id, name_ja, name_zh, station_code, line_color, lat, lon
         FROM train_stations
         WHERE region_id = ? AND operator_id IN (${ph})`
      )
      .all(regionId, ...railOperatorIds);
    for (const s of trainRows) {
      const mode = s.operator_id.includes('subway') ? 'subway' : 'train';
      const idx = registerNode({
        id: s.station_id,
        mode,
        operatorId: s.operator_id,
        operatorNameZh: railAdapter.getOperatorNameZh
          ? railAdapter.getOperatorNameZh(s.operator_id)
          : s.operator_id,
        nameJa: s.name_ja,
        nameZh: s.name_zh,
        stationCode: s.station_code || '',
        lineColor: s.line_color || '#009944',
        lat: s.lat,
        lon: s.lon,
        zoneId: '',
        stationId: s.station_id,
        stopUid: null,
      });
      if (mode === 'train') {
        railNodeByName.set(s.name_ja, idx);
      }
    }
  }

  // Helper to register RAPTOR route patterns (grouped by exact stop sequence)
  const routes = [];
  const patternMap = new Map(); // patternKey -> routeIdx

  const addTripToGraph = (routeMeta, stopIndices, rawDepSecs, rawArrSecs, tripMeta) => {
    if (stopIndices.length < 2) return;
    // Enforce strictly non-decreasing times across stops (handles post-midnight 23:50 -> 00:15 wrap cleanly)
    const depSecs = new Array(stopIndices.length);
    const arrSecs = new Array(stopIndices.length);
    let prevT = rawArrSecs[0] <= rawDepSecs[0] ? rawArrSecs[0] : rawDepSecs[0];
    for (let i = 0; i < stopIndices.length; i++) {
      let a = rawArrSecs[i];
      let d = rawDepSecs[i];
      while (a < prevT) a += 86400;
      while (d < a) d += 86400;
      arrSecs[i] = a;
      depSecs[i] = d;
      prevT = d;
    }
    const patKey = `${routeMeta.routeKey}|${stopIndices.join(',')}`;
    let rIdx = patternMap.get(patKey);
    if (rIdx === undefined) {
      rIdx = routes.length;
      const stopPosMap = new Map();
      for (let i = 0; i < stopIndices.length; i++) {
        // For loop routes (e.g., Sapporo Streetcar), keep first occurrence in map;
        // RAPTOR also checks stopIndices sequentially cleanly
        if (!stopPosMap.has(stopIndices[i])) {
          stopPosMap.set(stopIndices[i], i);
        }
      }
      routes.push({
        idx: rIdx,
        meta: routeMeta,
        stops: stopIndices,
        stopPosMap,
        trips: [],
      });
      patternMap.set(patKey, rIdx);
      const seenStopInRoute = new Set();
      for (let i = 0; i < stopIndices.length; i++) {
        const sIdx = stopIndices[i];
        if (!seenStopInRoute.has(sIdx)) {
          seenStopInRoute.add(sIdx);
          nodes[sIdx].routes.push(rIdx);
        }
      }
    }
    routes[rIdx].trips.push({
      firstDep: depSecs[0],
      depSecs,
      arrSecs,
      meta: tripMeta,
    });
  };

  // 3. Load active GTFS trips for operators in this region
  const routeRows = db
    .prepare(
      `SELECT route_uid, operator_id, short_name, long_name_ja, long_name_zh, color, route_type
       FROM routes WHERE region_id = ?`
    )
    .all(regionId);
  const routeInfoMap = new Map(routeRows.map((r) => [r.route_uid, r]));

  const activeTripUids = new Set();
  const tripMetaMap = new Map();
  for (const op of opRows) {
    const { serviceIds } = getActiveServices(db, op.operator_id, jst.dateStr, jst.weekday);
    if (serviceIds.length === 0) continue;
    const ph = serviceIds.map(() => '?').join(',');
    const tRows = db
      .prepare(
        `SELECT trip_uid, route_uid, headsign_ja, headsign_zh
         FROM trips WHERE operator_id = ? AND service_id IN (${ph})`
      )
      .all(op.operator_id, ...serviceIds);
    for (const t of tRows) {
      activeTripUids.add(t.trip_uid);
      tripMetaMap.set(t.trip_uid, {
        routeUid: t.route_uid,
        operatorId: op.operator_id,
        headsign: t.headsign_zh || t.headsign_ja || '',
      });
    }
  }

  if (activeTripUids.size > 0) {
    let curTripUid = null;
    let curStops = [];
    let curDeps = [];
    let curArrs = [];

    const flushGtfsTrip = () => {
      if (!curTripUid || curStops.length < 2) return;
      const tm = tripMetaMap.get(curTripUid);
      const rInfo = tm ? routeInfoMap.get(tm.routeUid) : null;
      if (!tm || !rInfo) return;
      const op = opMap.get(tm.operatorId);
      const mode = classifyModeFromOperator(tm.operatorId, rInfo.route_type);
      const rNameZh =
        rInfo.long_name_zh || rInfo.long_name_ja || rInfo.short_name || tm.routeUid;

      addTripToGraph(
        {
          routeKey: `gtfs:${tm.routeUid}`,
          mode,
          operatorId: tm.operatorId,
          operatorNameZh: op?.name_zh || tm.operatorId,
          routeUid: tm.routeUid,
          lineId: railAdapter?.getGtfsLineId?.(tm.operatorId) || null,
          routeNameZh: rNameZh,
          shortName: rInfo.short_name || '',
          color: rInfo.color || op?.color || '#2563EB',
          category: mode,
        },
        curStops,
        curDeps,
        curArrs,
        {
          tripUid: curTripUid,
          trainNo: rInfo.short_name || '',
          trainNameZh: rNameZh,
          headsign: tm.headsign,
          category: mode,
        }
      );
    };

    // Use PRIMARY KEY (trip_uid, stop_sequence) point lookups per active trip so
    // building one region's graph never scans other regions' stop_times rows.
    const stByTripStmt = db.prepare(
      `SELECT stop_uid, arrival_sec, departure_sec
       FROM stop_times
       WHERE trip_uid = ?
       ORDER BY stop_sequence`
    );
    for (const tripUid of activeTripUids) {
      curTripUid = tripUid;
      curStops = [];
      curDeps = [];
      curArrs = [];
      for (const row of stByTripStmt.iterate(tripUid)) {
        const nIdx = nodeIndexById.get(row.stop_uid);
        if (nIdx === undefined) continue;
        curStops.push(nIdx);
        curDeps.push(row.departure_sec);
        curArrs.push(row.arrival_sec);
      }
      flushGtfsTrip();
    }
  }

  // 4. Load external rail adapter lines in parallel (if region defines a railAdapter)
  //    with Last-Known-Good fallback and degraded-state tracking.
  let externalRailStats = null;
  if (includeExternalRail) {
    const taskSpecs = railAdapter?.getPlannerRailTasks
      ? railAdapter.getPlannerRailTasks(db, jst)
      : [];

    if (taskSpecs.length === 0) {
      externalRailStats = {
        expected: 0,
        liveOk: 0,
        lkgUsed: 0,
        failed: 0,
        degraded: false,
      };
    } else {
      let liveOk = 0;
      let lkgUsed = 0;
      let failedCount = 0;
      const lineTimetables = [];

      const settled = await Promise.all(
        taskSpecs.map(async (spec) => {
          const fullLkgKey = `${regionId}|${spec.lkgKey}`;
          try {
            const lt = await spec.run();
            if (lt && Array.isArray(lt.trains) && lt.trains.length > 0) {
              putRailLkg(fullLkgKey, lt);
              return { status: 'live', lt, spec };
            }
            const lkg = railLkgCache.get(fullLkgKey);
            if (lkg) return { status: 'lkg', lt: lkg.timetable, spec };
            return { status: 'live', lt, spec };
          } catch {
            const lkg = railLkgCache.get(fullLkgKey);
            if (lkg) return { status: 'lkg', lt: lkg.timetable, spec };
            return { status: 'failed', lt: null, spec };
          }
        })
      );

      for (const r of settled) {
        if (r.status === 'live') {
          liveOk++;
          if (r.lt) lineTimetables.push(r);
        } else if (r.status === 'lkg') {
          lkgUsed++;
          if (r.lt) lineTimetables.push(r);
        } else {
          failedCount++;
        }
      }

      externalRailStats = {
        expected: taskSpecs.length,
        liveOk,
        lkgUsed,
        failed: failedCount,
        degraded: failedCount > 0 || lkgUsed > 0,
      };

      for (const { lt, spec } of lineTimetables) {
        const mode = spec.mode || 'train';
        const opId = spec.operatorId || lt.line.operatorId || 'rail';
        const matchByName = Boolean(spec.matchByName);

        for (const tr of lt.trains || []) {
          const stopIndices = [];
          const depSecs = [];
          const arrSecs = [];
          for (const st of tr.stops || []) {
            let nIdx = st.stationId ? nodeIndexById.get(st.stationId) : undefined;
            if (nIdx === undefined && matchByName) {
              nIdx = railNodeByName.get(st.nameJa);
            }
            if (nIdx === undefined) continue;
            const aSec = st.arrSec ?? st.depSec;
            const dSec = st.depSec ?? st.arrSec;
            if (!Number.isFinite(aSec) || !Number.isFinite(dSec)) continue;
            stopIndices.push(nIdx);
            arrSecs.push(aSec);
            depSecs.push(dSec);
          }
          if (stopIndices.length < 2) continue;

          addTripToGraph(
            {
              routeKey: `rail:${lt.line.id}:${lt.direction}:${tr.category || 'local'}`,
              mode,
              operatorId: opId,
              operatorNameZh: lt.line.operatorNameZh,
              routeUid: null,
              lineId: lt.line.id,
              routeNameZh: lt.line.categoryLabelZh || lt.line.nameZh,
              shortName: '',
              color: tr.color || lt.line.color || '#009944',
              category: tr.category || 'local',
            },
            stopIndices,
            depSecs,
            arrSecs,
            {
              trainNo: tr.trainNo || '',
              trainNameZh: tr.trainNameZh || lt.line.categoryLabelZh,
              headsign: tr.destinationZh || '',
              category: tr.category || 'local',
              seatBadges: tr.seatBadges || [],
              platformNo: tr.platformNo || '',
            }
          );
        }
      }
    }
  }

  // Sort trips in every route pattern by departure time for fast binary/linear scan
  for (const r of routes) {
    r.trips.sort((a, b) => a.firstDep - b.firstDep);
  }

  // 5. Build spatial footpath transfer graph (<= 420m)
  // Keep top nearest cross-stop transfer edges per node so RAPTOR remains blazingly fast
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    if (a.routes.length === 0) continue;
    const nearby = queryGridRadius(grid, nodes, a.lat, a.lon, TRANSFER_MAX_STRAIGHT_M);
    const transfers = [];
    const seenSig = new Set();
    for (const h of nearby) {
      if (h.nodeIdx === i) continue;
      const b = nodes[h.nodeIdx];
      if (b.routes.length === 0) continue;
      // Preserve distinct platforms / directions of the same stop name (e.g. Platform 1 vs 2 at hubs);
      // only deduplicate sibling poles that serve the exact same route set.
      const sig = `${b.operatorId}|${b.nameJa}|${b.routes.join(',')}`;
      if (b.mode === 'bus' && seenSig.has(sig)) continue;
      seenSig.add(sig);

      const wm = walkMetrics(a.lat, a.lon, b.lat, b.lon);
      // Realistic transfer buffer (2.5 min bus/tram, 4 min subway/JR)
      const minBuf = b.mode === 'train' || b.mode === 'subway' ? 240 : 150;
      transfers.push({
        toNodeIdx: h.nodeIdx,
        walkSec: Math.max(minBuf, wm.walkSec + 60),
        roadM: wm.roadM,
      });
      if (transfers.length >= 36) break;
    }
    a.transfers = transfers;
  }

  const isDegraded = Boolean(externalRailStats?.degraded);
  const ttlMs = isDegraded ? GRAPH_TTL_DEGRADED_MS : GRAPH_TTL_OK_MS;

  const graph = {
    regionId,
    dateStr: jst.dateStr,
    nodes,
    nodeIndexById,
    routes,
    grid,
    stats: {
      nodes: nodes.length,
      routes: routes.length,
      buildMs: Date.now() - t0,
      externalRail: externalRailStats,
    },
  };

  // Bounded LRU cache eviction across regions
  setBoundedMap(graphCache, cacheKey, { graph, builtAt: Date.now(), ttlMs }, GRAPH_CACHE_MAX);
  return graph;
}

/**
 * Finds access/egress stops around an arbitrary coordinate, expanding radius if rural.
 */
export function findAccessNodes(graph, lat, lon) {
  let hits = queryGridRadius(graph.grid, graph.nodes, lat, lon, 900).filter(
    (h) => graph.nodes[h.nodeIdx].routes.length > 0
  );
  if (hits.length < 6) {
    hits = queryGridRadius(graph.grid, graph.nodes, lat, lon, 2200).filter(
      (h) => graph.nodes[h.nodeIdx].routes.length > 0
    );
  }
  if (hits.length < 2) {
    hits = queryGridRadius(graph.grid, graph.nodes, lat, lon, 5000).filter(
      (h) => graph.nodes[h.nodeIdx].routes.length > 0
    );
  }

  // Always include rail/subway/tram hubs within radius + nearest unique bus stops (cap at 55)
  const picked = [];
  const seen = new Set();
  for (const h of hits) {
    const n = graph.nodes[h.nodeIdx];
    if (n.mode !== 'bus') {
      seen.add(h.nodeIdx);
      picked.push(h);
    }
  }
  for (const h of hits) {
    if (seen.has(h.nodeIdx)) continue;
    seen.add(h.nodeIdx);
    picked.push(h);
    if (picked.length >= 55) break;
  }
  return picked.map((h) => {
    const n = graph.nodes[h.nodeIdx];
    const wm = walkMetrics(lat, lon, n.lat, n.lon);
    // Boarding buffer (60s bus/tram, 120s rail/subway)
    const boardBuf = n.mode === 'train' || n.mode === 'subway' ? 120 : 60;
    return {
      nodeIdx: h.nodeIdx,
      walkSec: wm.walkSec + boardBuf,
      roadM: wm.roadM,
      walkMin: wm.walkMin,
    };
  });
}
