import type { DisplayLang } from '../types';

export type DefaultPageTab =
  | 'plan'
  | 'routes'
  | 'stops'
  | 'trains'
  | 'realtime'
  | 'favorites';

export type AppTab = DefaultPageTab | 'settings';
export type MobileStartView = 'list' | 'map';
export type DefaultRegionPreference = 'last' | string;

export interface UserPreferences {
  defaultTab: DefaultPageTab;
  defaultRegion: DefaultRegionPreference;
  lastRegion: string;
  lang: DisplayLang;
  mobileStartView: MobileStartView;
}

export const USER_PREFS_STORAGE_KEY = 'jpbus_user_prefs_v1';

export const VALID_DEFAULT_TABS: readonly DefaultPageTab[] = [
  'plan',
  'routes',
  'stops',
  'trains',
  'realtime',
  'favorites',
];

export const VALID_APP_TABS: readonly AppTab[] = [
  ...VALID_DEFAULT_TABS,
  'settings',
];

export const VALID_DISPLAY_LANGS: readonly DisplayLang[] = ['zh-ja', 'ja', 'en'];
export const VALID_MOBILE_VIEWS: readonly MobileStartView[] = ['list', 'map'];

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  defaultTab: 'routes',
  defaultRegion: 'hokkaido',
  lastRegion: 'hokkaido',
  lang: 'zh-ja',
  mobileStartView: 'list',
};

export interface DefaultPageOption {
  id: DefaultPageTab;
  label: string;
  shortLabel: string;
  description: string;
  badge?: string;
}

export const DEFAULT_PAGE_OPTIONS: readonly DefaultPageOption[] = [
  {
    id: 'routes',
    label: '公車動態',
    shortLabel: '公車',
    description: '依地區或業者瀏覽公車路線、班次與即時行車位置',
  },
  {
    id: 'plan',
    label: '跨運具路線規劃',
    shortLabel: '規劃',
    description: '輸入起迄景點或車站，一次規劃公車・JR・地鐵轉乘',
  },
  {
    id: 'stops',
    label: '站牌電子看板',
    shortLabel: '站牌',
    description: '直接查站牌即時進站倒數、同站多月台與全日時刻表',
  },
  {
    id: 'trains',
    label: '鐵道與地鐵時刻',
    shortLabel: '鐵道',
    description: '查詢 JR、地下鐵與路面電車的車站與路線時刻表',
  },
  {
    id: 'realtime',
    label: 'GPS 真實即時車',
    shortLabel: 'GPS',
    description: '只顯示官方即時定位 (GTFS-RT) 回傳的運行中車輛',
  },
  {
    id: 'favorites',
    label: '我的收藏',
    shortLabel: '收藏',
    description: '一打開就看常搭公車、車站與自訂飯店／景點清單',
  },
];

function isValidRegionId(val: unknown): val is string {
  return typeof val === 'string' && /^[a-z0-9_-]{2,32}$/i.test(val.trim());
}

export function sanitizeUserPreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_USER_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;

  const defaultTab: DefaultPageTab =
    typeof obj.defaultTab === 'string' &&
    (VALID_DEFAULT_TABS as readonly string[]).includes(obj.defaultTab)
      ? (obj.defaultTab as DefaultPageTab)
      : DEFAULT_USER_PREFERENCES.defaultTab;

  const defaultRegion: DefaultRegionPreference =
    obj.defaultRegion === 'last'
      ? 'last'
      : isValidRegionId(obj.defaultRegion)
        ? obj.defaultRegion.trim().toLowerCase()
        : DEFAULT_USER_PREFERENCES.defaultRegion;

  const lastRegion: string = isValidRegionId(obj.lastRegion)
    ? obj.lastRegion.trim().toLowerCase()
    : DEFAULT_USER_PREFERENCES.lastRegion;

  const lang: DisplayLang =
    typeof obj.lang === 'string' &&
    (VALID_DISPLAY_LANGS as readonly string[]).includes(obj.lang)
      ? (obj.lang as DisplayLang)
      : DEFAULT_USER_PREFERENCES.lang;

  const mobileStartView: MobileStartView =
    typeof obj.mobileStartView === 'string' &&
    (VALID_MOBILE_VIEWS as readonly string[]).includes(obj.mobileStartView)
      ? (obj.mobileStartView as MobileStartView)
      : DEFAULT_USER_PREFERENCES.mobileStartView;

  return {
    defaultTab,
    defaultRegion,
    lastRegion,
    lang,
    mobileStartView,
  };
}

export function loadUserPreferences(
  storage?: Pick<Storage, 'getItem'> | null
): UserPreferences {
  const store =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!store) return { ...DEFAULT_USER_PREFERENCES };
  try {
    const raw = store.getItem(USER_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USER_PREFERENCES };
    return sanitizeUserPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export function saveUserPreferences(
  prefs: UserPreferences,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!store) return;
  try {
    store.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(sanitizeUserPreferences(prefs)));
  } catch {
    // ignore storage quota / private mode errors
  }
}

export function resolveInitialTab(search: string, prefs: UserPreferences): AppTab {
  const params = new URLSearchParams(search || '');
  const param = params.get('tab')?.trim();
  if (param && (VALID_APP_TABS as readonly string[]).includes(param)) {
    return param as AppTab;
  }
  return prefs.defaultTab;
}

export function resolveInitialRegion(search: string, prefs: UserPreferences): string {
  const params = new URLSearchParams(search || '');
  const param = params.get('region')?.trim().toLowerCase();
  if (param && isValidRegionId(param) && param !== 'last') {
    return param;
  }
  if (prefs.defaultRegion === 'last') {
    return prefs.lastRegion || DEFAULT_USER_PREFERENCES.lastRegion;
  }
  return prefs.defaultRegion || DEFAULT_USER_PREFERENCES.defaultRegion;
}

export function resolveInitialMobileView(
  search: string,
  prefs: UserPreferences
): MobileStartView {
  const tab = resolveInitialTab(search, prefs);
  if (tab === 'settings') return 'list';
  return prefs.mobileStartView;
}
