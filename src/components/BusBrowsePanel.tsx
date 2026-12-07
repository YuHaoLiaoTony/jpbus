import { Search, SlidersHorizontal, X } from 'lucide-react';
import type {
  AreaInfo,
  DisplayLang,
  OperatorItem,
  RouteSummary,
  StopSummary,
} from '../types';
import { formatName } from '../utils/i18n';

const QUICK_SEARCH_CHIPS = [
  '札幌市電',
  '函館市電',
  '47A',
  '札幌駅',
  '小樽',
  '定山渓',
  '旭山動物園',
  '新千歳空港',
];

interface BusBrowsePanelProps {
  activeTab: 'routes' | 'stops';
  lang: DisplayLang;
  searchQuery: string;
  selectedArea: string;
  selectedOperator: string;
  areas: AreaInfo[];
  operators: OperatorItem[];
  routes: RouteSummary[];
  stops: StopSummary[];
  loadingList: boolean;
  loadingDetail: boolean;
  onChangeSearchQuery: (q: string) => void;
  onSelectArea: (area: AreaInfo) => void;
  onSelectOperator: (operatorId: string) => void;
  onSelectRoute: (routeUid: string) => void;
  onSelectStop: (stopUid: string) => void;
}

export function BusBrowsePanel({
  activeTab,
  lang,
  searchQuery,
  selectedArea,
  selectedOperator,
  areas,
  operators,
  routes,
  stops,
  loadingList,
  loadingDetail,
  onChangeSearchQuery,
  onSelectArea,
  onSelectOperator,
  onSelectRoute,
  onSelectStop,
}: BusBrowsePanelProps) {
  return (
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* Search Box & Area/Operator Filters */}
              <div className="p-3 bg-white border-b border-slate-200 space-y-2.5 shrink-0">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => onChangeSearchQuery(e.target.value)}
                    placeholder={
                      activeTab === 'routes'
                        ? '搜尋路線（繁中 / 日文 / 英文，如：小樽、定山溪、旭山）'
                        : '搜尋站牌（如：札幌駅、小樽駅、大通、旭川）'
                    }
                    className="w-full pl-9 pr-8 py-2 text-sm bg-slate-50 border border-slate-200 focus:border-sky-500 focus:bg-white rounded-xl focus:outline-none transition"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => onChangeSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Quick keyword chips */}
                {!searchQuery && (
                  <div className="flex flex-wrap gap-1">
                    {QUICK_SEARCH_CHIPS.map((kw) => (
                      <button
                        key={kw}
                        onClick={() => onChangeSearchQuery(kw)}
                        className="text-[11px] font-medium bg-slate-100 hover:bg-sky-100 text-slate-600 hover:text-sky-800 px-2 py-0.5 rounded-md transition cursor-pointer"
                      >
                        {kw}
                      </button>
                    ))}
                  </div>
                )}

                {/* Area Pills */}
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  {areas.map((a) => {
                    const active = selectedArea === a.id;
                    const shortLabel = a.nameZh.split('（')[0];
                    return (
                      <button
                        key={a.id}
                        onClick={() => onSelectArea(a)}
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap transition cursor-pointer ${
                          active
                            ? 'bg-slate-900 text-white shadow-2xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {shortLabel}
                      </button>
                    );
                  })}
                </div>

                {/* Operator dropdown */}
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <select
                    value={selectedOperator}
                    onChange={(e) => onSelectOperator(e.target.value)}
                    className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 font-medium focus:outline-none focus:border-sky-500"
                  >
                    <option value="">全部北海道巴士業者（{operators.length} 家）</option>
                    {operators.map((op) => (
                      <option key={op.operator_id} value={op.operator_id}>
                        {op.name_zh}（{op.route_count} 條路線）
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Result List */}
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {loadingList || loadingDetail ? (
                  <div className="text-center py-12 text-slate-400 text-xs">載入北海道公車資料中…</div>
                ) : activeTab === 'routes' ? (
                  routes.length === 0 ? (
                    <div className="text-center py-12 text-slate-400 text-sm">
                      找不到符合條件的公車路線
                    </div>
                  ) : (
                    routes.map((r) => {
                      const title = formatName(lang, r.longNameZh, r.longNameJa, r.longNameEn);
                      return (
                        <button
                          key={r.routeUid}
                          onClick={() => onSelectRoute(r.routeUid)}
                          className="w-full text-left bg-white hover:bg-sky-50/70 border border-slate-200 hover:border-sky-300 rounded-xl p-3 transition shadow-2xs flex items-center gap-3 cursor-pointer"
                        >
                          <div
                            className="w-1.5 self-stretch rounded-full shrink-0"
                            style={{ backgroundColor: r.color }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className="text-[10px] font-bold px-1.5 py-0.5 rounded text-white"
                                style={{ backgroundColor: r.color }}
                              >
                                {r.operatorNameZh.replace(/（.*）/, '')}
                              </span>
                              {r.shortName && (
                                <span className="text-[11px] font-mono-num font-bold bg-slate-900 text-white px-1.5 py-0.2 rounded">
                                  {r.shortName}
                                </span>
                              )}
                              {r.isLiveSource ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-full ml-auto">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  即時動態
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400 ml-auto font-mono-num">
                                  {r.tripCount} 班次
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-bold text-slate-900 mt-1 leading-snug">
                              {title.primary}
                            </div>
                            {title.secondary && (
                              <div className="text-[11px] text-slate-400 truncate mt-0.5">
                                {title.secondary}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )
                ) : stops.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 text-sm">
                    找不到符合條件的公車站牌
                  </div>
                ) : (
                  stops.map((s) => {
                    const title = formatName(lang, s.nameZh, s.nameJa, s.nameEn);
                    return (
                      <button
                        key={s.stopUid}
                        onClick={() => onSelectStop(s.stopUid)}
                        className="w-full text-left bg-white hover:bg-sky-50/70 border border-slate-200 hover:border-sky-300 rounded-xl p-3 transition shadow-2xs flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: s.operatorColor }}
                            />
                            <span className="text-[11px] font-semibold text-slate-500 truncate">
                              {s.operatorNameZh}
                            </span>
                            {s.platformCode && (
                              <span className="text-[10px] font-bold bg-slate-100 text-slate-700 px-1.5 rounded">
                                {s.platformCode}番
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-bold text-slate-900 mt-0.5 truncate">
                            {title.primary}
                          </div>
                          {title.secondary && (
                            <div className="text-[11px] text-slate-400 truncate">
                              {title.secondary}
                            </div>
                          )}
                        </div>
                        {s.distanceKm !== null && (
                          <span className="text-[11px] font-mono-num font-semibold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-lg shrink-0">
                            {s.distanceKm < 1
                              ? `${Math.round(s.distanceKm * 1000)}m`
                              : `${s.distanceKm.toFixed(1)}km`}
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
  );
}
