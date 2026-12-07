import crypto from 'node:crypto';
import { getJstContext, getRouteLiveDetail, getStopLiveArrivals } from './dynamics.mjs';
import { getRealtimeSnapshot, subscribeRealtimeUpdates } from './realtime.mjs';
import { getRegionPlugin } from '../regions/registry.mjs';

const HEARTBEAT_MS = 25000;
const MAX_SSE_CLIENTS = 250;

function sha1Json(obj) {
  return crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex');
}

/**
 * Computes a stable digest of meaningful live fields (ignoring volatile clock seconds)
 * so unchanged payloads are never pushed twice over SSE.
 */
export function computeLivePayloadHash(kind, data) {
  if (!data) return 'null';
  if (kind === 'route') {
    return sha1Json(
      (data.directions || []).map((d) => ({
        key: d.key,
        activeBuses: (d.activeBuses || []).map((b) => [
          b.id,
          Math.round((b.lat || 0) * 10000),
          Math.round((b.lon || 0) * 10000),
          b.nextStopUid,
          b.etaMinutes,
          b.statusZh,
        ]),
        stops: (d.stops || []).map((s) => [
          s.stopUid,
          s.nextArrival?.arrivalTime || '',
          s.nextArrival?.etaMinutes ?? null,
          s.nextArrival?.delaySec ?? null,
          (s.approachingBuses || []).length,
        ]),
      }))
    );
  }
  if (kind === 'stop') {
    return sha1Json({
      upcoming: (data.upcoming || []).map((u) => [
        u.routeUid,
        u.arrivalTime,
        u.etaMinutes,
        u.delaySec ?? null,
        u.isRealtime ? 1 : 0,
        u.statusZh || '',
      ]),
      routeCount: (data.servingRoutes || []).length,
    });
  }
  if (kind === 'realtime') {
    return sha1Json(
      (data.feeds || []).map((f) => ({
        id: f.id,
        headerTimestamp: f.headerTimestamp,
        error: f.error,
        vehicles: (f.vehicles || []).map((v) => [
          v.id,
          v.lat,
          v.lon,
          v.bearing,
          v.currentStopSequence,
          v.statusCode,
          v.delaySec,
        ]),
        tripUpdates: (f.tripUpdates || []).map((tu) => [
          tu.tripId,
          tu.delaySec,
          tu.nextStopSequence,
        ]),
      }))
    );
  }
  return sha1Json(data);
}

/**
 * Shared topic-based SSE hub:
 * - Multiple clients viewing the same route/stop/realtime feed share ONE evaluation timer and ONE hash.
 * - Pushes `event: update` ONLY when live content hash actually changes.
 * - Immediately pushes on GTFS-RT upstream updates for matching operators.
 * - Automatically tears down timers when the last client disconnects.
 */
export function createLiveStreamHub({ db }) {
  const channels = new Map(); // channelKey -> { kind, targetId, operatorId, clients: Set<res>, lastHash, lastPayloadStr, timer, heartbeat, refreshing }
  let totalClients = 0;

  async function computeChannelData(kind, targetId, regionId = 'hokkaido') {
    const jst = getJstContext();
    const region = getRegionPlugin(regionId);
    if (kind === 'route') {
      if (region?.operatorHooks?.isCustomRoute?.(targetId)) {
        return await region.operatorHooks.getRouteLiveDetail(db, targetId, jst);
      }
      return getRouteLiveDetail(db, targetId, jst, { regionId });
    }
    if (kind === 'stop') {
      if (region?.operatorHooks?.isCustomStop?.(targetId)) {
        return await region.operatorHooks.getStopLiveArrivals(db, targetId, jst);
      }
      return getStopLiveArrivals(db, targetId, jst, { regionId });
    }
    if (kind === 'realtime') {
      return getRealtimeSnapshot({ regionId });
    }
    return null;
  }

  function writeSseEvent(res, eventName, payloadStr) {
    if (res.writableEnded || res.destroyed) return false;
    try {
      res.write(`event: ${eventName}\ndata: ${payloadStr}\n\n`);
      return true;
    } catch {
      return false;
    }
  }

  function writeHeartbeat(ch) {
    for (const res of [...ch.clients]) {
      if (res.writableEnded || res.destroyed) {
        removeClient(ch.key, res);
        continue;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        removeClient(ch.key, res);
      }
    }
  }

  async function evaluateChannel(ch, { forceBroadcast = false } = {}) {
    if (ch.refreshing || ch.clients.size === 0) return;
    ch.refreshing = true;
    try {
      const data = await computeChannelData(ch.kind, ch.targetId, ch.regionId);
      if (!data) {
        if (forceBroadcast) {
          for (const res of [...ch.clients]) {
            writeSseEvent(res, 'not_found', JSON.stringify({ error: 'Not found' }));
          }
        }
        return;
      }
      const nextHash = computeLivePayloadHash(ch.kind, data);
      if (!forceBroadcast && nextHash === ch.lastHash) {
        return; // Unchanged — transmit 0 bytes!
      }
      const payloadStr = JSON.stringify(data);
      ch.lastHash = nextHash;
      ch.lastPayloadStr = payloadStr;
      for (const res of [...ch.clients]) {
        const ok = writeSseEvent(res, 'update', payloadStr);
        if (!ok) removeClient(ch.key, res);
      }
    } catch (err) {
      // Non-fatal: keep stream alive and retry on next tick
      if (forceBroadcast) {
        const errStr = JSON.stringify({ error: err?.message || 'Upstream unavailable' });
        for (const res of [...ch.clients]) {
          writeSseEvent(res, 'stream_error', errStr);
        }
      }
    } finally {
      ch.refreshing = false;
    }
  }

  function removeClient(channelKey, res) {
    const ch = channels.get(channelKey);
    if (!ch || !ch.clients.has(res)) return;
    ch.clients.delete(res);
    totalClients = Math.max(0, totalClients - 1);
    if (ch.clients.size === 0) {
      clearInterval(ch.timer);
      clearInterval(ch.heartbeat);
      channels.delete(channelKey);
    }
  }

  function getOrCreateChannel(kind, targetId, regionId = 'hokkaido') {
    const key = kind === 'realtime' ? `realtime:${regionId}` : `${regionId}:${kind}:${targetId}`;
    let ch = channels.get(key);
    if (ch) return ch;

    const operatorId =
      kind === 'realtime' ? '*' : String(targetId || '').split(':')[0] || '';
    const pollMs = kind === 'route' ? 12000 : kind === 'stop' ? 15000 : 20000;

    ch = {
      key,
      regionId,
      kind,
      targetId,
      operatorId,
      clients: new Set(),
      lastHash: null,
      lastPayloadStr: null,
      refreshing: false,
      timer: null,
      heartbeat: null,
    };

    ch.timer = setInterval(() => {
      evaluateChannel(ch, { forceBroadcast: false });
    }, pollMs);
    ch.timer.unref();

    ch.heartbeat = setInterval(() => {
      writeHeartbeat(ch);
    }, HEARTBEAT_MS);
    ch.heartbeat.unref();

    channels.set(key, ch);
    return ch;
  }

  // Subscribe to GTFS-RT upstream changes for sub-second push to matching channels
  const unsubscribeRt = subscribeRealtimeUpdates(({ operatorId, regionId }) => {
    for (const ch of channels.values()) {
      const matchesRealtime =
        ch.kind === 'realtime' && (!regionId || ch.regionId === regionId);
      if (matchesRealtime || ch.operatorId === operatorId) {
        evaluateChannel(ch, { forceBroadcast: false });
      }
    }
  });

  function subscribeHttp(req, res, { kind, targetId = '', regionId = 'hokkaido' }) {
    if (totalClients >= MAX_SSE_CLIENTS) {
      return res.status(503).json({ error: 'Too many active live streams' });
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const ch = getOrCreateChannel(kind, targetId, regionId);
    ch.clients.add(res);
    totalClients += 1;

    req.on('close', () => {
      removeClient(ch.key, res);
    });

    // Send cached snapshot immediately if available, or evaluate on first subscriber
    if (ch.lastPayloadStr) {
      writeSseEvent(res, 'update', ch.lastPayloadStr);
    } else {
      evaluateChannel(ch, { forceBroadcast: true });
    }
  }

  function getStats() {
    return {
      activeChannels: channels.size,
      activeClients: totalClients,
    };
  }

  function closeAll() {
    unsubscribeRt();
    for (const ch of channels.values()) {
      clearInterval(ch.timer);
      clearInterval(ch.heartbeat);
      for (const res of ch.clients) {
        try {
          res.end();
        } catch {
          // ignore
        }
      }
      ch.clients.clear();
    }
    channels.clear();
    totalClients = 0;
  }

  return {
    subscribeHttp,
    getStats,
    closeAll,
    // Exposed for unit testing immediate trigger
    _triggerOperatorUpdate(operatorId) {
      for (const ch of channels.values()) {
        if (ch.kind === 'realtime' || ch.operatorId === operatorId) {
          evaluateChannel(ch, { forceBroadcast: false });
        }
      }
    },
  };
}
