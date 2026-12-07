export type DisplayLang = 'zh-ja' | 'ja' | 'en';

export interface RegionBounds {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface QuickCityItem {
  label: string;
  lat: number;
  lon: number;
  zoom: number;
  badge?: string;
}

export interface TripPresetItem {
  label: string;
  tag: string;
  from: PlaceItem;
  to: PlaceItem;
}

export interface RegionInfo {
  id: string;
  nameZh: string;
  nameJa: string;
  nameEn: string;
  status: 'active' | 'planned';
  center: [number, number];
  zoom: number;
  bounds?: RegionBounds;
  descriptionZh: string;
}

export interface AreaInfo {
  id: string;
  nameZh: string;
  nameJa: string;
  nameEn: string;
  center: [number, number];
  zoom: number;
}

export interface JstContext {
  dateStr: string;
  isoDate: string;
  weekday: string;
  timeStr: string;
  secondsOfDay: number;
  isSimulated: boolean;
}

export interface OverviewResponse {
  region: RegionInfo;
  areas: AreaInfo[];
  quickCities?: QuickCityItem[];
  popularPresets?: TripPresetItem[];
  jst: JstContext;
  stats: {
    operators: number;
    routes: number;
    stops: number;
    trips: number;
    trainStations?: number;
    trainLines?: number;
    realtimeFeeds: number;
    realtimeVehicles: number;
  };
}

export interface OperatorItem {
  operator_id: string;
  region_id: string;
  area_id: string;
  name_ja: string;
  name_zh: string;
  name_en: string;
  color: string;
  url: string;
  phone: string;
  source_name: string;
  feed_start_date: string;
  feed_end_date: string;
  has_gtfs_rt: number;
  route_count: number;
  stop_count: number;
  trip_count: number;
  updated_at: string;
}

export interface RouteSummary {
  routeUid: string;
  operatorId: string;
  operatorNameZh: string;
  operatorNameJa: string;
  areaId: string;
  shortName: string;
  longNameJa: string;
  longNameZh: string;
  longNameEn: string;
  color: string;
  tripCount: number;
  isLiveSource?: boolean;
}

export interface RouteTimelineStop {
  index: number;
  stopUid: string;
  stopId: string;
  sequence: number;
  nameJa: string;
  nameZh: string;
  nameEn: string;
  lat: number;
  lon: number;
  platformCode: string;
  fareFromOrigin: number | null;
  externalTimetableUrl?: string;
  nextArrival: {
    tripUid: string;
    arrivalSec: number;
    arrivalTime: string;
    scheduledTime?: string;
    etaMinutes: number;
    delaySec?: number | null;
    isRealtimeAdjusted?: boolean;
    stopsAway?: number;
    isRunning: boolean;
  } | null;
  approachingBuses: {
    id: string;
    tripUid: string;
    source: 'gtfs-schedule' | 'gtfs-rt';
    lat: number;
    lon: number;
    bearing: number;
    nextStopUid: string;
    nextStopNameJa: string;
    nextStopNameZh: string;
    etaMinutes: number;
    statusZh: string;
    headsignJa: string;
    headsignZh: string;
  }[];
}

export interface RouteDirection {
  key: string;
  labelZh: string;
  labelJa: string;
  originZh: string;
  destinationZh: string;
  tripCountToday: number;
  upcomingTripCount: number;
  activeBusCount: number;
  activeBuses: RouteTimelineStop['approachingBuses'];
  stops: RouteTimelineStop[];
}

export interface RouteLiveDetail {
  route: {
    routeUid: string;
    operatorId: string;
    operatorNameZh: string;
    operatorNameJa: string;
    operatorNameEn: string;
    operatorUrl: string;
    operatorPhone: string;
    areaId: string;
    shortName: string;
    longNameJa: string;
    longNameZh: string;
    longNameEn: string;
    color: string;
    isLiveWebSource?: boolean;
  };
  jst: JstContext;
  calendarFallback: boolean;
  liveSourceLabel?: string;
  directions: RouteDirection[];
}

export interface StopSummary {
  stopUid: string;
  operatorId: string;
  operatorNameZh: string;
  operatorNameJa: string;
  operatorColor: string;
  areaId: string;
  nameJa: string;
  nameZh: string;
  nameEn: string;
  lat: number;
  lon: number;
  platformCode: string;
  distanceKm: number | null;
}

export interface StopLiveArrivals {
  stop: {
    stopUid: string;
    operatorId: string;
    operatorNameZh: string;
    operatorNameJa: string;
    operatorColor: string;
    areaId: string;
    nameJa: string;
    nameZh: string;
    nameEn: string;
    lat: number;
    lon: number;
    platformCode: string;
    directionHint?: string;
  };
  jst: JstContext;
  calendarFallback: boolean;
  externalTimetableUrl?: string;
  siblings: {
    stopUid: string;
    operatorId: string;
    operatorNameZh: string;
    operatorColor: string;
    platformCode: string;
    directionHint?: string;
    nameJa: string;
    nameZh: string;
  }[];
  servingRoutes: {
    routeUid: string;
    nameZh: string;
    nameJa: string;
    color: string;
  }[];
  upcoming: {
    tripUid: string;
    routeUid: string;
    routeShortName: string;
    routeNameZh: string;
    routeNameJa: string;
    routeColor: string;
    headsignJa: string;
    headsignZh: string;
    departureTime: string;
    scheduledTime?: string;
    etaMinutes: number;
    delaySec?: number | null;
    isRealtimeAdjusted?: boolean;
    statusZh: string;
    isRunning: boolean;
  }[];
  timetableByHour: Record<
    string,
    {
      time: string;
      minute: string;
      routeUid: string;
      routeNameZh: string;
      routeNameJa: string;
      headsignZh: string;
      headsignJa: string;
      color: string;
    }[]
  >;
  totalDeparturesToday: number;
}

export interface LiveVehicle {
  id: string;
  source: 'gtfs-rt' | 'gtfs-schedule';
  operatorId: string;
  operatorNameZh: string;
  operatorNameJa: string;
  operatorColor: string;
  areaId: string;
  routeUid: string | null;
  routeId?: string;
  routeShortName?: string;
  routeNameZh: string;
  routeNameJa: string;
  routeNameEn?: string;
  tripUid?: string;
  tripId?: string;
  vehicleLabel?: string;
  headsignJa?: string;
  headsignZh?: string;
  lat: number;
  lon: number;
  bearing: number;
  speedKmh?: number | null;
  statusCode: string;
  statusZh: string;
  statusJa: string;
  delaySec?: number | null;
  nextStopUid?: string;
  nextStopNameJa?: string;
  nextStopNameZh?: string;
  nextArrivalTime?: string;
  etaMinutes?: number;
  progressPct?: number;
  timestamp?: string;
}

export interface RealtimeFeedSnapshot {
  id: string;
  nameZh: string;
  nameJa: string;
  nameEn: string;
  areaId: string;
  color: string;
  sourceName: string;
  vehiclePositionsUrl: string;
  tripUpdatesUrl: string;
  center: [number, number];
  vehicleCount: number;
  tripUpdateCount: number;
  lastUpdatedAt: string | null;
  headerTimestamp: string | null;
  error: string | null;
  vehicles: LiveVehicle[];
  tripUpdates: {
    entityId: string;
    tripId: string;
    routeId: string;
    delaySec: number;
    stopCount: number;
    nextStopId: string;
  }[];
}

export interface FavoriteItem {
  type: 'route' | 'stop' | 'train_station';
  uid: string;
  nameZh: string;
  nameJa: string;
  operatorNameZh: string;
  color: string;
}

export interface TimeSimConfig {
  enabled: boolean;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
}

// === Hokkaido Train Timetable Types ===

export interface TrainOperationStatus {
  updatedAtJa: string;
  hasDisruption: boolean;
  statusZh: string;
  summaryJa: string;
  areaStatus: {
    sapporo: number;
    doO: number;
    doNan: number;
    doHoku: number;
    doTo: number;
    shinkansen: number;
  };
  officialUrl: string;
}

export interface TrainStationSummary {
  stationId: string;
  areaId: string;
  operatorId: string;
  operatorNameZh: string;
  nameJa: string;
  nameZh: string;
  nameKana: string;
  nameEn: string;
  stationCode: string;
  lineColor: string;
  lat: number;
  lon: number;
  isMajor: number;
  directionCount: number;
  lineSummary?: string[];
  distanceKm?: number | null;
}

export interface TrainOverviewResponse {
  jst: JstContext;
  stats: {
    stations: number;
    lines: number;
    byArea: Record<string, number>;
  };
  operationStatus: TrainOperationStatus;
  featuredStations: TrainStationSummary[];
}

export interface TrainFareInfo {
  distanceKm: number | null;
  baseFare: number | null;
  expressFee: number | null;
  rapidReservedFee: number | null;
  greenFee: number | null;
}

export interface TrainFareSummary {
  baseFare: number;
  surcharge: number;
  totalFare: number;
  optionalReservedFee: number | null;
  greenFee: number | null;
  labelZh: string;
}

export interface TrainRemainingStop {
  stationId: string | null;
  nameJa: string;
  nameZh: string;
  arrTime: string | null;
  depTime: string | null;
  displayTime: string;
  minutesFromDep: number | null;
}

export interface TrainDepartureItem {
  time: string;
  hour: string;
  minute: string;
  secOfDay: number;
  typeJa: string;
  typeZh: string;
  typeShort: string;
  typeColor: string;
  destJa: string;
  destZh: string;
  destShort: string;
  lineColor: string;
  etaMinutes?: number;
  statusZh?: string;
  trainNo?: string;
  trainNameZh?: string;
  category?: 'shinkansen' | 'express' | 'rapid' | 'local';
  seatBadges?: TrainSeatBadge[];
  platformNo?: string;
  platformStationZh?: string;
  remainingStops?: TrainRemainingStop[];
  terminusArrTime?: string;
  totalMinutesToTerminus?: number | null;
}

export interface TrainStationFacilities {
  hasMidoriWindow: boolean;
  midoriHours: string;
  hasKitaca: boolean;
  hasLocker: boolean;
  hasTalkingMachine: boolean;
  barrierFreeUrl: string;
}

export interface TrainSeatBadge {
  code: string;
  labelZh: string;
  color: string;
}

export interface LiveTrainMarker {
  trainNo: string;
  trainNameZh: string;
  category: 'shinkansen' | 'express' | 'rapid' | 'local';
  color: string;
  destinationZh: string;
  lat: number;
  lon: number;
  prevStopZh: string;
  nextStopZh: string;
  nextStopTime: string;
  etaMinutes: number;
}

export interface TrainStationTimetableResponse {
  station: {
    stationId: string;
    areaId: string;
    operatorId: string;
    operatorNameZh: string;
    nameJa: string;
    nameZh: string;
    nameKana: string;
    nameEn: string;
    stationCode: string;
    lineColor: string;
    lat: number;
    lon: number;
    isMajor: number;
    facilities?: TrainStationFacilities;
  };
  jst: JstContext;
  activeDirIdx: number;
  directions: {
    index: number;
    label: string;
    labelZh: string;
    lineName: string;
    lineNameZh: string;
    directionName: string;
    directionNameZh: string;
  }[];
  directionNameJa: string;
  directionNameZh: string;
  officialUrl: string;
  dateFallback: boolean;
  legends: {
    destinations: { shortName: string; fullNameJa: string; fullNameZh: string }[];
    types: { shortName: string; fullNameJa: string; fullNameZh: string; color: string }[];
  };
  upcoming: TrainDepartureItem[];
  timetableByHour: Record<string, TrainDepartureItem[]>;
  totalDeparturesToday: number;
}

export interface TrainLineSummary {
  id: string;
  areaId: string;
  operatorNameZh: string;
  category: 'shinkansen' | 'express' | 'rapid' | 'local' | 'isaribi';
  categoryLabelZh: string;
  nameZh: string;
  nameJa: string;
  sectionZh: string;
  downLabelZh: string;
  upLabelZh: string;
  color: string;
  featured: boolean;
}

export interface TrainLineTimetableResponse {
  line: Omit<TrainLineSummary, 'featured'>;
  direction: 'down' | 'up';
  directionLabelZh: string;
  jst: JstContext;
  dateFallback: boolean;
  officialUrl: string;
  stations: {
    stationId: string | null;
    nameJa: string;
    nameZh: string;
    stationCode: string;
    lat: number | null;
    lon: number | null;
  }[];
  liveTrains?: LiveTrainMarker[];
  trains: {
    trainNo: string;
    trainNameJa: string;
    trainNameZh: string;
    category: 'shinkansen' | 'express' | 'rapid' | 'local';
    color: string;
    originJa: string;
    originZh: string;
    destinationJa: string;
    destinationZh: string;
    firstDepTime: string;
    firstDepSec: number;
    lastArrTime: string;
    lastArrSec: number;
    durationMin: number | null;
    operatingNote: string;
    seatBadges?: TrainSeatBadge[];
    platformNo?: string;
    platformStationZh?: string;
    isRunning: boolean;
    isUpcoming: boolean;
    etaMinutes: number | null;
    stops: {
      stationId: string | null;
      nameJa: string;
      nameZh: string;
      arrTime: string | null;
      depTime: string | null;
      displayTime: string;
      minutesFromDep?: number | null;
    }[];
  }[];
  totalTrains: number;
  runningCount: number;
}

export interface TrainDirectSearchResponse {
  from: {
    stationId: string;
    areaId: string;
    nameJa: string;
    nameZh: string;
    stationCode: string;
    lineColor: string;
    lat: number;
    lon: number;
  };
  to: {
    stationId: string;
    areaId: string;
    nameJa: string;
    nameZh: string;
    stationCode: string;
    lineColor: string;
    lat: number;
    lon: number;
  };
  jst: JstContext;
  dateFallback: boolean;
  fareInfo?: TrainFareInfo | null;
  transferHintZh?: string;
  stations: {
    stationId: string | null;
    nameJa: string;
    nameZh: string;
    stationCode: string;
    lat: number | null;
    lon: number | null;
  }[];
  liveTrains: LiveTrainMarker[];
  trains: {
    trainNo: string;
    trainNameJa: string;
    trainNameZh: string;
    category: 'shinkansen' | 'express' | 'rapid' | 'local';
    color: string;
    lineId: string;
    lineNameZh: string;
    operatorNameZh: string;
    depTime: string;
    depSec: number;
    arrTime: string;
    arrSec: number;
    durationMin: number | null;
    stopCount: number;
    seatBadges: TrainSeatBadge[];
    platformNo: string;
    platformStationZh: string;
    operatingNote: string;
    destinationZh: string;
    fare?: TrainFareSummary | null;
    isRunning: boolean;
    isUpcoming: boolean;
    etaMinutes: number | null;
    stops: {
      stationId: string | null;
      nameJa: string;
      nameZh: string;
      arrTime: string | null;
      depTime: string | null;
      displayTime: string;
      minutesFromDep?: number | null;
    }[];
  }[];
  totalTrains: number;
  upcomingCount: number;
  runningCount: number;
}

export interface PlaceItem {
  id: string;
  kind: 'poi' | 'train' | 'subway' | 'tram' | 'bus' | 'osm' | 'gps' | 'map' | 'custom';
  category?: string;
  nameZh: string;
  nameJa: string;
  nameEn?: string;
  subtitle: string;
  badge: string;
  color: string;
  lat: number;
  lon: number;
  areaId?: string;
  stationId?: string;
  stopUid?: string;
  distanceKm?: number | null;
}

export interface TripPlanLegEndpoint {
  nameZh: string;
  nameJa: string;
  lat: number;
  lon: number;
  stationId?: string | null;
  stopUid?: string | null;
}

export interface TripPlanLeg {
  mode: 'walk' | 'train' | 'subway' | 'tram' | 'bus';
  category?: string;
  color: string;
  operatorId: string;
  operatorNameZh: string;
  routeUid?: string | null;
  lineId?: string | null;
  routeNameZh: string;
  trainNo: string;
  headsign: string;
  seatBadges?: TrainSeatBadge[];
  platformNo?: string;
  depTime: string;
  arrTime: string;
  depSec: number;
  arrSec: number;
  durationMin: number;
  distanceM: number;
  stopCount: number;
  fareYen?: number;
  fareNoteZh?: string;
  from: TripPlanLegEndpoint;
  to: TripPlanLegEndpoint;
  stops?: {
    nameZh: string;
    nameJa: string;
    time: string;
    stationId?: string | null;
    stopUid?: string | null;
  }[];
  polyline: [number, number][];
  googleMapsWalkUrl?: string;
}

export interface TripItinerary {
  id: string;
  depTime: string;
  arrTime: string;
  depSec: number;
  arrSec: number;
  totalDurationMin: number;
  totalWalkMin: number;
  transfers: number;
  totalFareYen: number | null;
  isEstimatedFare: boolean;
  badges: string[];
  modes: string[];
  legs: TripPlanLeg[];
  googleMapsUrl: string;
}

export type TripPlanPreference =
  | 'best'
  | 'earliest'
  | 'fewest_transfers'
  | 'less_walking'
  | 'cheapest'
  | 'bus_preferred'
  | 'rail_preferred';

export interface TripPlanResponse {
  from: TripPlanLegEndpoint;
  to: TripPlanLegEndpoint;
  jst: JstContext;
  preference?: TripPlanPreference;
  directDistanceKm: number;
  itineraries: TripItinerary[];
  count: number;
  hakobusHintZh?: string;
}
