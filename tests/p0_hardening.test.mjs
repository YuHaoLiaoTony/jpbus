import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { setBoundedMap } from '../server/cache.mjs';
import { getDb } from '../server/db.mjs';
import { getJstContext } from '../server/dynamics.mjs';
import {
  getGraphHealth,
  getOrBuildDailyGraph,
  invalidateGraphCache,
} from '../server/planner.mjs';
import { createApp } from '../server/index.mjs';

test('setBoundedMap enforces maxSize and updates recency on overwrite', () => {
  const m = new Map();
  setBoundedMap(m, 'a', 1, 3);
  setBoundedMap(m, 'b', 2, 3);
  setBoundedMap(m, 'c', 3, 3);
  // Touch 'a' so 'b' becomes the oldest key
  setBoundedMap(m, 'a', 10, 3);
  setBoundedMap(m, 'd', 4, 3);
  assert.equal(m.size, 3);
  assert.equal(m.has('b'), false);
  assert.equal(m.get('a'), 10);
  assert.deepEqual([...m.keys()], ['c', 'a', 'd']);
});

test('getOrBuildDailyGraph coalesces concurrent builds (single-flight) and invalidates cleanly', async () => {
  const db = getDb();
  const jst = getJstContext('2026-04-20', '09:00');
  invalidateGraphCache();
  assert.equal(getGraphHealth().cachedCount, 0);

  const [g1, g2] = await Promise.all([
    getOrBuildDailyGraph(db, jst),
    getOrBuildDailyGraph(db, jst),
  ]);

  assert.equal(g1, g2, 'Concurrent calls for the same date must return the exact same graph instance');
  assert.ok(g1.nodes.length > 5000, `Expected >5000 nodes, got ${g1.nodes.length}`);
  assert.ok(g1.routes.length > 1000, `Expected >1000 routes, got ${g1.routes.length}`);
  assert.ok(g1.stats?.externalRail && typeof g1.stats.externalRail.expected === 'number');

  const health = getGraphHealth();
  assert.equal(health.cachedCount, 1);
  assert.equal(health.inflightCount, 0);
  assert.equal(health.cached[0].dateStr, '20260420');

  invalidateGraphCache();
  assert.equal(getGraphHealth().cachedCount, 0);
});

test('HTTP /api/health returns rich diagnostics and /api/admin/refresh enforces auth & loopback guard', async () => {
  const app = createApp({
    startPoller: false,
    syncHakobus: false,
    syncTrains: false,
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const prevToken = process.env.JPBUS_ADMIN_TOKEN;
  try {
    // 1. /api/health
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.ok(typeof health.uptimeSec === 'number');
    assert.ok(health.memoryMb && health.memoryMb.rss > 0 && health.memoryMb.heapUsed > 0);
    assert.ok(health.operators && health.operators.count >= 25);
    assert.ok(health.graph && typeof health.graph.cachedCount === 'number');
    assert.equal(health.refreshInFlight, false);

    // 2. Without JPBUS_ADMIN_TOKEN, proxied external traffic (X-Forwarded-For) must be rejected with 403
    delete process.env.JPBUS_ADMIN_TOKEN;
    const spoofedRes = await fetch(`${baseUrl}/api/admin/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.10',
      },
      body: JSON.stringify({ force: false }),
    });
    assert.equal(spoofedRes.status, 403);

    // 3. With JPBUS_ADMIN_TOKEN set, missing or wrong token must be rejected with 401
    process.env.JPBUS_ADMIN_TOKEN = 'test-secret-token-12345';
    const noTokRes = await fetch(`${baseUrl}/api/admin/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force: false }),
    });
    assert.equal(noTokRes.status, 401);

    const badTokRes = await fetch(`${baseUrl}/api/admin/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer wrong-token',
      },
      body: JSON.stringify({ force: false }),
    });
    assert.equal(badTokRes.status, 401);
  } finally {
    if (prevToken === undefined) {
      delete process.env.JPBUS_ADMIN_TOKEN;
    } else {
      process.env.JPBUS_ADMIN_TOKEN = prevToken;
    }
    await new Promise((resolve) => server.close(resolve));
  }
});
