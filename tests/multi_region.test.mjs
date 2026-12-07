import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import {
  initSchema,
  normalizeSearchText,
  replaceOperatorAtomically,
  syncRegionPois,
} from '../server/db.mjs';
import { createApp } from '../server/index.mjs';
import { getGraphHealth, invalidateGraphCache } from '../server/planner.mjs';
import { registerRegionPlugin, unregisterRegionPlugin } from '../regions/registry.mjs';

const MOCK_OKINAWA_PLUGIN = {
  id: 'mock_okinawa',
  meta: {
    id: 'mock_okinawa',
    nameZh: '沖繩（測試）',
    nameJa: '沖縄（テスト）',
    nameEn: 'Okinawa (Test)',
    status: 'active',
    center: [26.2124, 127.6809],
    zoom: 11,
    bounds: { minLat: 24, maxLat: 27, minLon: 122, maxLon: 132 },
    timezone: 'Asia/Tokyo',
    descriptionZh: '純 GTFS 沖繩測試區域插件（無鐵道外掛、無特例業者鉤子）。',
  },
  areas: [
    {
      id: 'all',
      nameZh: '全沖繩',
      nameJa: '全沖縄',
      nameEn: 'All Okinawa',
      center: [26.2124, 127.6809],
      zoom: 11,
    },
    {
      id: 'naha',
      nameZh: '那霸・中南部',
      nameJa: '那覇・中南部',
      nameEn: 'Naha',
      center: [26.2124, 127.6809],
      zoom: 12,
    },
  ],
  quickCities: [
    { label: '那霸', lat: 26.2124, lon: 127.6809, zoom: 13 },
    { label: '美國村', lat: 26.3165, lon: 127.7576, zoom: 14 },
  ],
  popularPresets: [
    {
      label: '那霸機場 ➔ 美國村',
      tag: '120 號公車',
      from: {
        id: 'poi:ok_naha_airport',
        kind: 'poi',
        nameZh: '那霸機場',
        nameJa: '那覇空港',
        subtitle: '機場',
        badge: '交通',
        color: '#0284C7',
        lat: 26.2048,
        lon: 127.6458,
      },
      to: {
        id: 'poi:ok_american_village',
        kind: 'poi',
        nameZh: '美國村',
        nameJa: 'アメリカンビレッジ',
        subtitle: '景點',
        badge: '景點',
        color: '#0EA5E9',
        lat: 26.3165,
        lon: 127.7576,
      },
    },
  ],
  staticFeeds: [],
  realtimeFeeds: [],
  pois: [
    {
      id: 'poi:ok_naha_airport',
      areaId: 'naha',
      category: 'transport',
      nameJa: '那覇空港',
      nameZh: '那霸機場',
      nameEn: 'Naha Airport',
      aliases: 'OKA 那霸空港',
      tags: ['機場', 'airport'],
      lat: 26.2048,
      lon: 127.6458,
      popularity: 100,
    },
    {
      id: 'poi:ok_american_village',
      areaId: 'naha',
      category: 'sightseeing',
      nameJa: '美浜アメリカンビレッジ',
      nameZh: '美國村',
      nameEn: 'American Village',
      aliases: '北谷 美國村 Mihama',
      tags: ['景點', '購物'],
      lat: 26.3165,
      lon: 127.7576,
      popularity: 95,
    },
  ],
  // Intentionally NO railAdapter and NO operatorHooks to prove pure-GTFS plugin isolation
};

function seedMultiRegionTestDb(db) {
  initSchema(db);
  syncRegionPois(db, 'mock_okinawa', MOCK_OKINAWA_PLUGIN.pois);

  const nowIso = new Date().toISOString();

  // 1. Seed pure-GTFS mock_okinawa operator `okibus` (1 route, 3 stops, 1 daily calendar, 2 trips)
  replaceOperatorAtomically(
    db,
    'okibus',
    { routesCount: 1, stopsCount: 3, tripsCount: 2 },
    () => {
      db.prepare(
        `INSERT OR REPLACE INTO operators
         (operator_id, region_id, area_id, name_ja, name_zh, name_en, color, url, phone,
          source_name, feed_start_date, feed_end_date, has_gtfs_rt, route_count, stop_count, trip_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        'okibus',
        'mock_okinawa',
        'naha',
        '琉球バス交通',
        '琉球巴士交通',
        'Ryukyu Bus Kotsu',
        '#0EA5E9',
        'https://example.invalid/okibus',
        '',
        'synthetic-gtfs',
        '20200101',
        '20991231',
        0,
        1,
        3,
        2,
        nowIso
      );

      db.prepare(
        `INSERT INTO routes
         (route_uid, operator_id, region_id, route_id, short_name, long_name_ja, long_name_zh, long_name_en, color, text_color, route_type, search_norm)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        'okibus:120',
        'okibus',
        'mock_okinawa',
        '120',
        '120',
        '名護西空港線',
        '120 名護西空港線',
        'Route 120 Nago West Airport Line',
        '#0284C7',
        '#FFFFFF',
        3,
        normalizeSearchText('120', '名護西空港線', '120 名護西空港線', '琉球巴士交通')
      );

      const insStop = db.prepare(
        `INSERT INTO stops
         (stop_uid, operator_id, region_id, stop_id, name_ja, name_zh, name_en, lat, lon, platform_code, zone_id, search_norm)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const okiStops = [
        ['okibus:st_naha_airport', 'st_naha_airport', '那覇空港', '那霸機場', 'Naha Airport', 26.2048, 127.6458, '1', 'z1'],
        ['okibus:st_kokusai', 'st_kokusai', '国際通り', '國際通', 'Kokusai-dori', 26.2155, 127.6845, '2', 'z2'],
        ['okibus:st_american_village', 'st_american_village', 'アメリカンビレッジ', '美國村', 'American Village', 26.3165, 127.7576, '3', 'z3'],
      ];
      for (const [uid, sid, ja, zh, en, lat, lon, pf, z] of okiStops) {
        insStop.run(uid, 'okibus', 'mock_okinawa', sid, ja, zh, en, lat, lon, pf, z, normalizeSearchText(ja, zh, en));
      }

      db.prepare(
        `INSERT INTO calendars
         (service_uid, operator_id, service_id, mon, tue, wed, thu, fri, sat, sun, start_date, end_date)
         VALUES (?, ?, ?, 1, 1, 1, 1, 1, 1, 1, ?, ?)`
      ).run('okibus:daily', 'okibus', 'daily', '20200101', '20991231');

      const insTrip = db.prepare(
        `INSERT INTO trips
         (trip_uid, operator_id, route_uid, service_id, trip_id, headsign_ja, headsign_zh, headsign_en, direction_id, first_dep_sec, last_arr_sec, stop_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insSt = db.prepare(
        `INSERT INTO stop_times
         (trip_uid, stop_uid, stop_sequence, arrival_sec, departure_sec, stop_headsign)
         VALUES (?, ?, ?, ?, ?, ?)`
      );

      // Trip 1: 09:00 -> 09:20 -> 09:50
      insTrip.run('okibus:t1', 'okibus', 'okibus:120', 'daily', 't1', '名護BT行', '往名護・美國村', 'To American Village', 0, 9 * 3600, 9 * 3600 + 50 * 60, 3);
      insSt.run('okibus:t1', 'okibus:st_naha_airport', 1, 9 * 3600, 9 * 3600, '');
      insSt.run('okibus:t1', 'okibus:st_kokusai', 2, 9 * 3600 + 20 * 60, 9 * 3600 + 20 * 60, '');
      insSt.run('okibus:t1', 'okibus:st_american_village', 3, 9 * 3600 + 50 * 60, 9 * 3600 + 50 * 60, '');

      // Trip 2: 10:00 -> 10:20 -> 10:50
      insTrip.run('okibus:t2', 'okibus', 'okibus:120', 'daily', 't2', '名護BT行', '往名護・美國村', 'To American Village', 0, 10 * 3600, 10 * 3600 + 50 * 60, 3);
      insSt.run('okibus:t2', 'okibus:st_naha_airport', 1, 10 * 3600, 10 * 3600, '');
      insSt.run('okibus:t2', 'okibus:st_kokusai', 2, 10 * 3600 + 20 * 60, 10 * 3600 + 20 * 60, '');
      insSt.run('okibus:t2', 'okibus:st_american_village', 3, 10 * 3600 + 50 * 60, 10 * 3600 + 50 * 60, '');

      db.prepare(
        `INSERT INTO fares (operator_id, origin_zone, dest_zone, price, currency)
         VALUES (?, ?, ?, ?, 'JPY')`
      ).run('okibus', 'z1', 'z3', 730);
    }
  );

  // 2. Seed 1 dummy Hokkaido operator + route in the SAME DB to prove cross-region isolation
  replaceOperatorAtomically(
    db,
    'hk_dummy',
    { routesCount: 1, stopsCount: 2, tripsCount: 1 },
    () => {
      db.prepare(
        `INSERT OR REPLACE INTO operators
         (operator_id, region_id, area_id, name_ja, name_zh, name_en, color, url, phone,
          source_name, feed_start_date, feed_end_date, has_gtfs_rt, route_count, stop_count, trip_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        'hk_dummy',
        'hokkaido',
        'do_o',
        '北海道ダミーバス',
        '北海道測試巴士',
        'Hokkaido Dummy Bus',
        '#16A34A',
        '',
        '',
        'synthetic-gtfs',
        '20200101',
        '20991231',
        0,
        1,
        2,
        1,
        nowIso
      );

      db.prepare(
        `INSERT INTO routes
         (route_uid, operator_id, region_id, route_id, short_name, long_name_ja, long_name_zh, long_name_en, color, text_color, route_type, search_norm)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        'hk_dummy:r1',
        'hk_dummy',
        'hokkaido',
        'r1',
        'HK1',
        '札幌ダミー線',
        'HK1 札幌測試線',
        'HK1 Sapporo Dummy Line',
        '#16A34A',
        '#FFFFFF',
        3,
        normalizeSearchText('HK1', '札幌ダミー線', 'HK1 札幌測試線', '北海道測試巴士')
      );

      const insStop = db.prepare(
        `INSERT INTO stops
         (stop_uid, operator_id, region_id, stop_id, name_ja, name_zh, name_en, lat, lon, platform_code, zone_id, search_norm)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      insStop.run('hk_dummy:s1', 'hk_dummy', 'hokkaido', 's1', '札幌駅', '札幌車站', 'Sapporo', 43.0686, 141.3508, '', '', normalizeSearchText('札幌駅', '札幌車站'));
      insStop.run('hk_dummy:s2', 'hk_dummy', 'hokkaido', 's2', '大通公園', '大通公園', 'Odori', 43.0611, 141.3564, '', '', normalizeSearchText('大通公園'));

      db.prepare(
        `INSERT INTO calendars
         (service_uid, operator_id, service_id, mon, tue, wed, thu, fri, sat, sun, start_date, end_date)
         VALUES (?, ?, ?, 1, 1, 1, 1, 1, 1, 1, ?, ?)`
      ).run('hk_dummy:daily', 'hk_dummy', 'daily', '20200101', '20991231');

      db.prepare(
        `INSERT INTO trips
         (trip_uid, operator_id, route_uid, service_id, trip_id, headsign_ja, headsign_zh, headsign_en, direction_id, first_dep_sec, last_arr_sec, stop_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run('hk_dummy:t1', 'hk_dummy', 'hk_dummy:r1', 'daily', 't1', '大通行', '往大通', 'Odori', 0, 9 * 3600, 9 * 3600 + 10 * 60, 2);

      const insSt = db.prepare(
        `INSERT INTO stop_times
         (trip_uid, stop_uid, stop_sequence, arrival_sec, departure_sec, stop_headsign)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      insSt.run('hk_dummy:t1', 'hk_dummy:s1', 1, 9 * 3600, 9 * 3600, '');
      insSt.run('hk_dummy:t1', 'hk_dummy:s2', 2, 9 * 3600 + 10 * 60, 9 * 3600 + 10 * 60, '');
    }
  );
}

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
          // expected when we destroy stream after reading first frame
        });
      }
    );
    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
  });
}

describe('Multi-region plugin isolation contract (synthetic pure-GTFS mock_okinawa)', () => {
  let db;
  let app;
  let server;
  let port;
  let baseUrl;

  before(async () => {
    db = new DatabaseSync(':memory:');
    seedMultiRegionTestDb(db);
    registerRegionPlugin(MOCK_OKINAWA_PLUGIN);
    app = createApp({
      db,
      startPoller: false,
      syncHakobus: false,
      syncTrains: false,
      enableWeeklyRefresh: false,
    });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    unregisterRegionPlugin('mock_okinawa');
    invalidateGraphCache('mock_okinawa');
    if (app?.locals?.streamHub) app.locals.streamHub.closeAll();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) db.close();
  });

  it('1. GET /api/regions includes registered mock_okinawa plugin metadata & bounds', async () => {
    const res = await fetch(`${baseUrl}/api/regions`);
    assert.equal(res.status, 200);
    const data = await res.json();
    const oki = data.regions.find((r) => r.id === 'mock_okinawa');
    assert.ok(oki, 'GET /api/regions must include registered mock_okinawa plugin');
    assert.equal(oki.status, 'active');
    assert.deepEqual(oki.bounds, { minLat: 24, maxLat: 27, minLon: 122, maxLon: 132 });
    for (const activeId of ['hokkaido', 'kanto', 'kansai', 'chubu', 'kyushu', 'okinawa']) {
      const reg = data.regions.find((r) => r.id === activeId);
      assert.ok(reg && reg.status === 'active', `Region ${activeId} must be active`);
    }
  });

  it('2. GET /api/regions/mock_okinawa/overview returns region config, quickCities, popularPresets, and isolated stats', async () => {
    const res = await fetch(`${baseUrl}/api/regions/mock_okinawa/overview`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.region.id, 'mock_okinawa');
    assert.equal(data.stats.operators, 1);
    assert.equal(data.stats.routes, 1);
    assert.equal(data.stats.trainLines, 0);
    assert.ok(Array.isArray(data.quickCities) && data.quickCities.length === 2);
    assert.ok(Array.isArray(data.popularPresets) && data.popularPresets.length === 1);
    assert.equal(data.popularPresets[0].label, '那霸機場 ➔ 美國村');
  });

  it('3. GET /api/regions/mock_okinawa/routes returns ONLY okibus:120 and never leaks Hokkaido routes', async () => {
    const res = await fetch(`${baseUrl}/api/regions/mock_okinawa/routes`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.count, 1);
    assert.equal(data.routes.length, 1);
    assert.equal(data.routes[0].routeUid, 'okibus:120');
    assert.ok(!data.routes.some((r) => r.routeUid === 'hk_dummy:r1'));
  });

  it('4. GET /api/regions/mock_okinawa/stops & /places?q=美國村&external=0 return ONLY mock_okinawa results', async () => {
    const stopsRes = await fetch(`${baseUrl}/api/regions/mock_okinawa/stops`);
    assert.equal(stopsRes.status, 200);
    const stopsData = await stopsRes.json();
    assert.equal(stopsData.count, 3);
    assert.ok(stopsData.stops.every((s) => s.operatorId === 'okibus'));

    const placesRes = await fetch(
      `${baseUrl}/api/regions/mock_okinawa/places?q=${encodeURIComponent('美國村')}&external=0`
    );
    assert.equal(placesRes.status, 200);
    const placesData = await placesRes.json();
    assert.ok(placesData.count >= 1, 'Expected at least 1 place matching 美國村');
    assert.ok(
      placesData.places.some((p) => p.nameZh.includes('美國村')),
      'Places result must include 美國村'
    );
    assert.ok(
      placesData.places.every((p) => p.lat >= 24 && p.lat <= 27 && p.lon >= 122 && p.lon <= 132),
      'All mock_okinawa place results must lie within Okinawa bounds'
    );
  });

  it('5. GET /api/regions/mock_okinawa/plan finds okibus:120 trip using isolated RAPTOR graph (externalRail.expected === 0)', async () => {
    const params = new URLSearchParams({
      fromLat: '26.2048',
      fromLon: '127.6458',
      fromName: '那霸機場',
      toLat: '26.3165',
      toLon: '127.7576',
      toName: '美國村',
      date: '2026-04-15',
      time: '08:45',
    });
    const res = await fetch(`${baseUrl}/api/regions/mock_okinawa/plan?${params.toString()}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.itineraries.length >= 1, 'Expected at least 1 planned itinerary');
    const busItin = data.itineraries.find((it) =>
      it.legs.some((l) => l.mode === 'bus' && l.routeUid === 'okibus:120')
    );
    assert.ok(busItin, 'Planner must return an itinerary riding okibus:120');

    const health = getGraphHealth();
    const okiGraph = health.cached.find((g) => g.regionId === 'mock_okinawa');
    assert.ok(okiGraph, 'Expected cached RAPTOR graph for mock_okinawa');
    assert.equal(okiGraph.externalRail?.expected, 0);
    assert.equal(okiGraph.degraded, false);
  });

  it('6. Graceful no-railAdapter handling for /trains/lines and /trains/status', async () => {
    const linesRes = await fetch(`${baseUrl}/api/regions/mock_okinawa/trains/lines`);
    assert.equal(linesRes.status, 200);
    const linesData = await linesRes.json();
    assert.equal(linesData.count, 0);
    assert.deepEqual(linesData.lines, []);

    const statusRes = await fetch(`${baseUrl}/api/regions/mock_okinawa/trains/status`);
    assert.equal(statusRes.status, 200);
    const statusData = await statusRes.json();
    assert.equal(statusData.operationStatus?.hasDisruption, false);
  });

  it('7. Cross-region isolation & planned/unknown regions return 404', async () => {
    const crossRoute = await fetch(
      `${baseUrl}/api/regions/mock_okinawa/routes/${encodeURIComponent('hk_dummy:r1')}`
    );
    assert.equal(crossRoute.status, 404, 'Hokkaido route must 404 under mock_okinawa');

    const plannedRegion = await fetch(`${baseUrl}/api/regions/tohoku/overview`);
    assert.equal(plannedRegion.status, 404, 'Planned region tohoku must return 404');

    const unknownRegion = await fetch(`${baseUrl}/api/regions/unknown/overview`);
    assert.equal(unknownRegion.status, 404, 'Unknown region must return 404');
  });

  it('8. GET /api/regions/mock_okinawa/stream/routes/okibus%3A120 delivers SSE update and cleans up on close', async () => {
    const ev = await readFirstSseEvent(
      port,
      `/api/regions/mock_okinawa/stream/routes/${encodeURIComponent('okibus:120')}`
    );
    assert.equal(ev.status, 200);
    assert.match(String(ev.headers['content-type']), /text\/event-stream/);
    assert.equal(ev.headers['content-encoding'], undefined, 'SSE must bypass gzip buffering');
    assert.match(ev.frame, /^event: update\ndata: /);
    const payload = JSON.parse(ev.frame.replace(/^event: update\ndata: /, ''));
    assert.equal(payload.route.routeUid, 'okibus:120');

    await new Promise((r) => setTimeout(r, 80));
    const stats = app.locals.streamHub.getStats();
    assert.equal(stats.activeClients, 0);
    assert.equal(stats.activeChannels, 0);
  });
});
