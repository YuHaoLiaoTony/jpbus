import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  TrainFront,
} from 'lucide-react';
import type { TrainDirectSearchResponse } from '../../types';
import { formatDurationZh } from './trainHelpers';

interface TrainDirectViewProps {
  directSearch: TrainDirectSearchResponse;
  loadingDetail: boolean;
  onSelectStation: (stationId: string, dirIdx?: number) => void;
  onSearchDirect: (fromId: string, toId: string) => void;
  onClearDirect: () => void;
}

export function TrainDirectView({
  directSearch,
  loadingDetail,
  onSelectStation,
  onSearchDirect,
  onClearDirect,
}: TrainDirectViewProps) {
  const [trainCategoryFilter, setTrainCategoryFilter] = useState<string>('all');
  const [onlyUpcoming, setOnlyUpcoming] = useState<boolean>(false);
  const [expandedTrainKey, setExpandedTrainKey] = useState<string | null>(null);

  const filteredDirectTrains = useMemo(() => {
    return directSearch.trains.filter((t) => {
      if (onlyUpcoming && !t.isUpcoming && !t.isRunning) return false;
      if (trainCategoryFilter === 'express') {
        return t.category === 'express' || t.category === 'shinkansen';
      }
      if (trainCategoryFilter === 'rapid') return t.category === 'rapid';
      if (trainCategoryFilter === 'local') return t.category === 'local';
      return true;
    });
  }, [directSearch, onlyUpcoming, trainCategoryFilter]);

    const { from, to, fareInfo, totalTrains, runningCount, dateFallback } = directSearch;

    return (
      <div className="flex flex-col h-full">
        <div className="p-3.5 border-b border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-2 mb-2">
            <button
              onClick={onClearDirect}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              重新選擇起迄站
            </button>
            <button
              onClick={() => {
                setExpandedTrainKey(null);
                onSearchDirect(to.stationId, from.stationId);
              }}
              disabled={loadingDetail}
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 px-2.5 py-1 rounded-lg transition cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              返程對調
            </button>
          </div>

          <div className="flex items-center gap-2 bg-slate-900 text-white rounded-xl px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] text-slate-400">出發站</div>
              <div className="text-sm font-bold truncate">
                {from.stationCode && (
                  <span className="font-mono-num text-sky-300 mr-1">{from.stationCode}</span>
                )}
                {from.nameZh}
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0 flex-1 text-right">
              <div className="text-[10px] text-slate-400">抵達站</div>
              <div className="text-sm font-bold truncate">
                {to.stationCode && (
                  <span className="font-mono-num text-emerald-300 mr-1">{to.stationCode}</span>
                )}
                {to.nameZh}
              </div>
            </div>
          </div>

          {/* Official JR Hokkaido Fare & Distance Banner */}
          {fareInfo && fareInfo.baseFare !== null && (
            <div className="mt-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-emerald-900">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold">
                  普通／快速{' '}
                  <span className="font-mono-num text-emerald-700 text-xs">
                    ¥{fareInfo.baseFare.toLocaleString()}
                  </span>
                </span>
                {fareInfo.expressFee ? (
                  <span className="font-bold">
                    · 特急指定席{' '}
                    <span className="font-mono-num text-rose-700 text-xs">
                      ¥{(fareInfo.baseFare + fareInfo.expressFee).toLocaleString()}
                    </span>
                  </span>
                ) : null}
                {fareInfo.rapidReservedFee ? (
                  <span className="font-semibold text-sky-800">
                    · u-seat +¥{fareInfo.rapidReservedFee.toLocaleString()}
                  </span>
                ) : null}
              </div>
              {fareInfo.distanceKm && (
                <span className="font-mono-num text-[10px] text-emerald-700/80">
                  {fareInfo.distanceKm} km
                </span>
              )}
            </div>
          )}

          {/* Filter Strip */}
          <div className="mt-2.5 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              {[
                { id: 'all', label: '全部' },
                { id: 'express', label: '特急/新幹線' },
                { id: 'rapid', label: '快速' },
                { id: 'local', label: '普通' },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setTrainCategoryFilter(f.id)}
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-md transition cursor-pointer ${
                    trainCategoryFilter === f.id
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUpcoming}
                onChange={(e) => setOnlyUpcoming(e.target.checked)}
                className="rounded accent-sky-600"
              />
              只看未發車
            </label>
          </div>

          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-sky-600" />
              直達共 {totalTrains} 班 · 行駛中 {runningCount} 班
            </span>
            {dateFallback && (
              <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">標準時刻表</span>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {loadingDetail ? (
            <div className="text-center py-12 text-slate-400 text-sm">查詢區間直達班次中...</div>
          ) : filteredDirectTrains.length === 0 ? (
            <div className="text-center py-12 text-slate-400 space-y-1.5 px-4">
              <TrainFront className="w-8 h-8 mx-auto opacity-40" />
              <div className="text-sm font-semibold text-slate-700">
                {directSearch.transferHintZh
                  ? '此區間需轉乘'
                  : '此區間無直達班次（或無符合篩選條件）'}
              </div>
              <div className="text-xs text-slate-600">
                {directSearch.transferHintZh ||
                  '若跨不同支線需於主要樞紐站（如札幌、大通、新函館北斗、旭川、南千歲）轉乘'}
              </div>
            </div>
          ) : (
            filteredDirectTrains.map((tr, idx) => {
              const key = `direct-${tr.trainNo}-${tr.depTime}-${idx}`;
              const expanded = expandedTrainKey === key;
              return (
                <div
                  key={key}
                  className={`bg-white border rounded-xl overflow-hidden transition shadow-2xs ${
                    tr.isRunning
                      ? 'border-emerald-300 ring-1 ring-emerald-100'
                      : 'border-slate-200'
                  }`}
                >
                  <button
                    onClick={() => setExpandedTrainKey(expanded ? null : key)}
                    className="w-full text-left p-3 hover:bg-slate-50/80 transition cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span
                          className="text-[11px] font-bold px-2 py-0.5 rounded-md text-white shrink-0"
                          style={{ backgroundColor: tr.color }}
                        >
                          {tr.trainNameZh}
                        </span>
                        {tr.trainNo && (
                          <span className="text-[10px] font-mono-num font-bold bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded">
                            {tr.trainNo}
                          </span>
                        )}
                        {tr.fare && (
                          <span
                            className={`text-[11px] font-mono-num font-bold px-1.5 py-0.2 rounded ${
                              tr.fare.surcharge > 0
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                            title={tr.fare.labelZh}
                          >
                            ¥{tr.fare.totalFare.toLocaleString()}
                          </span>
                        )}
                        {tr.seatBadges.map((b) => (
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
                        {tr.platformNo && (
                          <span className="text-[10px] font-bold bg-slate-900 text-white px-1.5 py-0.2 rounded">
                            {tr.platformStationZh} {tr.platformNo}番線
                          </span>
                        )}
                      </div>
                      <div className="text-slate-400 shrink-0">
                        {expanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </div>
                    </div>

                    {/* Clear departure -> duration -> arrival timeline */}
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div>
                          <div className="font-mono-num text-lg font-black text-slate-900 leading-none">
                            {tr.depTime}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">{from.nameZh}</div>
                        </div>
                        <div className="flex flex-col items-center px-1">
                          <span className="text-[10px] font-bold text-sky-700">
                            {formatDurationZh(tr.durationMin)}
                          </span>
                          <div className="w-12 h-0.5 bg-slate-300 my-0.5 relative">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 absolute right-0 -top-0.5" />
                          </div>
                          <span className="text-[9px] text-slate-400">{tr.stopCount} 站</span>
                        </div>
                        <div>
                          <div className="font-mono-num text-lg font-black text-slate-900 leading-none">
                            {tr.arrTime}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">{to.nameZh}</div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        {tr.isRunning ? (
                          <span className="inline-block text-[11px] font-bold bg-emerald-600 text-white px-2 py-0.5 rounded-lg">
                            ● 運行中
                          </span>
                        ) : tr.etaMinutes !== null && tr.etaMinutes <= 240 ? (
                          <span className="inline-block text-[11px] font-mono-num font-bold bg-sky-100 text-sky-800 px-2 py-0.5 rounded-lg">
                            {tr.etaMinutes <= 1 ? '即將發車' : `${tr.etaMinutes}分後`}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">往 {tr.destinationZh}</span>
                        )}
                      </div>
                    </div>

                    {tr.fare && (tr.fare.surcharge > 0 || tr.fare.optionalReservedFee) && (
                      <div className="mt-1.5 text-[10px] font-medium text-slate-500">
                        票價明細：{tr.fare.labelZh}
                      </div>
                    )}

                    {tr.operatingNote && (
                      <div className="mt-1 text-[10px] text-amber-700 truncate">
                        ※ {tr.operatingNote}
                      </div>
                    )}
                  </button>

                  {expanded && (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-3 py-2.5 space-y-1">
                      <div className="text-[10px] font-bold text-slate-400 mb-1">
                        區間停靠站（點站名可查該站完整時刻表）
                      </div>
                      {tr.stops.map((st, sIdx) => (
                        <div
                          key={`${st.nameJa}-${sIdx}`}
                          className="flex items-center justify-between gap-2 text-xs py-0.5"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: tr.color }}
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
                            {st.minutesFromDep !== undefined &&
                              st.minutesFromDep !== null &&
                              st.minutesFromDep > 0 && (
                                <span className="text-[10px] text-slate-400 shrink-0">
                                  +{formatDurationZh(st.minutesFromDep)}
                                </span>
                              )}
                          </div>
                          <div className="font-mono-num text-slate-700 shrink-0 flex items-center gap-1.5">
                            {st.arrTime && st.depTime && st.arrTime !== st.depTime ? (
                              <>
                                <span className="text-slate-400">{st.arrTime}着</span>
                                <span className="font-bold text-slate-900">{st.depTime}発</span>
                              </>
                            ) : (
                              <span className="font-bold text-slate-900">
                                {st.displayTime}
                                {sIdx === tr.stops.length - 1 ? '着' : '発'}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
}
