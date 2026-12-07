import { ArrowUpDown, Crosshair, MapPin, Plus, Search, Star, X } from 'lucide-react';
import type { PlaceItem } from '../../types';
import {
  FOOD_QUICK_KEYWORDS,
  PLACE_CATEGORY_FILTERS,
  formatDistanceKm,
  haversineKm,
} from './plannerHelpers';

interface PlaceSearchDrawerProps {
  activeSlot: 'from' | 'to';
  originPlace?: PlaceItem | null;
  sortMode?: 'relevance' | 'distance';
  slotQuery: string;
  placeCategory: string;
  suggestions: PlaceItem[];
  savedPlacesCount: number;
  loadingPlaces: boolean;
  isSavedPlace: (id: string) => boolean;
  onChangeQuery: (q: string) => void;
  onChangeCategory: (cat: string) => void;
  onToggleSortMode?: () => void;
  onUseGps: () => void;
  onStartMapPick: () => void;
  onOpenCustomForm: () => void;
  onPickPlace: (place: PlaceItem) => void;
  onToggleSavedPlace: (place: PlaceItem) => void;
}

export function PlaceSearchDrawer({
  activeSlot,
  originPlace,
  sortMode = 'relevance',
  slotQuery,
  placeCategory,
  suggestions,
  savedPlacesCount,
  loadingPlaces,
  isSavedPlace,
  onChangeQuery,
  onChangeCategory,
  onToggleSortMode,
  onUseGps,
  onStartMapPick,
  onOpenCustomForm,
  onPickPlace,
  onToggleSavedPlace,
}: PlaceSearchDrawerProps) {
  const showDistanceFromOrigin = activeSlot === 'to' && Boolean(originPlace);
  return (
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={slotQuery}
                onChange={(e) => onChangeQuery(e.target.value)}
                placeholder={`搜尋${activeSlot === 'from' ? '起點' : '目的地'}（景點、拉麵、炸豬排、湯咖哩、百貨、超商、車站）`}
                className="w-full pl-9 pr-8 py-2 text-sm bg-white border border-sky-400 rounded-xl focus:outline-none shadow-2xs"
              />
              {slotQuery && (
                <button
                  onClick={() => onChangeQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Quick Location Pickers: GPS & Map Click */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => onUseGps()}
                className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold transition cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
                目前 GPS 位置
              </button>
              <button
                onClick={() => {
                  onStartMapPick();
                }}
                className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs font-bold transition cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                在地圖上點選
              </button>
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {PLACE_CATEGORY_FILTERS.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => onChangeCategory(cat.id)}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap transition cursor-pointer ${
                    placeCategory === cat.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Quick Cuisine Chips when browsing Food category */}
            {placeCategory === 'food' && (
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {FOOD_QUICK_KEYWORDS.map((kw) => {
                  const active = slotQuery.trim() === kw;
                  return (
                    <button
                      key={kw}
                      onClick={() => onChangeQuery(active ? '' : kw)}
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg whitespace-nowrap transition cursor-pointer border ${
                        active
                          ? 'bg-orange-500 text-white border-orange-500'
                          : 'bg-orange-50/70 text-orange-800 border-orange-200 hover:bg-orange-100'
                      }`}
                    >
                      {kw}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-slate-400 px-0.5">
              <span className="font-bold">
                {placeCategory === 'saved'
                  ? `我的收藏與自訂地點（${savedPlacesCount}）`
                  : slotQuery.trim()
                    ? '搜尋結果（點右側 ★ 可收藏）'
                    : '精選北海道景點・百貨・超市・車站'}
              </span>
              <button
                onClick={() => onOpenCustomForm()}
                className="text-violet-700 font-bold hover:underline cursor-pointer"
              >
                ＋手動新增
              </button>
            </div>

            {showDistanceFromOrigin && originPlace && (
              <div className="flex items-center justify-between gap-2 bg-sky-50/80 border border-sky-200/80 rounded-lg px-2.5 py-1.5 text-[11px] text-sky-800">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="truncate">
                    距「<strong className="font-bold">{originPlace.nameZh}</strong>」直線距離
                  </span>
                </div>
                {onToggleSortMode && (
                  <button
                    onClick={onToggleSortMode}
                    title={
                      sortMode === 'distance'
                        ? '目前為由近到遠排序，點擊切回熱門／相關優先'
                        : '點擊切換為由近到遠排序'
                    }
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold whitespace-nowrap transition cursor-pointer shrink-0 border ${
                      sortMode === 'distance'
                        ? 'bg-sky-600 text-white border-sky-600 shadow-2xs'
                        : 'bg-white text-sky-700 border-sky-200 hover:bg-sky-100'
                    }`}
                  >
                    <ArrowUpDown className="w-3 h-3" />
                    {sortMode === 'distance' ? '已由近到遠' : '由近到遠'}
                  </button>
                )}
              </div>
            )}

            {loadingPlaces ? (
              <div className="text-center py-8 text-slate-400 text-xs">搜尋中...</div>
            ) : suggestions.length === 0 ? (
              <div className="text-center py-8 text-slate-400 text-xs space-y-2">
                <div>
                  {placeCategory === 'saved'
                    ? '尚未收藏或新增自訂景點'
                    : `找不到符合「${slotQuery}」的地點`}
                </div>
                <button
                  onClick={() => onOpenCustomForm()}
                  className="inline-flex items-center gap-1 bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 font-bold px-3 py-1.5 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  新增自訂景點／飯店
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                {suggestions.map((pl) => {
                  const saved = isSavedPlace(pl.id);
                  const distanceLabel =
                    showDistanceFromOrigin &&
                    originPlace &&
                    Number.isFinite(pl.lat) &&
                    Number.isFinite(pl.lon)
                      ? formatDistanceKm(
                          haversineKm(originPlace.lat, originPlace.lon, pl.lat, pl.lon)
                        )
                      : '';
                  return (
                    <div
                      key={`${pl.kind}-${pl.id}`}
                      className="bg-white hover:bg-sky-50/60 border border-slate-200 hover:border-sky-300 rounded-xl px-3 py-2 transition flex items-center justify-between gap-2"
                    >
                      <button
                        onClick={() => onPickPlace(pl)}
                        className="min-w-0 flex-1 text-left cursor-pointer flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="text-[10px] font-bold px-1.5 py-0.2 rounded text-white shrink-0"
                              style={{ backgroundColor: pl.color }}
                            >
                              {pl.badge}
                            </span>
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {pl.nameZh}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {pl.subtitle}
                            {pl.nameJa && pl.nameJa !== pl.nameZh ? ` · ${pl.nameJa}` : ''}
                          </div>
                        </div>
                        {distanceLabel && originPlace && (
                          <span
                            title={`距起點「${originPlace.nameZh}」直線距離 ${distanceLabel}`}
                            className="text-[11px] font-mono-num font-semibold text-sky-700 bg-sky-50 border border-sky-200/70 px-1.5 py-0.5 rounded-md shrink-0"
                          >
                            {distanceLabel}
                          </span>
                        )}
                      </button>
                      <button
                        onClick={() => onToggleSavedPlace(pl)}
                        title={saved ? '取消收藏景點' : '收藏此景點'}
                        className={`p-1.5 rounded-lg transition cursor-pointer shrink-0 ${
                          saved
                            ? 'text-amber-500 bg-amber-50'
                            : 'text-slate-300 hover:text-amber-500 hover:bg-slate-100'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${saved ? 'fill-amber-400' : ''}`} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
  );
}
