import { parse } from 'csv-parse/sync';
import { formatSecToHHMM } from '../dynamics.mjs';
import {
  JR_COLOR_BY_ID,
  STATION_METADATA_OVERRIDES,
  toTraditionalStationName,
} from './catalog.mjs';

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '));
}


function classifyHokkaidoArea(lat, lon, symbol) {
  // Donan (Hakodate, Onuma, Mori, Oshamambe, Toya, Muroran, Noboribetsu, Kikonai)
  if (lat < 42.62 && lon < 141.45) return 'do-nan';
  // Doto (Obihiro, Kushiro, Nemuro, Abashiri, Kitami, Shiretoko)
  if (symbol === 'K' || symbol === 'B' || lon >= 142.85) return 'do-to';
  // Dohoku (Asahikawa, Furano, Biei, Nayoro, Wakkanai, Takikawa)
  if (symbol === 'W' || symbol === 'F' || symbol === 'T' || lat >= 43.55) return 'do-hoku';
  // Doo (Sapporo, Otaru, Chitose, Shin-Chitose Airport, Niseko, Tomakomai, Iwamizawa)
  return 'do-o';
}

function extractLatLonFromGoogleMapUrl(url) {
  if (!url) return null;
  const m = String(url).match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (m) {
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  }
  const m3d = String(url).match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (m3d) {
    const lat = Number(m3d[1]);
    const lon = Number(m3d[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  }
  return null;
}

/**
 * Pure parser for JR Hokkaido official station.csv (decoded UTF-8 text).
 */
export function parseJrStationCsv(csvText) {
  const rows = parse(csvText.replace(/^\uFEFF/, ''), {
    columns: true,
    skip_empty_lines: true,
    relax_quotes: true,
    relax_column_count: true,
    trim: true,
  });

  const stations = [];
  for (const r of rows) {
    const id = (r['駅ID'] || '').trim();
    const nameJa = (r['駅名(漢字)'] || '').trim();
    if (!id || !nameJa) continue;

    // Exclude Aomori-side station outside Hokkaido (Okutsugaru-Imabetsu)
    if (nameJa === '奥津軽いまべつ') continue;

    const kana = (r['駅名(かな)'] || '').trim();
    const sym = (r['駅ナンバリング(記号)'] || '').trim();
    const num = (r['駅ナンバリング(数字)'] || '').trim();
    const colorId = (r['駅ナンバリング(色ID)'] || '').trim();
    const stationCode = sym || num ? `${sym}${num}` : '';
    const lineColor = JR_COLOR_BY_ID[colorId] || '#009944';

    const override = STATION_METADATA_OVERRIDES[nameJa];
    const parsedCoord = extractLatLonFromGoogleMapUrl(r['GoogleMapURL']);
    const lat = parsedCoord?.lat ?? override?.lat ?? null;
    const lon = parsedCoord?.lon ?? override?.lon ?? null;
    if (lat === null || lon === null) continue;

    const nameZh = toTraditionalStationName(nameJa);
    const nameEn = override?.en || '';
    const areaId = classifyHokkaidoArea(lat, lon, sym);

    const hasCircle = (v) => String(v || '').includes('○');
    const midoriHours = String(r['みどりの窓口(営業時間)'] || '')
      .normalize('NFKC')
      .replace(/~/g, '〜')
      .trim();

    const facilities = {
      hasMidoriWindow: hasCircle(r['みどりの窓口']),
      midoriHours,
      hasKitaca: hasCircle(r['Kitaca対応改札機']),
      hasLocker: hasCircle(r['駅ロッカー']),
      hasTalkingMachine: hasCircle(r['話せる券売機']),
      barrierFreeUrl: (r['バリアフリーリンク'] || '').trim(),
    };

    stations.push({
      stationId: `jr:${id}`,
      rawId: id,
      operatorId: 'jr_hokkaido',
      regionId: 'hokkaido',
      areaId,
      nameJa,
      nameZh,
      nameKana: kana,
      nameEn,
      stationCode,
      lineColor,
      lat,
      lon,
      isMajor: override?.major || 0,
      facilities,
    });
  }
  return stations;
}

/**
 * Pure parser for JR Hokkaido official timetable.csv (decoded UTF-8 text).
 * Returns Map<rawStationId, Array<{ label, lineName, directionName, node, nextNodeId, rawParams }>>
 */
export function parseJrTimetableCsv(csvText) {
  const rows = parse(csvText.replace(/^\uFEFF/, ''), {
    columns: true,
    skip_empty_lines: true,
    relax_quotes: true,
    relax_column_count: true,
    trim: true,
  });

  const byStation = new Map();
  for (const r of rows) {
    const id = (r['駅ID'] || '').trim();
    const rawParams = (r['駅発時刻表ページ呼出しパラメータ'] || '').trim();
    if (!id || !rawParams) continue;

    const qs = new URLSearchParams(rawParams);
    const node = qs.get('node') || (r['駅名'] || '').trim();
    const lineName = qs.get('linename') || '';
    const directionName = qs.get('directionname') || '';
    const nextNodeId = qs.get('next_node_id') || '';
    const label = (r['方面名'] || `${lineName}：${directionName}`).trim();

    if (!node || !lineName || !nextNodeId) continue;
    if (!byStation.has(id)) byStation.set(id, []);
    byStation.get(id).push({
      source: 'jr_ekihatsu',
      label,
      labelZh: toTraditionalStationName(label.replace(/：/g, ' · ')),
      lineName,
      lineNameZh: toTraditionalStationName(lineName.normalize('NFKC')),
      directionName,
      directionNameZh: toTraditionalStationName(directionName),
      node,
      nextNodeId,
      rawParams,
    });
  }
  return byStation;
}

function normalizeColor(c) {
  return String(c || '#000000').trim().toLowerCase();
}

function toTraditionalTrainType(ja) {
  const s = String(ja || '普通').trim();
  const map = {
    普通: '普通',
    快速: '快速',
    区間快速: '區間快速',
    特別快速: '特別快速',
    特急: '特急',
    はやぶさ: '新幹線 はやぶさ',
    はやて: '新幹線 はやて',
  };
  return map[s] || toTraditionalStationName(s);
}

/**
 * Pure parser for JR Hokkaido SearchEkihatsuTime.php JSON payload.
 * Accurately resolves blank / 無印 destination & train-type legends using (short_name, color).
 */
export function parseEkihatsuJson(json, jst) {
  if (!json || json.error?.code !== '0') {
    return null;
  }

  const destList = Array.isArray(json.dest) ? json.dest : [];
  const typeList = Array.isArray(json.type) ? json.type : [];

  const destByShort = new Map();
  let defaultDest = '';
  for (const d of destList) {
    const sn = (d.short_name || '').trim();
    const fn = (d.full_name || '').trim();
    if (sn === '無印') defaultDest = fn;
    else if (sn) destByShort.set(sn, fn);
  }

  // Match type by (short_name, color) first, then short_name alone, with 無印 default
  const typeByShortColor = new Map();
  const typeByShort = new Map();
  const defaultTypesByColor = new Map();
  let defaultType = { name: '普通', color: '#000000' };

  for (const t of typeList) {
    const sn = (t.short_name || '').trim();
    const fn = (t.full_name || '').trim() || '普通';
    const col = normalizeColor(t.color || '#000000');
    if (sn === '無印') {
      defaultTypesByColor.set(col, { name: fn, color: col });
      defaultType = { name: fn, color: col };
    } else if (sn) {
      typeByShortColor.set(`${sn}|${col}`, { name: fn, color: col });
      if (!typeByShort.has(sn)) typeByShort.set(sn, { name: fn, color: col });
    }
  }

  const departures = [];
  const timetableByHour = {};
  const nowSec = jst.secondsOfDay;

  for (const row of json.timetable || []) {
    const hour = Number(row.hour);
    if (!Number.isFinite(hour)) continue;
    const hrKey = String(hour).padStart(2, '0');

    for (const m of row.minutes || []) {
      const min = Number(m.dep_minute);
      if (!Number.isFinite(min)) continue;
      const mmStr = String(min).padStart(2, '0');
      const depSec = hour * 3600 + min * 60;
      const timeStr = `${hrKey}:${mmStr}`;

      const rawDestShort = (m.dest?.name || '').replace(/\u3000/g, '').trim();
      const destJa = rawDestShort
        ? destByShort.get(rawDestShort) || rawDestShort
        : defaultDest || json.direction_name || '';
      const destZh = toTraditionalStationName(destJa);

      const rawTypeShort = (m.type?.name || '').replace(/\u3000/g, '').trim();
      const rawTypeColor = normalizeColor(m.type?.color || m.dest?.color || '#000000');
      let resolvedType;
      if (rawTypeShort) {
        resolvedType =
          typeByShortColor.get(`${rawTypeShort}|${rawTypeColor}`) ||
          typeByShort.get(rawTypeShort) || { name: rawTypeShort, color: rawTypeColor };
      } else {
        resolvedType = defaultTypesByColor.get(rawTypeColor) || defaultType;
      }

      const typeJa = resolvedType.name;
      const typeZh = toTraditionalTrainType(typeJa);
      const badgeColor =
        resolvedType.color === '#000000'
          ? '#334155'
          : resolvedType.color;

      const entry = {
        time: timeStr,
        hour: hrKey,
        minute: mmStr,
        secOfDay: depSec,
        typeJa,
        typeZh,
        typeShort: rawTypeShort || (typeJa.startsWith('快') ? '快' : typeJa.startsWith('特') ? '特' : '普'),
        typeColor: badgeColor,
        destJa,
        destZh,
        destShort: rawDestShort || (destJa ? destJa.slice(0, 1) : ''),
        lineColor: m.color || '#0072BC',
      };

      departures.push(entry);
      if (!timetableByHour[hrKey]) timetableByHour[hrKey] = [];
      timetableByHour[hrKey].push(entry);
    }
  }

  departures.sort((a, b) => a.secOfDay - b.secOfDay);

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
    directionNameJa: json.direction_name || '',
    directionNameZh: toTraditionalStationName(json.direction_name || ''),
    legends: {
      destinations: destList.map((d) => ({
        shortName: d.short_name,
        fullNameJa: d.full_name,
        fullNameZh: toTraditionalStationName(d.full_name),
      })),
      types: typeList.map((t) => ({
        shortName: t.short_name,
        fullNameJa: t.full_name,
        fullNameZh: toTraditionalTrainType(t.full_name),
        color: normalizeColor(t.color) === '#000000' ? '#334155' : t.color,
      })),
    },
    upcoming,
    timetableByHour,
    totalDeparturesToday: departures.length,
  };
}

function parseCompactHHMM(raw) {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.length < 3 || digits.length > 4) return null;
  const padded = digits.padStart(4, '0');
  const hh = Number(padded.slice(0, 2));
  const mm = Number(padded.slice(2, 4));
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || mm > 59 || hh > 29) return null;
  return {
    timeStr: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
    sec: hh * 3600 + mm * 60,
  };
}

function extractTableSection(html, id) {
  const marker = `id="${id}"`;
  const idx = html.indexOf(marker);
  if (idx === -1) return '';
  const end = html.indexOf('</table>', idx);
  return end !== -1 ? html.slice(idx, end + 8) : html.slice(idx);
}

function parseSeatBadgesFromHtml(innerHtml) {
  const badges = [];
  const seen = new Set();
  for (const m of String(innerHtml || '').matchAll(/img_icon\/([a-zA-Z0-9_-]+\.png)/g)) {
    const file = m[1].toLowerCase();
    let badge = null;
    if (file.includes('zensekisitei')) {
      badge = { code: 'all_reserved', labelZh: '全車指定席', color: '#DC2626' };
    } else if (file.includes('zasekisitei')) {
      badge = { code: 'reserved', labelZh: '指定席/u-seat', color: '#0284C7' };
    } else if (file.includes('green')) {
      badge = { code: 'green', labelZh: '綠色車廂', color: '#059669' };
    } else if (file.includes('granclass')) {
      badge = { code: 'granclass', labelZh: 'GranClass', color: '#7C3AED' };
    }
    if (badge && !seen.has(badge.code)) {
      seen.add(badge.code);
      badges.push(badge);
    }
  }
  return badges;
}

function parseTrRows(tableHtml) {
  const rows = [];
  for (const m of tableHtml.matchAll(/<tr\s+class="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const rowClass = m[1];
    const tds = [...m[2].matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)].map((td) => {
      const attrs = td[1] || '';
      const inner = td[2] || '';
      const colorMatch = attrs.match(/color\s*:\s*(#[0-9a-fA-F]{3,6})/i);
      const dialogMatch = attrs.match(/displayDialog\([^,]+,\s*'[^']*',\s*'([^']*)'\)/);
      const eidMatch = inner.match(/data-eid="(\d+)"/);
      return {
        text: stripTags(inner.replace(/<br\s*\/?>/gi, ' ')),
        innerHtml: inner,
        dialogText: dialogMatch ? decodeHtmlEntities(dialogMatch[1]) : '',
        color: colorMatch ? colorMatch[1] : '',
        eid: eidMatch ? eidMatch[1] : '',
      };
    });
    rows.push({ rowClass, tds });
  }
  return rows;
}

/**
 * Pure parser for JR Hokkaido / Donan Isaribi vertical line timetable HTML (vtime.php).
 */
export function parseVtimeHtml(html) {
  const titleMatch = html.match(/id="senkuName"[^>]*>([\s\S]*?)<\/div>/i);
  const titleJa = titleMatch ? stripTags(titleMatch[1]) : '';

  const timeHeaderRows = parseTrRows(extractTableSection(html, 'timeHeader'));
  const ekidoriBodyRows = parseTrRows(extractTableSection(html, 'ekidoriBody'));
  const timeBodyRows = parseTrRows(extractTableSection(html, 'timeBody'));

  const b01 = timeHeaderRows.find((r) => r.rowClass.includes('B01'))?.tds || [];
  const b03 = timeHeaderRows.find((r) => r.rowClass.includes('B03'))?.tds || [];
  const b05 = timeHeaderRows.find((r) => r.rowClass.includes('B05'))?.tds || [];

  const trainCount = Math.max(b01.length, b03.length);
  if (trainCount === 0) {
    return { titleJa, stations: [], trains: [] };
  }

  // Initialize train column objects
  const trains = [];
  for (let i = 0; i < trainCount; i++) {
    const trainNo = b01[i]?.text || '';
    const baseName = b03[i]?.dialogText || b03[i]?.text || '普通';
    const issueNo = b05[i]?.text || '';
    const color = b03[i]?.color || b01[i]?.color || '#334155';
    const isBlueRapidLiner =
      baseName === 'はこだてライナー' && color.toLowerCase() === '#0000cd';
    const displayBase = isBlueRapidLiner ? '快速 はこだてライナー' : baseName;
    const fullNameJa = issueNo ? `${displayBase} ${issueNo}号` : displayBase;
    const isShinkansen = /はやぶさ|はやて|こまち|つばさ/.test(baseName);
    const isExpress = /北斗|すずらん|ライラック|カムイ|おおぞら|とかち|オホーツク|宗谷|サロベツ|特急/.test(baseName);
    const isRapid =
      isBlueRapidLiner || /エアポート|ライナー|快速|大雪|きたみ|特快|区快/.test(baseName);

    trains.push({
      colIdx: i,
      trainNo,
      trainNameJa: fullNameJa,
      trainNameZh: toTraditionalStationName(fullNameJa),
      category: isShinkansen ? 'shinkansen' : isExpress ? 'express' : isRapid ? 'rapid' : 'local',
      color:
        isShinkansen
          ? '#0D9488'
          : isExpress
            ? '#DC2626'
            : isRapid
              ? '#0284C7'
              : color === '#000000'
                ? '#334155'
                : color,
      originJa: '',
      destinationJa: '',
      operatingNote: '',
      seatBadges: [],
      platformNo: '',
      platformStationJa: '',
      stops: [],
    });
  }

  // Walk body rows aligned between ekidoriBody and timeBody
  const stationRows = [];
  const uniqueStations = [];
  const seenStationNames = new Set();

  const rowCount = Math.min(ekidoriBodyRows.length, timeBodyRows.length);
  let lastA01StationJa = '';
  for (let r = 0; r < rowCount; r++) {
    const left = ekidoriBodyRows[r];
    const right = timeBodyRows[r];
    const cls = left.rowClass;

    if (cls.includes('B13')) {
      // Origin station & time
      for (let i = 0; i < trainCount; i++) {
        const cell = right.tds[i];
        if (!cell) continue;
        const txt = cell.dialogText || cell.text;
        const stName = txt.replace(/\d+.*$/, '').trim();
        if (stName) trains[i].originJa = stName;
      }
      continue;
    }

    if (cls.includes('B14')) {
      // Destination station & time
      for (let i = 0; i < trainCount; i++) {
        const cell = right.tds[i];
        if (!cell) continue;
        const txt = cell.dialogText || cell.text;
        const stName = txt.replace(/\d+.*$/, '').trim();
        if (stName) trains[i].destinationJa = stName;
      }
      continue;
    }

    if (cls.includes('C01')) {
      // Car formation / reservation badges (全車指定席, 綠色車廂, GranClass, 指定席)
      for (let i = 0; i < trainCount; i++) {
        const cell = right.tds[i];
        if (!cell) continue;
        const badges = parseSeatBadgesFromHtml(cell.innerHtml);
        if (badges.length > 0) trains[i].seatBadges = badges;
      }
      continue;
    }

    if (cls.includes('B17')) {
      // Platform number (番線) belongs to the immediately preceding A01 station (e.g. 札幌)
      for (let i = 0; i < trainCount; i++) {
        const cell = right.tds[i];
        if (!cell) continue;
        const m = cell.text.match(/(\d+)/);
        if (m) {
          trains[i].platformNo = m[1];
          trains[i].platformStationJa = lastA01StationJa || '札幌';
        }
      }
      continue;
    }

    if (cls.includes('B08')) {
      // Operating day note
      for (let i = 0; i < trainCount; i++) {
        const cell = right.tds[i];
        if (!cell) continue;
        const txt = (cell.dialogText || cell.text).trim();
        if (txt && txt !== '毎日') trains[i].operatingNote = txt;
      }
      continue;
    }

    if (cls.includes('A01')) {
      const stationNameJa = left.tds[0]?.text || '';
      const depOrArr = left.tds[1]?.text || '発'; // 発 or 着
      if (!stationNameJa) continue;
      lastA01StationJa = stationNameJa;

      if (!seenStationNames.has(stationNameJa)) {
        seenStationNames.add(stationNameJa);
        uniqueStations.push({
          nameJa: stationNameJa,
          nameZh: toTraditionalStationName(stationNameJa),
        });
      }

      stationRows.push({ stationNameJa, depOrArr, cells: right.tds });
    }
  }

  // Populate stop-by-stop times per train (merging consecutive 着 + 発 rows for the same station)
  for (let i = 0; i < trainCount; i++) {
    const tr = trains[i];
    for (const sr of stationRows) {
      const cell = sr.cells[i];
      if (!cell || !cell.text) continue;
      const parsed = parseCompactHHMM(cell.text);
      if (!parsed) continue;

      const prev = tr.stops[tr.stops.length - 1];
      if (prev && prev.nameJa === sr.stationNameJa) {
        if (sr.depOrArr === '発') {
          prev.depTime = parsed.timeStr;
          prev.depSec = parsed.sec;
        } else {
          prev.arrTime = parsed.timeStr;
          prev.arrSec = parsed.sec;
        }
      } else {
        tr.stops.push({
          nameJa: sr.stationNameJa,
          nameZh: toTraditionalStationName(sr.stationNameJa),
          arrTime: sr.depOrArr === '着' ? parsed.timeStr : null,
          arrSec: sr.depOrArr === '着' ? parsed.sec : null,
          depTime: sr.depOrArr === '発' ? parsed.timeStr : null,
          depSec: sr.depOrArr === '発' ? parsed.sec : null,
        });
      }
    }

    if (tr.stops.length > 0) {
      const first = tr.stops[0];
      const last = tr.stops[tr.stops.length - 1];
      tr.firstDepTime = first.depTime || first.arrTime || '';
      tr.firstDepSec = first.depSec ?? first.arrSec ?? 0;
      tr.lastArrTime = last.arrTime || last.depTime || '';
      tr.lastArrSec = last.arrSec ?? last.depSec ?? 0;
      tr.originJa = tr.originJa || first.nameJa;
      tr.originZh = toTraditionalStationName(tr.originJa);
      tr.destinationJa = tr.destinationJa || last.nameJa;
      tr.destinationZh = toTraditionalStationName(tr.destinationJa);
    }
  }

  const validTrains = trains
    .filter((t) => t.stops.length >= 2)
    .sort((a, b) => a.firstDepSec - b.firstDepSec);

  return {
    titleJa,
    titleZh: toTraditionalStationName(titleJa),
    stations: uniqueStations,
    trains: validTrains,
  };
}

/**
 * Pure parser for JR Hokkaido official pc/cgi/result.cgi fare & distance HTML.
 * Extracts official base fare (運賃), Limited Express / Shinkansen reserved fee,
 * optional rapid u-seat reserved fee, Green Car fee, and operating distance (km).
 */
export function parseResultCgiFares(html) {
  const candidates = [];
  for (let i = 1; i <= 5; i++) {
    const distRaw = html.match(new RegExp(`id="dist_total${i}">([^<]+)<`))?.[1];
    const baseRaw = html.match(new RegExp(`id="fare_unqin${i}">([^<]+)<`))?.[1];
    const feeRaw = html.match(new RegExp(`id="fare_ryokin${i}">([^<]+)<`))?.[1];
    const totalRaw = html.match(new RegExp(`id="fare_total${i}">([^<]+)<`))?.[1];
    if (!baseRaw && !totalRaw) continue;

    const toInt = (s) => {
      const n = Number(String(s || '').replace(/[^\d]/g, ''));
      return Number.isFinite(n) ? n : null;
    };
    const dist = Number(String(distRaw || '').replace(/[^\d.]/g, ''));
    const baseFare = toInt(baseRaw);
    const fee = toInt(feeRaw) ?? 0;

    // Slice this route's detail block (between dist_total{i} and dist_total{i+1})
    const startIdx = html.indexOf(`id="dist_total${i}"`);
    const nextIdx = html.indexOf(`id="dist_total${i + 1}"`);
    const block =
      startIdx !== -1
        ? html.slice(startIdx, nextIdx !== -1 ? nextIdx : startIdx + 12000)
        : '';

    const rateSelect = block.match(/<select[^>]*name="rate_range\[\d+\]"[^>]*>([\s\S]*?)<\/select>/i);
    let hasFreeSeatOpt = false;
    let optReservedFee = null;
    let optGreenFee = null;
    if (rateSelect) {
      for (const om of rateSelect[1].matchAll(/<option\s+value="(\d+)"[^>]*title="([^"]+)"/gi)) {
        const val = Number(om[1]);
        const title = om[2].toLowerCase();
        if (title === 'free' && val === 0) hasFreeSeatOpt = true;
        if (title === 'reserved' && val > 0) optReservedFee = val;
        if (title === 'green' && val > 0) optGreenFee = val;
      }
    }

    const isExpressOrShinkansen = /特急|新幹線|はやぶさ|はやて|北斗|すずらん|ライラック|カムイ|おおぞら|とかち|オホーツク|宗谷|サロベツ/.test(
      block
    );
    const isRapid = /エアポート|快速|ライナー/.test(block);

    candidates.push({
      distanceKm: Number.isFinite(dist) && dist > 0 ? dist : null,
      baseFare,
      fee,
      hasFreeSeatOpt,
      optReservedFee,
      optGreenFee,
      isExpressOrShinkansen,
      isRapid,
    });
  }

  if (candidates.length === 0) return null;

  // Pick shortest-distance route as the canonical direct base fare & distance
  const sortedByDist = [...candidates].sort(
    (a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999)
  );
  const canonical = sortedByDist[0];
  const baseFare = canonical.baseFare;
  const distanceKm = canonical.distanceKm;

  // Extract Limited Express / Shinkansen surcharge on the same shortest corridor
  const expressRoute = candidates.find(
    (c) =>
      c.isExpressOrShinkansen &&
      c.fee > 0 &&
      (distanceKm === null || c.distanceKm === null || Math.abs(c.distanceKm - distanceKm) < 5)
  );
  const rapidReservedRoute = candidates.find(
    (c) => !c.isExpressOrShinkansen && c.isRapid && c.hasFreeSeatOpt && c.optReservedFee > 0
  );
  const greenRoute = candidates.find((c) => c.optGreenFee > 0);

  return {
    distanceKm,
    baseFare,
    expressFee: expressRoute ? expressRoute.optReservedFee || expressRoute.fee : null,
    rapidReservedFee: rapidReservedRoute ? rapidReservedRoute.optReservedFee : null,
    greenFee: greenRoute ? greenRoute.optGreenFee : null,
  };
}

export function computeTrainFareSummary(fareInfo, category, seatBadges = []) {
  if (!fareInfo || !Number.isFinite(fareInfo.baseFare)) return null;
  const baseFare = fareInfo.baseFare;
  const hasAllReserved = seatBadges.some((b) => b.code === 'all_reserved');
  const hasOptionalReserved = seatBadges.some((b) => b.code === 'reserved');

  if (category === 'express' || category === 'shinkansen' || hasAllReserved) {
    const surcharge = fareInfo.expressFee ?? 0;
    const totalFare = baseFare + surcharge;
    return {
      baseFare,
      surcharge,
      totalFare,
      optionalReservedFee: null,
      greenFee: fareInfo.greenFee ?? null,
      labelZh:
        surcharge > 0
          ? `¥${totalFare.toLocaleString()}（運賃 ¥${baseFare.toLocaleString()}＋特急 ¥${surcharge.toLocaleString()}）`
          : `運賃 ¥${baseFare.toLocaleString()}（另需特急券）`,
    };
  }

  if (category === 'rapid' && hasOptionalReserved && fareInfo.rapidReservedFee) {
    return {
      baseFare,
      surcharge: 0,
      totalFare: baseFare,
      optionalReservedFee: fareInfo.rapidReservedFee,
      greenFee: null,
      labelZh: `¥${baseFare.toLocaleString()}（指定席 u-seat +¥${fareInfo.rapidReservedFee.toLocaleString()}）`,
    };
  }

  return {
    baseFare,
    surcharge: 0,
    totalFare: baseFare,
    optionalReservedFee: null,
    greenFee: null,
    labelZh: `¥${baseFare.toLocaleString()}`,
  };
}
