import { formatSecToHHMM } from '../dynamics.mjs';
import { setBoundedMap } from '../cache.mjs';
import { SAPPORO_SUBWAY_LINES, getSapporoSubwayLineById } from '../../regions/hokkaido/sapporo_rail.mjs';

const SAPPORO_SUBWAY_BASE_URL = 'https://www.city.sapporo.jp/st/s110';
const SAPPORO_FARE_API_URL = 'https://transitfare.city.sapporo.jp/ryokin/';
const USER_AGENT = 'Mozilla/5.0 (compatible; JPBus-Hokkaido/1.0)';

const SUBWAY_HTML_CACHE_MAX = 100;
const SUBWAY_FARE_CACHE_MAX = 2000;
const subwayHtmlCache = new Map(); // pageId -> { parsed, ts }
const subwayFareCache = new Map(); // pairKey -> { fare, ts }


const JP_HOLIDAYS = new Set([
  // 2025
  '20250101', '20250113', '20250211', '20250223', '20250224', '20250320',
  '20250429', '20250503', '20250504', '20250505', '20250506', '20250721',
  '20250811', '20250915', '20250923', '20251013', '20251103', '20251123', '20251124',
  // 2026
  '20260101', '20260112', '20260211', '20260223', '20260320', '20260429',
  '20260503', '20260504', '20260505', '20260506', '20260720', '20260811',
  '20260921', '20260922', '20260923', '20261012', '20261103', '20261123',
  // 2027
  '20270101', '20270111', '20270211', '20270223', '20270321', '20270322',
  '20270429', '20270503', '20270504', '20270505', '20270719', '20270811',
  '20270920', '20270923', '20271011', '20271103', '20271123',
]);

export function isJapanWeekendOrHoliday(dateStr) {
  if (!dateStr || !/^\d{8}$/.test(dateStr)) return false;
  if (JP_HOLIDAYS.has(dateStr)) return true;
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(4, 6)) - 1;
  const d = Number(dateStr.slice(6, 8));
  const dow = new Date(Date.UTC(y, m, d)).getUTCDay();
  return dow === 0 || dow === 6;
}

function decodeHtmlText(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pure parser for Sapporo City Subway official HTML station timetable pages
 * (https://www.city.sapporo.jp/st/s110/*.html).
 *
 * Returns:
 * {
 *   title: string,
 *   directions: [
 *     {
 *       heading: string, // e.g. "真駒内方面"
 *       weekday: { "06": [{ minute: 9, noteCode: "" }, ...], ... },
 *       holiday: { "06": [{ minute: 9, noteCode: "" }, ...], ... },
 *       notes: { "※1": "自衛隊前行き" }
 *     }
 *   ]
 * }
 */
export function parseSapporoSubwayHtml(html) {
  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = titleMatch ? decodeHtmlText(titleMatch[1]) : '';

  // Restrict to content before the inquiry footer
  const inquiryIdx = html.indexOf('tmp_inquiry');
  const body = inquiryIdx > 0 ? html.slice(0, inquiryIdx) : html;

  // Split by <h2> headings (each <h2> is one direction, e.g. "真駒内方面", "麻生方面")
  const h2Matches = [...body.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)];
  const directions = [];

  for (let i = 0; i < h2Matches.length; i++) {
    const heading = decodeHtmlText(h2Matches[i][1]);
    if (!heading || !heading.includes('方面')) continue;
    const startIdx = h2Matches[i].index + h2Matches[i][0].length;
    const endIdx = i + 1 < h2Matches.length ? h2Matches[i + 1].index : body.length;
    const section = body.slice(startIdx, endIdx);

    // Extract footnote definitions in this section (e.g., "※1 自衛隊前行き", "※2 南郷7丁目行き")
    const notes = {};
    for (const nm of section.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)) {
      const txt = decodeHtmlText(nm[1]);
      for (const m of txt.matchAll(/(※\d+)\s*([^\s※]+(?:\s+[^\s※]+)?)/g)) {
        const code = m[1];
        const desc = m[2].trim();
        if (desc && !/^\d{1,2}$/.test(desc) && !notes[code]) {
          notes[code] = desc;
        }
      }
    }

    // Match <h3> (平日 / 土曜日・日曜日・祝日) followed by <table>
    const h3Matches = [...section.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)];
    const weekday = {};
    const holiday = {};

    for (let j = 0; j < h3Matches.length; j++) {
      const calTitle = decodeHtmlText(h3Matches[j][1]);
      const isHoliday = /土曜|日曜|祝日|休日/.test(calTitle);
      const isWeekday = /平日/.test(calTitle);
      if (!isHoliday && !isWeekday) continue;

      const sStart = h3Matches[j].index + h3Matches[j][0].length;
      const sEnd = j + 1 < h3Matches.length ? h3Matches[j + 1].index : section.length;
      const calChunk = section.slice(sStart, sEnd);
      const tableMatch = calChunk.match(/<table[\s\S]*?<\/table>/i);
      if (!tableMatch) continue;

      const target = isHoliday ? holiday : weekday;
      for (const tr of tableMatch[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const thMatch = tr[1].match(/<th[^>]*>([\s\S]*?)<\/th>/i);
        const tdMatch = tr[1].match(/<td[^>]*>([\s\S]*?)<\/td>/i);
        if (!thMatch || !tdMatch) continue;

        const hrText = decodeHtmlText(thMatch[1]);
        const hrNumMatch = hrText.match(/(\d{1,2})/);
        if (!hrNumMatch) continue;
        const hrNum = Number(hrNumMatch[1]);
        if (!Number.isFinite(hrNum)) continue;
        const hrKey = String(hrNum).padStart(2, '0');

        const tdText = decodeHtmlText(tdMatch[1]);
        const entries = [];
        for (const tok of tdText.matchAll(/\b(\d{1,2})(※\d+)?/g)) {
          const minute = Number(tok[1]);
          if (minute < 0 || minute > 59) continue;
          entries.push({
            minute,
            noteCode: tok[2] || '',
          });
        }
        if (entries.length > 0) {
          target[hrKey] = entries;
        }
      }
    }

    directions.push({
      heading,
      weekday,
      holiday,
      notes,
    });
  }

  return { title, directions };
}

async function fetchSapporoSubwayPageParsed(pageId) {
  const cached = subwayHtmlCache.get(pageId);
  if (cached && Date.now() - cached.ts < 6 * 3600 * 1000) {
    return cached.parsed;
  }
  const url = `${SAPPORO_SUBWAY_BASE_URL}/${pageId}.html`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching Sapporo Subway timetable ${pageId}`);
    }
    const html = await res.text();
    const parsed = parseSapporoSubwayHtml(html);
    setBoundedMap(subwayHtmlCache, pageId, { parsed, ts: Date.now() }, SUBWAY_HTML_CACHE_MAX);
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}


/**
 * Resolves a short-turn footnote like "※1 自衛隊前行き" to the destination stop on the line.
 */
function resolveDestinationStop(line, dirKeyword, noteText) {
  const stops = line.stops;
  const isDown = dirKeyword === line.downDirKeyword;
  const ordered = isDown ? stops : [...stops].reverse();
  const defaultDest = ordered[ordered.length - 1];

  if (noteText) {
    const clean = noteText.replace(/行き.*$/, '').replace(/行$/, '').trim();
    const hit = ordered.find(
      (s) => s.nameJa === clean || s.nameJa.includes(clean) || clean.includes(s.nameJa)
    );
    if (hit) return { stop: hit, isShortTurn: hit.ryokinId !== defaultDest.ryokinId };
  }
  return { stop: defaultDest, isShortTurn: false };
}

/**
 * Distance-zone offline fallback for Sapporo Subway adult fares (official 2026 zones):
 * <=3km: ¥210, <=7km: ¥250, <=11km: ¥290, <=15km: ¥330, >15km: ¥380
 */
export function estimateSapporoSubwayFareByKm(km) {
  if (!Number.isFinite(km) || km <= 3.0) return 210;
  if (km <= 7.0) return 250;
  if (km <= 11.0) return 290;
  if (km <= 15.0) return 330;
  return 380;
}

function haversineKmLocal(lat1, lon1, lat2, lon2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function findSubwayStopMetaByStationId(stationId) {
  const ryokinId = String(stationId || '').replace(/^subway:/, '');
  for (const line of SAPPORO_SUBWAY_LINES) {
    const hit = line.stops.find((s) => s.ryokinId === ryokinId);
    if (hit) return hit;
  }
  return null;
}

/**
 * Fetches official Sapporo City Subway fare between two subway stations
 * (cached in memory + SQLite train_fares, with instant offline distance-zone fallback).
 */
export async function getSapporoSubwayFare(db, fromStationId, toStationId) {
  const id1 = String(fromStationId || '').replace(/^subway:/, '');
  const id2 = String(toStationId || '').replace(/^subway:/, '');
  if (!id1 || !id2 || id1 === id2) return null;

  const sorted = [id1, id2].sort();
  const pairKey = `subway:${sorted[0]}|subway:${sorted[1]}`;

  const mem = subwayFareCache.get(pairKey);
  if (mem && Date.now() - mem.ts < 24 * 3600 * 1000) {
    return mem.fare;
  }

  try {
    const row = db.prepare(`SELECT * FROM train_fares WHERE pair_key = ?`).get(pairKey);
    if (row && Date.now() - Date.parse(row.updated_at) < 14 * 24 * 3600 * 1000) {
      const fare = {
        distanceKm: row.distance_km,
        baseFare: row.base_fare,
        expressFee: null,
        rapidReservedFee: null,
        greenFee: null,
      };
      setBoundedMap(subwayFareCache, pairKey, { fare, ts: Date.now() }, SUBWAY_FARE_CACHE_MAX);
      return fare;
    }
  } catch {
    // ignore cache error
  }

  let fare = null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(SAPPORO_FARE_API_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': USER_AGENT,
        },
        body: `station1=${encodeURIComponent(id1)}&station2=${encodeURIComponent(id2)}&prev=0`,
      });
      if (res.ok) {
        const html = await res.text();
        const yenMatch = html.match(/([0-9,]+)円/);
        const kmMatch = html.match(/([0-9.]+)km/i);
        const adultFare = yenMatch ? Number(yenMatch[1].replace(/,/g, '')) : null;
        const distKm = kmMatch ? Number(kmMatch[1]) : null;
        if (adultFare && adultFare >= 200 && adultFare <= 500) {
          fare = {
            distanceKm: Number.isFinite(distKm) ? distKm : null,
            baseFare: adultFare,
            expressFee: null,
            rapidReservedFee: null,
            greenFee: null,
          };
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // fall through to offline distance estimate
  }

  if (!fare) {
    const s1 = findSubwayStopMetaByStationId(id1);
    const s2 = findSubwayStopMetaByStationId(id2);
    const estKm =
      s1 && s2 ? Math.round(haversineKmLocal(s1.lat, s1.lon, s2.lat, s2.lon) * 1.18 * 10) / 10 : 3.0;
    fare = {
      distanceKm: estKm,
      baseFare: estimateSapporoSubwayFareByKm(estKm),
      expressFee: null,
      rapidReservedFee: null,
      greenFee: null,
    };
  }

  setBoundedMap(subwayFareCache, pairKey, { fare, ts: Date.now() }, SUBWAY_FARE_CACHE_MAX);
  try {
    db.prepare(`
      INSERT OR REPLACE INTO train_fares
      (pair_key, from_name_ja, to_name_ja, distance_km, base_fare, express_fee, rapid_reserved_fee, green_fee, updated_at)
      VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, ?)
    `).run(pairKey, `subway:${sorted[0]}`, `subway:${sorted[1]}`, fare.distanceKm, fare.baseFare, new Date().toISOString());
  } catch {
    // ignore write error
  }
  return fare;
}

/**
 * Builds station departure timetable for a Sapporo Subway station direction
 * from live 2026 official Sapporo City HTML, enriched with upcoming stops & travel times.
 */
export async function getSapporoSubwayStationDepartures(activeDir, jst) {
  const line = getSapporoSubwayLineById(activeDir.lineId);
  if (!line) throw new Error(`Unknown Sapporo Subway line: ${activeDir.lineId}`);

  const parsed = await fetchSapporoSubwayPageParsed(activeDir.pageId);
  const dirBlock =
    parsed.directions.find((d) => d.heading.includes(activeDir.dirKeyword)) ||
    parsed.directions[0];

  const isHoliday = isJapanWeekendOrHoliday(jst.dateStr);
  const byHourRaw = dirBlock ? (isHoliday ? dirBlock.holiday : dirBlock.weekday) : {};
  const notes = dirBlock?.notes || {};

  const isDown = activeDir.direction === 'down';
  const orderedStops = isDown ? line.stops : [...line.stops].reverse();
  const originIdx = orderedStops.findIndex((s) => s.pageId === activeDir.pageId);
  const originStop = orderedStops[originIdx] || orderedStops[0];

  const nowSec = jst.secondsOfDay;
  const departures = [];
  const timetableByHour = {};
  const destLegendMap = new Map();

  const toEffectiveHour = (hrKey) => {
    const n = Number(hrKey);
    return n <= 3 ? n + 24 : n;
  };
  const sortedHours = Object.keys(byHourRaw).sort((a, b) => toEffectiveHour(a) - toEffectiveHour(b));
  for (const hrKey of sortedHours) {
    const hrNum = toEffectiveHour(hrKey);
    const items = byHourRaw[hrKey] || [];
    for (const item of items) {
      const depSec = hrNum * 3600 + item.minute * 60;
      const mmStr = String(item.minute).padStart(2, '0');
      const timeStr = `${hrKey}:${mmStr}`;
      const noteText = item.noteCode ? notes[item.noteCode] || '' : '';
      const { stop: destStop, isShortTurn } = resolveDestinationStop(
        line,
        activeDir.dirKeyword,
        noteText
      );
      const destIdx = orderedStops.findIndex((s) => s.ryokinId === destStop.ryokinId);
      const effectiveDestIdx = destIdx > originIdx ? destIdx : orderedStops.length - 1;

      const remainingStops = [];
      for (let i = originIdx + 1; i <= effectiveDestIdx; i++) {
        const st = orderedStops[i];
        const diffMin = Math.abs(st.offsetMin - originStop.offsetMin);
        const arrSec = depSec + diffMin * 60;
        const arrTime = formatSecToHHMM(arrSec);
        remainingStops.push({
          stationId: `subway:${st.ryokinId}`,
          nameJa: st.nameJa,
          nameZh: st.nameZh,
          arrTime,
          depTime: arrTime,
          displayTime: arrTime,
          minutesFromDep: diffMin,
        });
      }
      const lastStop = remainingStops[remainingStops.length - 1];
      const destShort = isShortTurn ? destStop.nameZh.slice(0, 1) : '';
      if (!destLegendMap.has(destStop.nameJa)) {
        destLegendMap.set(destStop.nameJa, {
          short: destShort || destStop.nameZh.slice(0, 1),
          nameJa: destStop.nameJa,
          nameZh: destStop.nameZh,
        });
      }

      const entry = {
        time: timeStr,
        hour: hrKey,
        minute: mmStr,
        secOfDay: depSec,
        typeJa: isShortTurn ? `${line.categoryLabelZh}（${destStop.nameJa}行）` : line.categoryLabelZh,
        typeZh: isShortTurn ? `${line.categoryLabelZh}（區間）` : line.categoryLabelZh,
        typeShort: line.id === 'sapporo_namboku' ? '南' : line.id === 'sapporo_tozai' ? '東' : '豐',
        typeColor: line.color,
        destJa: destStop.nameJa,
        destZh: destStop.nameZh,
        destShort,
        lineColor: line.color,
        trainNo: `${originStop.code}-${hrKey}${mmStr}`,
        trainNameZh: line.categoryLabelZh,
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
  }

  departures.sort((a, b) => a.secOfDay - b.secOfDay);
  const upcoming = departures
    .filter((d) => d.secOfDay >= nowSec - 60)
    .slice(0, 12)
    .map((d) => ({
      ...d,
      etaMinutes: Math.max(0, Math.round((d.secOfDay - nowSec) / 60)),
    }));

  return {
    directionNameJa: `${dirBlock?.heading || activeDir.directionName}（${isHoliday ? '土日祝' : '平日'}）`,
    directionNameZh: `${activeDir.directionNameZh}（${isHoliday ? '週末・國定假日' : '平日'}時刻）`,
    legends: {
      destinations: [...destLegendMap.values()],
      types: [{ short: line.id === 'sapporo_namboku' ? '南' : line.id === 'sapporo_tozai' ? '東' : '豐', nameJa: line.categoryLabelZh, nameZh: line.categoryLabelZh, color: line.color }],
    },
    upcoming,
    timetableByHour,
    totalDeparturesToday: departures.length,
    dateFallback: false,
    officialUrl: `${SAPPORO_SUBWAY_BASE_URL}/${activeDir.pageId}.html`,
  };
}

/**
 * Builds full line timetable + live schedule-interpolated trains on map for a Sapporo Subway line.
 */
export async function getSapporoSubwayLineTimetable(lineId, { direction = 'down', jst }) {
  const line = getSapporoSubwayLineById(lineId);
  if (!line) return null;

  const isUp = direction === 'up';
  const orderedStops = isUp ? [...line.stops].reverse() : line.stops;
  const originStop = orderedStops[0];
  const dirKeyword = isUp ? line.upDirKeyword : line.downDirKeyword;

  const parsed = await fetchSapporoSubwayPageParsed(originStop.pageId);
  const dirBlock =
    parsed.directions.find((d) => d.heading.includes(dirKeyword)) || parsed.directions[0];
  const isHoliday = isJapanWeekendOrHoliday(jst.dateStr);
  const byHourRaw = dirBlock ? (isHoliday ? dirBlock.holiday : dirBlock.weekday) : {};
  const notes = dirBlock?.notes || {};

  const nowSec = jst.secondsOfDay;
  const trains = [];
  const liveTrains = [];

  const toEffectiveHour = (hrKey) => {
    const n = Number(hrKey);
    return n <= 3 ? n + 24 : n;
  };
  for (const hrKey of Object.keys(byHourRaw).sort((a, b) => toEffectiveHour(a) - toEffectiveHour(b))) {
    const hrNum = toEffectiveHour(hrKey);
    for (const item of byHourRaw[hrKey] || []) {
      const firstDepSec = hrNum * 3600 + item.minute * 60;
      const noteText = item.noteCode ? notes[item.noteCode] || '' : '';
      const { stop: destStop } = resolveDestinationStop(line, dirKeyword, noteText);
      const destIdx = orderedStops.findIndex((s) => s.ryokinId === destStop.ryokinId);
      const endIdx = destIdx > 0 ? destIdx : orderedStops.length - 1;

      const stops = [];
      for (let i = 0; i <= endIdx; i++) {
        const st = orderedStops[i];
        const diffMin = Math.abs(st.offsetMin - originStop.offsetMin);
        const sSec = firstDepSec + diffMin * 60;
        const tStr = formatSecToHHMM(sSec);
        stops.push({
          stationId: `subway:${st.ryokinId}`,
          nameJa: st.nameJa,
          nameZh: st.nameZh,
          arrTime: i === 0 ? '' : tStr,
          depTime: i === endIdx ? '' : tStr,
          arrSec: i === 0 ? null : sSec,
          depSec: i === endIdx ? null : sSec,
          displayTime: tStr,
          minutesFromDep: diffMin,
        });
      }

      const lastStop = stops[stops.length - 1];
      const lastArrSec = lastStop.arrSec ?? firstDepSec;
      const durationMin = Math.round((lastArrSec - firstDepSec) / 60);
      const isRunning = nowSec >= firstDepSec && nowSec <= lastArrSec;
      const isUpcoming = firstDepSec >= nowSec - 300;
      const etaMinutes = isUpcoming ? Math.max(0, Math.round((firstDepSec - nowSec) / 60)) : null;
      const mmStr = String(item.minute).padStart(2, '0');
      const trainNo = `${originStop.code}-${hrKey}${mmStr}`;

      if (isRunning) {
        for (let i = 0; i < stops.length - 1; i++) {
          const a = stops[i];
          const b = stops[i + 1];
          const tA = a.depSec ?? a.arrSec;
          const tB = b.arrSec ?? b.depSec;
          if (nowSec >= tA && nowSec <= tB) {
            const cA = orderedStops[i];
            const cB = orderedStops[i + 1];
            const frac = tB > tA ? Math.min(1, Math.max(0, (nowSec - tA) / (tB - tA))) : 0;
            liveTrains.push({
              trainNo,
              trainNameZh: line.categoryLabelZh,
              category: 'local',
              color: line.color,
              destinationZh: destStop.nameZh,
              lat: cA.lat + (cB.lat - cA.lat) * frac,
              lon: cA.lon + (cB.lon - cA.lon) * frac,
              prevStopZh: cA.nameZh,
              nextStopZh: cB.nameZh,
              nextStopTime: b.displayTime,
              etaMinutes: Math.max(0, Math.round((tB - nowSec) / 60)),
            });
            break;
          }
        }
      }

      trains.push({
        trainNo,
        trainNameJa: line.categoryLabelZh,
        trainNameZh: line.categoryLabelZh,
        category: 'local',
        color: line.color,
        originJa: originStop.nameJa,
        originZh: originStop.nameZh,
        destinationJa: destStop.nameJa,
        destinationZh: destStop.nameZh,
        firstDepTime: `${hrKey}:${mmStr}`,
        firstDepSec,
        lastArrTime: lastStop.displayTime,
        lastArrSec,
        durationMin,
        operatingNote: isHoliday ? '週末・國定假日班表' : '平日班表',
        seatBadges: [],
        platformNo: '',
        platformStationZh: '',
        isRunning,
        isUpcoming,
        etaMinutes,
        stops,
      });
    }
  }

  return {
    line: {
      id: line.id,
      areaId: line.areaId,
      operatorNameZh: line.operatorNameZh,
      category: 'local',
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
    dateFallback: false,
    officialUrl: `${SAPPORO_SUBWAY_BASE_URL}/${originStop.pageId}.html`,
    stations: orderedStops.map((s) => ({
      stationId: `subway:${s.ryokinId}`,
      nameJa: s.nameJa,
      nameZh: s.nameZh,
      stationCode: s.code,
      lat: s.lat,
      lon: s.lon,
    })),
    liveTrains,
    trains,
    totalTrains: trains.length,
    runningCount: liveTrains.length,
  };
}

/**
 * Direct train search between two Sapporo Subway stations (supports all 3 lines + transfer hint if cross-line).
 */
export async function searchSapporoSubwayDirectTrains(db, fromRow, toRow, jst) {
  const fromRyokin = fromRow.station_id.replace(/^subway:/, '');
  const toRyokin = toRow.station_id.replace(/^subway:/, '');

  const fareInfo = await getSapporoSubwayFare(db, fromRow.station_id, toRow.station_id);
  const nowSec = jst.secondsOfDay;
  const isHoliday = isJapanWeekendOrHoliday(jst.dateStr);

  // Find shared line(s)
  const sharedLines = [];
  for (const line of SAPPORO_SUBWAY_LINES) {
    const fIdx = line.stops.findIndex((s) => s.ryokinId === fromRyokin);
    const tIdx = line.stops.findIndex((s) => s.ryokinId === toRyokin);
    if (fIdx !== -1 && tIdx !== -1 && fIdx !== tIdx) {
      sharedLines.push({ line, fIdx, tIdx, isDown: tIdx > fIdx });
    }
  }

  const trains = [];
  const liveTrains = [];
  let bestRouteStations = [];

  for (const { line, fIdx, tIdx, isDown } of sharedLines) {
    const orderedStops = isDown ? line.stops : [...line.stops].reverse();
    const oFrom = orderedStops.findIndex((s) => s.ryokinId === fromRyokin);
    const oTo = orderedStops.findIndex((s) => s.ryokinId === toRyokin);
    if (oFrom === -1 || oTo === -1 || oFrom >= oTo) continue;

    const fromMeta = orderedStops[oFrom];
    const dirKeyword = isDown ? line.downDirKeyword : line.upDirKeyword;
    const parsed = await fetchSapporoSubwayPageParsed(fromMeta.pageId);
    const dirBlock =
      parsed.directions.find((d) => d.heading.includes(dirKeyword)) || parsed.directions[0];
    const byHourRaw = dirBlock ? (isHoliday ? dirBlock.holiday : dirBlock.weekday) : {};
    const notes = dirBlock?.notes || {};

    const segStopsMeta = orderedStops.slice(oFrom, oTo + 1);
    if (segStopsMeta.length > bestRouteStations.length) {
      bestRouteStations = segStopsMeta.map((s) => ({
        stationId: `subway:${s.ryokinId}`,
        nameJa: s.nameJa,
        nameZh: s.nameZh,
        stationCode: s.code,
        lat: s.lat,
        lon: s.lon,
      }));
    }

    const toEffectiveHour = (hrKey) => {
      const n = Number(hrKey);
      return n <= 3 ? n + 24 : n;
    };
    for (const hrKey of Object.keys(byHourRaw).sort((a, b) => toEffectiveHour(a) - toEffectiveHour(b))) {
      const hrNum = toEffectiveHour(hrKey);
      for (const item of byHourRaw[hrKey] || []) {
        const noteText = item.noteCode ? notes[item.noteCode] || '' : '';
        const { stop: destStop } = resolveDestinationStop(line, dirKeyword, noteText);
        const destIdx = orderedStops.findIndex((s) => s.ryokinId === destStop.ryokinId);
        // Skip short-turn trains that terminate before toStation
        if (destIdx !== -1 && destIdx < oTo) continue;

        const depSec = hrNum * 3600 + item.minute * 60;
        const mmStr = String(item.minute).padStart(2, '0');
        const depTime = `${hrKey}:${mmStr}`;
        const durationMin = Math.abs(orderedStops[oTo].offsetMin - fromMeta.offsetMin);
        const arrSec = depSec + durationMin * 60;
        const arrTime = formatSecToHHMM(arrSec);

        const segmentStops = segStopsMeta.map((s, idx) => {
          const diffMin = Math.abs(s.offsetMin - fromMeta.offsetMin);
          const sSec = depSec + diffMin * 60;
          const tStr = formatSecToHHMM(sSec);
          return {
            stationId: `subway:${s.ryokinId}`,
            nameJa: s.nameJa,
            nameZh: s.nameZh,
            arrTime: idx === 0 ? '' : tStr,
            depTime: idx === segStopsMeta.length - 1 ? '' : tStr,
            arrSec: idx === 0 ? null : sSec,
            depSec: idx === segStopsMeta.length - 1 ? null : sSec,
            displayTime: tStr,
            minutesFromDep: diffMin,
          };
        });

        const isRunning = nowSec >= depSec && nowSec <= arrSec;
        const isUpcoming = depSec >= nowSec - 180;
        const etaMinutes = isUpcoming ? Math.max(0, Math.round((depSec - nowSec) / 60)) : null;
        const trainNo = `${fromMeta.code}-${hrKey}${mmStr}`;

        if (isRunning) {
          for (let i = 0; i < segmentStops.length - 1; i++) {
            const a = segmentStops[i];
            const b = segmentStops[i + 1];
            const tA = a.depSec ?? a.arrSec;
            const tB = b.arrSec ?? b.depSec;
            if (nowSec >= tA && nowSec <= tB) {
              const cA = segStopsMeta[i];
              const cB = segStopsMeta[i + 1];
              const frac = tB > tA ? Math.min(1, Math.max(0, (nowSec - tA) / (tB - tA))) : 0;
              liveTrains.push({
                trainNo,
                trainNameZh: line.categoryLabelZh,
                category: 'local',
                color: line.color,
                destinationZh: destStop.nameZh,
                lat: cA.lat + (cB.lat - cA.lat) * frac,
                lon: cA.lon + (cB.lon - cA.lon) * frac,
                prevStopZh: cA.nameZh,
                nextStopZh: cB.nameZh,
                nextStopTime: b.displayTime,
                etaMinutes: Math.max(0, Math.round((tB - nowSec) / 60)),
              });
              break;
            }
          }
        }

        const baseFare = fareInfo?.baseFare ?? 210;
        trains.push({
          trainNo,
          trainNameJa: line.categoryLabelZh,
          trainNameZh: line.categoryLabelZh,
          category: 'local',
          color: line.color,
          lineId: line.id,
          lineNameZh: line.categoryLabelZh,
          operatorNameZh: line.operatorNameZh,
          depTime,
          depSec,
          arrTime,
          arrSec,
          durationMin,
          stopCount: segmentStops.length - 1,
          seatBadges: [],
          platformNo: '',
          platformStationZh: '',
          operatingNote: isHoliday ? '週末・國定假日班表' : '平日班表',
          destinationZh: destStop.nameZh,
          isRunning,
          isUpcoming,
          etaMinutes,
          stops: segmentStops,
          fare: {
            baseFare,
            surcharge: 0,
            totalFare: baseFare,
            optionalReservedFee: null,
            greenFee: null,
            labelZh: `¥${baseFare.toLocaleString()}`,
          },
        });
      }
    }
  }

  trains.sort((a, b) => a.depSec - b.depSec);

  // If no direct line, explain transfer at Odori / Sapporo (with official fare already calculated!)
  let transferHintZh = '';
  if (trains.length === 0) {
    const toLine = SAPPORO_SUBWAY_LINES.find((l) => l.stops.some((s) => s.ryokinId === toRyokin));
    const fareStr = fareInfo?.baseFare ? `（全程單程票價 ¥${fareInfo.baseFare}，站內轉乘不另收費）` : '';
    transferHintZh = `此區間需於「大通站」站內轉乘${toLine ? ` ${toLine.categoryLabelZh}` : ''}${fareStr}。`;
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
    dateFallback: false,
    fareInfo,
    transferHintZh,
    stations: bestRouteStations,
    liveTrains,
    trains,
    totalTrains: trains.length,
    upcomingCount: trains.filter((t) => t.isUpcoming).length,
    runningCount: liveTrains.length,
  };
}
