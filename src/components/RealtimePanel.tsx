import { Radio, RefreshCw, MapPin, Gauge, Clock } from 'lucide-react';
import type { RealtimeFeedSnapshot } from '../types';
import { formatDelay } from '../utils/i18n';

interface RealtimePanelProps {
  feeds: RealtimeFeedSnapshot[];
  loading: boolean;
  onRefresh: () => void;
  onFocusVehicle: (lat: number, lon: number) => void;
}

export function RealtimePanel({
  feeds,
  loading,
  onRefresh,
  onFocusVehicle,
}: RealtimePanelProps) {
  return (
    <div className="flex flex-col h-full">
      <div className="p-3.5 border-b border-slate-200 bg-gradient-to-br from-emerald-50 to-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" />
            </span>
            <h2 className="text-sm font-bold text-slate-900">北海道真實 GPS 即時動態</h2>
          </div>
          <button
            onClick={onRefresh}
            className="inline-flex items-center gap-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            更新
          </button>
        </div>
        <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
          直接解析日本巴士業者公開的 <strong>GTFS-RT Protocol Buffers (.pb)</strong>{' '}
          衛星定位與延誤資料（每 20 秒自動同步）。
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {feeds.length === 0 ? (
          <div className="text-center py-12 text-slate-400 text-sm">正在連線至 GTFS-RT 伺服器…</div>
        ) : (
          feeds.map((feed) => (
            <div
              key={feed.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs"
            >
              <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Radio className="w-4 h-4 text-emerald-600" />
                    {feed.nameZh}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{feed.sourceName}</div>
                </div>
                <button
                  onClick={() => onFocusVehicle(feed.center[0], feed.center[1])}
                  className="text-xs font-semibold text-emerald-700 bg-emerald-100 hover:bg-emerald-200 px-2.5 py-1 rounded-lg shrink-0 cursor-pointer"
                >
                  {feed.id === 'hakodate_tram' ? '飛往函館' : '飛往帶廣'}
                </button>
              </div>

              <div className="px-3 py-2 bg-white border-b border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  線上車輛：<strong className="text-emerald-700 font-mono-num">{feed.vehicleCount}</strong> 輛 ·
                  延誤更新：<strong className="font-mono-num">{feed.tripUpdateCount}</strong> 筆
                </span>
                {feed.headerTimestamp && (
                  <span className="inline-flex items-center gap-1 font-mono-num">
                    <Clock className="w-3 h-3" />
                    {new Date(feed.headerTimestamp).toLocaleTimeString('zh-TW', {
                      hour12: false,
                      timeZone: 'Asia/Tokyo',
                    })}{' '}
                    JST
                  </span>
                )}
              </div>

              {feed.error && (
                <div className="p-3 text-xs text-rose-700 bg-rose-50">連線錯誤：{feed.error}</div>
              )}

              <div className="divide-y divide-slate-100">
                {feed.vehicles.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    目前時段（日本時間）無運行中的 GPS 定位車輛。
                  </div>
                ) : (
                  feed.vehicles.map((v) => {
                    const delay = formatDelay(v.delaySec);
                    return (
                      <button
                        key={v.id}
                        onClick={() => onFocusVehicle(v.lat, v.lon)}
                        className="w-full text-left p-3 hover:bg-emerald-50/50 transition flex items-start justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-mono-num font-bold bg-slate-900 text-white px-1.5 py-0.5 rounded">
                              車號 {v.vehicleLabel}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${delay.className}`}
                            >
                              {delay.label}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-slate-800 mt-1">
                            {v.routeNameZh} · {v.statusZh}
                          </div>
                          <div className="text-[11px] font-mono-num text-slate-400 mt-0.5 flex items-center gap-2">
                            <span>
                              {v.lat.toFixed(4)}, {v.lon.toFixed(4)}
                            </span>
                            {v.speedKmh !== null && v.speedKmh !== undefined && (
                              <span className="inline-flex items-center gap-0.5">
                                <Gauge className="w-3 h-3" /> {v.speedKmh} km/h
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700 shrink-0 mt-1">
                          <MapPin className="w-3.5 h-3.5" />
                          定位
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ))
        )}

        <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-3 text-xs text-slate-600 space-y-1">
          <div className="font-bold text-slate-800">關於北海道公車動態資料來源</div>
          <p className="leading-relaxed">
            北海道目前多數主要巴士業者（中央巴士、定鐵、旭川電氣軌道、道南、十勝、阿寒、釧路、網走、富良野、二世谷）於{' '}
            <strong>HODA 北海道開放資料平台</strong> 公開標準 <strong>GTFS-JP</strong>{' '}
            時刻表與多語站點資料；<strong>北海道拓殖巴士</strong> 則額外公開免金鑰{' '}
            <strong>GTFS-RT</strong> 即時衛星定位。系統已為未來串接 ODPT / 其他都道府縣預留模組化架構。
          </p>
        </div>
      </div>
    </div>
  );
}
