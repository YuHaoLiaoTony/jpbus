import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { getDb } from '../server/db.mjs';
import {
  SAPPORO_SUBWAY_LINES,
  SAPPORO_TRAM_STOPS,
  parseSapporoSubwayHtml,
  isJapanWeekendOrHoliday,
  estimateSapporoSubwayFareByKm,
  getSapporoTramFare,
  syncSapporoTransitCatalog,
} from '../server/sapporo_transit.mjs';

test('parseSapporoSubwayHtml parses directions, weekday/holiday tables, and short-turn notes', () => {
  const sampleHtml = `
    <h1>南北線さっぽろ駅時刻表（N06）</h1>
    <h2>真駒内方面</h2>
    <h3>&nbsp;平日</h3>
    <table>
      <tr><th>6時</th><td><p>09 19 29</p></td></tr>
      <tr><th>7時</th><td><p>04 14 18※1 26</p></td></tr>
      <tr><th>0時</th><td><p>01</p></td></tr>
    </table>
    <p>※1 自衛隊前行き</p>
    <h3>&nbsp;土曜日・日曜日・祝日</h3>
    <table>
      <tr><th>6時</th><td><p>11 21 31</p></td></tr>
    </table>
    <h2>麻生方面</h2>
    <h3>平日</h3>
    <table>
      <tr><th>6時</th><td><p>08 18</p></td></tr>
    </table>
    <div id="tmp_inquiry"><h2>このページについてのお問い合わせ</h2></div>
  `;

  const parsed = parseSapporoSubwayHtml(sampleHtml);
  assert.equal(parsed.title, '南北線さっぽろ駅時刻表（N06）');
  assert.equal(parsed.directions.length, 2);
  assert.equal(parsed.directions[0].heading, '真駒内方面');
  assert.deepEqual(parsed.directions[0].weekday['06'], [
    { minute: 9, noteCode: '' },
    { minute: 19, noteCode: '' },
    { minute: 29, noteCode: '' },
  ]);
  assert.deepEqual(parsed.directions[0].weekday['07'][2], { minute: 18, noteCode: '※1' });
  assert.equal(parsed.directions[0].notes['※1'], '自衛隊前行き');
  assert.equal(parsed.directions[0].weekday['00'][0].minute, 1);
  assert.equal(parsed.directions[0].holiday['06'].length, 3);
  assert.equal(parsed.directions[1].heading, '麻生方面');
  assert.equal(parsed.directions[1].weekday['06'].length, 2);
});

test('isJapanWeekendOrHoliday detects weekdays, weekends, and JP holidays', () => {
  assert.equal(isJapanWeekendOrHoliday('20261201'), false); // Tuesday
  assert.equal(isJapanWeekendOrHoliday('20261205'), true);  // Saturday
  assert.equal(isJapanWeekendOrHoliday('20261206'), true);  // Sunday
  assert.equal(isJapanWeekendOrHoliday('20261123'), true);  // Labor Thanksgiving Day
});

test('estimateSapporoSubwayFareByKm matches official 5-zone fare table', () => {
  assert.equal(estimateSapporoSubwayFareByKm(0.6), 210);
  assert.equal(estimateSapporoSubwayFareByKm(3.0), 210);
  assert.equal(estimateSapporoSubwayFareByKm(5.5), 250);
  assert.equal(estimateSapporoSubwayFareByKm(9.4), 290);
  assert.equal(estimateSapporoSubwayFareByKm(14.3), 330);
  assert.equal(estimateSapporoSubwayFareByKm(20.1), 380);
  assert.equal(getSapporoTramFare().baseFare, 230);
});

test('syncSapporoTransitCatalog populates 46 subway stations and 24 streetcar stops with transfer hubs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jpbus-sapporo-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  try {
    const db = getDb(dbPath);
    const res = syncSapporoTransitCatalog(db);
    assert.equal(res.subwayStations, 46);
    assert.equal(res.tramStops, 24);
    assert.equal(SAPPORO_SUBWAY_LINES.length, 3);
    assert.equal(SAPPORO_TRAM_STOPS.length, 24);

    // Transfer hubs: Odori (3 lines = 6 directions) & Sapporo (2 lines = 4 directions)
    const odori = db.prepare(`SELECT * FROM train_stations WHERE station_id = 'subway:920007'`).get();
    assert.ok(odori);
    assert.equal(odori.station_code, 'N07/T09/H08');
    assert.equal(JSON.parse(odori.directions_json).length, 6);

    const sapporo = db.prepare(`SELECT * FROM train_stations WHERE station_id = 'subway:920006'`).get();
    assert.ok(sapporo);
    assert.equal(sapporo.station_code, 'N06/H07');
    assert.equal(JSON.parse(sapporo.directions_json).length, 4);

    const tramSc01 = db.prepare(`SELECT * FROM train_stations WHERE station_id = 'tram:SC01'`).get();
    assert.ok(tramSc01);
    const tramDirs = JSON.parse(tramSc01.directions_json);
    assert.equal(tramDirs.length, 2);
    assert.match(tramDirs[0].pdfUrl, /time_sc01\.pdf$/);
    db.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
