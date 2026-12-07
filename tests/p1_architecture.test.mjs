import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, replaceOperatorAtomically } from '../server/db.mjs';
import { createApp } from '../server/index.mjs';

function seedOperator(db, opId) {
  db.prepare(`
    INSERT INTO stops (stop_uid, operator_id, region_id, stop_id, name_ja, lat, lon)
    VALUES (?, ?, 'hokkaido', 's1', '舊站牌', 43.06, 141.35)
  `).run(`${opId}:s1`, opId);
  db.prepare(`
    INSERT INTO routes (route_uid, operator_id, region_id, route_id, long_name_ja)
    VALUES (?, ?, 'hokkaido', 'r1', '舊路線')
  `).run(`${opId}:r1`, opId);
  db.prepare(`
    INSERT INTO trips (trip_uid, operator_id, route_uid, service_id, trip_id)
    VALUES (?, ?, ?, 'svc1', 't1')
  `).run(`${opId}:t1`, opId, `${opId}:r1`);
  db.prepare(`
    INSERT INTO stop_times (trip_uid, stop_uid, stop_sequence, arrival_sec, departure_sec)
    VALUES (?, ?, 1, 36000, 36000)
  `).run(`${opId}:t1`, `${opId}:s1`);
}

test('replaceOperatorAtomically preserves live data on empty feed or mid-transaction failure', () => {
  const db = new DatabaseSync(':memory:');
  initSchema(db);
  seedOperator(db, 'test_op');

  // 1. Rejects empty incoming feed BEFORE touching live tables
  assert.throws(
    () =>
      replaceOperatorAtomically(
        db,
        'test_op',
        { routesCount: 0, stopsCount: 5, tripsCount: 10 },
        () => {}
      ),
    /Refusing to replace operator/
  );
  assert.equal(
    db.prepare(`SELECT COUNT(*) AS c FROM routes WHERE operator_id = 'test_op'`).get().c,
    1,
    'Existing route must be preserved when incoming feed is empty'
  );

  // 2. Rolls back cleanly when writeFn throws mid-transaction
  assert.throws(
    () =>
      replaceOperatorAtomically(
        db,
        'test_op',
        { routesCount: 1, stopsCount: 1, tripsCount: 1 },
        () => {
          throw new Error('simulated mid-write crash');
        }
      ),
    /simulated mid-write crash/
  );
  assert.equal(
    db.prepare(`SELECT long_name_ja FROM routes WHERE route_uid = 'test_op:r1'`).get()?.long_name_ja,
    '舊路線',
    'Rollback must restore previous live rows'
  );

  // 3. Replaces atomically on valid data
  replaceOperatorAtomically(
    db,
    'test_op',
    { routesCount: 1, stopsCount: 1, tripsCount: 1 },
    () => {
      db.prepare(`
        INSERT INTO routes (route_uid, operator_id, region_id, route_id, long_name_ja)
        VALUES ('test_op:r2', 'test_op', 'hokkaido', 'r2', '新路線')
      `).run();
    }
  );
  assert.equal(
    db.prepare(`SELECT COUNT(*) AS c FROM routes WHERE operator_id = 'test_op'`).get().c,
    1
  );
  assert.equal(
    db.prepare(`SELECT long_name_ja FROM routes WHERE route_uid = 'test_op:r2'`).get()?.long_name_ja,
    '新路線'
  );
  db.close();
});

test('Modular Express routers preserve all domain routes (/hokkaido, /trains, /places, /tiles)', async () => {
  const app = createApp({
    startPoller: false,
    syncHakobus: false,
    syncTrains: false,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const [placesRes, linesRes, badTileRes] = await Promise.all([
      fetch(`${baseUrl}/api/hokkaido/places?q=${encodeURIComponent('白色戀人')}&external=0`),
      fetch(`${baseUrl}/api/hokkaido/trains/lines`),
      fetch(`${baseUrl}/tiles/invalid_style/10/10/10.png`),
    ]);

    assert.equal(placesRes.status, 200);
    const placesJson = await placesRes.json();
    assert.ok(placesJson.count >= 1);

    assert.equal(linesRes.status, 200);
    const linesJson = await linesRes.json();
    assert.equal(linesJson.count, 25);

    assert.equal(badTileRes.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
