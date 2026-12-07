import {
  HOKKAIDO_AREAS,
  HOKKAIDO_STATIC_FEEDS,
  HOKKAIDO_REALTIME_FEEDS,
} from './feeds.mjs';
import { HOKKAIDO_POIS } from './pois.mjs';
import { ingestJhb } from '../../server/jhb.mjs';
import { ingestHokto } from '../../server/hokto.mjs';
import { ingestChuoAirport } from '../../server/chuo_airport.mjs';
import {
  syncHakobusCatalog,
  getHakobusRouteLiveDetail,
  getHakobusStopArrivals,
} from '../../server/hakobus.mjs';
import {
  HOKKAIDO_TRAIN_LINES,
  getTrainOperatorNameZh,
  syncHokkaidoTrainCatalog,
  getJrHokkaidoOperationStatus,
  getTrainStationTimetable,
  getTrainLineTimetable,
  searchDirectTrains,
  getOfficialTrainFare,
  computeTrainFareSummary,
} from '../../server/jr_hokkaido.mjs';
import {
  SAPPORO_SUBWAY_LINES,
  getSapporoSubwayLineTimetable,
  getSapporoSubwayFare,
  getSapporoTramFare,
} from '../../server/sapporo_transit.mjs';
import { haversineKm } from '../../server/dynamics.mjs';

export const HOKKAIDO_META = {
  id: 'hokkaido',
  nameZh: '北海道',
  nameJa: '北海道',
  nameEn: 'Hokkaido',
  status: 'active',
  center: [43.0642, 141.3469],
  zoom: 8,
  bounds: { minLat: 40, maxLat: 46, minLon: 138, maxLon: 147 },
  timezone: 'Asia/Tokyo',
  descriptionZh:
    '涵蓋道央（札幌・小樽・定山溪・二世谷）、道北（旭川・富良野）、道南（室蘭・登別・函館）、道東（帶廣十勝・釧路・阿寒・網走）與全道高速巴士，整合 GTFS-JP 與北海道拓殖巴士即時 GPS (GTFS-RT)。',
};

export const HOKKAIDO_QUICK_CITIES = [
  { label: '札幌', lat: 43.0686, lon: 141.3508, zoom: 13 },
  { label: '小樽', lat: 43.1977, lon: 140.9937, zoom: 13 },
  { label: '旭川', lat: 43.7632, lon: 142.3588, zoom: 13 },
  { label: '富良野', lat: 43.3468, lon: 142.3914, zoom: 12 },
  { label: '帶廣', lat: 42.918, lon: 143.202, zoom: 12, badge: 'GPS' },
  { label: '函館', lat: 41.7737, lon: 140.7264, zoom: 13, badge: 'GPS' },
  { label: '釧路', lat: 42.9906, lon: 144.382, zoom: 12 },
  { label: '網走', lat: 44.0206, lon: 144.2734, zoom: 12 },
];

export const HOKKAIDO_POPULAR_PRESETS = [
  {
    label: '新千歲機場 ➔ 白色戀人公園',
    tag: 'JR＋地鐵',
    from: {
      id: 'poi:new_chitose_airport',
      kind: 'poi',
      nameZh: '新千歲機場',
      nameJa: '新千歳空港',
      subtitle: '機場',
      badge: '交通',
      color: '#0284C7',
      lat: 42.7875,
      lon: 141.6813,
    },
    to: {
      id: 'poi:sapporo_shiroi_koibito',
      kind: 'poi',
      nameZh: '白色戀人公園',
      nameJa: '白い恋人パーク',
      subtitle: '景點',
      badge: '景點',
      color: '#0EA5E9',
      lat: 43.0887,
      lon: 141.2708,
    },
  },
  {
    label: '大通公園 ➔ 藻岩山纜車',
    tag: '札幌市電',
    from: {
      id: 'poi:sapporo_odori_park',
      kind: 'poi',
      nameZh: '大通公園・札幌電視塔',
      nameJa: '大通公園',
      subtitle: '景點',
      badge: '景點',
      color: '#0EA5E9',
      lat: 43.0611,
      lon: 141.3564,
    },
    to: {
      id: 'poi:sapporo_mt_moiwa',
      kind: 'poi',
      nameZh: '藻岩山纜車',
      nameJa: 'もいわ山ロープウェイ',
      subtitle: '夜景',
      badge: '景點',
      color: '#0EA5E9',
      lat: 43.0309,
      lon: 141.3312,
    },
  },
  {
    label: '函館車站 ➔ 五稜郭塔',
    tag: '函館市電',
    from: {
      id: 'jr:104',
      kind: 'train',
      nameZh: '函館車站',
      nameJa: '函館',
      subtitle: 'JR北海道',
      badge: 'JR/鐵道',
      color: '#0072BC',
      lat: 41.7737,
      lon: 140.7264,
    },
    to: {
      id: 'poi:hakodate_goryokaku_tower',
      kind: 'poi',
      nameZh: '五稜郭塔・五稜郭公園',
      nameJa: '五稜郭タワー',
      subtitle: '景點',
      badge: '景點',
      color: '#0EA5E9',
      lat: 41.7946,
      lon: 140.7539,
    },
  },
  {
    label: '函館車站 ➔ 函館山纜車',
    tag: '百萬夜景',
    from: {
      id: 'jr:104',
      kind: 'train',
      nameZh: '函館車站',
      nameJa: '函館',
      subtitle: 'JR北海道',
      badge: 'JR/鐵道',
      color: '#0072BC',
      lat: 41.7737,
      lon: 140.7264,
    },
    to: {
      id: 'poi:hakodate_mt_ropeway',
      kind: 'poi',
      nameZh: '函館山纜車山麓站',
      nameJa: '函館山ロープウェイ',
      subtitle: '夜景',
      badge: '景點',
      color: '#0EA5E9',
      lat: 41.7634,
      lon: 140.7135,
    },
  },
  {
    label: '札幌車站 ➔ 小樽運河',
    tag: 'JR＋巴士比價',
    from: {
      id: 'jr:1',
      kind: 'train',
      nameZh: '札幌車站',
      nameJa: '札幌',
      subtitle: 'JR北海道',
      badge: 'JR/鐵道',
      color: '#009944',
      lat: 43.0686,
      lon: 141.3508,
    },
    to: {
      id: 'poi:otaru_canal',
      kind: 'poi',
      nameZh: '小樽運河',
      nameJa: '小樽運河',
      subtitle: '景點',
      badge: '景點',
      color: '#0EA5E9',
      lat: 43.1994,
      lon: 141.0018,
    },
  },
  {
    label: '札幌車站 ➔ 旭山動物園',
    tag: '特急＋旭川公車',
    from: {
      id: 'jr:1',
      kind: 'train',
      nameZh: '札幌車站',
      nameJa: '札幌',
      subtitle: 'JR北海道',
      badge: 'JR/鐵道',
      color: '#009944',
      lat: 43.0686,
      lon: 141.3508,
    },
    to: {
      id: 'poi:asahiyama_zoo',
      kind: 'poi',
      nameZh: '旭山動物園',
      nameJa: '旭川市旭山動物園',
      subtitle: '動物園',
      badge: '景點',
      color: '#0EA5E9',
      lat: 43.7684,
      lon: 142.48,
    },
  },
];

const CORE_JR_LINES_FOR_PLANNER = [
  'jr_rapid_airport',
  'jr_hakodate_otaru_iwamizawa',
  'jr_chitose_muroran',
  'jr_hakodate_south',
  'jr_express_hokuto',
  'donan_isaribi',
  'jr_express_north',
  'jr_furano',
  'jr_express_east',
  'jr_sassho_gakuen',
  'jr_hakodate_mountain',
  'jr_hakodate_asahikawa',
  'jr_soya',
  'jr_sekihoku',
  'jr_senmo',
  'jr_sekisho_nemuro',
  'jr_nemuro_furano',
  'jr_hanasaki',
  'jr_muroran_iwamizawa',
  'jr_hidaka',
];

export const HOKKAIDO_REGION_PLUGIN = {
  id: 'hokkaido',
  meta: HOKKAIDO_META,
  areas: HOKKAIDO_AREAS,
  quickCities: HOKKAIDO_QUICK_CITIES,
  popularPresets: HOKKAIDO_POPULAR_PRESETS,
  staticFeeds: HOKKAIDO_STATIC_FEEDS,
  realtimeFeeds: HOKKAIDO_REALTIME_FEEDS,
  pois: HOKKAIDO_POIS,
  customIngesters: [
    { id: 'jhb', nameZh: 'JR北海道巴士', run: (db) => ingestJhb(db) },
    { id: 'hokto', nameZh: '北都交通（新千歲機場連絡巴士）', run: (db) => ingestHokto(db) },
    {
      id: 'chuo_airport',
      nameZh: '北海道中央巴士（新千歲機場連絡巴士）',
      run: (db) => ingestChuoAirport(db),
    },
  ],
  startupSyncs: [{ id: 'hakobus', run: (db) => syncHakobusCatalog(db) }],
  railAdapter: {
    get lines() {
      return HOKKAIDO_TRAIN_LINES;
    },
    plannerCoreLineIds: CORE_JR_LINES_FOR_PLANNER,
    railOperatorIds: ['jr_hokkaido', 'donan_isaribi', 'sapporo_subway'],
    getOperatorNameZh: (operatorId) => getTrainOperatorNameZh(operatorId),
    getGtfsLineId: (operatorId) => (operatorId === 'sapporo_tram' ? 'sapporo_streetcar' : null),
    syncCatalog: (db, opts) => syncHokkaidoTrainCatalog(db, opts),
    getOperationStatus: () => getJrHokkaidoOperationStatus(),
    getStationTimetable: (db, stationId, opts) => getTrainStationTimetable(db, stationId, opts),
    getLineTimetable: (db, lineId, opts) => getTrainLineTimetable(db, lineId, opts),
    searchDirect: (db, opts) => searchDirectTrains(db, opts),
    getPlannerRailTasks: (db, jst) => {
      const calBucket = jst.weekday === 0 || jst.weekday === 6 ? 'holiday' : 'weekday';
      const tasks = [];
      for (const line of SAPPORO_SUBWAY_LINES) {
        for (const direction of ['down', 'up']) {
          tasks.push({
            lkgKey: `${line.id}|${direction}|${calBucket}`,
            mode: 'subway',
            operatorId: 'sapporo_subway',
            matchByName: false,
            run: () => getSapporoSubwayLineTimetable(line.id, { direction, jst }),
          });
        }
      }
      for (const lineId of CORE_JR_LINES_FOR_PLANNER) {
        for (const direction of ['down', 'up']) {
          tasks.push({
            lkgKey: `${lineId}|${direction}|${calBucket}`,
            mode: 'train',
            operatorId: lineId === 'donan_isaribi' ? 'donan_isaribi' : 'jr_hokkaido',
            matchByName: true,
            run: () => getTrainLineTimetable(db, lineId, { direction, jst }),
          });
        }
      }
      return tasks;
    },
    getFare: async (db, fromSt, toSt, jst) => {
      if (fromSt.operatorId === 'sapporo_subway' && toSt.operatorId === 'sapporo_subway') {
        return await getSapporoSubwayFare(db, fromSt.stationId, toSt.stationId);
      }
      if (fromSt.operatorId === 'sapporo_tram' && toSt.operatorId === 'sapporo_tram') {
        return getSapporoTramFare();
      }
      return await getOfficialTrainFare(db, fromSt.nameJa, toSt.nameJa, jst);
    },
    resolveLegFare: async (db, leg, { prevTransit, jst }) => {
      if (leg.mode === 'subway' && leg.operatorId === 'sapporo_subway') {
        if (prevTransit && prevTransit.mode === 'subway' && prevTransit._subwayOriginId) {
          const prevFare = prevTransit.fareYen || 0;
          const combined = await getSapporoSubwayFare(
            db,
            prevTransit._subwayOriginId,
            leg.to.stationId
          );
          const newTotal = combined?.baseFare ?? prevFare;
          const delta = Math.max(0, newTotal - prevFare);
          return {
            fareYen: delta,
            fareNoteZh:
              delta === 0
                ? '站內轉乘不另加價'
                : `轉乘補差額 ¥${delta}（全程 ¥${newTotal}）`,
            subwayOriginId: prevTransit._subwayOriginId,
          };
        }

        const subFare = await getSapporoSubwayFare(db, leg.from.stationId, leg.to.stationId);
        if (subFare?.baseFare) {
          return {
            fareYen: subFare.baseFare,
            fareNoteZh: `札幌地下鐵 ¥${subFare.baseFare}`,
            subwayOriginId: leg.from.stationId,
          };
        }
        return { unknown: true };
      }

      if (leg.operatorId === 'sapporo_tram') {
        const tf = getSapporoTramFare();
        return {
          fareYen: tf.baseFare,
          fareNoteZh: '全線均一 ¥230',
        };
      }

      if (leg.mode === 'train') {
        const jrFare = await getOfficialTrainFare(db, leg.from.nameJa, leg.to.nameJa, jst);
        const summary = computeTrainFareSummary(jrFare, leg.category, leg.seatBadges || []);
        if (summary?.totalFare) {
          return {
            fareYen: summary.totalFare,
            fareNoteZh: summary.labelZh,
          };
        }
        return { unknown: true };
      }

      return undefined;
    },
  },
  operatorHooks: {
    isLiveOperator: (operatorId) => operatorId === 'hakobus',
    isCustomRoute: (uid) => typeof uid === 'string' && uid.startsWith('hakobus:'),
    getRouteLiveDetail: async (db, uid, jst) => {
      const cd = uid.slice('hakobus:'.length);
      return await getHakobusRouteLiveDetail(db, cd, jst);
    },
    customRouteErrorLabel: '無法連線至函館巴士即時系統',
    isCustomStop: (uid) => typeof uid === 'string' && uid.startsWith('hakobus:stop:'),
    getStopLiveArrivals: async (db, uid, jst) => {
      const rest = uid.slice('hakobus:stop:'.length);
      const [busStopCode, poleNo = ''] = rest.split(':');
      if (!/^\d+$/.test(busStopCode)) return null;
      return await getHakobusStopArrivals(db, busStopCode, { poleNo, jst });
    },
    customStopErrorLabel: '無法取得函館巴士站牌時刻表',
    getPlannerHint: ({ fromLat, fromLon, toLat, toLon }) => {
      const inHakodate =
        haversineKm(fromLat, fromLon, 41.7737, 140.7264) < 12 ||
        haversineKm(toLat, toLon, 41.7737, 140.7264) < 12;
      return inHakodate
        ? '函館市區已整合函館市電、JR 與帝產巴士；如需查函館巴士（如往函館山／機場／五稜郭公車），可切換「公車／站牌」查看即時車況。'
        : '';
    },
    getFallbackLegFare: (leg) => {
      if (leg.operatorId === 'hakodate_tram') {
        return { fareYen: 210, fareNoteZh: '約 ¥210–¥260' };
      }
      return null;
    },
  },
};
