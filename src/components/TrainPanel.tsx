import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Search,
  TrainFront,
  X,
} from 'lucide-react';
import {
  getTrainLines,
  getTrainOverview,
  searchTrainStations,
} from '../api';
import type {
  DisplayLang,
  TimeSimConfig,
  TrainDirectSearchResponse,
  TrainLineSummary,
  TrainLineTimetableResponse,
  TrainOverviewResponse,
  TrainStationSummary,
  TrainStationTimetableResponse,
} from '../types';
import { formatName } from '../utils/i18n';
import {
  FEATURED_STATION_GROUPS,
  POPULAR_DIRECT_PAIRS,
  TRAIN_AREA_PILLS,
} from './train/trainHelpers';
import { TrainStationView } from './train/TrainStationView';
import { TrainDirectView } from './train/TrainDirectView';
import { TrainLineView } from './train/TrainLineView';

interface TrainPanelProps {
  regionId?: string;
  lang: DisplayLang;
  timeSim: TimeSimConfig;
  selectedStation: TrainStationTimetableResponse | null;
  selectedLine: TrainLineTimetableResponse | null;
  directSearch: TrainDirectSearchResponse | null;
  loadingDetail: boolean;
  isFavoriteStation: (stationId: string) => boolean;
  onSelectStation: (stationId: string, dirIdx?: number) => void;
  onClearStation: () => void;
  onSelectLine: (lineId: string, direction?: 'down' | 'up') => void;
  onClearLine: () => void;
  onSearchDirect: (fromId: string, toId: string) => void;
  onClearDirect: () => void;
  onToggleFavoriteStation: (st: TrainStationTimetableResponse['station']) => void;
  onSearchNearbyBus: (lat: number, lon: number) => void;
  onFocusCoords: (lat: number, lon: number, zoom?: number) => void;
}


export function TrainPanel({
  regionId = 'hokkaido',
  lang,
  timeSim,
  selectedStation,
  selectedLine,
  directSearch,
  loadingDetail,
  isFavoriteStation,
  onSelectStation,
  onClearStation,
  onSelectLine,
  onClearLine,
  onSearchDirect,
  onClearDirect,
  onToggleFavoriteStation,
  onSearchNearbyBus,
  onFocusCoords,
}: TrainPanelProps) {
  const [mode, setMode] = useState<'stations' | 'direct' | 'lines'>('stations');
  const [area, setArea] = useState<string>('all');
  const [query, setQuery] = useState<string>('');
  const [overview, setOverview] = useState<TrainOverviewResponse | null>(null);
  const [stations, setStations] = useState<TrainStationSummary[]>([]);
  const [lines, setLines] = useState<TrainLineSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  // Direct point-to-point picker state
  const [fromStation, setFromStation] = useState<{ id: string; name: string }>({
    id: 'jr:104',
    name: '函館',
  });
  const [toStation, setToStation] = useState<{ id: string; name: string }>({
    id: 'jr:9643',
    name: '新函館北斗',
  });
  const [pickingSlot, setPickingSlot] = useState<'from' | 'to' | null>(null);
  const [slotQuery, setSlotQuery] = useState<string>('');
  const [slotResults, setSlotResults] = useState<TrainStationSummary[]>([]);


  useEffect(() => {
    setArea('all');
    setQuery('');
    setOverview(null);
    setStations([]);
    setLines([]);
  }, [regionId]);

  useEffect(() => {
    let cancelled = false;
    getTrainOverview(timeSim, regionId)
      .then((res) => {
        if (!cancelled) setOverview(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [regionId, timeSim]);

  useEffect(() => {
    if (mode !== 'stations') return;
    let cancelled = false;
    setLoadingList(true);
    const timer = setTimeout(() => {
      searchTrainStations({ regionId, q: query || undefined, area, limit: 60 })
        .then((res) => {
          if (!cancelled) setStations(res.stations);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoadingList(false);
        });
    }, 140);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [regionId, mode, query, area]);

  useEffect(() => {
    if (mode !== 'lines') return;
    let cancelled = false;
    setLoadingList(true);
    const timer = setTimeout(() => {
      getTrainLines({ regionId, q: query || undefined, area })
        .then((res) => {
          if (!cancelled) setLines(res.lines);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoadingList(false);
        });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [regionId, mode, query, area]);

  // Autocomplete search when picking from/to station in Direct mode
  useEffect(() => {
    if (!pickingSlot) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchTrainStations({ regionId, q: slotQuery || undefined, limit: 25 })
        .then((res) => {
          if (!cancelled) setSlotResults(res.stations);
        })
        .catch(() => {});
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [regionId, pickingSlot, slotQuery]);

  // Sync direct picker labels when directSearch updates
  useEffect(() => {
    if (directSearch) {
      setFromStation({ id: directSearch.from.stationId, name: directSearch.from.nameZh });
      setToStation({ id: directSearch.to.stationId, name: directSearch.to.nameZh });
    }
  }, [directSearch]);

  if (selectedStation) {
    return (
      <TrainStationView
        regionId={regionId}
        selectedStation={selectedStation}
        lang={lang}
        timeSim={timeSim}
        loadingDetail={loadingDetail}
        isFavoriteStation={isFavoriteStation}
        onSelectStation={onSelectStation}
        onClearStation={onClearStation}
        onToggleFavoriteStation={onToggleFavoriteStation}
        onSearchNearbyBus={onSearchNearbyBus}
        onFocusCoords={onFocusCoords}
      />
    );
  }

  if (directSearch) {
    return (
      <TrainDirectView
        directSearch={directSearch}
        loadingDetail={loadingDetail}
        onSelectStation={onSelectStation}
        onSearchDirect={onSearchDirect}
        onClearDirect={onClearDirect}
      />
    );
  }

  if (selectedLine) {
    return (
      <TrainLineView
        regionId={regionId}
        selectedLine={selectedLine}
        timeSim={timeSim}
        loadingDetail={loadingDetail}
        onSelectStation={onSelectStation}
        onSelectLine={onSelectLine}
        onClearLine={onClearLine}
      />
    );
  }

  // === Main Browse View: Stations | Direct Point-to-Point | Lines ===
  const opStatus = overview?.operationStatus;
  const isHokkaido = regionId === 'hokkaido';

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Regional Rail Live Operation Status Banner */}
      {opStatus && opStatus.officialUrl && (
        <a
          href={opStatus.officialUrl}
          target="_blank"
          rel="noreferrer"
          className={`px-3 py-2 border-b flex items-center justify-between gap-2 text-xs transition shrink-0 ${
            opStatus.hasDisruption
              ? 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100/70'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100/60'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {opStatus.hasDisruption ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            )}
            <span className="font-bold truncate">{opStatus.statusZh}</span>
            {opStatus.updatedAtJa && (
              <span className="text-[10px] opacity-70 hidden sm:inline truncate">
                {opStatus.updatedAtJa}
              </span>
            )}
          </div>
          <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
        </a>
      )}

      {/* Mode Switcher (3 modes: Stations, Point-to-Point Direct, Lines) */}
      <div className="p-3 bg-white border-b border-slate-200 space-y-2.5 shrink-0">
        <div className="grid grid-cols-3 bg-slate-100 p-1 rounded-xl gap-0.5">
          <button
            onClick={() => setMode('stations')}
            className={`text-xs font-bold py-1.5 rounded-lg transition cursor-pointer ${
              mode === 'stations' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
            }`}
          >
            車站時刻
          </button>
          <button
            onClick={() => setMode('direct')}
            className={`text-xs font-bold py-1.5 rounded-lg transition cursor-pointer ${
              mode === 'direct' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
            }`}
          >
            區間直達
          </button>
          <button
            onClick={() => setMode('lines')}
            className={`text-xs font-bold py-1.5 rounded-lg transition cursor-pointer ${
              mode === 'lines' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
            }`}
          >
            {isHokkaido ? `全道${overview?.stats.lines ?? 25}線` : `鐵道${overview?.stats.lines ?? 0}線`}
          </button>
        </div>

        {mode !== 'direct' && (
          <>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  mode === 'stations'
                    ? '搜尋車站（札幌、大通、薄野、圓山公園、函館、札幌市電、N07）'
                    : '搜尋路線（南北線、東西線、東豐線、札幌市電、北斗、機場快線）'
                }
                className="w-full pl-9 pr-8 py-2 text-sm bg-slate-50 border border-slate-200 focus:border-sky-500 focus:bg-white rounded-xl focus:outline-none transition"
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Area Filter Pills */}
            {isHokkaido && (
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {TRAIN_AREA_PILLS.map((p) => {
                  const active = area === p.id;
                  return (
                    <button
                      key={p.id}
                      onClick={() => setArea(p.id)}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap transition cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Mode Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {mode === 'direct' ? (
          <div className="space-y-3">
            {/* Point-to-Point Selector Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5 shadow-2xs">
              <div className="flex items-center gap-2">
                <div className="flex-1 space-y-1.5">
                  <button
                    onClick={() => {
                      setPickingSlot(pickingSlot === 'from' ? null : 'from');
                      setSlotQuery('');
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl border transition cursor-pointer ${
                      pickingSlot === 'from'
                        ? 'border-sky-500 bg-sky-50/50'
                        : 'border-slate-200 bg-slate-50 hover:bg-white'
                    }`}
                  >
                    <div className="text-[10px] font-bold text-slate-400">出發站（點選更換）</div>
                    <div className="text-sm font-bold text-slate-900">{fromStation.name}</div>
                  </button>
                  <button
                    onClick={() => {
                      setPickingSlot(pickingSlot === 'to' ? null : 'to');
                      setSlotQuery('');
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl border transition cursor-pointer ${
                      pickingSlot === 'to'
                        ? 'border-sky-500 bg-sky-50/50'
                        : 'border-slate-200 bg-slate-50 hover:bg-white'
                    }`}
                  >
                    <div className="text-[10px] font-bold text-slate-400">抵達站（點選更換）</div>
                    <div className="text-sm font-bold text-slate-900">{toStation.name}</div>
                  </button>
                </div>

                <button
                  onClick={() => {
                    setFromStation(toStation);
                    setToStation(fromStation);
                  }}
                  className="p-2.5 rounded-xl bg-slate-100 hover:bg-sky-100 text-slate-700 hover:text-sky-800 transition cursor-pointer shrink-0"
                  title="對調起迄站"
                >
                  <ArrowLeftRight className="w-4 h-4 rotate-90" />
                </button>
              </div>

              {pickingSlot && (
                <div className="border border-sky-200 bg-sky-50/40 rounded-xl p-2 space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={slotQuery}
                      onChange={(e) => setSlotQuery(e.target.value)}
                      autoFocus
                      placeholder={`輸入${pickingSlot === 'from' ? '出發' : '抵達'}站名或編號（如：函館、札幌、AP15）`}
                      className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-500"
                    />
                    <button
                      onClick={() => setPickingSlot(null)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="max-h-44 overflow-y-auto space-y-1">
                    {slotResults.map((st) => (
                      <button
                        key={st.stationId}
                        onClick={() => {
                          if (pickingSlot === 'from') {
                            setFromStation({ id: st.stationId, name: st.nameZh });
                          } else {
                            setToStation({ id: st.stationId, name: st.nameZh });
                          }
                          setPickingSlot(null);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white hover:bg-sky-100/70 text-xs flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-bold text-slate-800">
                          {st.stationCode && (
                            <span className="font-mono-num text-sky-700 mr-1.5">
                              {st.stationCode}
                            </span>
                          )}
                          {st.nameZh}
                        </span>
                        <span className="text-[10px] text-slate-400">{st.operatorNameZh}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                onClick={() => {
                  onSearchDirect(fromStation.id, toStation.id);
                }}
                disabled={loadingDetail || fromStation.id === toStation.id}
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                <TrainFront className="w-4 h-4 text-sky-400" />
                {loadingDetail
                  ? '查詢直達班次中...'
                  : `查詢 ${fromStation.name} ➔ ${toStation.name} 直達班次`}
              </button>
            </div>

            {/* Popular Hokkaido Direct Route Presets */}
            {isHokkaido && (
              <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 shadow-2xs">
                <div className="text-[11px] font-bold text-slate-500">熱門區間一鍵查詢</div>
                <div className="grid grid-cols-1 gap-1.5">
                  {POPULAR_DIRECT_PAIRS.map((p) => (
                    <button
                      key={`${p.fromId}-${p.toId}`}
                      onClick={() => {
                        setFromStation({ id: p.fromId, name: p.fromName });
                        setToStation({ id: p.toId, name: p.toName });
                            onSearchDirect(p.fromId, p.toId);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-300 transition flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 min-w-0">
                        <span>{p.fromName}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        <span>{p.toName}</span>
                      </div>
                      <span className="text-[10px] font-semibold bg-white border border-slate-200 text-slate-600 px-1.5 py-0.5 rounded-md shrink-0">
                        {p.tag}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : mode === 'stations' ? (
          <>
            {/* Featured Quick-Pick Stations */}
            {isHokkaido && !query && area === 'all' && (
              <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 shadow-2xs">
                <div className="text-[11px] font-bold text-slate-500">熱門車站快速查詢</div>
                {FEATURED_STATION_GROUPS.map((grp) => (
                  <div key={grp.label} className="space-y-1">
                    <div className="text-[10px] font-bold text-slate-400">{grp.label}</div>
                    <div className="flex flex-wrap gap-1">
                      {grp.items.map((st) => (
                        <button
                          key={st.id}
                          onClick={() => onSelectStation(st.id, 0)}
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border transition cursor-pointer ${grp.accent}`}
                        >
                          {st.code && (
                            <span className="font-mono-num text-[10px] opacity-75">{st.code}</span>
                          )}
                          <span>{st.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {loadingList ? (
              <div className="text-center py-10 text-slate-400 text-sm">查詢中...</div>
            ) : stations.length === 0 ? (
              <div className="text-center py-10 text-slate-400 text-sm">找不到符合的火車站</div>
            ) : (
              <div className="space-y-1.5">
                {stations.map((st) => {
                  const name = formatName(lang, st.nameZh, st.nameJa, st.nameEn);
                  return (
                    <button
                      key={st.stationId}
                      onClick={() => onSelectStation(st.stationId, 0)}
                      className="w-full text-left bg-white hover:bg-sky-50/70 border border-slate-200 hover:border-sky-300 rounded-xl p-3 transition shadow-2xs flex items-center gap-2.5 cursor-pointer"
                    >
                      {st.stationCode ? (
                        <span
                          className="inline-flex items-center justify-center min-w-[38px] h-8 px-1 rounded-lg font-mono-num text-[11px] font-black text-white shrink-0"
                          style={{ backgroundColor: st.lineColor || '#009944' }}
                        >
                          {st.stationCode}
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-white shrink-0"
                          style={{ backgroundColor: st.lineColor || '#009944' }}
                        >
                          <TrainFront className="w-4 h-4" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900 truncate">
                            {name.primary}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                            {st.operatorNameZh}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {st.lineSummary && st.lineSummary.length > 0
                            ? st.lineSummary.join(' · ')
                            : name.secondary || st.nameKana}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        ) : loadingList ? (
          <div className="text-center py-10 text-slate-400 text-sm">查詢中...</div>
        ) : lines.length === 0 ? (
          <div className="text-center py-10 text-slate-400 text-sm">找不到符合的鐵路路線</div>
        ) : (
          <div className="space-y-2">
            {lines.map((line) => (
              <button
                key={line.id}
                onClick={() => onSelectLine(line.id, 'down')}
                className="w-full text-left bg-white hover:bg-sky-50/70 border border-slate-200 hover:border-sky-300 rounded-xl p-3 transition shadow-2xs cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-md text-white"
                    style={{ backgroundColor: line.color }}
                  >
                    {line.categoryLabelZh}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-400">
                    {line.operatorNameZh}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900 leading-snug">{line.nameZh}</div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">{line.sectionZh}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

