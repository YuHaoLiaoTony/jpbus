import { formatSecToHHMM, haversineKm } from '../dynamics.mjs';
import { getRegionPlugin } from '../../regions/registry.mjs';
import { buildGoogleMapsWalkUrl } from './graph.mjs';


/**
 * Computes accurate fare for each transit leg via regional railAdapter + GTFS SQLite fares table.
 */
export async function enrichItineraryFares(db, legs, jst, { regionId = 'hokkaido' } = {}) {
  const region = getRegionPlugin(regionId);
  const railAdapter = region?.railAdapter || null;
  let totalFare = 0;
  let fareUnknown = false;

  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (leg.mode === 'walk') continue;

    if (railAdapter?.resolveLegFare) {
      const prevTransitIdx = [...legs.slice(0, i)]
        .reverse()
        .findIndex((l) => l.mode !== 'walk');
      const prevTransit = prevTransitIdx >= 0 ? legs[i - 1 - prevTransitIdx] : null;
      const resolved = await railAdapter.resolveLegFare(db, leg, { prevTransit, jst });
      if (resolved !== undefined) {
        if (resolved.unknown) {
          fareUnknown = true;
        } else {
          leg.fareYen = resolved.fareYen;
          leg.fareNoteZh = resolved.fareNoteZh;
          if (resolved.subwayOriginId) {
            leg._subwayOriginId = resolved.subwayOriginId;
          }
          totalFare += resolved.fareYen;
        }
        continue;
      }
    }

    // GTFS bus / tram / monorail lookup from SQLite `fares` table
    if (leg.operatorId && leg.from._zoneId && leg.to._zoneId) {
      const fRow = db
        .prepare(
          `SELECT price FROM fares WHERE operator_id = ? AND origin_zone = ? AND dest_zone = ? LIMIT 1`
        )
        .get(leg.operatorId, leg.from._zoneId, leg.to._zoneId);
      if (fRow && Number.isFinite(fRow.price) && fRow.price > 0) {
        leg.fareYen = fRow.price;
        leg.fareNoteZh = `¥${fRow.price}`;
        totalFare += fRow.price;
        continue;
      }
    }

    const fallback = region?.operatorHooks?.getFallbackLegFare?.(leg);
    if (fallback && Number.isFinite(fallback.fareYen)) {
      leg.fareYen = fallback.fareYen;
      leg.fareNoteZh = fallback.fareNoteZh || `約 ¥${fallback.fareYen}`;
      totalFare += fallback.fareYen;
    } else {
      fareUnknown = true;
    }
  }

  // Strip private temp keys
  for (const leg of legs) {
    delete leg._subwayOriginId;
    if (leg.from) delete leg.from._zoneId;
    if (leg.to) delete leg.to._zoneId;
  }

  return {
    totalFareYen: totalFare > 0 ? totalFare : null,
    isEstimatedFare: fareUnknown,
  };
}

/**
 * Formats a raw RAPTOR journey into a frontend-ready Itinerary object.
 */
export async function formatJourney(
  db,
  graph,
  journey,
  origin,
  dest,
  jst,
  { regionId = graph?.regionId || 'hokkaido' } = {}
) {
  const legs = [];
  const firstRide = journey.rawLegs.find((l) => l.type === 'ride');
  // Shift origin departure time cleanly so user doesn't wait unnecessarily at the first stop!
  const accessLeg = journey.rawLegs[0]?.type === 'access' ? journey.rawLegs[0] : null;
  const effectiveDepSec =
    firstRide && accessLeg ? Math.max(accessLeg.depSec, firstRide.depSec - accessLeg.walkSec) : jst.secondsOfDay;

  for (const rl of journey.rawLegs) {
    if (rl.type === 'access') {
      const toNode = graph.nodes[rl.toNodeIdx];
      if (rl.roadM >= 40) {
        const legDep = effectiveDepSec;
        const legArr = firstRide ? firstRide.depSec : legDep + rl.walkSec;
        legs.push({
          mode: 'walk',
          color: '#64748B',
          operatorId: 'walk',
          operatorNameZh: '步行',
          routeNameZh: `步行至 ${toNode.nameZh}`,
          trainNo: '',
          headsign: '',
          depTime: formatSecToHHMM(legDep),
          arrTime: formatSecToHHMM(legArr),
          depSec: legDep,
          arrSec: legArr,
          durationMin: Math.max(1, Math.round(rl.walkSec / 60)),
          distanceM: rl.roadM,
          stopCount: 0,
          from: { nameZh: origin.nameZh, nameJa: origin.nameJa, lat: origin.lat, lon: origin.lon },
          to: {
            nameZh: toNode.nameZh,
            nameJa: toNode.nameJa,
            lat: toNode.lat,
            lon: toNode.lon,
            stationId: toNode.stationId,
            stopUid: toNode.stopUid,
          },
          polyline: [
            [origin.lat, origin.lon],
            [toNode.lat, toNode.lon],
          ],
          googleMapsWalkUrl: buildGoogleMapsWalkUrl(origin.lat, origin.lon, toNode.lat, toNode.lon),
        });
      }
    } else if (rl.type === 'transfer') {
      const fromNode = graph.nodes[rl.fromNodeIdx];
      const toNode = graph.nodes[rl.toNodeIdx];
      legs.push({
        mode: 'walk',
        color: '#64748B',
        operatorId: 'walk',
        operatorNameZh: '步行轉乘',
        routeNameZh: `步行轉乘至 ${toNode.nameZh}`,
        trainNo: '',
        headsign: '',
        depTime: formatSecToHHMM(rl.depSec),
        arrTime: formatSecToHHMM(rl.arrSec),
        depSec: rl.depSec,
        arrSec: rl.arrSec,
        durationMin: Math.max(1, Math.round(rl.walkSec / 60)),
        distanceM: rl.roadM,
        stopCount: 0,
        from: {
          nameZh: fromNode.nameZh,
          nameJa: fromNode.nameJa,
          lat: fromNode.lat,
          lon: fromNode.lon,
          stationId: fromNode.stationId,
          stopUid: fromNode.stopUid,
        },
        to: {
          nameZh: toNode.nameZh,
          nameJa: toNode.nameJa,
          lat: toNode.lat,
          lon: toNode.lon,
          stationId: toNode.stationId,
          stopUid: toNode.stopUid,
        },
        polyline: [
          [fromNode.lat, fromNode.lon],
          [toNode.lat, toNode.lon],
        ],
        googleMapsWalkUrl: buildGoogleMapsWalkUrl(fromNode.lat, fromNode.lon, toNode.lat, toNode.lon),
      });
    } else if (rl.type === 'ride') {
      const route = graph.routes[rl.routeIdx];
      const fromNode = graph.nodes[route.stops[rl.boardPos]];
      const toNode = graph.nodes[route.stops[rl.alightPos]];
      const stopsSlice = [];
      const polyline = [];
      for (let p = rl.boardPos; p <= rl.alightPos; p++) {
        const sn = graph.nodes[route.stops[p]];
        polyline.push([sn.lat, sn.lon]);
        stopsSlice.push({
          nameZh: sn.nameZh,
          nameJa: sn.nameJa,
          time: formatSecToHHMM(p === rl.boardPos ? rl.trip.depSecs[p] : rl.trip.arrSecs[p]),
          stationId: sn.stationId,
          stopUid: sn.stopUid,
        });
      }
      legs.push({
        mode: route.meta.mode,
        category: rl.trip.meta.category || route.meta.category,
        color: route.meta.color,
        operatorId: route.meta.operatorId,
        operatorNameZh: route.meta.operatorNameZh,
        routeUid: route.meta.routeUid,
        lineId: route.meta.lineId,
        routeNameZh: rl.trip.meta.trainNameZh || route.meta.routeNameZh,
        trainNo: rl.trip.meta.trainNo || '',
        headsign: rl.trip.meta.headsign || toNode.nameZh,
        seatBadges: rl.trip.meta.seatBadges || [],
        platformNo: rl.trip.meta.platformNo || '',
        depTime: formatSecToHHMM(rl.depSec),
        arrTime: formatSecToHHMM(rl.arrSec),
        depSec: rl.depSec,
        arrSec: rl.arrSec,
        durationMin: Math.max(1, Math.round((rl.arrSec - rl.depSec) / 60)),
        distanceM: Math.round(haversineKm(fromNode.lat, fromNode.lon, toNode.lat, toNode.lon) * 1000),
        stopCount: rl.alightPos - rl.boardPos,
        from: {
          nameZh: fromNode.nameZh,
          nameJa: fromNode.nameJa,
          lat: fromNode.lat,
          lon: fromNode.lon,
          stationId: fromNode.stationId,
          stopUid: fromNode.stopUid,
          _zoneId: fromNode.zoneId,
        },
        to: {
          nameZh: toNode.nameZh,
          nameJa: toNode.nameJa,
          lat: toNode.lat,
          lon: toNode.lon,
          stationId: toNode.stationId,
          stopUid: toNode.stopUid,
          _zoneId: toNode.zoneId,
        },
        stops: stopsSlice,
        polyline,
      });
    }
  }

  // Final egress walk leg from last alighting stop to destination
  const eg = journey.egress;
  const lastNode = graph.nodes[eg.nodeIdx];
  if (eg.roadM >= 40) {
    legs.push({
      mode: 'walk',
      color: '#64748B',
      operatorId: 'walk',
      operatorNameZh: '步行抵達',
      routeNameZh: `步行至 ${dest.nameZh}`,
      trainNo: '',
      headsign: '',
      depTime: formatSecToHHMM(eg.arrAtStop),
      arrTime: formatSecToHHMM(eg.destArr),
      depSec: eg.arrAtStop,
      arrSec: eg.destArr,
      durationMin: Math.max(1, Math.round(eg.walkSec / 60)),
      distanceM: eg.roadM,
      stopCount: 0,
      from: {
        nameZh: lastNode.nameZh,
        nameJa: lastNode.nameJa,
        lat: lastNode.lat,
        lon: lastNode.lon,
        stationId: lastNode.stationId,
        stopUid: lastNode.stopUid,
      },
      to: { nameZh: dest.nameZh, nameJa: dest.nameJa, lat: dest.lat, lon: dest.lon },
      polyline: [
        [lastNode.lat, lastNode.lon],
        [dest.lat, dest.lon],
      ],
      googleMapsWalkUrl: buildGoogleMapsWalkUrl(lastNode.lat, lastNode.lon, dest.lat, dest.lon),
    });
  }

  const { totalFareYen, isEstimatedFare } = await enrichItineraryFares(db, legs, jst, { regionId });
  const transitLegs = legs.filter((l) => l.mode !== 'walk');
  const firstLeg = legs[0];
  const lastLeg = legs[legs.length - 1];
  const totalDurationMin = Math.max(1, Math.round((lastLeg.arrSec - firstLeg.depSec) / 60));
  const totalWalkMin = legs
    .filter((l) => l.mode === 'walk')
    .reduce((sum, l) => sum + l.durationMin, 0);

  return {
    id: `${transitLegs.map((l) => `${l.operatorId}:${l.routeNameZh}:${l.from.nameJa}->${l.to.nameJa}:${l.depTime}`).join('|')}`,
    depTime: firstLeg.depTime,
    arrTime: lastLeg.arrTime,
    depSec: firstLeg.depSec,
    arrSec: lastLeg.arrSec,
    totalDurationMin,
    totalWalkMin,
    transfers: Math.max(0, transitLegs.length - 1),
    totalFareYen,
    isEstimatedFare,
    badges: [],
    modes: [...new Set(transitLegs.map((l) => l.mode))],
    legs,
    googleMapsUrl: `https://www.google.com/maps/dir/?api=1&travelmode=transit&origin=${origin.lat.toFixed(6)},${origin.lon.toFixed(6)}&destination=${dest.lat.toFixed(6)},${dest.lon.toFixed(6)}`,
  };
}
