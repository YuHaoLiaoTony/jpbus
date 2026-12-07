import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { getDb } from '../server/db.mjs';
import { createApp } from '../server/index.mjs';
import { computeLivePayloadHash } from '../server/sse.mjs';

test('computeLivePayloadHash ignores volatile clock timestamps and detects real live changes', () => {
  const baseStop = {
    jst: { timeStr: '10:00:01', secondsOfDay: 36001 },
    servingRoutes: [{ routeUid: 'r1' }],
    upcoming: [
      { routeUid: 'r1', arrivalTime: '10:05', etaMinutes: 5, delaySec: 0, isRealtime: true, statusZh: '準點' },
    ],
  };
  const sameStopLaterSecond = {
    ...baseStop,
    jst: { timeStr: '10:00:14', secondsOfDay: 36014 },
  };
  const changedEtaStop = {
    ...baseStop,
    upcoming: [
      { routeUid: 'r1', arrivalTime: '10:05', etaMinutes: 4, delaySec: 0, isRealtime: true, statusZh: '準點' },
    ],
  };

  assert.equal(
    computeLivePayloadHash('stop', baseStop),
    computeLivePayloadHash('stop', sameStopLaterSecond),
    'Unchanged stop board must produce identical hash even when jst.timeStr ticks'
  );
  assert.notEqual(
    computeLivePayloadHash('stop', baseStop),
    computeLivePayloadHash('stop', changedEtaStop),
    'Changed etaMinutes must produce a new hash'
  );
});

function readFirstSseEvent(port, reqPath) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        headers: { Accept: 'text/event-stream', 'Accept-Encoding': 'gzip' },
      },
      (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buf += chunk;
          const idx = buf.indexOf('\n\n');
          if (idx !== -1) {
            const frame = buf.slice(0, idx);
            req.destroy();
            resolve({ status: res.statusCode, headers: res.headers, frame });
          }
        });
        res.on('error', () => {
          // expected when we destroy the stream after reading first frame
        });
      }
    );
    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
  });
}

test('Scoped SSE endpoints (/stream/routes, /stream/stops, /stream/realtime) stream uncompressed events and clean up on close', async () => {
  const db = getDb();
  const sampleRoute = db
    .prepare(`SELECT route_uid FROM routes WHERE operator_id != 'hakobus' LIMIT 1`)
    .get();
  const sampleStop = db
    .prepare(`SELECT stop_uid FROM stops WHERE operator_id != 'hakobus' LIMIT 1`)
    .get();
  assert.ok(sampleRoute?.route_uid && sampleStop?.stop_uid);

  const app = createApp({
    db,
    startPoller: false,
    syncHakobus: false,
    syncTrains: false,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // 1. Route SSE
    const routeEv = await readFirstSseEvent(
      port,
      `/api/hokkaido/stream/routes/${encodeURIComponent(sampleRoute.route_uid)}`
    );
    assert.equal(routeEv.status, 200);
    assert.match(String(routeEv.headers['content-type']), /text\/event-stream/);
    assert.equal(routeEv.headers['x-accel-buffering'], 'no');
    assert.equal(routeEv.headers['content-encoding'], undefined, 'SSE must bypass gzip buffering');
    assert.match(routeEv.frame, /^event: update\ndata: /);
    const routeData = JSON.parse(routeEv.frame.replace(/^event: update\ndata: /, ''));
    assert.equal(routeData.route.routeUid, sampleRoute.route_uid);

    // 2. Stop SSE
    const stopEv = await readFirstSseEvent(
      port,
      `/api/hokkaido/stream/stops/${encodeURIComponent(sampleStop.stop_uid)}`
    );
    assert.equal(stopEv.status, 200);
    assert.match(stopEv.frame, /^event: update\ndata: /);
    const stopData = JSON.parse(stopEv.frame.replace(/^event: update\ndata: /, ''));
    assert.equal(stopData.stop.stopUid, sampleStop.stop_uid);

    // 3. Realtime GPS SSE
    const rtEv = await readFirstSseEvent(port, '/api/hokkaido/stream/realtime');
    assert.equal(rtEv.status, 200);
    assert.match(rtEv.frame, /^event: update\ndata: /);
    const rtData = JSON.parse(rtEv.frame.replace(/^event: update\ndata: /, ''));
    assert.ok(Array.isArray(rtData.feeds));

    // Allow close events to propagate and verify zero leaked channels/clients
    await new Promise((r) => setTimeout(r, 80));
    const stats = app.locals.streamHub.getStats();
    assert.equal(stats.activeClients, 0);
    assert.equal(stats.activeChannels, 0);
  } finally {
    app.locals.streamHub.closeAll();
    await new Promise((resolve) => server.close(resolve));
  }
});
