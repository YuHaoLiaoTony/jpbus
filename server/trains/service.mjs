import { formatSecToHHMM } from '../dynamics.mjs';
import {
  SAPPORO_SUBWAY_LINES,
  SAPPORO_TRAM_LINE,
  getSapporoSubwayLineTimetable,
  getSapporoSubwayStationDepartures,
  getSapporoTramLineTimetable,
  getSapporoTramStationDepartures,
  searchSapporoSubwayDirectTrains,
  searchSapporoTramDirectTrains,
} from '../sapporo_transit.mjs';
import {
  HOKKAIDO_TRAIN_LINES,
  getTrainOperatorNameZh,
  toTraditionalStationName,
} from './catalog.mjs';
import { computeTrainFareSummary } from './parsers.mjs';
import { getOfficialTrainFare } from './fares.mjs';
import {
  JR_EKIHATSU_PAGE,
  JR_VTIME_PAGE,
  fetchEkihatsuForDirection,
  fetchVtimeParsed,
} from './sync.mjs';


/**
 * Builds station departure timetable from vtime.php for Donan Isaribi intermediate stations.
 */
async function fetchVtimeStationDepartures(db, dir, jst) {
  const parsedLine = await fetchVtimeParsed(dir.sid, jst.dateStr);
  const stationRows = db
    .prepare(
      `SELECT station_id, name_ja, name_zh FROM train_stations
       WHERE region_id = 'hokkaido' AND operator_id IN ('jr_hokkaido', 'donan_isaribi')`
    )
    .all();
  const byName = new Map();
  for (const s of stationRows) byName.set(s.name_ja, s);

  const nowSec = jst.secondsOfDay;
  const departures = [];
  const timetableByHour = {};

  for (const tr of parsedLine.trains) {
    const stopIdx = tr.stops.findIndex((s) => s.nameJa === dir.stationNameJa);
    if (stopIdx === -1) continue;
    const stop = tr.stops[stopIdx];
    if (!stop || !stop.depTime) continue;
    const hrKey = stop.depTime.slice(0, 2);
    const mmStr = stop.depTime.slice(3, 5);
    const remainingStops = tr.stops.slice(stopIdx + 1).map((st) => {
      const tSec = st.arrSec ?? st.depSec ?? stop.depSec;
      return {
        stationId: byName.get(st.nameJa)?.station_id || null,
        nameJa: st.nameJa,
        nameZh: byName.get(st.nameJa)?.name_zh || st.nameZh,
        arrTime: st.arrTime,
        depTime: st.depTime,
        displayTime: st.arrTime || st.depTime || '',
        minutesFromDep: tSec >= stop.depSec ? Math.round((tSec - stop.depSec) / 60) : null,
      };
    });
    const lastStop = remainingStops[remainingStops.length - 1];

    const entry = {
      time: stop.depTime,
      hour: hrKey,
      minute: mmStr,
      secOfDay: stop.depSec,
      typeJa: tr.trainNameJa,
      typeZh: tr.trainNameZh,
      typeShort: '普',
      typeColor: '#0284C7',
      destJa: tr.destinationJa,
      destZh: tr.destinationZh,
      destShort: tr.destinationZh.slice(0, 1),
      lineColor: '#0284C7',
      trainNo: tr.trainNo || '',
      trainNameZh: tr.trainNameZh,
      category: tr.category || 'local',
      seatBadges: tr.seatBadges || [],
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

  departures.sort((a, b) => a.secOfDay - b.secOfDay);
  for (const hr of Object.keys(timetableByHour)) {
    timetableByHour[hr].sort((a, b) => a.secOfDay - b.secOfDay);
  }

  const upcoming = departures
    .filter((d) => d.secOfDay >= nowSec - 60 && d.secOfDay <= nowSec + 6 * 3600)
    .slice(0, 30)
    .map((d) => {
      const etaMinutes = Math.max(0, Math.round((d.secOfDay - nowSec) / 60));
      return {
        ...d,
        etaMinutes,
        statusZh: etaMinutes <= 1 ? '即將發車' : etaMinutes <= 10 ? '準備發車' : '預定發車',
      };
    });

  return {
    directionNameJa: dir.directionName,
    directionNameZh: dir.directionNameZh,
    legends: {
      destinations: [...new Set(departures.map((d) => d.destJa))].map((destJa) => ({
        shortName: toTraditionalStationName(destJa).slice(0, 1),
        fullNameJa: destJa,
        fullNameZh: toTraditionalStationName(destJa),
      })),
      types: [{ shortName: '普', fullNameJa: '普通', fullNameZh: '普通', color: '#0284C7' }],
    },
    upcoming,
    timetableByHour,
    totalDeparturesToday: departures.length,
    dateFallback: Boolean(parsedLine.dateFallback),
  };
}

function selectCandidateLinesForStationDir(row, activeDir) {
  const lineText = `${activeDir?.lineName || ''} ${activeDir?.directionName || ''}`;
  const ids = new Set();

  if (/新幹線/.test(lineText)) {
    ids.add('jr_shinkansen');
  } else if (/函館本線/.test(lineText)) {
    if (row.area_id === 'do-nan') {
      ids.add('jr_hakodate_south');
      ids.add('jr_express_hokuto');
      if (row.name_ja === '函館' || row.name_ja === '五稜郭') ids.add('donan_isaribi');
    } else if (row.area_id === 'do-o') {
      ids.add('jr_hakodate_otaru_iwamizawa');
      ids.add('jr_rapid_airport');
      ids.add('jr_hakodate_mountain');
      ids.add('jr_express_north');
    } else if (row.area_id === 'do-hoku') {
      ids.add('jr_hakodate_asahikawa');
      ids.add('jr_express_north');
    }
  } else if (/千歳線/.test(lineText)) {
    ids.add('jr_rapid_airport');
    ids.add('jr_chitose_muroran');
    ids.add('jr_express_hokuto');
    ids.add('jr_express_east');
  } else if (/室蘭本線/.test(lineText)) {
    ids.add('jr_chitose_muroran');
    ids.add('jr_hakodate_south');
    ids.add('jr_muroran_iwamizawa');
    ids.add('jr_express_hokuto');
  } else if (/札沼線/.test(lineText)) {
    ids.add('jr_sassho_gakuen');
  } else if (/日高本線/.test(lineText)) {
    ids.add('jr_hidaka');
  } else if (/富良野線/.test(lineText)) {
    ids.add('jr_furano');
  } else if (/宗谷本線/.test(lineText)) {
    ids.add('jr_soya');
    ids.add('jr_express_north');
  } else if (/石北本線/.test(lineText)) {
    ids.add('jr_sekihoku');
    ids.add('jr_express_north');
  } else if (/釧網本線/.test(lineText)) {
    ids.add('jr_senmo');
  } else if (/石勝線|根室本線/.test(lineText)) {
    ids.add('jr_sekisho_nemuro');
    ids.add('jr_express_east');
    ids.add('jr_nemuro_furano');
    ids.add('jr_hanasaki');
  }

  return HOKKAIDO_TRAIN_LINES.filter((l) => ids.has(l.id));
}

/**
 * Enriches SearchEkihatsuTime station departures with train numbers, full train names,
 * seat badges, and exact remaining stops from official vtime.php timetables.
 */
async function enrichStationDeparturesWithVtime(db, row, activeDir, timetable, jst) {
  const candidateLines = selectCandidateLinesForStationDir(row, activeDir);
  if (candidateLines.length === 0) return timetable;

  const stationRows = db
    .prepare(
      `SELECT station_id, name_ja, name_zh FROM train_stations
       WHERE region_id = 'hokkaido' AND operator_id IN ('jr_hokkaido', 'donan_isaribi')`
    )
    .all();
  const byName = new Map();
  for (const s of stationRows) byName.set(s.name_ja, s);

  const tasks = [];
  for (const line of candidateLines) {
    tasks.push(
      fetchVtimeParsed(line.downSid, jst.dateStr, line.downExtraParams || '').catch(() => null),
      fetchVtimeParsed(line.upSid, jst.dateStr, line.upExtraParams || '').catch(() => null)
    );
  }
  const parsedList = (await Promise.all(tasks)).filter(Boolean);

  // Build index: depSec -> array of candidate enriched train records departing row.name_ja
  const byDepSec = new Map();
  for (const parsed of parsedList) {
    for (const tr of parsed.trains) {
      const idx = tr.stops.findIndex((s) => s.nameJa === row.name_ja);
      if (idx === -1 || idx >= tr.stops.length - 1) continue;
      const st = tr.stops[idx];
      const depSec = st.depSec ?? st.arrSec;
      if (depSec === null) continue;

      const remainingStops = tr.stops.slice(idx + 1).map((ns) => {
        const tSec = ns.arrSec ?? ns.depSec ?? depSec;
        return {
          stationId: byName.get(ns.nameJa)?.station_id || null,
          nameJa: ns.nameJa,
          nameZh: byName.get(ns.nameJa)?.name_zh || ns.nameZh,
          arrTime: ns.arrTime,
          depTime: ns.depTime,
          displayTime: ns.arrTime || ns.depTime || '',
          minutesFromDep: tSec >= depSec ? Math.round((tSec - depSec) / 60) : null,
        };
      });
      if (remainingStops.length === 0) continue;

      const lastStop = remainingStops[remainingStops.length - 1];
      const rec = {
        trainNo: tr.trainNo || '',
        trainNameZh: tr.trainNameZh,
        category: tr.category,
        seatBadges: tr.seatBadges || [],
        platformNo: tr.platformStationJa === row.name_ja ? tr.platformNo : '',
        platformStationZh:
          tr.platformStationJa === row.name_ja ? toTraditionalStationName(tr.platformStationJa) : '',
        destJa: tr.destinationJa,
        remainingStops,
        terminusArrTime: lastStop?.displayTime || '',
        totalMinutesToTerminus: lastStop?.minutesFromDep ?? null,
      };
      if (!byDepSec.has(depSec)) byDepSec.set(depSec, []);
      byDepSec.get(depSec).push(rec);
    }
  }

  const pickBest = (dep) => {
    const candidates = [
      ...(byDepSec.get(dep.secOfDay) || []),
      ...(byDepSec.get(dep.secOfDay - 60) || []),
      ...(byDepSec.get(dep.secOfDay + 60) || []),
    ];
    if (candidates.length === 0) return null;

    // Score by destination match, seatBadges richness, and stop list completeness
    let best = null;
    let bestScore = -1;
    for (const c of candidates) {
      let score = 0;
      if (c.destJa === dep.destJa || c.remainingStops[c.remainingStops.length - 1]?.nameJa === dep.destJa) {
        score += 50;
      } else if (c.remainingStops.some((s) => s.nameJa === dep.destJa)) {
        score += 20;
      }
      if (c.trainNo) score += 5;
      score += (c.seatBadges?.length || 0) * 4;
      score += Math.min(15, c.remainingStops.length);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  };

  const applyEnrich = (dep) => {
    const hit = pickBest(dep);
    if (!hit) return dep;
    return {
      ...dep,
      trainNo: hit.trainNo,
      trainNameZh: hit.trainNameZh,
      category: hit.category,
      seatBadges: hit.seatBadges,
      platformNo: hit.platformNo,
      platformStationZh: hit.platformStationZh,
      remainingStops: hit.remainingStops,
      terminusArrTime: hit.terminusArrTime,
      totalMinutesToTerminus: hit.totalMinutesToTerminus,
    };
  };

  const enrichedUpcoming = (timetable.upcoming || []).map(applyEnrich);
  const enrichedByHour = {};
  for (const [hr, items] of Object.entries(timetable.timetableByHour || {})) {
    enrichedByHour[hr] = items.map(applyEnrich);
  }

  return {
    ...timetable,
    upcoming: enrichedUpcoming,
    timetableByHour: enrichedByHour,
  };
}

export async function getTrainStationTimetable(db, stationId, { dirIdx = 0, jst }) {
  const row = db.prepare(`SELECT * FROM train_stations WHERE station_id = ?`).get(stationId);
  if (!row) return null;

  const directions = JSON.parse(row.directions_json || '[]');
  const safeIdx = Math.max(0, Math.min(dirIdx, Math.max(0, directions.length - 1)));
  const activeDir = directions[safeIdx] || null;

  let timetable = {
    directionNameJa: '',
    directionNameZh: '',
    legends: { destinations: [], types: [] },
    upcoming: [],
    timetableByHour: {},
    totalDeparturesToday: 0,
    dateFallback: false,
  };

  if (activeDir) {
    if (activeDir.source === 'sapporo_subway') {
      timetable = await getSapporoSubwayStationDepartures(activeDir, jst);
    } else if (activeDir.source === 'sapporo_tram') {
      timetable = getSapporoTramStationDepartures(db, activeDir, jst);
    } else if (activeDir.source === 'vtime_station') {
      timetable = await fetchVtimeStationDepartures(db, activeDir, jst);
    } else {
      timetable = await fetchEkihatsuForDirection(activeDir, jst);
      timetable = await enrichStationDeparturesWithVtime(db, row, activeDir, timetable, jst);
    }
  }

  const officialUrl =
    timetable.officialUrl ||
    (activeDir?.source === 'jr_ekihatsu' && activeDir.rawParams
      ? `${JR_EKIHATSU_PAGE}?${activeDir.rawParams}`
      : activeDir?.sid
        ? `${JR_VTIME_PAGE}?s=${activeDir.sid}`
        : 'https://www.jrhokkaido.co.jp/network/station/station.html');

  let facilities = {};
  try {
    facilities = JSON.parse(row.facilities_json || '{}');
  } catch {
    facilities = {};
  }

  return {
    station: {
      stationId: row.station_id,
      areaId: row.area_id,
      operatorId: row.operator_id,
      operatorNameZh: getTrainOperatorNameZh(row.operator_id),
      nameJa: row.name_ja,
      nameZh: row.name_zh,
      nameKana: row.name_kana,
      nameEn: row.name_en,
      stationCode: row.station_code,
      lineColor: row.line_color,
      lat: row.lat,
      lon: row.lon,
      isMajor: row.is_major,
      facilities: {
        hasMidoriWindow: Boolean(facilities.hasMidoriWindow),
        midoriHours: facilities.midoriHours || '',
        hasKitaca: Boolean(facilities.hasKitaca),
        hasLocker: Boolean(facilities.hasLocker),
        hasTalkingMachine: Boolean(facilities.hasTalkingMachine),
        barrierFreeUrl: facilities.barrierFreeUrl || '',
      },
    },
    jst,
    activeDirIdx: safeIdx,
    directions: directions.map((d, idx) => ({
      index: idx,
      label: d.label,
      labelZh: d.labelZh || d.label,
      lineName: d.lineName,
      lineNameZh: d.lineNameZh || d.lineName,
      directionName: d.directionName,
      directionNameZh: d.directionNameZh || d.directionName,
    })),
    officialUrl,
    ...timetable,
  };
}

function computeLiveTrainPosition(tr, byName, nowSec) {
  if (nowSec < tr.firstDepSec || nowSec > tr.lastArrSec) return null;
  const stops = tr.stops || [];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    const tA = a.depSec ?? a.arrSec;
    const tB = b.arrSec ?? b.depSec;
    if (tA === null || tB === null) continue;
    if (nowSec >= tA && nowSec <= tB) {
      const cA = byName.get(a.nameJa);
      const cB = byName.get(b.nameJa);
      if (!cA || !cB) return null;
      const frac = tB > tA ? Math.min(1, Math.max(0, (nowSec - tA) / (tB - tA))) : 0;
      const etaMinutes = Math.max(0, Math.round((tB - nowSec) / 60));
      return {
        trainNo: tr.trainNo,
        trainNameZh: tr.trainNameZh,
        category: tr.category,
        color: tr.color,
        destinationZh: tr.destinationZh,
        lat: cA.lat + (cB.lat - cA.lat) * frac,
        lon: cA.lon + (cB.lon - cA.lon) * frac,
        prevStopZh: a.nameZh,
        nextStopZh: b.nameZh,
        nextStopTime: b.arrTime || b.depTime || '',
        etaMinutes,
      };
    }
  }
  return null;
}

export async function getTrainLineTimetable(db, lineId, { direction = 'down', jst }) {
  if (lineId === SAPPORO_TRAM_LINE.id) {
    return getSapporoTramLineTimetable(db, { direction, jst });
  }
  if (SAPPORO_SUBWAY_LINES.some((l) => l.id === lineId)) {
    return getSapporoSubwayLineTimetable(lineId, { direction, jst });
  }

  const line = HOKKAIDO_TRAIN_LINES.find((l) => l.id === lineId);
  if (!line) return null;

  const isUp = direction === 'up';
  const sid = isUp ? line.upSid : line.downSid;
  const extraParams = isUp ? line.upExtraParams || '' : line.downExtraParams || '';
  const parsed = await fetchVtimeParsed(sid, jst.dateStr, extraParams);

  // Attach coordinates from train_stations table for map visualization
  const stationRows = db
    .prepare(
      `SELECT station_id, name_ja, name_zh, station_code, lat, lon, line_color
       FROM train_stations
       WHERE region_id = 'hokkaido' AND operator_id IN ('jr_hokkaido', 'donan_isaribi')`
    )
    .all();
  const byName = new Map();
  for (const s of stationRows) {
    byName.set(s.name_ja, s);
  }

  const nowSec = jst.secondsOfDay;
  const filteredTrains = line.requireStationsJa
    ? parsed.trains.filter((tr) =>
        tr.stops.some((st) => line.requireStationsJa.includes(st.nameJa))
      )
    : parsed.trains;

  const activeStationNames = line.requireStationsJa
    ? new Set(filteredTrains.flatMap((tr) => tr.stops.map((st) => st.nameJa)))
    : null;

  const stationsWithCoords = parsed.stations
    .filter((s) => !activeStationNames || activeStationNames.has(s.nameJa))
    .map((s) => {
      const hit = byName.get(s.nameJa);
      return {
        stationId: hit?.station_id || null,
        nameJa: s.nameJa,
        nameZh: hit?.name_zh || s.nameZh,
        stationCode: hit?.station_code || '',
        lat: hit?.lat ?? null,
        lon: hit?.lon ?? null,
      };
    });

  const liveTrains = [];
  const trains = filteredTrains.map((tr) => {
    const durationMin =
      tr.lastArrSec > tr.firstDepSec
        ? Math.round((tr.lastArrSec - tr.firstDepSec) / 60)
        : null;
    const isRunning = nowSec >= tr.firstDepSec && nowSec <= tr.lastArrSec;
    const isUpcoming = tr.firstDepSec >= nowSec - 300;
    const etaMinutes = isUpcoming ? Math.max(0, Math.round((tr.firstDepSec - nowSec) / 60)) : null;

    if (isRunning) {
      const pos = computeLiveTrainPosition(tr, byName, nowSec);
      if (pos) liveTrains.push(pos);
    }

    return {
      trainNo: tr.trainNo,
      trainNameJa: tr.trainNameJa,
      trainNameZh: tr.trainNameZh,
      category: tr.category,
      color: tr.color,
      originJa: tr.originJa,
      originZh: tr.originZh,
      destinationJa: tr.destinationJa,
      destinationZh: tr.destinationZh,
      firstDepTime: tr.firstDepTime,
      firstDepSec: tr.firstDepSec,
      lastArrTime: tr.lastArrTime,
      lastArrSec: tr.lastArrSec,
      durationMin,
      operatingNote: tr.operatingNote,
      seatBadges: tr.seatBadges || [],
      platformNo: tr.platformNo || '',
      platformStationZh: tr.platformStationJa ? toTraditionalStationName(tr.platformStationJa) : '',
      isRunning,
      isUpcoming,
      etaMinutes,
      stops: tr.stops.map((st) => {
        const sSec = st.arrSec ?? st.depSec ?? tr.firstDepSec;
        return {
          ...st,
          stationId: byName.get(st.nameJa)?.station_id || null,
          displayTime: st.depTime || st.arrTime || formatSecToHHMM(sSec),
          minutesFromDep: sSec >= tr.firstDepSec ? Math.round((sSec - tr.firstDepSec) / 60) : null,
        };
      }),
    };
  });

  return {
    line: {
      id: line.id,
      areaId: line.areaId,
      operatorNameZh: line.operatorNameZh,
      category: line.category,
      categoryLabelZh: line.categoryLabelZh,
      nameZh: line.nameZh,
      nameJa: line.nameJa,
      sectionZh: line.sectionZh,
      downLabelZh: line.downLabelZh,
      upLabelZh: line.upLabelZh,
      color: line.color,
    },
    direction: isUp ? 'up' : 'down',
    directionLabelZh: isUp ? line.upLabelZh : line.downLabelZh,
    jst,
    dateFallback: Boolean(parsed.dateFallback),
    officialUrl: `${JR_VTIME_PAGE}?s=${sid}&d=${jst.dateStr}${extraParams}`,
    stations: stationsWithCoords,
    liveTrains,
    trains,
    totalTrains: trains.length,
    runningCount: trains.filter((t) => t.isRunning).length,
  };
}

function selectCandidateLinesForPair(fromRow, toRow) {
  const fromDirs = JSON.parse(fromRow.directions_json || '[]');
  const toDirs = JSON.parse(toRow.directions_json || '[]');
  const combinedText = [
    ...fromDirs.map((d) => `${d.lineName} ${d.directionName}`),
    ...toDirs.map((d) => `${d.lineName} ${d.directionName}`),
  ].join(' ');

  const ids = new Set();
  const areas = new Set([fromRow.area_id, toRow.area_id]);

  // Add lines matching operators / line keywords
  if (fromRow.operator_id === 'donan_isaribi' || toRow.operator_id === 'donan_isaribi' || /木古内|いさりび/.test(combinedText)) {
    ids.add('donan_isaribi');
  }
  if (/新幹線/.test(combinedText)) {
    ids.add('jr_shinkansen');
  }
  if (/函館本線/.test(combinedText)) {
    if (areas.has('do-nan')) ids.add('jr_hakodate_south');
    if (areas.has('do-o')) {
      ids.add('jr_hakodate_otaru_iwamizawa');
      ids.add('jr_hakodate_mountain');
    }
    if (areas.has('do-hoku')) ids.add('jr_hakodate_asahikawa');
  }
  if (/千歳線|室蘭本線/.test(combinedText)) {
    ids.add('jr_rapid_airport');
    ids.add('jr_chitose_muroran');
    if (areas.has('do-nan')) ids.add('jr_hakodate_south');
    ids.add('jr_muroran_iwamizawa');
  }
  if (/札沼線/.test(combinedText)) ids.add('jr_sassho_gakuen');
  if (/日高本線/.test(combinedText)) ids.add('jr_hidaka');
  if (/富良野線/.test(combinedText)) ids.add('jr_furano');
  if (/宗谷本線/.test(combinedText)) ids.add('jr_soya');
  if (/石北本線/.test(combinedText)) ids.add('jr_sekihoku');
  if (/釧網本線/.test(combinedText)) ids.add('jr_senmo');
  if (/石勝線|根室本線/.test(combinedText)) {
    ids.add('jr_sekisho_nemuro');
    ids.add('jr_nemuro_furano');
    ids.add('jr_hanasaki');
  }

  // Always include major intercity express lines when relevant areas overlap
  if (areas.has('do-nan') && (areas.has('do-o') || fromRow.is_major >= 65 || toRow.is_major >= 65)) {
    ids.add('jr_express_hokuto');
  }
  if (areas.has('do-hoku') || (areas.has('do-o') && areas.has('do-to'))) {
    ids.add('jr_express_north');
    ids.add('jr_express_east');
  }
  if (areas.has('do-to')) {
    ids.add('jr_express_east');
    ids.add('jr_express_north');
  }

  // Fallback: if nothing matched, include JR lines from both areas
  if (ids.size === 0) {
    for (const l of HOKKAIDO_TRAIN_LINES) {
      if (l.downSid && areas.has(l.areaId)) ids.add(l.id);
    }
  }

  return HOKKAIDO_TRAIN_LINES.filter((l) => l.downSid && ids.has(l.id));
}

/**
 * Point-to-point direct train search between any two Hokkaido stations (from -> to).
 */
export async function searchDirectTrains(db, { fromStationId, toStationId, jst }) {
  const fromRow = db.prepare(`SELECT * FROM train_stations WHERE station_id = ?`).get(fromStationId);
  const toRow = db.prepare(`SELECT * FROM train_stations WHERE station_id = ?`).get(toStationId);
  if (!fromRow || !toRow) return null;

  if (fromRow.operator_id === 'sapporo_subway' && toRow.operator_id === 'sapporo_subway') {
    return searchSapporoSubwayDirectTrains(db, fromRow, toRow, jst);
  }
  if (fromRow.operator_id === 'sapporo_tram' && toRow.operator_id === 'sapporo_tram') {
    return searchSapporoTramDirectTrains(db, fromRow, toRow, jst);
  }

  const candidateLines = selectCandidateLinesForPair(fromRow, toRow);

  const stationRows = db
    .prepare(
      `SELECT station_id, name_ja, name_zh, station_code, lat, lon
       FROM train_stations
       WHERE region_id = 'hokkaido' AND operator_id IN ('jr_hokkaido', 'donan_isaribi')`
    )
    .all();
  const byName = new Map();
  for (const s of stationRows) byName.set(s.name_ja, s);

  const fetchTasks = [];
  for (const line of candidateLines) {
    fetchTasks.push(
      fetchVtimeParsed(line.downSid, jst.dateStr, line.downExtraParams || '')
        .then((parsed) => ({ line, dir: 'down', parsed }))
        .catch(() => null),
      fetchVtimeParsed(line.upSid, jst.dateStr, line.upExtraParams || '')
        .then((parsed) => ({ line, dir: 'up', parsed }))
        .catch(() => null)
    );
  }
  const [resultsRaw, fareInfo] = await Promise.all([
    Promise.all(fetchTasks),
    getOfficialTrainFare(db, fromRow.name_ja, toRow.name_ja, jst),
  ]);
  const results = resultsRaw.filter(Boolean);

  const nowSec = jst.secondsOfDay;
  const dedup = new Map(); // key: trainNo|depSec
  let bestRouteStations = [];
  let dateFallback = false;

  for (const { line, parsed } of results) {
    if (parsed.dateFallback) dateFallback = true;
    const fromLineIdx = parsed.stations.findIndex((s) => s.nameJa === fromRow.name_ja);
    const toLineIdx = parsed.stations.findIndex((s) => s.nameJa === toRow.name_ja);
    if (fromLineIdx === -1 || toLineIdx === -1 || fromLineIdx >= toLineIdx) continue;

    // Keep the most detailed station sequence between from and to for map polyline
    const sliceStations = parsed.stations.slice(fromLineIdx, toLineIdx + 1);
    if (sliceStations.length > bestRouteStations.length) {
      bestRouteStations = sliceStations.map((s) => {
        const hit = byName.get(s.nameJa);
        return {
          stationId: hit?.station_id || null,
          nameJa: s.nameJa,
          nameZh: hit?.name_zh || s.nameZh,
          stationCode: hit?.station_code || '',
          lat: hit?.lat ?? null,
          lon: hit?.lon ?? null,
        };
      });
    }

    for (const tr of parsed.trains) {
      const fIdx = tr.stops.findIndex((s) => s.nameJa === fromRow.name_ja);
      const tIdx = tr.stops.findIndex((s) => s.nameJa === toRow.name_ja);
      if (fIdx === -1 || tIdx === -1 || fIdx >= tIdx) continue;

      const fStop = tr.stops[fIdx];
      const tStop = tr.stops[tIdx];
      const depTime = fStop.depTime || fStop.arrTime;
      const depSec = fStop.depSec ?? fStop.arrSec;
      const arrTime = tStop.arrTime || tStop.depTime;
      const arrSec = tStop.arrSec ?? tStop.depSec;
      if (!depTime || !arrTime || depSec === null || arrSec === null) continue;

      const durationMin = arrSec >= depSec ? Math.round((arrSec - depSec) / 60) : null;
      const segmentStops = tr.stops.slice(fIdx, tIdx + 1).map((st) => {
        const sSec = st.arrSec ?? st.depSec ?? depSec;
        return {
          ...st,
          stationId: byName.get(st.nameJa)?.station_id || null,
          displayTime: st.depTime || st.arrTime || formatSecToHHMM(sSec),
          minutesFromDep: sSec >= depSec ? Math.round((sSec - depSec) / 60) : null,
        };
      });

      const isRunning = nowSec >= depSec && nowSec <= arrSec;
      const isUpcoming = depSec >= nowSec - 180;
      const etaMinutes = isUpcoming ? Math.max(0, Math.round((depSec - nowSec) / 60)) : null;

      const key = `${tr.trainNo || tr.trainNameJa}|${depSec}`;
      const platformMatchesSegment =
        tr.platformNo &&
        tr.platformStationJa &&
        (tr.platformStationJa === fromRow.name_ja || tr.platformStationJa === toRow.name_ja);

      const candidate = {
        trainNo: tr.trainNo,
        trainNameJa: tr.trainNameJa,
        trainNameZh: tr.trainNameZh,
        category: tr.category,
        color: tr.color,
        lineId: line.id,
        lineNameZh: line.categoryLabelZh,
        operatorNameZh: line.operatorNameZh,
        depTime,
        depSec,
        arrTime,
        arrSec,
        durationMin,
        stopCount: segmentStops.length - 1,
        seatBadges: tr.seatBadges || [],
        platformNo: platformMatchesSegment ? tr.platformNo : '',
        platformStationZh: platformMatchesSegment
          ? toTraditionalStationName(tr.platformStationJa)
          : '',
        operatingNote: tr.operatingNote || '',
        destinationZh: tr.destinationZh,
        isRunning,
        isUpcoming,
        etaMinutes,
        stops: segmentStops,
      };

      const prev = dedup.get(key);
      if (
        !prev ||
        candidate.seatBadges.length > prev.seatBadges.length ||
        (candidate.platformNo && !prev.platformNo) ||
        candidate.stops.length > prev.stops.length
      ) {
        dedup.set(key, candidate);
      }
    }
  }

  const trains = [...dedup.values()]
    .sort((a, b) => a.depSec - b.depSec)
    .map((tr) => ({
      ...tr,
      fare: computeTrainFareSummary(fareInfo, tr.category, tr.seatBadges),
    }));
  const liveTrains = [];
  for (const tr of trains) {
    if (!tr.isRunning) continue;
    const pos = computeLiveTrainPosition(
      { ...tr, firstDepSec: tr.depSec, lastArrSec: tr.arrSec },
      byName,
      nowSec
    );
    if (pos) liveTrains.push(pos);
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
    dateFallback,
    fareInfo,
    stations: bestRouteStations,
    liveTrains,
    trains,
    totalTrains: trains.length,
    upcomingCount: trains.filter((t) => t.isUpcoming).length,
    runningCount: liveTrains.length,
  };
}

