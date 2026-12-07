import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bus,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  ExternalLink,
  Luggage,
  MapPin,
  Star,
  Ticket,
  TrainFront,
  X,
} from 'lucide-react';
import { getTrainFareApi } from '../../api';
import type {
  DisplayLang,
  TimeSimConfig,
  TrainDepartureItem,
  TrainFareInfo,
  TrainStationTimetableResponse,
} from '../../types';
import { formatEtaBadge, formatName } from '../../utils/i18n';
import {
  classifyDepartureType,
  formatDurationZh,
  formatFareForCategory,
} from './trainHelpers';

interface TrainStationViewProps {
  regionId?: string;
  selectedStation: TrainStationTimetableResponse;
  lang: DisplayLang;
  timeSim: TimeSimConfig;
  loadingDetail: boolean;
  isFavoriteStation: (stationId: string) => boolean;
  onSelectStation: (stationId: string, dirIdx?: number) => void;
  onClearStation: () => void;
  onToggleFavoriteStation: (st: TrainStationTimetableResponse['station']) => void;
  onSearchNearbyBus: (lat: number, lon: number) => void;
  onFocusCoords: (lat: number, lon: number, zoom?: number) => void;
}

export function TrainStationView({
  regionId = 'hokkaido',
  selectedStation,
  lang,
  timeSim,
  loadingDetail,
  isFavoriteStation,
  onSelectStation,
  onClearStation,
  onToggleFavoriteStation,
  onSearchNearbyBus,
  onFocusCoords,
}: TrainStationViewProps) {
  const [stationSubTab, setStationSubTab] = useState<'upcoming' | 'timetable'>('upcoming');
  const [stationTypeFilter, setStationTypeFilter] = useState<'all' | 'express' | 'rapid' | 'local'>('all');
  const [expandedStationDepKey, setExpandedStationDepKey] = useState<string | null>(null);
  const [selectedTimetableDep, setSelectedTimetableDep] = useState<TrainDepartureItem | null>(null);
  const [fareMap, setFareMap] = useState<Record<string, TrainFareInfo | 'loading' | 'error'>>({});

  const ensureFare = (fromKey: string, toKey: string) => {
    if (!fromKey || !toKey || fromKey === toKey) return;
    const key = `${fromKey}|${toKey}`;
    if (fareMap[key]) return;
    setFareMap((prev) => ({ ...prev, [key]: 'loading' }));
    getTrainFareApi(fromKey, toKey, timeSim, regionId)
      .then((res) => {
        setFareMap((prev) => ({ ...prev, [key]: res.fare }));
      })
      .catch(() => {
        setFareMap((prev) => ({ ...prev, [key]: 'error' }));
      });
  };

  useEffect(() => {
    setExpandedStationDepKey(null);
    setSelectedTimetableDep(null);
  }, [selectedStation.station.stationId, selectedStation.activeDirIdx]);

    const {
      station,
      directions,
      activeDirIdx,
      upcoming,
      timetableByHour,
      legends,
      totalDeparturesToday,
      dateFallback,
      officialUrl,
    } = selectedStation;
    const title = formatName(lang, station.nameZh, station.nameJa, station.nameEn);
    const fav = isFavoriteStation(station.stationId);
    const fac = station.facilities;

    const filteredUpcoming =
      stationTypeFilter === 'all'
        ? upcoming
        : upcoming.filter((d) => classifyDepartureType(d.typeZh) === stationTypeFilter);

    const toEffHr = (h: string) => {
      const n = Number(h);
      return n <= 3 ? n + 24 : n;
    };
    const hours = Object.keys(timetableByHour).sort((a, b) => toEffHr(a) - toEffHr(b));
    const filteredHours = hours
      .map((hr) => ({
        hr,
        items:
          stationTypeFilter === 'all'
            ? timetableByHour[hr]
            : timetableByHour[hr].filter(
                (d) => classifyDepartureType(d.typeZh) === stationTypeFilter
              ),
      }))
      .filter((g) => g.items.length > 0);

    return (
      <div className="flex flex-col h-full">
        <div className="p-3.5 border-b border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-1.5 mb-2 flex-wrap">
            <button
              onClick={onClearStation}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              返回車站
            </button>
            <div className="flex items-center gap-1">
              <button
                onClick={() => onSearchNearbyBus(station.lat, station.lon)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2 py-1 rounded-lg transition cursor-pointer"
                title="查看此火車站附近 300m 內的公車站牌"
              >
                <Bus className="w-3.5 h-3.5" />
                附近公車
              </button>
              <button
                onClick={() => onFocusCoords(station.lat, station.lon, 15)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 px-2 py-1 rounded-lg transition cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                地圖
              </button>
              <button
                onClick={() => onToggleFavoriteStation(station)}
                className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-lg border transition cursor-pointer ${
                  fav
                    ? 'bg-amber-50 border-amber-300 text-amber-700'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${fav ? 'fill-amber-400 text-amber-500' : ''}`} />
                {fav ? '已收藏' : '收藏'}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {station.stationCode ? (
              <span
                className="inline-flex items-center justify-center min-w-[42px] h-9 px-1.5 rounded-lg font-mono-num text-xs font-black text-white shadow-2xs shrink-0"
                style={{ backgroundColor: station.lineColor || '#009944' }}
              >
                {station.stationCode}
              </span>
            ) : (
              <span
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-white shrink-0"
                style={{ backgroundColor: station.lineColor || '#009944' }}
              >
                <TrainFront className="w-4.5 h-4.5" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
                  {station.operatorNameZh}
                </span>
                {station.nameKana && (
                  <span className="text-[11px] text-slate-400 truncate">{station.nameKana}</span>
                )}
              </div>
              <h2 className="text-lg font-bold text-slate-900 leading-tight mt-0.5 truncate">
                {title.primary}
                {!title.primary.endsWith('駅') && !title.primary.endsWith('站') ? '駅' : ''}
              </h2>
              {title.secondary && (
                <p className="text-xs text-slate-500 truncate">{title.secondary}</p>
              )}
            </div>
          </div>

          {/* Station Facilities & Kitaca / Ticket Window Info */}
          {fac && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold border ${
                  fac.hasKitaca
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-50 text-slate-500 border-slate-200'
                }`}
              >
                <CreditCard className="w-3 h-3" />
                {fac.hasKitaca ? 'Kitaca / IC卡可用' : '無IC卡閘門（請購紙票）'}
              </span>
              {fac.hasMidoriWindow && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold bg-sky-50 text-sky-800 border border-sky-200">
                  <Ticket className="w-3 h-3" />
                  綠色窗口{fac.midoriHours ? ` ${fac.midoriHours}` : ''}
                </span>
              )}
              {fac.hasLocker && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold bg-slate-100 text-slate-700">
                  <Luggage className="w-3 h-3" />
                  寄物櫃
                </span>
              )}
              {fac.barrierFreeUrl && (
                <a
                  href={fac.barrierFreeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md font-semibold text-sky-700 hover:underline"
                >
                  無障礙資訊 <ExternalLink className="w-2.5 h-2.5" />
                </a>
              )}
            </div>
          )}

          {/* Direction / Line Tabs */}
          {directions.length > 0 && (
            <div className="mt-2.5">
              <div className="text-[10px] font-bold text-slate-400 mb-1">
                選擇路線與開往方向（共 {directions.length} 個方向）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {directions.map((d) => {
                  const active = d.index === activeDirIdx;
                  return (
                    <button
                      key={`${d.index}-${d.label}`}
                      onClick={() => onSelectStation(station.stationId, d.index)}
                      disabled={loadingDetail}
                      className={`text-left text-[11px] px-2.5 py-1.5 rounded-lg border font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-sky-50 hover:border-sky-300'
                      }`}
                    >
                      {d.labelZh}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sub-tabs */}
          <div className="mt-2.5 grid grid-cols-2 bg-slate-100 p-1 rounded-xl">
            <button
              onClick={() => setStationSubTab('upcoming')}
              className={`text-xs font-bold py-1.5 rounded-lg transition cursor-pointer ${
                stationSubTab === 'upcoming' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
              }`}
            >
              即將發車 ({filteredUpcoming.length})
            </button>
            <button
              onClick={() => setStationSubTab('timetable')}
              className={`text-xs font-bold py-1.5 rounded-lg transition cursor-pointer ${
                stationSubTab === 'timetable' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
              }`}
            >
              全日時刻表 ({totalDeparturesToday})
            </button>
          </div>

          {/* Train Type Filter Pills */}
          <div className="mt-2 flex items-center gap-1">
            {(
              [
                { id: 'all', label: '全部車種' },
                { id: 'express', label: '特急/新幹線' },
                { id: 'rapid', label: '快速' },
                { id: 'local', label: '普通' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                onClick={() => setStationTypeFilter(f.id)}
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-md transition cursor-pointer ${
                  stationTypeFilter === f.id
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {dateFallback && (
            <div className="mt-2 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
              註：所選模擬日期超出 JR 北海道官網查詢區間，已自動改顯示當日最新時刻表。
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3.5">
          {loadingDetail ? (
            <div className="text-center py-12 text-slate-400 text-sm">載入官方火車時刻表中...</div>
          ) : stationSubTab === 'upcoming' ? (
            filteredUpcoming.length === 0 ? (
              <div className="text-center py-12 text-slate-400">
                <TrainFront className="w-8 h-8 mx-auto mb-2 opacity-40" />
                <div className="text-sm font-medium">未來 6 小時內無符合條件之發車班次</div>
                <div className="text-xs mt-1">
                  可切換「全日時刻表」、變更車種篩選或點選右上角「時刻預覽」
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredUpcoming.map((dep, idx) => {
                  const eta = formatEtaBadge(dep.etaMinutes ?? 0);
                  const depKey = `${dep.time}-${dep.trainNo || dep.destJa}-${idx}`;
                  const isExpanded = expandedStationDepKey === depKey;
                  const stops = dep.remainingStops || [];
                  const depCat = dep.category || classifyDepartureType(dep.typeZh);
                  const destTarget = stops[stops.length - 1]?.stationId || dep.destJa;
                  const destFareKey = `${station.stationId}|${destTarget}`;
                  const destFare = fareMap[destFareKey];

                  return (
                    <div
                      key={depKey}
                      className={`bg-white border rounded-xl overflow-hidden transition shadow-2xs ${
                        isExpanded ? 'border-sky-400 ring-1 ring-sky-100' : 'border-slate-200'
                      }`}
                    >
                      <button
                        onClick={() => {
                          const next = isExpanded ? null : depKey;
                          setExpandedStationDepKey(next);
                          if (next) ensureFare(station.stationId, destTarget);
                        }}
                        className="w-full text-left p-3 hover:bg-sky-50/40 transition flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className="text-[11px] font-bold px-2 py-0.5 rounded-md text-white shrink-0"
                              style={{ backgroundColor: dep.typeColor }}
                            >
                              {dep.trainNameZh || dep.typeZh}
                            </span>
                            {dep.trainNo && (
                              <span className="text-[10px] font-mono-num font-bold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded">
                                {dep.trainNo}
                              </span>
                            )}
                            <span className="text-sm font-bold text-slate-900 truncate">
                              往 {dep.destZh}
                            </span>
                          </div>
                          {dep.seatBadges && dep.seatBadges.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {dep.seatBadges.map((b) => (
                                <span
                                  key={b.code}
                                  className="text-[10px] font-bold px-1.5 py-0.2 rounded border"
                                  style={{
                                    color: b.color,
                                    borderColor: `${b.color}55`,
                                    backgroundColor: `${b.color}12`,
                                  }}
                                >
                                  {b.labelZh}
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                            <span className="font-mono-num font-bold text-slate-800 text-sm">
                              {dep.time} 發
                              {dep.terminusArrTime ? ` ➔ ${dep.terminusArrTime} 着` : ''}
                            </span>
                            {dep.totalMinutesToTerminus ? (
                              <span className="text-[11px] font-semibold text-sky-700">
                                ({formatDurationZh(dep.totalMinutesToTerminus)})
                              </span>
                            ) : null}
                            {stops.length > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-500">
                                接下來 {stops.length} 站
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <span
                            className={`inline-block font-mono-num text-sm font-bold px-2.5 py-1 rounded-xl ${
                              eta.tone === 'arriving'
                                ? 'bg-rose-600 text-white'
                                : eta.tone === 'soon'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-900 text-white'
                            }`}
                          >
                            {eta.label}
                          </span>
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50/80 px-3 py-2.5 space-y-2">
                          {/* Official Fare Summary to Terminus */}
                          <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs">
                            <span className="font-semibold text-slate-600">
                              至終點 {dep.destZh} 票價
                            </span>
                            <span className="font-mono-num font-bold text-emerald-700 text-right">
                              {destFare === 'loading'
                                ? '查詢中...'
                                : destFare && destFare !== 'error'
                                  ? formatFareForCategory(destFare, depCat, dep.seatBadges)
                                  : '暫無資料'}
                            </span>
                          </div>

                          {/* Upcoming Stops Timeline */}
                          {stops.length === 0 ? (
                            <div className="text-xs text-slate-400 text-center py-2">
                              此班次暫無詳細停靠站資料
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <div className="text-[10px] font-bold text-slate-400">
                                接下來停靠站（點站名查該站時刻，點「查票價」看該站票價）
                              </div>
                              {stops.map((st, sIdx) => {
                                const stTarget = st.stationId || st.nameJa;
                                const stKey = `${station.stationId}|${stTarget}`;
                                const stFare = fareMap[stKey];
                                return (
                                  <div
                                    key={`${st.nameJa}-${sIdx}`}
                                    className="flex items-center justify-between gap-2 text-xs py-0.5"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: dep.typeColor }}
                                      />
                                      {st.stationId ? (
                                        <button
                                          onClick={() => onSelectStation(st.stationId!, 0)}
                                          className="font-semibold text-slate-800 hover:text-sky-700 hover:underline truncate cursor-pointer text-left"
                                        >
                                          {st.nameZh}
                                        </button>
                                      ) : (
                                        <span className="font-semibold text-slate-700 truncate">
                                          {st.nameZh}
                                        </span>
                                      )}
                                      {st.minutesFromDep !== null && st.minutesFromDep > 0 && (
                                        <span className="text-[10px] text-slate-400 shrink-0">
                                          +{formatDurationZh(st.minutesFromDep)}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      {stFare && stFare !== 'loading' && stFare !== 'error' ? (
                                        <span className="text-[10px] font-mono-num font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.2 rounded">
                                          ¥
                                          {(
                                            (stFare.baseFare || 0) +
                                            (depCat === 'express' || depCat === 'shinkansen'
                                              ? stFare.expressFee || 0
                                              : 0)
                                          ).toLocaleString()}
                                        </span>
                                      ) : (
                                        <button
                                          onClick={() => ensureFare(station.stationId, stTarget)}
                                          className="text-[10px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 px-1.5 py-0.2 rounded cursor-pointer"
                                        >
                                          {stFare === 'loading' ? '...' : '查票價'}
                                        </button>
                                      )}
                                      <span className="font-mono-num font-bold text-slate-900">
                                        {st.displayTime}
                                        {sIdx === stops.length - 1 ? '着' : ''}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-2">
              {/* Selected Train Detail Drawer when clicking any minute cell in Full Timetable */}
              {selectedTimetableDep && (() => {
                const dep = selectedTimetableDep;
                const depCat = dep.category || classifyDepartureType(dep.typeZh);
                const stops = dep.remainingStops || [];
                const destTarget = stops[stops.length - 1]?.stationId || dep.destJa;
                const destFare = fareMap[`${station.stationId}|${destTarget}`];
                return (
                  <div className="bg-white border-2 border-sky-400 rounded-xl p-3 space-y-2 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="text-[11px] font-bold px-2 py-0.5 rounded-md text-white"
                            style={{ backgroundColor: dep.typeColor }}
                          >
                            {dep.trainNameZh || dep.typeZh}
                          </span>
                          {dep.trainNo && (
                            <span className="text-[10px] font-mono-num font-bold bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded">
                              車次 {dep.trainNo}
                            </span>
                          )}
                          <span className="text-sm font-bold text-slate-900">
                            {dep.time} 發 · 往 {dep.destZh}
                          </span>
                        </div>
                        {dep.seatBadges && dep.seatBadges.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {dep.seatBadges.map((b) => (
                              <span
                                key={b.code}
                                className="text-[10px] font-bold px-1.5 py-0.2 rounded border"
                                style={{
                                  color: b.color,
                                  borderColor: `${b.color}55`,
                                  backgroundColor: `${b.color}12`,
                                }}
                              >
                                {b.labelZh}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() => setSelectedTimetableDep(null)}
                        className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-emerald-50/70 border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs">
                      <span className="font-semibold text-emerald-900">
                        至終點 {dep.destZh} 票價
                      </span>
                      <span className="font-mono-num font-bold text-emerald-800 text-right">
                        {destFare === 'loading'
                          ? '查詢中...'
                          : destFare && destFare !== 'error'
                            ? formatFareForCategory(destFare, depCat, dep.seatBadges)
                            : '暫無資料'}
                      </span>
                    </div>

                    {stops.length > 0 ? (
                      <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
                        <div className="text-[10px] font-bold text-slate-400">
                          接下來停靠站（共 {stops.length} 站）
                        </div>
                        {stops.map((st, sIdx) => {
                          const stTarget = st.stationId || st.nameJa;
                          const stFare = fareMap[`${station.stationId}|${stTarget}`];
                          return (
                            <div
                              key={`${st.nameJa}-${sIdx}`}
                              className="flex items-center justify-between gap-2 text-xs py-0.5"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: dep.typeColor }}
                                />
                                {st.stationId ? (
                                  <button
                                    onClick={() => onSelectStation(st.stationId!, 0)}
                                    className="font-semibold text-slate-800 hover:text-sky-700 hover:underline truncate cursor-pointer text-left"
                                  >
                                    {st.nameZh}
                                  </button>
                                ) : (
                                  <span className="font-semibold text-slate-700 truncate">
                                    {st.nameZh}
                                  </span>
                                )}
                                {st.minutesFromDep !== null && st.minutesFromDep > 0 && (
                                  <span className="text-[10px] text-slate-400 shrink-0">
                                    +{formatDurationZh(st.minutesFromDep)}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {stFare && stFare !== 'loading' && stFare !== 'error' ? (
                                  <span className="text-[10px] font-mono-num font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.2 rounded">
                                    ¥
                                    {(
                                      (stFare.baseFare || 0) +
                                      (depCat === 'express' || depCat === 'shinkansen'
                                        ? stFare.expressFee || 0
                                        : 0)
                                    ).toLocaleString()}
                                  </span>
                                ) : (
                                  <button
                                    onClick={() => ensureFare(station.stationId, stTarget)}
                                    className="text-[10px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 px-1.5 py-0.2 rounded cursor-pointer"
                                  >
                                    {stFare === 'loading' ? '...' : '查票價'}
                                  </button>
                                )}
                                <span className="font-mono-num font-bold text-slate-900">
                                  {st.displayTime}
                                  {sIdx === stops.length - 1 ? '着' : ''}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400">此班次暫無停靠站詳細資料</div>
                    )}
                  </div>
                );
              })()}

              <div className="text-[11px] text-sky-700 bg-sky-50 border border-sky-100 rounded-lg px-2.5 py-1 font-medium">
                點選下方任意班次「分鐘」，可查看該車次編號、票價與接下來停靠站
              </div>

              {filteredHours.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-sm">無符合條件的班次</div>
              ) : (
                filteredHours.map(({ hr, items }) => (
                  <div
                    key={hr}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden flex"
                  >
                    <div className="w-12 bg-slate-900 text-white font-mono-num font-bold text-sm flex items-center justify-center shrink-0">
                      {hr}
                    </div>
                    <div className="p-2 flex flex-wrap gap-1.5 flex-1">
                      {items.map((dep, idx) => {
                        const isPicked =
                          selectedTimetableDep?.time === dep.time &&
                          selectedTimetableDep?.destJa === dep.destJa;
                        return (
                          <button
                            key={`${hr}-${dep.minute}-${idx}`}
                            onClick={() => {
                              setSelectedTimetableDep(dep);
                              const dStops = dep.remainingStops || [];
                              const dTarget = dStops[dStops.length - 1]?.stationId || dep.destJa;
                              ensureFare(station.stationId, dTarget);
                            }}
                            title={`${dep.time} ${dep.trainNameZh || dep.typeZh}${dep.trainNo ? ` (${dep.trainNo})` : ''} 往 ${dep.destZh}`}
                            className={`inline-flex flex-col items-center px-2 py-1 rounded-lg border min-w-[44px] transition cursor-pointer ${
                              isPicked
                                ? 'bg-sky-600 border-sky-600 text-white shadow-sm'
                                : 'bg-slate-50 hover:bg-sky-50 border-slate-200 hover:border-sky-300'
                            }`}
                          >
                            <span
                              className="text-[9px] font-bold leading-none mb-0.5 truncate max-w-[48px]"
                              style={{ color: isPicked ? '#ffffff' : dep.typeColor }}
                            >
                              {dep.destShort ? `${dep.typeShort}·${dep.destShort}` : dep.typeShort}
                            </span>
                            <span
                              className={`text-xs font-mono-num font-bold leading-none ${
                                isPicked ? 'text-white' : 'text-slate-900'
                              }`}
                            >
                              {dep.minute}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}

              {/* Legends */}
              {(legends.types.length > 0 || legends.destinations.length > 0) && (
                <div className="bg-white border border-slate-200 rounded-xl p-3 text-[11px] space-y-2 mt-2">
                  {legends.types.length > 0 && (
                    <div>
                      <span className="font-bold text-slate-500 mr-1.5">【車種】</span>
                      <span className="inline-flex flex-wrap gap-1.5">
                        {legends.types.map((t, i) => (
                          <span
                            key={`${t.shortName}-${i}`}
                            className="font-semibold"
                            style={{ color: t.color }}
                          >
                            {t.shortName === '無印' ? '普' : t.shortName}:{t.fullNameZh}
                          </span>
                        ))}
                      </span>
                    </div>
                  )}
                  {legends.destinations.length > 0 && (
                    <div>
                      <span className="font-bold text-slate-500 mr-1.5">【終點】</span>
                      <span className="inline-flex flex-wrap gap-1.5 text-slate-700">
                        {legends.destinations.map((d, i) => (
                          <span key={`${d.shortName}-${i}`}>
                            {d.shortName === '無印' ? d.fullNameZh.slice(0, 1) : d.shortName}:
                            {d.fullNameZh}
                          </span>
                        ))}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2 pt-1">
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="w-3.5 h-3.5" />
                  資料來源：{station.operatorNameZh}官方時刻表
                </span>
                <a
                  href={officialUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sky-600 hover:underline font-semibold"
                >
                  官網時刻表 <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    );
}
