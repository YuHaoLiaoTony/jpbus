import { useEffect, useRef, useState } from 'react';
import { Check, Clock, ExternalLink, Info, Loader2, Share2 } from 'lucide-react';
import type { TripItinerary, TripPlanResponse } from '../../types';
import { ItineraryCard } from './ItineraryCard';

interface PlannerResultsViewProps {
  planError: string;
  loadingPlan: boolean;
  planResult: TripPlanResponse | null;
  selectedItinerary: TripItinerary | null;
  expandedStopsLegKey: string | null;
  onSelectItinerary: (it: TripItinerary) => void;
  onToggleStopsLeg: (legKey: string) => void;
  onOpenTrainStation: (stationId: string) => void;
  onOpenStop: (stopUid: string) => void;
  onSharePlan?: () => Promise<boolean> | boolean;
}

export function PlannerResultsView({
  planError,
  loadingPlan,
  planResult,
  selectedItinerary,
  expandedStopsLegKey,
  onSelectItinerary,
  onToggleStopsLeg,
  onOpenTrainStation,
  onOpenStop,
  onSharePlan,
}: PlannerResultsViewProps) {
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const handleShareClick = async () => {
    if (!onSharePlan) return;
    const ok = await onSharePlan();
    if (!ok) return;
    setCopied(true);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => {
      setCopied(false);
      copiedTimerRef.current = null;
    }, 2500);
  };

  return (
    <>
      {planError && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-xs font-medium">
          {planError}
        </div>
      )}

      {loadingPlan ? (
        <div className="text-center py-14 space-y-2 text-slate-500">
          <Loader2 className="w-7 h-7 animate-spin mx-auto text-sky-600" />
          <div className="text-sm font-bold text-slate-700">正在計算跨運具最佳轉乘...</div>
          <div className="text-[11px] text-slate-400">
            同時比對 JR 北海道、札幌地下鐵、市電、機場連絡巴士與全北海道 29 家公車時刻表
          </div>
        </div>
      ) : planResult ? (
        <div className="space-y-2.5">
          {/* Summary Header */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-500 px-0.5">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-sky-600 shrink-0" />
              出發基準 {planResult.jst.timeStr} JST · 直線距離 {planResult.directDistanceKm} km
            </span>
            <div className="inline-flex items-center gap-1.5">
              <span className="font-semibold text-slate-700">共 {planResult.count} 組建議方案</span>
              {onSharePlan && (
                <button
                  type="button"
                  onClick={handleShareClick}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold transition cursor-pointer ${
                    copied
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700'
                  }`}
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 shrink-0" />
                      <span>已複製連結 ✓</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-3 h-3 shrink-0" />
                      <span>分享行程</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {planResult.hakobusHintZh && (
            <div className="flex items-start gap-1.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-2.5 text-[11px] leading-relaxed">
              <Info className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
              <span>{planResult.hakobusHintZh}</span>
            </div>
          )}

          {planResult.itineraries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 text-center space-y-2">
              <div className="text-sm font-bold text-slate-800">此時段查無大眾運輸銜接方案</div>
              <div className="text-xs text-slate-500">
                可能為深夜收班時段或起迄點距離站牌較遠，可按右上角「JST 時刻預覽」切換白天時段，或改由 Google 地圖查看：
              </div>
              <a
                href={`https://www.google.com/maps/dir/?api=1&travelmode=transit&origin=${planResult.from.lat},${planResult.from.lon}&destination=${planResult.to.lat},${planResult.to.lon}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 px-3 py-1.5 rounded-lg"
              >
                在 Google 地圖查看路線 <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          ) : (
            planResult.itineraries.map((it, idx) => (
              <ItineraryCard
                key={`${it.id}-${idx}`}
                itinerary={it}
                isSelected={selectedItinerary?.id === it.id}
                expandedStopsLegKey={expandedStopsLegKey}
                onSelect={() => onSelectItinerary(it)}
                onToggleStopsLeg={onToggleStopsLeg}
                onOpenTrainStation={onOpenTrainStation}
                onOpenStop={onOpenStop}
              />
            ))
          )}
        </div>
      ) : null}
    </>
  );
}
