import { useEffect, useRef, useState } from 'react';
import { getTrainOperationStatusApi, planHokkaidoTripsApi } from '../api';
import type {
  PlaceItem,
  RegionBounds,
  TimeSimConfig,
  TrainOperationStatus,
  TripItinerary,
  TripPlanPreference,
  TripPlanResponse,
  TripPresetItem,
} from '../types';
import {
  INITIAL_CUSTOM_DRAFT,
  buildSharePlanPath,
  copyTextToClipboard,
  createGpsPlace,
  createMapPickedPlace,
  parseSharePlanSearch,
  resolveCustomPlaceDraft,
  type CustomPlaceDraft,
} from './planner/plannerHelpers';
import { CustomPlaceForm } from './planner/CustomPlaceForm';
import { PlaceSearchDrawer } from './planner/PlaceSearchDrawer';
import { PlannerIdleView } from './planner/PlannerIdleView';
import { PlannerInputCard } from './planner/PlannerInputCard';
import { PlannerResultsView } from './planner/PlannerResultsView';
import { TrainDisruptionBanner } from './planner/TrainDisruptionBanner';
import { usePlaceAutocomplete } from './planner/usePlaceAutocomplete';

interface TripPlannerPanelProps {
  regionId?: string;
  regionBounds?: RegionBounds;
  popularPresets?: TripPresetItem[];
  timeSim: TimeSimConfig;
  onChangeTimeSim: (next: TimeSimConfig) => void;
  onResetTimeSim: () => void;
  selectedItinerary: TripItinerary | null;
  mapPickMode: 'from' | 'to' | 'custom' | null;
  pickedMapPoint: { slot: 'from' | 'to' | 'custom'; lat: number; lon: number; ts: number } | null;
  savedPlaces: PlaceItem[];
  incomingPlace: { place: PlaceItem; slot: 'from' | 'to'; ts: number } | null;
  isSavedPlace: (id: string) => boolean;
  onToggleSavedPlace: (place: PlaceItem) => void;
  onAddCustomPlace: (place: PlaceItem) => void;
  onSelectItinerary: (it: TripItinerary | null) => void;
  onStartMapPick: (slot: 'from' | 'to' | 'custom' | null) => void;
  onOpenTrainStation: (stationId: string) => void;
  onOpenStop: (stopUid: string) => void;
}

export function TripPlannerPanel({
  regionId = 'hokkaido',
  regionBounds,
  popularPresets,
  timeSim,
  onChangeTimeSim,
  onResetTimeSim,
  selectedItinerary,
  mapPickMode,
  pickedMapPoint,
  savedPlaces,
  incomingPlace,
  isSavedPlace,
  onToggleSavedPlace,
  onAddCustomPlace,
  onSelectItinerary,
  onStartMapPick,
  onOpenTrainStation,
  onOpenStop,
}: TripPlannerPanelProps) {
  const [fromPlace, setFromPlace] = useState<PlaceItem | null>(null);
  const [toPlace, setToPlace] = useState<PlaceItem | null>(null);
  const [activeSlot, setActiveSlot] = useState<'from' | 'to' | null>(null);
  const [slotQuery, setSlotQuery] = useState('');
  const [placeCategory, setPlaceCategory] = useState<string>('all');
  const [placeSort, setPlaceSort] = useState<'relevance' | 'distance'>('relevance');

  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customDraft, setCustomDraft] = useState<CustomPlaceDraft>(INITIAL_CUSTOM_DRAFT);

  const [planResult, setPlanResult] = useState<TripPlanResponse | null>(null);
  const [planPreference, setPlanPreference] = useState<TripPlanPreference>('best');
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [planError, setPlanError] = useState<string>('');
  const [expandedStopsLegKey, setExpandedStopsLegKey] = useState<string | null>(null);
  const [trainStatus, setTrainStatus] = useState<TrainOperationStatus | null>(null);
  const planReqIdRef = useRef(0);
  const skipTimeSimKeyRef = useRef<string | null>(null);

  const executePlan = async (
    origin: PlaceItem,
    dest: PlaceItem,
    prefOverride?: TripPlanPreference,
    simOverride?: TimeSimConfig
  ) => {
    const reqId = ++planReqIdRef.current;
    const activePref = prefOverride ?? planPreference;
    const activeSim = simOverride ?? timeSim;
    setLoadingPlan(true);
    setPlanError('');
    setExpandedStopsLegKey(null);
    try {
      const res = await planHokkaidoTripsApi({
        regionId,
        fromLat: origin.lat,
        fromLon: origin.lon,
        fromName: origin.nameZh,
        toLat: dest.lat,
        toLon: dest.lon,
        toName: dest.nameZh,
        preference: activePref,
        sim: activeSim,
      });
      if (reqId !== planReqIdRef.current) return;
      setPlanResult(res);
      onSelectItinerary(res.itineraries[0] || null);
    } catch (err) {
      if (reqId !== planReqIdRef.current) return;
      setPlanError(err instanceof Error ? err.message : '路線規劃暫時無法連線');
      setPlanResult(null);
      onSelectItinerary(null);
    } finally {
      if (reqId === planReqIdRef.current) {
        setLoadingPlan(false);
      }
    }
  };

  const clearPlanState = () => {
    planReqIdRef.current += 1;
    setLoadingPlan(false);
    setPlanError('');
    setPlanResult(null);
    onSelectItinerary(null);
  };

  const applyPlaceToSlot = (slot: 'from' | 'to', place: PlaceItem) => {
    if (slot === 'from') {
      setFromPlace(place);
      if (toPlace) executePlan(place, toPlace);
    } else {
      setToPlace(place);
      if (fromPlace) executePlan(fromPlace, place);
    }
  };

  const setCustomCoords = (lat: number, lon: number) => {
    setCustomDraft((prev) => ({
      ...prev,
      lat,
      lon,
      coordsInput: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
      error: '',
    }));
  };

  // Receive place sent from Favorites tab ("去這裡")
  useEffect(() => {
    if (!incomingPlace) return;
    applyPlaceToSlot(incomingPlace.slot, incomingPlace.place);
    setActiveSlot(null);
    setShowCustomForm(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingPlace]);

  // Sync map click selection back into origin, destination, or custom place creator
  useEffect(() => {
    if (!pickedMapPoint) return;
    if (pickedMapPoint.slot === 'custom') {
      setCustomCoords(pickedMapPoint.lat, pickedMapPoint.lon);
      setShowCustomForm(true);
      return;
    }
    applyPlaceToSlot(
      pickedMapPoint.slot,
      createMapPickedPlace(pickedMapPoint.lat, pickedMapPoint.lon)
    );
    setActiveSlot(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedMapPoint]);

  // Unified place autocomplete (saved/custom + curated POIs + stations + stops + OSM chains)
  const { suggestions, loadingPlaces, effectivePlaceSort } = usePlaceAutocomplete({
    regionId,
    activeSlot,
    slotQuery,
    placeCategory,
    placeSort,
    fromPlace,
    savedPlaces,
  });

  // Fetch regional rail operation status & reset planner state on region switch
  const prevRegionRef = useRef(regionId);
  useEffect(() => {
    let cancelled = false;
    if (prevRegionRef.current !== regionId) {
      prevRegionRef.current = regionId;
      setFromPlace(null); setToPlace(null); setActiveSlot(null); clearPlanState();
    }
    getTrainOperationStatusApi(regionId)
      .then((res) => { if (!cancelled) setTrainStatus(res.operationStatus); })
      .catch(() => { if (!cancelled) setTrainStatus(null); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionId]);

  // On mount: hydrate shared itinerary deep link (if present)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const parsed = parseSharePlanSearch(window.location.search, regionBounds);
    if (!parsed) return;
    setFromPlace(parsed.from); setToPlace(parsed.to); setPlanPreference(parsed.preference);
    const simOverride: TimeSimConfig | undefined = parsed.sim
      ? { enabled: true, date: parsed.sim.date, time: parsed.sim.time }
      : undefined;
    if (simOverride) {
      skipTimeSimKeyRef.current = `${simOverride.enabled}|${simOverride.date}|${simOverride.time}`;
      onChangeTimeSim(simOverride);
    }
    executePlan(parsed.from, parsed.to, parsed.preference, simOverride);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-plan automatically when simulated time changes and both endpoints exist
  useEffect(() => {
    const key = `${timeSim.enabled}|${timeSim.date}|${timeSim.time}`;
    if (skipTimeSimKeyRef.current === key) {
      skipTimeSimKeyRef.current = null;
      return;
    }
    if (fromPlace && toPlace) executePlan(fromPlace, toPlace);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeSim.enabled, timeSim.date, timeSim.time]);

  const handleSharePlan = async (): Promise<boolean> => {
    if (!fromPlace || !toPlace || typeof window === 'undefined') return false;
    const path = buildSharePlanPath({ from: fromPlace, to: toPlace, preference: planPreference, timeSim, regionId });
    return copyTextToClipboard(`${window.location.origin}${path}`);
  };

  const handleUseGps = (slot: 'from' | 'to' | 'custom') => {
    const reportError = (msg: string) => {
      if (slot === 'custom') setCustomDraft((prev) => ({ ...prev, error: msg }));
      else setPlanError(msg);
    };
    if (!navigator.geolocation) {
      reportError('此裝置不支援 GPS 定位');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (slot === 'custom') {
          setCustomCoords(pos.coords.latitude, pos.coords.longitude);
          return;
        }
        applyPlaceToSlot(slot, createGpsPlace(pos.coords.latitude, pos.coords.longitude));
        setActiveSlot(null);
      },
      () => reportError('無法取得 GPS 定位，請確認瀏覽器定位權限或改用地圖點選'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handlePickPlace = (place: PlaceItem) => {
    if (!activeSlot) return;
    applyPlaceToSlot(activeSlot, place);
    setActiveSlot(null);
    setSlotQuery('');
  };

  const handleSwap = () => {
    const prevFrom = fromPlace;
    const prevTo = toPlace;
    setFromPlace(prevTo);
    setToPlace(prevFrom);
    if (prevTo && prevFrom) executePlan(prevTo, prevFrom);
  };

  const handleSaveCustomPlace = () => {
    const resolved = resolveCustomPlaceDraft(customDraft, regionBounds);
    if (!resolved.place) {
      setCustomDraft((prev) => ({ ...prev, error: resolved.error }));
      return;
    }
    onAddCustomPlace(resolved.place);
    setShowCustomForm(false);
    setCustomDraft(INITIAL_CUSTOM_DRAFT);
    // If user opened the creator while picking a slot, fill it immediately
    if (activeSlot) {
      applyPlaceToSlot(activeSlot, resolved.place);
      setActiveSlot(null);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PlannerInputCard
        fromPlace={fromPlace}
        toPlace={toPlace}
        activeSlot={activeSlot}
        showCustomForm={showCustomForm}
        planPreference={planPreference}
        loadingPlan={loadingPlan}
        mapPickMode={mapPickMode}
        timeSim={timeSim}
        onChangeTimeSim={onChangeTimeSim}
        onResetTimeSim={onResetTimeSim}
        onToggleCustomForm={() => {
          setShowCustomForm((v) => !v);
          setCustomDraft((prev) => ({ ...prev, error: '' }));
          onStartMapPick(null);
        }}
        onToggleSlot={(slot) => {
          setShowCustomForm(false);
          setActiveSlot(activeSlot === slot ? null : slot);
          setSlotQuery('');
          onStartMapPick(null);
        }}
        onClearFrom={() => {
          setFromPlace(null);
          clearPlanState();
        }}
        onClearTo={() => {
          setToPlace(null);
          clearPlanState();
        }}
        onSwap={handleSwap}
        onChangePreference={(next) => {
          setPlanPreference(next);
          if (fromPlace && toPlace) executePlan(fromPlace, toPlace, next);
        }}
        onReplan={() => {
          if (fromPlace && toPlace) executePlan(fromPlace, toPlace);
        }}
        onCancelMapPick={() => onStartMapPick(null)}
      />

      {/* Main Content Area: Custom Place Creator OR Slot Search Drawer OR Plan Results OR Presets */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {showCustomForm ? (
          <CustomPlaceForm
            regionBounds={regionBounds}
            customName={customDraft.name}
            customCatId={customDraft.catId}
            customCoordsInput={customDraft.coordsInput}
            customLat={customDraft.lat}
            customLon={customDraft.lon}
            customFormError={customDraft.error}
            onChangeName={(name) => setCustomDraft((prev) => ({ ...prev, name }))}
            onChangeCatId={(catId) => setCustomDraft((prev) => ({ ...prev, catId }))}
            onChangeCoordsInput={(coordsInput, parsed) =>
              setCustomDraft((prev) => ({
                ...prev,
                coordsInput,
                lat: parsed ? parsed.lat : null,
                lon: parsed ? parsed.lon : null,
                error: parsed ? '' : prev.error,
              }))
            }
            onStartMapPick={() => onStartMapPick('custom')}
            onUseGps={() => handleUseGps('custom')}
            onSave={handleSaveCustomPlace}
            onClose={() => setShowCustomForm(false)}
          />
        ) : activeSlot ? (
          <PlaceSearchDrawer
            activeSlot={activeSlot}
            originPlace={activeSlot === 'to' ? fromPlace : null}
            sortMode={effectivePlaceSort}
            slotQuery={slotQuery}
            placeCategory={placeCategory}
            suggestions={suggestions}
            savedPlacesCount={savedPlaces.length}
            loadingPlaces={loadingPlaces}
            isSavedPlace={isSavedPlace}
            onChangeQuery={setSlotQuery}
            onChangeCategory={setPlaceCategory}
            onToggleSortMode={() =>
              setPlaceSort((prev) => (prev === 'distance' ? 'relevance' : 'distance'))
            }
            onUseGps={() => handleUseGps(activeSlot)}
            onStartMapPick={() => {
              onStartMapPick(activeSlot);
              setActiveSlot(null);
            }}
            onOpenCustomForm={() => setShowCustomForm(true)}
            onPickPlace={handlePickPlace}
            onToggleSavedPlace={onToggleSavedPlace}
          />
        ) : (
          <>
            <TrainDisruptionBanner
              status={trainStatus}
              onPreferBus={() => {
                setPlanPreference('bus_preferred');
                if (fromPlace && toPlace) executePlan(fromPlace, toPlace, 'bus_preferred');
              }}
            />

            {(planError || loadingPlan || planResult) && (
              <PlannerResultsView
                planError={planError}
                loadingPlan={loadingPlan}
                planResult={planResult}
                selectedItinerary={selectedItinerary}
                expandedStopsLegKey={expandedStopsLegKey}
                onSelectItinerary={onSelectItinerary}
                onToggleStopsLeg={(legKey) =>
                  setExpandedStopsLegKey((prev) => (prev === legKey ? null : legKey))
                }
                onOpenTrainStation={onOpenTrainStation}
                onOpenStop={onOpenStop}
                onSharePlan={fromPlace && toPlace ? handleSharePlan : undefined}
              />
            )}

            {!loadingPlan && !planResult && (
              <PlannerIdleView
                regionId={regionId}
                popularPresets={popularPresets}
                savedPlaces={savedPlaces}
                fromPlace={fromPlace}
                onPickSavedAsFrom={(pl) => applyPlaceToSlot('from', pl)}
                onPickSavedAsTo={(pl) => applyPlaceToSlot('to', pl)}
                onPickPreset={(from, to) => {
                  setFromPlace(from);
                  setToPlace(to);
                  executePlan(from, to);
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
