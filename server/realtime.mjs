import crypto from 'node:crypto';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { getActiveRegionPlugins } from '../regions/registry.mjs';
import { getRegionDb } from './db.mjs';

const { transit_realtime } = GtfsRealtimeBindings;

const STATUS_LABELS = {
  0: { code: 'INCOMING_AT', zh: '即將進站', ja: 'まもなく到着', en: 'Incoming' },
  1: { code: 'STOPPED_AT', zh: '停靠站牌中', ja: '停車中', en: 'Stopped at stop' },
  2: { code: 'IN_TRANSIT_TO', zh: '行駛中', ja: '走行中', en: 'In transit' },
};

const feedState = new Map();
const feedDigests = new Map();
const realtimeListeners = new Set();

export function subscribeRealtimeUpdates(listener) {
  realtimeListeners.add(listener);
  return () => realtimeListeners.delete(listener);
}

function emitRealtimeUpdate(payload) {
  for (const listener of realtimeListeners) {
    try {
      listener(payload);
    } catch {
      // isolate listener errors
    }
  }
}

async function fetchProtobuf(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'JPBus-Hokkaido/1.0 (GTFS-RT Consumer)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const arrBuf = await res.arrayBuffer();
    const buf = new Uint8Array(arrBuf);
    if (buf.length === 0) return null;
    return transit_realtime.FeedMessage.decode(buf);
  } finally {
    clearTimeout(timer);
  }
}

function getAllRealtimeFeeds(regionId = null) {
  const feeds = [];
  for (const plugin of getActiveRegionPlugins()) {
    if (regionId && plugin.id !== regionId) continue;
    for (const f of plugin.realtimeFeeds || []) {
      feeds.push(f.regionId ? f : { ...f, regionId: plugin.id });
    }
  }
  return feeds;
}

function lookupStaticTrip(operatorId, tripId, regionId = 'hokkaido') {
  if (!tripId) return null;
  try {
    const db = getRegionDb(regionId);
    return db
      .prepare(
        `SELECT t.trip_uid, t.route_uid, t.headsign_ja, t.headsign_zh,
                r.short_name, r.long_name_ja, r.long_name_zh, r.color
         FROM trips t
         JOIN routes r ON t.route_uid = r.route_uid
         WHERE t.operator_id = ? AND t.trip_id = ?
         LIMIT 1`
      )
      .get(operatorId, tripId);
  } catch {
    return null;
  }
}

export async function pollRealtimeFeed(feed) {
  const existing = feedState.get(feed.id) || {
    feed,
    vehicles: [],
    tripUpdates: [],
    lastUpdatedAt: null,
    headerTimestamp: null,
    error: null,
  };

  try {
    const [vpMsg, tuMsg] = await Promise.all([
      feed.vehiclePositionsUrl ? fetchProtobuf(feed.vehiclePositionsUrl).catch(() => null) : null,
      feed.tripUpdatesUrl ? fetchProtobuf(feed.tripUpdatesUrl).catch(() => null) : null,
    ]);

    const delayByTrip = new Map();
    const tripUpdates = [];

    if (tuMsg && Array.isArray(tuMsg.entity)) {
      for (const ent of tuMsg.entity) {
        const tu = ent.tripUpdate;
        if (!tu) continue;
        const tripId = tu.trip?.tripId || '';
        const routeId = tu.trip?.routeId || '';
        const stUpdates = (tu.stopTimeUpdate || []).map((stu) => ({
          stopSequence: stu.stopSequence ?? null,
          stopId: stu.stopId || '',
          arrivalDelay: stu.arrival?.delay ?? null,
          departureDelay: stu.departure?.delay ?? null,
        }));
        const latestDelay =
          stUpdates.find((s) => s.arrivalDelay !== null)?.arrivalDelay ??
          stUpdates.find((s) => s.departureDelay !== null)?.departureDelay ??
          tu.delay ??
          0;
        if (tripId) {
          delayByTrip.set(tripId, latestDelay);
        }
        tripUpdates.push({
          entityId: ent.id,
          tripId,
          routeId,
          delaySec: latestDelay,
          stopCount: stUpdates.length,
          nextStopId: stUpdates[0]?.stopId || '',
          nextStopSequence: stUpdates[0]?.stopSequence ?? null,
          timestamp: tu.timestamp ? Number(tu.timestamp) : null,
        });
      }
    }

    const vehicles = [];
    if (vpMsg && Array.isArray(vpMsg.entity)) {
      for (const ent of vpMsg.entity) {
        const vp = ent.vehicle;
        if (!vp || !vp.position) continue;
        const lat = Number(vp.position.latitude);
        const lon = Number(vp.position.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;

        const tripId = vp.trip?.tripId || '';
        const routeId = vp.trip?.routeId || '';
        const delaySec = delayByTrip.has(tripId) ? delayByTrip.get(tripId) : null;
        const statusInfo = STATUS_LABELS[vp.currentStatus ?? 2] || STATUS_LABELS[2];
        const tsNum = vp.timestamp ? Number(vp.timestamp) : null;
        const parsedTripLabel = tripId ? tripId.replace(/_/g, ' ') : '';
        const staticMatch = lookupStaticTrip(feed.id, tripId, feed.regionId || 'hokkaido');

        const rawLabel = vp.vehicle?.label || '';
        const rawPlate = vp.vehicle?.licensePlate || '';
        const rawId = vp.vehicle?.id || ent.id;
        const vehicleLabel =
          rawPlate || (rawLabel && rawLabel !== 'IchigoBUS' ? rawLabel : rawId);

        vehicles.push({
          id: `rt:${feed.id}:${rawId}`,
          source: 'gtfs-rt',
          regionId: feed.regionId || 'hokkaido',
          operatorId: feed.id,
          operatorNameZh: feed.nameZh,
          operatorNameJa: feed.nameJa,
          operatorColor: staticMatch?.color || feed.color,
          areaId: feed.areaId,
          routeUid: staticMatch?.route_uid || (routeId ? `${feed.id}:${routeId}` : null),
          routeId,
          routeShortName: staticMatch?.short_name || '',
          routeNameZh:
            staticMatch?.long_name_zh ||
            staticMatch?.long_name_ja ||
            (routeId ? `路線 ${routeId}` : parsedTripLabel || feed.nameZh),
          routeNameJa:
            staticMatch?.long_name_ja ||
            (routeId ? `系統 ${routeId}` : parsedTripLabel || feed.nameJa),
          headsignZh: staticMatch?.headsign_zh || staticMatch?.headsign_ja || '',
          headsignJa: staticMatch?.headsign_ja || '',
          tripId,
          vehicleLabel,
          lat,
          lon,
          bearing: Number.isFinite(vp.position.bearing) ? Number(vp.position.bearing) : 0,
          speedKmh: Number.isFinite(vp.position.speed) ? Math.round(vp.position.speed * 3.6) : null,
          currentStopId: vp.stopId || '',
          currentStopSequence: vp.currentStopSequence ?? null,
          statusCode: statusInfo.code,
          statusZh: statusInfo.zh,
          statusJa: statusInfo.ja,
          delaySec,
          timestamp: tsNum ? new Date(tsNum * 1000).toISOString() : new Date().toISOString(),
        });
      }
    }

    const headerTs = vpMsg?.header?.timestamp
      ? new Date(Number(vpMsg.header.timestamp) * 1000).toISOString()
      : new Date().toISOString();

    feedState.set(feed.id, {
      feed,
      vehicles,
      tripUpdates,
      lastUpdatedAt: new Date().toISOString(),
      headerTimestamp: headerTs,
      error: null,
    });

    const digest = crypto
      .createHash('sha1')
      .update(
        JSON.stringify({
          headerTimestamp: headerTs,
          vehicles: vehicles.map((v) => [
            v.id,
            v.lat,
            v.lon,
            v.bearing,
            v.currentStopSequence,
            v.statusCode,
            v.delaySec,
          ]),
          tripUpdates: tripUpdates.map((tu) => [tu.tripId, tu.delaySec, tu.nextStopSequence]),
        })
      )
      .digest('hex');

    if (feedDigests.get(feed.id) !== digest) {
      feedDigests.set(feed.id, digest);
      emitRealtimeUpdate({
        operatorId: feed.id,
        regionId: feed.regionId || 'hokkaido',
        headerTimestamp: headerTs,
        ts: Date.now(),
      });
    }
  } catch (err) {
    feedState.set(feed.id, {
      ...existing,
      lastUpdatedAt: new Date().toISOString(),
      error: err.message,
    });
  }
}

export async function pollAllRealtimeFeeds({ regionId = null } = {}) {
  const feeds = getAllRealtimeFeeds(regionId);
  await Promise.all(feeds.map((f) => pollRealtimeFeed(f)));
}

let pollTimer = null;
export function startRealtimePoller() {
  if (pollTimer) return;
  pollAllRealtimeFeeds().catch(() => {});
  pollTimer = setInterval(() => {
    pollAllRealtimeFeeds().catch(() => {});
  }, 10000);
}

export function getRealtimeSnapshot({ regionId = null } = {}) {
  const feeds = [];
  const allVehicles = [];
  for (const feed of getAllRealtimeFeeds(regionId)) {
    const st = feedState.get(feed.id);
    if (st) {
      feeds.push({
        id: feed.id,
        regionId: feed.regionId || 'hokkaido',
        nameZh: feed.nameZh,
        nameJa: feed.nameJa,
        nameEn: feed.nameEn,
        areaId: feed.areaId,
        color: feed.color,
        sourceName: feed.sourceName,
        vehiclePositionsUrl: feed.vehiclePositionsUrl,
        tripUpdatesUrl: feed.tripUpdatesUrl,
        center: feed.center,
        vehicleCount: st.vehicles.length,
        tripUpdateCount: st.tripUpdates.length,
        lastUpdatedAt: st.lastUpdatedAt,
        headerTimestamp: st.headerTimestamp,
        error: st.error,
        vehicles: st.vehicles,
        tripUpdates: st.tripUpdates,
      });
      allVehicles.push(...st.vehicles);
    }
  }
  return { feeds, vehicles: allVehicles };
}

/**
 * Returns a Map<tripId, { delaySec, vehicle }> for a given operator's live GTFS-RT feed
 * so static GTFS-JP ETA calculations can apply real-time delay adjustments and real GPS coordinates.
 */
export function getRealtimeTripMap(operatorId) {
  const map = new Map();
  const st = feedState.get(operatorId);
  if (!st) return map;

  for (const tu of st.tripUpdates || []) {
    if (!tu.tripId) continue;
    map.set(tu.tripId, {
      delaySec: Number.isFinite(tu.delaySec) ? tu.delaySec : 0,
      nextStopSequence: Number.isFinite(tu.nextStopSequence) ? tu.nextStopSequence : null,
      vehicle: null,
    });
  }
  for (const v of st.vehicles || []) {
    if (!v.tripId) continue;
    const prev = map.get(v.tripId);
    map.set(v.tripId, {
      delaySec:
        Number.isFinite(v.delaySec) ? v.delaySec : prev ? prev.delaySec : 0,
      nextStopSequence:
        Number.isFinite(v.currentStopSequence) && v.currentStopSequence > 0
          ? v.currentStopSequence
          : prev?.nextStopSequence ?? null,
      vehicle: v,
    });
  }
  return map;
}
