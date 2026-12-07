import { Router } from 'express';
import { normalizeSearchText } from '../db.mjs';
import { getRegionPlugin } from '../../regions/registry.mjs';
import {
  getLiveVehicles,
  getRouteLiveDetail,
  getStopLiveArrivals,
  haversineKm,
} from '../dynamics.mjs';
import { getRealtimeSnapshot, pollAllRealtimeFeeds } from '../realtime.mjs';

export function createBusRouter({ db, parseJstQuery, streamHub = null }) {
  const router = Router();

  const resolveCtx = (req) => {
    const region = req.region || getRegionPlugin('hokkaido');
    const activeDb = req.regionDb || db;
    return { region, regionId: region?.id || 'hokkaido', db: activeDb };
  };

  // Regional overview & areas
  router.get('/overview', (req, res) => {
    const { region, regionId, db: activeDb } = resolveCtx(req);
    const jst = parseJstQuery(req);
    const stats = activeDb
      .prepare(
        `SELECT COUNT(*) AS operators,
                COALESCE(SUM(route_count), 0) AS routes,
                COALESCE(SUM(stop_count), 0) AS stops,
                COALESCE(SUM(trip_count), 0) AS trips
         FROM operators WHERE region_id = ?`
      )
      .get(regionId);
    const trainStationCount =
      activeDb
        .prepare(`SELECT COUNT(*) AS cnt FROM train_stations WHERE region_id = ?`)
        .get(regionId)?.cnt || 0;
    const rt = getRealtimeSnapshot({ regionId });
    res.json({
      region: region.meta,
      areas: region.areas || [],
      quickCities: region.quickCities || [],
      popularPresets: region.popularPresets || [],
      jst,
      stats: {
        ...stats,
        trainStations: trainStationCount,
        trainLines: region.railAdapter?.lines?.length || 0,
        realtimeFeeds: rt.feeds.length,
        realtimeVehicles: rt.vehicles.length,
      },
    });
  });

  // Operators list
  router.get('/operators', (req, res) => {
    const { regionId, db: activeDb } = resolveCtx(req);
    const area = typeof req.query.area === 'string' ? req.query.area : 'all';
    const rows =
      area && area !== 'all'
        ? activeDb
            .prepare(
              `SELECT * FROM operators WHERE region_id = ? AND area_id = ? ORDER BY route_count DESC`
            )
            .all(regionId, area)
        : activeDb
            .prepare(`SELECT * FROM operators WHERE region_id = ? ORDER BY route_count DESC`)
            .all(regionId);
    res.json({ operators: rows });
  });

  // Routes search (supports full-width / half-width NFKC normalization & multi-token queries)
  router.get('/routes', (req, res) => {
    const { region, regionId, db: activeDb } = resolveCtx(req);
    const qRaw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const qNorm = normalizeSearchText(qRaw);
    const area = typeof req.query.area === 'string' ? req.query.area : 'all';
    const operator = typeof req.query.operator === 'string' ? req.query.operator : '';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

    const conds = [`r.region_id = ?`];
    const params = [regionId];

    if (operator) {
      conds.push(`r.operator_id = ?`);
      params.push(operator);
    } else if (area && area !== 'all') {
      conds.push(`o.area_id = ?`);
      params.push(area);
    }

    if (qNorm) {
      const tokens = qNorm.split(' ').filter(Boolean);
      for (const tok of tokens) {
        conds.push(`r.search_norm LIKE ?`);
        params.push(`%${tok}%`);
      }
    }

    const orderExact = qNorm
      ? `CASE WHEN lower(r.short_name) = ? THEN 0 WHEN r.search_norm LIKE ? THEN 1 ELSE 2 END,`
      : '';
    const orderParams = qNorm ? [qNorm, `${qNorm}%`] : [];

    const sql = `
      SELECT r.route_uid, r.operator_id, r.route_id, r.short_name,
             r.long_name_ja, r.long_name_zh, r.long_name_en, r.color,
             o.name_zh AS operator_name_zh, o.name_ja AS operator_name_ja,
             o.area_id, o.color AS operator_color, o.has_gtfs_rt,
             (SELECT COUNT(*) FROM trips t WHERE t.route_uid = r.route_uid) AS trip_count
      FROM routes r
      JOIN operators o ON r.operator_id = o.operator_id
      WHERE ${conds.join(' AND ')}
      ORDER BY ${orderExact} trip_count DESC, o.has_gtfs_rt DESC, r.long_name_ja ASC
      LIMIT ?
    `;
    params.push(...orderParams, limit);

    const routes = activeDb
      .prepare(sql)
      .all(...params)
      .map((r) => ({
        routeUid: r.route_uid,
        operatorId: r.operator_id,
        operatorNameZh: r.operator_name_zh,
        operatorNameJa: r.operator_name_ja,
        areaId: r.area_id,
        shortName: r.short_name,
        longNameJa: r.long_name_ja,
        longNameZh: r.long_name_zh || r.long_name_ja,
        longNameEn: r.long_name_en || '',
        color: r.color || r.operator_color || '#2563EB',
        tripCount: r.trip_count,
        isLiveSource:
          Boolean(region?.operatorHooks?.isLiveOperator?.(r.operator_id)) || r.has_gtfs_rt === 1,
      }));

    res.json({ routes, count: routes.length });
  });

  // Route live detail & dynamic timeline
  router.get('/routes/:routeUid', async (req, res) => {
    const { region, regionId, db: activeDb } = resolveCtx(req);
    const jst = parseJstQuery(req);
    const routeUid = req.params.routeUid;
    if (region?.operatorHooks?.isCustomRoute?.(routeUid)) {
      try {
        const detail = await region.operatorHooks.getRouteLiveDetail(activeDb, routeUid, jst);
        if (!detail) return res.status(404).json({ error: 'Route not found' });
        return res.json(detail);
      } catch (err) {
        const label = region.operatorHooks.customRouteErrorLabel || '無法連線至即時系統';
        return res.status(502).json({ error: `${label}：${err.message}` });
      }
    }
    const detail = getRouteLiveDetail(activeDb, routeUid, jst, { regionId });
    if (!detail) {
      return res.status(404).json({ error: 'Route not found' });
    }
    res.json(detail);
  });

  // Stops search (by NFKC normalized keyword OR nearby lat/lon)
  router.get('/stops', (req, res) => {
    const { regionId, db: activeDb } = resolveCtx(req);
    const qRaw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const qNorm = normalizeSearchText(qRaw);
    const area = typeof req.query.area === 'string' ? req.query.area : 'all';
    const operator = typeof req.query.operator === 'string' ? req.query.operator : '';
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : null;
    const lon = req.query.lon !== undefined ? Number(req.query.lon) : null;
    const radiusKm = Math.min(20, Math.max(0.2, Number(req.query.radius) || 2.5));
    const limit = Math.min(80, Math.max(1, Number(req.query.limit) || 40));

    const conds = [`s.region_id = ?`];
    const params = [regionId];

    if (operator) {
      conds.push(`s.operator_id = ?`);
      params.push(operator);
    } else if (area && area !== 'all') {
      conds.push(`o.area_id = ?`);
      params.push(area);
    }

    if (qNorm) {
      const tokens = qNorm.split(' ').filter(Boolean);
      for (const tok of tokens) {
        conds.push(`s.search_norm LIKE ?`);
        params.push(`%${tok}%`);
      }
    }

    if (Number.isFinite(lat) && Number.isFinite(lon) && !qNorm) {
      const dLat = radiusKm / 111;
      const dLon = radiusKm / (111 * Math.cos((lat * Math.PI) / 180));
      conds.push(`s.lat BETWEEN ? AND ? AND s.lon BETWEEN ? AND ?`);
      params.push(lat - dLat, lat + dLat, lon - dLon, lon + dLon);
    }

    const sql = `
      SELECT s.stop_uid, s.operator_id, s.stop_id, s.name_ja, s.name_zh, s.name_en,
             s.lat, s.lon, s.platform_code,
             o.name_zh AS operator_name_zh, o.name_ja AS operator_name_ja,
             o.area_id, o.color AS operator_color
      FROM stops s
      JOIN operators o ON s.operator_id = o.operator_id
      WHERE ${conds.join(' AND ')}
      LIMIT ?
    `;
    params.push(Number.isFinite(lat) && Number.isFinite(lon) ? 300 : limit);

    let stops = activeDb
      .prepare(sql)
      .all(...params)
      .map((s) => ({
        stopUid: s.stop_uid,
        operatorId: s.operator_id,
        operatorNameZh: s.operator_name_zh,
        operatorNameJa: s.operator_name_ja,
        operatorColor: s.operator_color,
        areaId: s.area_id,
        nameJa: s.name_ja,
        nameZh: s.name_zh || s.name_ja,
        nameEn: s.name_en || '',
        lat: s.lat,
        lon: s.lon,
        platformCode: s.platform_code || '',
        distanceKm:
          Number.isFinite(lat) && Number.isFinite(lon)
            ? Math.round(haversineKm(lat, lon, s.lat, s.lon) * 1000) / 1000
            : null,
      }));

    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      stops = stops
        .filter((s) => s.distanceKm <= radiusKm)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, limit);
    }

    res.json({ stops, count: stops.length });
  });

  // Stop live arrival board (supports GTFS-JP/RT SQLite stops and regional custom operator hooks)
  router.get('/stops/:stopUid/arrivals', async (req, res) => {
    const { region, regionId, db: activeDb } = resolveCtx(req);
    const jst = parseJstQuery(req);
    const stopUid = req.params.stopUid;
    if (region?.operatorHooks?.isCustomStop?.(stopUid)) {
      try {
        const data = await region.operatorHooks.getStopLiveArrivals(activeDb, stopUid, jst);
        if (!data) return res.status(404).json({ error: 'Stop not found' });
        return res.json(data);
      } catch (err) {
        const label = region.operatorHooks.customStopErrorLabel || '無法取得即時站牌時刻表';
        return res.status(502).json({ error: `${label}：${err.message}` });
      }
    }
    const data = getStopLiveArrivals(activeDb, stopUid, jst, { regionId });
    if (!data) {
      return res.status(404).json({ error: 'Stop not found' });
    }
    res.json(data);
  });

  // Live vehicles on map (GTFS-RT + JST schedule-interpolated)
  router.get('/vehicles', (req, res) => {
    const { regionId, db: activeDb } = resolveCtx(req);
    const jst = parseJstQuery(req);
    const area = typeof req.query.area === 'string' ? req.query.area : 'all';
    const operator = typeof req.query.operator === 'string' ? req.query.operator : '';
    const routeUid = typeof req.query.routeUid === 'string' ? req.query.routeUid : '';
    const limit = Math.min(400, Math.max(10, Number(req.query.limit) || 220));
    let bbox = null;
    if (typeof req.query.bbox === 'string') {
      const parts = req.query.bbox.split(',').map(Number);
      if (parts.length === 4 && parts.every(Number.isFinite)) {
        bbox = parts;
      }
    }

    const vehicles = getLiveVehicles(activeDb, {
      regionId,
      area,
      operator,
      routeUid,
      bbox,
      limit,
      jst,
    });
    res.json({
      jst,
      count: vehicles.length,
      gtfsRtCount: vehicles.filter((v) => v.source === 'gtfs-rt').length,
      scheduleCount: vehicles.filter((v) => v.source === 'gtfs-schedule').length,
      vehicles,
    });
  });

  // Raw GTFS-RT live feeds for active region
  router.get('/realtime/gtfs-rt', async (req, res) => {
    const { regionId } = resolveCtx(req);
    if (req.query.refresh === '1') {
      await pollAllRealtimeFeeds({ regionId });
    }
    res.json(getRealtimeSnapshot({ regionId }));
  });

  // Scoped SSE live streams (push ONLY when meaningful live state changes)
  if (streamHub) {
    router.get('/stream/routes/:routeUid', (req, res) => {
      const { regionId } = resolveCtx(req);
      streamHub.subscribeHttp(req, res, {
        kind: 'route',
        targetId: req.params.routeUid,
        regionId,
      });
    });
    router.get('/stream/stops/:stopUid', (req, res) => {
      const { regionId } = resolveCtx(req);
      streamHub.subscribeHttp(req, res, {
        kind: 'stop',
        targetId: req.params.stopUid,
        regionId,
      });
    });
    router.get('/stream/realtime', (req, res) => {
      const { regionId } = resolveCtx(req);
      streamHub.subscribeHttp(req, res, { kind: 'realtime', regionId });
    });
  }

  return router;
}
