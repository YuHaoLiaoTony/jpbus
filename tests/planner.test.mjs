import test from 'node:test';
import assert from 'node:assert/strict';
import { getDb, syncHokkaidoPois } from '../server/db.mjs';
import { getJstContext } from '../server/dynamics.mjs';
import { planHokkaidoTrips, searchPlaces, normalizePlanPreference } from '../server/planner.mjs';
import { buildPhotonQuery } from '../server/planner/places.mjs';
import { runRaptor } from '../server/planner/raptor.mjs';
import { classifyFoodVenue } from '../server/ingest_food.mjs';

test('buildPhotonQuery translates Taiwanese chain keywords into Japanese OSM queries', () => {
  assert.deepEqual(buildPhotonQuery('7-11 札幌'), { photonQ: 'セブン-イレブン 札幌', isChain: true });
  assert.deepEqual(buildPhotonQuery('Lawson'), { photonQ: 'ローソン', isChain: true });
  assert.deepEqual(buildPhotonQuery('業務超市'), { photonQ: '業務スーパー', isChain: true });
  assert.deepEqual(buildPhotonQuery('大通公園'), { photonQ: '大通公園', isChain: false });
});

test('runRaptor finds direct and 1-transfer journeys on a synthetic transit graph', () => {
  // Synthetic 3-stop graph: Stop 0 --(Route 0, 10:00->10:10)--> Stop 1 --(Route 1, 10:15->10:25)--> Stop 2
  const graph = {
    nodes: [
      { idx: 0, routes: [0], transfers: [] },
      { idx: 1, routes: [0, 1], transfers: [] },
      { idx: 2, routes: [1], transfers: [] },
    ],
    routes: [
      {
        idx: 0,
        meta: { category: 'local' },
        stops: [0, 1],
        stopPosMap: new Map([[0, 0], [1, 1]]),
        trips: [{ firstDep: 36000, depSecs: [36000, 36600], arrSecs: [36000, 36600], meta: { category: 'local' } }],
      },
      {
        idx: 1,
        meta: { category: 'local' },
        stops: [1, 2],
        stopPosMap: new Map([[1, 0], [2, 1]]),
        trips: [{ firstDep: 36900, depSecs: [36900, 37500], arrSecs: [36900, 37500], meta: { category: 'local' } }],
      },
    ],
  };
  const res = runRaptor(graph, {
    accessNodes: [{ nodeIdx: 0, walkSec: 120, roadM: 100 }],
    egressNodes: [{ nodeIdx: 2, walkSec: 120, roadM: 100 }],
    depSec: 35700, // 09:55
    maxRounds: 3,
  });
  assert.equal(res.length, 1);
  assert.equal(res[0].rounds, 2);
  assert.equal(res[0].egress.destArr, 37620); // 10:25 + 2m walk = 10:27
});

test('searchPlaces finds curated Hokkaido POIs by Taiwanese traveler aliases and stations', async () => {
  const db = getDb();
  const count = syncHokkaidoPois(db);
  assert.ok(count >= 50, `Expected >= 50 curated POIs, got ${count}`);

  const penguin = await searchPlaces(db, { q: '企鵝散步', allowExternal: false });
  assert.ok(
    penguin.some((p) => p.id === 'poi:asahiyama_zoo'),
    'Expected 企鵝散步 to match 旭山動物園'
  );

  const nightView = await searchPlaces(db, { q: '百萬夜景', allowExternal: false });
  assert.ok(
    nightView.some((p) => p.id === 'poi:hakodate_mt_ropeway'),
    'Expected 百萬夜景 to match 函館山纜車'
  );

  const choco = await searchPlaces(db, { q: '白色戀人', allowExternal: false });
  assert.ok(
    choco.some((p) => p.id === 'poi:sapporo_shiroi_koibito'),
    'Expected 白色戀人 to match 白色戀人公園'
  );

  // Taiwanese Traditional Chinese variants (貍->狸, 條->条, 臺->台)
  const tanuki = await searchPlaces(db, { q: '貍小路', allowExternal: false });
  assert.ok(
    tanuki.some((p) => p.id === 'poi:sapporo_tanukikoji') &&
      tanuki.some((p) => p.kind === 'tram'),
    'Expected 貍小路 (Taiwan variant) to match 狸小路商店街 and Sapporo Streetcar stop'
  );

  const clock = await searchPlaces(db, { q: '時計臺', allowExternal: false });
  assert.ok(
    clock.some((p) => p.id === 'poi:sapporo_clock_tower'),
    'Expected 時計臺 to match 札幌市時計台'
  );

  // Department stores & supermarkets category filter + search
  const deptStores = await searchPlaces(db, { category: 'shopping', allowExternal: false, limit: 30 });
  assert.ok(
    deptStores.some((p) => p.id === 'poi:sapporo_mitsukoshi') &&
      deptStores.some((p) => p.id === 'poi:sapporo_donki_tanukikoji') &&
      deptStores.some((p) => p.id === 'poi:hakodate_marui_imai'),
    'Expected department stores & Donki under shopping category'
  );

  const supers = await searchPlaces(db, { category: 'supermarket', allowExternal: false, limit: 20 });
  assert.ok(
    supers.some((p) => p.id === 'poi:sapporo_gyomu_susukino') &&
      supers.some((p) => p.id === 'poi:sapporo_seicomart_odori') &&
      supers.some((p) => p.id === 'poi:hakodate_maxvalu_wakamatsu'),
    'Expected supermarkets & Seicomart under supermarket category'
  );
  assert.equal(supers[0].distanceKm, undefined, 'distanceKm should be omitted without reference coords');

  // With origin coordinates (Sapporo Station), searchPlaces includes straight-line distanceKm
  const fromSapporo = await searchPlaces(db, {
    q: '白色戀人',
    lat: 43.0686,
    lon: 141.3508,
    allowExternal: false,
  });
  const shiroi = fromSapporo.find((p) => p.id === 'poi:sapporo_shiroi_koibito');
  assert.ok(shiroi, 'Expected 白色戀人公園 in search results with origin coords');
  assert.ok(
    typeof shiroi.distanceKm === 'number' && shiroi.distanceKm > 5 && shiroi.distanceKm < 10,
    `Expected distanceKm between 5 and 10 km from Sapporo Station, got ${shiroi.distanceKm}`
  );

  // sort='distance' near Hakodate Station surfaces Hakodate sightseeing POIs sorted nearest-first
  const nearHakodate = await searchPlaces(db, {
    category: 'sightseeing',
    lat: 41.7737,
    lon: 140.7264,
    sort: 'distance',
    limit: 15,
    allowExternal: false,
  });
  assert.ok(nearHakodate.length >= 5, 'Expected sightseeing POIs near Hakodate');
  assert.equal(
    nearHakodate[0].areaId,
    'do-nan',
    `Expected nearest sightseeing POI to Hakodate Station to be in do-nan, got ${nearHakodate[0].id}`
  );
  for (let i = 1; i < nearHakodate.length; i++) {
    assert.ok(
      nearHakodate[i].distanceKm >= nearHakodate[i - 1].distanceKm,
      'sort=distance results must be ordered ascending by distanceKm'
    );
  }

  // sort='distance' in 'all' category without query caps nearby stops so POIs are not crowded out
  const allNearHakodate = await searchPlaces(db, {
    lat: 41.7737,
    lon: 140.7264,
    sort: 'distance',
    limit: 22,
    allowExternal: false,
  });
  assert.ok(
    allNearHakodate.some((p) => p.kind === 'poi'),
    'Expected POIs to remain visible in all-category distance sort'
  );
  const stopCount = allNearHakodate.filter((p) => p.kind === 'bus' || p.stopUid).length;
  assert.ok(stopCount <= 5, `Expected at most 5 GTFS stops in default all-category distance sort, got ${stopCount}`);
  for (let i = 1; i < allNearHakodate.length; i++) {
    assert.ok(
      allNearHakodate[i].distanceKm >= allNearHakodate[i - 1].distanceKm,
      'all-category sort=distance results must be ordered ascending by distanceKm'
    );
  }
});

test('planHokkaidoTrips routes Hakodate Tram, Sapporo Streetcar, and short direct walk cleanly', async () => {
  const db = getDb();
  syncHokkaidoPois(db);
  const jst = getJstContext('2026-12-01', '10:00');

  // 1. Hakodate Station -> Goryokaku Tower (Hakodate Tram + walk)
  const hakodatePlan = await planHokkaidoTrips(db, {
    fromLat: 41.7737,
    fromLon: 140.7264,
    fromNameZh: '函館車站',
    toLat: 41.7946,
    toLon: 140.7539,
    toNameZh: '五稜郭塔',
    jst,
    includeExternalRail: false,
  });
  assert.ok(hakodatePlan.itineraries.length >= 1, 'Expected at least 1 Hakodate itinerary');
  const firstHak = hakodatePlan.itineraries[0];
  assert.ok(firstHak.totalDurationMin > 0 && firstHak.totalDurationMin < 90);
  assert.ok(firstHak.legs.some((l) => l.mode === 'tram' && l.operatorId === 'hakodate_tram'));
  assert.ok(hakodatePlan.hakobusHintZh.includes('函館'));

  // 2. Odori Park -> Mt. Moiwa Ropeway (Sapporo Streetcar ¥230)
  const moiwaPlan = await planHokkaidoTrips(db, {
    fromLat: 43.0611,
    fromLon: 141.3564,
    fromNameZh: '大通公園',
    toLat: 43.0309,
    toLon: 141.3312,
    toNameZh: '藻岩山纜車',
    jst,
    includeExternalRail: false,
  });
  assert.ok(moiwaPlan.itineraries.length >= 1, 'Expected at least 1 Mt. Moiwa itinerary');
  assert.equal(moiwaPlan.itineraries[0].totalFareYen, 230);
  assert.ok(moiwaPlan.itineraries[0].legs.some((l) => l.operatorId === 'sapporo_tram'));

  // 3. Short walk Odori Park -> Tanukikoji includes direct walking option
  const walkPlan = await planHokkaidoTrips(db, {
    fromLat: 43.0611,
    fromLon: 141.3564,
    fromNameZh: '大通公園',
    toLat: 43.0571,
    toLon: 141.3519,
    toNameZh: '狸小路商店街',
    jst,
    includeExternalRail: false,
  });
  assert.ok(
    walkPlan.itineraries.some((it) => it.id === 'walk:direct' && it.totalFareYen === 0),
    'Expected direct walk option for short Odori -> Tanukikoji trip'
  );
});

test('classifyFoodVenue maps OSM tags and Japanese names to Taiwanese food categories', () => {
  assert.equal(classifyFoodVenue({ amenity: 'restaurant', cuisine: 'ramen', name: 'テスト店' }).cuisineZh, '拉麵');
  assert.equal(classifyFoodVenue({ amenity: 'restaurant', name: 'とんかつ玉藤' }).cuisineZh, '炸豬排');
  assert.equal(classifyFoodVenue({ amenity: 'restaurant', name: 'スープカレーGARAKU' }).cuisineZh, '湯咖哩');
  assert.equal(classifyFoodVenue({ amenity: 'restaurant', name: '回転寿司 根室花まる' }).cuisineZh, '壽司');
  assert.equal(classifyFoodVenue({ amenity: 'restaurant', name: '松尾ジンギスカン' }).cuisineZh, '成吉思汗');
  assert.equal(classifyFoodVenue({ amenity: 'cafe', name: '森彦珈琲' }).cuisineZh, '咖啡');
});

test('searchPlaces supports 100% offline Hokkaido food search (ramen, tonkatsu, soup curry) with distance sorting', async () => {
  const db = getDb();
  const totalFood = db
    .prepare(`SELECT COUNT(*) AS cnt FROM food_places WHERE region_id = 'hokkaido'`)
    .get().cnt;
  assert.ok(totalFood >= 3000, `Expected >= 3000 offline Hokkaido food places, got ${totalFood}`);

  for (const kw of ['拉麵', '炸豬排', '湯咖哩', '壽司']) {
    const res = await searchPlaces(db, {
      q: kw,
      category: 'food',
      lat: 43.0686,
      lon: 141.3508,
      sort: 'distance',
      limit: 10,
      allowExternal: false,
    });
    assert.ok(res.length >= 3, `Expected >= 3 offline results for ${kw} near Sapporo, got ${res.length}`);
    for (let i = 1; i < res.length; i++) {
      assert.ok(
        res[i].distanceKm >= res[i - 1].distanceKm,
        `Expected ascending distanceKm for ${kw}`
      );
    }
  }

  // Searching food keyword in 'all' category also surfaces local offline restaurants
  const tonkatsuAll = await searchPlaces(db, {
    q: '炸豬排',
    lat: 43.0686,
    lon: 141.3508,
    sort: 'distance',
    limit: 10,
    allowExternal: false,
  });
  assert.ok(
    tonkatsuAll.some((p) => p.badge === '炸豬排'),
    'Expected offline tonkatsu shops when searching 炸豬排 in all category'
  );
});

test('runRaptor supports excludeRail bus-only mode and boards same trip at closer stop', () => {
  // Stop 0 (far) -> Stop 1 (near) -> Stop 2 via Bus; Stop 3 -> Stop 4 via faster Subway
  const graph = {
    nodes: [
      { idx: 0, mode: 'bus', routes: [0], transfers: [] },
      { idx: 1, mode: 'bus', routes: [0], transfers: [] },
      { idx: 2, mode: 'bus', routes: [0], transfers: [] },
      { idx: 3, mode: 'subway', routes: [1], transfers: [] },
      { idx: 4, mode: 'subway', routes: [1], transfers: [] },
    ],
    routes: [
      {
        idx: 0,
        meta: { mode: 'bus', category: 'bus' },
        stops: [0, 1, 2],
        stopPosMap: new Map([[0, 0], [1, 1], [2, 2]]),
        trips: [
          {
            firstDep: 36300,
            depSecs: [36300, 36480, 36900],
            arrSecs: [36300, 36480, 36900],
            meta: { category: 'bus' },
          },
        ],
      },
      {
        idx: 1,
        meta: { mode: 'subway', category: 'local' },
        stops: [3, 4],
        stopPosMap: new Map([[3, 0], [4, 1]]),
        trips: [
          {
            firstDep: 36300,
            depSecs: [36300, 36600],
            arrSecs: [36300, 36600],
            meta: { category: 'local' },
          },
        ],
      },
    ],
  };

  const busOnly = runRaptor(graph, {
    accessNodes: [
      { nodeIdx: 0, walkSec: 420, roadM: 450 },
      { nodeIdx: 1, walkSec: 60, roadM: 20 },
      { nodeIdx: 3, walkSec: 180, roadM: 180 },
    ],
    egressNodes: [
      { nodeIdx: 2, walkSec: 60, roadM: 40 },
      { nodeIdx: 4, walkSec: 60, roadM: 40 },
    ],
    depSec: 35800,
    maxRounds: 2,
    excludeRail: true,
  });
  assert.equal(busOnly.length, 1);
  const ride = busOnly[0].rawLegs.find((l) => l.type === 'ride');
  assert.equal(ride.routeIdx, 0, 'excludeRail must choose the bus route');
  assert.equal(ride.boardNodeIdx, 1, 'must board the same bus trip at the closer Stop 1 instead of walking upstream to Stop 0');
});

test('searchPlaces supports Sapporo shorthand and planHokkaidoTrips routes bus to Nishino Shrine', async () => {
  const db = getDb();
  const shortHits = await searchPlaces(db, { q: '北西17', allowExternal: false });
  assert.ok(
    shortHits.some((p) => p.nameJa.includes('西町北１７') || p.nameJa.includes('北５条西１７')),
    'Expected 北西17 shorthand to match Sapporo JHB stops'
  );

  const jst = getJstContext('2026-12-05', '10:00');
  const plan = await planHokkaidoTrips(db, {
    fromLat: 43.084955,
    fromLon: 141.279007,
    fromNameZh: '西町北17丁目',
    toLat: 43.0597109,
    toLon: 141.2603674,
    toNameZh: '西野神社',
    jst,
    includeExternalRail: false,
  });
  assert.ok(plan.itineraries.length >= 2, `Expected multiple itineraries from 西町北17丁目 to 西野神社, got ${plan.itineraries.length}`);
  const best = plan.itineraries[0];
  assert.ok(
    best.legs.some((l) => l.mode === 'bus' && l.operatorId === 'jhb'),
    'Expected JR Hokkaido Bus leg to serve Nishino Shrine'
  );
  assert.ok(
    best.totalWalkMin <= 15,
    `Expected short walking time with JHB bus near Nishino Shrine, got ${best.totalWalkMin} min`
  );

  // 北5條西17丁目 -> 西野神社 returns multiple distinct strategies (including minimal-walk door-to-door bus)
  const multiPlan = await planHokkaidoTrips(db, {
    fromLat: 43.06416,
    fromLon: 141.330957,
    fromNameZh: '北5條西17丁目',
    toLat: 43.0597109,
    toLon: 141.2603674,
    toNameZh: '西野神社',
    jst,
    includeExternalRail: false,
  });
  assert.ok(
    multiPlan.itineraries.length >= 3,
    `Expected >= 3 diverse bus itineraries from 北5條西17丁目 to 西野神社, got ${multiPlan.itineraries.length}`
  );
  assert.ok(
    multiPlan.itineraries.some((it) => it.totalWalkMin <= 10),
    'Expected a minimal-walk door-to-door itinerary (<= 10 min walk) via 平和1條3丁目'
  );

  // Nishino Shrine -> Shiroi Koibito Park surfaces 発42 -> 西21 transfer at 西野3條2丁目
  const shiroiPlan = await planHokkaidoTrips(db, {
    fromLat: 43.0597109,
    fromLon: 141.2603674,
    fromNameZh: '西野神社',
    toLat: 43.0887,
    toLon: 141.2708,
    toNameZh: '白色戀人公園',
    jst: getJstContext('2026-12-05', '11:20'),
    includeExternalRail: false,
  });
  assert.ok(
    shiroiPlan.itineraries.some((it) => {
      const names = it.legs.filter((l) => l.mode === 'bus').map((l) => l.routeNameZh);
      return names.some((n) => n.includes('發４２') || n.includes('発42')) && names.some((n) => n.includes('西２１') || n.includes('西21'));
    }),
    'Expected 西野神社 -> 白色戀人公園 to include the 発42 -> 西21 bus transfer itinerary'
  );

  // APA Hotel Odori West -> New Chitose Airport surfaces direct Airport Limousine Bus (hokto, ¥1,300)
  const airportPlan = await planHokkaidoTrips(db, {
    fromLat: 43.0582093,
    fromLon: 141.3439445,
    fromNameZh: 'アパホテル〈札幌大通駅前西〉',
    toLat: 42.7875,
    toLon: 141.6813,
    toNameZh: '新千歲機場',
    jst: getJstContext('2026-12-06', '09:10'),
    includeExternalRail: false,
  });
  assert.ok(
    airportPlan.itineraries.some(
      (it) =>
        it.transfers === 0 &&
        it.totalFareYen === 1300 &&
        it.legs.some((l) => (l.operatorId === 'hokto' || l.operatorId === 'chuo_airport') && l.mode === 'bus')
    ),
    'Expected direct New Chitose Airport Limousine Bus (¥1,300) from APA Odori West'
  );

  // Hokkaido-wide coverage regression: Asabu->CTS, Otaru->CTS, Wakkanai->Cape Soya, Nemuro->Cape Nosappu, Shari->Utoro
  const coverageChecks = [
    {
      label: 'Asabu/Kita-24 -> New Chitose Airport (Chuo Airport Bus)',
      from: [43.1095, 141.3385],
      to: [42.7875, 141.6813],
      time: '10:00',
      expectOp: 'chuo_airport',
    },
    {
      label: 'Otaru -> New Chitose Airport (Chuo Airport Bus)',
      from: [43.1977, 140.9937],
      to: [42.7875, 141.6813],
      time: '10:00',
      expectOp: 'chuo_airport',
    },
    {
      label: 'Wakkanai -> Cape Soya (Soya Bus)',
      from: [45.4167, 141.6772],
      to: [45.5228, 141.9367],
      time: '10:00',
      expectOp: 'soya',
    },
    {
      label: 'Nemuro -> Cape Nosappu (Nemuro Kotsu)',
      from: [43.3266, 145.5829],
      to: [43.3852, 145.8169],
      time: '10:00',
      expectOp: 'nemuro',
    },
    {
      label: 'Shiretoko-Shari -> Utoro Onsen (Shari Bus)',
      from: [43.9107, 144.6615],
      to: [44.0725, 144.9966],
      time: '10:00',
      expectOp: 'syari',
    },
  ];
  for (const c of coverageChecks) {
    const r = await planHokkaidoTrips(db, {
      fromLat: c.from[0],
      fromLon: c.from[1],
      fromNameZh: 'A',
      toLat: c.to[0],
      toLon: c.to[1],
      toNameZh: 'B',
      jst: getJstContext('2026-12-06', c.time),
      includeExternalRail: false,
    });
    assert.ok(
      r.itineraries.some((it) => it.legs.some((l) => l.operatorId === c.expectOp)),
      `Expected ${c.label} to route via ${c.expectOp}, got ${r.count} itineraries`
    );
  }
});

test('planHokkaidoTrips honors Google-style route preferences (fewest_transfers, less_walking, cheapest, bus_preferred)', async () => {
  assert.equal(normalizePlanPreference('fewest_transfers'), 'fewest_transfers');
  assert.equal(normalizePlanPreference('less_walking'), 'less_walking');
  assert.equal(normalizePlanPreference('bus_preferred'), 'bus_preferred');
  assert.equal(normalizePlanPreference('unknown_value'), 'best');

  const db = getDb();
  const baseReq = {
    fromLat: 43.0582093,
    fromLon: 141.3439445,
    fromNameZh: 'アパホテル〈札幌大通駅前西〉',
    toLat: 42.7875,
    toLon: 141.6813,
    toNameZh: '新千歲機場',
    jst: getJstContext('2026-12-06', '09:10'),
    includeExternalRail: false,
  };

  const fewest = await planHokkaidoTrips(db, { ...baseReq, preference: 'fewest_transfers' });
  assert.equal(fewest.preference, 'fewest_transfers');
  assert.ok(fewest.itineraries.length >= 1);
  assert.equal(fewest.itineraries[0].transfers, 0, 'fewest_transfers must rank 0-transfer airport bus first');

  const busPref = await planHokkaidoTrips(db, { ...baseReq, preference: 'bus_preferred' });
  assert.equal(busPref.preference, 'bus_preferred');
  assert.ok(
    busPref.itineraries[0].modes.every((m) => m === 'bus' || m === 'tram'),
    'bus_preferred must rank surface-only itinerary first'
  );

  const lessWalk = await planHokkaidoTrips(db, { ...baseReq, preference: 'less_walking' });
  assert.equal(lessWalk.preference, 'less_walking');
  for (let i = 1; i < lessWalk.itineraries.length; i++) {
    assert.ok(
      lessWalk.itineraries[i].totalWalkMin >= lessWalk.itineraries[i - 1].totalWalkMin,
      'less_walking results must be sorted ascending by totalWalkMin'
    );
  }

  const cheapest = await planHokkaidoTrips(db, { ...baseReq, preference: 'cheapest' });
  assert.equal(cheapest.preference, 'cheapest');
  const priced = cheapest.itineraries.filter((it) => it.totalFareYen !== null && !it.isEstimatedFare);
  for (let i = 1; i < priced.length; i++) {
    assert.ok(
      priced[i].totalFareYen >= priced[i - 1].totalFareYen,
      'cheapest results must be sorted ascending by complete totalFareYen'
    );
  }
});
