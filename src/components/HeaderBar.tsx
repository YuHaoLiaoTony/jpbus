import { useState } from 'react';
import {
  Bus,
  Clock,
  Compass,
  Globe,
  Map as MapIcon,
  Search,
  Settings,
  X,
} from 'lucide-react';
import type { DisplayLang, OverviewResponse, RegionInfo, TimeSimConfig } from '../types';
import { JstLiveClock } from './JstLiveClock';

interface HeaderBarProps {
  activeRegion: string;
  overview: OverviewResponse | null;
  regions: RegionInfo[];
  timeSim: TimeSimConfig;
  lang: DisplayLang;
  mobileView: 'list' | 'map';
  isSettingsOpen: boolean;
  onChangeRegion: (regionId: string) => void;
  onChangeTimeSim: (updater: TimeSimConfig | ((prev: TimeSimConfig) => TimeSimConfig)) => void;
  onResetTimeSim: () => void;
  onChangeLang: (lang: DisplayLang) => void;
  onToggleSettings: () => void;
  onToggleMobileView: () => void;
}

export function HeaderBar({
  activeRegion,
  overview,
  regions,
  timeSim,
  lang,
  mobileView,
  isSettingsOpen,
  onChangeRegion,
  onChangeTimeSim,
  onResetTimeSim,
  onChangeLang,
  onToggleSettings,
  onToggleMobileView,
}: HeaderBarProps) {
  const [showTimeSim, setShowTimeSim] = useState(false);
  const activeRegionNameZh =
    overview?.region?.nameZh ||
    regions.find((r) => r.id === activeRegion)?.nameZh ||
    '北海道';

  return (
      <header className="h-14 bg-slate-900 text-white px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 shadow-md z-30">
        <a
          href="/"
          title="返回 JPBus 介紹與使用說明"
          className="flex items-center gap-2.5 min-w-0 hover:opacity-90 transition-opacity"
        >
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 flex items-center justify-center shadow-sm shrink-0">
            <Bus className="w-4.5 h-4.5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm sm:text-base tracking-tight truncate">
                JPBus {activeRegionNameZh}交通動態
              </span>
              <span className="hidden sm:inline-flex text-[10px] font-bold bg-sky-500/20 text-sky-300 border border-sky-400/30 px-1.5 py-0.5 rounded-md shrink-0">
                公車・地鐵・JR
              </span>
            </div>
            {overview && (
              <div className="text-[10px] text-slate-400 hidden md:block">
                {overview.stats.operators} 家巴士/市電 · {overview.stats.routes} 條路線 ·{' '}
                {overview.stats.trainStations ?? 0} 座鐵道/地鐵站
              </div>
            )}
          </div>
        </a>

        {/* Center/Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Region Selector (All Active Japan Regions) */}
          <div className="flex items-center gap-1 bg-slate-800/90 border border-slate-700 rounded-lg px-2 py-1 text-xs">
            <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <select
              value={activeRegion}
              onChange={(e) => onChangeRegion(e.target.value)}
              className="bg-transparent text-white font-semibold focus:outline-none cursor-pointer max-w-[96px] sm:max-w-none"
              title="切換日本地區（北海道・東京・京阪神奈・名古屋・九州・沖繩）"
            >
              {(regions.length > 0
                ? regions
                : [{ id: 'hokkaido', nameZh: '北海道', status: 'active' }]
              ).map((r) => (
                <option
                  key={r.id}
                  value={r.id}
                  disabled={r.status !== 'active'}
                  className="text-slate-900"
                >
                  {r.nameZh}
                </option>
              ))}
            </select>
          </div>

          {/* Live JST Clock + Time Simulation Popover */}
          <div className="relative">
            <button
              onClick={() => setShowTimeSim((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                timeSim.enabled
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
              }`}
              title="點擊可切換時刻預覽（模擬不同日本時間）"
            >
              <Clock className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline text-slate-400 font-normal">
                {timeSim.enabled ? '模擬' : 'JST'}
              </span>
              <span className="font-mono-num">
                {timeSim.enabled ? `${timeSim.date.slice(5)} ${timeSim.time}` : <JstLiveClock />}
              </span>
            </button>

            {showTimeSim && (
              <div className="absolute right-0 mt-2 w-72 bg-white text-slate-800 rounded-2xl shadow-2xl border border-slate-200 p-4 z-50">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-900">日本時間 (JST) / 時刻預覽</span>
                  <button
                    onClick={() => setShowTimeSim(false)}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mb-3">
                  目前實際日本時間：<strong className="font-mono-num"><JstLiveClock showDate /></strong>。若於深夜查詢，可開啟時刻預覽查看尖峰班次。
                </p>

                <label className="flex items-center gap-2 text-xs font-semibold mb-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={timeSim.enabled}
                    onChange={(e) =>
                      onChangeTimeSim((prev) => ({ ...prev, enabled: e.target.checked }))
                    }
                    className="rounded accent-sky-600"
                  />
                  啟用自訂時刻預覽
                </label>

                <div className="grid grid-cols-2 gap-2 mb-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">日期</label>
                    <input
                      type="date"
                      value={timeSim.date}
                      onChange={(e) =>
                        onChangeTimeSim((prev) => ({ ...prev, enabled: true, date: e.target.value }))
                      }
                      className="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">時間 (JST)</label>
                    <input
                      type="time"
                      value={timeSim.time}
                      onChange={(e) =>
                        onChangeTimeSim((prev) => ({ ...prev, enabled: true, time: e.target.value }))
                      }
                      className="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 font-mono-num"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[
                    { label: '早尖峰 08:15', time: '08:15' },
                    { label: '中午 12:00', time: '12:00' },
                    { label: '傍晚 17:30', time: '17:30' },
                  ].map((p) => (
                    <button
                      key={p.time}
                      onClick={() =>
                        onChangeTimeSim((prev) => ({ ...prev, enabled: true, time: p.time }))
                      }
                      className="text-[11px] bg-slate-100 hover:bg-sky-100 hover:text-sky-800 px-2 py-1 rounded-lg font-medium cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                {timeSim.enabled && (
                  <button
                    onClick={() => {
                      onResetTimeSim();
                    }}
                    className="w-full text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 py-1.5 rounded-lg cursor-pointer"
                  >
                    恢復目前即時日本時間
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Language Toggle */}
          <div className="flex items-center gap-1 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs">
            <Globe className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={lang}
              onChange={(e) => onChangeLang(e.target.value as DisplayLang)}
              className="bg-transparent text-white font-medium focus:outline-none cursor-pointer"
            >
              <option value="zh-ja" className="text-slate-900">
                繁中＋日文
              </option>
              <option value="ja" className="text-slate-900">
                日本語
              </option>
              <option value="en" className="text-slate-900">
                English
              </option>
            </select>
          </div>

          {/* Preferences / Settings Toggle */}
          <button
            type="button"
            onClick={() => onToggleSettings()}
            aria-label="個人偏好設定"
            aria-pressed={isSettingsOpen}
            title="個人偏好設定（預設開啟頁面・地區・語言）"
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              isSettingsOpen
                ? 'bg-sky-500/20 border-sky-400/70 text-sky-200'
                : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700 hover:text-white'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">設定</span>
          </button>

          {/* Mobile List/Map Toggle */}
          <button
            onClick={() => onToggleMobileView()}
            className="md:hidden inline-flex items-center gap-1 bg-sky-600 text-white text-xs font-bold px-2.5 py-1.5 rounded-lg"
          >
            {mobileView === 'list' ? (
              <>
                <MapIcon className="w-3.5 h-3.5" /> 地圖
              </>
            ) : (
              <>
                <Search className="w-3.5 h-3.5" /> 查詢
              </>
            )}
          </button>
        </div>
      </header>
  );
}
