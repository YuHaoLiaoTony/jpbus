import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { initSchema, normalizeSearchText, backfillSearchNorm } from '../server/db.mjs';
import {
  getJstContext,
  formatSecToHHMM,
  computeBearing,
  haversineKm,
  getActiveServices,
  getLiveVehicles,
  getRouteLiveDetail,
  getStopLiveArrivals,
  resolveRealtimeTripProgress,
} from '../server/dynamics.mjs';

function createSeededMemoryDb() {
  const db = new DatabaseSync(':memory:');
  initSchema(db);

  db.prepare(`
    INSERT INTO operators
    (operator_id, region_id, area_id, name_ja, name_zh, name_en, color, url, phone, source_name, feed_start_date, feed_end_date, has_gtfs_rt, route_count, stop_count, trip_count, updated_at)
    VALUES ('testop', 'hokkaido', 'do-o', 'テストバス', '測試巴士', 'Test Bus', '#2563EB', 'https://example.jp', '011-000-0000', 'unit-test', '20261101', '20270430', 0, 1, 4, 2, '2026-11-29T00:00:00Z')
  `).run();

  db.prepare(`
    INSERT INTO routes
    (route_uid, operator_id, region_id, route_id, short_name, long_name_ja, long_name_zh, long_name_en, color, text_color, route_type, search_norm)
    VALUES ('testop:R1', 'testop', 'hokkaido', 'R1', '１２Ｈ', '１２Ｈ札幌駅～定山渓', '１２Ｈ札幌站～定山溪', '12H Sapporo - Jozankei', '#E06B1F', '#FFFFFF', 3, '')
  `).run();

  const insStop = db.prepare(`
    INSERT INTO stops
    (stop_uid, operator_id, region_id, stop_id, name_ja, name_zh, name_en, lat, lon, platform_code, zone_id, search_norm)
    VALUES (?, 'testop', 'hokkaido', ?, ?, ?, ?, ?, ?, ?, ?, '')
  `);
  // 3 sequential stops + 1 sibling platform at Sapporo Station
  insStop.run('testop:S1', 'S1', '札幌駅', '札幌站', 'Sapporo Sta.', 43.0686, 141.3508, '12', 'Z1');
  insStop.run('testop:S1B', 'S1B', '札幌駅', '札幌站', 'Sapporo Sta.', 43.0688, 141.3510, '13', 'Z1');
  insStop.run('testop:S2', 'S2', '大通西4', '大通西4', 'Odori West 4', 43.0600, 141.3508, '', 'Z2');
  insStop.run('testop:S3', 'S3', '定山渓', '定山溪', 'Jozankei', 42.9660, 141.1640, '', 'Z3');

  // Weekday calendar (Mon-Fri) and Weekend calendar (Sat-Sun)
  const insCal = db.prepare(`
    INSERT INTO calendars
    (service_uid, operator_id, service_id, mon, tue, wed, thu, fri, sat, sun, start_date, end_date)
    VALUES (?, 'testop', ?, ?, ?, ?, ?, ?, ?, ?, '20261101', '20270430')
  `);
  insCal.run('testop:WK', 'WK', 1, 1, 1, 1, 1, 0, 0);
  insCal.run('testop:WE', 'WE', 0, 0, 0, 0, 0, 1, 1);

  // Holiday exception on a Monday (2026-11-30): remove WK, add WE
  db.prepare(`INSERT INTO calendar_dates VALUES ('testop', 'WK', '20261130', 2)`).run();
  db.prepare(`INSERT INTO calendar_dates VALUES ('testop', 'WE', '20261130', 1)`).run();

  // Trips:
  // Outbound (dir 0) on WE: 10:00 -> 10:10 -> 10:40
  // Inbound (dir 1) on WE: 10:05 -> 10:35 -> 10:45
  const insTrip = db.prepare(`
    INSERT INTO trips
    (trip_uid, operator_id, route_uid, service_id, trip_id, headsign_ja, headsign_zh, headsign_en, direction_id, first_dep_sec, last_arr_sec, stop_count)
    VALUES (?, 'testop', 'testop:R1', 'WE', ?, ?, ?, ?, ?, ?, ?, 3)
  `);
  insTrip.run('testop:T_OUT', 'T_OUT', '定山渓', '定山溪', 'Jozankei', 0, 36000, 38400);
  insTrip.run('testop:T_IN', 'T_IN', '札幌駅', '札幌站', 'Sapporo', 1, 36300, 38700);

  const insSt = db.prepare(`
    INSERT INTO stop_times (trip_uid, stop_uid, stop_sequence, arrival_sec, departure_sec, stop_headsign)
    VALUES (?, ?, ?, ?, ?, '')
  `);
  insSt.run('testop:T_OUT', 'testop:S1', 1, 36000, 36000); // 10:00
  insSt.run('testop:T_OUT', 'testop:S2', 2, 36600, 36600); // 10:10
  insSt.run('testop:T_OUT', 'testop:S3', 3, 38400, 38400); // 10:40

  insSt.run('testop:T_IN', 'testop:S3', 1, 36300, 36300); // 10:05
  insSt.run('testop:T_IN', 'testop:S2', 2, 38100, 38100); // 10:35
  insSt.run('testop:T_IN', 'testop:S1', 3, 38700, 38700); // 10:45

  db.prepare(`INSERT INTO fares VALUES ('testop', 'Z1', 'Z2', 240, 'JPY')`).run();
  db.prepare(`INSERT INTO fares VALUES ('testop', 'Z1', 'Z3', 960, 'JPY')`).run();

  backfillSearchNorm(db);
  return db;
}

describe('normalizeSearchText & backfillSearchNorm', () => {
  it('normalizes full-width digits/letters to lowercase half-width NFKC', () => {
    assert.equal(normalizeSearchText('４７Ａ系統'), '47a系統');
    assert.equal(normalizeSearchText('宮４７手稲線'), '宮47手稲線');
    assert.equal(normalizeSearchText('１００三井暢貨中心線'), '100三井暢貨中心線');
    assert.equal(normalizeSearchText('１２Ｈ', 'Sapporo'), '12h sapporo');
    assert.equal(normalizeSearchText('貍小路'), normalizeSearchText('狸小路'));
    assert.equal(normalizeSearchText('定山溪'), normalizeSearchText('定山渓'));
  });

  it('backfills search_norm for routes and stops in SQLite', () => {
    const db = createSeededMemoryDb();
    const row = db.prepare(`SELECT search_norm FROM routes WHERE route_uid = 'testop:R1'`).get();
    assert.ok(row.search_norm.includes('12h'));
    assert.ok(row.search_norm.includes(normalizeSearchText('定山溪')));
  });
});

describe('JST clock & geo/time helpers', () => {
  it('computes simulated JST context accurately', () => {
    // 2026-11-29 is Sunday
    const jst = getJstContext('2026-11-29', '10:05:30');
    assert.equal(jst.dateStr, '20261129');
    assert.equal(jst.weekday, 'sun');
    assert.equal(jst.secondsOfDay, 10 * 3600 + 5 * 60 + 30);
    assert.equal(jst.isSimulated, true);
  });

  it('formats standard and post-midnight GTFS times', () => {
    assert.equal(formatSecToHHMM(36000), '10:00');
    assert.equal(formatSecToHHMM(25 * 3600 + 15 * 60), '25:15');
  });

  it('calculates bearing and distance between Sapporo and Otaru', () => {
    // Sapporo (43.0686, 141.3508) -> Otaru (43.1977, 140.9937) is roughly ~32 km NW (~296 deg)
    const km = haversineKm(43.0686, 141.3508, 43.1977, 140.9937);
    assert.ok(km > 28 && km < 38, `Expected ~32km, got ${km}`);
    const bearing = computeBearing(43.0686, 141.3508, 43.1977, 140.9937);
    assert.ok(bearing > 270 && bearing < 330, `Expected NW bearing, got ${bearing}`);
  });
});

describe('GTFS-JP calendar & live dynamics engine', () => {
  let db;
  beforeEach(() => {
    db = createSeededMemoryDb();
  });

  it('resolves strict calendar, holiday exceptions, and out-of-range fallback', () => {
    // Sunday 2026-11-29 -> WE
    const sun = getActiveServices(db, 'testop', '20261129', 'sun');
    assert.deepEqual(sun.serviceIds, ['WE']);
    assert.equal(sun.fallback, false);

    // Monday 2026-11-30 has holiday exception removing WK and adding WE
    const holidayMon = getActiveServices(db, 'testop', '20261130', 'mon');
    assert.deepEqual(holidayMon.serviceIds, ['WE']);
    assert.equal(holidayMon.fallback, false);

    // Future date outside 20270430 falls back to matching day-of-week
    const futureTue = getActiveServices(db, 'testop', '20280104', 'tue');
    assert.deepEqual(futureTue.serviceIds, ['WK']);
    assert.equal(futureTue.fallback, true);
  });

  it('interpolates live running bus coordinates midway between stops', () => {
    // At 10:05:00 on Sunday, T_OUT is exactly halfway between S1 (10:00, lat 43.0686) and S2 (10:10, lat 43.0600)
    const jst = getJstContext('2026-11-29', '10:05:00');
    const vehicles = getLiveVehicles(db, { operator: 'testop', jst });
    const outBus = vehicles.find((v) => v.tripUid === 'testop:T_OUT');
    assert.ok(outBus, 'Expected T_OUT bus to be running at 10:05');
    assert.ok(Math.abs(outBus.lat - 43.0643) < 0.0005, `Expected midpoint lat ~43.0643, got ${outBus.lat}`);
    assert.equal(outBus.nextStopNameZh, '大通西4');
    assert.equal(outBus.etaMinutes, 5);
  });

  it('builds route live detail with directions, active buses, ETA, and fares', () => {
    const jst = getJstContext('2026-11-29', '10:05:00');
    const detail = getRouteLiveDetail(db, 'testop:R1', jst);
    assert.ok(detail);
    assert.equal(detail.directions.length, 2);

    const outbound = detail.directions[0];
    assert.equal(outbound.activeBusCount, 1);
    assert.equal(outbound.stops.length, 3);
    assert.equal(outbound.stops[1].fareFromOrigin, 240);
    assert.equal(outbound.stops[2].fareFromOrigin, 960);
    assert.equal(outbound.stops[1].nextArrival.etaMinutes, 5);
    assert.equal(outbound.stops[1].approachingBuses.length, 1);
  });

  it('builds stop electronic arrival board with sibling platforms and hourly timetable', () => {
    const jst = getJstContext('2026-11-29', '09:55:00');
    const board = getStopLiveArrivals(db, 'testop:S1', jst);
    assert.ok(board);
    assert.equal(board.siblings.length, 2); // S1 (12番) and S1B (13番)
    assert.equal(board.upcoming.length, 2); // 10:00 outbound & 10:45 inbound
    assert.equal(board.upcoming[0].departureTime, '10:00');
    assert.equal(board.upcoming[0].etaMinutes, 5);
    assert.deepEqual(Object.keys(board.timetableByHour), ['10']);
  });

  it('anchors delayed GTFS-RT tram to live currentStopSequence so approaching trams are never dropped early', () => {
    const stops = [
      { stop_sequence: 16, stop_uid: 'hakodate_tram:16_01', arrival_sec: 13 * 3600 + 15 * 60, departure_sec: 13 * 3600 + 15 * 60 },
      { stop_sequence: 17, stop_uid: 'hakodate_tram:17_01', arrival_sec: 13 * 3600 + 19 * 60, departure_sec: 13 * 3600 + 19 * 60 },
      { stop_sequence: 18, stop_uid: 'hakodate_tram:18_01', arrival_sec: 13 * 3600 + 20 * 60, departure_sec: 13 * 3600 + 20 * 60 },
    ];
    // At 13:20:30, tram is STILL heading to seq 17 (函館駅前) while TripUpdate delay hasn't updated from 0 yet
    const nowSec = 13 * 3600 + 20 * 60 + 30;
    const rtInfo = {
      delaySec: 0,
      vehicle: { currentStopSequence: 17, statusCode: 'IN_TRANSIT_TO' },
    };
    const prog = resolveRealtimeTripProgress(stops, rtInfo, nowSec);
    assert.equal(prog.isLiveSeqAnchored, true);
    assert.equal(prog.liveSeq, 17);
    assert.equal(prog.next.stop_uid, 'hakodate_tram:17_01');
    assert.ok(
      prog.effectiveDelaySec >= 90,
      `Expected inferred delay >= 90s when approaching 13:19 stop at 13:20:30, got ${prog.effectiveDelaySec}`
    );

    // Hakodate ODPT case: currentStopSequence reports last departed stop (16 松風町) while GPS is 33m from seq 17 (函館駅前)
    const geoStops = [
      { stop_sequence: 16, stop_uid: 'hakodate_tram:16_01', arrival_sec: 13 * 3600 + 23 * 60, departure_sec: 13 * 3600 + 23 * 60, lat: 41.77168, lon: 140.73340 },
      { stop_sequence: 17, stop_uid: 'hakodate_tram:17_01', arrival_sec: 13 * 3600 + 27 * 60, departure_sec: 13 * 3600 + 27 * 60, lat: 41.77247, lon: 140.72800 },
      { stop_sequence: 18, stop_uid: 'hakodate_tram:18_01', arrival_sec: 13 * 3600 + 28 * 60, departure_sec: 13 * 3600 + 28 * 60, lat: 41.76938, lon: 140.72558 },
    ];
    const hakodateProg = resolveRealtimeTripProgress(
      geoStops,
      { delaySec: 0, vehicle: { currentStopSequence: 16, statusCode: 'IN_TRANSIT_TO', lat: 41.77257, lon: 140.72838 } },
      13 * 3600 + 27 * 60 + 24
    );
    assert.equal(hakodateProg.liveSeq, 17, 'Should resolve next stop to 17 (函館駅前) via GPS projection');
    assert.equal(hakodateProg.next.stop_uid, 'hakodate_tram:17_01');
    assert.ok(Math.abs(hakodateProg.effectiveDelaySec) < 90, `Expected near-on-time delay, got ${hakodateProg.effectiveDelaySec}`);
  });
});
