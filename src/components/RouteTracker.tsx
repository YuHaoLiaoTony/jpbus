import { ArrowLeft, Bus, Clock, ExternalLink, MapPin, Phone, Star } from 'lucide-react';
import type { DisplayLang, RouteLiveDetail } from '../types';
import { formatEtaBadge, formatName } from '../utils/i18n';

interface RouteTrackerProps {
  detail: RouteLiveDetail;
  directionIdx: number;
  lang: DisplayLang;
  isFavorite: boolean;
  onChangeDirection: (idx: number) => void;
  onBack: () => void;
  onToggleFavorite: () => void;
  onSelectStop: (stopUid: string) => void;
  onFocusCoords: (lat: number, lon: number, zoom?: number) => void;
}

export function RouteTracker({
  detail,
  directionIdx,
  lang,
  isFavorite,
  onChangeDirection,
  onBack,
  onToggleFavorite,
  onSelectStop,
  onFocusCoords,
}: RouteTrackerProps) {
  const { route, directions, calendarFallback } = detail;
  const routeTitle = formatName(lang, route.longNameZh, route.longNameJa, route.longNameEn);
  const currentDir = directions[directionIdx] || directions[0];

  return (
    <div className="flex flex-col h-full">
      {/* Sticky Route Header */}
      <div className="p-3.5 border-b border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-2 mb-2">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回列表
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
            {isFavorite ? '已收藏' : '收藏路線'}
          </button>
        </div>

        <div className="flex items-start gap-2.5">
          <div
            className="w-2 self-stretch rounded-full shrink-0"
            style={{ backgroundColor: route.color }}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className="text-[11px] font-bold px-2 py-0.5 rounded-md text-white"
                style={{ backgroundColor: route.color }}
              >
                {route.operatorNameZh}
              </span>
              {route.shortName && (
                <span className="text-xs font-mono-num font-bold bg-slate-900 text-white px-1.5 py-0.5 rounded">
                  {route.shortName}
                </span>
              )}
            </div>
            <h2 className="text-base font-bold text-slate-900 leading-snug mt-1">
              {routeTitle.primary}
            </h2>
            {routeTitle.secondary && (
              <p className="text-xs text-slate-500 mt-0.5">{routeTitle.secondary}</p>
            )}
          </div>
        </div>

        {/* Direction Tabs */}
        {directions.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-1.5">
            {directions.map((d, idx) => {
              const active = idx === directionIdx;
              return (
                <button
                  key={d.key}
                  onClick={() => onChangeDirection(idx)}
                  className={`text-left px-2.5 py-2 rounded-xl border transition cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-semibold opacity-75">
                      {idx === 0 ? '去程方向' : idx === 1 ? '返程方向' : `方向 ${idx + 1}`}
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                        d.activeBusCount > 0
                          ? active
                            ? 'bg-emerald-500 text-white'
                            : 'bg-emerald-100 text-emerald-800'
                          : active
                            ? 'bg-slate-700 text-slate-300'
                            : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      <Bus className="w-2.5 h-2.5" />
                      {d.activeBusCount}
                    </span>
                  </div>
                  <div className="text-xs font-bold truncate mt-0.5">{d.labelZh}</div>
                </button>
              );
            })}
          </div>
        )}

        {/* Meta strip */}
        <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500">
          {detail.liveSourceLabel ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              {detail.liveSourceLabel}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-sky-600" />
              時刻表即時推算 · 今日共 {currentDir?.tripCountToday ?? 0} 班
            </span>
          )}
          {calendarFallback && (
            <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded font-medium">
              依星期時刻表
            </span>
          )}
        </div>
      </div>

      {/* Live Stop-by-Stop Timeline */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-0.5">
        {!currentDir || currentDir.stops.length === 0 ? (
          <div className="text-center py-12 text-slate-400 text-sm">此路線目前無站序資料</div>
        ) : (
          currentDir.stops.map((s, idx) => {
            const stopName = formatName(lang, s.nameZh, s.nameJa, s.nameEn);
            const isFirst = idx === 0;
            const isLast = idx === currentDir.stops.length - 1;
            const eta = s.nextArrival ? formatEtaBadge(s.nextArrival.etaMinutes) : null;
            const hasBus = s.approachingBuses.length > 0;

            return (
              <div key={`${s.stopUid}-${s.sequence}`} className="relative">
                {/* Live Approaching Bus Indicator Card */}
                {hasBus && (
                  <div className="ml-6 mb-1.5 space-y-1">
                    {s.approachingBuses.map((bus) => (
                      <button
                        key={bus.id}
                        onClick={() => onFocusCoords(bus.lat, bus.lon, 15)}
                        className="w-full flex items-center justify-between gap-2 bg-emerald-600 text-white px-2.5 py-1.5 rounded-lg shadow-sm hover:bg-emerald-700 transition text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Bus className="w-3.5 h-3.5 shrink-0 animate-bounce" />
                          <span className="text-xs font-bold truncate">
                            {bus.statusZh} · 往 {bus.headsignZh}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono-num font-bold bg-white/20 px-1.5 py-0.5 rounded shrink-0">
                          {bus.etaMinutes <= 1 ? '進站中' : `約 ${bus.etaMinutes} 分`}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-stretch gap-2.5 group">
                  {/* Vertical transit spine */}
                  <div className="w-5 flex flex-col items-center shrink-0">
                    <div
                      className={`w-0.5 flex-1 ${isFirst ? 'bg-transparent' : ''}`}
                      style={{ backgroundColor: isFirst ? 'transparent' : route.color }}
                    />
                    <div
                      className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 z-10 ${
                        hasBus
                          ? 'bg-emerald-500 border-white ring-2 ring-emerald-300'
                          : isFirst || isLast
                            ? 'bg-slate-900 border-white ring-2 ring-slate-300'
                            : 'bg-white'
                      }`}
                      style={
                        !hasBus && !isFirst && !isLast ? { borderColor: route.color } : undefined
                      }
                    />
                    <div
                      className={`w-0.5 flex-1 ${isLast ? 'bg-transparent' : ''}`}
                      style={{ backgroundColor: isLast ? 'transparent' : route.color }}
                    />
                  </div>

                  {/* Stop Row Card */}
                  <div
                    onClick={() => {
                      if (
                        s.stopUid.startsWith('hakobus:stop:') &&
                        !/^hakobus:stop:\d+/.test(s.stopUid)
                      ) {
                        onFocusCoords(s.lat, s.lon, 15);
                      } else {
                        onSelectStop(s.stopUid);
                      }
                    }}
                    className="flex-1 flex items-center justify-between gap-2 py-2 px-2.5 rounded-xl hover:bg-sky-50/80 border border-transparent hover:border-sky-200 transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono-num text-slate-400">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {stopName.primary}
                        </span>
                        {s.platformCode && (
                          <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded shrink-0">
                            {s.platformCode}番
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        {stopName.secondary && (
                          <span className="text-[11px] text-slate-400 truncate">
                            {stopName.secondary}
                          </span>
                        )}
                        {s.fareFromOrigin !== null && (
                          <span className="text-[10px] font-mono-num font-semibold text-slate-500 bg-slate-100 px-1.5 rounded">
                            ¥{s.fareFromOrigin}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Next Arrival Pill */}
                    <div className="shrink-0 text-right">
                      {eta && s.nextArrival ? (
                        <div>
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-lg font-mono-num ${
                              eta.tone === 'arriving'
                                ? 'bg-rose-600 text-white'
                                : eta.tone === 'soon'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-sky-100 text-sky-800'
                            }`}
                          >
                            {s.nextArrival.isRealtimeAdjusted && (
                              <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                            )}
                            {eta.label}
                          </span>
                          <div className="text-[10px] font-mono-num text-slate-400 mt-0.5">
                            {s.nextArrival.arrivalTime}
                            {s.nextArrival.stopsAway !== undefined &&
                              s.nextArrival.stopsAway > 0 &&
                              ` · 距${s.nextArrival.stopsAway}站`}
                            {s.nextArrival.isRealtimeAdjusted &&
                              s.nextArrival.delaySec !== null &&
                              s.nextArrival.delaySec !== undefined &&
                              Math.abs(Math.round(s.nextArrival.delaySec / 60)) >= 1 && (
                                <span className="ml-1 text-amber-600 font-bold">
                                  {s.nextArrival.delaySec > 0
                                    ? `+${Math.round(s.nextArrival.delaySec / 60)}分`
                                    : `${Math.round(s.nextArrival.delaySec / 60)}分`}
                                </span>
                              )}
                          </div>
                        </div>
                      ) : /^hakobus:stop:\d+/.test(s.stopUid) ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 bg-sky-50 px-2 py-1 rounded-lg">
                          查到站預估 →
                        </span>
                      ) : s.externalTimetableUrl ? (
                        <a
                          href={s.externalTimetableUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 px-2 py-1 rounded-lg transition"
                        >
                          時刻表 <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-400">末班已過</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* Operator Footer Info */}
        {(route.operatorUrl || route.operatorPhone) && (
          <div className="mt-4 pt-3 border-t border-slate-200 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2 px-1">
            {route.operatorPhone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3 h-3" /> {route.operatorPhone}
              </span>
            )}
            {route.operatorUrl && (
              <a
                href={route.operatorUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sky-600 hover:underline font-medium"
              >
                業者官網 <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
