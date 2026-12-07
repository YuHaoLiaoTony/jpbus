import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractJhbShortName,
  parseBuskitaTimetableBucket,
  interpolateStopOffsets,
} from '../server/jhb.mjs';

test('extractJhbShortName parses bracketed route numbers and full-width digits', () => {
  assert.equal(extractJhbShortName('西野平和線[発４２]'), '発42');
  assert.equal(extractJhbShortName('北５条線[５８]'), '58');
  assert.equal(extractJhbShortName('手稲線[快速６４]'), '快速64');
  assert.equal(extractJhbShortName('広91'), '広91');
});

test('parseBuskitaTimetableBucket extracts sorted seconds including post-midnight departures', () => {
  const secs = parseBuskitaTimetableBucket({
    '7': [{ time: '07:44' }, { time: '07:20' }],
    '23': [{ time: '23:55' }],
    '0': [{ time: '00:10' }],
  });
  assert.deepEqual(secs, [
    7 * 3600 + 20 * 60,
    7 * 3600 + 44 * 60,
    23 * 3600 + 55 * 60,
    24 * 3600 + 10 * 60,
  ]);
});

test('interpolateStopOffsets produces strictly increasing offsets matching total duration', () => {
  const coords = [
    { lat: 43.0819, lon: 141.2889 },
    { lat: 43.0794, lon: 141.2886 },
    { lat: 43.0679, lon: 141.2746 },
    { lat: 43.0594, lon: 141.2598 },
  ];
  const offsets = interpolateStopOffsets(coords, 12 * 60);
  assert.equal(offsets.length, 4);
  assert.equal(offsets[0], 0);
  assert.equal(offsets[3], 12 * 60);
  for (let i = 1; i < offsets.length; i++) {
    assert.ok(offsets[i] > offsets[i - 1], `Expected strictly increasing offset at ${i}`);
  }
});
