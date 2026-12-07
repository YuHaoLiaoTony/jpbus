import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildRegionStreamUrl,
  getHokkaidoOperators,
  getLiveVehicles,
  getRealtimeGtfsRt,
  getRegionOverview,
  getRegions,
  getRouteDetail,
  getStopArrivals,
  getTrainLineTimetable,
  getTrainStationTimetable,
  searchDirectTrainsApi,
  searchRoutes,
  searchStops,
} from './api';
import type {
  AreaInfo,
  DisplayLang,
  FavoriteItem,
  LiveVehicle,
  OperatorItem,
  OverviewResponse,
  PlaceItem,
  RealtimeFeedSnapshot,
  RegionInfo,
  RouteLiveDetail,
  RouteSummary,
  StopLiveArrivals,
  StopSummary,
  TrainDirectSearchResponse,
  TrainLineTimetableResponse,
  TrainStationTimetableResponse,
  TripItinerary,
} from './types';
import { HeaderBar } from './components/HeaderBar';
import { BusBrowsePanel } from './components/BusBrowsePanel';
import { SidebarTabs, type SidebarTab } from './components/SidebarTabs';
import { useLocalStorageState } from './hooks/useLocalStorageState';
import { useJstClock } from './hooks/useJstClock';
import { useLiveStream } from './hooks/useLiveStream';
import {
  DEFAULT_USER_PREFERENCES,
  loadUserPreferences,
  resolveInitialMobileView,
  resolveInitialRegion,
  resolveInitialTab,
  saveUserPreferences,
  type AppTab,
  type DefaultPageTab,
  type UserPreferences,
} from './utils/userPreferences';

const BusMap = lazy(() => import('./components/BusMap').then((m) => ({ default: m.BusMap })));
const RouteTracker = lazy(() =>
  import('./components/RouteTracker').then((m) => ({ default: m.RouteTracker }))
);
const StopBoard = lazy(() =>
  import('./components/StopBoard').then((m) => ({ default: m.StopBoard }))
);
const RealtimePanel = lazy(() =>
  import('./components/RealtimePanel').then((m) => ({ default: m.RealtimePanel }))
);
const TrainPanel = lazy(() =>
  import('./components/TrainPanel').then((m) => ({ default: m.TrainPanel }))
);
const TripPlannerPanel = lazy(() =>
  import('./components/TripPlannerPanel').then((m) => ({ default: m.TripPlannerPanel }))
);
const FavoritesPanel = lazy(() =>
  import('./components/FavoritesPanel').then((m) => ({ default: m.FavoritesPanel }))
);
const SettingsPanel = lazy(() =>
  import('./components/SettingsPanel').then((m) => ({ default: m.SettingsPanel }))
);

function PanelFallback() {
  return (
    <div className="flex-1 flex items-center justify-center text-xs text-slate-400 p-6">
      載入介面中…
    </div>
  );
}

function MapFallback() {
  return (
    <div className="w-full h-full flex items-center justify-center bg-slate-100 text-xs font-medium text-slate-500">
      正在載入互動地圖…
    </div>
  );
}

const FAVORITES_KEY = 'jpbus_favorites_v1';
const SAVED_PLACES_KEY = 'jpbus_saved_places_v1';

function getWindowSearch(): string {
  return typeof window !== 'undefined' ? window.location.search : '';
}

export default function App() {
  const [userPrefs, setUserPrefs] = useState<UserPreferences>(() => loadUserPreferences());
  const [activeRegion, setActiveRegion] = useState<string>(() =>
    resolveInitialRegion(getWindowSearch(), loadUserPreferences())
  );
  const [regions, setRegions] = useState<RegionInfo[]>([]);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [operators, setOperators] = useState<OperatorItem[]>([]);
  const lang: DisplayLang = userPrefs.lang;
  const [activeTab, setActiveTab] = useState<AppTab>(() =>
    resolveInitialTab(getWindowSearch(), loadUserPreferences())
  );
  const lastNonSettingsTabRef = useRef<DefaultPageTab>(
    activeTab === 'settings' ? userPrefs.defaultTab : activeTab
  );
  const [mobileView, setMobileView] = useState<'list' | 'map'>(() =>
    resolveInitialMobileView(getWindowSearch(), loadUserPreferences())
  );
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const [shouldMountMap, setShouldMountMap] = useState<boolean>(
    () => isDesktop || mobileView === 'map'
  );
  const initialRegionCenteredRef = useRef<boolean>(false);
  const isMapVisible = isDesktop || mobileView === 'map';

  useEffect(() => {
    saveUserPreferences(userPrefs);
  }, [userPrefs]);

  useEffect(() => {
    if (activeTab !== 'settings') {
      lastNonSettingsTabRef.current = activeTab;
    }
  }, [activeTab]);

  const updateUserPrefs = useCallback(
    (updater: Partial<UserPreferences> | ((prev: UserPreferences) => UserPreferences)) => {
      setUserPrefs((prev) =>
        typeof updater === 'function' ? updater(prev) : { ...prev, ...updater }
      );
    },
    []
  );

  const handleChangeLang = useCallback(
    (nextLang: DisplayLang) => {
      updateUserPrefs({ lang: nextLang });
    },
    [updateUserPrefs]
  );

  const handleResetPrefs = useCallback(() => {
    setUserPrefs({ ...DEFAULT_USER_PREFERENCES, lastRegion: activeRegion });
  }, [activeRegion]);

  useEffect(() => {
    if (mobileView === 'map') {
      setShouldMountMap(true);
    }
  }, [mobileView]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => {
      setIsDesktop(e.matches);
      if (e.matches) setShouldMountMap(true);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Filters
  const [selectedArea, setSelectedArea] = useState<string>('all');
  const [selectedOperator, setSelectedOperator] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [nearbyCenter, setNearbyCenter] = useState<{
    lat: number;
    lon: number;
    radius: number;
  } | null>(null);

  // Lists
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [stops, setStops] = useState<StopSummary[]>([]);
  const [nearbyStops, setNearbyStops] = useState<StopSummary[]>([]);
  const [vehicles, setVehicles] = useState<LiveVehicle[]>([]);
  const [rtFeeds, setRtFeeds] = useState<RealtimeFeedSnapshot[]>([]);

  // Active selections
  const [selectedRoute, setSelectedRoute] = useState<RouteLiveDetail | null>(null);
  const [selectedDirectionIdx, setSelectedDirectionIdx] = useState<number>(0);
  const [selectedStop, setSelectedStop] = useState<StopLiveArrivals | null>(null);
  const [selectedTrainStation, setSelectedTrainStation] =
    useState<TrainStationTimetableResponse | null>(null);
  const [selectedTrainLine, setSelectedTrainLine] =
    useState<TrainLineTimetableResponse | null>(null);
  const [selectedTrainDirect, setSelectedTrainDirect] =
    useState<TrainDirectSearchResponse | null>(null);
  const [selectedItinerary, setSelectedItinerary] = useState<TripItinerary | null>(null);
  const [mapPickMode, setMapPickMode] = useState<'from' | 'to' | 'custom' | null>(null);
  const [pickedMapPoint, setPickedMapPoint] = useState<{
    slot: 'from' | 'to' | 'custom';
    lat: number;
    lon: number;
    ts: number;
  } | null>(null);
  const [plannerTargetPlace, setPlannerTargetPlace] = useState<{
    place: PlaceItem;
    slot: 'from' | 'to';
    ts: number;
  } | null>(null);

  // Loading & UI state
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<number>(() => Date.now());
  const [mapBbox, setMapBbox] = useState<[number, number, number, number] | null>(null);
  const [flyTarget, setFlyTarget] = useState<{
    lat: number;
    lon: number;
    zoom?: number;
    ts: number;
  } | null>(null);

  // Time Simulation (live 1s JST clock is isolated inside leaf <JstLiveClock />)
  const { timeSim, setTimeSim, resetTimeSim } = useJstClock();

  // Favorites & Saved / Custom Places
  const [favorites, setFavorites] = useLocalStorageState<FavoriteItem[]>(FAVORITES_KEY, []);
  const [savedPlaces, setSavedPlaces] = useLocalStorageState<PlaceItem[]>(SAVED_PLACES_KEY, []);

  const isSavedPlace = (id: string) => savedPlaces.some((p) => p.id === id);

  const toggleSavedPlace = (place: PlaceItem) => {
    setSavedPlaces((prev) => {
      if (prev.some((p) => p.id === place.id)) {
        return prev.filter((p) => p.id !== place.id);
      }
      return [place, ...prev];
    });
  };

  const addCustomPlace = (place: PlaceItem) => {
    setSavedPlaces((prev) => [place, ...prev.filter((p) => p.id !== place.id)]);
  };

  // Load static regions catalog once
  useEffect(() => {
    getRegions().then((d) => setRegions(d.regions)).catch(() => {});
  }, []);

  // Load initial GTFS-RT badge count when active region changes
  useEffect(() => {
    getRealtimeGtfsRt(false, activeRegion).then((d) => setRtFeeds(d.feeds)).catch(() => {});
  }, [activeRegion]);

  // Load overview when active region or simulated time changes
  useEffect(() => {
    getRegionOverview(activeRegion, timeSim)
      .then((data) => {
        setOverview(data);
        if (!initialRegionCenteredRef.current && data?.region?.center) {
          initialRegionCenteredRef.current = true;
          if (data.region.id !== 'hokkaido') {
            setFlyTarget({
              lat: data.region.center[0],
              lon: data.region.center[1],
              zoom: data.region.zoom,
              ts: Date.now(),
            });
          }
        }
      })
      .catch(() => {});
  }, [activeRegion, timeSim]);

  // Load operators only when region or area changes (avoid redundant refetch when selectedOperator changes)
  useEffect(() => {
    getHokkaidoOperators(selectedArea, activeRegion)
      .then((d) => {
        setOperators(d.operators);
        setSelectedOperator((prev) =>
          prev && !d.operators.some((o) => o.operator_id === prev) ? '' : prev
        );
      })
      .catch(() => {});
  }, [activeRegion, selectedArea]);

  // Search routes when filters change
  useEffect(() => {
    if (activeTab !== 'routes') return;
    let cancelled = false;
    setLoadingList(true);
    const timer = setTimeout(() => {
      searchRoutes({
        regionId: activeRegion,
        q: searchQuery,
        area: selectedArea,
        operator: selectedOperator,
        limit: 60,
      })
        .then((d) => {
          if (!cancelled) setRoutes(d.routes);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoadingList(false);
        });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeRegion, activeTab, searchQuery, selectedArea, selectedOperator]);

  const defaultStopLat = overview?.region?.center?.[0] ?? 43.0686;
  const defaultStopLon = overview?.region?.center?.[1] ?? 141.3508;

  // Search stops when filters change
  useEffect(() => {
    if (activeTab !== 'stops') return;
    let cancelled = false;
    setLoadingList(true);
    const timer = setTimeout(() => {
      const useCustomCenter = !searchQuery && nearbyCenter !== null;
      searchStops({
        regionId: activeRegion,
        q: searchQuery || undefined,
        area: useCustomCenter ? 'all' : selectedArea,
        operator: useCustomCenter ? undefined : selectedOperator,
        lat: !searchQuery ? (useCustomCenter ? nearbyCenter.lat : defaultStopLat) : undefined,
        lon: !searchQuery ? (useCustomCenter ? nearbyCenter.lon : defaultStopLon) : undefined,
        radius: !searchQuery ? (useCustomCenter ? nearbyCenter.radius : 5) : undefined,
        limit: 50,
      })
        .then((d) => {
          if (!cancelled) {
            setStops(d.stops);
            if (useCustomCenter) setNearbyStops(d.stops);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoadingList(false);
        });
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    activeRegion,
    activeTab,
    searchQuery,
    selectedArea,
    selectedOperator,
    nearbyCenter,
    defaultStopLat,
    defaultStopLon,
  ]);

  // Scoped SSE streams: push ONLY when the currently viewed route / stop / GPS feed actually changes
  const routeStreamUrl =
    selectedRoute && activeTab === 'routes' && !timeSim.enabled
      ? buildRegionStreamUrl(activeRegion, `routes/${encodeURIComponent(selectedRoute.route.routeUid)}`)
      : null;
  const stopStreamUrl =
    selectedStop && activeTab === 'stops' && !timeSim.enabled
      ? buildRegionStreamUrl(activeRegion, `stops/${encodeURIComponent(selectedStop.stop.stopUid)}`)
      : null;
  const realtimeStreamUrl =
    activeTab === 'realtime' && !timeSim.enabled
      ? buildRegionStreamUrl(activeRegion, 'realtime')
      : null;

  useLiveStream<RouteLiveDetail>(routeStreamUrl, (updated) => {
    setSelectedRoute(updated);
  });
  useLiveStream<StopLiveArrivals>(stopStreamUrl, (updated) => {
    setSelectedStop(updated);
  });
  useLiveStream<{ feeds: RealtimeFeedSnapshot[] }>(realtimeStreamUrl, (snap) => {
    setRtFeeds(snap.feeds);
  });

  const lastFetchedBboxRef = useRef<[number, number, number, number] | null>(null);

  // View-aware refresh: skips hidden mobile map vehicles, skips SSE-managed targets, throttles train timetables to 60s
  const refreshLiveState = useCallback(
    async ({
      forceRt = false,
      manual = false,
      includeTrains = false,
    }: { forceRt?: boolean; manual?: boolean; includeTrains?: boolean } = {}) => {
      const needVehicles = isMapVisible && !selectedRoute;
      const needRt = forceRt || (manual && activeTab === 'realtime');
      const needRouteRest = Boolean(selectedRoute && (manual || timeSim.enabled));
      const needStopRest = Boolean(selectedStop && (manual || timeSim.enabled));
      const needTrains = Boolean(
        (selectedTrainStation || selectedTrainLine || selectedTrainDirect) &&
          (manual || includeTrains || timeSim.enabled)
      );

      if (!needVehicles && !needRt && !needRouteRest && !needStopRest && !needTrains) {
        setLastRefreshedAt(Date.now());
        return;
      }

      setIsRefreshing(true);
      try {
        const tasks: Promise<void>[] = [];

        if (needVehicles) {
          lastFetchedBboxRef.current = mapBbox;
          tasks.push(
            getLiveVehicles({
              regionId: activeRegion,
              area: selectedArea,
              operator: selectedOperator,
              bbox: mapBbox ?? undefined,
              limit: 260,
              sim: timeSim,
            }).then((vehRes) => setVehicles(vehRes.vehicles))
          );
        }
        if (needRt) {
          tasks.push(
            getRealtimeGtfsRt(forceRt, activeRegion).then((rtRes) => setRtFeeds(rtRes.feeds))
          );
        }
        if (needRouteRest && selectedRoute) {
          tasks.push(
            getRouteDetail(selectedRoute.route.routeUid, timeSim, activeRegion).then((updated) =>
              setSelectedRoute(updated)
            )
          );
        }
        if (needStopRest && selectedStop) {
          tasks.push(
            getStopArrivals(selectedStop.stop.stopUid, timeSim, activeRegion).then((updatedStop) =>
              setSelectedStop(updatedStop)
            )
          );
        }
        if (needTrains && selectedTrainStation) {
          tasks.push(
            getTrainStationTimetable(selectedTrainStation.station.stationId, {
              regionId: activeRegion,
              dirIdx: selectedTrainStation.activeDirIdx,
              sim: timeSim,
            }).then((updatedTrainSt) => setSelectedTrainStation(updatedTrainSt))
          );
        }
        if (needTrains && selectedTrainLine) {
          tasks.push(
            getTrainLineTimetable(selectedTrainLine.line.id, {
              regionId: activeRegion,
              direction: selectedTrainLine.direction,
              sim: timeSim,
            }).then((updatedTrainLine) => setSelectedTrainLine(updatedTrainLine))
          );
        }
        if (needTrains && selectedTrainDirect) {
          tasks.push(
            searchDirectTrainsApi(
              selectedTrainDirect.from.stationId,
              selectedTrainDirect.to.stationId,
              timeSim,
              activeRegion
            ).then((updatedDirect) => setSelectedTrainDirect(updatedDirect))
          );
        }

        await Promise.all(tasks);
      } catch {
        // resilient to transient poll failures
      } finally {
        setIsRefreshing(false);
        setLastRefreshedAt(Date.now());
      }
    },
    [
      activeRegion,
      activeTab,
      isMapVisible,
      mapBbox,
      selectedArea,
      selectedOperator,
      selectedRoute,
      selectedStop,
      selectedTrainStation,
      selectedTrainLine,
      selectedTrainDirect,
      timeSim,
    ]
  );

  // Keep latest refreshLiveState & timeSim.enabled in refs so the 15s polling interval never churns
  const refreshLiveStateRef = useRef(refreshLiveState);
  refreshLiveStateRef.current = refreshLiveState;
  const timeSimEnabledRef = useRef(timeSim.enabled);
  timeSimEnabledRef.current = timeSim.enabled;
  const pollTickRef = useRef(0);

  // Initial & reactive live fetch when region, map visibility, filters, or simulated time change
  useEffect(() => {
    refreshLiveStateRef.current({ includeTrains: true });
  }, [activeRegion, isMapVisible, selectedArea, selectedOperator, timeSim]);

  // Immediately reload viewport vehicles when the user pans/zooms the map
  useEffect(() => {
    if (!mapBbox || !isMapVisible || selectedRoute) return;
    if (lastFetchedBboxRef.current === mapBbox) return;
    refreshLiveStateRef.current({});
  }, [mapBbox, isMapVisible, selectedRoute]);

  // Lightweight 15s auto-refresh interval (no 1s root re-renders; countdown lives in BusMap leaf button)
  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden || timeSimEnabledRef.current) return;
      pollTickRef.current += 1;
      refreshLiveStateRef.current({ includeTrains: pollTickRef.current % 4 === 0 });
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !timeSimEnabledRef.current) {
        refreshLiveStateRef.current({ includeTrains: true });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const handleMapBoundsChange = useCallback((bbox: [number, number, number, number]) => {
    setMapBbox((prev) => {
      if (prev && prev.every((v, i) => Math.abs(v - bbox[i]) < 1e-4)) return prev;
      return bbox;
    });
  }, []);

  const handleSelectRoute = useCallback(
    async (routeUid: string) => {
      setLoadingDetail(true);
      setSelectedStop(null);
      setSelectedTrainStation(null);
      setSelectedTrainLine(null);
      setSelectedTrainDirect(null);
      setActiveTab('routes');
      try {
        const detail = await getRouteDetail(routeUid, timeSim, activeRegion);
        setSelectedRoute(detail);
        setSelectedDirectionIdx(0);
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingDetail(false);
      }
    },
    [activeRegion, timeSim]
  );

  const handleSelectStop = useCallback(
    async (stopUid: string) => {
      setLoadingDetail(true);
      setSelectedRoute(null);
      setSelectedTrainStation(null);
      setSelectedTrainLine(null);
      setSelectedTrainDirect(null);
      setActiveTab('stops');
      try {
        const data = await getStopArrivals(stopUid, timeSim, activeRegion);
        setSelectedStop(data);
        setFlyTarget({ lat: data.stop.lat, lon: data.stop.lon, zoom: 15, ts: Date.now() });
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingDetail(false);
      }
    },
    [activeRegion, timeSim]
  );

  const handleSelectTrainStation = useCallback(
    async (stationId: string, dirIdx = 0) => {
      setLoadingDetail(true);
      setSelectedRoute(null);
      setSelectedStop(null);
      setSelectedTrainLine(null);
      setSelectedTrainDirect(null);
      setActiveTab('trains');
      try {
        const data = await getTrainStationTimetable(stationId, {
          regionId: activeRegion,
          dirIdx,
          sim: timeSim,
        });
        setSelectedTrainStation(data);
        setFlyTarget({ lat: data.station.lat, lon: data.station.lon, zoom: 14, ts: Date.now() });
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingDetail(false);
      }
    },
    [activeRegion, timeSim]
  );

  const handleSelectTrainLine = useCallback(
    async (lineId: string, direction: 'down' | 'up' = 'down') => {
      setLoadingDetail(true);
      setSelectedRoute(null);
      setSelectedStop(null);
      setSelectedTrainStation(null);
      setSelectedTrainDirect(null);
      setActiveTab('trains');
      try {
        const data = await getTrainLineTimetable(lineId, {
          regionId: activeRegion,
          direction,
          sim: timeSim,
        });
        setSelectedTrainLine(data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingDetail(false);
      }
    },
    [activeRegion, timeSim]
  );

  const handleSearchDirectTrain = useCallback(
    async (fromId: string, toId: string) => {
      setLoadingDetail(true);
      setSelectedRoute(null);
      setSelectedStop(null);
      setSelectedTrainStation(null);
      setSelectedTrainLine(null);
      setActiveTab('trains');
      try {
        const data = await searchDirectTrainsApi(fromId, toId, timeSim, activeRegion);
        setSelectedTrainDirect(data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingDetail(false);
      }
    },
    [activeRegion, timeSim]
  );

  const handleRegionChange = useCallback(
    (nextRegionId: string) => {
      if (!nextRegionId || nextRegionId === activeRegion) return;
      initialRegionCenteredRef.current = true;
      setActiveRegion(nextRegionId);
      setUserPrefs((prev) =>
        prev.lastRegion === nextRegionId ? prev : { ...prev, lastRegion: nextRegionId }
      );
      setSelectedArea('all');
      setSelectedOperator('');
      setSearchQuery('');
      setNearbyCenter(null);
      setSelectedRoute(null);
      setSelectedStop(null);
      setSelectedTrainStation(null);
      setSelectedTrainLine(null);
      setSelectedTrainDirect(null);
      setSelectedItinerary(null);
      setMapBbox(null);
      setNearbyStops([]);
      setVehicles([]);
      setRtFeeds([]);
      const targetRegion = regions.find((r) => r.id === nextRegionId);
      if (targetRegion?.center) {
        setFlyTarget({
          lat: targetRegion.center[0],
          lon: targetRegion.center[1],
          zoom: targetRegion.zoom,
          ts: Date.now(),
        });
      }
    },
    [activeRegion, regions]
  );

  const handleSearchNearbyAtCenter = useCallback((lat: number, lon: number) => {
    setSelectedArea('all');
    setSelectedOperator('');
    setSearchQuery('');
    setSelectedRoute(null);
    setSelectedStop(null);
    setSelectedTrainStation(null);
    setSelectedTrainLine(null);
    setSelectedTrainDirect(null);
    setNearbyCenter({ lat, lon, radius: 2 });
    setActiveTab('stops');
    setFlyTarget({ lat, lon, zoom: 15, ts: Date.now() });
  }, []);

  const handleAreaChange = (area: AreaInfo) => {
    setNearbyCenter(null);
    setSelectedArea(area.id);
    setSelectedOperator('');
    setSelectedRoute(null);
    setSelectedStop(null);
    setFlyTarget({ lat: area.center[0], lon: area.center[1], zoom: area.zoom, ts: Date.now() });
  };

  const handleSelectTab = (tab: SidebarTab) => {
    setActiveTab(tab);
    if (tab !== 'plan') {
      setSelectedItinerary(null);
      setMapPickMode(null);
    }
    if (tab !== 'routes') setSelectedRoute(null);
    if (tab !== 'stops') setSelectedStop(null);
    if (tab !== 'trains') {
      setSelectedTrainStation(null);
      setSelectedTrainLine(null);
      setSelectedTrainDirect(null);
    }
  };

  const handleToggleSettings = useCallback(() => {
    if (activeTab === 'settings') {
      setActiveTab(lastNonSettingsTabRef.current || userPrefs.defaultTab);
    } else {
      setActiveTab('settings');
      setMobileView('list');
    }
  }, [activeTab, userPrefs.defaultTab]);

  const toggleFavorite = (item: FavoriteItem) => {
    setFavorites((prev) => {
      const exists = prev.some((f) => f.type === item.type && f.uid === item.uid);
      if (exists) return prev.filter((f) => !(f.type === item.type && f.uid === item.uid));
      return [item, ...prev];
    });
  };

  const isFavorite = (type: FavoriteItem['type'], uid: string) =>
    favorites.some((f) => f.type === type && f.uid === uid);

  const areas = useMemo(() => overview?.areas || [], [overview]);
  const rtTotalVehicles = useMemo(
    () => rtFeeds.reduce((sum, f) => sum + f.vehicleCount, 0),
    [rtFeeds]
  );

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-100">
      {/* Top Navigation Bar */}
      <HeaderBar
        activeRegion={activeRegion}
        overview={overview}
        regions={regions}
        timeSim={timeSim}
        lang={lang}
        mobileView={mobileView}
        isSettingsOpen={activeTab === 'settings'}
        onChangeRegion={handleRegionChange}
        onChangeTimeSim={setTimeSim}
        onResetTimeSim={resetTimeSim}
        onChangeLang={handleChangeLang}
        onToggleSettings={handleToggleSettings}
        onToggleMobileView={() => setMobileView((v) => (v === 'list' ? 'map' : 'list'))}
      />

      {/* Main Split Workspace */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Query & Dynamic Sidebar */}
        <aside
          className={`w-full md:w-[410px] lg:w-[430px] bg-slate-50 border-r border-slate-200 flex flex-col shrink-0 z-20 ${
            mobileView === 'map' ? 'hidden md:flex' : 'flex'
          }`}
        >
          <SidebarTabs
            activeTab={activeTab}
            rtTotalVehicles={rtTotalVehicles}
            favoritesCount={favorites.length + savedPlaces.length}
            onSelectTab={handleSelectTab}
          />

          {/* View: Multi-Modal Trip Planner & Lazy Sidebar Panels */}
          <Suspense fallback={<PanelFallback />}>
            {activeTab === 'plan' ? (
            <TripPlannerPanel
              regionId={activeRegion}
              regionBounds={overview?.region?.bounds}
              popularPresets={overview?.popularPresets}
              timeSim={timeSim}
              onChangeTimeSim={setTimeSim}
              onResetTimeSim={resetTimeSim}
              selectedItinerary={selectedItinerary}
              mapPickMode={mapPickMode}
              pickedMapPoint={pickedMapPoint}
              savedPlaces={savedPlaces}
              incomingPlace={plannerTargetPlace}
              isSavedPlace={isSavedPlace}
              onToggleSavedPlace={toggleSavedPlace}
              onAddCustomPlace={addCustomPlace}
              onSelectItinerary={setSelectedItinerary}
              onStartMapPick={(slot) => {
                setMapPickMode(slot);
                if (slot) setMobileView('map');
              }}
              onOpenTrainStation={(stationId) => {
                setSelectedItinerary(null);
                handleSelectTrainStation(stationId, 0);
              }}
              onOpenStop={(stopUid) => {
                setSelectedItinerary(null);
                handleSelectStop(stopUid);
              }}
            />
          ) : selectedRoute && activeTab === 'routes' ? (
            <RouteTracker
              detail={selectedRoute}
              directionIdx={selectedDirectionIdx}
              lang={lang}
              isFavorite={isFavorite('route', selectedRoute.route.routeUid)}
              onChangeDirection={setSelectedDirectionIdx}
              onBack={() => setSelectedRoute(null)}
              onToggleFavorite={() =>
                toggleFavorite({
                  type: 'route',
                  uid: selectedRoute.route.routeUid,
                  nameZh: selectedRoute.route.longNameZh,
                  nameJa: selectedRoute.route.longNameJa,
                  operatorNameZh: selectedRoute.route.operatorNameZh,
                  color: selectedRoute.route.color,
                })
              }
              onSelectStop={handleSelectStop}
              onFocusCoords={(lat, lon, zoom) => {
                setFlyTarget({ lat, lon, zoom: zoom ?? 15, ts: Date.now() });
                setMobileView('map');
              }}
            />
          ) : selectedStop && activeTab === 'stops' ? (
            <StopBoard
              data={selectedStop}
              lang={lang}
              isFavorite={isFavorite('stop', selectedStop.stop.stopUid)}
              onBack={() => setSelectedStop(null)}
              onToggleFavorite={() =>
                toggleFavorite({
                  type: 'stop',
                  uid: selectedStop.stop.stopUid,
                  nameZh: selectedStop.stop.nameZh,
                  nameJa: selectedStop.stop.nameJa,
                  operatorNameZh: selectedStop.stop.operatorNameZh,
                  color: selectedStop.stop.operatorColor,
                })
              }
              onSelectStop={handleSelectStop}
              onSelectRoute={handleSelectRoute}
              onFocusStop={() => {
                setFlyTarget({
                  lat: selectedStop.stop.lat,
                  lon: selectedStop.stop.lon,
                  zoom: 16,
                  ts: Date.now(),
                });
                setMobileView('map');
              }}
            />
          ) : activeTab === 'trains' ? (
            <TrainPanel
              regionId={activeRegion}
              lang={lang}
              timeSim={timeSim}
              selectedStation={selectedTrainStation}
              selectedLine={selectedTrainLine}
              directSearch={selectedTrainDirect}
              loadingDetail={loadingDetail}
              isFavoriteStation={(stationId) => isFavorite('train_station', stationId)}
              onSelectStation={handleSelectTrainStation}
              onClearStation={() => setSelectedTrainStation(null)}
              onSelectLine={handleSelectTrainLine}
              onClearLine={() => setSelectedTrainLine(null)}
              onSearchDirect={handleSearchDirectTrain}
              onClearDirect={() => setSelectedTrainDirect(null)}
              onToggleFavoriteStation={(st) =>
                toggleFavorite({
                  type: 'train_station',
                  uid: st.stationId,
                  nameZh: `${st.nameZh}駅`,
                  nameJa: `${st.nameJa}駅`,
                  operatorNameZh: st.operatorNameZh,
                  color: st.lineColor || '#009944',
                })
              }
              onSearchNearbyBus={handleSearchNearbyAtCenter}
              onFocusCoords={(lat, lon, zoom) => {
                setFlyTarget({ lat, lon, zoom: zoom ?? 14, ts: Date.now() });
                setMobileView('map');
              }}
            />
          ) : activeTab === 'realtime' ? (
            <RealtimePanel
              feeds={rtFeeds}
              loading={isRefreshing}
              onRefresh={() => refreshLiveState({ forceRt: true, manual: true })}
              onFocusVehicle={(lat, lon) => {
                setFlyTarget({ lat, lon, zoom: 13, ts: Date.now() });
                setMobileView('map');
              }}
            />
          ) : activeTab === 'favorites' ? (
            <FavoritesPanel
              lang={lang}
              favorites={favorites}
              savedPlaces={savedPlaces}
              onPlanToPlace={(pl) => {
                setPlannerTargetPlace({ place: pl, slot: 'to', ts: Date.now() });
                setActiveTab('plan');
              }}
              onFocusCoords={(lat, lon, zoom) => {
                setFlyTarget({ lat, lon, zoom: zoom ?? 16, ts: Date.now() });
                setMobileView('map');
              }}
              onToggleSavedPlace={toggleSavedPlace}
              onSelectRoute={handleSelectRoute}
              onSelectTrainStation={(stationId) => handleSelectTrainStation(stationId, 0)}
              onSelectStop={handleSelectStop}
              onToggleFavorite={toggleFavorite}
            />
          ) : activeTab === 'settings' ? (
            <SettingsPanel
              prefs={userPrefs}
              activeRegion={activeRegion}
              regions={regions}
              favoritesCount={favorites.length}
              savedPlacesCount={savedPlaces.length}
              onUpdatePrefs={updateUserPrefs}
              onResetPrefs={handleResetPrefs}
              onApplyDefaultPageNow={(tab) => {
                handleSelectTab(tab);
                setMobileView('list');
              }}
              onSwitchRegionNow={(regionId) => {
                handleRegionChange(regionId);
              }}
              onBack={() => setActiveTab(lastNonSettingsTabRef.current || userPrefs.defaultTab)}
            />
          ) : (
            <BusBrowsePanel
              activeTab={activeTab === 'stops' ? 'stops' : 'routes'}
              lang={lang}
              searchQuery={searchQuery}
              selectedArea={selectedArea}
              selectedOperator={selectedOperator}
              areas={areas}
              operators={operators}
              routes={routes}
              stops={stops}
              loadingList={loadingList}
              loadingDetail={loadingDetail}
              onChangeSearchQuery={setSearchQuery}
              onSelectArea={handleAreaChange}
              onSelectOperator={setSelectedOperator}
              onSelectRoute={handleSelectRoute}
              onSelectStop={handleSelectStop}
            />
          )}
          </Suspense>
        </aside>

        {/* Right Interactive Live Map (deferred on mobile until opened) */}
        <main
          className={`flex-1 relative ${
            mobileView === 'list' ? 'hidden md:block' : 'block'
          }`}
        >
          {shouldMountMap ? (
            <Suspense fallback={<MapFallback />}>
              <BusMap
                vehicles={vehicles}
                selectedRoute={selectedRoute}
                selectedDirectionIdx={selectedDirectionIdx}
                selectedStop={selectedStop}
                selectedTrainStation={selectedTrainStation}
                selectedTrainLine={selectedTrainLine}
                selectedTrainDirect={selectedTrainDirect}
                selectedItinerary={selectedItinerary}
                mapPickMode={mapPickMode}
                nearbyStops={nearbyStops}
                quickCities={overview?.quickCities}
                lang={lang}
                flyTarget={flyTarget}
                lastRefreshedAt={lastRefreshedAt}
                autoRefreshPaused={timeSim.enabled}
                isRefreshing={isRefreshing}
                onManualRefresh={() =>
                  refreshLiveState({ forceRt: true, manual: true, includeTrains: true })
                }
                onBoundsChange={handleMapBoundsChange}
                onSelectRoute={handleSelectRoute}
                onSelectStop={handleSelectStop}
                onSelectTrainStation={(stationId) => handleSelectTrainStation(stationId, 0)}
                onSearchNearbyAtCenter={handleSearchNearbyAtCenter}
                onMapPickPoint={(lat, lon) => {
                  if (!mapPickMode) return;
                  setPickedMapPoint({ slot: mapPickMode, lat, lon, ts: Date.now() });
                  setMapPickMode(null);
                  setMobileView('list');
                }}
                onCancelMapPick={() => {
                  setMapPickMode(null);
                  setMobileView('list');
                }}
              />
            </Suspense>
          ) : null}
        </main>
      </div>
    </div>
  );
}
