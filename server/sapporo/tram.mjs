import { formatSecToHHMM } from '../dynamics.mjs';
import { SAPPORO_TRAM_LINE, SAPPORO_TRAM_STOPS } from '../../regions/hokkaido/sapporo_rail.mjs';
import { isJapanWeekendOrHoliday } from './subway.mjs';

export function getSapporoTramFare() {
  return {
    distanceKm: null,
    baseFare: 230,
    expressFee: null,
    rapidReservedFee: null,
    greenFee: null,
  };
}


// === Sapporo Streetcar (札幌市電) helpers reading from ingested GTFS `sapporo_tram` ===

function getTramServiceIds(db, dateStr) {
  const isHol = isJapanWeekendOrHoliday(dateStr);
  const rows = db
    .prepare(`SELECT service_id, mon, sat, sun FROM calendars WHERE operator_id = 'sapporo_tram'`)
    .all();
  const matched = rows
    .filter((r) => (isHol ? r.sat === 1 || r.sun === 1 : r.mon === 1))
    .map((r) => r.service_id);
  return matched.length > 0 ? matched : rows.map((r) => r.service_id);
}

const TRAM_STOP_BY_GTFS = new Map(SAPPORO_TRAM_STOPS.map((s) => [`sapporo_tram:${s.gtfsId}`, s]));
const TRAM_STOP_BY_CODE = new Map(SAPPORO_TRAM_STOPS.map((s) => [s.code, s]));

export function getSapporoTramStationDepartures(db, activeDir, jst) {
  const serviceIds = getTramServiceIds(db, jst.dateStr);
  if (serviceIds.length === 0) {
    return {
      directionNameJa: activeDir.directionName,
      directionNameZh: activeDir.directionNameZh,
      legends: { destinations: [], types: [] },
      upcoming: [],
      timetableByHour: {},
      totalDeparturesToday: 0,
      dateFallback: true,
      officialUrl: activeDir.pdfUrl || 'https://www.stsp.or.jp/business/streetcar/time/',
    };
  }

  const placeholders = serviceIds.map(() => '?').join(',');
  const tripRows = db
    .prepare(
      `SELECT t.trip_uid, t.headsign_ja, st.stop_sequence, st.departure_sec
       FROM trips t
       JOIN stop_times st ON st.trip_uid = t.trip_uid
       WHERE t.operator_id = 'sapporo_tram'
         AND t.route_uid = ?
         AND t.service_id IN (${placeholders})
         AND st.stop_uid = ?
       ORDER BY st.departure_sec ASC`
    )
    .all(activeDir.gtfsRouteUid, ...serviceIds, activeDir.gtfsStopUid);

  // Deduplicate by departure_sec (since loop start/end may share stop_uid at seq 1 & 25)
  const seenDep = new Set();
  const nowSec = jst.secondsOfDay;
  const departures = [];
  const timetableByHour = {};
  const stmtNext = db.prepare(
    `SELECT stop_uid, arrival_sec, departure_sec, stop_sequence
     FROM stop_times
     WHERE trip_uid = ? AND stop_sequence > ?
     ORDER BY stop_sequence ASC`
  );

  for (const row of tripRows) {
    if (seenDep.has(row.departure_sec)) continue;
    const nextRows = stmtNext.all(row.trip_uid, row.stop_sequence);
    if (nextRows.length === 0) continue; // skip arrival-only terminus at end of loop
    seenDep.add(row.departure_sec);

    const depTime = formatSecToHHMM(row.departure_sec);
    const hrKey = depTime.slice(0, 2);
    const mmStr = depTime.slice(3, 5);

    const remainingStops = nextRows.slice(0, 24).map((nr) => {
      const meta = TRAM_STOP_BY_GTFS.get(nr.stop_uid);
      const tSec = nr.arrival_sec ?? nr.departure_sec ?? row.departure_sec;
      const tStr = formatSecToHHMM(tSec);
      return {
        stationId: meta ? `tram:${meta.code}` : null,
        nameJa: meta?.nameJa || nr.stop_uid,
        nameZh: meta?.nameZh || nr.stop_uid,
        arrTime: tStr,
        depTime: tStr,
        displayTime: tStr,
        minutesFromDep: tSec >= row.departure_sec ? Math.round((tSec - row.departure_sec) / 60) : null,
      };
    });
    const lastStop = remainingStops[remainingStops.length - 1];
    const dirLabel = activeDir.direction === 'down' ? '內回り循環' : '外回り循環';

    const entry = {
      time: depTime,
      hour: hrKey,
      minute: mmStr,
      secOfDay: row.departure_sec,
      typeJa: `札幌市電 ${activeDir.directionName}`,
      typeZh: `市電 ${activeDir.directionNameZh}`,
      typeShort: activeDir.direction === 'down' ? '內' : '外',
      typeColor: SAPPORO_TRAM_LINE.color,
      destJa: lastStop?.nameJa || dirLabel,
      destZh: `${dirLabel}（至${lastStop?.nameZh?.replace(/（市電）$/, '') || '循環'}）`,
      destShort: '',
      lineColor: SAPPORO_TRAM_LINE.color,
      trainNo: `市電-${hrKey}${mmStr}`,
      trainNameZh: `札幌市電 ${activeDir.directionNameZh}`,
      category: 'local',
      seatBadges: [],
      platformNo: '',
      platformStationZh: '',
      remainingStops,
      terminusArrTime: lastStop?.displayTime || '',
      totalMinutesToTerminus: lastStop?.minutesFromDep ?? null,
    };
    departures.push(entry);
    if (!timetableByHour[hrKey]) timetableByHour[hrKey] = [];
    timetableByHour[hrKey].push(entry);
  }

  const upcoming = departures
    .filter((d) => d.secOfDay >= nowSec - 60)
    .slice(0, 12)
    .map((d) => ({
      ...d,
      etaMinutes: Math.max(0, Math.round((d.secOfDay - nowSec) / 60)),
    }));

  return {
    directionNameJa: `${activeDir.directionName}（全線均一 ¥230）`,
    directionNameZh: `${activeDir.labelZh}（全線均一 ¥230・官方時刻表附連結）`,
    legends: {
      destinations: [],
      types: [
        {
          short: activeDir.direction === 'down' ? '內' : '外',
          nameJa: `札幌市電 ${activeDir.directionName}`,
          nameZh: `札幌市電 ${activeDir.directionNameZh}（均一 ¥230）`,
          color: SAPPORO_TRAM_LINE.color,
        },
      ],
    },
    upcoming,
    timetableByHour,
    totalDeparturesToday: departures.length,
    dateFallback: true,
    officialUrl: activeDir.pdfUrl || 'https://www.stsp.or.jp/business/streetcar/time/',
  };
}

export function getSapporoTramLineTimetable(db, { direction = 'down', jst }) {
  const isUp = direction === 'up';
  const routeUid = isUp ? 'sapporo_tram:930002' : 'sapporo_tram:930001';
  const serviceIds = getTramServiceIds(db, jst.dateStr);
  const orderedLoop = isUp
    ? [SAPPORO_TRAM_STOPS[0], ...[...SAPPORO_TRAM_STOPS.slice(1)].reverse(), SAPPORO_TRAM_STOPS[0]]
    : [...SAPPORO_TRAM_STOPS, SAPPORO_TRAM_STOPS[0]];

  const stations = orderedLoop.map((s) => ({
    stationId: `tram:${s.code}`,
    nameJa: s.nameJa,
    nameZh: s.nameZh,
    stationCode: s.code,
    lat: s.lat,
    lon: s.lon,
  }));

  const trains = [];
  const liveTrains = [];
  const nowSec = jst.secondsOfDay;

  if (serviceIds.length > 0) {
    const placeholders = serviceIds.map(() => '?').join(',');
    const tripRows = db
      .prepare(
        `SELECT trip_uid, headsign_ja, first_dep_sec, last_arr_sec
         FROM trips
         WHERE operator_id = 'sapporo_tram' AND route_uid = ? AND service_id IN (${placeholders})
         ORDER BY first_dep_sec ASC`
      )
      .all(routeUid, ...serviceIds);

    const stmtStops = db.prepare(
      `SELECT stop_uid, arrival_sec, departure_sec, stop_sequence
       FROM stop_times WHERE trip_uid = ? ORDER BY stop_sequence ASC`
    );

    for (const tr of tripRows) {
      const sts = stmtStops.all(tr.trip_uid);
      if (sts.length < 2) continue;
      const firstDepSec = tr.first_dep_sec;
      const lastArrSec = tr.last_arr_sec;
      const isRunning = nowSec >= firstDepSec && nowSec <= lastArrSec;
      const isUpcoming = firstDepSec >= nowSec - 300;
      const etaMinutes = isUpcoming ? Math.max(0, Math.round((firstDepSec - nowSec) / 60)) : null;

      const stops = sts.map((s, idx) => {
        const meta = TRAM_STOP_BY_GTFS.get(s.stop_uid);
        const tSec = s.departure_sec ?? s.arrival_sec;
        const tStr = formatSecToHHMM(tSec);
        return {
          stationId: meta ? `tram:${meta.code}` : null,
          nameJa: meta?.nameJa || s.stop_uid,
          nameZh: meta?.nameZh || s.stop_uid,
          arrTime: idx === 0 ? '' : formatSecToHHMM(s.arrival_sec),
          depTime: idx === sts.length - 1 ? '' : formatSecToHHMM(s.departure_sec),
          arrSec: s.arrival_sec,
          depSec: s.departure_sec,
          displayTime: tStr,
          minutesFromDep: tSec >= firstDepSec ? Math.round((tSec - firstDepSec) / 60) : null,
          _meta: meta,
        };
      });

      const firstMeta = stops[0]._meta;
      const lastMeta = stops[stops.length - 1]._meta;
      const depLabel = formatSecToHHMM(firstDepSec);
      const trainNo = `市電${isUp ? '外' : '內'}-${depLabel.replace(':', '')}`;

      if (isRunning) {
        for (let i = 0; i < stops.length - 1; i++) {
          const a = stops[i];
          const b = stops[i + 1];
          if (nowSec >= a.depSec && nowSec <= b.arrSec && a._meta && b._meta) {
            const frac =
              b.arrSec > a.depSec ? Math.min(1, Math.max(0, (nowSec - a.depSec) / (b.arrSec - a.depSec))) : 0;
            liveTrains.push({
              trainNo,
              trainNameZh: `札幌市電 ${isUp ? '外回り' : '內回り'}`,
              category: 'local',
              color: SAPPORO_TRAM_LINE.color,
              destinationZh: lastMeta?.nameZh || '循環',
              lat: a._meta.lat + (b._meta.lat - a._meta.lat) * frac,
              lon: a._meta.lon + (b._meta.lon - a._meta.lon) * frac,
              prevStopZh: a._meta.nameZh,
              nextStopZh: b._meta.nameZh,
              nextStopTime: b.displayTime,
              etaMinutes: Math.max(0, Math.round((b.arrSec - nowSec) / 60)),
            });
            break;
          }
        }
      }

      trains.push({
        trainNo,
        trainNameJa: `札幌市電 ${isUp ? '外回り' : '内回り'}`,
        trainNameZh: `札幌市電 ${isUp ? '外回り' : '內回り'}`,
        category: 'local',
        color: SAPPORO_TRAM_LINE.color,
        originJa: firstMeta?.nameJa || '',
        originZh: firstMeta?.nameZh || '',
        destinationJa: lastMeta?.nameJa || '',
        destinationZh: lastMeta?.nameZh || '',
        firstDepTime: depLabel,
        firstDepSec,
        lastArrTime: formatSecToHHMM(lastArrSec),
        lastArrSec,
        durationMin: Math.round((lastArrSec - firstDepSec) / 60),
        operatingNote: '全線均一 ¥230（HODA 參考班表）',
        seatBadges: [],
        platformNo: '',
        platformStationZh: '',
        isRunning,
        isUpcoming,
        etaMinutes,
        stops: stops.map(({ _meta, ...rest }) => rest),
      });
    }
  }

  return {
    line: {
      id: SAPPORO_TRAM_LINE.id,
      areaId: SAPPORO_TRAM_LINE.areaId,
      operatorNameZh: SAPPORO_TRAM_LINE.operatorNameZh,
      category: 'local',
      categoryLabelZh: SAPPORO_TRAM_LINE.categoryLabelZh,
      nameZh: SAPPORO_TRAM_LINE.nameZh,
      nameJa: SAPPORO_TRAM_LINE.nameJa,
      sectionZh: SAPPORO_TRAM_LINE.sectionZh,
      downLabelZh: SAPPORO_TRAM_LINE.downLabelZh,
      upLabelZh: SAPPORO_TRAM_LINE.upLabelZh,
      color: SAPPORO_TRAM_LINE.color,
    },
    direction: isUp ? 'up' : 'down',
    directionLabelZh: isUp ? SAPPORO_TRAM_LINE.upLabelZh : SAPPORO_TRAM_LINE.downLabelZh,
    jst,
    dateFallback: true,
    officialUrl: 'https://www.stsp.or.jp/business/streetcar/time/',
    stations,
    liveTrains,
    trains,
    totalTrains: trains.length,
    runningCount: liveTrains.length,
  };
}

export function searchSapporoTramDirectTrains(db, fromRow, toRow, jst) {
  const fromCode = fromRow.station_id.replace(/^tram:/, '');
  const toCode = toRow.station_id.replace(/^tram:/, '');
  const fromMeta = TRAM_STOP_BY_CODE.get(fromCode);
  const toMeta = TRAM_STOP_BY_CODE.get(toCode);
  if (!fromMeta || !toMeta) return null;

  const fromGtfsUid = `sapporo_tram:${fromMeta.gtfsId}`;
  const toGtfsUid = `sapporo_tram:${toMeta.gtfsId}`;
  const serviceIds = getTramServiceIds(db, jst.dateStr);
  const fareInfo = getSapporoTramFare();
  const nowSec = jst.secondsOfDay;

  const trains = [];
  const liveTrains = [];
  let bestRouteStations = [];

  if (serviceIds.length > 0) {
    const placeholders = serviceIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT t.trip_uid, t.route_uid, s1.stop_sequence AS seq1, s1.departure_sec AS dep_sec,
                s2.stop_sequence AS seq2, s2.arrival_sec AS arr_sec
         FROM trips t
         JOIN stop_times s1 ON s1.trip_uid = t.trip_uid AND s1.stop_uid = ?
         JOIN stop_times s2 ON s2.trip_uid = t.trip_uid AND s2.stop_uid = ?
         WHERE t.operator_id = 'sapporo_tram'
           AND t.service_id IN (${placeholders})
           AND s2.stop_sequence > s1.stop_sequence
         ORDER BY s1.departure_sec ASC`
      )
      .all(fromGtfsUid, toGtfsUid, ...serviceIds);

    // Choose the shorter direction (fewer stops) as primary so loop rides don't go 20 stops the wrong way
    let minStops = Infinity;
    for (const r of rows) {
      const diff = r.seq2 - r.seq1;
      if (diff < minStops) minStops = diff;
    }
    const maxAllowedStops = Math.min(24, minStops + 4);

    const stmtSeg = db.prepare(
      `SELECT stop_uid, arrival_sec, departure_sec, stop_sequence
       FROM stop_times
       WHERE trip_uid = ? AND stop_sequence BETWEEN ? AND ?
       ORDER BY stop_sequence ASC`
    );

    const seen = new Set();
    for (const r of rows) {
      if (r.seq2 - r.seq1 > maxAllowedStops) continue;
      const key = `${r.route_uid}|${r.dep_sec}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const segRows = stmtSeg.all(r.trip_uid, r.seq1, r.seq2);
      const isUp = r.route_uid === 'sapporo_tram:930002';
      const dirZh = isUp ? '外回り' : '內回り';
      const segmentStops = segRows.map((sr, idx) => {
        const meta = TRAM_STOP_BY_GTFS.get(sr.stop_uid);
        const tSec = sr.departure_sec ?? sr.arrival_sec;
        const tStr = formatSecToHHMM(tSec);
        return {
          stationId: meta ? `tram:${meta.code}` : null,
          nameJa: meta?.nameJa || sr.stop_uid,
          nameZh: meta?.nameZh || sr.stop_uid,
          arrTime: idx === 0 ? '' : formatSecToHHMM(sr.arrival_sec),
          depTime: idx === segRows.length - 1 ? '' : formatSecToHHMM(sr.departure_sec),
          arrSec: sr.arrival_sec,
          depSec: sr.departure_sec,
          displayTime: tStr,
          minutesFromDep: tSec >= r.dep_sec ? Math.round((tSec - r.dep_sec) / 60) : null,
          _meta: meta,
        };
      });

      if (bestRouteStations.length === 0 || segmentStops.length < bestRouteStations.length) {
        bestRouteStations = segmentStops.map((s) => ({
          stationId: s.stationId,
          nameJa: s.nameJa,
          nameZh: s.nameZh,
          stationCode: s._meta?.code || '',
          lat: s._meta?.lat ?? null,
          lon: s._meta?.lon ?? null,
        }));
      }

      const depTime = formatSecToHHMM(r.dep_sec);
      const arrTime = formatSecToHHMM(r.arr_sec);
      const durationMin = Math.max(1, Math.round((r.arr_sec - r.dep_sec) / 60));
      const isRunning = nowSec >= r.dep_sec && nowSec <= r.arr_sec;
      const isUpcoming = r.dep_sec >= nowSec - 180;
      const etaMinutes = isUpcoming ? Math.max(0, Math.round((r.dep_sec - nowSec) / 60)) : null;
      const trainNo = `市電${isUp ? '外' : '內'}-${depTime.replace(':', '')}`;

      if (isRunning) {
        for (let i = 0; i < segmentStops.length - 1; i++) {
          const a = segmentStops[i];
          const b = segmentStops[i + 1];
          if (nowSec >= a.depSec && nowSec <= b.arrSec && a._meta && b._meta) {
            const frac =
              b.arrSec > a.depSec ? Math.min(1, Math.max(0, (nowSec - a.depSec) / (b.arrSec - a.depSec))) : 0;
            liveTrains.push({
              trainNo,
              trainNameZh: `札幌市電 ${dirZh}`,
              category: 'local',
              color: SAPPORO_TRAM_LINE.color,
              destinationZh: toMeta.nameZh,
              lat: a._meta.lat + (b._meta.lat - a._meta.lat) * frac,
              lon: a._meta.lon + (b._meta.lon - a._meta.lon) * frac,
              prevStopZh: a._meta.nameZh,
              nextStopZh: b._meta.nameZh,
              nextStopTime: b.displayTime,
              etaMinutes: Math.max(0, Math.round((b.arrSec - nowSec) / 60)),
            });
            break;
          }
        }
      }

      trains.push({
        trainNo,
        trainNameJa: `札幌市電 ${isUp ? '外回り' : '内回り'}`,
        trainNameZh: `札幌市電 ${dirZh}`,
        category: 'local',
        color: SAPPORO_TRAM_LINE.color,
        lineId: SAPPORO_TRAM_LINE.id,
        lineNameZh: `札幌市電 ${dirZh}`,
        operatorNameZh: SAPPORO_TRAM_LINE.operatorNameZh,
        depTime,
        depSec: r.dep_sec,
        arrTime,
        arrSec: r.arr_sec,
        durationMin,
        stopCount: segmentStops.length - 1,
        seatBadges: [],
        platformNo: '',
        platformStationZh: '',
        operatingNote: '全線均一 ¥230（支援 Kitaca / Suica）',
        destinationZh: `${dirZh}循環`,
        isRunning,
        isUpcoming,
        etaMinutes,
        stops: segmentStops.map(({ _meta, ...rest }) => rest),
        fare: {
          baseFare: 230,
          surcharge: 0,
          totalFare: 230,
          optionalReservedFee: null,
          greenFee: null,
          labelZh: '¥230（均一）',
        },
      });
    }
  }

  if (bestRouteStations.length === 0) {
    bestRouteStations = [fromRow, toRow].map((r) => ({
      stationId: r.station_id,
      nameJa: r.name_ja,
      nameZh: r.name_zh,
      stationCode: r.station_code,
      lat: r.lat,
      lon: r.lon,
    }));
  }

  const mapStation = (r) => ({
    stationId: r.station_id,
    areaId: r.area_id,
    nameJa: r.name_ja,
    nameZh: r.name_zh,
    stationCode: r.station_code,
    lineColor: r.line_color,
    lat: r.lat,
    lon: r.lon,
  });

  return {
    from: mapStation(fromRow),
    to: mapStation(toRow),
    jst,
    dateFallback: true,
    fareInfo,
    stations: bestRouteStations,
    liveTrains,
    trains,
    totalTrains: trains.length,
    upcomingCount: trains.filter((t) => t.isUpcoming).length,
    runningCount: liveTrains.length,
  };
}

