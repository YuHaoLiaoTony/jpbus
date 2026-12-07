import { useState } from 'react';
import { ArrowLeft, Bus, CalendarClock, ExternalLink, MapPin, Star } from 'lucide-react';
import type { DisplayLang, StopLiveArrivals } from '../types';
import { formatEtaBadge, formatName } from '../utils/i18n';

interface StopBoardProps {
  data: StopLiveArrivals;
  lang: DisplayLang;
  isFavorite: boolean;
  onBack: () => void;
  onToggleFavorite: () => void;
  onSelectStop: (stopUid: string) => void;
  onSelectRoute: (routeUid: string) => void;
  onFocusStop: () => void;
}

export function StopBoard({
  data,
  lang,
  isFavorite,
  onBack,
  onToggleFavorite,
  onSelectStop,
  onSelectRoute,
  onFocusStop,
}: StopBoardProps) {
  const [subTab, setSubTab] = useState<'live' | 'timetable'>('live');
  const { stop, siblings, upcoming, timetableByHour, calendarFallback, totalDeparturesToday } =
    data;
  const stopTitle = formatName(lang, stop.nameZh, stop.nameJa, stop.nameEn);
  const hours = Object.keys(timetableByHour).sort();

  return (
    <div className="flex flex-col h-full">
      {/* Stop Header */}
      <div className="p-3.5 border-b border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-2 mb-2">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回站牌
          </button>
          <div className="flex items-center gap-1.5">
            <button
              onClick={onFocusStop}
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 px-2.5 py-1 rounded-lg transition cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5" />
              地圖定位
            </button>
            <button
              onClick={onToggleFavorite}
              className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                isFavorite
                  ? 'bg-amber-50 border-amber-300 text-amber-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${isFavorite ? 'fill-amber-400 text-amber-500' : ''}`} />
              {isFavorite ? '已收藏' : '收藏'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className="text-[11px] font-bold px-2 py-0.5 rounded-md text-white"
            style={{ backgroundColor: stop.operatorColor }}
          >
            {stop.operatorNameZh}
          </span>
          {stop.platformCode && (
            <span className="text-[11px] font-bold bg-slate-900 text-white px-2 py-0.5 rounded-md">
              {stop.platformCode} 號乘車處 (のりば)
            </span>
          )}
          {stop.directionHint && (
            <span className="text-[11px] font-bold bg-sky-50 text-sky-800 border border-sky-200 px-2 py-0.5 rounded-md">
              {stop.directionHint}
            </span>
          )}
        </div>
        <h2 className="text-lg font-bold text-slate-900 mt-1">{stopTitle.primary}</h2>
        {stopTitle.secondary && (
          <p className="text-xs text-slate-500">{stopTitle.secondary}</p>
        )}

        {/* Sibling platforms switcher (e.g. Sapporo Station multiple poles) */}
        {siblings.length > 1 && (
          <div className="mt-2.5">
            <div className="text-[10px] font-bold text-slate-400 mb-1">同站其他月台 / 業者</div>
            <div className="flex flex-wrap gap-1">
              {siblings.map((sib) => {
                const active = sib.stopUid === stop.stopUid;
                return (
                  <button
                    key={sib.stopUid}
                    onClick={() => onSelectStop(sib.stopUid)}
                    className={`text-[11px] px-2 py-0.5 rounded-lg border font-medium transition cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-sky-50'
                    }`}
                  >
                    {sib.operatorNameZh.replace(/（.*）/, '')}
                    {sib.platformCode
                      ? ` ${sib.platformCode}番`
                      : sib.directionHint
                        ? ` · ${sib.directionHint}`
                        : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Sub-tabs: Live Board vs Full Timetable */}
        <div className="mt-3 grid grid-cols-2 bg-slate-100 p-1 rounded-xl">
          <button
            onClick={() => setSubTab('live')}
            className={`text-xs font-bold py-1.5 rounded-lg transition cursor-pointer ${
              subTab === 'live' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
            }`}
          >
            即時到站看板 ({upcoming.length})
          </button>
          <button
            onClick={() => setSubTab('timetable')}
            className={`text-xs font-bold py-1.5 rounded-lg transition cursor-pointer ${
              subTab === 'timetable' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
            }`}
          >
            全日時刻表 ({totalDeparturesToday})
          </button>
        </div>

        {calendarFallback && (
          <div className="mt-2 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
            註：此業者目前以對應星期之時刻表推算動態。
          </div>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3.5">
        {subTab === 'live' ? (
          upcoming.length === 0 ? (
            <div className="text-center py-12 text-slate-400">
              <Bus className="w-8 h-8 mx-auto mb-2 opacity-40" />
              <div className="text-sm font-medium">未來 4 小時內無班次</div>
              <div className="text-xs mt-1">可切換「全日時刻表」或使用上方時刻預覽功能</div>
            </div>
          ) : (
            <div className="space-y-2">
              {upcoming.map((item) => {
                const eta = formatEtaBadge(item.etaMinutes);
                const rTitle = formatName(lang, item.routeNameZh, item.routeNameJa);
                return (
                  <button
                    key={`${item.tripUid}-${item.departureTime}`}
                    onClick={() => {
                      if (item.routeUid && !item.routeUid.startsWith('hakobus:code:')) {
                        onSelectRoute(item.routeUid);
                      }
                    }}
                    className="w-full text-left bg-white hover:bg-sky-50/60 border border-slate-200 hover:border-sky-300 rounded-xl p-3 transition shadow-2xs flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.routeColor }}
                        />
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {rTitle.primary}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 truncate">
                        往 {item.headsignZh}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2 text-[11px] flex-wrap">
                        <span
                          className={`font-semibold px-1.5 py-0.2 rounded ${
                            item.isRealtimeAdjusted
                              ? 'bg-emerald-100 text-emerald-800'
                              : item.isRunning
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {item.statusZh}
                        </span>
                        <span className="font-mono-num text-slate-500">
                          {item.isRealtimeAdjusted ? '預估' : '預定'} {item.departureTime}
                          {item.isRealtimeAdjusted &&
                            item.scheduledTime &&
                            item.scheduledTime !== item.departureTime && (
                              <span className="text-slate-400 ml-1 line-through">
                                {item.scheduledTime}
                              </span>
                            )}
                        </span>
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
                );
              })}
            </div>
          )
        ) : (
          <div className="space-y-2">
            {hours.length === 0 ? (
              <div className="text-center py-10 text-slate-400 text-sm">今日無班次資料</div>
            ) : (
              hours.map((hr) => (
                <div
                  key={hr}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden flex"
                >
                  <div className="w-12 bg-slate-900 text-white font-mono-num font-bold text-sm flex items-center justify-center shrink-0">
                    {hr}
                  </div>
                  <div className="p-2 flex flex-wrap gap-1.5 flex-1">
                    {timetableByHour[hr].map((dep, idx) => (
                      <button
                        key={`${hr}-${dep.minute}-${idx}`}
                        onClick={() => onSelectRoute(dep.routeUid)}
                        title={`${dep.routeNameZh} 往 ${dep.headsignZh}`}
                        className="inline-flex items-center gap-1 text-xs font-mono-num font-bold px-2 py-1 rounded-lg bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-300 text-slate-800 transition cursor-pointer"
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: dep.color }}
                        />
                        {dep.minute}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
            <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2 pt-1">
              <span className="inline-flex items-center gap-1">
                <CalendarClock className="w-3.5 h-3.5" />
                點選任意班次分鐘可查看該路線完整動態
              </span>
              {data.externalTimetableUrl && (
                <a
                  href={data.externalTimetableUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sky-600 hover:underline font-semibold"
                >
                  官網時刻表 <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
