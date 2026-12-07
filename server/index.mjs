import express, { Router } from 'express';
import cors from 'cors';
import compression from 'compression';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, getRegionDb, backfillSearchNorm, syncRegionPois } from './db.mjs';
import {
  REGIONS,
  getActiveRegionPlugins,
  getRegionPlugin,
} from '../regions/registry.mjs';
import { getJstContext } from './dynamics.mjs';
import { startRealtimePoller } from './realtime.mjs';
import { ingestRegion } from './ingest.mjs';
import {
  getGraphHealth,
  getOrBuildDailyGraph,
  invalidateGraphCache,
} from './planner.mjs';
import { createBusRouter } from './routes/bus.mjs';
import { createTrainsRouter } from './routes/trains.mjs';
import { createPlannerRouter } from './routes/planner.mjs';
import { createTilesRouter } from './routes/tiles.mjs';
import { createLiveStreamHub } from './sse.mjs';
import { createRateLimiter } from './rate_limit.mjs';
import { startWeeklyRefreshScheduler } from './scheduler.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3001);

function parseJstQuery(req) {
  const date = typeof req.query.date === 'string' ? req.query.date : null;
  const time = typeof req.query.time === 'string' ? req.query.time : null;
  return getJstContext(date, time);
}

const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function timingSafeTokenEquals(provided, expected) {
  const a = crypto.createHash('sha256').update(String(provided)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

function checkAdminAuth(req) {
  const expected = (process.env.JPBUS_ADMIN_TOKEN || '').trim();
  if (expected) {
    const authHeader = String(req.headers.authorization || '').trim();
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const headerToken = String(req.headers['x-admin-token'] || '').trim();
    const provided = bearer || headerToken;
    if (!provided || !timingSafeTokenEquals(provided, expected)) {
      return { ok: false, status: 401, error: 'Unauthorized: valid admin token required' };
    }
    return { ok: true };
  }

  const remoteAddr = req.socket?.remoteAddress || '';
  const hasForwarded = Boolean(req.headers['x-forwarded-for'] || req.headers.forwarded);
  if (!LOOPBACK_ADDRS.has(remoteAddr) || hasForwarded) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: admin refresh requires direct localhost access or JPBUS_ADMIN_TOKEN',
    };
  }
  return { ok: true };
}

export function createApp({
  db = getDb(),
  startPoller = true,
  syncHakobus = true,
  syncTrains = true,
  enableRateLimit = true,
  enableWeeklyRefresh = process.env.NODE_ENV === 'production' &&
    process.env.JPBUS_AUTO_INGEST !== '0',
} = {}) {
  const app = express();
  const defaultDb = getDb();
  const useCustomDb = db !== defaultDb;
  const resolveDbForRegion = (regionId) => (useCustomDb ? db : getRegionDb(regionId));

  const streamHub = createLiveStreamHub({ db });
  app.locals.streamHub = streamHub;
  let refreshInFlight = false;

  async function runFullRefresh({ force = false, regionId = null } = {}) {
    if (refreshInFlight) {
      return { ok: false, skipped: true, error: 'Refresh already in progress' };
    }
    refreshInFlight = true;
    try {
      const forceFlag = Boolean(force);
      const plugins = regionId
        ? [getRegionPlugin(regionId)].filter(Boolean)
        : getActiveRegionPlugins();
      const results = [];
      let hakobus = null;
      let trains = null;
      for (const plugin of plugins) {
        const regDb = resolveDbForRegion(plugin.id);
        const regResults = await ingestRegion(plugin.id, { force: forceFlag });
        results.push(...regResults);
        for (const syncTask of plugin.startupSyncs || []) {
          const out = await syncTask.run(regDb);
          if (syncTask.id === 'hakobus') hakobus = out;
        }
        if (plugin.railAdapter?.syncCatalog) {
          const out = await plugin.railAdapter.syncCatalog(regDb, { force: forceFlag });
          if (plugin.id === 'hokkaido') trains = out;
        }
      }
      invalidateGraphCache(regionId || null);
      return { ok: true, results, hakobus, trains };
    } finally {
      refreshInFlight = false;
    }
  }

  const weeklyScheduler = startWeeklyRefreshScheduler({
    runRefresh: ({ force }) => runFullRefresh({ force }),
    enabled: enableWeeklyRefresh,
  });
  app.locals.weeklyScheduler = weeklyScheduler;
  app.set('trust proxy', 1);
  app.set('etag', false);
  app.use(cors());
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (req.path.startsWith('/tiles/') || req.path.includes('/stream/')) return false;
        return compression.filter(req, res);
      },
    })
  );
  app.use(express.json());

  // Enforce strict no-cache on all dynamic API responses
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  backfillSearchNorm(db);
  for (const plugin of getActiveRegionPlugins()) {
    if (plugin.pois?.length) {
      syncRegionPois(resolveDbForRegion(plugin.id), plugin.id, plugin.pois);
    }
  }

  if (startPoller) {
    startRealtimePoller();
  }
  if (syncHakobus) {
    // Run regional startup syncs (e.g. Hakodate Bus live catalog) on startup & every 12h
    const runStartupSyncs = () => {
      for (const plugin of getActiveRegionPlugins()) {
        const regDb = resolveDbForRegion(plugin.id);
        for (const task of plugin.startupSyncs || []) {
          Promise.resolve(task.run(regDb)).catch(() => {});
        }
      }
    };
    runStartupSyncs();
    setInterval(runStartupSyncs, 12 * 3600 * 1000).unref();
  }
  if (syncTrains) {
    // Sync regional rail catalogs on startup & warm up today's planner graph
    const runRailSyncs = (invalidateFirst = false) => {
      for (const plugin of getActiveRegionPlugins()) {
        if (!plugin.railAdapter?.syncCatalog) continue;
        const regDb = resolveDbForRegion(plugin.id);
        Promise.resolve(plugin.railAdapter.syncCatalog(regDb))
          .then(() => {
            if (invalidateFirst) invalidateGraphCache(plugin.id);
            return getOrBuildDailyGraph(regDb, getJstContext(), { regionId: plugin.id });
          })
          .catch(() => {});
      }
    };
    runRailSyncs(false);
    setInterval(() => runRailSyncs(true), 12 * 3600 * 1000).unref();
  }

  // Health check
  app.get('/api/health', (req, res) => {
    const mem = process.memoryUsage();
    let opStats = { cnt: 0, latest: null };
    try {
      const row = db
        .prepare(`SELECT COUNT(*) AS cnt, MAX(updated_at) AS latest FROM operators`)
        .get();
      if (row) opStats = row;
    } catch {
      // ignore
    }
    res.json({
      ok: true,
      time: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime()),
      memoryMb: {
        rss: Math.round(mem.rss / 1048576),
        heapUsed: Math.round(mem.heapUsed / 1048576),
        heapTotal: Math.round(mem.heapTotal / 1048576),
      },
      jst: getJstContext(),
      activeRegions: getActiveRegionPlugins().map((p) => p.id),
      operators: {
        count: opStats.cnt || 0,
        latestUpdatedAt: opStats.latest || null,
      },
      graph: getGraphHealth(),
      sse: streamHub.getStats(),
      refreshInFlight,
      scheduler: weeklyScheduler.getStatus(),
    });
  });

  // Regions catalog (extensible Japan-wide)
  app.get('/api/regions', (req, res) => {
    res.json({ regions: REGIONS });
  });

  // Region lookup middleware for parameterized `/api/regions/:regionId/*` routes
  function resolveRegionMiddleware(req, res, next) {
    const regionId = req.params.regionId;
    const plugin = getRegionPlugin(regionId);
    if (!plugin || plugin.meta?.status !== 'active') {
      return res.status(404).json({ error: 'Region not found' });
    }
    req.region = plugin;
    req.regionDb = resolveDbForRegion(plugin.id);
    next();
  }

  // Legacy `/api/hokkaido/*` middleware (100% backwards-compatible)
  function attachHokkaidoMiddleware(req, _res, next) {
    const plugin = getRegionPlugin('hokkaido');
    req.region = plugin;
    req.regionDb = resolveDbForRegion('hokkaido');
    next();
  }

  // Shared region-scoped router (rate limiters + bus + trains + planner)
  const regionRouter = Router({ mergeParams: true });
  if (enableRateLimit) {
    regionRouter.use('/plan', createRateLimiter({ windowMs: 60_000, max: 45, keyPrefix: 'plan' }));
    regionRouter.use(
      '/places',
      createRateLimiter({ windowMs: 60_000, max: 90, keyPrefix: 'places' })
    );
    app.use('/tiles', createRateLimiter({ windowMs: 60_000, max: 400, keyPrefix: 'tiles' }));
  }

  regionRouter.use(createBusRouter({ db, parseJstQuery, streamHub }));
  regionRouter.use('/trains', createTrainsRouter({ db, parseJstQuery }));
  regionRouter.use(createPlannerRouter({ db, parseJstQuery }));

  // Mount parameterized multi-region routes + backwards-compatible Hokkaido alias
  app.use('/api/regions/:regionId', resolveRegionMiddleware, regionRouter);
  app.use('/api/hokkaido', attachHokkaidoMiddleware, regionRouter);
  app.use('/tiles', createTilesRouter());

  // Admin refresh static feeds (protected + single-flight mutex + graph cache invalidation)
  app.post('/api/admin/refresh', async (req, res) => {
    const auth = checkAdminAuth(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ ok: false, error: auth.error });
    }
    try {
      const force = Boolean(req.body?.force);
      const regionId =
        typeof req.body?.regionId === 'string' && req.body.regionId.trim()
          ? req.body.regionId.trim()
          : null;
      const out = await runFullRefresh({ force, regionId });
      if (out.skipped) {
        return res.status(409).json({ ok: false, error: out.error });
      }
      res.json(out);
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Serve frontend in production if built
  if (fs.existsSync(DIST_DIR)) {
    app.use(
      '/assets',
      express.static(path.join(DIST_DIR, 'assets'), {
        maxAge: '1y',
        immutable: true,
        etag: true,
      })
    );
    app.get('/', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
    app.get('/app', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(DIST_DIR, 'app.html'));
    });
    app.get('/app/{*splat}', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(DIST_DIR, 'app.html'));
    });
    app.use(
      express.static(DIST_DIR, {
        maxAge: 0,
        etag: true,
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest') ||
            filePath.endsWith('.html')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      const targetHtml =
        req.path === '/app' || req.path.startsWith('/app/') ? 'app.html' : 'index.html';
      res.sendFile(path.join(DIST_DIR, targetHtml));
    });
  }

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const app = createApp();
  app.listen(PORT, HOST, () => {
    console.log(`🚌 JPBus API server running on http://${HOST}:${PORT}`);
  });
}
