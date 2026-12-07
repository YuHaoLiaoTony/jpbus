import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bus,
  Check,
  Compass,
  Globe,
  MapPin,
  Navigation,
  Radio,
  RotateCcw,
  Settings,
  Smartphone,
  Star,
  TrainFront,
} from 'lucide-react';
import type { DisplayLang, RegionInfo } from '../types';
import {
  DEFAULT_PAGE_OPTIONS,
  DEFAULT_USER_PREFERENCES,
  type DefaultPageTab,
  type DefaultRegionPreference,
  type MobileStartView,
  type UserPreferences,
} from '../utils/userPreferences';

interface SettingsPanelProps {
  prefs: UserPreferences;
  activeRegion: string;
  regions: RegionInfo[];
  favoritesCount: number;
  savedPlacesCount: number;
  onUpdatePrefs: (
    updater: Partial<UserPreferences> | ((prev: UserPreferences) => UserPreferences)
  ) => void;
  onResetPrefs: () => void;
  onApplyDefaultPageNow: (tab: DefaultPageTab) => void;
  onSwitchRegionNow: (regionId: string) => void;
  onBack: () => void;
}

const TAB_ICON_MAP: Record<DefaultPageTab, typeof Bus> = {
  routes: Bus,
  plan: Navigation,
  stops: MapPin,
  trains: TrainFront,
  realtime: Radio,
  favorites: Star,
};

const TAB_ACCENT_MAP: Record<DefaultPageTab, string> = {
  routes: 'bg-sky-50 text-sky-600 border-sky-200',
  plan: 'bg-indigo-50 text-indigo-600 border-indigo-200',
  stops: 'bg-emerald-50 text-emerald-600 border-emerald-200',
  trains: 'bg-amber-50 text-amber-700 border-amber-200',
  realtime: 'bg-teal-50 text-teal-600 border-teal-200',
  favorites: 'bg-rose-50 text-rose-600 border-rose-200',
};

const LANG_OPTIONS: { value: DisplayLang; label: string; sub: string }[] = [
  { value: 'zh-ja', label: '繁中＋日文', sub: '站名同時顯示中文與日文原名' },
  { value: 'ja', label: '日本語', sub: '比對日本現場站牌最直覺' },
  { value: 'en', label: 'English', sub: '羅馬拼音與英文站名顯示' },
];

const MOBILE_VIEW_OPTIONS: { value: MobileStartView; label: string; sub: string }[] = [
  { value: 'list', label: '查詢面板', sub: '先開啟功能列表與搜尋框（預設）' },
  { value: 'map', label: '互動地圖', sub: '一打開直接看附近站牌與公車位置' },
];

export function SettingsPanel({
  prefs,
  activeRegion,
  regions,
  favoritesCount,
  savedPlacesCount,
  onUpdatePrefs,
  onResetPrefs,
  onApplyDefaultPageNow,
  onSwitchRegionNow,
  onBack,
}: SettingsPanelProps) {
  const [savedHint, setSavedHint] = useState(false);

  useEffect(() => {
    if (!savedHint) return;
    const timer = setTimeout(() => setSavedHint(false), 1800);
    return () => clearTimeout(timer);
  }, [savedHint]);

  const triggerUpdate = (
    patch: Partial<UserPreferences> | ((prev: UserPreferences) => UserPreferences)
  ) => {
    onUpdatePrefs(patch);
    setSavedHint(true);
  };

  const activeRegions =
    regions.length > 0
      ? regions.filter((r) => r.status === 'active')
      : [{ id: 'hokkaido', nameZh: '北海道', status: 'active' as const }];

  const selectedPageMeta =
    DEFAULT_PAGE_OPTIONS.find((o) => o.id === prefs.defaultTab) || DEFAULT_PAGE_OPTIONS[0];

  const isDefaultState =
    prefs.defaultTab === DEFAULT_USER_PREFERENCES.defaultTab &&
    prefs.defaultRegion === DEFAULT_USER_PREFERENCES.defaultRegion &&
    prefs.lang === DEFAULT_USER_PREFERENCES.lang &&
    prefs.mobileStartView === DEFAULT_USER_PREFERENCES.mobileStartView;

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-slate-50">
      {/* Sticky Header */}
      <div className="bg-white border-b border-slate-200 px-3.5 py-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 transition cursor-pointer"
            title="返回上一頁"
            aria-label="返回上一頁"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Settings className="w-4 h-4 text-sky-600 shrink-0" />
              <h2 className="text-sm font-extrabold text-slate-900 truncate">個人偏好設定</h2>
            </div>
            <p className="text-[11px] text-slate-500 truncate">
              自動儲存在此裝置瀏覽器，下次開啟立即生效
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full border transition-all shrink-0 ${
            savedHint
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 opacity-100'
              : 'bg-slate-100 text-slate-500 border-slate-200 opacity-90'
          }`}
        >
          <Check className="w-3 h-3" />
          {savedHint ? '已儲存' : '自動儲存'}
        </span>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* Section 1: Default Startup Page */}
        <section className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                預設開啟頁面
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                直接開啟 <code className="text-[10px] bg-slate-100 px-1 py-0.5 rounded">/app</code>{' '}
                或從手機主畫面啟動 PWA 時，自動進入你最常用的功能。
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="預設開啟頁面">
            {DEFAULT_PAGE_OPTIONS.map((opt) => {
              const Icon = TAB_ICON_MAP[opt.id];
              const selected = prefs.defaultTab === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => triggerUpdate({ defaultTab: opt.id })}
                  className={`w-full text-left rounded-xl border p-2.5 flex items-start gap-2.5 transition cursor-pointer ${
                    selected
                      ? 'bg-sky-50/70 border-sky-500 ring-1 ring-sky-500/30'
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${TAB_ACCENT_MAP[opt.id]}`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900">{opt.label}</span>
                      {selected && (
                        <span className="text-[10px] font-bold bg-sky-600 text-white px-1.5 py-0.5 rounded-md">
                          目前預設
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      {opt.description}
                    </p>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-1 ${
                      selected
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="pt-1 flex items-center justify-between gap-2 border-t border-slate-100">
            <span className="text-[11px] text-slate-500">
              網址帶 <code className="text-[10px] bg-slate-100 px-1 rounded">?tab=...</code> 分享連結仍會優先顯示指定頁
            </span>
            <button
              type="button"
              onClick={() => onApplyDefaultPageNow(prefs.defaultTab)}
              className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 hover:text-sky-600 bg-sky-50 hover:bg-sky-100 px-2.5 py-1.5 rounded-lg shrink-0 transition cursor-pointer"
            >
              前往「{selectedPageMeta.shortLabel}」
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* Section 2: Default Region */}
        <section className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-2.5">
          <div className="flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-sky-600 shrink-0" />
            <h3 className="text-xs font-extrabold text-slate-900">預設開啟地區</h3>
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            選擇下次開啟時的預設地區，或自動沿用上次最後瀏覽的地區。
          </p>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() =>
                triggerUpdate({
                  defaultRegion: 'last' as DefaultRegionPreference,
                  lastRegion: activeRegion,
                })
              }
              className={`text-xs font-bold px-2.5 py-1.5 rounded-xl border transition cursor-pointer ${
                prefs.defaultRegion === 'last'
                  ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              記住上次地區
            </button>
            {activeRegions.map((r) => {
              const selected = prefs.defaultRegion === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => triggerUpdate({ defaultRegion: r.id })}
                  className={`text-xs font-bold px-2.5 py-1.5 rounded-xl border transition cursor-pointer ${
                    selected
                      ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {r.nameZh}
                </button>
              );
            })}
          </div>

          {prefs.defaultRegion !== 'last' && prefs.defaultRegion !== activeRegion && (
            <div className="flex items-center justify-between gap-2 bg-sky-50/70 border border-sky-200/80 rounded-xl px-2.5 py-2 text-[11px]">
              <span className="text-slate-600">
                目前畫面為不同地區，要立即切換到預設地區嗎？
              </span>
              <button
                type="button"
                onClick={() => onSwitchRegionNow(prefs.defaultRegion)}
                className="font-bold text-sky-700 hover:text-sky-600 shrink-0 cursor-pointer"
              >
                立即切換 →
              </button>
            </div>
          )}
        </section>

        {/* Section 3: Language & Mobile Startup View */}
        <section className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-3.5">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-sky-600 shrink-0" />
              <h3 className="text-xs font-extrabold text-slate-900">站名顯示語言</h3>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {LANG_OPTIONS.map((opt) => {
                const selected = prefs.lang === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => triggerUpdate({ lang: opt.value })}
                    title={opt.sub}
                    className={`rounded-xl border px-2 py-2 text-center transition cursor-pointer ${
                      selected
                        ? 'bg-sky-600 text-white border-sky-600 font-bold shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 font-semibold'
                    }`}
                  >
                    <div className="text-xs">{opt.label}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-3 space-y-2">
            <div className="flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-sky-600 shrink-0" />
              <h3 className="text-xs font-extrabold text-slate-900">手機版預設開啟畫面</h3>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {MOBILE_VIEW_OPTIONS.map((opt) => {
                const selected = prefs.mobileStartView === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => triggerUpdate({ mobileStartView: opt.value })}
                    className={`text-left rounded-xl border p-2.5 transition cursor-pointer ${
                      selected
                        ? 'bg-sky-50/70 border-sky-500 ring-1 ring-sky-500/30'
                        : 'bg-slate-50/60 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-slate-900">{opt.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-sky-600 shrink-0" />}
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">{opt.sub}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 4: Local Storage Summary & Reset */}
        <section className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold text-slate-900">本機儲存資訊</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                已收藏 {favoritesCount} 筆路線／站牌 · {savedPlacesCount} 個常用地點（免登入，僅存於本機）
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isDefaultState}
            onClick={() => {
              onResetPrefs();
              setSavedHint(true);
            }}
            className={`w-full inline-flex items-center justify-center gap-1.5 text-xs font-bold py-2 px-3 rounded-xl border transition ${
              isDefaultState
                ? 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 cursor-pointer'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            恢復預設偏好設定（不影響我的收藏）
          </button>
        </section>
      </div>
    </div>
  );
}
