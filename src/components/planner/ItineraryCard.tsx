import {
  Bus,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Footprints,
  TrainFront,
} from 'lucide-react';
import type { TripItinerary } from '../../types';
import { formatDurationZh, modeLabelZh } from './plannerHelpers';

interface ItineraryCardProps {
  itinerary: TripItinerary;
  isSelected: boolean;
  expandedStopsLegKey: string | null;
  onSelect: () => void;
  onToggleStopsLeg: (legKey: string) => void;
  onOpenTrainStation: (stationId: string) => void;
  onOpenStop: (stopUid: string) => void;
}

export function ItineraryCard({
  itinerary: it,
  isSelected,
  expandedStopsLegKey,
  onSelect,
  onToggleStopsLeg,
  onOpenTrainStation,
  onOpenStop,
}: ItineraryCardProps) {
  return (
                      <div
                        
                        className={`bg-white rounded-2xl border overflow-hidden transition shadow-2xs ${
                          isSelected
                            ? 'border-sky-500 ring-2 ring-sky-100'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {/* Itinerary Card Summary Header */}
                        <button
                          onClick={() => onSelect()}
                          className="w-full text-left p-3 hover:bg-slate-50/70 transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono-num text-base font-black text-slate-900">
                                {it.depTime} → {it.arrTime}
                              </span>
                              {it.badges.map((b) => (
                                <span
                                  key={b}
                                  className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md ${
                                    b === '最快'
                                      ? 'bg-sky-600 text-white'
                                      : b === '最省票價'
                                        ? 'bg-emerald-600 text-white'
                                        : b === '最少步行'
                                          ? 'bg-teal-600 text-white'
                                          : b === '全程公車'
                                            ? 'bg-indigo-600 text-white'
                                            : b === '下班車'
                                              ? 'bg-amber-600 text-white'
                                              : 'bg-slate-800 text-white'
                                  }`}
                                >
                                  {b}
                                </span>
                              ))}
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-sm font-black text-sky-700">
                                {formatDurationZh(it.totalDurationMin)}
                              </div>
                            </div>
                          </div>

                          {/* Quick stats strip */}
                          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                            <div className="flex items-center gap-2">
                              <span>
                                {it.modes.length === 1 && it.modes[0] === 'walk'
                                  ? '全程步行'
                                  : it.transfers === 0
                                    ? '直達免轉乘'
                                    : `轉乘 ${it.transfers} 次`}
                              </span>
                              <span>·</span>
                              <span>步行 {it.totalWalkMin} 分</span>
                            </div>
                            <div className="font-mono-num font-bold text-emerald-700">
                              {it.totalFareYen !== null
                                ? `${it.isEstimatedFare ? '約 ' : ''}¥${it.totalFareYen.toLocaleString()}`
                                : '票價依路段計'}
                            </div>
                          </div>

                          {/* Multi-modal Leg Chips Strip */}
                          <div className="mt-2 flex items-center gap-1 flex-wrap">
                            {it.legs.map((leg, lIdx) => (
                              <span key={lIdx} className="inline-flex items-center gap-1">
                                {lIdx > 0 && <span className="text-slate-300 text-[10px]">›</span>}
                                {leg.mode === 'walk' ? (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-md">
                                    <Footprints className="w-2.5 h-2.5" />
                                    {leg.durationMin}分
                                  </span>
                                ) : (
                                  <span
                                    className="inline-flex items-center gap-1 text-[10px] font-bold text-white px-1.5 py-0.5 rounded-md max-w-[155px] truncate"
                                    style={{ backgroundColor: leg.color }}
                                  >
                                    {leg.mode === 'bus' ? (
                                      <Bus className="w-2.5 h-2.5 shrink-0" />
                                    ) : (
                                      <TrainFront className="w-2.5 h-2.5 shrink-0" />
                                    )}
                                    <span className="truncate">{leg.routeNameZh}</span>
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                        </button>

                        {/* Expanded Step-by-Step Timeline for Selected Itinerary */}
                        {isSelected && (
                          <div className="border-t border-slate-100 bg-slate-50/70 p-3 space-y-2.5">
                            {it.legs.map((leg, lIdx) => {
                              const legKey = `${it.id}-leg-${lIdx}`;
                              const stopsExpanded = expandedStopsLegKey === legKey;
                              return (
                                <div
                                  key={legKey}
                                  className="bg-white border border-slate-200 rounded-xl p-2.5 space-y-1.5"
                                >
                                  {leg.mode === 'walk' ? (
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                                          <Footprints className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                          <span className="truncate">{leg.routeNameZh}</span>
                                        </div>
                                        <div className="text-[11px] text-slate-500 mt-0.5">
                                          約 {leg.durationMin} 分鐘（約 {leg.distanceM} 公尺）
                                        </div>
                                      </div>
                                      {leg.googleMapsWalkUrl && (
                                        <a
                                          href={leg.googleMapsWalkUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 px-2 py-1 rounded-lg shrink-0"
                                        >
                                          步行導航 <ExternalLink className="w-2.5 h-2.5" />
                                        </a>
                                      )}
                                    </div>
                                  ) : (
                                    <>
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                          <span
                                            className="text-[10px] font-bold text-white px-1.5 py-0.5 rounded-md shrink-0"
                                            style={{ backgroundColor: leg.color }}
                                          >
                                            {modeLabelZh(leg.mode)}
                                          </span>
                                          <span className="text-xs font-bold text-slate-900 truncate">
                                            {leg.routeNameZh}
                                          </span>
                                          {leg.trainNo && (
                                            <span className="text-[10px] font-mono-num bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded">
                                              {leg.trainNo}
                                            </span>
                                          )}
                                        </div>
                                        {leg.fareNoteZh && (
                                          <span className="text-[10px] font-mono-num font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded shrink-0">
                                            {leg.fareNoteZh}
                                          </span>
                                        )}
                                      </div>

                                      <div className="text-[11px] text-slate-500">
                                        {leg.operatorNameZh}
                                        {leg.headsign ? ` · 往 ${leg.headsign}` : ''}
                                        {leg.platformNo ? ` · ${leg.platformNo}番線` : ''}
                                      </div>

                                      {/* Board -> Alight */}
                                      <div className="pt-1 space-y-1 text-xs">
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="font-mono-num font-bold text-slate-900">
                                              {leg.depTime}
                                            </span>
                                            {leg.from.stationId ? (
                                              <button
                                                onClick={() => onOpenTrainStation(leg.from.stationId!)}
                                                className="font-bold text-slate-800 hover:text-sky-700 hover:underline truncate cursor-pointer"
                                              >
                                                {leg.from.nameZh}
                                              </button>
                                            ) : leg.from.stopUid ? (
                                              <button
                                                onClick={() => onOpenStop(leg.from.stopUid!)}
                                                className="font-bold text-slate-800 hover:text-sky-700 hover:underline truncate cursor-pointer"
                                              >
                                                {leg.from.nameZh}
                                              </button>
                                            ) : (
                                              <span className="font-bold text-slate-800 truncate">
                                                {leg.from.nameZh}
                                              </span>
                                            )}
                                            <span className="text-[10px] text-slate-400">上車</span>
                                          </div>
                                        </div>

                                        {/* Intermediate stops toggle */}
                                        {leg.stops && leg.stops.length > 2 && (
                                          <div className="pl-3 border-l-2 border-slate-200 ml-1.5 py-0.5">
                                            <button
                                              onClick={() =>
                                                onToggleStopsLeg(legKey)
                                              }
                                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-sky-700 cursor-pointer"
                                            >
                                              搭 {leg.stopCount} 站（{formatDurationZh(leg.durationMin)}）
                                              {stopsExpanded ? (
                                                <ChevronUp className="w-3 h-3" />
                                              ) : (
                                                <ChevronDown className="w-3 h-3" />
                                              )}
                                            </button>
                                            {stopsExpanded && (
                                              <div className="mt-1 space-y-0.5">
                                                {leg.stops.slice(1, -1).map((st, sIdx) => (
                                                  <div
                                                    key={sIdx}
                                                    className="flex items-center justify-between text-[11px] text-slate-600 pr-1"
                                                  >
                                                    <span className="truncate">{st.nameZh}</span>
                                                    <span className="font-mono-num text-slate-400">
                                                      {st.time}
                                                    </span>
                                                  </div>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                        )}

                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="font-mono-num font-bold text-slate-900">
                                              {leg.arrTime}
                                            </span>
                                            {leg.to.stationId ? (
                                              <button
                                                onClick={() => onOpenTrainStation(leg.to.stationId!)}
                                                className="font-bold text-slate-800 hover:text-sky-700 hover:underline truncate cursor-pointer"
                                              >
                                                {leg.to.nameZh}
                                              </button>
                                            ) : leg.to.stopUid ? (
                                              <button
                                                onClick={() => onOpenStop(leg.to.stopUid!)}
                                                className="font-bold text-slate-800 hover:text-sky-700 hover:underline truncate cursor-pointer"
                                              >
                                                {leg.to.nameZh}
                                              </button>
                                            ) : (
                                              <span className="font-bold text-slate-800 truncate">
                                                {leg.to.nameZh}
                                              </span>
                                            )}
                                            <span className="text-[10px] text-slate-400">下車</span>
                                          </div>
                                          <span className="text-[10px] font-semibold text-sky-700 shrink-0">
                                            {formatDurationZh(leg.durationMin)}
                                          </span>
                                        </div>
                                      </div>
                                    </>
                                  )}
                                </div>
                              );
                            })}

                            {/* Full-trip Google Maps Handoff */}
                            <div className="flex items-center justify-end pt-0.5">
                              <a
                                href={it.googleMapsUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 hover:underline"
                              >
                                在 Google 地圖開啟完整導航 <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          </div>
                        )}
                      </div>
  );
}
