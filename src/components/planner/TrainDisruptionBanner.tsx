import { AlertTriangle, ExternalLink } from 'lucide-react';
import type { TrainOperationStatus } from '../../types';

interface TrainDisruptionBannerProps {
  status: TrainOperationStatus | null;
  onPreferBus: () => void;
}

export function TrainDisruptionBanner({ status, onPreferBus }: TrainDisruptionBannerProps) {
  if (!status || status.hasDisruption !== true) return null;

  return (
    <div className="rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-rose-50 px-3 py-2.5 text-xs space-y-1.5 shadow-xs">
      <div className="flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-bold text-rose-900">JR 北海道運行異動：{status.statusZh}</div>
          {status.summaryJa && (
            <p className="text-[11px] text-amber-950/90 leading-snug line-clamp-2">
              {status.summaryJa}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-6">
        <button
          type="button"
          onClick={onPreferBus}
          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition cursor-pointer"
        >
          優先改搭公車／市電
        </button>
        <a
          href={status.officialUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 text-[11px] font-bold text-rose-800 hover:underline"
        >
          官方情報 ↗
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
