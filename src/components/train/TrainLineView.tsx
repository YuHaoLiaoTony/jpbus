import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
} from 'lucide-react';
import { getTrainFareApi } from '../../api';
import type { TimeSimConfig, TrainFareInfo, TrainLineTimetableResponse } from '../../types';
import { formatDurationZh, formatFareForCategory } from './trainHelpers';

interface TrainLineViewProps {
  regionId?: string;
  selectedLine: TrainLineTimetableResponse;
  timeSim: TimeSimConfig;
  loadingDetail: boolean;
  onSelectStation: (stationId: string, dirIdx?: number) => void;
  onSelectLine: (lineId: string, direction?: 'down' | 'up') => void;
  onClearLine: () => void;
}

export function TrainLineView({
  regionId = 'hokkaido',
  selectedLine,
  timeSim,
  loadingDetail,
  onSelectStation,
  onSelectLine,
  onClearLine,
}: TrainLineViewProps) {
  const [trainCategoryFilter, setTrainCategoryFilter] = useState<string>('all');
  const [onlyUpcoming, setOnlyUpcoming] = useState<boolean>(false);
  const [expandedTrainKey, setExpandedTrainKey] = useState<string | null>(null);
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

  const filteredLineTrains = useMemo(() => {
    return selectedLine.trains.filter((t) => {
      if (onlyUpcoming && !t.isUpcoming && !t.isRunning) return false;
      if (trainCategoryFilter === 'express') {
        return t.category === 'express' || t.category === 'shinkansen';
      }
      if (trainCategoryFilter === 'rapid') return t.category === 'rapid';
      if (trainCategoryFilter === 'local') return t.category === 'local';
      return true;
    });
  }, [selectedLine, onlyUpcoming, trainCategoryFilter]);

    const { line, direction, totalTrains, runningCount, officialUrl, dateFallback } = selectedLine;

    return (
      <div className="flex flex-col h-full">
        <div className="p-3.5 border-b border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-2 mb-2">
            <button
              onClick={onClearLine}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              返回路線列表
            </button>
            <a
              href={officialUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 px-2.5 py-1 rounded-lg transition"
            >
              官網時刻表 <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className="text-[11px] font-bold px-2 py-0.5 rounded-md text-white"
              style={{ backgroundColor: line.color }}
            >
              {line.categoryLabelZh}
            </span>
            <span className="text-[11px] text-slate-500 font-medium">{line.operatorNameZh}</span>
          </div>
          <h2 className="text-base font-bold text-slate-900 leading-snug mt-1">{line.nameZh}</h2>

          {/* Down / Up Direction Switcher */}
          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            {(['down', 'up'] as const).map((dir) => {
              const active = direction === dir;
              const label = dir === 'down' ? line.downLabelZh : line.upLabelZh;
              return (
                <button
                  key={dir}
                  onClick={() => {
                    setExpandedTrainKey(null);
                    onSelectLine(line.id, dir);
                  }}
                  disabled={loadingDetail}
                  className={`text-left px-2.5 py-2 rounded-xl border transition cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="text-[10px] font-semibold opacity-75">
                    {dir === 'down' ? '下り方向' : '上り方向'}
                  </div>
                  <div className="text-xs font-bold truncate mt-0.5">{label}</div>
                </button>
              );
            })}
          </div>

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
              今日共 {totalTrains} 班 · 地圖即時行駛中 {runningCount} 班
            </span>
            {dateFallback && (
              <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">標準時刻表</span>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {loadingDetail ? (
            <div className="text-center py-12 text-slate-400 text-sm">載入路線時刻表中...</div>
          ) : filteredLineTrains.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-sm">無符合篩選條件的班次</div>
          ) : (
            filteredLineTrains.map((tr, idx) => {
              const key = `${tr.trainNo}-${tr.firstDepTime}-${idx}`;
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
                          <span className="text-[10px] font-mono-num text-slate-400">
                            {tr.trainNo}
                          </span>
                        )}
                        {tr.seatBadges?.map((b) => (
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
                            {tr.platformStationZh || '札幌'} {tr.platformNo}番線
                          </span>
                        )}
                        {tr.isRunning && (
                          <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded-full">
                            ● 運行中
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-slate-400 shrink-0">
                        {tr.durationMin && (
                          <span className="text-[11px] font-medium text-slate-500">
                            {formatDurationZh(tr.durationMin)}
                          </span>
                        )}
                        {expanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900 min-w-0">
                        <span className="font-mono-num text-base">{tr.firstDepTime}</span>
                        <span className="text-xs font-medium text-slate-600 truncate">
                          {tr.stops[0]?.nameZh}
                        </span>
                        <span className="text-slate-300">→</span>
                        <span className="font-mono-num text-base">{tr.lastArrTime}</span>
                        <span className="text-xs font-medium text-slate-600 truncate">
                          {tr.stops[tr.stops.length - 1]?.nameZh}
                        </span>
                      </div>
                      {tr.etaMinutes !== null && !tr.isRunning && tr.etaMinutes <= 180 && (
                        <span className="text-[10px] font-mono-num font-bold bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded shrink-0">
                          {tr.etaMinutes <= 1 ? '即將發車' : `${tr.etaMinutes}分後`}
                        </span>
                      )}
                    </div>

                    {tr.operatingNote && (
                      <div className="mt-1 text-[10px] text-amber-700 truncate">
                        ※ {tr.operatingNote}
                      </div>
                    )}
                  </button>

                  {expanded && (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-3 py-2.5 space-y-1.5">
                      {(() => {
                        const firstJa = tr.stops[0]?.nameJa || '';
                        const lastJa = tr.stops[tr.stops.length - 1]?.nameJa || '';
                        const fKey = `${firstJa}|${lastJa}`;
                        const fData = fareMap[fKey];
                        return (
                          <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs">
                            <span className="font-semibold text-slate-600 truncate">
                              {tr.stops[0]?.nameZh} ➔ {tr.stops[tr.stops.length - 1]?.nameZh} 票價
                            </span>
                            {fData && fData !== 'loading' && fData !== 'error' ? (
                              <span className="font-mono-num font-bold text-emerald-700 text-right shrink-0">
                                {formatFareForCategory(fData, tr.category, tr.seatBadges)}
                              </span>
                            ) : (
                              <button
                                onClick={() => ensureFare(firstJa, lastJa)}
                                className="text-[11px] font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 px-2 py-0.5 rounded-md cursor-pointer shrink-0"
                              >
                                {fData === 'loading' ? '查詢中...' : '查官方票價'}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                      <div className="text-[10px] font-bold text-slate-400">
                        停靠站與時刻（點選車站可查看該站完整發車時刻表）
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
