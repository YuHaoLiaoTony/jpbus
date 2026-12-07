
/**
 * Core RAPTOR multi-round search (rounds 1..maxRounds = 0..maxRounds-1 transfers).
 * Returns one best journey per round k (Pareto by transfers vs arrival time).
 */
export function runRaptor(
  graph,
  { accessNodes, egressNodes, depSec, maxRounds = 3, excludeExpress = false, excludeRail = false }
) {
  const N = graph.nodes.length;
  const INF = 1e9;
  const maxArrAllowed = depSec + 8 * 3600; // cap horizon at 8h

  // bestArr[k][s] = earliest arrival at stop s using <= k transit legs
  const bestArr = Array.from({ length: maxRounds + 1 }, () => new Int32Array(N).fill(INF));
  const bestOverall = new Int32Array(N).fill(INF);
  // parent[k][s] = backpointer for reconstructing path
  const parent = Array.from({ length: maxRounds + 1 }, () => new Array(N).fill(null));

  let markedStops = new Set();

  // Round 0: walking access from origin
  for (const a of accessNodes) {
    const arr = depSec + a.walkSec;
    if (arr < bestArr[0][a.nodeIdx]) {
      bestArr[0][a.nodeIdx] = arr;
      bestOverall[a.nodeIdx] = arr;
      parent[0][a.nodeIdx] = {
        type: 'access',
        fromLat: null,
        walkSec: a.walkSec,
        roadM: a.roadM,
        depSec,
        arrSec: arr,
      };
      markedStops.add(a.nodeIdx);
    }
  }

  const egressMap = new Map(egressNodes.map((e) => [e.nodeIdx, e]));
  const bestByRound = [];

  for (let k = 1; k <= maxRounds; k++) {
    // Copy previous round baseline
    bestArr[k].set(bestArr[k - 1]);

    // Collect candidate routes serving marked stops, tracking earliest boarding position
    const routeStartPos = new Map();
    for (const sIdx of markedStops) {
      const sRoutes = graph.nodes[sIdx].routes;
      for (let i = 0; i < sRoutes.length; i++) {
        const rIdx = sRoutes[i];
        const route = graph.routes[rIdx];
        if (
          excludeRail &&
          (route.meta.mode === 'train' || route.meta.mode === 'subway')
        ) {
          continue;
        }
        if (
          excludeExpress &&
          (route.meta.category === 'express' || route.meta.category === 'shinkansen')
        ) {
          continue;
        }
        const pos = route.stopPosMap.get(sIdx);
        if (pos === undefined) continue;
        const prevPos = routeStartPos.get(rIdx);
        if (prevPos === undefined || pos < prevPos) {
          routeStartPos.set(rIdx, pos);
        }
      }
    }

    const nextMarked = new Set();

    // Scan each active route
    for (const [rIdx, startPos] of routeStartPos.entries()) {
      const route = graph.routes[rIdx];
      const rStops = route.stops;
      const trips = route.trips;
      if (trips.length === 0) continue;

      let curTrip = null;
      let boardPos = -1;

      for (let p = startPos; p < rStops.length; p++) {
        const sIdx = rStops[p];

        // 1. Check if current trip improves arrival at sIdx
        if (curTrip !== null && p > boardPos) {
          // Enforce airport limousine bus pickup/drop-off rules (cannot ride intra-city or intra-airport)
          const bZone = graph.nodes[rStops[boardPos]]?.zoneId;
          const aZone = graph.nodes[sIdx]?.zoneId;
          const isAirportLimousine =
            route.meta.operatorId === 'hokto' || route.meta.operatorId === 'chuo_airport';
          const isIllegalAirportHop =
            isAirportLimousine &&
            bZone &&
            aZone &&
            bZone === aZone &&
            bZone !== 'OKADAMA';
          const arrAtStop = curTrip.arrSecs[p];
          if (
            !isIllegalAirportHop &&
            arrAtStop >= curTrip.depSecs[boardPos] &&
            arrAtStop >= depSec &&
            arrAtStop < bestOverall[sIdx] &&
            arrAtStop <= maxArrAllowed
          ) {
            bestArr[k][sIdx] = arrAtStop;
            bestOverall[sIdx] = arrAtStop;
            parent[k][sIdx] = {
              type: 'ride',
              routeIdx: rIdx,
              trip: curTrip,
              boardPos,
              alightPos: p,
              boardNodeIdx: rStops[boardPos],
              depSec: curTrip.depSecs[boardPos],
              arrSec: arrAtStop,
              prevRound: k - 1,
            };
            nextMarked.add(sIdx);
          }
        }

        // 2. Check if we can catch an earlier trip from previous round at sIdx
        const prevArr = bestArr[k - 1][sIdx];
        if (prevArr < INF && (curTrip === null || prevArr <= curTrip.depSecs[p])) {
          let found = null;
          for (let ti = 0; ti < trips.length; ti++) {
            const tr = trips[ti];
            if (tr.depSecs[p] >= prevArr) {
              if (!found || tr.depSecs[p] < found.depSecs[p]) {
                found = tr;
              }
            }
          }
          if (
            found &&
            (curTrip === null ||
              found.depSecs[p] < curTrip.depSecs[p] ||
              (found === curTrip && prevArr < bestArr[k - 1][rStops[boardPos]]))
          ) {
            curTrip = found;
            boardPos = p;
          }
        }
      }
    }

    // 3. Evaluate best arrival at Destination via egress stops for this round k BEFORE footpath transfers
    //    (so footpath transfers from nearby non-egress stops cannot clobber valid ride arrivals at egress stops).
    let bestDestArr = INF;
    let bestEgress = null;
    for (const [sIdx, eg] of egressMap.entries()) {
      const arrS = bestArr[k][sIdx];
      if (arrS >= INF) continue;
      if (parent[k][sIdx]?.type !== 'ride') continue;
      const totalArr = arrS + eg.walkSec;
      if (totalArr < bestDestArr) {
        bestDestArr = totalArr;
        bestEgress = { ...eg, arrAtStop: arrS, destArr: totalArr };
      }
    }

    if (bestEgress) {
      // Reconstruct leg chain
      const legs = [];
      let curNode = bestEgress.nodeIdx;
      let curK = k;
      let guard = 0;

      while (curK >= 0 && guard++ < 12) {
        const p = parent[curK][curNode];
        if (!p) break;
        if (p.type === 'access') {
          legs.push({ type: 'access', toNodeIdx: curNode, ...p });
          break;
        } else if (p.type === 'transfer') {
          legs.push({ type: 'transfer', toNodeIdx: curNode, ...p });
          curNode = p.fromNodeIdx;
        } else if (p.type === 'ride') {
          legs.push({ type: 'ride', toNodeIdx: curNode, ...p });
          curNode = p.boardNodeIdx;
          curK = p.prevRound;
        }
      }
      legs.reverse();
      if (legs.some((l) => l.type === 'ride')) {
        tightenTransferWaits(graph, legs, { depSec, excludeExpress, excludeRail });
        bestByRound.push({
          rounds: k,
          rawLegs: legs,
          egress: bestEgress,
        });
      }
    }

    // 4. Relax footpath transfers from newly improved ride stops (sorted earliest-first to prevent chained transfers)
    const transferMarked = new Set(nextMarked);
    const rideStopsSorted = [...nextMarked].sort((a, b) => bestArr[k][a] - bestArr[k][b]);
    for (const sIdx of rideStopsSorted) {
      if (parent[k][sIdx]?.type !== 'ride') continue;
      const arrAtS = bestArr[k][sIdx];
      const trList = graph.nodes[sIdx].transfers;
      for (let i = 0; i < trList.length; i++) {
        const tr = trList[i];
        const tArr = arrAtS + tr.walkSec;
        if (tArr < bestOverall[tr.toNodeIdx] && tArr <= maxArrAllowed) {
          bestArr[k][tr.toNodeIdx] = tArr;
          bestOverall[tr.toNodeIdx] = tArr;
          parent[k][tr.toNodeIdx] = {
            type: 'transfer',
            fromNodeIdx: sIdx,
            walkSec: tr.walkSec,
            roadM: tr.roadM,
            depSec: arrAtS,
            arrSec: tArr,
            prevRound: k,
          };
          transferMarked.add(tr.toNodeIdx);
        }
      }
    }

    markedStops = transferMarked;
    if (markedStops.size === 0) break;
  }

  return bestByRound;
}

/**
 * Backward pass: when an earlier ride leg arrives long before the next ride leg departs
 * (e.g. waiting 50 min at a transfer stop because RAPTOR picked the earliest Round-1 bus),
 * tighten it to the latest eligible trip between the same boarding & alighting stops
 * that still comfortably makes the connection.
 */
function tightenTransferWaits(graph, legs, { depSec, excludeExpress, excludeRail }) {
  for (let i = legs.length - 1; i >= 0; i--) {
    const leg = legs[i];
    if (leg.type !== 'ride') continue;

    // Find the next ride leg and any transfer walk between them
    let nextRideIdx = -1;
    let transferLeg = null;
    for (let j = i + 1; j < legs.length; j++) {
      if (legs[j].type === 'transfer') transferLeg = legs[j];
      if (legs[j].type === 'ride') {
        nextRideIdx = j;
        break;
      }
    }
    if (nextRideIdx < 0) continue;

    const nextRide = legs[nextRideIdx];
    const transferWalkSec = transferLeg ? transferLeg.walkSec : 60;
    const latestAllowedArr = nextRide.depSec - transferWalkSec;
    const idleWaitSec = latestAllowedArr - leg.arrSec;
    // Only tighten if there is >= 6 minutes of idle waiting at the transfer stop
    if (idleWaitSec < 360) continue;

    // Earliest allowed departure at leg.boardNodeIdx
    let earliestAllowedDep = depSec;
    if (i > 0) {
      const prev = legs[i - 1];
      if (prev.type === 'access') earliestAllowedDep = depSec + prev.walkSec;
      else if (prev.type === 'transfer') earliestAllowedDep = prev.arrSec;
      else if (prev.type === 'ride') earliestAllowedDep = prev.arrSec;
    }

    const boardIdx = leg.boardNodeIdx;
    const alightIdx = leg.toNodeIdx;
    const candidateRoutes = graph.nodes[boardIdx]?.routes || [];
    let bestCand = null;

    for (let ri = 0; ri < candidateRoutes.length; ri++) {
      const rIdx = candidateRoutes[ri];
      const route = graph.routes[rIdx];
      if (excludeRail && (route.meta.mode === 'train' || route.meta.mode === 'subway')) continue;
      if (
        excludeExpress &&
        (route.meta.category === 'express' || route.meta.category === 'shinkansen')
      ) {
        continue;
      }
      const bPos = route.stopPosMap.get(boardIdx);
      const aPos = route.stopPosMap.get(alightIdx);
      if (bPos === undefined || aPos === undefined || aPos <= bPos) continue;

      for (let ti = 0; ti < route.trips.length; ti++) {
        const tr = route.trips[ti];
        const dSec = tr.depSecs[bPos];
        const aSec = tr.arrSecs[aPos];
        if (dSec < earliestAllowedDep || aSec < dSec || aSec > latestAllowedArr) continue;
        // Prefer the latest departure time (minimizes wait at transfer stop and total duration)
        if (!bestCand || dSec > bestCand.depSec || (dSec === bestCand.depSec && aSec < bestCand.arrSec)) {
          bestCand = {
            routeIdx: rIdx,
            trip: tr,
            boardPos: bPos,
            alightPos: aPos,
            depSec: dSec,
            arrSec: aSec,
          };
        }
      }
    }

    if (bestCand && bestCand.depSec > leg.depSec) {
      leg.routeIdx = bestCand.routeIdx;
      leg.trip = bestCand.trip;
      leg.boardPos = bestCand.boardPos;
      leg.alightPos = bestCand.alightPos;
      leg.depSec = bestCand.depSec;
      leg.arrSec = bestCand.arrSec;
      if (transferLeg) {
        transferLeg.depSec = bestCand.arrSec;
        transferLeg.arrSec = bestCand.arrSec + transferLeg.walkSec;
      }
    }
  }
}
