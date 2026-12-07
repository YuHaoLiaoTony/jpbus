import { formatSecToHHMM, haversineKm } from './dynamics.mjs';
import { getRegionPlugin } from '../regions/registry.mjs';
import { searchPlaces } from './planner/places.mjs';
import {
  buildGoogleMapsWalkUrl,
  findAccessNodes,
  getGraphHealth,
  getOrBuildDailyGraph,
  invalidateGraphCache,
  walkMetrics,
} from './planner/graph.mjs';
import { runRaptor } from './planner/raptor.mjs';
import { formatJourney } from './planner/itinerary.mjs';

export { searchPlaces, getOrBuildDailyGraph, invalidateGraphCache, getGraphHealth };


const VALID_PREFERENCES = new Set([
  'best',
  'earliest',
  'fewest_transfers',
  'less_walking',
  'cheapest',
  'bus_preferred',
  'rail_preferred',
]);

export function normalizePlanPreference(pref) {
  const s = String(pref || '').trim().toLowerCase();
  return VALID_PREFERENCES.has(s) ? s : 'best';
}

/**
 * Top-level regional multi-modal trip planner entry point.
 */
export async function planHokkaidoTrips(
  db,
  {
    regionId = 'hokkaido',
    fromLat,
    fromLon,
    fromNameZh = '出發地',
    fromNameJa = '',
    toLat,
    toLon,
    toNameZh = '目的地',
    toNameJa = '',
    jst,
    includeExternalRail = true,
    preference: rawPreference = 'best',
  }
) {
  const preference = normalizePlanPreference(rawPreference);
  const origin = { lat: fromLat, lon: fromLon, nameZh: fromNameZh, nameJa: fromNameJa || fromNameZh };
  const dest = { lat: toLat, lon: toLon, nameZh: toNameZh, nameJa: toNameJa || toNameZh };

  const directWalk = walkMetrics(fromLat, fromLon, toLat, toLon);
  const graph = await getOrBuildDailyGraph(db, jst, { regionId, includeExternalRail });

  const accessNodes = findAccessNodes(graph, fromLat, fromLon);
  const egressNodes = findAccessNodes(graph, toLat, toLon);

  const rawCandidates = [];

  if (accessNodes.length > 0 && egressNodes.length > 0) {
    // Pass 1: All modes (JR Express/Rapid/Local + Subway + Tram + Bus)
    const mainResults = runRaptor(graph, {
      accessNodes,
      egressNodes,
      depSec: jst.secondsOfDay,
      maxRounds: 3,
      excludeExpress: false,
    });
    rawCandidates.push(...mainResults);

    // Pass 2: If best route uses JR Limited Express/Shinkansen, also compute a budget (no-express) option
    const usesExpress = mainResults.some((r) =>
      r.rawLegs.some(
        (l) =>
          l.type === 'ride' &&
          (l.trip?.meta?.category === 'express' || l.trip?.meta?.category === 'shinkansen')
      )
    );
    if (usesExpress) {
      const budgetResults = runRaptor(graph, {
        accessNodes,
        egressNodes,
        depSec: jst.secondsOfDay,
        maxRounds: 3,
        excludeExpress: true,
      });
      rawCandidates.push(...budgetResults);
    }

    // Pass 2b: Bus/Tram-only alternative for urban, airport (e.g. Sapporo <-> CTS ~41km), and regional bus corridors
    const directDistKm = haversineKm(fromLat, fromLon, toLat, toLon);
    const hasNearbyBusOrTramAccess = accessNodes.some((a) => {
      const n = graph.nodes[a.nodeIdx];
      return (n.mode === 'bus' || n.mode === 'tram') && a.roadM <= 900;
    });
    let busResults = [];
    if (directDistKm <= 160 && hasNearbyBusOrTramAccess) {
      busResults = runRaptor(graph, {
        accessNodes,
        egressNodes,
        depSec: jst.secondsOfDay,
        maxRounds: 3,
        excludeRail: true,
      });
      rawCandidates.push(...busResults);
    }

    // Pass 2c: Minimal-walk (door-to-door) passes using stops tightly adjacent to origin & destination
    const selectTightNodes = (nodes, { surfaceOnly = false } = {}) => {
      const pool = surfaceOnly
        ? nodes.filter((n) => {
            const m = graph.nodes[n.nodeIdx]?.mode;
            return m === 'bus' || m === 'tram';
          })
        : nodes;
      const sorted = [...pool].sort((a, b) => a.roadM - b.roadM);
      const within = sorted.filter((n) => n.roadM <= 480);
      if (within.length >= 2) return within;
      return sorted.slice(0, Math.min(6, sorted.length));
    };
    const tightAccess = selectTightNodes(accessNodes);
    const tightEgress = selectTightNodes(egressNodes);
    const isTighter =
      tightAccess.length < accessNodes.length || tightEgress.length < egressNodes.length;
    if (isTighter && tightAccess.length > 0 && tightEgress.length > 0) {
      const minWalkAll = runRaptor(graph, {
        accessNodes: tightAccess,
        egressNodes: tightEgress,
        depSec: jst.secondsOfDay,
        maxRounds: 3,
        excludeExpress: false,
      });
      rawCandidates.push(...minWalkAll);

      if (directDistKm <= 160) {
        const tightBusAccess = selectTightNodes(accessNodes, { surfaceOnly: true });
        const tightBusEgress = selectTightNodes(egressNodes, { surfaceOnly: true });
        if (tightBusAccess.length > 0 && tightBusEgress.length > 0) {
          const minWalkBus = runRaptor(graph, {
            accessNodes: tightBusAccess,
            egressNodes: tightBusEgress,
            depSec: jst.secondsOfDay,
            maxRounds: 3,
            excludeRail: true,
          });
          rawCandidates.push(...minWalkBus);
        }
      }
    }

    // Pass 3: Next departure windows so user sees alternative bus/rail corridors with different headways
    if (mainResults.length > 0) {
      const firstRide = mainResults[0].rawLegs.find((l) => l.type === 'ride');
      const nextDep = firstRide ? firstRide.depSec + 60 : jst.secondsOfDay + 900;
      const laterResults = runRaptor(graph, {
        accessNodes,
        egressNodes,
        depSec: nextDep,
        maxRounds: 3,
        excludeExpress: false,
      });
      if (laterResults.length > 0) {
        rawCandidates.push(...laterResults.slice(0, 2));
      }
    }
    if (busResults.length > 0) {
      const firstBusRide = busResults[0].rawLegs.find((l) => l.type === 'ride');
      if (firstBusRide) {
        const laterBus = runRaptor(graph, {
          accessNodes,
          egressNodes,
          depSec: firstBusRide.depSec + 60,
          maxRounds: 2,
          excludeRail: true,
        });
        if (laterBus.length > 0) {
          rawCandidates.push(...laterBus.slice(0, 2));
        }
      }
    }
    // Pass 3b: +20 min door-to-door bus window catches hourly-headway corridors (e.g. 発42 -> 西21)
    if (directDistKm <= 35 && isTighter) {
      const tightBusAccess = selectTightNodes(accessNodes, { surfaceOnly: true });
      const tightBusEgress = selectTightNodes(egressNodes, { surfaceOnly: true });
      if (tightBusAccess.length > 0 && tightBusEgress.length > 0) {
        const laterDoorBus = runRaptor(graph, {
          accessNodes: tightBusAccess,
          egressNodes: tightBusEgress,
          depSec: jst.secondsOfDay + 20 * 60,
          maxRounds: 2,
          excludeRail: true,
        });
        rawCandidates.push(...laterDoorBus);
      }
    }

    // Pass 4: Preference-targeted extra RAPTOR searches so switching sort/preference uncovers deeper options
    if (preference === 'fewest_transfers') {
      for (const offsetMin of [0, 15, 30]) {
        rawCandidates.push(
          ...runRaptor(graph, {
            accessNodes,
            egressNodes,
            depSec: jst.secondsOfDay + offsetMin * 60,
            maxRounds: 1,
            excludeExpress: false,
          }),
          ...runRaptor(graph, {
            accessNodes,
            egressNodes,
            depSec: jst.secondsOfDay + offsetMin * 60,
            maxRounds: 1,
            excludeRail: true,
          })
        );
      }
    } else if (preference === 'less_walking') {
      const selectUltraTight = (nodes, surfaceOnly = false) => {
        const pool = surfaceOnly
          ? nodes.filter((n) => {
              const m = graph.nodes[n.nodeIdx]?.mode;
              return m === 'bus' || m === 'tram';
            })
          : nodes;
        const sorted = [...pool].sort((a, b) => a.roadM - b.roadM);
        const within = sorted.filter((n) => n.roadM <= 320);
        return within.length >= 2 ? within : sorted.slice(0, Math.min(4, sorted.length));
      };
      const uA = selectUltraTight(accessNodes, false);
      const uE = selectUltraTight(egressNodes, false);
      const uBA = selectUltraTight(accessNodes, true);
      const uBE = selectUltraTight(egressNodes, true);
      for (const offsetMin of [0, 15, 30]) {
        if (uA.length > 0 && uE.length > 0) {
          rawCandidates.push(
            ...runRaptor(graph, {
              accessNodes: uA,
              egressNodes: uE,
              depSec: jst.secondsOfDay + offsetMin * 60,
              maxRounds: 3,
            })
          );
        }
        if (uBA.length > 0 && uBE.length > 0) {
          rawCandidates.push(
            ...runRaptor(graph, {
              accessNodes: uBA,
              egressNodes: uBE,
              depSec: jst.secondsOfDay + offsetMin * 60,
              maxRounds: 3,
              excludeRail: true,
            })
          );
        }
      }
    } else if (preference === 'cheapest') {
      for (const offsetMin of [0, 20]) {
        rawCandidates.push(
          ...runRaptor(graph, {
            accessNodes,
            egressNodes,
            depSec: jst.secondsOfDay + offsetMin * 60,
            maxRounds: 3,
            excludeExpress: true,
          }),
          ...runRaptor(graph, {
            accessNodes,
            egressNodes,
            depSec: jst.secondsOfDay + offsetMin * 60,
            maxRounds: 2,
            excludeRail: true,
          })
        );
      }
    } else if (preference === 'bus_preferred') {
      for (const offsetMin of [10, 25, 40]) {
        rawCandidates.push(
          ...runRaptor(graph, {
            accessNodes,
            egressNodes,
            depSec: jst.secondsOfDay + offsetMin * 60,
            maxRounds: 3,
            excludeRail: true,
          })
        );
      }
    } else if (preference === 'rail_preferred' || preference === 'earliest') {
      for (const offsetMin of [10, 25]) {
        rawCandidates.push(
          ...runRaptor(graph, {
            accessNodes,
            egressNodes,
            depSec: jst.secondsOfDay + offsetMin * 60,
            maxRounds: 3,
            excludeExpress: false,
          })
        );
      }
    }
  }

  // Format and deduplicate itineraries
  const dedup = new Map();
  for (const cand of rawCandidates) {
    const it = await formatJourney(db, graph, cand, origin, dest, jst, { regionId });
    const prev = dedup.get(it.id);
    if (!prev || it.arrSec < prev.arrSec) {
      dedup.set(it.id, it);
    }
  }

  let itineraries = [...dedup.values()];

  // Include direct walk option if <= 1400m road distance
  if (directWalk.roadM <= 1400) {
    const arrSec = jst.secondsOfDay + directWalk.walkSec;
    itineraries.push({
      id: 'walk:direct',
      depTime: formatSecToHHMM(jst.secondsOfDay),
      arrTime: formatSecToHHMM(arrSec),
      depSec: jst.secondsOfDay,
      arrSec,
      totalDurationMin: directWalk.walkMin,
      totalWalkMin: directWalk.walkMin,
      transfers: 0,
      totalFareYen: 0,
      isEstimatedFare: false,
      badges: ['步行直達'],
      modes: ['walk'],
      legs: [
        {
          mode: 'walk',
          color: '#64748B',
          operatorId: 'walk',
          operatorNameZh: '步行',
          routeNameZh: `步行直達 ${dest.nameZh}`,
          trainNo: '',
          headsign: '',
          depTime: formatSecToHHMM(jst.secondsOfDay),
          arrTime: formatSecToHHMM(arrSec),
          depSec: jst.secondsOfDay,
          arrSec,
          durationMin: directWalk.walkMin,
          distanceM: directWalk.roadM,
          stopCount: 0,
          from: origin,
          to: dest,
          polyline: [
            [origin.lat, origin.lon],
            [dest.lat, dest.lon],
          ],
          googleMapsWalkUrl: buildGoogleMapsWalkUrl(origin.lat, origin.lon, dest.lat, dest.lon),
        },
      ],
      googleMapsUrl: buildGoogleMapsWalkUrl(origin.lat, origin.lon, dest.lat, dest.lon),
    });
  }

  // Sort and select itineraries according to user preference
  const MAX_ITINERARIES = 5;
  const isSurfaceOnly = (it) =>
    it.id !== 'walk:direct' &&
    it.modes.length > 0 &&
    it.modes.every((m) => m === 'bus' || m === 'tram');
  const usesRailMode = (it) =>
    it.modes.includes('subway') || it.modes.includes('train');
  // Treat incomplete/estimated fares as unknown when ranking by cheapest so partial-fare routes never falsely beat fully priced routes
  const fareVal = (it) =>
    it.totalFareYen !== null && !it.isEstimatedFare ? it.totalFareYen : 99999;
  const rankScore = (it) => it.arrSec + (it.transfers || 0) * 180;

  const compareByPreference = (a, b) => {
    if (preference === 'earliest') {
      return (
        Math.floor(a.arrSec / 60) - Math.floor(b.arrSec / 60) ||
        a.totalDurationMin - b.totalDurationMin ||
        a.transfers - b.transfers ||
        fareVal(a) - fareVal(b)
      );
    }
    if (preference === 'fewest_transfers') {
      return (
        a.transfers - b.transfers ||
        a.arrSec - b.arrSec ||
        a.totalWalkMin - b.totalWalkMin ||
        fareVal(a) - fareVal(b)
      );
    }
    if (preference === 'less_walking') {
      return (
        a.totalWalkMin - b.totalWalkMin ||
        a.arrSec - b.arrSec ||
        a.transfers - b.transfers ||
        fareVal(a) - fareVal(b)
      );
    }
    if (preference === 'cheapest') {
      return (
        fareVal(a) - fareVal(b) ||
        a.arrSec - b.arrSec ||
        a.transfers - b.transfers ||
        a.totalWalkMin - b.totalWalkMin
      );
    }
    if (preference === 'bus_preferred') {
      const aBus = isSurfaceOnly(a) ? 0 : a.id === 'walk:direct' ? 0 : 1;
      const bBus = isSurfaceOnly(b) ? 0 : b.id === 'walk:direct' ? 0 : 1;
      return (
        aBus - bBus ||
        rankScore(a) - rankScore(b) ||
        a.arrSec - b.arrSec ||
        a.transfers - b.transfers
      );
    }
    if (preference === 'rail_preferred') {
      const aRail = usesRailMode(a) ? 0 : 1;
      const bRail = usesRailMode(b) ? 0 : 1;
      return (
        aRail - bRail ||
        rankScore(a) - rankScore(b) ||
        a.arrSec - b.arrSec ||
        a.transfers - b.transfers
      );
    }
    // Default: 'best' (balanced arrival + 3-min transfer weight)
    return (
      rankScore(a) - rankScore(b) ||
      a.arrSec - b.arrSec ||
      a.transfers - b.transfers ||
      fareVal(a) - fareVal(b)
    );
  };

  itineraries.sort(compareByPreference);

  const patternSig = (it) =>
    it.id === 'walk:direct'
      ? 'walk:direct'
      : it.legs
          .filter((l) => l.mode !== 'walk')
          .map((l) => `${l.operatorId}:${l.routeNameZh}`)
          .join('>');

  const transitCandidates = itineraries.filter((it) => it.id !== 'walk:direct');
  const fastestTransitArr = transitCandidates.reduce(
    (min, it) => Math.min(min, it.arrSec),
    Number.POSITIVE_INFINITY
  );
  const horizonMin = preference === 'best' || preference === 'earliest' ? 45 : 75;
  const reasonableTransit = transitCandidates.filter(
    (it) => it.arrSec <= fastestTransitArr + horizonMin * 60
  );

  const selected = [];
  const selectedIds = new Set();
  const seenPatterns = new Set();

  // Prune redundant extra-transfer tails (e.g. riding the same first bus and adding a pointless 1-stop transfer
  // at the end, or a strictly worse 3-leg option) while keeping distinct 0- and 1-transfer corridors.
  const firstTransitKey = (it) => {
    const leg = it.legs.find((l) => l.mode !== 'walk');
    return leg ? `${leg.operatorId}:${leg.routeNameZh}` : '';
  };
  const isStrictlyDominated = (it) =>
    selected.some(
      (p) =>
        p.id !== 'walk:direct' &&
        (it.transfers >= 2 || firstTransitKey(p) === firstTransitKey(it)) &&
        p.arrSec <= it.arrSec &&
        p.transfers < it.transfers &&
        fareVal(p) <= fareVal(it) &&
        p.totalWalkMin <= it.totalWalkMin + 2
    );

  const tryPick = (it, { allowSamePattern = false, allowDominated = false } = {}) => {
    if (!it || selectedIds.has(it.id) || selected.length >= MAX_ITINERARIES) return false;
    if (!allowDominated && isStrictlyDominated(it)) return false;
    const sig = patternSig(it);
    if (!allowSamePattern && seenPatterns.has(sig)) return false;
    selectedIds.add(it.id);
    seenPatterns.add(sig);
    selected.push(it);
    return true;
  };

  // Always keep direct walk option if present
  const directWalkOpt = itineraries.find((it) => it.id === 'walk:direct');
  if (directWalkOpt) tryPick(directWalkOpt);

  if (reasonableTransit.length > 0) {
    if (preference === 'best') {
      // 1. Best overall (rank #1)
      tryPick(reasonableTransit[0]);

      // 2. Shortest walking (door-to-door) option
      const minWalkOpt = [...reasonableTransit].sort(
        (a, b) => a.totalWalkMin - b.totalWalkMin || rankScore(a) - rankScore(b)
      )[0];
      if (minWalkOpt && minWalkOpt.totalWalkMin + 3 < reasonableTransit[0].totalWalkMin) {
        tryPick(minWalkOpt);
      }

      // 3. Direct / fewest-transfers option
      const fewestTransfersOpt = [...reasonableTransit].sort(
        (a, b) => a.transfers - b.transfers || rankScore(a) - rankScore(b)
      )[0];
      if (fewestTransfersOpt && fewestTransfersOpt.transfers < reasonableTransit[0].transfers) {
        tryPick(fewestTransfersOpt);
      }

      // 4. Pure bus/tram option (if not already selected)
      const surfaceOpt = reasonableTransit.find((it) => isSurfaceOnly(it));
      if (surfaceOpt && !selected.some((s) => isSurfaceOnly(s))) {
        tryPick(surfaceOpt);
      }

      // 5. Rail/Subway option (if best was surface-only and a competitive rail option exists)
      const railOpt = reasonableTransit.find((it) => usesRailMode(it));
      if (railOpt && !selected.some((s) => usesRailMode(s))) {
        tryPick(railOpt);
      }

      // 6. Cheapest priced option
      const pricedCandidates = reasonableTransit.filter((it) => it.totalFareYen !== null);
      if (pricedCandidates.length > 0) {
        const cheapestOpt = [...pricedCandidates].sort(
          (a, b) => a.totalFareYen - b.totalFareYen || rankScore(a) - rankScore(b)
        )[0];
        tryPick(cheapestOpt);
      }
    } else if (preference === 'bus_preferred') {
      // Pick distinct surface-only routes first; only fall back to rail-mixed if < 2 surface options
      const surfacePool = reasonableTransit.filter((it) => isSurfaceOnly(it));
      for (const it of surfacePool) {
        if (selected.length >= MAX_ITINERARIES) break;
        tryPick(it);
      }
      if (selected.length < 3) {
        for (const it of surfacePool) {
          if (selected.length >= 3) break;
          if (tryPick(it, { allowSamePattern: true })) {
            if (!it.badges.includes('下班車')) it.badges.push('下班車');
          }
        }
      }
    } else if (preference === 'rail_preferred') {
      const railPool = reasonableTransit.filter((it) => usesRailMode(it));
      for (const it of railPool) {
        if (selected.length >= MAX_ITINERARIES) break;
        tryPick(it);
      }
      if (selected.length < 3) {
        for (const it of railPool) {
          if (selected.length >= 3) break;
          if (tryPick(it, { allowSamePattern: true })) {
            if (!it.badges.includes('下班車')) it.badges.push('下班車');
          }
        }
      }
    }

    // Fill remaining slots up to MAX_ITINERARIES with top preference-sorted distinct route patterns
    for (const it of reasonableTransit) {
      if (selected.length >= MAX_ITINERARIES) break;
      tryPick(it);
    }

    // If we still have < 3 total options, allow later-departure backups of top route patterns
    if (selected.length < 3) {
      for (const it of reasonableTransit) {
        if (selected.length >= 3) break;
        if (tryPick(it, { allowSamePattern: true })) {
          if (!it.badges.includes('下班車')) it.badges.push('下班車');
        }
      }
    }
  }

  // Re-sort final selected itineraries cleanly by active user preference
  selected.sort(compareByPreference);
  const pareto = selected;

  // Assign traveler-friendly recommendation badges
  if (pareto.length > 0) {
    const transitOnly = pareto.filter((p) => p.id !== 'walk:direct');
    if (transitOnly.length > 0) {
      const fastest = [...transitOnly].sort((a, b) => a.totalDurationMin - b.totalDurationMin)[0];
      if (!fastest.badges.includes('最快')) fastest.badges.push('最快');

      const leastWalk = [...transitOnly].sort(
        (a, b) => a.totalWalkMin - b.totalWalkMin || a.arrSec - b.arrSec
      )[0];
      const maxWalk = Math.max(...transitOnly.map((p) => p.totalWalkMin));
      if (
        leastWalk &&
        maxWalk - leastWalk.totalWalkMin >= 4 &&
        !leastWalk.badges.includes('最少步行')
      ) {
        leastWalk.badges.push('最少步行');
      }

      const direct = transitOnly.find((p) => p.transfers === 0);
      if (direct && !direct.badges.includes('直達免轉乘')) {
        direct.badges.push('直達免轉乘');
      }

      const hasRailOption = transitOnly.some((p) => usesRailMode(p));
      if (hasRailOption) {
        for (const p of transitOnly) {
          if (isSurfaceOnly(p) && !p.badges.includes('全程公車')) {
            p.badges.push('全程公車');
          }
        }
      }

      const priced = transitOnly.filter((p) => p.totalFareYen !== null);
      if (priced.length >= 2) {
        const cheapest = [...priced].sort((a, b) => a.totalFareYen - b.totalFareYen)[0];
        if (cheapest.totalFareYen < fastest.totalFareYen && !cheapest.badges.includes('最省票價')) {
          cheapest.badges.push('最省票價');
        }
      }
    }
  }

  // Delegate optional regional planner hint (e.g. Hakodate Bus hint in Hokkaido)
  const region = getRegionPlugin(regionId);
  const hakobusHintZh =
    region?.operatorHooks?.getPlannerHint?.({ fromLat, fromLon, toLat, toLon }) || '';

  return {
    from: origin,
    to: dest,
    jst,
    preference,
    directDistanceKm: Math.round(haversineKm(fromLat, fromLon, toLat, toLon) * 10) / 10,
    itineraries: pareto,
    count: pareto.length,
    hakobusHintZh,
    graphStats: graph.stats,
  };
}

export const planRegionTrips = planHokkaidoTrips;

