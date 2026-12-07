import L from 'leaflet';
import type {
  DisplayLang,
  LiveVehicle,
  RouteLiveDetail,
  StopLiveArrivals,
  StopSummary,
  TrainDirectSearchResponse,
  TrainLineTimetableResponse,
  TrainStationTimetableResponse,
  TripItinerary,
} from '../../types';
import { formatName } from '../../utils/i18n';
import {
  createBusIcon,
  createPlanEndpointIcon,
  createTrainIcon,
  escapeHtml,
} from './mapConfig';

export function renderRouteLayer(
  layer: L.LayerGroup,
  selectedRoute: RouteLiveDetail | null,
  selectedDirectionIdx: number,
  lang: DisplayLang,
  onSelectStop: (stopUid: string) => void
): L.LatLngBounds | null {
  layer.clearLayers();
  if (!selectedRoute) return null;
  const dir = selectedRoute.directions[selectedDirectionIdx] || selectedRoute.directions[0];
  if (!dir || dir.stops.length === 0) return null;

  const coords: [number, number][] = dir.stops.map((s) => [s.lat, s.lon]);
  const color = selectedRoute.route.color || '#2563EB';

  L.polyline(coords, { color: '#ffffff', weight: 8, opacity: 0.85 }).addTo(layer);
  const poly = L.polyline(coords, { color, weight: 4.5, opacity: 0.95 }).addTo(layer);

  dir.stops.forEach((s, idx) => {
    const isEndpoint = idx === 0 || idx === dir.stops.length - 1;
    const hasBus = s.approachingBuses.length > 0;
    const circle = L.circleMarker([s.lat, s.lon], {
      radius: isEndpoint ? 7.5 : hasBus ? 6.5 : 4.8,
      color: '#ffffff',
      weight: 2,
      fillColor: isEndpoint ? '#0f172a' : hasBus ? '#059669' : color,
      fillOpacity: 1,
    });

    const { primary, secondary } = formatName(lang, s.nameZh, s.nameJa, s.nameEn);
    const etaText = s.nextArrival
      ? `預估下班：${s.nextArrival.arrivalTime}（約 ${s.nextArrival.etaMinutes} 分）`
      : /^hakobus:stop:\d+/.test(s.stopUid)
        ? '點擊下方查詢函館巴士此站預估到站與時刻表'
        : '今日已無班次';

    const popupEl = document.createElement('div');
    popupEl.className = 'p-3 text-slate-800';
    popupEl.innerHTML = `
      <div class="text-xs font-semibold text-slate-400 mb-0.5">第 ${idx + 1} 站${s.platformCode ? ` · ${escapeHtml(s.platformCode)}號乘車處` : ''}</div>
      <div class="text-sm font-bold text-slate-900">${escapeHtml(primary)}</div>
      ${secondary ? `<div class="text-xs text-slate-500">${escapeHtml(secondary)}</div>` : ''}
      <div class="mt-2 text-xs font-medium text-sky-700 bg-sky-50 px-2 py-1 rounded-md">${escapeHtml(etaText)}</div>
      ${
        s.stopUid.startsWith('hakobus:stop:') && !/^hakobus:stop:\d+/.test(s.stopUid) && s.externalTimetableUrl
          ? `<a href="${escapeHtml(s.externalTimetableUrl)}" target="_blank" rel="noreferrer" class="mt-2 block text-center w-full text-xs font-semibold bg-slate-900 text-white py-1.5 px-2.5 rounded-lg hover:bg-slate-700">開啟官方站牌時刻表 ↗</a>`
          : `<button data-stop-btn class="mt-2 w-full text-xs font-semibold bg-slate-900 text-white py-1.5 px-2.5 rounded-lg hover:bg-slate-700 cursor-pointer">查看此站即時看板 →</button>`
      }
    `;
    popupEl.querySelector('[data-stop-btn]')?.addEventListener('click', () => {
      onSelectStop(s.stopUid);
    });
    circle.bindPopup(popupEl);
    circle.addTo(layer);
  });

  return poly.getBounds();
}

export function renderTrainLayer(
  layer: L.LayerGroup,
  selectedTrainLine: TrainLineTimetableResponse | null,
  selectedTrainDirect: TrainDirectSearchResponse | null,
  selectedTrainStation: TrainStationTimetableResponse | null,
  onSelectTrainStation: (stationId: string) => void
): L.LatLngBounds | null {
  layer.clearLayers();
  let fitBounds: L.LatLngBounds | null = null;

  const activeRouteStations = selectedTrainDirect?.stations || selectedTrainLine?.stations || null;
  const activeRouteColor = selectedTrainLine?.line.color || '#0284C7';
  const activeRouteOp = selectedTrainLine?.line.operatorNameZh || 'JR北海道';
  const activeIsShinkansen = selectedTrainLine?.line.category === 'shinkansen';
  const activeLiveTrains = selectedTrainDirect?.liveTrains || selectedTrainLine?.liveTrains || [];

  if (activeRouteStations) {
    const geoStations = activeRouteStations.filter(
      (s): s is typeof s & { lat: number; lon: number } => s.lat !== null && s.lon !== null
    );
    if (geoStations.length > 0) {
      const coords: [number, number][] = geoStations.map((s) => [s.lat, s.lon]);
      L.polyline(coords, { color: '#ffffff', weight: 9, opacity: 0.9 }).addTo(layer);
      const poly = L.polyline(coords, {
        color: activeRouteColor,
        weight: 5,
        opacity: 0.95,
        dashArray: activeIsShinkansen ? '10 6' : undefined,
      }).addTo(layer);

      geoStations.forEach((s, idx) => {
        const isEndpoint = idx === 0 || idx === geoStations.length - 1;
        const marker = L.circleMarker([s.lat, s.lon], {
          radius: isEndpoint ? 8 : 5.5,
          color: '#ffffff',
          weight: 2.5,
          fillColor: isEndpoint ? '#0f172a' : activeRouteColor,
          fillOpacity: 1,
        });
        const popupEl = document.createElement('div');
        popupEl.className = 'p-3 text-slate-800';
        popupEl.innerHTML = `
          <div class="text-[11px] font-bold" style="color:${escapeHtml(activeRouteColor)}">${escapeHtml(activeRouteOp)}${s.stationCode ? ` · ${escapeHtml(s.stationCode)}` : ''}</div>
          <div class="text-sm font-bold text-slate-900 mt-0.5">${escapeHtml(s.nameZh)}駅</div>
          ${s.stationId ? `<button data-train-st class="mt-2 w-full text-xs font-semibold bg-slate-900 text-white py-1.5 px-2.5 rounded-lg hover:bg-slate-700 cursor-pointer">查看此站火車時刻表 →</button>` : ''}
        `;
        popupEl.querySelector('[data-train-st]')?.addEventListener('click', () => {
          if (s.stationId) onSelectTrainStation(s.stationId);
        });
        marker.bindPopup(popupEl);
        marker.addTo(layer);
      });

      for (const tr of activeLiveTrains) {
        if (!Number.isFinite(tr.lat) || !Number.isFinite(tr.lon)) continue;
        const tm = L.marker([tr.lat, tr.lon], {
          icon: createTrainIcon(tr),
          zIndexOffset: 900,
        });
        const el = document.createElement('div');
        el.className = 'p-3 text-slate-800';
        el.innerHTML = `
          <div class="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 mb-1.5">● 時刻表即時行駛推算</div>
          <div class="text-sm font-bold text-slate-900">${escapeHtml(tr.trainNameZh)}${tr.trainNo ? ` <span class="text-xs font-normal text-slate-400">(${escapeHtml(tr.trainNo)})</span>` : ''}</div>
          <div class="text-xs text-slate-500 mt-0.5">往 ${escapeHtml(tr.destinationZh)}</div>
          <div class="mt-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs">
            <div class="text-slate-400 text-[10px]">區間位置</div>
            <div class="font-semibold text-slate-800">${escapeHtml(tr.prevStopZh)} ➔ ${escapeHtml(tr.nextStopZh)}</div>
            <div class="text-sky-700 font-bold mt-0.5">${tr.etaMinutes <= 1 ? '即將抵達下一站' : `約 ${tr.etaMinutes} 分抵達`} (${escapeHtml(tr.nextStopTime)})</div>
          </div>
        `;
        tm.bindPopup(el);
        tm.addTo(layer);
      }

      fitBounds = poly.getBounds();
    }
  }

  if (selectedTrainStation) {
    const st = selectedTrainStation.station;
    const color = st.lineColor || '#009944';
    L.circleMarker([st.lat, st.lon], {
      radius: 18,
      color,
      weight: 2.5,
      fillColor: color,
      fillOpacity: 0.2,
    }).addTo(layer);

    L.circleMarker([st.lat, st.lon], {
      radius: 9,
      color: '#ffffff',
      weight: 3,
      fillColor: color,
      fillOpacity: 1,
    })
      .bindTooltip(`${st.stationCode ? `[${st.stationCode}] ` : ''}${st.nameZh}駅`, {
        permanent: true,
        direction: 'top',
        offset: [0, -12],
      })
      .addTo(layer);
  }

  return fitBounds;
}

export function renderStopLayer(
  layer: L.LayerGroup,
  selectedStop: StopLiveArrivals | null,
  nearbyStops: StopSummary[],
  lang: DisplayLang,
  onSelectStop: (stopUid: string) => void
) {
  layer.clearLayers();

  for (const s of nearbyStops) {
    if (selectedStop && s.stopUid === selectedStop.stop.stopUid) continue;
    const { primary, secondary } = formatName(lang, s.nameZh, s.nameJa, s.nameEn);
    const m = L.circleMarker([s.lat, s.lon], {
      radius: 6,
      color: '#ffffff',
      weight: 2,
      fillColor: s.operatorColor || '#0284c7',
      fillOpacity: 0.9,
    });
    const el = document.createElement('div');
    el.className = 'p-3';
    el.innerHTML = `
      <div class="text-[11px] font-semibold" style="color:${escapeHtml(s.operatorColor)}">${escapeHtml(s.operatorNameZh)}</div>
      <div class="text-sm font-bold text-slate-900">${escapeHtml(primary)}</div>
      ${secondary ? `<div class="text-xs text-slate-500">${escapeHtml(secondary)}</div>` : ''}
      ${s.distanceKm !== null ? `<div class="text-xs text-slate-500 mt-1">距離約 ${Math.round(s.distanceKm * 1000)} 公尺</div>` : ''}
      <button data-open-stop class="mt-2 w-full text-xs font-semibold bg-sky-600 text-white py-1.5 px-2.5 rounded-lg hover:bg-sky-700 cursor-pointer">開啟站牌動態</button>
    `;
    el.querySelector('[data-open-stop]')?.addEventListener('click', () => onSelectStop(s.stopUid));
    m.bindPopup(el);
    m.addTo(layer);
  }

  if (selectedStop) {
    const s = selectedStop.stop;
    L.circleMarker([s.lat, s.lon], {
      radius: 16,
      color: '#0284c7',
      weight: 2,
      fillColor: '#38bdf8',
      fillOpacity: 0.2,
    }).addTo(layer);

    L.circleMarker([s.lat, s.lon], {
      radius: 8,
      color: '#ffffff',
      weight: 3,
      fillColor: '#0284c7',
      fillOpacity: 1,
    })
      .bindTooltip(`${s.nameZh}${s.platformCode ? ` (${s.platformCode}番)` : ''}`, {
        permanent: true,
        direction: 'top',
        offset: [0, -10],
      })
      .addTo(layer);
  }
}

export function renderVehicleLayer(
  layer: L.LayerGroup,
  vehicles: LiveVehicle[],
  selectedRoute: RouteLiveDetail | null,
  selectedDirectionIdx: number,
  lang: DisplayLang,
  onSelectRoute: (routeUid: string) => void
) {
  layer.clearLayers();

  const displayVehicles: LiveVehicle[] = [];
  if (selectedRoute) {
    const dir = selectedRoute.directions[selectedDirectionIdx] || selectedRoute.directions[0];
    if (dir) {
      for (const b of dir.activeBuses) {
        displayVehicles.push({
          id: b.id,
          source: b.source,
          operatorId: selectedRoute.route.operatorId,
          operatorNameZh: selectedRoute.route.operatorNameZh,
          operatorNameJa: selectedRoute.route.operatorNameJa,
          operatorColor: selectedRoute.route.color,
          areaId: selectedRoute.route.areaId,
          routeUid: selectedRoute.route.routeUid,
          routeNameZh: selectedRoute.route.longNameZh,
          routeNameJa: selectedRoute.route.longNameJa,
          headsignZh: b.headsignZh,
          headsignJa: b.headsignJa,
          lat: b.lat,
          lon: b.lon,
          bearing: b.bearing,
          statusCode: 'IN_TRANSIT_TO',
          statusZh: b.statusZh,
          statusJa: b.statusZh,
          nextStopUid: b.nextStopUid,
          nextStopNameZh: b.nextStopNameZh,
          nextStopNameJa: b.nextStopNameJa,
          etaMinutes: b.etaMinutes,
        });
      }
    }
  } else {
    displayVehicles.push(...vehicles);
  }

  for (const v of displayVehicles) {
    const marker = L.marker([v.lat, v.lon], {
      icon: createBusIcon(v, Boolean(selectedRoute)),
      zIndexOffset: v.source === 'gtfs-rt' ? 800 : selectedRoute ? 600 : 200,
    });

    const isRt = v.source === 'gtfs-rt';
    const routeTitle = formatName(lang, v.routeNameZh, v.routeNameJa, v.routeNameEn);
    const nextStopTitle = v.nextStopNameZh
      ? formatName(lang, v.nextStopNameZh, v.nextStopNameJa)
      : null;

    const el = document.createElement('div');
    el.className = 'p-3 text-slate-800';
    el.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-1.5">
        <span class="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${
          isRt ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-800'
        }">
          ${isRt ? '● GPS 即時定位' : '● 時刻表即時推算'}
        </span>
        <span class="text-[11px] font-medium text-slate-500">${escapeHtml(v.statusZh)}</span>
      </div>
      <div class="text-xs font-semibold" style="color:${escapeHtml(v.operatorColor)}">${escapeHtml(v.operatorNameZh)}</div>
      <div class="text-sm font-bold text-slate-900 leading-snug mt-0.5">${escapeHtml(routeTitle.primary)}</div>
      ${v.headsignZh ? `<div class="text-xs text-slate-500 mt-0.5">往 ${escapeHtml(v.headsignZh)}</div>` : ''}
      ${
        nextStopTitle
          ? `<div class="mt-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs">
               <div class="text-slate-400 text-[10px]">下一站</div>
               <div class="font-semibold text-slate-800">${escapeHtml(nextStopTitle.primary)}</div>
               ${
                 v.etaMinutes !== undefined
                   ? `<div class="text-sky-700 font-bold mt-0.5">${
                       v.etaMinutes <= 1 ? '即將進站' : `約 ${v.etaMinutes} 分鐘到達`
                     }${v.nextArrivalTime ? ` (${escapeHtml(v.nextArrivalTime)})` : ''}</div>`
                   : ''
               }
             </div>`
          : ''
      }
      ${
        isRt
          ? `<div class="mt-2 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs text-emerald-900">
               車輛編號：<strong>${escapeHtml(v.vehicleLabel || '-')}</strong>
               ${v.speedKmh !== null && v.speedKmh !== undefined ? ` · 時速 ${v.speedKmh} km/h` : ''}
               ${
                 v.delaySec !== null && v.delaySec !== undefined
                   ? `<div class="mt-0.5 font-semibold">${
                       Math.abs(Math.round(v.delaySec / 60)) <= 1
                         ? '準點運行中'
                         : v.delaySec > 0
                           ? `延誤 +${Math.round(v.delaySec / 60)} 分鐘`
                           : `提早 ${Math.abs(Math.round(v.delaySec / 60))} 分鐘`
                     }</div>`
                   : ''
               }
             </div>`
          : ''
      }
      ${
        v.routeUid
          ? `<button data-route-btn class="mt-2.5 w-full text-xs font-semibold bg-slate-900 text-white py-1.5 px-2.5 rounded-lg hover:bg-slate-700 cursor-pointer">
               查看路線即時動態 →
             </button>`
          : ''
      }
    `;

    el.querySelector('[data-route-btn]')?.addEventListener('click', () => {
      if (v.routeUid) onSelectRoute(v.routeUid);
    });

    marker.bindPopup(el);
    marker.addTo(layer);
  }
}

export function renderItineraryLayer(
  layer: L.LayerGroup,
  selectedItinerary: TripItinerary | null
): L.LatLngBounds | null {
  layer.clearLayers();
  if (!selectedItinerary || selectedItinerary.legs.length === 0) return null;

  const allPoints: [number, number][] = [];

  for (const leg of selectedItinerary.legs) {
    const pts = (leg.polyline || []).filter(
      ([la, lo]) => Number.isFinite(la) && Number.isFinite(lo)
    );
    if (pts.length >= 2) {
      allPoints.push(...pts);
      L.polyline(pts, {
        color: leg.mode === 'walk' ? '#64748B' : leg.color || '#0284C7',
        weight: leg.mode === 'walk' ? 4 : 6,
        opacity: leg.mode === 'walk' ? 0.85 : 0.92,
        dashArray: leg.mode === 'walk' ? '6 8' : undefined,
      }).addTo(layer);
    }

    if (leg.mode !== 'walk') {
      L.circleMarker([leg.from.lat, leg.from.lon], {
        radius: 6,
        fillColor: '#ffffff',
        color: leg.color || '#0284C7',
        weight: 3,
        fillOpacity: 1,
      })
        .bindTooltip(`${leg.depTime} ${escapeHtml(leg.from.nameZh)}（上車）`, {
          direction: 'top',
        })
        .addTo(layer);

      L.circleMarker([leg.to.lat, leg.to.lon], {
        radius: 6,
        fillColor: '#ffffff',
        color: leg.color || '#0284C7',
        weight: 3,
        fillOpacity: 1,
      })
        .bindTooltip(`${leg.arrTime} ${escapeHtml(leg.to.nameZh)}（下車）`, {
          direction: 'top',
        })
        .addTo(layer);
    }
  }

  const firstLeg = selectedItinerary.legs[0];
  const lastLeg = selectedItinerary.legs[selectedItinerary.legs.length - 1];

  if (firstLeg?.from) {
    L.marker([firstLeg.from.lat, firstLeg.from.lon], {
      icon: createPlanEndpointIcon('起', '#10B981'),
      zIndexOffset: 600,
    })
      .bindTooltip(`起點：${escapeHtml(firstLeg.from.nameZh)}`, { direction: 'top' })
      .addTo(layer);
  }
  if (lastLeg?.to) {
    L.marker([lastLeg.to.lat, lastLeg.to.lon], {
      icon: createPlanEndpointIcon('終', '#E11D48'),
      zIndexOffset: 600,
    })
      .bindTooltip(`目的地：${escapeHtml(lastLeg.to.nameZh)}`, { direction: 'top' })
      .addTo(layer);
  }

  return allPoints.length >= 2 ? L.latLngBounds(allPoints) : null;
}
