import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/index.mjs';

describe('JPBus Hokkaido API integration tests', () => {
  let server;
  let baseUrl;

  before(async () => {
    const app = createApp({ startPoller: false, syncHakobus: false, syncTrains: false });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('sets strict no-store cache headers on all /api/* endpoints', async () => {
    for (const ep of [
      '/api/health',
      '/api/regions',
      '/api/hokkaido/overview',
      '/api/hokkaido/routes?limit=5',
      '/api/hokkaido/stops?q=%E6%9C%AD%E5%B9%8C&limit=5',
      '/api/hokkaido/vehicles?time=12:00&limit=10',
      '/api/hokkaido/trains/stations?q=H75',
      '/api/hokkaido/trains/lines',
    ]) {
      const res = await fetch(`${baseUrl}${ep}`);
      assert.equal(res.status, 200, `Expected 200 for ${ep}`);
      assert.equal(
        res.headers.get('cache-control'),
        'no-store, no-cache, must-revalidate',
        `Missing no-store on ${ep}`
      );
      assert.equal(res.headers.get('pragma'), 'no-cache');
      assert.equal(res.headers.get('etag'), null, `ETag should be disabled on ${ep}`);
    }
  });

  it('returns Hokkaido overview with ingested operators, routes, and stops', async () => {
    const res = await fetch(`${baseUrl}/api/hokkaido/overview`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.region.id, 'hokkaido');
    assert.ok(data.stats.operators >= 15, `Expected >= 15 operators, got ${data.stats.operators}`);
    assert.ok(data.stats.routes >= 700, `Expected >= 700 routes, got ${data.stats.routes}`);
    assert.ok(data.stats.stops >= 14000, `Expected >= 14000 stops, got ${data.stats.stops}`);
  });

  it('supports NFKC full-width/half-width and Traditional Chinese route searches', async () => {
    // Half-width 47A -> Hakodate Bus 47A
    const r47a = await (await fetch(`${baseUrl}/api/hokkaido/routes?q=47A`)).json();
    assert.ok(
      r47a.routes.some((r) => r.routeUid === 'hakobus:2049'),
      'Expected hakobus:2049 for 47A'
    );

    // Half-width 100 -> Hokkaido Chuo full-width １００三井暢貨中心線
    const r100 = await (await fetch(`${baseUrl}/api/hokkaido/routes?q=100`)).json();
    assert.ok(
      r100.routes.some((r) => r.operatorId === 'chuo' && r.longNameZh.includes('三井')),
      'Expected full-width 100 Mitsui Outlet route'
    );

    // Half-width 12H -> Jotetsu full-width １２Ｈ
    const r12h = await (await fetch(`${baseUrl}/api/hokkaido/routes?q=12H`)).json();
    assert.ok(
      r12h.routes.some((r) => r.operatorId === 'jotetsu'),
      'Expected Jotetsu 12H route'
    );

    // Hakodate Tram
    const tram = await (
      await fetch(`${baseUrl}/api/hokkaido/routes?q=${encodeURIComponent('函館市電')}`)
    ).json();
    assert.equal(tram.routes.length, 2);
  });

  it('returns route detail timeline and 404 for unknown routeUid', async () => {
    const list = await (
      await fetch(`${baseUrl}/api/hokkaido/routes?q=${encodeURIComponent('函館市電')}`)
    ).json();
    const uid = list.routes[0].routeUid;

    const okRes = await fetch(
      `${baseUrl}/api/hokkaido/routes/${encodeURIComponent(uid)}?time=12:00`
    );
    assert.equal(okRes.status, 200);
    const detail = await okRes.json();
    assert.ok(detail.directions.length >= 1);
    assert.ok(detail.directions[0].stops.length > 5);

    const notFound = await fetch(`${baseUrl}/api/hokkaido/routes/nonexistent:99999`);
    assert.equal(notFound.status, 404);
  });

  it('returns nearby stops sorted by distance and stop arrival board', async () => {
    const nearby = await (
      await fetch(`${baseUrl}/api/hokkaido/stops?lat=43.0686&lon=141.3508&radius=2&limit=10`)
    ).json();
    assert.ok(nearby.stops.length > 0);
    for (let i = 1; i < nearby.stops.length; i++) {
      assert.ok(
        nearby.stops[i].distanceKm >= nearby.stops[i - 1].distanceKm,
        'Nearby stops must be sorted ascending by distanceKm'
      );
    }

    const stopUid = nearby.stops[0].stopUid;
    const boardRes = await fetch(
      `${baseUrl}/api/hokkaido/stops/${encodeURIComponent(stopUid)}/arrivals?time=12:00`
    );
    assert.equal(boardRes.status, 200);
    const board = await boardRes.json();
    assert.equal(board.stop.stopUid, stopUid);
    assert.ok(Array.isArray(board.upcoming));

    const notFound = await fetch(`${baseUrl}/api/hokkaido/stops/nonexistent:000/arrivals`);
    assert.equal(notFound.status, 404);
  });

  it('returns live schedule-tracked vehicles at midday JST', async () => {
    const res = await fetch(`${baseUrl}/api/hokkaido/vehicles?time=12:00&limit=50`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.scheduleCount > 0, 'Expected active buses at 12:00 JST');
    const v = data.vehicles[0];
    assert.ok(Number.isFinite(v.lat) && Number.isFinite(v.lon));
  });

  it('supports Hokkaido train station search (Hakodate, Sapporo, station code, Isaribi) and train lines catalog', async () => {
    // Search Hakodate by station code H75
    const h75 = await (await fetch(`${baseUrl}/api/hokkaido/trains/stations?q=H75`)).json();
    assert.ok(
      h75.stations.some((s) => s.stationId === 'jr:104' && s.nameJa === '函館'),
      'Expected Hakodate Station (jr:104) for H75'
    );

    // Search New Chitose Airport in Traditional Chinese
    const ap = await (
      await fetch(`${baseUrl}/api/hokkaido/trains/stations?q=${encodeURIComponent('新千歲空港')}`)
    ).json();
    assert.ok(
      ap.stations.some((s) => s.stationId === 'jr:9040' && s.stationCode === 'AP15'),
      'Expected New Chitose Airport station for 新千歲空港'
    );

    // Search Donan Isaribi Railway station
    const isaribi = await (
      await fetch(`${baseUrl}/api/hokkaido/trains/stations?q=${encodeURIComponent('上磯')}`)
    ).json();
    assert.ok(
      isaribi.stations.some((s) => s.operatorId === 'donan_isaribi'),
      'Expected Donan Isaribi station Kamiiso'
    );

    // All 25 Hokkaido train/subway/streetcar lines + area filtering
    const allLines = await (await fetch(`${baseUrl}/api/hokkaido/trains/lines`)).json();
    assert.equal(allLines.count, 25);
    assert.ok(
      allLines.lines.some((l) => l.id === 'sapporo_namboku') &&
        allLines.lines.some((l) => l.id === 'sapporo_tozai') &&
        allLines.lines.some((l) => l.id === 'sapporo_toho') &&
        allLines.lines.some((l) => l.id === 'sapporo_streetcar'),
      'Expected Sapporo Subway 3 lines and Sapporo Streetcar in lines catalog'
    );

    // Search Sapporo Subway (Odori N07) & Sapporo Streetcar (Mt. Moiwa SC10)
    const odori = await (await fetch(`${baseUrl}/api/hokkaido/trains/stations?q=N07`)).json();
    assert.ok(
      odori.stations.some((s) => s.stationId === 'subway:920007' && s.operatorId === 'sapporo_subway'),
      'Expected Sapporo Subway Odori station for N07'
    );
    const moiwa = await (
      await fetch(`${baseUrl}/api/hokkaido/trains/stations?q=${encodeURIComponent('藻岩山')}`)
    ).json();
    assert.ok(
      moiwa.stations.some((s) => s.stationId === 'tram:SC10' && s.operatorId === 'sapporo_tram'),
      'Expected Sapporo Streetcar SC10 for 藻岩山'
    );

    // Sapporo Streetcar flat fare ¥230
    const tramFare = await (
      await fetch(`${baseUrl}/api/hokkaido/trains/fare?from=tram:SC01&to=tram:SC10`)
    ).json();
    assert.equal(tramFare.fare.baseFare, 230);

    // Sapporo Streetcar also searchable as GTFS operator in /api/hokkaido/routes
    const tramRoutes = await (
      await fetch(`${baseUrl}/api/hokkaido/routes?q=${encodeURIComponent('札幌市電')}`)
    ).json();
    assert.ok(
      tramRoutes.routes.some((r) => r.operatorId === 'sapporo_tram'),
      'Expected Sapporo Streetcar in bus/tram routes search'
    );

    const donanLines = await (
      await fetch(`${baseUrl}/api/hokkaido/trains/lines?area=do-nan`)
    ).json();
    assert.ok(
      donanLines.lines.some((l) => l.id === 'jr_express_hokuto') &&
        donanLines.lines.some((l) => l.id === 'donan_isaribi'),
      'Expected Hokuto & Donan Isaribi in do-nan lines'
    );

    // 404 on unknown station or line; 400 on invalid direct search params
    const st404 = await fetch(`${baseUrl}/api/hokkaido/trains/stations/jr:999999/timetable`);
    assert.equal(st404.status, 404);
    const line404 = await fetch(`${baseUrl}/api/hokkaido/trains/lines/nonexistent/timetable`);
    assert.equal(line404.status, 404);
    const search400 = await fetch(`${baseUrl}/api/hokkaido/trains/search?from=jr:104&to=jr:104`);
    assert.equal(search400.status, 400);
    const search404 = await fetch(`${baseUrl}/api/hokkaido/trains/search?from=jr:104&to=jr:999999`);
    assert.equal(search404.status, 404);
    const fare400 = await fetch(`${baseUrl}/api/hokkaido/trains/fare?from=jr:104&to=jr:104`);
    assert.equal(fare400.status, 400);

    // Unified places search (POIs + stations + stops) & multi-modal trip planner API
    const placesRes = await (
      await fetch(`${baseUrl}/api/hokkaido/places?q=${encodeURIComponent('白色戀人')}&external=0`)
    ).json();
    assert.ok(
      placesRes.places.some((p) => p.id === 'poi:sapporo_shiroi_koibito'),
      'Expected curated POI for 白色戀人'
    );

    const nearPlacesRes = await (
      await fetch(
        `${baseUrl}/api/hokkaido/places?category=sightseeing&lat=41.7737&lon=140.7264&sort=distance&limit=10&external=0`
      )
    ).json();
    assert.ok(nearPlacesRes.places.length >= 5);
    assert.equal(nearPlacesRes.places[0].areaId, 'do-nan');
    for (let i = 1; i < nearPlacesRes.places.length; i++) {
      assert.ok(
        nearPlacesRes.places[i].distanceKm >= nearPlacesRes.places[i - 1].distanceKm,
        'API /places?sort=distance must sort ascending by distanceKm'
      );
    }

    const foodRes = await (
      await fetch(
        `${baseUrl}/api/hokkaido/places?category=food&q=${encodeURIComponent('炸豬排')}&lat=43.0686&lon=141.3508&sort=distance&limit=8&external=0`
      )
    ).json();
    assert.ok(foodRes.places.length >= 3, 'Expected offline tonkatsu results via API');
    assert.ok(
      foodRes.places.every((p) => typeof p.distanceKm === 'number'),
      'Expected distanceKm on offline food API results'
    );

    const plan400 = await fetch(`${baseUrl}/api/hokkaido/plan?fromLat=43.06`);
    assert.equal(plan400.status, 400);

    const planRes = await (
      await fetch(
        `${baseUrl}/api/hokkaido/plan?fromLat=41.7737&fromLon=140.7264&fromName=${encodeURIComponent('函館車站')}&toLat=41.7946&toLon=140.7539&toName=${encodeURIComponent('五稜郭塔')}&date=2026-12-01&time=10:00&rail=0`
      )
    ).json();
    assert.ok(planRes.count >= 1, 'Expected planned itinerary for Hakodate -> Goryokaku');
    assert.ok(planRes.itineraries[0].legs.length >= 2);

    // Tile proxy rejects invalid style or out-of-range coordinates with 400
    const badTile = await fetch(`${baseUrl}/tiles/invalid/12/1/1.png`);
    assert.equal(badTile.status, 400);
    const badZoom = await fetch(`${baseUrl}/tiles/osm/99/1/1.png`);
    assert.equal(badZoom.status, 400);
  });
});
