import { Router } from 'express';
import { planHokkaidoTrips, searchPlaces } from '../planner.mjs';
import { getRegionPlugin } from '../../regions/registry.mjs';

export function createPlannerRouter({ db, parseJstQuery }) {
  const router = Router();

  const resolveCtx = (req) => {
    const region = req.region || getRegionPlugin('hokkaido');
    const activeDb = req.regionDb || db;
    return { region, regionId: region?.id || 'hokkaido', db: activeDb };
  };

  router.get('/places', async (req, res) => {
    const { regionId, db: activeDb } = resolveCtx(req);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : null;
    const lon = req.query.lon !== undefined ? Number(req.query.lon) : null;
    const limit = Math.min(40, Math.max(1, Number(req.query.limit) || 18));
    const allowExternal = req.query.external !== '0';
    const sort = req.query.sort === 'distance' ? 'distance' : 'relevance';
    try {
      const places = await searchPlaces(activeDb, {
        regionId,
        q,
        category,
        lat: Number.isFinite(lat) ? lat : null,
        lon: Number.isFinite(lon) ? lon : null,
        limit,
        allowExternal,
        sort,
      });
      res.json({ places, count: places.length });
    } catch (err) {
      res.status(500).json({ error: `地點搜尋失敗：${err.message}` });
    }
  });

  router.get('/plan', async (req, res) => {
    const { regionId, db: activeDb } = resolveCtx(req);
    const jst = parseJstQuery(req);
    const fromLat = Number(req.query.fromLat);
    const fromLon = Number(req.query.fromLon);
    const toLat = Number(req.query.toLat);
    const toLon = Number(req.query.toLon);
    if (
      !Number.isFinite(fromLat) ||
      !Number.isFinite(fromLon) ||
      !Number.isFinite(toLat) ||
      !Number.isFinite(toLon)
    ) {
      return res
        .status(400)
        .json({ error: 'Missing required coordinates: fromLat, fromLon, toLat, toLon' });
    }
    const fromNameZh = typeof req.query.fromName === 'string' ? req.query.fromName.trim() : '出發地';
    const toNameZh = typeof req.query.toName === 'string' ? req.query.toName.trim() : '目的地';
    const includeExternalRail = req.query.rail !== '0';
    const preference =
      typeof req.query.preference === 'string'
        ? req.query.preference.trim()
        : typeof req.query.sort === 'string'
          ? req.query.sort.trim()
          : 'best';
    try {
      const data = await planHokkaidoTrips(activeDb, {
        regionId,
        fromLat,
        fromLon,
        fromNameZh: fromNameZh || '出發地',
        toLat,
        toLon,
        toNameZh: toNameZh || '目的地',
        jst,
        includeExternalRail,
        preference,
      });
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: `路線規劃失敗：${err.message}` });
    }
  });

  return router;
}
