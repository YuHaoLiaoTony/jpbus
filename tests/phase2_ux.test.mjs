import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createApp } from '../server/index.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function loadPlannerHelpersModule() {
  const filePath = path.join(ROOT_DIR, 'src/components/planner/plannerHelpers.ts');
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filePath,
  });
  const encoded = Buffer.from(transpiled.outputText, 'utf8').toString('base64');
  return import(`data:text/javascript;base64,${encoded}`);
}

test('GET /api/hokkaido/trains/status returns 200 OK with valid operationStatus shape', async () => {
  const app = createApp({
    startPoller: false,
    syncHakobus: false,
    syncTrains: false,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/hokkaido/trains/status`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body && typeof body === 'object', 'Response must be a JSON object');
    assert.ok(body.operationStatus && typeof body.operationStatus === 'object', 'Must return operationStatus');
    assert.equal(
      typeof body.operationStatus.hasDisruption,
      'boolean',
      'operationStatus.hasDisruption must be a boolean'
    );
    assert.equal(
      typeof body.operationStatus.statusZh,
      'string',
      'operationStatus.statusZh must be a string'
    );
    assert.ok(body.operationStatus.statusZh.length > 0, 'operationStatus.statusZh must be non-empty');
    assert.equal(
      typeof body.operationStatus.officialUrl,
      'string',
      'operationStatus.officialUrl must be a string'
    );
    assert.match(body.operationStatus.officialUrl, /^https?:\/\//);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('plannerHelpers buildSharePlanPath & parseSharePlanSearch round-trip cleanly with and without timeSim', async () => {
  const helpers = await loadPlannerHelpersModule();
  assert.equal(typeof helpers.buildSharePlanPath, 'function');
  assert.equal(typeof helpers.parseSharePlanSearch, 'function');

  const from = {
    id: 'jr:1',
    kind: 'train',
    nameZh: '札幌車站',
    nameJa: '札幌',
    subtitle: 'JR北海道',
    badge: 'JR/鐵道',
    color: '#009944',
    lat: 43.0686123,
    lon: 141.3508199,
  };
  const to = {
    id: 'poi:otaru_canal',
    kind: 'poi',
    nameZh: '小樽運河',
    nameJa: '小樽運河',
    subtitle: '景點',
    badge: '景點',
    color: '#0EA5E9',
    lat: 43.1994444,
    lon: 141.0018888,
  };

  // 1. Without timeSim (disabled)
  const pathNoSim = helpers.buildSharePlanPath({
    from,
    to,
    preference: 'bus_preferred',
    timeSim: { enabled: false, date: '2026-05-01', time: '09:00' },
  });
  assert.ok(pathNoSim.startsWith('/app?'), `Expected /app?... path, got ${pathNoSim}`);
  const paramsNoSim = new URLSearchParams(pathNoSim.slice('/app?'.length));
  assert.equal(paramsNoSim.get('tab'), 'plan');
  assert.equal(paramsNoSim.get('fromLat'), '43.06861');
  assert.equal(paramsNoSim.get('fromLon'), '141.35082');
  assert.equal(paramsNoSim.get('fromName'), '札幌車站');
  assert.equal(paramsNoSim.get('toLat'), '43.19944');
  assert.equal(paramsNoSim.get('toLon'), '141.00189');
  assert.equal(paramsNoSim.get('toName'), '小樽運河');
  assert.equal(paramsNoSim.get('pref'), 'bus_preferred');
  assert.equal(paramsNoSim.get('date'), null);
  assert.equal(paramsNoSim.get('time'), null);

  const parsedNoSim = helpers.parseSharePlanSearch(pathNoSim.slice('/app'.length));
  assert.ok(parsedNoSim);
  assert.equal(parsedNoSim.from.nameZh, '札幌車站');
  assert.equal(parsedNoSim.from.lat, 43.06861);
  assert.equal(parsedNoSim.from.lon, 141.35082);
  assert.equal(parsedNoSim.to.nameZh, '小樽運河');
  assert.equal(parsedNoSim.to.lat, 43.19944);
  assert.equal(parsedNoSim.to.lon, 141.00189);
  assert.equal(parsedNoSim.preference, 'bus_preferred');
  assert.equal(parsedNoSim.sim, undefined);

  // 2. With timeSim enabled
  const pathWithSim = helpers.buildSharePlanPath({
    from,
    to,
    preference: 'cheapest',
    timeSim: { enabled: true, date: '2026-07-20', time: '09:15' },
  });
  const paramsWithSim = new URLSearchParams(pathWithSim.slice('/app?'.length));
  assert.equal(paramsWithSim.get('date'), '2026-07-20');
  assert.equal(paramsWithSim.get('time'), '09:15');

  const parsedWithSim = helpers.parseSharePlanSearch(pathWithSim.slice('/app'.length));
  assert.ok(parsedWithSim);
  assert.equal(parsedWithSim.preference, 'cheapest');
  assert.deepEqual(parsedWithSim.sim, { date: '2026-07-20', time: '09:15' });
});

test('parseSharePlanSearch validates Japan-wide & strict region bounds, preference fallback, and date/time edge cases', async () => {
  const helpers = await loadPlannerHelpersModule();

  // Rejects empty / missing coordinates
  assert.equal(helpers.parseSharePlanSearch(''), null);
  assert.equal(helpers.parseSharePlanSearch('?tab=plan'), null);
  assert.equal(
    helpers.parseSharePlanSearch('?fromLat=43.0686&fromLon=141.3508&toLat=43.1994'),
    null
  );

  // Strict Hokkaido bounds reject Tokyo / out-of-Hokkaido coordinates
  assert.equal(
    helpers.parseSharePlanSearch(
      '?fromLat=35.6812&fromLon=139.7671&toLat=43.0686&toLon=141.3508',
      helpers.HOKKAIDO_BOUNDS
    ),
    null,
    'Tokyo latitude (35.68) must be rejected under strict Hokkaido bounds'
  );
  assert.equal(
    helpers.parseSharePlanSearch(
      '?fromLat=43.0686&fromLon=137.5&toLat=43.1&toLon=141.35',
      helpers.HOKKAIDO_BOUNDS
    ),
    null,
    'Longitude < 138 must be rejected under strict Hokkaido bounds'
  );

  // Default Japan-wide bounds accept Okinawa & Tokyo while rejecting out-of-Japan / NaN coordinates
  const okinawaParsed = helpers.parseSharePlanSearch(
    '?tab=plan&region=okinawa&fromLat=26.2048&fromLon=127.6458&toLat=26.3165&toLon=127.7576'
  );
  assert.ok(okinawaParsed, 'Okinawa coordinates must be accepted under default JAPAN_WIDE_BOUNDS');
  assert.equal(okinawaParsed.from.lat, 26.2048);

  const okinawaPath = helpers.buildSharePlanPath({
    from: okinawaParsed.from,
    to: okinawaParsed.to,
    regionId: 'okinawa',
  });
  assert.equal(new URLSearchParams(okinawaPath.slice('/app?'.length)).get('region'), 'okinawa');

  assert.equal(
    helpers.parseSharePlanSearch(
      '?fromLat=43.0686&fromLon=141.3508&toLat=47.5&toLon=141.35'
    ),
    null,
    'Latitude > 46 must be rejected'
  );
  assert.equal(
    helpers.parseSharePlanSearch(
      '?fromLat=43.0686&fromLon=120.5&toLat=43.1&toLon=141.35'
    ),
    null,
    'Longitude < 122 must be rejected'
  );
  assert.equal(
    helpers.parseSharePlanSearch(
      '?fromLat=abc&fromLon=141.35&toLat=43.1&toLon=141.35'
    ),
    null,
    'NaN coordinates must be rejected'
  );

  // Invalid pref falls back to 'best'
  const fallbackPref = helpers.parseSharePlanSearch(
    '?tab=plan&fromLat=43.0686&fromLon=141.3508&toLat=43.1994&toLon=141.0018&pref=not_a_real_pref'
  );
  assert.ok(fallbackPref);
  assert.equal(fallbackPref.preference, 'best');

  // Invalid calendar date or malformed time ignores sim cleanly
  const badDate = helpers.parseSharePlanSearch(
    '?fromLat=43.0686&fromLon=141.3508&toLat=43.1994&toLon=141.0018&date=2026-02-31&time=09:00'
  );
  assert.ok(badDate);
  assert.equal(badDate.sim, undefined);

  const badTime = helpers.parseSharePlanSearch(
    '?fromLat=43.0686&fromLon=141.3508&toLat=43.1994&toLon=141.0018&date=2026-05-01&time=25:99'
  );
  assert.ok(badTime);
  assert.equal(badTime.sim, undefined);

  // JST tomorrow helper rolls across UTC midnight accurately
  // 2026-04-15T16:00:00Z === 2026-04-16 01:00 JST -> tomorrow JST is 2026-04-17
  const utcMs = Date.UTC(2026, 3, 15, 16, 0, 0);
  assert.equal(helpers.getTomorrowJstDate(utcMs), '2026-04-17');
});

test('Phase 2 planner components maintain modularity (TripPlannerPanel <= 450 lines) and wire UX contracts', () => {
  const panelSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/TripPlannerPanel.tsx'),
    'utf8'
  );
  const panelLines = panelSrc.split('\n').length;
  assert.ok(
    panelLines <= 450,
    `TripPlannerPanel.tsx should stay <= 450 lines for maintainability (got ${panelLines})`
  );
  assert.match(panelSrc, /parseSharePlanSearch\(/);
  assert.match(panelSrc, /buildSharePlanPath\(/);
  assert.match(panelSrc, /getTrainOperationStatusApi\(/);
  assert.match(panelSrc, /simOverride\?:/);

  const resultsSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/planner/PlannerResultsView.tsx'),
    'utf8'
  );
  assert.match(resultsSrc, /onSharePlan\?:/);
  assert.match(resultsSrc, /分享行程/);
  assert.match(resultsSrc, /已複製連結 ✓/);

  const inputCardSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/planner/PlannerInputCard.tsx'),
    'utf8'
  );
  assert.match(inputCardSrc, /現在出發 \(JST\)/);
  assert.match(inputCardSrc, /預約出發：/);
  assert.match(inputCardSrc, /× 改回現在/);
  assert.match(inputCardSrc, /明天 09:00/);
  assert.match(inputCardSrc, /明天 13:00/);
  assert.match(inputCardSrc, /套用 \/ 關閉/);
  // Every <button in PlannerInputCard must declare type="button"
  const buttonTags = [...inputCardSrc.matchAll(/<button\b([^>]*)>/g)];
  assert.ok(buttonTags.length >= 6);
  for (const m of buttonTags) {
    assert.match(m[1], /type="button"/, `All buttons in PlannerInputCard must have type="button": ${m[0]}`);
  }

  const bannerSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/planner/TrainDisruptionBanner.tsx'),
    'utf8'
  );
  assert.match(bannerSrc, /hasDisruption !== true/);
  assert.match(bannerSrc, /JR 北海道運行異動：/);
  assert.match(bannerSrc, /優先改搭公車／市電/);
  assert.match(bannerSrc, /官方情報 ↗/);
});
