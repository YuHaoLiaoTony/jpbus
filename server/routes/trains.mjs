import { Router } from 'express';
import { normalizeSearchText } from '../db.mjs';
import { haversineKm } from '../dynamics.mjs';
import { getRegionPlugin } from '../../regions/registry.mjs';

const EMPTY_OPERATION_STATUS = {
  hasDisruption: false,
  statusZh: '無外部鐵道運行情報',
  statusText: '',
  items: [],
  updatedAt: null,
};

export function createTrainsRouter({ db, parseJstQuery }) {
  const router = Router();

  const resolveCtx = (req) => {
    const region = req.region || getRegionPlugin('hokkaido');
    const activeDb = req.regionDb || db;
    return {
      region,
      regionId: region?.id || 'hokkaido',
      rail: region?.railAdapter || null,
      db: activeDb,
    };
  };

  router.get('/status', async (req, res) => {
    const { rail } = resolveCtx(req);
    const operationStatus = rail?.getOperationStatus
      ? await rail.getOperationStatus()
      : EMPTY_OPERATION_STATUS;
    res.json({ operationStatus });
  });

  router.get('/overview', async (req, res) => {
    const { region, regionId, rail, db: activeDb } = resolveCtx(req);
    const jst = parseJstQuery(req);

    const byArea = {};
    for (const a of region?.areas || []) {
      if (a.id && a.id !== 'all' && a.id !== 'express') {
        byArea[a.id] = 0;
      }
    }
    const areaCounts = activeDb
      .prepare(
        `SELECT area_id, COUNT(*) AS cnt FROM train_stations WHERE region_id = ? GROUP BY area_id`
      )
      .all(regionId);
    let totalStations = 0;
    for (const row of areaCounts) {
      byArea[row.area_id] = row.cnt;
      totalStations += row.cnt;
    }

    const featuredRows = activeDb
      .prepare(
        `SELECT station_id, area_id, operator_id, name_ja, name_zh, name_kana, name_en,
                station_code, line_color, lat, lon, is_major, directions_json
         FROM train_stations
         WHERE region_id = ? AND is_major >= 80
         ORDER BY is_major DESC, name_ja ASC
         LIMIT 28`
      )
      .all(regionId);

    const operationStatus = rail?.getOperationStatus
      ? await rail.getOperationStatus()
      : EMPTY_OPERATION_STATUS;
    const getOpNameZh = (opId) =>
      rail?.getOperatorNameZh ? rail.getOperatorNameZh(opId) : opId;

    res.json({
      jst,
      stats: {
        stations: totalStations,
        lines: rail?.lines?.length || 0,
        byArea,
      },
      operationStatus,
      featuredStations: featuredRows.map((s) => ({
        stationId: s.station_id,
        areaId: s.area_id,
        operatorId: s.operator_id,
        operatorNameZh: getOpNameZh(s.operator_id),
        nameJa: s.name_ja,
        nameZh: s.name_zh,
        nameKana: s.name_kana,
        nameEn: s.name_en,
        stationCode: s.station_code,
        lineColor: s.line_color,
        lat: s.lat,
        lon: s.lon,
        isMajor: s.is_major,
        directionCount: JSON.parse(s.directions_json || '[]').length,
      })),
    });
  });

  router.get('/stations', (req, res) => {
    const { regionId, rail, db: activeDb } = resolveCtx(req);
    const qRaw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const qNorm = normalizeSearchText(qRaw);
    const area = typeof req.query.area === 'string' ? req.query.area : 'all';
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : null;
    const lon = req.query.lon !== undefined ? Number(req.query.lon) : null;
    const radiusKm = Math.min(80, Math.max(1, Number(req.query.radius) || 20));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

    const conds = [`region_id = ?`];
    const params = [regionId];

    if (area && area !== 'all' && area !== 'express') {
      conds.push(`area_id = ?`);
      params.push(area);
    }

    if (qNorm) {
      const tokens = qNorm.split(' ').filter(Boolean);
      for (const tok of tokens) {
        conds.push(`search_norm LIKE ?`);
        params.push(`%${tok}%`);
      }
    }

    if (Number.isFinite(lat) && Number.isFinite(lon) && !qNorm) {
      const dLat = radiusKm / 111;
      const dLon = radiusKm / (111 * Math.cos((lat * Math.PI) / 180));
      conds.push(`lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?`);
      params.push(lat - dLat, lat + dLat, lon - dLon, lon + dLon);
    }

    const orderSql = qNorm
      ? `CASE WHEN lower(name_ja) = ? OR lower(name_zh) = ? OR lower(station_code) = ? THEN 0 WHEN search_norm LIKE ? THEN 1 ELSE 2 END, is_major DESC, name_ja ASC`
      : `is_major DESC, name_ja ASC`;
    const orderParams = qNorm ? [qNorm, qNorm, qNorm, `${qNorm}%`] : [];

    const sql = `
      SELECT station_id, area_id, operator_id, name_ja, name_zh, name_kana, name_en,
             station_code, line_color, lat, lon, is_major, directions_json
      FROM train_stations
      WHERE ${conds.join(' AND ')}
      ORDER BY ${orderSql}
      LIMIT ?
    `;
    params.push(...orderParams, Number.isFinite(lat) && Number.isFinite(lon) ? 200 : limit);

    const getOpNameZh = (opId) =>
      rail?.getOperatorNameZh ? rail.getOperatorNameZh(opId) : opId;

    let stations = activeDb
      .prepare(sql)
      .all(...params)
      .map((s) => {
        const dirs = JSON.parse(s.directions_json || '[]');
        return {
          stationId: s.station_id,
          areaId: s.area_id,
          operatorId: s.operator_id,
          operatorNameZh: getOpNameZh(s.operator_id),
          nameJa: s.name_ja,
          nameZh: s.name_zh,
          nameKana: s.name_kana,
          nameEn: s.name_en,
          stationCode: s.station_code,
          lineColor: s.line_color,
          lat: s.lat,
          lon: s.lon,
          isMajor: s.is_major,
          directionCount: dirs.length,
          lineSummary: [...new Set(dirs.map((d) => d.lineNameZh || d.lineName))].slice(0, 3),
          distanceKm:
            Number.isFinite(lat) && Number.isFinite(lon)
              ? Math.round(haversineKm(lat, lon, s.lat, s.lon) * 1000) / 1000
              : null,
        };
      });

    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      stations = stations
        .filter((s) => s.distanceKm <= radiusKm)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, limit);
    }

    res.json({ stations, count: stations.length });
  });

  router.get('/stations/:stationId/timetable', async (req, res) => {
    const { rail, db: activeDb } = resolveCtx(req);
    if (!rail?.getStationTimetable) {
      return res.status(404).json({ error: 'Train station not found' });
    }
    const jst = parseJstQuery(req);
    const stationId = req.params.stationId;
    const dirIdx = Number(req.query.dirIdx) || 0;
    try {
      const data = await rail.getStationTimetable(activeDb, stationId, { dirIdx, jst });
      if (!data) return res.status(404).json({ error: 'Train station not found' });
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: `無法取得鐵道車站時刻表：${err.message}` });
    }
  });

  router.get('/lines', (req, res) => {
    const { rail } = resolveCtx(req);
    const area = typeof req.query.area === 'string' ? req.query.area : 'all';
    const qNorm = normalizeSearchText(typeof req.query.q === 'string' ? req.query.q : '');

    let lines = rail?.lines || [];
    if (area && area !== 'all' && area !== 'express') {
      lines = lines.filter((l) => l.areaId === area);
    }
    if (qNorm) {
      const tokens = qNorm.split(' ').filter(Boolean);
      lines = lines.filter((l) => {
        const hay = normalizeSearchText(
          l.nameZh,
          l.nameJa,
          l.sectionZh,
          l.categoryLabelZh,
          l.operatorNameZh
        );
        return tokens.every((t) => hay.includes(t));
      });
    }

    res.json({
      count: lines.length,
      lines: lines.map((l) => ({
        id: l.id,
        areaId: l.areaId,
        operatorNameZh: l.operatorNameZh,
        category: l.category,
        categoryLabelZh: l.categoryLabelZh,
        nameZh: l.nameZh,
        nameJa: l.nameJa,
        sectionZh: l.sectionZh,
        downLabelZh: l.downLabelZh,
        upLabelZh: l.upLabelZh,
        color: l.color,
        featured: Boolean(l.featured),
      })),
    });
  });

  router.get('/lines/:lineId/timetable', async (req, res) => {
    const { rail, db: activeDb } = resolveCtx(req);
    if (!rail?.getLineTimetable) {
      return res.status(404).json({ error: 'Train line not found' });
    }
    const jst = parseJstQuery(req);
    const lineId = req.params.lineId;
    const direction = req.query.direction === 'up' ? 'up' : 'down';
    try {
      const data = await rail.getLineTimetable(activeDb, lineId, { direction, jst });
      if (!data) return res.status(404).json({ error: 'Train line not found' });
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: `無法取得鐵道路線時刻表：${err.message}` });
    }
  });

  // Point-to-point direct train search (from station -> to station)
  router.get('/search', async (req, res) => {
    const { rail, db: activeDb } = resolveCtx(req);
    const jst = parseJstQuery(req);
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    if (!from || !to) {
      return res.status(400).json({ error: 'Missing required query parameters: from, to' });
    }
    if (from === to) {
      return res.status(400).json({ error: '出發站與抵達站不能相同' });
    }
    if (!rail?.searchDirect) {
      return res.status(404).json({ error: 'Train station not found' });
    }
    try {
      const data = await rail.searchDirect(activeDb, { fromStationId: from, toStationId: to, jst });
      if (!data) return res.status(404).json({ error: 'Train station not found' });
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: `無法查詢區間直達火車時刻：${err.message}` });
    }
  });

  // Official regional rail/subway/tram fare lookup between two stations
  router.get('/fare', async (req, res) => {
    const { regionId, rail, db: activeDb } = resolveCtx(req);
    const jst = parseJstQuery(req);
    const fromParam = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const toParam = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    if (!fromParam || !toParam) {
      return res.status(400).json({ error: 'Missing required query parameters: from, to' });
    }
    if (!rail?.getFare) {
      return res.status(404).json({ error: '無法取得此區間票價資料' });
    }

    const resolveStation = (val) => {
      const byId = activeDb
        .prepare(
          `SELECT station_id, operator_id, name_ja, name_zh FROM train_stations
           WHERE region_id = ? AND station_id = ? LIMIT 1`
        )
        .get(regionId, val);
      if (byId) {
        return {
          stationId: byId.station_id,
          operatorId: byId.operator_id,
          nameJa: byId.name_ja,
          nameZh: byId.name_zh,
        };
      }
      const byName = activeDb
        .prepare(
          `SELECT station_id, operator_id, name_ja, name_zh FROM train_stations
           WHERE region_id = ? AND name_ja = ?
           ORDER BY CASE WHEN operator_id NOT LIKE '%subway%' AND operator_id NOT LIKE '%tram%' THEN 0 ELSE 1 END
           LIMIT 1`
        )
        .get(regionId, val);
      if (byName) {
        return {
          stationId: byName.station_id,
          operatorId: byName.operator_id,
          nameJa: byName.name_ja,
          nameZh: byName.name_zh,
        };
      }
      return { stationId: '', operatorId: rail.railOperatorIds?.[0] || '', nameJa: val, nameZh: val };
    };
    const fromSt = resolveStation(fromParam);
    const toSt = resolveStation(toParam);
    if (
      (fromSt.stationId && fromSt.stationId === toSt.stationId) ||
      (!fromSt.stationId && fromSt.nameJa === toSt.nameJa)
    ) {
      return res.status(400).json({ error: '出發站與抵達站不能相同' });
    }

    const fare = await rail.getFare(activeDb, fromSt, toSt, jst);
    if (!fare) {
      return res.status(404).json({ error: '無法取得此區間票價資料' });
    }
    res.json({
      from: { nameJa: fromSt.nameJa, nameZh: fromSt.nameZh },
      to: { nameJa: toSt.nameJa, nameZh: toSt.nameZh },
      fare,
    });
  });

  return router;
}
