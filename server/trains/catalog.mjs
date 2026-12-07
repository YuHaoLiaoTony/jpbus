import { SAPPORO_ALL_TRAIN_LINES } from '../sapporo_transit.mjs';

export function getTrainOperatorNameZh(operatorId) {
  if (operatorId === 'donan_isaribi') return '道南いさりび鉄道';
  if (operatorId === 'sapporo_subway') return '札幌市營地下鐵';
  if (operatorId === 'sapporo_tram') return '札幌市電（路面電車）';
  return 'JR北海道';
}


// Official JR Hokkaido station numbering color palette (from station.csv 色ID)
export const JR_COLOR_BY_ID = {
  '01': '#009944', // Sapporo 01
  '02': '#0072BC', // H / N / M (Hakodate / Muroran / Chitose)
  '03': '#00B2EB', // AP (New Chitose Airport)
  '04': '#E60012', // S (Otaru / Hakodate Main west)
  '05': '#00A040', // G (Gakuen-toshi / Sassho)
  '06': '#F39800', // A (Asahikawa / Sekihoku)
  '07': '#A44B9A', // K (Sekisho / Obihiro / Kushiro)
  '08': '#D9538F', // B (Senmo)
  '09': '#8957A1', // T (Nemuro Takikawa-Furano)
  '10': '#8FC31F', // F (Furano)
  '11': '#8B5E3C', // W (Soya)
  '12': '#009944', // Unnumbered / Shinkansen / Local
};

// Known Traditional Chinese & English aliases + coordinates fallback for major Hokkaido stations
export const STATION_METADATA_OVERRIDES = {
  函館: { zh: '函館', en: 'Hakodate', major: 100 },
  新函館北斗: { zh: '新函館北斗', en: 'Shin-Hakodate-Hokuto', major: 98 },
  五稜郭: { zh: '五稜郭', en: 'Goryokaku', major: 90 },
  大沼公園: { zh: '大沼公園', en: 'Onuma-Koen', major: 86 },
  木古内: { zh: '木古內', en: 'Kikonai', major: 84 },
  森: { zh: '森', en: 'Mori', major: 70 },
  八雲: { zh: '八雲', en: 'Yakumo', major: 65 },
  長万部: { zh: '長萬部', en: 'Oshamambe', major: 72 },
  洞爺: { zh: '洞爺', en: 'Toya', major: 78 },
  登別: { zh: '登別', en: 'Noboribetsu', major: 82 },
  東室蘭: { zh: '東室蘭', en: 'Higashi-Muroran', major: 74 },
  室蘭: { zh: '室蘭', en: 'Muroran', major: 72 },
  札幌: { zh: '札幌', en: 'Sapporo', major: 99 },
  新千歳空港: { zh: '新千歲空港', en: 'New Chitose Airport', major: 96 },
  小樽: { zh: '小樽', en: 'Otaru', major: 92 },
  新札幌: { zh: '新札幌', en: 'Shin-Sapporo', major: 88 },
  南千歳: { zh: '南千歲', en: 'Minami-Chitose', major: 85 },
  千歳: { zh: '千歲', en: 'Chitose', major: 76 },
  手稲: { zh: '手稻', en: 'Teine', major: 80 },
  琴似: { zh: '琴似', en: 'Kotoni', major: 72 },
  桑園: { zh: '桑園', en: 'Soen', major: 72 },
  北広島: { zh: '北廣島', en: 'Kitahiroshima', major: 75 },
  恵庭: { zh: '惠庭', en: 'Eniwa', major: 70 },
  苫小牧: { zh: '苫小牧', en: 'Tomakomai', major: 80 },
  江別: { zh: '江別', en: 'Ebetsu', major: 68 },
  岩見沢: { zh: '岩見澤', en: 'Iwamizawa', major: 74 },
  倶知安: { zh: '俱知安', en: 'Kutchan', major: 76 },
  ニセコ: { zh: '二世谷', en: 'Niseko', major: 80 },
  余市: { zh: '余市', en: 'Yoichi', major: 72 },
  小樽築港: { zh: '小樽築港', en: 'Otaru-Chikko', major: 70 },
  当別: { zh: '當別', en: 'Tobetsu', major: 64 },
  旭川: { zh: '旭川', en: 'Asahikawa', major: 94, lat: 43.7627, lon: 142.3587 },
  美瑛: { zh: '美瑛', en: 'Biei', major: 84 },
  富良野: { zh: '富良野', en: 'Furano', major: 86 },
  滝川: { zh: '瀧川', en: 'Takikawa', major: 70 },
  深川: { zh: '深川', en: 'Fukagawa', major: 66 },
  名寄: { zh: '名寄', en: 'Nayoro', major: 68 },
  稚内: { zh: '稚內', en: 'Wakkanai', major: 82 },
  トマム: { zh: 'Tomamu 星野渡假村', en: 'Tomamu', major: 78 },
  新得: { zh: '新得', en: 'Shintoku', major: 65 },
  帯広: { zh: '帶廣', en: 'Obihiro', major: 90 },
  釧路: { zh: '釧路', en: 'Kushiro', major: 88 },
  根室: { zh: '根室', en: 'Nemuro', major: 74 },
  網走: { zh: '網走', en: 'Abashiri', major: 86 },
  北見: { zh: '北見', en: 'Kitami', major: 76 },
  遠軽: { zh: '遠輕', en: 'Engaru', major: 66 },
  知床斜里: { zh: '知床斜里', en: 'Shiretoko-Shari', major: 78 },
  摩周: { zh: '摩周', en: 'Mashu', major: 74 },
  川湯温泉: { zh: '川湯溫泉', en: 'Kawayu-Onsen', major: 70 },
  奥津軽いまべつ: { zh: '奧津輕今別', en: 'Okutsugaru-Imabetsu', major: 0 },
};

// Donan Isaribi Railway intermediate stations (函館 & 五稜郭 & 木古内 are already in JR station.csv)
export const ISARIBI_EXTRA_STATIONS = [
  { id: 'isaribi_sh11', code: 'sh11', nameJa: '七重浜', nameZh: '七重濱', kana: 'ななえはま', en: 'Nanaehama', lat: 41.8147, lon: 140.7131, major: 62 },
  { id: 'isaribi_sh10', code: 'sh10', nameJa: '東久根別', nameZh: '東久根別', kana: 'ひがしくねべつ', en: 'Higashi-Kunebetsu', lat: 41.8213, lon: 140.6948, major: 50 },
  { id: 'isaribi_sh09', code: 'sh09', nameJa: '久根別', nameZh: '久根別', kana: 'くねべつ', en: 'Kunebetsu', lat: 41.8229, lon: 140.6806, major: 52 },
  { id: 'isaribi_sh08', code: 'sh08', nameJa: '清川口', nameZh: '清川口', kana: 'きよかわぐち', en: 'Kiyokawaguchi', lat: 41.8206, lon: 140.6681, major: 50 },
  { id: 'isaribi_sh07', code: 'sh07', nameJa: '上磯', nameZh: '上磯', kana: 'かみいそ', en: 'Kamiiso', lat: 41.8168, lon: 140.6542, major: 68 },
  { id: 'isaribi_sh06', code: 'sh06', nameJa: '茂辺地', nameZh: '茂邊地', kana: 'もへじ', en: 'Moheji', lat: 41.7878, lon: 140.6061, major: 52 },
  { id: 'isaribi_sh05', code: 'sh05', nameJa: '渡島当別', nameZh: '渡島當別', kana: 'おしまとうべつ', en: 'Oshima-Tobetsu', lat: 41.7669, lon: 140.5625, major: 58 },
  { id: 'isaribi_sh04', code: 'sh04', nameJa: '釜谷', nameZh: '釜谷', kana: 'かまや', en: 'Kamaya', lat: 41.7410, lon: 140.5205, major: 45 },
  { id: 'isaribi_sh03', code: 'sh03', nameJa: '泉沢', nameZh: '泉澤', kana: 'いずみさわ', en: 'Izumisawa', lat: 41.7203, lon: 140.4939, major: 45 },
  { id: 'isaribi_sh02', code: 'sh02', nameJa: '札苅', nameZh: '札苅', kana: 'さつかり', en: 'Satsukari', lat: 41.6989, lon: 140.4644, major: 45 },
];

// All 21 official Hokkaido train lines (from jrhokkaidonorikae.com/linelist/linelist.php), ordered Hakodate -> Sapporo -> All Hokkaido
export const HOKKAIDO_TRAIN_LINES = [
  // === 函館・道南優先 ===
  {
    id: 'jr_hakodate_south',
    areaId: 'do-nan',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '函館本線・ライナー',
    nameZh: '函館本線（函館 ⇄ 新函館北斗・森・長萬部・東室蘭）',
    nameJa: '函館本線・室蘭本線(函館―新函館北斗―長万部―東室蘭)',
    sectionZh: '含 はこだてライナー・特急北斗・普通車',
    downSid: '2810',
    upSid: '2811',
    downLabelZh: '函館 ➔ 新函館北斗・森・東室蘭',
    upLabelZh: '東室蘭・森・新函館北斗 ➔ 函館',
    color: '#0072BC',
    featured: true,
  },
  {
    id: 'jr_express_hokuto',
    areaId: 'do-nan',
    operatorNameZh: 'JR北海道',
    category: 'express',
    categoryLabelZh: '特急 北斗・鈴蘭',
    nameZh: '特急 北斗・すずらん（函館・東室蘭 ⇄ 札幌）',
    nameJa: '［特急］すずらん・北斗(函館・東室蘭・室蘭―札幌)',
    sectionZh: '函館 ⇄ 新函館北斗 ⇄ 洞爺 ⇄ 登別 ⇄ 札幌',
    downSid: '150',
    upSid: '151',
    downLabelZh: '函館・室蘭 ➔ 札幌（下り）',
    upLabelZh: '札幌 ➔ 東室蘭・函館（上り）',
    color: '#DC2626',
    featured: true,
  },
  {
    id: 'jr_shinkansen',
    areaId: 'do-nan',
    operatorNameZh: 'JR北海道',
    category: 'shinkansen',
    categoryLabelZh: '北海道新幹線',
    nameZh: '北海道新幹線（新函館北斗 ⇄ 新青森・仙台・東京）',
    nameJa: '東北・北海道新幹線(東京―新青森―新函館北斗)',
    sectionZh: 'はやぶさ Hayabusa・はやて Hayate',
    downSid: '30',
    upSid: '31',
    downLabelZh: '東京・新青森 ➔ 新函館北斗（下り）',
    upLabelZh: '新函館北斗 ➔ 新青森・東京（上り）',
    requireStationsJa: ['新函館北斗', '木古内'],
    color: '#0D9488',
    featured: true,
  },
  {
    id: 'donan_isaribi',
    areaId: 'do-nan',
    operatorNameZh: '道南いさりび鉄道',
    category: 'isaribi',
    categoryLabelZh: '道南漁火鐵道',
    nameZh: '道南いさりび鉄道（函館 ⇄ 五稜郭・上磯 ⇄ 木古內）',
    nameJa: '道南いさりび鉄道(木古内―函館)',
    sectionZh: '函館 ⇄ 五稜郭 ⇄ 七重濱 ⇄ 上磯 ⇄ 木古內',
    downSid: '2970',
    upSid: '2971',
    downLabelZh: '木古內・上磯 ➔ 五稜郭・函館',
    upLabelZh: '函館・五稜郭 ➔ 上磯・木古內',
    color: '#0284C7',
    featured: true,
  },

  // === 札幌・道央（JR＋札幌市營地下鐵＋札幌市電） ===
  ...SAPPORO_ALL_TRAIN_LINES,
  {
    id: 'jr_rapid_airport',
    areaId: 'do-o',
    operatorNameZh: 'JR北海道',
    category: 'rapid',
    categoryLabelZh: '機場快線 Airport',
    nameZh: '快速・特快エアポート（新千歲空港 ⇄ 札幌 ⇄ 小樽）',
    nameJa: '［特快］［快速］［区快］エアポート(新千歳空港―札幌―小樽)',
    sectionZh: '新千歲空港 ⇄ 南千歲 ⇄ 新札幌 ⇄ 札幌 ⇄ 小樽',
    downSid: '9650',
    upSid: '9651',
    downLabelZh: '新千歲空港 ➔ 札幌・小樽',
    upLabelZh: '小樽・札幌 ➔ 新千歲空港',
    color: '#0284C7',
    featured: true,
  },
  {
    id: 'jr_chitose_muroran',
    areaId: 'do-o',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '千歲線・室蘭本線',
    nameZh: '千歲線・室蘭本線（室蘭・苫小牧・新千歲空港 ⇄ 札幌）',
    nameJa: '室蘭本線・千歳線(室蘭―東室蘭―苫小牧・新千歳空港―札幌)',
    sectionZh: '札幌近郊・新札幌・北廣島・惠庭・千歲・苫小牧',
    downSid: '9850',
    upSid: '9851',
    downLabelZh: '室蘭・苫小牧・新千歲 ➔ 札幌',
    upLabelZh: '札幌 ➔ 新千歲・苫小牧・室蘭',
    color: '#0072BC',
    featured: true,
  },
  {
    id: 'jr_hakodate_otaru_iwamizawa',
    areaId: 'do-o',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '函館本線（札幌圏）',
    nameZh: '函館本線（小樽 ⇄ 手稻 ⇄ 札幌 ⇄ 江別 ⇄ 岩見澤）',
    nameJa: '函館本線(小樽―岩見沢)',
    sectionZh: '小樽・錢函・手稻・琴似・札幌・白石・江別・岩見澤',
    downSid: '2820',
    upSid: '2821',
    downExtraParams: '&e=236&re=254',
    upExtraParams: '&e=254&re=236',
    downLabelZh: '小樽 ➔ 札幌 ➔ 岩見澤',
    upLabelZh: '岩見澤 ➔ 札幌 ➔ 小樽',
    color: '#E60012',
    featured: true,
  },
  {
    id: 'jr_sassho_gakuen',
    areaId: 'do-o',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '學園都市線',
    nameZh: '札沼線＜學園都市線＞（札幌 ⇄ 當別 ⇄ 北海道醫療大學）',
    nameJa: '札沼線＜学園都市線＞(札幌―当別―北海道医療大学)',
    sectionZh: '札幌 ⇄ 桑園 ⇄ 麻生近郊 ⇄ 愛之里公園 ⇄ 當別',
    downSid: '2860',
    upSid: '2861',
    downLabelZh: '札幌 ➔ 當別・北海道醫療大學',
    upLabelZh: '北海道醫療大學・當別 ➔ 札幌',
    color: '#00A040',
    featured: false,
  },
  {
    id: 'jr_hakodate_mountain',
    areaId: 'do-o',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '函館本線（山線）',
    nameZh: '函館本線 山線（長萬部 ⇄ 二世谷 ⇄ 俱知安 ⇄ 余市 ⇄ 小樽）',
    nameJa: '函館本線(長万部―小樽)',
    sectionZh: '二世谷 Niseko・俱知安・余市・小樽',
    downSid: '2850',
    upSid: '2851',
    downLabelZh: '長萬部・二世谷 ➔ 俱知安・小樽',
    upLabelZh: '小樽・余市 ➔ 俱知安・長萬部',
    color: '#EA580C',
    featured: false,
  },
  {
    id: 'jr_muroran_iwamizawa',
    areaId: 'do-o',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '室蘭本線（內陸）',
    nameZh: '室蘭本線（苫小牧 ⇄ 追分 ⇄ 岩見澤）',
    nameJa: '室蘭本線(苫小牧―岩見沢)',
    sectionZh: '苫小牧・早來・追分・栗山・岩見澤',
    downSid: '2840',
    upSid: '2841',
    downLabelZh: '苫小牧 ➔ 追分 ➔ 岩見澤',
    upLabelZh: '岩見澤 ➔ 追分 ➔ 苫小牧',
    color: '#059669',
    featured: false,
  },
  {
    id: 'jr_hidaka',
    areaId: 'do-o',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '日高本線',
    nameZh: '日高本線（苫小牧 ⇄ 鵡川）',
    nameJa: '日高本線(苫小牧―鵡川)',
    sectionZh: '苫小牧・勇拂・濱厚真・鵡川',
    downSid: '2830',
    upSid: '2831',
    downLabelZh: '苫小牧 ➔ 鵡川',
    upLabelZh: '鵡川 ➔ 苫小牧',
    color: '#16A34A',
    featured: false,
  },

  // === 道北（旭川・富良野・稚內） ===
  {
    id: 'jr_express_north',
    areaId: 'do-hoku',
    operatorNameZh: 'JR北海道',
    category: 'express',
    categoryLabelZh: '特急 丁香・神威・宗谷',
    nameZh: '特急 ライラック・カムイ・宗谷・オホーツク（札幌 ⇄ 旭川 ⇄ 網走・稚內）',
    nameJa: '［特急］ライラック・カムイ・オホーツク・宗谷・サロベツ(札幌―旭川―網走・稚内)',
    sectionZh: '札幌 ⇄ 岩見澤 ⇄ 瀧川 ⇄ 旭川 ⇄ 名寄・稚內・網走',
    downSid: '110',
    upSid: '111',
    downLabelZh: '札幌 ➔ 旭川・網走・稚內',
    upLabelZh: '稚內・網走・旭川 ➔ 札幌',
    color: '#D97706',
    featured: true,
  },
  {
    id: 'jr_hakodate_asahikawa',
    areaId: 'do-hoku',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '函館本線（旭川方面）',
    nameZh: '函館本線（岩見澤 ⇄ 瀧川 ⇄ 深川 ⇄ 旭川）',
    nameJa: '函館本線(岩見沢―旭川)',
    sectionZh: '岩見澤・美唄・砂川・瀧川・深川・旭川',
    downSid: '2820',
    upSid: '2821',
    downExtraParams: '&e=254&re=89',
    upExtraParams: '&e=89&re=254',
    downLabelZh: '岩見澤 ➔ 瀧川 ➔ 旭川',
    upLabelZh: '旭川 ➔ 瀧川 ➔ 岩見澤',
    color: '#F39800',
    featured: false,
  },
  {
    id: 'jr_furano',
    areaId: 'do-hoku',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '富良野線',
    nameZh: '富良野線（旭川 ⇄ 美瑛 ⇄ 中富良野 ⇄ 富良野）',
    nameJa: '富良野線(旭川―美瑛―富良野)',
    sectionZh: '旭川・美瑛・美馬牛・上富良野・中富良野・富良野',
    downSid: '2880',
    upSid: '2881',
    downLabelZh: '旭川 ➔ 美瑛 ➔ 富良野',
    upLabelZh: '富良野 ➔ 美瑛 ➔ 旭川',
    color: '#65A30D',
    featured: true,
  },
  {
    id: 'jr_soya',
    areaId: 'do-hoku',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '宗谷本線',
    nameZh: '宗谷本線（旭川 ⇄ 名寄 ⇄ 音威子府 ⇄ 稚內）',
    nameJa: '宗谷本線(旭川―名寄―稚内)',
    sectionZh: '旭川・士別・名寄・幌延・南稚內・稚內',
    downSid: '2890',
    upSid: '2891',
    downLabelZh: '旭川 ➔ 名寄 ➔ 稚內',
    upLabelZh: '稚內 ➔ 名寄 ➔ 旭川',
    color: '#8B5E3C',
    featured: false,
  },
  {
    id: 'jr_nemuro_furano',
    areaId: 'do-hoku',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '根室本線（富良野）',
    nameZh: '根室本線（瀧川 ⇄ 蘆別 ⇄ 富良野）',
    nameJa: '根室本線(滝川―富良野)',
    sectionZh: '瀧川・赤平・蘆別・富良野',
    downSid: '2900',
    upSid: '2901',
    downLabelZh: '瀧川 ➔ 蘆別 ➔ 富良野',
    upLabelZh: '富良野 ➔ 蘆別 ➔ 瀧川',
    color: '#7C3AED',
    featured: false,
  },

  // === 道東（帶廣・釧路・網走・根室） ===
  {
    id: 'jr_express_east',
    areaId: 'do-to',
    operatorNameZh: 'JR北海道',
    category: 'express',
    categoryLabelZh: '特急 大空・十勝',
    nameZh: '特急 おおぞら・とかち（札幌 ⇄ 南千歲 ⇄ 帶廣 ⇄ 釧路）',
    nameJa: '［特急］おおぞら・とかち(札幌―帯広―釧路)',
    sectionZh: '札幌 ⇄ 南千歲 ⇄ Tomamu ⇄ 新得 ⇄ 帶廣 ⇄ 釧路',
    downSid: '130',
    upSid: '131',
    downLabelZh: '札幌 ➔ 帶廣・釧路',
    upLabelZh: '釧路・帶廣 ➔ 札幌',
    color: '#9333EA',
    featured: true,
  },
  {
    id: 'jr_sekisho_nemuro',
    areaId: 'do-to',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '石勝線・根室本線',
    nameZh: '石勝線・根室本線（南千歲 ⇄ 新得 ⇄ 帶廣 ⇄ 池田 ⇄ 釧路）',
    nameJa: '石勝線・根室本線(南千歳―新得―帯広―池田―釧路)',
    sectionZh: '南千歲・Tomamu・新得・帶廣・池田・釧路',
    downSid: '2910',
    upSid: '2911',
    downLabelZh: '南千歲・帶廣 ➔ 釧路',
    upLabelZh: '釧路・帶廣 ➔ 南千歲',
    color: '#A44B9A',
    featured: false,
  },
  {
    id: 'jr_sekihoku',
    areaId: 'do-to',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '石北本線',
    nameZh: '石北本線（旭川 ⇄ 上川 ⇄ 遠輕 ⇄ 北見 ⇄ 網走）',
    nameJa: '石北本線(旭川―遠軽―網走)',
    sectionZh: '旭川・上川・遠輕・留邊蘂・北見・美幌・網走',
    downSid: '2920',
    upSid: '2921',
    downLabelZh: '旭川 ➔ 遠輕・北見 ➔ 網走',
    upLabelZh: '網走 ➔ 北見・遠輕 ➔ 旭川',
    color: '#EA580C',
    featured: false,
  },
  {
    id: 'jr_senmo',
    areaId: 'do-to',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '釧網本線',
    nameZh: '釧網本線（網走 ⇄ 知床斜里 ⇄ 摩周 ⇄ 釧路）',
    nameJa: '釧網本線(網走―釧路)',
    sectionZh: '網走・知床斜里・川湯溫泉・摩周・釧路濕原・釧路',
    downSid: '9870',
    upSid: '9871',
    downLabelZh: '網走 ➔ 知床斜里・摩周 ➔ 釧路',
    upLabelZh: '釧路 ➔ 摩周・知床斜里 ➔ 網走',
    color: '#DB2777',
    featured: false,
  },
  {
    id: 'jr_hanasaki',
    areaId: 'do-to',
    operatorNameZh: 'JR北海道',
    category: 'local',
    categoryLabelZh: '花咲線',
    nameZh: '根室本線 花咲線（釧路 ⇄ 厚岸 ⇄ 根室）',
    nameJa: '根室本線(釧路―根室)',
    sectionZh: '釧路・厚岸・茶內・濱中・落石・根室',
    downSid: '2930',
    upSid: '2931',
    downLabelZh: '釧路 ➔ 厚岸 ➔ 根室',
    upLabelZh: '根室 ➔ 厚岸 ➔ 釧路',
    color: '#0D9488',
    featured: false,
  },
];


export function toTraditionalStationName(nameJa) {
  if (STATION_METADATA_OVERRIDES[nameJa]?.zh) {
    return STATION_METADATA_OVERRIDES[nameJa].zh;
  }
  return nameJa
    .replace(/歳/g, '歲')
    .replace(/沢/g, '澤')
    .replace(/広/g, '廣')
    .replace(/帯/g, '帶')
    .replace(/内/g, '內')
    .replace(/稲/g, '稻')
    .replace(/滝/g, '瀧')
    .replace(/浜/g, '濱')
    .replace(/辺/g, '邊')
    .replace(/駅/g, '站')
    .replace(/当/g, '當')
    .replace(/万/g, '萬')
    .replace(/恵/g, '惠')
    .replace(/軽/g, '輕')
    .replace(/芦/g, '蘆')
    .replace(/倶/g, '俱')
    .replace(/銭/g, '錢')
    .replace(/国/g, '國')
    .replace(/黒/g, '黑')
    .replace(/豊/g, '豐')
    .replace(/栄/g, '榮')
    .replace(/桜/g, '櫻')
    .replace(/緑/g, '綠')
    .replace(/島/g, '島')
    .replace(/塩/g, '鹽')
    .replace(/鉄/g, '鐵')
    .replace(/学/g, '學')
    .replace(/医/g, '醫')
    .replace(/療/g, '療')
    .replace(/温/g, '溫');
}

