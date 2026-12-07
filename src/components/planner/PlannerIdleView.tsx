import { Star } from 'lucide-react';
import type { PlaceItem, TripPresetItem } from '../../types';
import { POPULAR_TRIP_PRESETS, formatDistanceKm, haversineKm } from './plannerHelpers';

interface PlannerIdleViewProps {
  regionId?: string;
  popularPresets?: TripPresetItem[];
  savedPlaces: PlaceItem[];
  fromPlace: PlaceItem | null;
  onPickSavedAsFrom: (place: PlaceItem) => void;
  onPickSavedAsTo: (place: PlaceItem) => void;
  onPickPreset: (from: PlaceItem, to: PlaceItem) => void;
}

export function PlannerIdleView({
  regionId = 'hokkaido',
  popularPresets,
  savedPlaces,
  fromPlace,
  onPickSavedAsFrom,
  onPickSavedAsTo,
  onPickPreset,
}: PlannerIdleViewProps) {
  const presets =
    popularPresets && popularPresets.length > 0
      ? popularPresets
      : regionId === 'hokkaido'
        ? POPULAR_TRIP_PRESETS
        : [];

  return (
    <div className="space-y-3">
      {savedPlaces.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-amber-700 px-0.5 flex items-center gap-1">
            <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
            我的收藏與自訂景點（點選設為起／迄）
          </div>
          <div className="space-y-1.5">
            {savedPlaces.slice(0, 6).map((pl) => {
              const distLabel =
                fromPlace && Number.isFinite(pl.lat) && Number.isFinite(pl.lon)
                  ? formatDistanceKm(haversineKm(fromPlace.lat, fromPlace.lon, pl.lat, pl.lon))
                  : '';
              return (
                <div
                  key={pl.id}
                  className="bg-white border border-amber-200/80 rounded-xl px-2.5 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-[10px] font-bold px-1.5 py-0.2 rounded text-white shrink-0"
                        style={{ backgroundColor: pl.color }}
                      >
                        {pl.badge}
                      </span>
                      <span className="text-xs font-bold text-slate-900 truncate">{pl.nameZh}</span>
                      {distLabel && fromPlace && (
                        <span
                          title={`距起點「${fromPlace.nameZh}」直線距離 ${distLabel}`}
                          className="text-[10px] font-mono-num font-semibold text-sky-700 bg-sky-50 border border-sky-200/70 px-1.5 py-0.2 rounded shrink-0"
                        >
                          {distLabel}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => onPickSavedAsFrom(pl)}
                      className="text-[10px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded cursor-pointer"
                    >
                      起點
                    </button>
                    <button
                      onClick={() => onPickSavedAsTo(pl)}
                      className="text-[10px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded cursor-pointer"
                    >
                      目的地
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {presets.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-slate-400 px-0.5">
            一鍵試算熱門跨運具路線
          </div>
          {presets.map((p) => (
            <button
              key={p.label}
              onClick={() => onPickPreset(p.from, p.to)}
              className="w-full text-left bg-white hover:bg-sky-50/60 border border-slate-200 hover:border-sky-300 rounded-xl px-3 py-2.5 transition flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="text-xs font-bold text-slate-800 truncate">{p.label}</span>
              <span className="text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200 px-1.5 py-0.5 rounded-md shrink-0">
                {p.tag}
              </span>
            </button>
          ))}
        </div>
      )}

      {regionId === 'hokkaido' && (
        <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-3 text-[11px] text-slate-500 leading-relaxed">
          內建 <strong>90+ 精選景點／百貨／大型超市</strong>與近{' '}
          <strong>5,000 家北海道離線美食（拉麵／炸豬排／湯咖哩／壽司／成吉思汗／海鮮／咖啡）</strong>
          ，並支援搜尋全北海道 <strong>7-11／Lawson／全家／藥妝／飯店</strong>
          ，也可按右上角「<strong>＋自訂景點</strong>」收藏自己的飯店或私房愛店。
        </div>
      )}
    </div>
  );
}
