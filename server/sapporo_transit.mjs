import { normalizeSearchText } from './db.mjs';
import {
  SAPPORO_SUBWAY_LINES,
  SAPPORO_TRAM_STOPS,
  SAPPORO_TRAM_LINE,
  SAPPORO_ALL_TRAIN_LINES,
  getSapporoSubwayLineById,
  isSapporoLineId,
} from '../regions/hokkaido/sapporo_rail.mjs';
export {
  SAPPORO_SUBWAY_LINES,
  SAPPORO_TRAM_STOPS,
  SAPPORO_TRAM_LINE,
  SAPPORO_ALL_TRAIN_LINES,
  getSapporoSubwayLineById,
  isSapporoLineId,
};
export {
  isJapanWeekendOrHoliday,
  parseSapporoSubwayHtml,
  estimateSapporoSubwayFareByKm,
  getSapporoSubwayFare,
  getSapporoSubwayStationDepartures,
  getSapporoSubwayLineTimetable,
  searchSapporoSubwayDirectTrains,
} from './sapporo/subway.mjs';
export {
  getSapporoTramFare,
  getSapporoTramStationDepartures,
  getSapporoTramLineTimetable,
  searchSapporoTramDirectTrains,
} from './sapporo/tram.mjs';

const SAPPORO_TRAM_PDF_BASE =
  'https://www.stsp.or.jp/wp-content/themes/stsp/images/time/winter2026';

/**
 * Syncs all 46 unique Sapporo Subway stations + 24 Sapporo Streetcar stops
 * into SQLite `train_stations` table (preserving JR Hokkaido + Donan Isaribi rows).
 */
export function syncSapporoTransitCatalog(db) {
  const nowIso = new Date().toISOString();
  const ins = db.prepare(`
    INSERT OR REPLACE INTO train_stations
    (station_id, region_id, area_id, operator_id, name_ja, name_zh, name_kana, name_en,
     station_code, line_color, lat, lon, is_major, directions_json, facilities_json, search_norm, updated_at)
    VALUES (?, 'hokkaido', 'do-o', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Aggregate unique subway stations (merging さっぽろ N06/H07 and 大通 N07/T09/H08)
  const subwayById = new Map();
  for (const line of SAPPORO_SUBWAY_LINES) {
    for (let idx = 0; idx < line.stops.length; idx++) {
      const st = line.stops[idx];
      const stationId = `subway:${st.ryokinId}`;
      let rec = subwayById.get(stationId);
      if (!rec) {
        rec = {
          stationId,
          nameJa: st.nameJa,
          nameZh: st.nameZh,
          kana: st.kana,
          en: st.en,
          codes: [],
          color: line.color,
          lat: st.lat,
          lon: st.lon,
          major: st.major || 60,
          aliases: new Set([st.aliases || '', '札幌地下鐵', '札幌地鐵', '札幌捷運', '地下鉄', 'subway']),
          directions: [],
        };
        subwayById.set(stationId, rec);
      } else {
        if ((st.major || 0) > rec.major) rec.major = st.major;
        if (st.aliases) rec.aliases.add(st.aliases);
      }
      rec.codes.push(st.code);
      rec.aliases.add(st.code);
      rec.aliases.add(line.categoryLabelZh);
      rec.aliases.add(line.nameJa);

      // Add down direction if not at down terminus
      if (idx < line.stops.length - 1) {
        rec.directions.push({
          source: 'sapporo_subway',
          lineId: line.id,
          pageId: st.pageId,
          dirKeyword: line.downDirKeyword,
          direction: 'down',
          label: `${line.categoryLabelZh} ${line.downTerminusZh}方面`,
          labelZh: `${line.categoryLabelZh}（往${line.downTerminusZh}）`,
          lineName: line.categoryLabelZh,
          lineNameZh: line.categoryLabelZh,
          directionName: `${line.downTerminusJa}方面`,
          directionNameZh: `往${line.downTerminusZh}`,
        });
      }
      // Add up direction if not at up terminus
      if (idx > 0) {
        rec.directions.push({
          source: 'sapporo_subway',
          lineId: line.id,
          pageId: st.pageId,
          dirKeyword: line.upDirKeyword,
          direction: 'up',
          label: `${line.categoryLabelZh} ${line.upTerminusZh}方面`,
          labelZh: `${line.categoryLabelZh}（往${line.upTerminusZh}）`,
          lineName: line.categoryLabelZh,
          lineNameZh: line.categoryLabelZh,
          directionName: `${line.upTerminusJa}方面`,
          directionNameZh: `往${line.upTerminusZh}`,
        });
      }
    }
  }

  let subwayCount = 0;
  let tramCount = 0;

  db.exec('BEGIN TRANSACTION');
  try {
    db.prepare(`DELETE FROM train_stations WHERE operator_id IN ('sapporo_subway', 'sapporo_tram')`).run();

    for (const rec of subwayById.values()) {
      const codeStr = rec.codes.join('/');
      const facilities = {
        hasMidoriWindow: false,
        midoriHours: '',
        hasKitaca: true,
        hasLocker: rec.major >= 70,
        hasTalkingMachine: false,
        barrierFreeUrl: 'https://www.city.sapporo.jp/st/s110/113184.html',
      };
      const searchNorm = normalizeSearchText(
        rec.nameJa,
        rec.nameZh,
        rec.kana,
        rec.en,
        codeStr,
        ...rec.aliases
      );
      ins.run(
        rec.stationId,
        'sapporo_subway',
        rec.nameJa,
        rec.nameZh,
        rec.kana,
        rec.en,
        codeStr,
        rec.color,
        rec.lat,
        rec.lon,
        rec.major,
        JSON.stringify(rec.directions),
        JSON.stringify(facilities),
        searchNorm,
        nowIso
      );
      subwayCount++;
    }

    for (const st of SAPPORO_TRAM_STOPS) {
      const stationId = `tram:${st.code}`;
      const numStr = st.code.slice(2);
      const pdfUrl = `${SAPPORO_TRAM_PDF_BASE}/time_sc${numStr}.pdf`;
      const directions = [
        {
          source: 'sapporo_tram',
          gtfsStopUid: `sapporo_tram:${st.gtfsId}`,
          gtfsRouteUid: 'sapporo_tram:930001',
          direction: 'down',
          pdfUrl,
          label: '札幌市電 內回り（往西15丁目・藻岩山纜車・中央圖書館）',
          labelZh: '札幌市電 內回り（逆時針：往西15丁目・藻岩山纜車）',
          lineName: '札幌市電 循環線',
          lineNameZh: '札幌市電 循環線',
          directionName: '内回り',
          directionNameZh: '內回り',
        },
        {
          source: 'sapporo_tram',
          gtfsStopUid: `sapporo_tram:${st.gtfsId}`,
          gtfsRouteUid: 'sapporo_tram:930002',
          direction: 'up',
          pdfUrl,
          label: '札幌市電 外回り（往狸小路・薄野・中央圖書館）',
          labelZh: '札幌市電 外回り（順時針：往狸小路・薄野）',
          lineName: '札幌市電 循環線',
          lineNameZh: '札幌市電 循環線',
          directionName: '外回り',
          directionNameZh: '外回り',
        },
      ];
      const facilities = {
        hasMidoriWindow: false,
        midoriHours: '',
        hasKitaca: true,
        hasLocker: false,
        hasTalkingMachine: false,
        barrierFreeUrl: 'https://www.stsp.or.jp/business/streetcar/time/',
      };
      const searchNorm = normalizeSearchText(
        st.nameJa,
        st.nameZh,
        st.kana,
        st.en,
        st.code,
        st.aliases || '',
        '札幌市電',
        '路面電車',
        '市電',
        'sapporo streetcar tram'
      );
      ins.run(
        stationId,
        'sapporo_tram',
        st.nameJa,
        st.nameZh,
        st.kana,
        st.en,
        st.code,
        SAPPORO_TRAM_LINE.color,
        st.lat,
        st.lon,
        st.major,
        JSON.stringify(directions),
        JSON.stringify(facilities),
        searchNorm,
        nowIso
      );
      tramCount++;
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { subwayStations: subwayCount, tramStops: tramCount };
}

