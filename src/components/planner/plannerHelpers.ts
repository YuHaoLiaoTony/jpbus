import type { PlaceItem, RegionBounds, TimeSimConfig, TripPlanPreference } from '../../types';

export const JAPAN_WIDE_BOUNDS: RegionBounds = {
  minLat: 20,
  maxLat: 46,
  minLon: 122,
  maxLon: 154,
};

export const HOKKAIDO_BOUNDS: RegionBounds = {
  minLat: 40,
  maxLat: 46,
  minLon: 138,
  maxLon: 147,
};

export const ROUTE_PREFERENCE_OPTIONS: { value: TripPlanPreference; label: string }[] = [
  { value: 'best', label: '最佳路線（綜合推薦）' },
  { value: 'earliest', label: '最早抵達' },
  { value: 'fewest_transfers', label: '轉乘次數最少' },
  { value: 'less_walking', label: '步行時間最短' },
  { value: 'cheapest', label: '票價最省' },
  { value: 'bus_preferred', label: '優先搭公車／市電' },
  { value: 'rail_preferred', label: '優先搭 JR／地下鐵' },
];

export const PLACE_CATEGORY_FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'saved', label: '★ 收藏/自訂' },
  { id: 'sightseeing', label: '景點' },
  { id: 'shopping', label: '百貨購物' },
  { id: 'supermarket', label: '超市超商' },
  { id: 'food', label: '美食' },
  { id: 'onsen', label: '溫泉' },
];

export const FOOD_QUICK_KEYWORDS = [
  '拉麵',
  '炸豬排',
  '湯咖哩',
  '壽司',
  '成吉思汗',
  '海鮮',
  '燒肉',
  '豚丼',
  '咖啡',
  '甜點',
];

export const CUSTOM_CATEGORIES = [
  { id: 'hotel', badge: '飯店', color: '#7C3AED' },
  { id: 'sightseeing', badge: '景點', color: '#0EA5E9' },
  { id: 'shopping', badge: '百貨購物', color: '#EC4899' },
  { id: 'food', badge: '美食', color: '#F97316' },
  { id: 'supermarket', badge: '超市超商', color: '#16A34A' },
  { id: 'custom', badge: '自訂', color: '#475569' },
];

export const POPULAR_TRIP_PRESETS: {
  label: string;
  tag: string;
  from: PlaceItem;
  to: PlaceItem;
}[] = [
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

export function formatDurationZh(mins: number): string {
  if (mins < 60) return `${mins}分`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}小時` : `${h}小時${m}分`;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) return `${Math.round(km * 1000)}m`;
  return `${km.toFixed(1)}km`;
}

export function modeLabelZh(mode: string): string {
  if (mode === 'train') return 'JR火車';
  if (mode === 'subway') return '地下鐵';
  if (mode === 'tram') return '市電';
  if (mode === 'bus') return '公車';
  return '步行';
}

function isValidCoordInBounds(
  lat: number,
  lon: number,
  bounds: RegionBounds = JAPAN_WIDE_BOUNDS
): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= bounds.minLat &&
    lat <= bounds.maxLat &&
    lon >= bounds.minLon &&
    lon <= bounds.maxLon
  );
}

/**
 * Extracts latitude/longitude from Google Maps URLs or plain "lat, lon" strings.
 */
export function parseCoordsFromInput(
  raw: string,
  bounds: RegionBounds = JAPAN_WIDE_BOUNDS
): { lat: number; lon: number } | null {
  const txt = raw.trim();
  if (!txt) return null;
  const patterns = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|ll|destination)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /(-?\d{2}\.\d+)\s*,\s*(-?\d{3}\.\d+)/,
  ];
  for (const re of patterns) {
    const m = txt.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lon = Number(m[2]);
      if (isValidCoordInBounds(lat, lon, bounds)) {
        return { lat, lon };
      }
    }
  }
  return null;
}

export function filterSavedPlaces(
  savedPlaces: PlaceItem[],
  query: string,
  includeSubtitle = false
): PlaceItem[] {
  const qLow = query.trim().toLowerCase();
  if (!qLow) return savedPlaces;
  return savedPlaces.filter(
    (p) =>
      p.nameZh.toLowerCase().includes(qLow) ||
      p.nameJa.toLowerCase().includes(qLow) ||
      (includeSubtitle && p.subtitle.toLowerCase().includes(qLow))
  );
}

export function sortPlacesByDistance(
  list: PlaceItem[],
  refLat: number,
  refLon: number
): PlaceItem[] {
  return [...list].sort((a, b) => {
    const da =
      Number.isFinite(a.lat) && Number.isFinite(a.lon)
        ? haversineKm(refLat, refLon, a.lat, a.lon)
        : Number.POSITIVE_INFINITY;
    const db =
      Number.isFinite(b.lat) && Number.isFinite(b.lon)
        ? haversineKm(refLat, refLon, b.lat, b.lon)
        : Number.POSITIVE_INFINITY;
    return da - db;
  });
}

export function createMapPickedPlace(lat: number, lon: number): PlaceItem {
  return {
    id: `map:${lat.toFixed(5)},${lon.toFixed(5)}`,
    kind: 'map',
    nameZh: `地圖位置（${lat.toFixed(4)}, ${lon.toFixed(4)}）`,
    nameJa: '地図上の地点',
    subtitle: '地圖點選座標',
    badge: '地圖',
    color: '#0EA5E9',
    lat,
    lon,
  };
}

export function createGpsPlace(lat: number, lon: number): PlaceItem {
  return {
    id: 'gps:current',
    kind: 'gps',
    nameZh: '我的目前位置 (GPS)',
    nameJa: '現在地',
    subtitle: `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
    badge: 'GPS',
    color: '#10B981',
    lat,
    lon,
  };
}

export interface CustomPlaceDraft {
  name: string;
  catId: string;
  coordsInput: string;
  lat: number | null;
  lon: number | null;
  error: string;
}

export const INITIAL_CUSTOM_DRAFT: CustomPlaceDraft = {
  name: '',
  catId: 'hotel',
  coordsInput: '',
  lat: null,
  lon: null,
  error: '',
};

export function resolveCustomPlaceDraft(
  draft: CustomPlaceDraft,
  bounds: RegionBounds = JAPAN_WIDE_BOUNDS
): { place: PlaceItem; error?: undefined } | { place?: undefined; error: string } {
  const name = draft.name.trim();
  if (!name) {
    return { error: '請輸入自訂地點名稱（例如：我的飯店、拉麵名店）' };
  }
  let { lat, lon } = draft;
  if ((lat === null || lon === null) && draft.coordsInput.trim()) {
    const parsed = parseCoordsFromInput(draft.coordsInput, bounds);
    if (parsed) {
      lat = parsed.lat;
      lon = parsed.lon;
    }
  }
  if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { error: '請先「在地圖點選」、「用 GPS」或貼上 Google 地圖網址／日本經緯度' };
  }
  return { place: buildCustomPlace(name, draft.catId, lat, lon) };
}

export function buildCustomPlace(
  name: string,
  catId: string,
  lat: number,
  lon: number
): PlaceItem {
  const cat = CUSTOM_CATEGORIES.find((c) => c.id === catId) || CUSTOM_CATEGORIES[5];
  return {
    id: `custom:${Date.now()}`,
    kind: 'custom',
    category: catId,
    nameZh: name,
    nameJa: name,
    subtitle: `自訂${cat.badge}（${lat.toFixed(4)}, ${lon.toFixed(4)}）`,
    badge: cat.badge,
    color: cat.color,
    lat,
    lon,
  };
}

const VALID_PREFERENCE_SET = new Set<string>(ROUTE_PREFERENCE_OPTIONS.map((o) => o.value));
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function isValidIsoDate(val: string): boolean {
  const m = val.match(DATE_RE);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
  );
}

export function buildSharePlanPath({
  from,
  to,
  preference = 'best',
  timeSim,
  regionId,
}: {
  from: PlaceItem;
  to: PlaceItem;
  preference?: TripPlanPreference;
  timeSim?: TimeSimConfig;
  regionId?: string;
}): string {
  const safePref: TripPlanPreference = VALID_PREFERENCE_SET.has(preference) ? preference : 'best';
  const params = new URLSearchParams();
  params.set('tab', 'plan');
  if (regionId && regionId !== 'hokkaido') {
    params.set('region', regionId);
  }
  params.set('fromLat', from.lat.toFixed(5));
  params.set('fromLon', from.lon.toFixed(5));
  params.set('fromName', (from.nameZh || from.nameJa || '起點').trim());
  params.set('toLat', to.lat.toFixed(5));
  params.set('toLon', to.lon.toFixed(5));
  params.set('toName', (to.nameZh || to.nameJa || '目的地').trim());
  params.set('pref', safePref);
  if (timeSim?.enabled && isValidIsoDate(timeSim.date) && TIME_RE.test(timeSim.time)) {
    params.set('date', timeSim.date);
    params.set('time', timeSim.time);
  }
  return `/app?${params.toString()}`;
}

export interface ParsedSharePlan {
  from: PlaceItem;
  to: PlaceItem;
  preference: TripPlanPreference;
  sim?: { date: string; time: string };
}

export function parseSharePlanSearch(
  searchStr: string,
  bounds: RegionBounds = JAPAN_WIDE_BOUNDS
): ParsedSharePlan | null {
  if (!searchStr || typeof searchStr !== 'string') return null;
  const params = new URLSearchParams(searchStr);
  const fromLatRaw = params.get('fromLat');
  const fromLonRaw = params.get('fromLon');
  const toLatRaw = params.get('toLat');
  const toLonRaw = params.get('toLon');
  if (!fromLatRaw || !fromLonRaw || !toLatRaw || !toLonRaw) return null;

  const fromLat = Number(fromLatRaw);
  const fromLon = Number(fromLonRaw);
  const toLat = Number(toLatRaw);
  const toLon = Number(toLonRaw);
  if (!isValidCoordInBounds(fromLat, fromLon, bounds) || !isValidCoordInBounds(toLat, toLon, bounds)) {
    return null;
  }

  const fromName =
    params.get('fromName')?.trim() || `起點（${fromLat.toFixed(4)}, ${fromLon.toFixed(4)}）`;
  const toName =
    params.get('toName')?.trim() || `目的地（${toLat.toFixed(4)}, ${toLon.toFixed(4)}）`;
  const prefRaw = params.get('pref') || '';
  const preference: TripPlanPreference = VALID_PREFERENCE_SET.has(prefRaw)
    ? (prefRaw as TripPlanPreference)
    : 'best';

  const makeSharedPlace = (slot: 'from' | 'to', name: string, lat: number, lon: number): PlaceItem => ({
    id: `shared:${slot}:${lat.toFixed(5)},${lon.toFixed(5)}`,
    kind: 'map',
    nameZh: name,
    nameJa: name,
    subtitle: `分享行程地點（${lat.toFixed(4)}, ${lon.toFixed(4)}）`,
    badge: '分享',
    color: '#0284C7',
    lat,
    lon,
  });

  const dateRaw = params.get('date')?.trim() || '';
  const timeRaw = params.get('time')?.trim() || '';
  const sim =
    isValidIsoDate(dateRaw) && TIME_RE.test(timeRaw)
      ? { date: dateRaw, time: timeRaw }
      : undefined;

  return {
    from: makeSharedPlace('from', fromName, fromLat, fromLon),
    to: makeSharedPlace('to', toName, toLat, toLon),
    preference,
    ...(sim ? { sim } : {}),
  };
}

export function getTomorrowJstDate(nowMs = Date.now()): string {
  const jstTomorrow = new Date(nowMs + (9 + 24) * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${jstTomorrow.getUTCFullYear()}-${pad(jstTomorrow.getUTCMonth() + 1)}-${pad(
    jstTomorrow.getUTCDate()
  )}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}



