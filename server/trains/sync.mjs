import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, normalizeSearchText } from '../db.mjs';
import { setBoundedMap } from '../cache.mjs';
import { syncSapporoTransitCatalog } from '../sapporo_transit.mjs';
import { HOKKAIDO_TRAIN_LINES, ISARIBI_EXTRA_STATIONS } from './catalog.mjs';
import { parseEkihatsuJson, parseJrStationCsv, parseJrTimetableCsv, parseVtimeHtml } from './parsers.mjs';

const CACHE_DIR = path.join(DATA_DIR, 'cache');
const JR_STATION_CSV_URL = 'https://www.jrhokkaido.co.jp/network/station/csv/station.csv';
const JR_TIMETABLE_CSV_URL = 'https://www.jrhokkaido.co.jp/network/station/csv/timetable.csv';
const JR_EKIHATSU_API = 'https://jrhokkaidonorikae.com/data/get/SearchEkihatsuTime.php';
export const JR_EKIHATSU_PAGE = 'https://jrhokkaidonorikae.com/ekihatsu/ekihatsu.php';
export const JR_VTIME_PAGE = 'https://jrhokkaidonorikae.com/vtime/vtime.php';
const JR_UNKOU_URL = 'https://www3.jrhokkaido.co.jp/webunkou/json/area/area_01.json';
const USER_AGENT = 'Mozilla/5.0 (compatible; JPBus-Hokkaido/1.0)';

const EKIHATSU_CACHE_MAX = 400;
const VTIME_CACHE_MAX = 200;
const ekihatsuCache = new Map();
const vtimeCache = new Map();
let unkouCache = { data: null, ts: 0 };


async function fetchWithCacheCsv(url, cacheFileName, force = false) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cachePath = path.join(CACHE_DIR, cacheFileName);

  if (!force && fs.existsSync(cachePath)) {
    const stat = fs.statSync(cachePath);
    const ageHours = (Date.now() - stat.mtimeMs) / 3600000;
    if (ageHours < 12 && stat.size > 100) {
      return new TextDecoder('shift_jis').decode(fs.readFileSync(cachePath));
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(cachePath, buf);
      return new TextDecoder('shift_jis').decode(buf);
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    if (fs.existsSync(cachePath)) {
      return new TextDecoder('shift_jis').decode(fs.readFileSync(cachePath));
    }
    throw err;
  }
}

/**
 * Syncs all 311 JR Hokkaido stations + 10 Donan Isaribi Railway stations into SQLite `train_stations`.
 */
export async function syncHokkaidoTrainCatalog(db, { force = false } = {}) {
  try {
    const [stationCsv, timetableCsv] = await Promise.all([
      fetchWithCacheCsv(JR_STATION_CSV_URL, 'jr_hokkaido_station.csv', force),
      fetchWithCacheCsv(JR_TIMETABLE_CSV_URL, 'jr_hokkaido_timetable.csv', force),
    ]);

    const jrStations = parseJrStationCsv(stationCsv);
    const dirsByRawId = parseJrTimetableCsv(timetableCsv);

    if (jrStations.length === 0) {
      return { ok: false, count: 0, error: 'No JR Hokkaido stations parsed' };
    }

    const nowIso = new Date().toISOString();
    const ins = db.prepare(`
      INSERT OR REPLACE INTO train_stations
      (station_id, region_id, area_id, operator_id, name_ja, name_zh, name_kana, name_en, station_code, line_color, lat, lon, is_major, directions_json, facilities_json, search_norm, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec('BEGIN TRANSACTION');
    try {
      for (const st of jrStations) {
        const dirs = dirsByRawId.get(st.rawId) || [];
        // Add Donan Isaribi Railway direction for 木古内 (Kikonai) so users can also see local trains to Hakodate
        if (st.nameJa === '木古内') {
          dirs.push({
            source: 'vtime_station',
            sid: '2970',
            stationNameJa: '木古内',
            label: '道南いさりび鉄道：上磯・五稜郭・函館',
            labelZh: '道南漁火鐵道 · 上磯・五稜郭・函館',
            lineName: '道南いさりび鉄道',
            lineNameZh: '道南漁火鐵道',
            directionName: '上磯・五稜郭・函館',
            directionNameZh: '上磯・五稜郭・函館',
          });
        }

        const searchNorm = normalizeSearchText(
          st.nameJa,
          st.nameZh,
          st.nameKana,
          st.nameEn,
          st.stationCode,
          `${st.nameJa}駅`,
          `${st.nameZh}站`,
          'JR北海道',
          ...dirs.map((d) => `${d.lineName} ${d.directionNameZh}`)
        );

        ins.run(
          st.stationId,
          st.regionId,
          st.areaId,
          st.operatorId,
          st.nameJa,
          st.nameZh,
          st.nameKana,
          st.nameEn,
          st.stationCode,
          st.lineColor,
          st.lat,
          st.lon,
          st.isMajor,
          JSON.stringify(dirs),
          JSON.stringify(st.facilities || {}),
          searchNorm,
          nowIso
        );
      }

      // Insert the 10 Donan Isaribi Railway intermediate stations
      for (const is of ISARIBI_EXTRA_STATIONS) {
        const dirs = [
          {
            source: 'vtime_station',
            sid: '2970',
            stationNameJa: is.nameJa,
            label: '道南いさりび鉄道：五稜郭・函館',
            labelZh: '道南漁火鐵道 · 五稜郭・函館',
            lineName: '道南いさりび鉄道',
            lineNameZh: '道南漁火鐵道',
            directionName: '五稜郭・函館',
            directionNameZh: '五稜郭・函館',
          },
          {
            source: 'vtime_station',
            sid: '2971',
            stationNameJa: is.nameJa,
            label: '道南いさりび鉄道：上磯・木古内',
            labelZh: '道南漁火鐵道 · 上磯・木古內',
            lineName: '道南いさりび鉄道',
            lineNameZh: '道南漁火鐵道',
            directionName: '上磯・木古内',
            directionNameZh: '上磯・木古內',
          },
        ];

        const searchNorm = normalizeSearchText(
          is.nameJa,
          is.nameZh,
          is.kana,
          is.en,
          is.code,
          '道南いさりび鉄道',
          '道南漁火鐵道',
          '函館'
        );

        ins.run(
          is.id,
          'hokkaido',
          'do-nan',
          'donan_isaribi',
          is.nameJa,
          is.nameZh,
          is.kana,
          is.en,
          is.code,
          '#0284C7',
          is.lat,
          is.lon,
          is.major,
          JSON.stringify(dirs),
          JSON.stringify({
            hasMidoriWindow: false,
            midoriHours: '',
            hasKitaca: false,
            hasLocker: false,
            hasTalkingMachine: false,
            barrierFreeUrl: '',
          }),
          searchNorm,
          nowIso
        );
      }

      db.exec('COMMIT');
      const sapporoRes = syncSapporoTransitCatalog(db);
      const total =
        jrStations.length +
        ISARIBI_EXTRA_STATIONS.length +
        sapporoRes.subwayStations +
        sapporoRes.tramStops;
      console.log(
        `[OK] jr_hokkaido      | JR北海道＋道南漁火＋札幌地下鐵＋札幌市電 | stations=${total} (subway=${sapporoRes.subwayStations}, tram=${sapporoRes.tramStops}) lines=${HOKKAIDO_TRAIN_LINES.length}`
      );
      return { ok: true, count: total, lines: HOKKAIDO_TRAIN_LINES.length, sapporo: sapporoRes };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (err) {
    console.error('[ERR] syncHokkaidoTrainCatalog:', err.message);
    return { ok: false, error: err.message };
  }
}

/**
 * Fetches JR Hokkaido live train operation status (webunkou). Cached 60s.
 */
export async function getJrHokkaidoOperationStatus() {
  if (unkouCache.data && Date.now() - unkouCache.ts < 60000) {
    return unkouCache.data;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(JR_UNKOU_URL, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = (await res.text()).replace(/^\uFEFF/, '');
      const json = JSON.parse(raw);
      const today = json.today || {};
      const areaStatus = today.areaStatus || {};
      const hasDisruption = Object.values(areaStatus).some((v) => Number(v) > 0);
      const summaryJa =
        today.gaikyo?.map((g) => g.honbun).filter(Boolean).join(' ') ||
        '現在、遅れに関する情報はありません。';

      const result = {
        updatedAtJa: json.time || '',
        hasDisruption,
        statusZh: hasDisruption ? '部分路線延誤／運休' : '全道 JR 運行正常',
        summaryJa,
        areaStatus: {
          sapporo: Number(areaStatus.spo || 0),
          doO: Number(areaStatus.doo || 0),
          doNan: Number(areaStatus.donan || 0),
          doHoku: Number(areaStatus.dohoku || 0),
          doTo: Number(areaStatus.doto || 0),
          shinkansen: Number(areaStatus.shin || 0),
        },
        senkuStatus: today.senkuStatus || {},
        officialUrl: 'https://www3.jrhokkaido.co.jp/webunkou/',
      };
      unkouCache = { data: result, ts: Date.now() };
      return result;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return (
      unkouCache.data || {
        updatedAtJa: '',
        hasDisruption: false,
        statusZh: '即時運行情報暫時無法連線',
        summaryJa: '',
        areaStatus: { sapporo: 0, doO: 0, doNan: 0, doHoku: 0, doTo: 0, shinkansen: 0 },
        senkuStatus: {},
        officialUrl: 'https://www3.jrhokkaido.co.jp/webunkou/',
      }
    );
  }
}

export async function fetchVtimeParsed(sid, dateStr, extraParams = '') {
  const key = `${sid}:${dateStr}:${extraParams}`;
  const cached = vtimeCache.get(key);
  if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
    return cached.parsed;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const url = `${JR_VTIME_PAGE}?s=${encodeURIComponent(sid)}&d=${encodeURIComponent(dateStr)}${extraParams}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) throw new Error(`JR vtime HTTP ${res.status}`);
    const html = await res.text();
    const parsed = parseVtimeHtml(html);
    if (parsed.trains.length === 0 && dateStr !== '0') {
      // Fallback to general timetable (d=0) if date is outside published window
      const fbRes = await fetch(
        `${JR_VTIME_PAGE}?s=${encodeURIComponent(sid)}&d=0${extraParams}`,
        { headers: { 'User-Agent': USER_AGENT } }
      );
      if (fbRes.ok) {
        const fbParsed = parseVtimeHtml(await fbRes.text());
        fbParsed.dateFallback = true;
        setBoundedMap(vtimeCache, key, { parsed: fbParsed, ts: Date.now() }, VTIME_CACHE_MAX);
        return fbParsed;
      }
    }
    parsed.dateFallback = false;
    setBoundedMap(vtimeCache, key, { parsed, ts: Date.now() }, VTIME_CACHE_MAX);
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchEkihatsuForDirection(dir, jst) {
  const y = jst.dateStr.slice(0, 4);
  const m = String(Number(jst.dateStr.slice(4, 6)));
  const d = String(Number(jst.dateStr.slice(6, 8)));

  const buildUrl = (year, month, day) => {
    const qs = new URLSearchParams({
      node: dir.node,
      linename: dir.lineName,
      directionname: dir.directionName,
      next_node_id: dir.nextNodeId,
      year: String(year),
      month: String(month),
      day: String(day),
    });
    return `${JR_EKIHATSU_API}?${qs.toString()}`;
  };

  const cacheKey = `${dir.node}|${dir.lineName}|${dir.nextNodeId}|${jst.dateStr}`;
  const cached = ekihatsuCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
    return {
      ...parseEkihatsuJson(cached.json, jst),
      dateFallback: cached.dateFallback,
    };
  }

  const fetchJson = async (url) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT },
      });
      if (!res.ok) throw new Error(`JR ekihatsu HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  };

  let json = await fetchJson(buildUrl(y, m, d));
  let dateFallback = false;

  // If simulated date is outside JR Hokkaido's published calendar window, fall back to today's JST date
  if (json?.error?.code !== '0') {
    const nowJst = new Date(Date.now() + 9 * 3600 * 1000);
    json = await fetchJson(
      buildUrl(nowJst.getUTCFullYear(), nowJst.getUTCMonth() + 1, nowJst.getUTCDate())
    );
    dateFallback = true;
  }

  const parsed = parseEkihatsuJson(json, jst);
  if (!parsed) {
    throw new Error(json?.error?.message || '無法取得車站時刻表');
  }

  setBoundedMap(ekihatsuCache, cacheKey, { json, dateFallback, ts: Date.now() }, EKIHATSU_CACHE_MAX);
  return { ...parsed, dateFallback };
}

