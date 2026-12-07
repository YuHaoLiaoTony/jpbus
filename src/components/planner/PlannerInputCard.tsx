import { useState } from 'react';
import {
  ArrowLeftRight,
  Clock,
  Loader2,
  Navigation,
  Plus,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { PlaceItem, TimeSimConfig, TripPlanPreference } from '../../types';
import { ROUTE_PREFERENCE_OPTIONS, getTomorrowJstDate } from './plannerHelpers';

interface PlannerInputCardProps {
  fromPlace: PlaceItem | null;
  toPlace: PlaceItem | null;
  activeSlot: 'from' | 'to' | null;
  showCustomForm: boolean;
  planPreference: TripPlanPreference;
  loadingPlan: boolean;
  mapPickMode: 'from' | 'to' | 'custom' | null;
  timeSim: TimeSimConfig;
  onChangeTimeSim: (next: TimeSimConfig) => void;
  onResetTimeSim: () => void;
  onToggleCustomForm: () => void;
  onToggleSlot: (slot: 'from' | 'to') => void;
  onClearFrom: () => void;
  onClearTo: () => void;
  onSwap: () => void;
  onChangePreference: (pref: TripPlanPreference) => void;
  onReplan: () => void;
  onCancelMapPick: () => void;
}

export function PlannerInputCard({
  fromPlace,
  toPlace,
  activeSlot,
  showCustomForm,
  planPreference,
  loadingPlan,
  mapPickMode,
  timeSim,
  onChangeTimeSim,
  onResetTimeSim,
  onToggleCustomForm,
  onToggleSlot,
  onClearFrom,
  onClearTo,
  onSwap,
  onChangePreference,
  onReplan,
  onCancelMapPick,
}: PlannerInputCardProps) {
  const [showTimePanel, setShowTimePanel] = useState(false);

  const applyTomorrowPreset = (time: string) => {
    onChangeTimeSim({ enabled: true, date: getTomorrowJstDate(), time });
  };
  return (
    <div className="p-3 bg-white border-b border-slate-200 space-y-2.5 shrink-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <Navigation className="w-3.5 h-3.5 text-sky-600" />
          北海道多運具自動路線規劃
        </div>
        <button
          type="button"
          onClick={onToggleCustomForm}
          className="inline-flex items-center gap-1 text-[11px] font-bold bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 px-2 py-0.5 rounded-lg transition cursor-pointer shrink-0"
        >
          <Plus className="w-3 h-3" />
          自訂景點
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <div className="flex-1 space-y-1.5 min-w-0">
          {/* Origin Row */}
          <div
            className={`w-full rounded-xl border text-xs flex items-center transition ${
              activeSlot === 'from'
                ? 'border-sky-500 bg-sky-50/40 ring-1 ring-sky-200'
                : 'border-slate-200 bg-slate-50 hover:bg-white'
            }`}
          >
            <button
              type="button"
              onClick={() => onToggleSlot('from')}
              className={`flex-1 min-w-0 text-left pl-3 py-2 flex items-center gap-2 cursor-pointer ${
                fromPlace ? 'pr-1' : 'pr-3'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
              <span
                className={`truncate flex-1 ${
                  fromPlace ? 'font-bold text-slate-900' : 'text-slate-400 font-medium'
                }`}
              >
                {fromPlace ? fromPlace.nameZh : '輸入起點（景點、百貨、超商、車站或定位）'}
              </span>
            </button>
            {fromPlace && (
              <button
                type="button"
                aria-label="清除起點"
                onClick={onClearFrom}
                className="text-slate-400 hover:text-slate-700 p-0.5 mr-2.5 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Destination Row */}
          <div
            className={`w-full rounded-xl border text-xs flex items-center transition ${
              activeSlot === 'to'
                ? 'border-sky-500 bg-sky-50/40 ring-1 ring-sky-200'
                : 'border-slate-200 bg-slate-50 hover:bg-white'
            }`}
          >
            <button
              type="button"
              onClick={() => onToggleSlot('to')}
              className={`flex-1 min-w-0 text-left pl-3 py-2 flex items-center gap-2 cursor-pointer ${
                toPlace ? 'pr-1' : 'pr-3'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
              <span
                className={`truncate flex-1 ${
                  toPlace ? 'font-bold text-slate-900' : 'text-slate-400 font-medium'
                }`}
              >
                {toPlace ? toPlace.nameZh : '輸入目的地（例：貍小路、大丸、7-11、五稜郭）'}
              </span>
            </button>
            {toPlace && (
              <button
                type="button"
                aria-label="清除目的地"
                onClick={onClearTo}
                className="text-slate-400 hover:text-slate-700 p-0.5 mr-2.5 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onSwap}
          title="對調起迄點"
          className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition cursor-pointer shrink-0"
        >
          <ArrowLeftRight className="w-4 h-4 rotate-90" />
        </button>
      </div>

      {/* Built-in Departure Time Quick Control */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          {timeSim.enabled ? (
            <>
              <button
                type="button"
                onClick={() => setShowTimePanel((v) => !v)}
                className="flex-1 min-w-0 inline-flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100/80 text-amber-900 text-[11px] font-bold transition cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="font-mono-num truncate">
                    預約出發：{timeSim.date.slice(5)} {timeSim.time} JST
                  </span>
                </span>
                <span className="text-[10px] text-amber-700 shrink-0">
                  {showTimePanel ? '收合 ▴' : '調整 ▾'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetTimeSim();
                  setShowTimePanel(false);
                }}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-bold transition cursor-pointer shrink-0"
              >
                × 改回現在
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShowTimePanel((v) => !v)}
              className="w-full inline-flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-white text-[11px] transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <Clock className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                出發：現在出發 (JST)
              </span>
              <span className="text-slate-500 font-medium shrink-0">
                {showTimePanel ? '收合 ▴' : '預約時間 ▾'}
              </span>
            </button>
          )}
        </div>

        {showTimePanel && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-2.5 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="block text-[10px] font-bold text-slate-500 mb-0.5">出發日期</span>
                <input
                  type="date"
                  value={timeSim.date}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    onChangeTimeSim({ enabled: true, date: e.target.value, time: timeSim.time });
                  }}
                  className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1 font-mono-num text-slate-800 focus:outline-none focus:border-sky-500"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] font-bold text-slate-500 mb-0.5">
                  出發時間 (JST)
                </span>
                <input
                  type="time"
                  value={timeSim.time}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    onChangeTimeSim({ enabled: true, date: timeSim.date, time: e.target.value });
                  }}
                  className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2 py-1 font-mono-num text-slate-800 focus:outline-none focus:border-sky-500"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyTomorrowPreset('09:00')}
                  className="text-[11px] font-semibold bg-white hover:bg-sky-50 text-slate-700 hover:text-sky-700 border border-slate-200 hover:border-sky-300 px-2 py-1 rounded-lg transition cursor-pointer"
                >
                  明天 09:00
                </button>
                <button
                  type="button"
                  onClick={() => applyTomorrowPreset('13:00')}
                  className="text-[11px] font-semibold bg-white hover:bg-sky-50 text-slate-700 hover:text-sky-700 border border-slate-200 hover:border-sky-300 px-2 py-1 rounded-lg transition cursor-pointer"
                >
                  明天 13:00
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowTimePanel(false)}
                className="text-[11px] font-bold bg-sky-600 hover:bg-sky-700 text-white px-2.5 py-1 rounded-lg transition cursor-pointer"
              >
                套用 / 關閉
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Action row: Google-style route preference dropdown + Re-plan button */}
      {fromPlace && toPlace && !activeSlot && !showCustomForm && (
        <div className="flex items-center gap-2">
          <label className="flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 focus-within:border-sky-500 focus-within:bg-white transition min-w-0">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <select
              aria-label="路線排序偏好"
              value={planPreference}
              disabled={loadingPlan}
              onChange={(e) => onChangePreference(e.target.value as TripPlanPreference)}
              className="w-full bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer truncate"
            >
              {ROUTE_PREFERENCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={onReplan}
            disabled={loadingPlan}
            className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white text-xs font-bold flex items-center justify-center gap-1 shadow-sm transition cursor-pointer shrink-0"
          >
            {loadingPlan ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{loadingPlan ? '規劃中' : '重新規劃'}</span>
          </button>
        </div>
      )}

      {/* Map pick active reminder */}
      {mapPickMode && (
        <div className="flex items-center justify-between bg-sky-50 border border-sky-200 rounded-xl px-2.5 py-1.5 text-[11px] text-sky-800">
          <span className="font-semibold">
            請點擊地圖任一點設為「
            {mapPickMode === 'from' ? '起點' : mapPickMode === 'to' ? '目的地' : '自訂景點位置'}」
          </span>
          <button
            type="button"
            onClick={onCancelMapPick}
            className="font-bold text-sky-700 hover:underline cursor-pointer"
          >
            取消
          </button>
        </div>
      )}
    </div>
  );
}
