import type {
  OverviewResponse,
  OperatorItem,
  RegionInfo,
  RouteSummary,
  RouteLiveDetail,
  StopSummary,
  StopLiveArrivals,
  LiveVehicle,
  RealtimeFeedSnapshot,
  TimeSimConfig,
  TrainOperationStatus,
  TrainOverviewResponse,
  TrainStationSummary,
  TrainStationTimetableResponse,
  TrainLineSummary,
  TrainLineTimetableResponse,
  TrainDirectSearchResponse,
  TrainFareInfo,
  PlaceItem,
  TripPlanPreference,
  TripPlanResponse,
} from './types';

function appendSimParams(params: URLSearchParams, sim?: TimeSimConfig) {
  if (sim?.enabled) {
    if (sim.date) params.set('date', sim.date);
    if (sim.time) params.set('time', sim.time);
  }
}

function regionBase(regionId = 'hokkaido'): string {
  return `/api/regions/${encodeURIComponent(regionId || 'hokkaido')}`;
}

export function buildRegionStreamUrl(regionId: string, subPath: string): string {
  return `${regionBase(regionId)}/stream/${subPath}`;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`API ${res.status}: ${res.statusText}`);
  }
  return res.json();
}

export async function getRegions(): Promise<{ regions: RegionInfo[] }> {
  return fetchJson('/api/regions');
}

export async function getRegionOverview(
  regionId = 'hokkaido',
  sim?: TimeSimConfig
): Promise<OverviewResponse> {
  const params = new URLSearchParams();
  appendSimParams(params, sim);
  const qs = params.toString();
  return fetchJson(`${regionBase(regionId)}/overview${qs ? `?${qs}` : ''}`);
}

export async function getHokkaidoOverview(
  sim?: TimeSimConfig,
  regionId = 'hokkaido'
): Promise<OverviewResponse> {
  return getRegionOverview(regionId, sim);
}

export async function getHokkaidoOperators(
  area = 'all',
  regionId = 'hokkaido'
): Promise<{ operators: OperatorItem[] }> {
  return fetchJson(`${regionBase(regionId)}/operators?area=${encodeURIComponent(area)}`);
}

export async function searchRoutes(opts: {
  regionId?: string;
  q?: string;
  area?: string;
  operator?: string;
  limit?: number;
}): Promise<{ routes: RouteSummary[]; count: number }> {
  const params = new URLSearchParams();
  if (opts.q) params.set('q', opts.q);
  if (opts.area && opts.area !== 'all') params.set('area', opts.area);
  if (opts.operator) params.set('operator', opts.operator);
  if (opts.limit) params.set('limit', String(opts.limit));
  return fetchJson(`${regionBase(opts.regionId)}/routes?${params.toString()}`);
}

export async function getRouteDetail(
  routeUid: string,
  sim?: TimeSimConfig,
  regionId = 'hokkaido'
): Promise<RouteLiveDetail> {
  const params = new URLSearchParams();
  appendSimParams(params, sim);
  const qs = params.toString();
  return fetchJson(
    `${regionBase(regionId)}/routes/${encodeURIComponent(routeUid)}${qs ? `?${qs}` : ''}`
  );
}

export async function searchStops(opts: {
  regionId?: string;
  q?: string;
  area?: string;
  operator?: string;
  lat?: number;
  lon?: number;
  radius?: number;
  limit?: number;
}): Promise<{ stops: StopSummary[]; count: number }> {
  const params = new URLSearchParams();
  if (opts.q) params.set('q', opts.q);
  if (opts.area && opts.area !== 'all') params.set('area', opts.area);
  if (opts.operator) params.set('operator', opts.operator);
  if (opts.lat !== undefined && opts.lon !== undefined) {
    params.set('lat', String(opts.lat));
    params.set('lon', String(opts.lon));
  }
  if (opts.radius) params.set('radius', String(opts.radius));
  if (opts.limit) params.set('limit', String(opts.limit));
  return fetchJson(`${regionBase(opts.regionId)}/stops?${params.toString()}`);
}

export async function getStopArrivals(
  stopUid: string,
  sim?: TimeSimConfig,
  regionId = 'hokkaido'
): Promise<StopLiveArrivals> {
  const params = new URLSearchParams();
  appendSimParams(params, sim);
  const qs = params.toString();
  return fetchJson(
    `${regionBase(regionId)}/stops/${encodeURIComponent(stopUid)}/arrivals${qs ? `?${qs}` : ''}`
  );
}

export async function getLiveVehicles(opts: {
  regionId?: string;
  area?: string;
  operator?: string;
  routeUid?: string;
  bbox?: [number, number, number, number];
  limit?: number;
  sim?: TimeSimConfig;
}): Promise<{
  count: number;
  gtfsRtCount: number;
  scheduleCount: number;
  vehicles: LiveVehicle[];
}> {
  const params = new URLSearchParams();
  if (opts.area && opts.area !== 'all') params.set('area', opts.area);
  if (opts.operator) params.set('operator', opts.operator);
  if (opts.routeUid) params.set('routeUid', opts.routeUid);
  if (opts.bbox) params.set('bbox', opts.bbox.map((n) => n.toFixed(4)).join(','));
  if (opts.limit) params.set('limit', String(opts.limit));
  appendSimParams(params, opts.sim);
  return fetchJson(`${regionBase(opts.regionId)}/vehicles?${params.toString()}`);
}

export async function getRealtimeGtfsRt(
  refresh = false,
  regionId = 'hokkaido'
): Promise<{ feeds: RealtimeFeedSnapshot[]; vehicles: LiveVehicle[] }> {
  return fetchJson(`${regionBase(regionId)}/realtime/gtfs-rt${refresh ? '?refresh=1' : ''}`);
}

// === Regional Train Timetable API ===

export async function getTrainOperationStatusApi(regionId = 'hokkaido'): Promise<{
  operationStatus: TrainOperationStatus;
}> {
  return fetchJson(`${regionBase(regionId)}/trains/status`);
}

export async function getTrainOverview(
  sim?: TimeSimConfig,
  regionId = 'hokkaido'
): Promise<TrainOverviewResponse> {
  const params = new URLSearchParams();
  appendSimParams(params, sim);
  const qs = params.toString();
  return fetchJson(`${regionBase(regionId)}/trains/overview${qs ? `?${qs}` : ''}`);
}

export const getTrainsOverview = getTrainOverview;

export async function searchTrainStations(opts: {
  regionId?: string;
  q?: string;
  area?: string;
  lat?: number;
  lon?: number;
  radius?: number;
  limit?: number;
}): Promise<{ stations: TrainStationSummary[]; count: number }> {
  const params = new URLSearchParams();
  if (opts.q) params.set('q', opts.q);
  if (opts.area && opts.area !== 'all' && opts.area !== 'express') params.set('area', opts.area);
  if (opts.lat !== undefined && opts.lon !== undefined) {
    params.set('lat', String(opts.lat));
    params.set('lon', String(opts.lon));
  }
  if (opts.radius) params.set('radius', String(opts.radius));
  if (opts.limit) params.set('limit', String(opts.limit));
  return fetchJson(`${regionBase(opts.regionId)}/trains/stations?${params.toString()}`);
}

export async function getTrainStationTimetable(
  stationId: string,
  opts: { regionId?: string; dirIdx?: number; sim?: TimeSimConfig } = {}
): Promise<TrainStationTimetableResponse> {
  const params = new URLSearchParams();
  if (opts.dirIdx !== undefined) params.set('dirIdx', String(opts.dirIdx));
  appendSimParams(params, opts.sim);
  const qs = params.toString();
  return fetchJson(
    `${regionBase(opts.regionId)}/trains/stations/${encodeURIComponent(stationId)}/timetable${qs ? `?${qs}` : ''}`
  );
}

export async function getTrainLines(opts: {
  regionId?: string;
  area?: string;
  q?: string;
}): Promise<{ lines: TrainLineSummary[]; count: number }> {
  const params = new URLSearchParams();
  if (opts.area && opts.area !== 'all' && opts.area !== 'express') params.set('area', opts.area);
  if (opts.q) params.set('q', opts.q);
  const qs = params.toString();
  return fetchJson(`${regionBase(opts.regionId)}/trains/lines${qs ? `?${qs}` : ''}`);
}

export async function getTrainLineTimetable(
  lineId: string,
  opts: { regionId?: string; direction?: 'down' | 'up'; sim?: TimeSimConfig } = {}
): Promise<TrainLineTimetableResponse> {
  const params = new URLSearchParams();
  if (opts.direction) params.set('direction', opts.direction);
  appendSimParams(params, opts.sim);
  const qs = params.toString();
  return fetchJson(
    `${regionBase(opts.regionId)}/trains/lines/${encodeURIComponent(lineId)}/timetable${qs ? `?${qs}` : ''}`
  );
}

export async function searchDirectTrainsApi(
  fromStationId: string,
  toStationId: string,
  sim?: TimeSimConfig,
  regionId = 'hokkaido'
): Promise<TrainDirectSearchResponse> {
  const params = new URLSearchParams({ from: fromStationId, to: toStationId });
  appendSimParams(params, sim);
  return fetchJson(`${regionBase(regionId)}/trains/search?${params.toString()}`);
}

export async function getTrainFareApi(
  from: string,
  to: string,
  sim?: TimeSimConfig,
  regionId = 'hokkaido'
): Promise<{
  from: { nameJa: string; nameZh: string };
  to: { nameJa: string; nameZh: string };
  fare: TrainFareInfo;
}> {
  const params = new URLSearchParams({ from, to });
  appendSimParams(params, sim);
  return fetchJson(`${regionBase(regionId)}/trains/fare?${params.toString()}`);
}

export async function searchPlacesApi(opts: {
  regionId?: string;
  q?: string;
  category?: string;
  lat?: number;
  lon?: number;
  limit?: number;
  sort?: 'relevance' | 'distance';
}): Promise<{ places: PlaceItem[]; count: number }> {
  const params = new URLSearchParams();
  if (opts.q) params.set('q', opts.q);
  if (opts.category && opts.category !== 'all') params.set('category', opts.category);
  if (opts.lat !== undefined && opts.lon !== undefined) {
    params.set('lat', String(opts.lat));
    params.set('lon', String(opts.lon));
  }
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.sort === 'distance') params.set('sort', 'distance');
  return fetchJson(`${regionBase(opts.regionId)}/places?${params.toString()}`);
}

export async function planHokkaidoTripsApi(opts: {
  regionId?: string;
  fromLat: number;
  fromLon: number;
  fromName: string;
  toLat: number;
  toLon: number;
  toName: string;
  preference?: TripPlanPreference;
  sim?: TimeSimConfig;
}): Promise<TripPlanResponse> {
  const params = new URLSearchParams({
    fromLat: String(opts.fromLat),
    fromLon: String(opts.fromLon),
    fromName: opts.fromName,
    toLat: String(opts.toLat),
    toLon: String(opts.toLon),
    toName: opts.toName,
  });
  if (opts.preference && opts.preference !== 'best') {
    params.set('preference', opts.preference);
  }
  appendSimParams(params, opts.sim);
  return fetchJson(`${regionBase(opts.regionId)}/plan?${params.toString()}`);
}
