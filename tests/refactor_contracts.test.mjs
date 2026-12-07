import test from 'node:test';
import assert from 'node:assert/strict';
import { HOKKAIDO_POIS } from '../regions/hokkaido/pois.mjs';
import * as jrMod from '../server/jr_hokkaido.mjs';
import * as sapporoMod from '../server/sapporo_transit.mjs';
import * as plannerMod from '../server/planner.mjs';

test('HOKKAIDO_POIS preserves all 91 unique curated POIs with valid coordinates and metadata', () => {
  assert.equal(HOKKAIDO_POIS.length, 91);
  const seen = new Set();
  for (const p of HOKKAIDO_POIS) {
    assert.ok(p.id && !seen.has(p.id), `Duplicate or missing POI id: ${p.id}`);
    seen.add(p.id);
    assert.ok(p.areaId && p.category && p.nameZh && p.nameJa, `Incomplete POI ${p.id}`);
    assert.ok(
      Number.isFinite(p.lat) && p.lat > 40 && p.lat < 46,
      `Invalid lat on ${p.id}: ${p.lat}`
    );
    assert.ok(
      Number.isFinite(p.lon) && p.lon > 138 && p.lon < 147,
      `Invalid lon on ${p.id}: ${p.lon}`
    );
  }
  assert.ok(seen.has('poi:sapporo_tanukikoji'));
  assert.ok(seen.has('poi:sapporo_donki_tanukikoji'));
  assert.ok(seen.has('poi:hakodate_goryokaku_tower'));
  assert.ok(seen.has('poi:asahiyama_zoo'));
  assert.ok(seen.has('poi:shiretoko_utoro'));
});

test('server/jr_hokkaido.mjs preserves all public exports after modularization', () => {
  const required = [
    'HOKKAIDO_TRAIN_LINES',
    'getTrainOperatorNameZh',
    'parseJrStationCsv',
    'parseJrTimetableCsv',
    'parseEkihatsuJson',
    'parseVtimeHtml',
    'parseResultCgiFares',
    'computeTrainFareSummary',
    'syncHokkaidoTrainCatalog',
    'getJrHokkaidoOperationStatus',
    'getOfficialTrainFare',
    'getTrainStationTimetable',
    'getTrainLineTimetable',
    'searchDirectTrains',
  ];
  for (const name of required) {
    assert.ok(name in jrMod, `Missing export ${name} from server/jr_hokkaido.mjs`);
  }
  assert.equal(jrMod.HOKKAIDO_TRAIN_LINES.length, 25);
  assert.equal(jrMod.getTrainOperatorNameZh('sapporo_subway'), '札幌市營地下鐵');
  assert.equal(jrMod.getTrainOperatorNameZh('sapporo_tram'), '札幌市電（路面電車）');
  assert.equal(jrMod.getTrainOperatorNameZh('donan_isaribi'), '道南いさりび鉄道');
  assert.equal(jrMod.getTrainOperatorNameZh('jr_hokkaido'), 'JR北海道');
});

test('server/sapporo_transit.mjs preserves all public exports after modularization', () => {
  const required = [
    'SAPPORO_SUBWAY_LINES',
    'SAPPORO_TRAM_STOPS',
    'SAPPORO_TRAM_LINE',
    'SAPPORO_ALL_TRAIN_LINES',
    'isJapanWeekendOrHoliday',
    'parseSapporoSubwayHtml',
    'getSapporoSubwayLineById',
    'isSapporoLineId',
    'estimateSapporoSubwayFareByKm',
    'getSapporoSubwayFare',
    'getSapporoTramFare',
    'syncSapporoTransitCatalog',
    'getSapporoSubwayStationDepartures',
    'getSapporoSubwayLineTimetable',
    'searchSapporoSubwayDirectTrains',
    'getSapporoTramStationDepartures',
    'getSapporoTramLineTimetable',
    'searchSapporoTramDirectTrains',
  ];
  for (const name of required) {
    assert.ok(name in sapporoMod, `Missing export ${name} from server/sapporo_transit.mjs`);
  }
  assert.equal(sapporoMod.isSapporoLineId('sapporo_namboku'), true);
  assert.equal(sapporoMod.isSapporoLineId('sapporo_streetcar'), true);
  assert.equal(sapporoMod.isSapporoLineId('jr_express_hokuto'), false);
});

test('server/planner.mjs preserves all public exports after modularization', () => {
  const required = ['searchPlaces', 'getOrBuildDailyGraph', 'planHokkaidoTrips'];
  for (const name of required) {
    assert.ok(name in plannerMod, `Missing export ${name} from server/planner.mjs`);
  }
});
