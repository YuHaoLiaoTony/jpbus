import { MapPin, Star } from 'lucide-react';
import type { DisplayLang, FavoriteItem, PlaceItem } from '../types';
import { formatName } from '../utils/i18n';

interface FavoritesPanelProps {
  lang: DisplayLang;
  favorites: FavoriteItem[];
  savedPlaces: PlaceItem[];
  onPlanToPlace: (place: PlaceItem) => void;
  onFocusCoords: (lat: number, lon: number, zoom?: number) => void;
  onToggleSavedPlace: (place: PlaceItem) => void;
  onSelectRoute: (routeUid: string) => void;
  onSelectTrainStation: (stationId: string) => void;
  onSelectStop: (stopUid: string) => void;
  onToggleFavorite: (fav: FavoriteItem) => void;
}

export function FavoritesPanel({
  lang,
  favorites,
  savedPlaces,
  onPlanToPlace,
  onFocusCoords,
  onToggleSavedPlace,
  onSelectRoute,
  onSelectTrainStation,
  onSelectStop,
  onToggleFavorite,
}: FavoritesPanelProps) {
  return (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {favorites.length === 0 && savedPlaces.length === 0 ? (
                <div className="text-center py-16 text-slate-400">
                  <Star className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <div className="text-sm font-semibold">尚無收藏的景點、路線或站牌</div>
                  <div className="text-xs mt-1">
                    可在「規劃」分頁收藏或新增自訂景點／飯店，或點擊路線／車站右上角收藏
                  </div>
                </div>
              ) : (
                <>
                  {savedPlaces.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold text-slate-400 px-0.5">
                        收藏與自訂景點／飯店（{savedPlaces.length}）
                      </div>
                      {savedPlaces.map((pl) => (
                        <div
                          key={pl.id}
                          className="bg-white border border-slate-200 hover:border-sky-300 rounded-xl p-3 flex items-center justify-between gap-2 shadow-2xs"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="text-[10px] font-bold px-1.5 py-0.5 rounded text-white shrink-0"
                                style={{ backgroundColor: pl.color }}
                              >
                                {pl.badge}
                              </span>
                              <span className="text-[11px] text-slate-500 truncate">
                                {pl.subtitle}
                              </span>
                            </div>
                            <div className="text-sm font-bold text-slate-900 mt-1 truncate">
                              {pl.nameZh}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => {
                                onPlanToPlace(pl);
                              }}
                              className="text-[11px] font-bold bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 px-2 py-1 rounded-lg cursor-pointer"
                              title="設為路線規劃目的地"
                            >
                              去這裡
                            </button>
                            <button
                              onClick={() => {
                                onFocusCoords(pl.lat, pl.lon, 16);
                              }}
                              className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
                              title="在地圖檢視"
                            >
                              <MapPin className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => onToggleSavedPlace(pl)}
                              className="p-1.5 text-amber-500 hover:bg-amber-50 rounded-lg cursor-pointer"
                              title="移除收藏"
                            >
                              <Star className="w-4 h-4 fill-amber-400" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {favorites.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold text-slate-400 px-0.5">
                        收藏路線・車站・站牌（{favorites.length}）
                      </div>
                      {favorites.map((fav) => (
                        <div
                          key={`${fav.type}-${fav.uid}`}
                          className="bg-white border border-slate-200 hover:border-sky-300 rounded-xl p-3 flex items-center justify-between gap-2 shadow-2xs"
                        >
                          <button
                            onClick={() =>
                              fav.type === 'route'
                                ? onSelectRoute(fav.uid)
                                : fav.type === 'train_station'
                                  ? onSelectTrainStation(fav.uid)
                                  : onSelectStop(fav.uid)
                            }
                            className="flex-1 text-left min-w-0 cursor-pointer"
                          >
                            <div className="flex items-center gap-1.5">
                              <span
                                className="text-[10px] font-bold px-1.5 py-0.5 rounded text-white"
                                style={{ backgroundColor: fav.color }}
                              >
                                {fav.type === 'route'
                                  ? '路線'
                                  : fav.type === 'train_station'
                                    ? '火車站'
                                    : '站牌'}
                              </span>
                              <span className="text-[11px] text-slate-500 truncate">
                                {fav.operatorNameZh}
                              </span>
                            </div>
                            <div className="text-sm font-bold text-slate-900 mt-1 truncate">
                              {formatName(lang, fav.nameZh, fav.nameJa).primary}
                            </div>
                          </button>
                          <button
                            onClick={() => onToggleFavorite(fav)}
                            className="p-1.5 text-amber-500 hover:bg-amber-50 rounded-lg cursor-pointer"
                            title="移除收藏"
                          >
                            <Star className="w-4 h-4 fill-amber-400" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
  );
}
