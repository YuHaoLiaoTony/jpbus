import { Crosshair, MapPin, X } from 'lucide-react';
import type { RegionBounds } from '../../types';
import { CUSTOM_CATEGORIES, parseCoordsFromInput } from './plannerHelpers';

interface CustomPlaceFormProps {
  regionBounds?: RegionBounds;
  customName: string;
  customCatId: string;
  customCoordsInput: string;
  customLat: number | null;
  customLon: number | null;
  customFormError: string;
  onChangeName: (v: string) => void;
  onChangeCatId: (v: string) => void;
  onChangeCoordsInput: (v: string, parsed: { lat: number; lon: number } | null) => void;
  onStartMapPick: () => void;
  onUseGps: () => void;
  onSave: () => void;
  onClose: () => void;
}

export function CustomPlaceForm({
  regionBounds,
  customName,
  customCatId,
  customCoordsInput,
  customLat,
  customLon,
  customFormError,
  onChangeName,
  onChangeCatId,
  onChangeCoordsInput,
  onStartMapPick,
  onUseGps,
  onSave,
  onClose,
}: CustomPlaceFormProps) {
  return (
          <div className="bg-white border-2 border-violet-300 rounded-2xl p-3.5 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-violet-900">
                新增自訂景點／飯店／餐廳（儲存在本機並加入收藏）
              </div>
              <button
                onClick={() => onClose()}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-600">地點名稱</label>
              <input
                type="text"
                value={customName}
                onChange={(e) => onChangeName(e.target.value)}
                placeholder="例如：我的札幌飯店、湯咖哩 Suage+、函館飯店"
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 focus:border-violet-500 focus:bg-white rounded-xl focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-600">分類標籤</label>
              <div className="flex flex-wrap gap-1.5">
                {CUSTOM_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onChangeCatId(c.id)}
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                      customCatId === c.id
                        ? 'text-white border-transparent shadow-2xs'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                    style={customCatId === c.id ? { backgroundColor: c.color } : undefined}
                  >
                    {c.badge}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-600">
                設定位置（三選一）
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onStartMapPick()}
                  className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-xs font-bold cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  在地圖點選
                </button>
                <button
                  type="button"
                  onClick={() => onUseGps()}
                  className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-bold cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  抓目前 GPS
                </button>
              </div>
              <input
                type="text"
                value={customCoordsInput}
                onChange={(e) => {
                  const val = e.target.value;
                  onChangeCoordsInput(val, parseCoordsFromInput(val, regionBounds));
                }}
                placeholder="或貼上 Google 地圖網址 / 經緯度（例：43.0571, 141.3519）"
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 focus:border-violet-500 focus:bg-white rounded-xl focus:outline-none font-mono-num"
              />
              {customLat !== null && customLon !== null && (
                <div className="text-[11px] font-semibold text-emerald-700">
                  ✓ 已定位座標：{customLat.toFixed(5)}, {customLon.toFixed(5)}
                </div>
              )}
            </div>

            {customFormError && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 font-medium">
                {customFormError}
              </div>
            )}

            <button
              type="button"
              onClick={onSave}
              className="w-full py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold transition cursor-pointer"
            >
              儲存並加入我的收藏景點
            </button>
          </div>
  );
}
