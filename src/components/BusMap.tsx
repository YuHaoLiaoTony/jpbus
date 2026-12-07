import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers, LocateFixed, Navigation, RefreshCw } from 'lucide-react';
import type {
  DisplayLang,
  LiveVehicle,
  QuickCityItem,
  RouteLiveDetail,
  StopLiveArrivals,
  StopSummary,
  TrainDirectSearchResponse,
  TrainLineTimetableResponse,
  TrainStationTimetableResponse,
  TripItinerary,
} from '../types';
import { QUICK_CITIES, TILE_LAYERS, type TileStyle } from './map/mapConfig';
import {
  renderItineraryLayer,
  renderRouteLayer,
  renderStopLayer,
  renderTrainLayer,
  renderVehicleLayer,
} from './map/mapLayers';

function RefreshCountdownButton({
  lastRefreshedAt,
  isRefreshing,
  autoRefreshPaused,
  onManualRefresh,
}: {
  lastRefreshedAt: number;
  isRefreshing: boolean;
  autoRefreshPaused: boolean;
  onManualRefresh: () => void;
}) {
  const computeRemaining = useCallback(
    () => Math.max(1, 15 - Math.floor((Date.now() - lastRefreshedAt) / 1000)),
    [lastRefreshedAt]
  );
  const [secondsLeft, setSecondsLeft] = useState<number>(() => computeRemaining());

  useEffect(() => {
    setSecondsLeft(computeRemaining());
    if (autoRefreshPaused) return;
    const id = setInterval(() => {
      if (document.hidden) return;
      setSecondsLeft(computeRemaining());
    }, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setSecondsLeft(computeRemaining());
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [computeRemaining, autoRefreshPaused]);

  return (
    <button
      onClick={onManualRefresh}
      className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-3 py-2 rounded-xl shadow-md transition cursor-pointer"
      title="立即更新動態"
    >
      <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
      <span className="font-mono-num">{secondsLeft}s</span>
    </button>
  );
}

interface BusMapProps {
  vehicles: LiveVehicle[];
  selectedRoute: RouteLiveDetail | null;
  selectedDirectionIdx: number;
  selectedStop: StopLiveArrivals | null;
  selectedTrainStation: TrainStationTimetableResponse | null;
  selectedTrainLine: TrainLineTimetableResponse | null;
  selectedTrainDirect: TrainDirectSearchResponse | null;
  selectedItinerary: TripItinerary | null;
  mapPickMode: 'from' | 'to' | 'custom' | null;
  nearbyStops: StopSummary[];
  quickCities?: QuickCityItem[];
  lang: DisplayLang;
  flyTarget: { lat: number; lon: number; zoom?: number; ts: number } | null;
  lastRefreshedAt: number;
  autoRefreshPaused: boolean;
  isRefreshing: boolean;
  onManualRefresh: () => void;
  onBoundsChange?: (bbox: [number, number, number, number]) => void;
  onSelectRoute: (routeUid: string) => void;
  onSelectStop: (stopUid: string) => void;
  onSelectTrainStation: (stationId: string) => void;
  onSearchNearbyAtCenter: (lat: number, lon: number) => void;
  onMapPickPoint?: (lat: number, lon: number) => void;
  onCancelMapPick?: () => void;
}

export function BusMap({
  vehicles,
  selectedRoute,
  selectedDirectionIdx,
  selectedStop,
  selectedTrainStation,
  selectedTrainLine,
  selectedTrainDirect,
  selectedItinerary,
  mapPickMode,
  nearbyStops,
  quickCities,
  lang,
  flyTarget,
  lastRefreshedAt,
  autoRefreshPaused,
  isRefreshing,
  onManualRefresh,
  onBoundsChange,
  onSelectRoute,
  onSelectStop,
  onSelectTrainStation,
  onSearchNearbyAtCenter,
  onMapPickPoint,
  onCancelMapPick,
}: BusMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const activeTileStyleRef = useRef<TileStyle | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const trainLayerRef = useRef<L.LayerGroup | null>(null);
  const planLayerRef = useRef<L.LayerGroup | null>(null);
  const stopLayerRef = useRef<L.LayerGroup | null>(null);
  const vehicleLayerRef = useRef<L.LayerGroup | null>(null);
  const pendingViewRef = useRef<
    | { type: 'point'; lat: number; lon: number; zoom: number }
    | { type: 'bounds'; bounds: L.LatLngBounds; maxZoom: number }
    | null
  >(null);
  const onBoundsChangeRef = useRef(onBoundsChange);
  onBoundsChangeRef.current = onBoundsChange;
  const lastBboxKeyRef = useRef<string>('');

  const [tileStyle, setTileStyle] = useState<TileStyle>('osm');
  const [showTileMenu, setShowTileMenu] = useState(false);

  const safeFocusPoint = (map: L.Map, lat: number, lon: number, zoom: number) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    map.invalidateSize(false);
    const size = map.getSize();
    if (size.x > 0 && size.y > 0) {
      pendingViewRef.current = null;
      try {
        map.flyTo([lat, lon], zoom, { duration: 0.7 });
      } catch {
        map.setView([lat, lon], zoom, { animate: false });
      }
    } else {
      pendingViewRef.current = { type: 'point', lat, lon, zoom };
    }
  };

  const safeFitBounds = (map: L.Map, bounds: L.LatLngBounds, maxZoom = 14) => {
    if (!bounds.isValid()) return;
    map.invalidateSize(false);
    const size = map.getSize();
    if (size.x > 0 && size.y > 0) {
      pendingViewRef.current = null;
      try {
        map.fitBounds(bounds, { padding: [50, 50], maxZoom });
      } catch {
        const c = bounds.getCenter();
        map.setView([c.lat, c.lng], Math.min(maxZoom, 12), { animate: false });
      }
    } else {
      pendingViewRef.current = { type: 'bounds', bounds, maxZoom };
    }
  };

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [43.0686, 141.3508], // Sapporo Station
      zoom: 12,
      zoomControl: false,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    trainLayerRef.current = L.layerGroup().addTo(map);
    planLayerRef.current = L.layerGroup().addTo(map);
    stopLayerRef.current = L.layerGroup().addTo(map);
    vehicleLayerRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;

    const emitBounds = () => {
      const cb = onBoundsChangeRef.current;
      if (!cb) return;
      const size = map.getSize();
      if (size.x <= 0 || size.y <= 0) return;
      const bounds = map.getBounds();
      if (!bounds.isValid()) return;
      // Pad by 15% on each side so vehicles near viewport edges don't pop in abruptly
      // Backend expects [south, west, north, east] = [minLat, minLon, maxLat, maxLon]
      const padded = bounds.pad(0.15);
      const bbox: [number, number, number, number] = [
        Math.max(-90, padded.getSouth()),
        Math.max(-180, padded.getWest()),
        Math.min(90, padded.getNorth()),
        Math.min(180, padded.getEast()),
      ];
      const key = bbox.map((n) => n.toFixed(4)).join(',');
      if (key === lastBboxKeyRef.current) return;
      lastBboxKeyRef.current = key;
      cb(bbox);
    };

    let moveDebounceId: ReturnType<typeof setTimeout> | null = null;
    const onMoveEnd = () => {
      if (moveDebounceId !== null) clearTimeout(moveDebounceId);
      moveDebounceId = setTimeout(() => {
        moveDebounceId = null;
        emitBounds();
      }, 250);
    };
    map.on('moveend', onMoveEnd);
    emitBounds();

    const ro = new ResizeObserver(() => {
      if (!mapRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        mapRef.current.invalidateSize(false);
        const pending = pendingViewRef.current;
        if (pending) {
          pendingViewRef.current = null;
          if (pending.type === 'point') {
            mapRef.current.setView([pending.lat, pending.lon], pending.zoom, { animate: false });
          } else if (pending.bounds.isValid()) {
            mapRef.current.fitBounds(pending.bounds, {
              padding: [50, 50],
              maxZoom: pending.maxZoom,
              animate: false,
            });
          }
        }
        emitBounds();
      }
    });
    ro.observe(containerRef.current);

    return () => {
      if (moveDebounceId !== null) clearTimeout(moveDebounceId);
      map.off('moveend', onMoveEnd);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      activeTileStyleRef.current = null;
    };
  }, []);

  // Attach / switch tile layer once per style
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (activeTileStyleRef.current === tileStyle && tileLayerRef.current) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = TILE_LAYERS[tileStyle];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 18,
      keepBuffer: 4,
      updateWhenZooming: false,
    }).addTo(map);
    activeTileStyleRef.current = tileStyle;
  }, [tileStyle]);

  // Handle flyTarget safely (even when map container is hidden on mobile)
  useEffect(() => {
    if (!flyTarget || !mapRef.current) return;
    safeFocusPoint(mapRef.current, flyTarget.lat, flyTarget.lon, flyTarget.zoom ?? 13);
  }, [flyTarget]);

  // Render selected route polyline & stops
  useEffect(() => {
    if (!routeLayerRef.current || !mapRef.current) return;
    const bounds = renderRouteLayer(
      routeLayerRef.current,
      selectedRoute,
      selectedDirectionIdx,
      lang,
      onSelectStop
    );
    if (bounds) safeFitBounds(mapRef.current, bounds, 14);
  }, [selectedRoute, selectedDirectionIdx, lang, onSelectStop]);

  // Render selected train line, direct search segment, live trains & train station markers
  useEffect(() => {
    if (!trainLayerRef.current || !mapRef.current) return;
    const bounds = renderTrainLayer(
      trainLayerRef.current,
      selectedTrainLine,
      selectedTrainDirect,
      selectedTrainStation,
      onSelectTrainStation
    );
    if (bounds) safeFitBounds(mapRef.current, bounds, 12);
  }, [selectedTrainLine, selectedTrainDirect, selectedTrainStation, onSelectTrainStation]);

  // Render selected stop + nearby stops
  useEffect(() => {
    if (!stopLayerRef.current) return;
    renderStopLayer(stopLayerRef.current, selectedStop, nearbyStops, lang, onSelectStop);
  }, [selectedStop, nearbyStops, lang, onSelectStop]);

  // Render live vehicles
  useEffect(() => {
    if (!vehicleLayerRef.current) return;
    renderVehicleLayer(
      vehicleLayerRef.current,
      vehicles,
      selectedRoute,
      selectedDirectionIdx,
      lang,
      onSelectRoute
    );
  }, [vehicles, selectedRoute, selectedDirectionIdx, lang, onSelectRoute]);

  // Handle map click when picking Origin / Destination for Trip Planner
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const container = map.getContainer();
    const markerPane = map.getPane('markerPane');
    const overlayPane = map.getPane('overlayPane');

    const resetPickStyle = () => {
      container.style.cursor = '';
      if (markerPane) {
        markerPane.style.pointerEvents = '';
        markerPane.style.opacity = '';
      }
      if (overlayPane) {
        overlayPane.style.pointerEvents = '';
      }
    };

    if (!mapPickMode || !onMapPickPoint) {
      resetPickStyle();
      return;
    }

    map.closePopup();
    container.style.cursor = 'crosshair';
    if (markerPane) {
      markerPane.style.pointerEvents = 'none';
      markerPane.style.opacity = '0.45';
    }
    if (overlayPane) {
      overlayPane.style.pointerEvents = 'none';
    }

    const handler = (e: L.LeafletMouseEvent) => {
      onMapPickPoint(e.latlng.lat, e.latlng.lng);
    };
    map.on('click', handler);
    return () => {
      map.off('click', handler);
      resetPickStyle();
    };
  }, [mapPickMode, onMapPickPoint]);

  // Draw selected Trip Planner multi-modal itinerary
  useEffect(() => {
    if (!planLayerRef.current || !mapRef.current) return;
    const bounds = renderItineraryLayer(planLayerRef.current, selectedItinerary);
    if (bounds) safeFitBounds(mapRef.current, bounds, 15);
  }, [selectedItinerary]);

  const rtCount = vehicles.filter((v) => v.source === 'gtfs-rt').length;
  const schedCount = vehicles.filter((v) => v.source === 'gtfs-schedule').length;
  const activeQuickCities = quickCities && quickCities.length > 0 ? quickCities : QUICK_CITIES;

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full z-0" />

      {mapPickMode && (
        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-[450] bg-slate-900/95 text-white px-4 py-2.5 rounded-full shadow-2xl border border-sky-400/60 text-xs font-bold flex items-center gap-2.5 max-w-[92vw]">
          <span className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse shrink-0" />
          <span className="truncate">
            請點擊地圖任意位置，設為「
            {mapPickMode === 'from' ? '起點' : mapPickMode === 'to' ? '目的地' : '自訂景點位置'}」
          </span>
          {onCancelMapPick && (
            <button
              onClick={onCancelMapPick}
              className="text-[11px] bg-white/15 hover:bg-white/25 text-white px-2 py-0.5 rounded-full shrink-0 cursor-pointer"
            >
              取消
            </button>
          )}
        </div>
      )}

      {/* Top Quick City Jump Bar */}
      <div className="absolute top-3 left-3 right-3 z-[400] flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto bg-white/92 backdrop-blur-md px-2.5 py-1.5 rounded-xl shadow-md border border-slate-200/80">
          <span className="text-[11px] font-bold text-slate-400 px-1 hidden sm:inline">快速定位</span>
          {activeQuickCities.map((c) => (
            <button
              key={c.label}
              onClick={() => {
                if (mapRef.current) safeFocusPoint(mapRef.current, c.lat, c.lon, c.zoom);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-sky-700 hover:bg-sky-50 px-2 py-1 rounded-lg transition cursor-pointer"
            >
              {c.label}
              {c.badge && (
                <span className="text-[9px] font-bold bg-emerald-500 text-white px-1 py-0.2 rounded">
                  {c.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Right Controls: Nearby Search + Tile Switcher + Refresh */}
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            onClick={() => {
              const c = mapRef.current?.getCenter();
              if (c) onSearchNearbyAtCenter(c.lat, c.lng);
            }}
            className="inline-flex items-center gap-1.5 bg-white/95 backdrop-blur-md hover:bg-sky-50 text-slate-800 hover:text-sky-700 text-xs font-semibold px-3 py-2 rounded-xl shadow-md border border-slate-200/80 transition cursor-pointer"
            title="搜尋目前地圖中心附近的公車站牌"
          >
            <LocateFixed className="w-3.5 h-3.5 text-sky-600" />
            <span>找附近站牌</span>
          </button>

          <div className="relative">
            <button
              onClick={() => setShowTileMenu((v) => !v)}
              className="inline-flex items-center gap-1.5 bg-white/95 backdrop-blur-md hover:bg-slate-50 text-slate-700 text-xs font-semibold px-2.5 py-2 rounded-xl shadow-md border border-slate-200/80 transition cursor-pointer"
              title="切換地圖圖層"
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{TILE_LAYERS[tileStyle].name}</span>
            </button>
            {showTileMenu && (
              <div className="absolute right-0 mt-1.5 w-36 bg-white rounded-xl shadow-xl border border-slate-200 py-1 z-50">
                {(Object.keys(TILE_LAYERS) as TileStyle[]).map((k) => (
                  <button
                    key={k}
                    onClick={() => {
                      setTileStyle(k);
                      setShowTileMenu(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 text-xs font-medium cursor-pointer ${
                      tileStyle === k
                        ? 'bg-sky-50 text-sky-700 font-bold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {TILE_LAYERS[k].name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <RefreshCountdownButton
            lastRefreshedAt={lastRefreshedAt}
            isRefreshing={isRefreshing}
            autoRefreshPaused={autoRefreshPaused}
            onManualRefresh={onManualRefresh}
          />
        </div>
      </div>

      {/* Bottom-left Map Legend / Live Status HUD */}
      <div className="absolute bottom-5 left-3 z-[400] bg-white/92 backdrop-blur-md rounded-xl shadow-md border border-slate-200/80 px-3 py-2 text-xs flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-200 inline-block" />
          <span className="font-semibold text-slate-700">GPS 即時</span>
          <span className="font-mono-num font-bold text-emerald-700">{rtCount}</span>
        </div>
        <div className="w-px h-3.5 bg-slate-200" />
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-sky-600 inline-block" />
          <span className="font-semibold text-slate-700">時刻表運行中</span>
          <span className="font-mono-num font-bold text-sky-700">{schedCount}</span>
        </div>
        {selectedRoute && (
          <>
            <div className="w-px h-3.5 bg-slate-200" />
            <div className="flex items-center gap-1 text-slate-600 font-medium">
              <Navigation className="w-3 h-3 text-sky-600" />
              <span>路線追蹤模式</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
