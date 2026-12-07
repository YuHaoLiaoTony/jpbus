import type { TrainFareInfo, TrainSeatBadge } from '../../types';

export const TRAIN_AREA_PILLS = [
  { id: 'all', label: '全北海道' },
  { id: 'do-nan', label: '道南・函館' },
  { id: 'do-o', label: '道央・札幌' },
  { id: 'do-hoku', label: '道北・旭川' },
  { id: 'do-to', label: '道東・帶廣釧路' },
];

export const FEATURED_STATION_GROUPS = [
  {
    label: '函館・道南',
    accent: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100',
    items: [
      { id: 'jr:104', name: '函館', code: 'H75' },
      { id: 'jr:9643', name: '新函館北斗', code: 'H70' },
      { id: 'jr:4151', name: '五稜郭', code: 'H74' },
      { id: 'jr:443', name: '大沼公園', code: 'H67' },
      { id: 'jr:103', name: '木古內', code: '' },
      { id: 'jr:73', name: '登別', code: 'H28' },
      { id: 'jr:447', name: '洞爺', code: 'H41' },
    ],
  },
  {
    label: '札幌地下鐵・市電',
    accent: 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100',
    items: [
      { id: 'subway:920006', name: '地鐵札幌', code: 'N06/H07' },
      { id: 'subway:920007', name: '大通', code: 'N07/T09' },
      { id: 'subway:920008', name: '薄野', code: 'N08' },
      { id: 'subway:920022', name: '圓山公園', code: 'T06' },
      { id: 'subway:920017', name: '宮之澤', code: 'T01' },
      { id: 'subway:920048', name: '福住', code: 'H14' },
      { id: 'tram:SC01', name: '西4丁目市電', code: 'SC01' },
      { id: 'tram:SC10', name: '藻岩山纜車', code: 'SC10' },
      { id: 'tram:SC24', name: '狸小路市電', code: 'SC24' },
    ],
  },
  {
    label: '札幌・道央 JR',
    accent: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100',
    items: [
      { id: 'jr:1', name: 'JR札幌', code: '01' },
      { id: 'jr:9040', name: '新千歲空港', code: 'AP15' },
      { id: 'jr:4200', name: '小樽', code: 'S15' },
      { id: 'jr:78', name: '新札幌', code: 'H05' },
      { id: 'jr:4284', name: '南千歲', code: 'H14' },
    ],
  },
  {
    label: '道北・道東',
    accent: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100',
    items: [
      { id: 'jr:84', name: '旭川', code: 'A28' },
      { id: 'jr:4396', name: '富良野', code: 'T30' },
      { id: 'jr:4454', name: '美瑛', code: 'F37' },
      { id: 'jr:454', name: '帶廣', code: 'K31' },
      { id: 'jr:458', name: '釧路', code: 'K53' },
      { id: 'jr:442', name: '網走', code: 'A69' },
    ],
  },
];

export const POPULAR_DIRECT_PAIRS = [
  { fromId: 'jr:104', fromName: '函館', toId: 'jr:9643', toName: '新函館北斗', tag: '新幹線接駁' },
  { fromId: 'jr:9643', fromName: '新函館北斗', toId: 'jr:104', toName: '函館', tag: '新幹線接駁' },
  { fromId: 'jr:104', fromName: '函館', toId: 'jr:443', toName: '大沼公園', tag: '道南景點' },
  { fromId: 'jr:443', fromName: '大沼公園', toId: 'jr:104', toName: '函館', tag: '道南景點' },
  { fromId: 'subway:920006', fromName: '地鐵札幌', toId: 'subway:920008', toName: '薄野', tag: '地鐵南北線' },
  { fromId: 'subway:920007', fromName: '大通', toId: 'subway:920022', toName: '圓山公園', tag: '地鐵東西線' },
  { fromId: 'subway:920007', fromName: '大通', toId: 'subway:920017', toName: '宮之澤(白色戀人)', tag: '地鐵東西線' },
  { fromId: 'subway:920006', fromName: '地鐵札幌', toId: 'subway:920048', toName: '福住(巨蛋)', tag: '地鐵東豐線' },
  { fromId: 'tram:SC01', fromName: '西4丁目市電', toId: 'tram:SC10', toName: '藻岩山纜車', tag: '札幌市電 ¥230' },
  { fromId: 'jr:104', fromName: '函館', toId: 'jr:1', toName: '札幌', tag: '特急北斗' },
  { fromId: 'jr:1', fromName: '札幌', toId: 'jr:104', toName: '函館', tag: '特急北斗' },
  { fromId: 'jr:104', fromName: '函館', toId: 'jr:103', toName: '木古內', tag: '漁火鐵道' },
  { fromId: 'jr:9040', fromName: '新千歲空港', toId: 'jr:1', toName: '札幌', tag: '機場快線' },
  { fromId: 'jr:1', fromName: '札幌', toId: 'jr:9040', toName: '新千歲空港', tag: '機場快線' },
  { fromId: 'jr:1', fromName: '札幌', toId: 'jr:4200', toName: '小樽', tag: '道央觀光' },
  { fromId: 'jr:1', fromName: '札幌', toId: 'jr:84', toName: '旭川', tag: '特急神威/丁香' },
  { fromId: 'jr:84', fromName: '旭川', toId: 'jr:4396', toName: '富良野', tag: '富良野線' },
  { fromId: 'jr:1', fromName: '札幌', toId: 'jr:454', toName: '帶廣', tag: '特急大空/十勝' },
];

export function formatDurationZh(mins: number | null): string {
  if (mins === null || mins <= 0) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}分`;
  if (m === 0) return `${h}小時`;
  return `${h}小時${m}分`;
}

export function classifyDepartureType(typeZh: string): 'express' | 'rapid' | 'local' {
  if (/新幹線|特急/.test(typeZh)) return 'express';
  if (/快速|特快|區間快速/.test(typeZh)) return 'rapid';
  return 'local';
}

export function formatFareForCategory(
  fare: TrainFareInfo,
  category: 'shinkansen' | 'express' | 'rapid' | 'local' | undefined,
  seatBadges: TrainSeatBadge[] = []
): string {
  if (fare.baseFare === null || fare.baseFare === undefined) return '—';
  const base = fare.baseFare;
  const isExp =
    category === 'express' ||
    category === 'shinkansen' ||
    seatBadges.some((b) => b.code === 'all_reserved');
  if (isExp) {
    if (fare.expressFee && fare.expressFee > 0) {
      return `¥${(base + fare.expressFee).toLocaleString()}（運賃 ¥${base.toLocaleString()}＋特急 ¥${fare.expressFee.toLocaleString()}）`;
    }
    return `運賃 ¥${base.toLocaleString()}（另需特急券）`;
  }
  if (category === 'rapid' && fare.rapidReservedFee) {
    return `¥${base.toLocaleString()}（指定席 u-seat +¥${fare.rapidReservedFee.toLocaleString()}）`;
  }
  return `¥${base.toLocaleString()}`;
}

