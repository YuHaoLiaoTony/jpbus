import { getRealtimeSnapshot, getRealtimeTripMap } from './realtime.mjs';

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function getJstContext(customDate = null, customTime = null) {
  const now = new Date();
  // Convert to Asia/Tokyo (UTC+9, no DST)
  const jstMs = now.getTime() + 9 * 3600 * 1000;
  const jstDate = new Date(jstMs);

  let y = jstDate.getUTCFullYear();
  let m = jstDate.getUTCMonth() + 1;
  let d = jstDate.getUTCDate();
  let hh = jstDate.getUTCHours();
  let mm = jstDate.getUTCMinutes();
  let ss = jstDate.getUTCSeconds();
  let isSimulated = false;

  if (customDate && /^\d{4}-\d{2}-\d{2}$/.test(customDate)) {
    const [cy, cm, cd] = customDate.split('-').map(Number);
    y = cy;
    m = cm;
    d = cd;
    isSimulated = true;
  }

  if (customTime && /^\d{1,2}:\d{2}(:\d{2})?$/.test(customTime)) {
    const parts = customTime.split(':').map(Number);
    hh = Math.min(27, Math.max(0, parts[0]));
    mm = Math.min(59, Math.max(0, parts[1]));
    ss = parts[2] ? Math.min(59, Math.max(0, parts[2])) : 0;
    isSimulated = true;
  }

  const dateObj = new Date(Date.UTC(y, m - 1, d));
  const weekday = WEEKDAYS[dateObj.getUTCDay()];
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = `${y}${pad(m)}${pad(d)}`;
  const isoDate = `${y}-${pad(m)}-${pad(d)}`;
  const timeStr = `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
  const secondsOfDay = hh * 3600 + mm * 60 + ss;

  return {
    dateStr,
    isoDate,
    weekday,
    timeStr,
    secondsOfDay,
    isSimulated,
  };
}

export function formatSecToHHMM(sec) {
  const totalMin = Math.floor(sec / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatRoundedSecToHHMM(sec) {
  const totalMin = Math.round(sec / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function projectPointOnSegment(lat, lon, a, b) {
  const cosLat = Math.cos(((a.lat + b.lat) * Math.PI) / 360);
  const dx = (b.lon - a.lon) * cosLat;
  const dy = b.lat - a.lat;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) {
    const px = (lon - a.lon) * cosLat;
    const py = lat - a.lat;
    return { frac: 0, distSq: px * px + py * py };
  }
  const px = (lon - a.lon) * cosLat;
  const py = lat - a.lat;
  const frac = Math.min(1, Math.max(0, (px * dx + py * dy) / lenSq));
  const cx = px - dx * frac;
  const cy = py - dy * frac;
  return { frac, distSq: cx * cx + cy * cy };
}

/**
 * Anchors a trip's live segment & effective delay using GTFS-RT live GPS coordinates
 * and stop sequence. Handles both standard GTFS-RT (currentStopSequence = upcoming stop)
 * and Hakodate-style GTFS-RT (currentStopSequence = last departed stop) by projecting
 * the live GPS point onto the adjacent segments.
 */
export function resolveRealtimeTripProgress(stList, rtInfo, nowSec) {
  if (!stList || stList.length === 0) return null;
  const baseDelay = Number.isFinite(rtInfo?.delaySec) ? rtInfo.delaySec : 0;
  const v = rtInfo?.vehicle || null;
  const rawSeq =
    Number.isFinite(v?.currentStopSequence) && v.currentStopSequence > 0
      ? v.currentStopSequence
      : Number.isFinite(rtInfo?.nextStopSequence) && rtInfo.nextStopSequence > 0
        ? rtInfo.nextStopSequence
        : null;

  if (rawSeq !== null) {
    let seqIdx = stList.findIndex((s) => s.stop_sequence >= rawSeq);
    if (seqIdx === -1) seqIdx = stList.length - 1;
    const isStopped = v?.statusCode === 'STOPPED_AT';
    const hasCoords =
      v &&
      Number.isFinite(v.lat) &&
      Number.isFinite(v.lon) &&
      Number.isFinite(stList[seqIdx]?.lat) &&
      Number.isFinite(stList[seqIdx]?.lon);

    let prevIdx = isStopped ? seqIdx : Math.max(0, seqIdx - 1);
    let nextIdx = seqIdx;
    let segFrac = isStopped ? 1 : 0.5;

    if (!isStopped && hasCoords && stList.length >= 2) {
      // Compare candidate segments: (seqIdx-1 -> seqIdx) vs (seqIdx -> seqIdx+1)
      const candidates = [];
      if (seqIdx > 0) {
        const p = projectPointOnSegment(v.lat, v.lon, stList[seqIdx - 1], stList[seqIdx]);
        candidates.push({ prevIdx: seqIdx - 1, nextIdx: seqIdx, ...p });
      }
      if (seqIdx + 1 < stList.length) {
        const p = projectPointOnSegment(v.lat, v.lon, stList[seqIdx], stList[seqIdx + 1]);
        candidates.push({ prevIdx: seqIdx, nextIdx: seqIdx + 1, ...p });
      }
      if (candidates.length > 0) {
        candidates.sort((a, b) => a.distSq - b.distSq);
        prevIdx = candidates[0].prevIdx;
        nextIdx = candidates[0].nextIdx;
        segFrac = candidates[0].frac;
      }
    }

    const prev = stList[prevIdx];
    const next = stList[nextIdx];
    const liveSeq = next.stop_sequence;

    // Derive physical delay from real GPS position along prev -> next
    let effectiveDelaySec = baseDelay;
    if (hasCoords) {
      const span = Math.max(0, next.arrival_sec - prev.departure_sec);
      const schedSecAtGps = prev.departure_sec + span * segFrac;
      const gpsDelaySec = Math.round(nowSec - schedSecAtGps);
      // Use GPS-derived delay (clamped to sane bounds) so approaching trams match real arrival time
      if (Math.abs(gpsDelaySec) <= 3600) {
        effectiveDelaySec = gpsDelaySec;
      }
    } else if (nowSec > next.arrival_sec + effectiveDelaySec) {
      effectiveDelaySec = nowSec - next.arrival_sec + (isStopped ? 0 : 25);
    }

    return {
      liveSeq,
      prev,
      next,
      effectiveDelaySec,
      isLiveSeqAnchored: true,
    };
  }

  // Fallback: schedule + delaySec interpolation
  let prev = stList[0];
  let next = stList[stList.length - 1];
  for (let i = 0; i < stList.length - 1; i++) {
    const pDep = stList[i].departure_sec + baseDelay;
    const pArr = stList[i].arrival_sec + baseDelay;
    const nArr = stList[i + 1].arrival_sec + baseDelay;
    if (nowSec >= pDep && nowSec <= nArr) {
      prev = stList[i];
      next = stList[i + 1];
      break;
    }
    if (nowSec >= pArr && nowSec <= pDep) {
      prev = stList[i];
      next = stList[i];
      break;
    }
    if (nowSec < pArr) {
      prev = stList[Math.max(0, i - 1)];
      next = stList[i];
      break;
    }
  }
  return {
    liveSeq: null,
    prev,
    next,
    effectiveDelaySec: baseDelay,
    isLiveSeqAnchored: false,
  };
}

function getStopDirectionHint(db, stopUid) {
  const rows = db
    .prepare(
      `SELECT DISTINCT t.headsign_zh, t.headsign_ja
       FROM stop_times st
       JOIN trips t ON st.trip_uid = t.trip_uid
       WHERE st.stop_uid = ?
       LIMIT 6`
    )
    .all(stopUid);
  const labels = [];
  for (const r of rows) {
    const raw = (r.headsign_zh || r.headsign_ja || '').replace(/（.*）/, '').trim();
    if (raw && !labels.includes(raw)) labels.push(raw);
    if (labels.length >= 2) break;
  }
  return labels.length > 0 ? `往 ${labels.join('・')}` : '';
}

export function computeBearing(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const toDeg = (rad) => (rad * 180) / Math.PI;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return (Math.round(toDeg(Math.atan2(y, x))) + 360) % 360;
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function getActiveServices(db, operatorId, dateStr, weekday) {
  const col = WEEKDAYS.includes(weekday) ? weekday : 'mon';
  const strictRows = db
    .prepare(
      `SELECT service_id FROM calendars
       WHERE operator_id = ? AND ${col} = 1 AND start_date <= ? AND end_date >= ?`
    )
    .all(operatorId, dateStr, dateStr);

  const active = new Set(strictRows.map((r) => r.service_id));

  const excRows = db
    .prepare(`SELECT service_id, exception_type FROM calendar_dates WHERE operator_id = ? AND date = ?`)
    .all(operatorId, dateStr);

  for (const e of excRows) {
    if (e.exception_type === 1) active.add(e.service_id);
    else if (e.exception_type === 2) active.delete(e.service_id);
  }

  if (active.size > 0) {
    return { serviceIds: [...active], fallback: false };
  }

  // Fallback 1: match day of week ignoring feed start/end date (for winter/transition schedules)
  const dowRows = db
    .prepare(`SELECT service_id FROM calendars WHERE operator_id = ? AND ${col} = 1`)
    .all(operatorId);
  if (dowRows.length > 0) {
    return { serviceIds: dowRows.map((r) => r.service_id), fallback: true };
  }

  // Fallback 2: any service_id for this operator
  const anyRows = db
    .prepare(`SELECT DISTINCT service_id FROM trips WHERE operator_id = ? LIMIT 10`)
    .all(operatorId);
  return { serviceIds: anyRows.map((r) => r.service_id), fallback: true };
}

function getAllActiveServicesByOperator(db, operatorIds, dateStr, weekday) {
  const map = new Map();
  for (const opId of operatorIds) {
    map.set(opId, getActiveServices(db, opId, dateStr, weekday));
  }
  return map;
}

export function getLiveVehicles(
  db,
  { regionId = 'hokkaido', area = 'all', operator = '', routeUid = '', bbox = null, limit = 260, jst }
) {
  const vehicles = [];

  // 1. Include Live GTFS-RT GPS vehicles (unless filtered to a different region/operator/route)
  const rt = getRealtimeSnapshot({ regionId });
  const rtActiveOperators = new Set();
  for (const v of rt.vehicles) {
    rtActiveOperators.add(v.operatorId);
    if (routeUid && v.routeUid !== routeUid) continue;
    if (operator && operator !== v.operatorId) continue;
    if (area && area !== 'all' && area !== v.areaId) continue;
    if (bbox) {
      const [south, west, north, east] = bbox;
      if (v.lat < south || v.lat > north || v.lon < west || v.lon > east) continue;
    }
    vehicles.push(v);
  }

  // 2. Query schedule-tracked live running trips across operators in the active region
  let opRows;
  if (routeUid) {
    opRows = db
      .prepare(
        `SELECT o.* FROM operators o JOIN routes r ON o.operator_id = r.operator_id WHERE r.route_uid = ? AND o.region_id = ?`
      )
      .all(routeUid, regionId);
  } else if (operator) {
    opRows = db
      .prepare(`SELECT * FROM operators WHERE operator_id = ? AND region_id = ?`)
      .all(operator, regionId);
  } else if (area && area !== 'all') {
    opRows = db
      .prepare(`SELECT * FROM operators WHERE region_id = ? AND area_id = ?`)
      .all(regionId, area);
  } else {
    opRows = db.prepare(`SELECT * FROM operators WHERE region_id = ?`).all(regionId);
  }

  // Skip schedule-interpolated vehicles for operators already emitting live GTFS-RT GPS
  opRows = opRows.filter((o) => !rtActiveOperators.has(o.operator_id));

  if (opRows.length === 0) return vehicles;

  const opMap = new Map(opRows.map((o) => [o.operator_id, o]));
  const serviceMap = getAllActiveServicesByOperator(
    db,
    opRows.map((o) => o.operator_id),
    jst.dateStr,
    jst.weekday
  );

  const nowSec = jst.secondsOfDay;
  const candidateTrips = [];

  for (const op of opRows) {
    const svc = serviceMap.get(op.operator_id);
    if (!svc || svc.serviceIds.length === 0) continue;
    const placeholders = svc.serviceIds.map(() => '?').join(',');
    const params = [op.operator_id, nowSec, nowSec, ...svc.serviceIds];
    let sql = `
      SELECT t.trip_uid, t.operator_id, t.route_uid, t.headsign_ja, t.headsign_zh, t.headsign_en,
             t.direction_id, t.first_dep_sec, t.last_arr_sec, t.stop_count,
             r.short_name, r.long_name_ja, r.long_name_zh, r.long_name_en, r.color
      FROM trips t
      JOIN routes r ON t.route_uid = r.route_uid
      WHERE t.operator_id = ?
        AND t.first_dep_sec <= ?
        AND t.last_arr_sec >= ?
        AND t.service_id IN (${placeholders})
    `;
    if (routeUid) {
      sql += ` AND t.route_uid = ?`;
      params.push(routeUid);
    }
    sql += ` LIMIT ?`;
    params.push(routeUid ? 40 : Math.max(25, Math.ceil(limit / Math.max(1, opRows.length)) + 15));

    const rows = db.prepare(sql).all(...params);
    for (const r of rows) {
      candidateTrips.push({ ...r, calendarFallback: svc.fallback });
    }
  }

  const stmtStops = db.prepare(`
    SELECT st.stop_sequence, st.arrival_sec, st.departure_sec,
           s.stop_uid, s.name_ja, s.name_zh, s.name_en, s.lat, s.lon, s.platform_code
    FROM stop_times st
    JOIN stops s ON st.stop_uid = s.stop_uid
    WHERE st.trip_uid = ?
    ORDER BY st.stop_sequence ASC
  `);

  for (const trip of candidateTrips) {
    if (vehicles.length >= limit) break;
    const stRows = stmtStops.all(trip.trip_uid);
    if (stRows.length < 2) continue;

    // Find segment containing nowSec
    let prev = stRows[0];
    let next = stRows[stRows.length - 1];
    let segIdx = 0;

    for (let i = 0; i < stRows.length - 1; i++) {
      if (nowSec >= stRows[i].departure_sec && nowSec <= stRows[i + 1].arrival_sec) {
        prev = stRows[i];
        next = stRows[i + 1];
        segIdx = i;
        break;
      }
      if (nowSec >= stRows[i].arrival_sec && nowSec <= stRows[i].departure_sec) {
        prev = stRows[i];
        next = stRows[i];
        segIdx = i;
        break;
      }
      if (nowSec < stRows[i].arrival_sec) {
        prev = stRows[Math.max(0, i - 1)];
        next = stRows[i];
        segIdx = Math.max(0, i - 1);
        break;
      }
    }

    let lat = prev.lat;
    let lon = prev.lon;
    let bearing = 0;
    let statusCode = 'IN_TRANSIT_TO';
    let statusZh = '行駛中';
    let statusJa = '走行中';

    if (prev.stop_uid === next.stop_uid) {
      statusCode = 'STOPPED_AT';
      statusZh = '停靠站牌中';
      statusJa = '停車中';
    } else {
      const span = Math.max(1, next.arrival_sec - prev.departure_sec);
      const frac = Math.min(1, Math.max(0, (nowSec - prev.departure_sec) / span));
      lat = prev.lat + (next.lat - prev.lat) * frac;
      lon = prev.lon + (next.lon - prev.lon) * frac;
      bearing = computeBearing(prev.lat, prev.lon, next.lat, next.lon);
      if (next.arrival_sec - nowSec <= 60) {
        statusCode = 'INCOMING_AT';
        statusZh = '即將進站';
        statusJa = 'まもなく到着';
      }
    }

    if (bbox) {
      const [south, west, north, east] = bbox;
      if (lat < south || lat > north || lon < west || lon > east) continue;
    }

    const op = opMap.get(trip.operator_id);
    const etaMin = Math.max(0, Math.round((next.arrival_sec - nowSec) / 60));
    const progressPct = Math.min(
      100,
      Math.max(0, Math.round(((nowSec - trip.first_dep_sec) / Math.max(1, trip.last_arr_sec - trip.first_dep_sec)) * 100))
    );

    vehicles.push({
      id: `sched:${trip.trip_uid}`,
      source: 'gtfs-schedule',
      calendarFallback: trip.calendarFallback,
      operatorId: trip.operator_id,
      operatorNameZh: op?.name_zh || trip.operator_id,
      operatorNameJa: op?.name_ja || trip.operator_id,
      operatorColor: trip.color || op?.color || '#2563EB',
      areaId: op?.area_id || 'do-o',
      routeUid: trip.route_uid,
      routeShortName: trip.short_name || '',
      routeNameZh: trip.long_name_zh || trip.long_name_ja,
      routeNameJa: trip.long_name_ja,
      routeNameEn: trip.long_name_en || '',
      tripUid: trip.trip_uid,
      directionId: trip.direction_id,
      headsignJa: trip.headsign_ja || stRows[stRows.length - 1].name_ja,
      headsignZh: trip.headsign_zh || stRows[stRows.length - 1].name_zh || trip.headsign_ja || stRows[stRows.length - 1].name_ja,
      lat,
      lon,
      bearing,
      statusCode,
      statusZh,
      statusJa,
      prevStopUid: prev.stop_uid,
      prevStopNameJa: prev.name_ja,
      prevStopNameZh: prev.name_zh || prev.name_ja,
      nextStopUid: next.stop_uid,
      nextStopNameJa: next.name_ja,
      nextStopNameZh: next.name_zh || next.name_ja,
      nextStopSeq: next.stop_sequence,
      nextArrivalTime: formatSecToHHMM(next.arrival_sec),
      etaMinutes: etaMin,
      progressPct,
      stopIndex: segIdx,
      totalStops: stRows.length,
    });
  }

  return vehicles;
}

export function getRouteLiveDetail(db, routeUid, jst, { regionId = null } = {}) {
  const route = regionId
    ? db
        .prepare(
          `SELECT r.*, o.name_zh AS operator_name_zh, o.name_ja AS operator_name_ja,
                  o.name_en AS operator_name_en, o.area_id, o.color AS operator_color, o.url AS operator_url, o.phone AS operator_phone
           FROM routes r
           JOIN operators o ON r.operator_id = o.operator_id
           WHERE r.route_uid = ? AND r.region_id = ?`
        )
        .get(routeUid, regionId)
    : db
        .prepare(
          `SELECT r.*, o.name_zh AS operator_name_zh, o.name_ja AS operator_name_ja,
                  o.name_en AS operator_name_en, o.area_id, o.color AS operator_color, o.url AS operator_url, o.phone AS operator_phone
           FROM routes r
           JOIN operators o ON r.operator_id = o.operator_id
           WHERE r.route_uid = ?`
        )
        .get(routeUid);

  if (!route) return null;

  const svc = getActiveServices(db, route.operator_id, jst.dateStr, jst.weekday);
  const allTrips = db
    .prepare(
      `SELECT * FROM trips WHERE route_uid = ? ORDER BY first_dep_sec ASC`
    )
    .all(routeUid);

  const activeServiceSet = new Set(svc.serviceIds);
  let activeTrips = allTrips.filter((t) => activeServiceSet.has(t.service_id));
  let usedFallback = svc.fallback;
  if (activeTrips.length === 0 && allTrips.length > 0) {
    activeTrips = allTrips;
    usedFallback = true;
  }

  // Group into directions by direction_id (or distinct destination headsign if only 1 direction_id)
  const dirGroups = new Map();
  for (const t of activeTrips) {
    const key = String(t.direction_id ?? 0);
    if (!dirGroups.has(key)) dirGroups.set(key, []);
    dirGroups.get(key).push(t);
  }

  // If all trips share direction_id=0, split by headsign if there are 2+ distinct headsigns
  if (dirGroups.size === 1) {
    const byHeadsign = new Map();
    for (const t of activeTrips) {
      const hKey = t.headsign_ja || 'main';
      if (!byHeadsign.has(hKey)) byHeadsign.set(hKey, []);
      byHeadsign.get(hKey).push(t);
    }
    if (byHeadsign.size >= 2) {
      dirGroups.clear();
      // Keep top 4 headsigns with most trips
      const sorted = [...byHeadsign.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 4);
      sorted.forEach(([k, list], idx) => dirGroups.set(String(idx), list));
    }
  }

  const stmtStopTimes = db.prepare(`
    SELECT st.stop_sequence, st.arrival_sec, st.departure_sec,
           s.stop_uid, s.stop_id, s.name_ja, s.name_zh, s.name_en, s.lat, s.lon, s.platform_code, s.zone_id
    FROM stop_times st
    JOIN stops s ON st.stop_uid = s.stop_uid
    WHERE st.trip_uid = ?
    ORDER BY st.stop_sequence ASC
  `);

  const stmtFare = db.prepare(`
    SELECT price FROM fares WHERE operator_id = ? AND origin_zone = ? AND dest_zone = ? LIMIT 1
  `);

  const nowSec = jst.secondsOfDay;
  // Apply real-time GTFS-RT delay & GPS coordinates when not in simulated time mode
  const rtTripMap = jst.isSimulated ? new Map() : getRealtimeTripMap(route.operator_id);
  const hasRealtimeAdjustedTrips = rtTripMap.size > 0;
  const directions = [];

  for (const [dirKey, trips] of dirGroups.entries()) {
    // Choose representative trip with the most stops for the canonical stop list
    const repTrip = [...trips].sort((a, b) => b.stop_count - a.stop_count)[0];
    const repStops = stmtStopTimes.all(repTrip.trip_uid);
    if (repStops.length === 0) continue;

    const originZone = repStops[0].zone_id;

    // Fetch stop_times for upcoming & active trips in this direction (accounting for potential live delay)
    const relevantTrips = trips.filter((t) => {
      const rtInfo = rtTripMap.get(t.trip_id);
      const delaySec = rtInfo ? rtInfo.delaySec : 0;
      return t.last_arr_sec + delaySec >= nowSec - 120 || Boolean(rtInfo?.vehicle);
    });
    const nextArrivalByStop = new Map();
    const busesAtStop = new Map(); // stop_uid -> list of active buses heading to / at this stop
    const activeBuses = [];

    for (const t of relevantTrips) {
      const rtInfo = rtTripMap.get(t.trip_id);
      const isRealtimeAdjusted = Boolean(rtInfo);
      const stList = stmtStopTimes.all(t.trip_uid);
      const progress = resolveRealtimeTripProgress(stList, rtInfo, nowSec);
      const delaySec = progress ? progress.effectiveDelaySec : rtInfo ? rtInfo.delaySec : 0;
      const liveSeq = progress?.liveSeq ?? null;
      const isRunning =
        Boolean(rtInfo?.vehicle) ||
        (t.first_dep_sec + delaySec <= nowSec && t.last_arr_sec + delaySec >= nowSec);

      for (const st of stList) {
        // When live GPS stop sequence is known: skip already-passed stops, never drop upcoming ones!
        if (liveSeq !== null && st.stop_sequence < liveSeq) continue;
        const adjArrivalSec =
          liveSeq !== null
            ? Math.max(nowSec, st.arrival_sec + delaySec)
            : st.arrival_sec + delaySec;
        if (liveSeq !== null || adjArrivalSec >= nowSec - 60) {
          const prev = nextArrivalByStop.get(st.stop_uid);
          if (!prev || adjArrivalSec < prev.arrivalSec) {
            nextArrivalByStop.set(st.stop_uid, {
              tripUid: t.trip_uid,
              arrivalSec: adjArrivalSec,
              arrivalTime: isRealtimeAdjusted
                ? formatRoundedSecToHHMM(adjArrivalSec)
                : formatSecToHHMM(adjArrivalSec),
              scheduledTime: formatSecToHHMM(st.arrival_sec),
              etaMinutes: Math.max(0, Math.round((adjArrivalSec - nowSec) / 60)),
              delaySec: isRealtimeAdjusted ? delaySec : null,
              isRealtimeAdjusted,
              isRunning,
            });
          }
        }
      }

      if (isRunning && stList.length >= 2 && progress) {
        const { prev, next } = progress;
        const span = Math.max(1, next.arrival_sec - prev.departure_sec);
        const frac =
          prev.stop_uid === next.stop_uid
            ? 1
            : Math.min(1, Math.max(0, (nowSec - (prev.departure_sec + delaySec)) / span));
        const liveGps = rtInfo?.vehicle;
        const lat = liveGps ? liveGps.lat : prev.lat + (next.lat - prev.lat) * frac;
        const lon = liveGps ? liveGps.lon : prev.lon + (next.lon - prev.lon) * frac;
        const bearing =
          liveGps && Number.isFinite(liveGps.bearing)
            ? liveGps.bearing
            : prev.stop_uid === next.stop_uid
              ? 0
              : computeBearing(prev.lat, prev.lon, next.lat, next.lon);
        const adjNextArr =
          liveSeq !== null
            ? Math.max(nowSec, next.arrival_sec + delaySec)
            : next.arrival_sec + delaySec;
        const etaMin = Math.max(0, Math.round((adjNextArr - nowSec) / 60));
        const delayMin = Math.round(delaySec / 60);
        const delaySuffix =
          isRealtimeAdjusted && Math.abs(delayMin) >= 1
            ? delayMin > 0
              ? `（延誤 +${delayMin} 分）`
              : `（提早 ${Math.abs(delayMin)} 分）`
            : isRealtimeAdjusted
              ? '（GPS 準點）'
              : '';
        const baseStatus =
          liveGps?.statusZh ||
          (prev.stop_uid === next.stop_uid
            ? '停靠站牌中'
            : adjNextArr - nowSec <= 60
              ? '即將進站'
              : '行駛中');

        const busInfo = {
          id: liveGps ? liveGps.id : `sched:${t.trip_uid}`,
          tripUid: t.trip_uid,
          source: liveGps ? 'gtfs-rt' : 'gtfs-schedule',
          lat,
          lon,
          bearing,
          prevStopUid: prev.stop_uid,
          nextStopUid: next.stop_uid,
          nextStopNameJa: next.name_ja,
          nextStopNameZh: next.name_zh || next.name_ja,
          etaMinutes: etaMin,
          delaySec: isRealtimeAdjusted ? delaySec : null,
          statusZh: `${baseStatus}${delaySuffix}`,
          headsignJa: t.headsign_ja || stList[stList.length - 1].name_ja,
          headsignZh:
            t.headsign_zh ||
            stList[stList.length - 1].name_zh ||
            t.headsign_ja ||
            stList[stList.length - 1].name_ja,
        };
        activeBuses.push(busInfo);
        if (!busesAtStop.has(next.stop_uid)) busesAtStop.set(next.stop_uid, []);
        busesAtStop.get(next.stop_uid).push(busInfo);
      }
    }

    const firstStop = repStops[0];
    const lastStop = repStops[repStops.length - 1];

    const timeline = repStops.map((s, idx) => {
      let fareFromOrigin = null;
      if (originZone && s.zone_id && idx > 0) {
        const f = stmtFare.get(route.operator_id, originZone, s.zone_id);
        if (f) fareFromOrigin = f.price;
      }
      return {
        index: idx,
        stopUid: s.stop_uid,
        stopId: s.stop_id,
        sequence: s.stop_sequence,
        nameJa: s.name_ja,
        nameZh: s.name_zh || s.name_ja,
        nameEn: s.name_en || '',
        lat: s.lat,
        lon: s.lon,
        platformCode: s.platform_code || '',
        fareFromOrigin,
        nextArrival: nextArrivalByStop.get(s.stop_uid) || null,
        approachingBuses: busesAtStop.get(s.stop_uid) || [],
      };
    });

    directions.push({
      key: dirKey,
      labelZh: `往 ${repTrip.headsign_zh || lastStop.name_zh || repTrip.headsign_ja || lastStop.name_ja}`,
      labelJa: `${repTrip.headsign_ja || lastStop.name_ja} 行`,
      originZh: firstStop.name_zh || firstStop.name_ja,
      destinationZh: lastStop.name_zh || lastStop.name_ja,
      tripCountToday: trips.length,
      upcomingTripCount: relevantTrips.length,
      activeBusCount: activeBuses.length,
      activeBuses,
      stops: timeline,
    });
  }

  return {
    route: {
      routeUid: route.route_uid,
      operatorId: route.operator_id,
      operatorNameZh: route.operator_name_zh,
      operatorNameJa: route.operator_name_ja,
      operatorNameEn: route.operator_name_en,
      operatorUrl: route.operator_url,
      operatorPhone: route.operator_phone,
      areaId: route.area_id,
      shortName: route.short_name,
      longNameJa: route.long_name_ja,
      longNameZh: route.long_name_zh || route.long_name_ja,
      longNameEn: route.long_name_en || '',
      color: route.color || route.operator_color || '#2563EB',
    },
    jst,
    calendarFallback: usedFallback,
    liveSourceLabel: hasRealtimeAdjustedTrips
      ? 'GTFS-RT 即時 GPS 與延誤修正預估'
      : undefined,
    directions,
  };
}

export function getStopLiveArrivals(db, stopUid, jst, { regionId = null } = {}) {
  const stop = regionId
    ? db
        .prepare(
          `SELECT s.*, o.name_zh AS operator_name_zh, o.name_ja AS operator_name_ja,
                  o.color AS operator_color, o.area_id
           FROM stops s
           JOIN operators o ON s.operator_id = o.operator_id
           WHERE s.stop_uid = ? AND s.region_id = ?`
        )
        .get(stopUid, regionId)
    : db
        .prepare(
          `SELECT s.*, o.name_zh AS operator_name_zh, o.name_ja AS operator_name_ja,
                  o.color AS operator_color, o.area_id
           FROM stops s
           JOIN operators o ON s.operator_id = o.operator_id
           WHERE s.stop_uid = ?`
        )
        .get(stopUid);

  if (!stop) return null;

  // Find nearby sibling poles with the exact same Japanese stop name within ~400m
  const siblings = db
    .prepare(
      `SELECT s.stop_uid, s.operator_id, s.name_ja, s.name_zh, s.platform_code, s.lat, s.lon,
              o.name_zh AS operator_name_zh, o.color AS operator_color
       FROM stops s
       JOIN operators o ON s.operator_id = o.operator_id
       WHERE s.region_id = ?
         AND s.name_ja = ?
         AND ABS(s.lat - ?) < 0.005
         AND ABS(s.lon - ?) < 0.007
       LIMIT 16`
    )
    .all(stop.region_id, stop.name_ja, stop.lat, stop.lon);

  const svc = getActiveServices(db, stop.operator_id, jst.dateStr, jst.weekday);
  const serviceSet = new Set(svc.serviceIds);

  const rows = db
    .prepare(
      `SELECT st.arrival_sec, st.departure_sec, st.stop_sequence,
              t.trip_uid, t.trip_id, t.service_id, t.headsign_ja, t.headsign_zh, t.direction_id,
              t.first_dep_sec, t.last_arr_sec,
              r.route_uid, r.short_name, r.long_name_ja, r.long_name_zh, r.long_name_en, r.color
       FROM stop_times st
       JOIN trips t ON st.trip_uid = t.trip_uid
       JOIN routes r ON t.route_uid = r.route_uid
       WHERE st.stop_uid = ?
       ORDER BY st.departure_sec ASC`
    )
    .all(stopUid);

  let activeRows = rows.filter((r) => serviceSet.has(r.service_id));
  let usedFallback = svc.fallback;
  if (activeRows.length === 0 && rows.length > 0) {
    activeRows = rows;
    usedFallback = true;
  }

  const nowSec = jst.secondsOfDay;
  const rtTripMap = jst.isSimulated ? new Map() : getRealtimeTripMap(stop.operator_id);
  const stmtTripStopsForRt = db.prepare(
    `SELECT st.stop_sequence, st.arrival_sec, st.departure_sec, s.lat, s.lon
     FROM stop_times st
     JOIN stops s ON st.stop_uid = s.stop_uid
     WHERE st.trip_uid = ?
     ORDER BY st.stop_sequence ASC`
  );
  const upcoming = [];
  const byHour = {};

  for (const r of activeRows) {
    const depTime = formatSecToHHMM(r.departure_sec);
    const hourKey = depTime.slice(0, 2);
    if (!byHour[hourKey]) byHour[hourKey] = [];
    byHour[hourKey].push({
      time: depTime,
      minute: depTime.slice(3, 5),
      routeUid: r.route_uid,
      routeNameZh: r.long_name_zh || r.long_name_ja,
      routeNameJa: r.long_name_ja,
      headsignZh: r.headsign_zh || r.headsign_ja,
      headsignJa: r.headsign_ja,
      color: r.color || stop.operator_color,
    });

    const rtInfo = rtTripMap.get(r.trip_id);
    const isRealtimeAdjusted = Boolean(rtInfo);
    let delaySec = rtInfo ? rtInfo.delaySec : 0;
    let liveSeq = null;

    if (rtInfo) {
      const rtStops = stmtTripStopsForRt.all(r.trip_uid);
      const prog = resolveRealtimeTripProgress(rtStops, rtInfo, nowSec);
      if (prog) {
        delaySec = prog.effectiveDelaySec;
        liveSeq = prog.liveSeq;
      }
    }

    // If live GPS stop sequence is known and vehicle already passed this stop, skip immediately
    if (liveSeq !== null && r.stop_sequence < liveSeq) continue;

    const adjDepSec =
      liveSeq !== null ? Math.max(nowSec, r.departure_sec + delaySec) : r.departure_sec + delaySec;

    const isPhysicallyApproaching = liveSeq !== null && r.stop_sequence >= liveSeq;
    if ((isPhysicallyApproaching || adjDepSec >= nowSec - 60) && adjDepSec <= nowSec + 4 * 3600) {
      const etaMinutes =
        liveSeq !== null && r.stop_sequence === liveSeq
          ? Math.min(2, Math.max(0, Math.round((adjDepSec - nowSec) / 60)))
          : Math.max(0, Math.round((adjDepSec - nowSec) / 60));
      const isRunning =
        Boolean(rtInfo?.vehicle) ||
        (r.first_dep_sec + delaySec <= nowSec && r.last_arr_sec + delaySec >= nowSec);
      const delayMin = Math.round(delaySec / 60);
      const statusZh = isRealtimeAdjusted
        ? liveSeq !== null && r.stop_sequence === liveSeq
          ? '即將進站（GPS 實時）'
          : etaMinutes <= 1
            ? '即將進站（GPS）'
            : Math.abs(delayMin) >= 1
              ? delayMin > 0
                ? `GPS 延誤 +${delayMin} 分`
                : `GPS 提早 ${Math.abs(delayMin)} 分`
              : 'GPS 準點接近中'
        : etaMinutes <= 1
          ? '即將進站'
          : isRunning
            ? '行駛接近中'
            : '即將發車';

      upcoming.push({
        tripUid: r.trip_uid,
        routeUid: r.route_uid,
        routeShortName: r.short_name || '',
        routeNameZh: r.long_name_zh || r.long_name_ja,
        routeNameJa: r.long_name_ja,
        routeColor: r.color || stop.operator_color,
        headsignJa: r.headsign_ja || r.long_name_ja,
        headsignZh: r.headsign_zh || r.headsign_ja || r.long_name_zh || r.long_name_ja,
        departureTime: isRealtimeAdjusted
          ? formatRoundedSecToHHMM(adjDepSec)
          : formatSecToHHMM(adjDepSec),
        scheduledTime: depTime,
        etaMinutes,
        delaySec: isRealtimeAdjusted ? delaySec : null,
        isRealtimeAdjusted,
        statusZh,
        isRunning,
      });
    }
  }
  upcoming.sort((a, b) => a.etaMinutes - b.etaMinutes);

  // Deduplicate routes serving this stop
  const routesMap = new Map();
  for (const r of activeRows) {
    if (!routesMap.has(r.route_uid)) {
      routesMap.set(r.route_uid, {
        routeUid: r.route_uid,
        nameZh: r.long_name_zh || r.long_name_ja,
        nameJa: r.long_name_ja,
        color: r.color || stop.operator_color,
      });
    }
  }

  return {
    stop: {
      stopUid: stop.stop_uid,
      operatorId: stop.operator_id,
      operatorNameZh: stop.operator_name_zh,
      operatorNameJa: stop.operator_name_ja,
      operatorColor: stop.operator_color,
      areaId: stop.area_id,
      nameJa: stop.name_ja,
      nameZh: stop.name_zh || stop.name_ja,
      nameEn: stop.name_en || '',
      lat: stop.lat,
      lon: stop.lon,
      platformCode: stop.platform_code || '',
      directionHint: getStopDirectionHint(db, stop.stop_uid),
    },
    jst,
    calendarFallback: usedFallback,
    siblings: siblings.map((s) => ({
      stopUid: s.stop_uid,
      operatorId: s.operator_id,
      operatorNameZh: s.operator_name_zh,
      operatorColor: s.operator_color,
      platformCode: s.platform_code || '',
      directionHint: getStopDirectionHint(db, s.stop_uid),
      nameJa: s.name_ja,
      nameZh: s.name_zh || s.name_ja,
    })),
    servingRoutes: [...routesMap.values()],
    upcoming: upcoming.slice(0, 30),
    timetableByHour: byHour,
    totalDeparturesToday: activeRows.length,
  };
}
