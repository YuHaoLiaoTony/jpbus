import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { HOKKAIDO_POIS } from '../regions/hokkaido/pois.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, '..', 'data');
export const DB_PATH = path.join(DATA_DIR, 'jpbus.sqlite');

let _db = null;

export function getDb() {
  if (_db) return _db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
    PRAGMA cache_size = -32000;
    PRAGMA temp_store = MEMORY;
  `);
  initSchema(db);
  _db = db;
  return db;
}

/**
 * Region-scoped DB accessor. Currently shares single `jpbus.sqlite` partitioned by `region_id`;
 * provides a clean abstraction boundary for future per-region SQLite file splitting.
 */
export function getRegionDb(_regionId = 'hokkaido') {
  return getDb();
}

export function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS operators (
      operator_id TEXT PRIMARY KEY,
      region_id TEXT NOT NULL,
      area_id TEXT NOT NULL,
      name_ja TEXT NOT NULL,
      name_zh TEXT NOT NULL,
      name_en TEXT NOT NULL,
      color TEXT NOT NULL,
      url TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      source_name TEXT DEFAULT '',
      feed_start_date TEXT DEFAULT '',
      feed_end_date TEXT DEFAULT '',
      has_gtfs_rt INTEGER DEFAULT 0,
      route_count INTEGER DEFAULT 0,
      stop_count INTEGER DEFAULT 0,
      trip_count INTEGER DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS routes (
      route_uid TEXT PRIMARY KEY,
      operator_id TEXT NOT NULL,
      region_id TEXT NOT NULL,
      route_id TEXT NOT NULL,
      short_name TEXT DEFAULT '',
      long_name_ja TEXT NOT NULL,
      long_name_zh TEXT DEFAULT '',
      long_name_en TEXT DEFAULT '',
      color TEXT DEFAULT '',
      text_color TEXT DEFAULT '',
      route_type INTEGER DEFAULT 3,
      search_norm TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS stops (
      stop_uid TEXT PRIMARY KEY,
      operator_id TEXT NOT NULL,
      region_id TEXT NOT NULL,
      stop_id TEXT NOT NULL,
      name_ja TEXT NOT NULL,
      name_zh TEXT DEFAULT '',
      name_en TEXT DEFAULT '',
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      platform_code TEXT DEFAULT '',
      zone_id TEXT DEFAULT '',
      search_norm TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS calendars (
      service_uid TEXT PRIMARY KEY,
      operator_id TEXT NOT NULL,
      service_id TEXT NOT NULL,
      mon INTEGER DEFAULT 0,
      tue INTEGER DEFAULT 0,
      wed INTEGER DEFAULT 0,
      thu INTEGER DEFAULT 0,
      fri INTEGER DEFAULT 0,
      sat INTEGER DEFAULT 0,
      sun INTEGER DEFAULT 0,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calendar_dates (
      operator_id TEXT NOT NULL,
      service_id TEXT NOT NULL,
      date TEXT NOT NULL,
      exception_type INTEGER NOT NULL,
      PRIMARY KEY (operator_id, service_id, date)
    );

    CREATE TABLE IF NOT EXISTS trips (
      trip_uid TEXT PRIMARY KEY,
      operator_id TEXT NOT NULL,
      route_uid TEXT NOT NULL,
      service_id TEXT NOT NULL,
      trip_id TEXT NOT NULL,
      headsign_ja TEXT DEFAULT '',
      headsign_zh TEXT DEFAULT '',
      headsign_en TEXT DEFAULT '',
      direction_id INTEGER DEFAULT 0,
      first_dep_sec INTEGER DEFAULT 0,
      last_arr_sec INTEGER DEFAULT 0,
      stop_count INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS stop_times (
      trip_uid TEXT NOT NULL,
      stop_uid TEXT NOT NULL,
      stop_sequence INTEGER NOT NULL,
      arrival_sec INTEGER NOT NULL,
      departure_sec INTEGER NOT NULL,
      stop_headsign TEXT DEFAULT '',
      PRIMARY KEY (trip_uid, stop_sequence)
    );

    CREATE TABLE IF NOT EXISTS fares (
      operator_id TEXT NOT NULL,
      origin_zone TEXT NOT NULL,
      dest_zone TEXT NOT NULL,
      price REAL NOT NULL,
      currency TEXT DEFAULT 'JPY',
      PRIMARY KEY (operator_id, origin_zone, dest_zone)
    );

    CREATE TABLE IF NOT EXISTS train_stations (
      station_id TEXT PRIMARY KEY,
      region_id TEXT NOT NULL,
      area_id TEXT NOT NULL,
      operator_id TEXT NOT NULL,
      name_ja TEXT NOT NULL,
      name_zh TEXT NOT NULL,
      name_kana TEXT DEFAULT '',
      name_en TEXT DEFAULT '',
      station_code TEXT DEFAULT '',
      line_color TEXT DEFAULT '#009944',
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      is_major INTEGER DEFAULT 0,
      directions_json TEXT DEFAULT '[]',
      facilities_json TEXT DEFAULT '{}',
      search_norm TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS train_fares (
      pair_key TEXT PRIMARY KEY,
      from_name_ja TEXT NOT NULL,
      to_name_ja TEXT NOT NULL,
      distance_km REAL,
      base_fare INTEGER,
      express_fee INTEGER,
      rapid_reserved_fee INTEGER,
      green_fee INTEGER,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pois (
      poi_id TEXT PRIMARY KEY,
      region_id TEXT NOT NULL,
      area_id TEXT NOT NULL,
      category TEXT NOT NULL,
      name_ja TEXT NOT NULL,
      name_zh TEXT NOT NULL,
      name_en TEXT DEFAULT '',
      aliases TEXT DEFAULT '',
      tags_json TEXT DEFAULT '[]',
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      popularity INTEGER DEFAULT 50,
      search_norm TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS food_places (
      place_id TEXT PRIMARY KEY,
      region_id TEXT NOT NULL,
      area_id TEXT NOT NULL,
      zone_id TEXT NOT NULL,
      zone_zh TEXT DEFAULT '',
      amenity TEXT NOT NULL,
      cuisine TEXT DEFAULT '',
      cuisine_zh TEXT DEFAULT '',
      name_ja TEXT NOT NULL,
      name_zh TEXT DEFAULT '',
      name_en TEXT DEFAULT '',
      address TEXT DEFAULT '',
      opening_hours TEXT DEFAULT '',
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      popularity INTEGER DEFAULT 40,
      search_norm TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_routes_operator ON routes(operator_id);
    CREATE INDEX IF NOT EXISTS idx_routes_region ON routes(region_id);
    CREATE INDEX IF NOT EXISTS idx_stops_operator ON stops(operator_id);
    CREATE INDEX IF NOT EXISTS idx_stops_geo ON stops(lat, lon);
    CREATE INDEX IF NOT EXISTS idx_trips_route ON trips(route_uid);
    CREATE INDEX IF NOT EXISTS idx_trips_operator_time ON trips(operator_id, first_dep_sec, last_arr_sec);
    CREATE INDEX IF NOT EXISTS idx_stop_times_stop ON stop_times(stop_uid, departure_sec);
    CREATE INDEX IF NOT EXISTS idx_stop_times_trip ON stop_times(trip_uid, stop_sequence);
    CREATE INDEX IF NOT EXISTS idx_calendars_op ON calendars(operator_id);
    CREATE INDEX IF NOT EXISTS idx_caldates_op_date ON calendar_dates(operator_id, date);
    CREATE INDEX IF NOT EXISTS idx_train_stations_area ON train_stations(region_id, area_id);
    CREATE INDEX IF NOT EXISTS idx_train_stations_geo ON train_stations(lat, lon);
    CREATE INDEX IF NOT EXISTS idx_pois_region ON pois(region_id, area_id);
    CREATE INDEX IF NOT EXISTS idx_pois_geo ON pois(lat, lon);
    CREATE INDEX IF NOT EXISTS idx_food_places_region ON food_places(region_id, area_id);
    CREATE INDEX IF NOT EXISTS idx_food_places_zone ON food_places(region_id, zone_id);
    CREATE INDEX IF NOT EXISTS idx_food_places_geo ON food_places(lat, lon);
  `);

  // Safe schema migration for existing SQLite databases
  const routeCols = new Set(db.prepare(`PRAGMA table_info(routes)`).all().map((c) => c.name));
  if (!routeCols.has('search_norm')) {
    db.exec(`ALTER TABLE routes ADD COLUMN search_norm TEXT DEFAULT ''`);
  }
  const stopCols = new Set(db.prepare(`PRAGMA table_info(stops)`).all().map((c) => c.name));
  if (!stopCols.has('search_norm')) {
    db.exec(`ALTER TABLE stops ADD COLUMN search_norm TEXT DEFAULT ''`);
  }
  const trainCols = new Set(db.prepare(`PRAGMA table_info(train_stations)`).all().map((c) => c.name));
  if (!trainCols.has('facilities_json')) {
    db.exec(`ALTER TABLE train_stations ADD COLUMN facilities_json TEXT DEFAULT '{}'`);
  }
}

// Fold Traditional Chinese / Taiwanese variants to Japanese Kanji equivalents so
// e.g. "貍小路" matches "狸小路", "二條市場" matches "二条市場", "定山溪" matches "定山渓".
const CJK_VARIANT_MAP = new Map(
  Object.entries({
    貍: '狸', 臺: '台', 條: '条', 溪: '渓', 圓: '円', 歲: '歳', 廣: '広', 帶: '帯',
    澤: '沢', 濱: '浜', 內: '内', 區: '区', 學: '学', 廳: '庁', 舊: '旧', 櫻: '桜',
    瀧: '滝', 豐: '豊', 榮: '栄', 發: '発', 鄉: '郷', 萬: '万', 淺: '浅', 溫: '温',
    鐵: '鉄', 國: '国', 圖: '図', 當: '当', 稻: '稲', 惠: '恵', 佛: '仏', 峽: '峡',
    灣: '湾', 橫: '横', 濕: '湿', 燒: '焼', 靈: '霊', 靜: '静', 錢: '銭', 麵: '麺',
    驛: '駅', 點: '点', 總: '総', 輕: '軽', 會: '会', 營: '営', 賣: '売', 轉: '転',
    氣: '気', 樂: '楽', 觀: '観', 歷: '歴', 號: '号', 實: '実', 體: '体', 醫: '医',
    邊: '辺', 關: '関', 鹽: '塩', 雙: '双', 龍: '竜', 龜: '亀', 寶: '宝', 藥: '薬',
    舍: '舎', 綠: '緑', 繪: '絵', 藏: '蔵', 與: '与', 來: '来', 兒: '児', 處: '処',
    對: '対', 專: '専', 數: '数', 步: '歩', 滿: '満', 獨: '独', 畫: '画', 盡: '尽',
    禮: '礼', 窗: '窓', 經: '経', 聲: '声', 藝: '芸', 螢: '蛍', 覺: '覚', 覽: '覧',
    證: '証', 變: '変', 雜: '雑', 雞: '鶏', 餘: '余', 驅: '駆', 驗: '験', 黨: '党',
    齋: '斎', 爐: '炉', 莊: '荘', 嶽: '岳', 彌: '弥', 棧: '桟', 價: '価', 傳: '伝',
    兩: '両', 壽: '寿', 屬: '属', 應: '応', 戰: '戦', 據: '拠', 歸: '帰', 澀: '渋',
    濟: '済', 獻: '献', 縣: '県', 穗: '穂', 穩: '穏', 續: '続', 聽: '聴', 舖: '舗',
    裝: '装', 譯: '訳', 讀: '読', 贊: '賛', 辭: '辞', 遙: '遥', 鑛: '鉱', 錄: '録',
    險: '険', 隱: '隠', 顯: '顕', 髮: '髪',
  })
);
const CJK_VARIANT_RE = new RegExp(`[${[...CJK_VARIANT_MAP.keys()].join('')}]`, 'g');

export function normalizeSearchText(...parts) {
  return parts
    .filter(Boolean)
    .join(' ')
    .normalize('NFKC')
    .toLowerCase()
    .replace(CJK_VARIANT_RE, (ch) => CJK_VARIANT_MAP.get(ch) || ch)
    .replace(/\s+/g, ' ')
    .trim();
}

export function backfillSearchNorm(db) {
  const routes = db
    .prepare(
      `SELECT r.route_uid, r.short_name, r.long_name_ja, r.long_name_zh, r.long_name_en,
              r.search_norm,
              o.name_ja AS op_ja, o.name_zh AS op_zh, o.name_en AS op_en
       FROM routes r
       JOIN operators o ON r.operator_id = o.operator_id`
    )
    .all();

  const dirtyRoutes = routes.filter((r) => {
    const expected = normalizeSearchText(
      r.short_name,
      r.long_name_ja,
      r.long_name_zh,
      r.long_name_en,
      r.op_ja,
      r.op_zh,
      r.op_en
    );
    return !r.search_norm || r.search_norm !== expected;
  });

  if (dirtyRoutes.length > 0) {
    const updRoute = db.prepare(`UPDATE routes SET search_norm = ? WHERE route_uid = ?`);
    db.exec('BEGIN TRANSACTION');
    for (const r of dirtyRoutes) {
      updRoute.run(
        normalizeSearchText(
          r.short_name,
          r.long_name_ja,
          r.long_name_zh,
          r.long_name_en,
          r.op_ja,
          r.op_zh,
          r.op_en
        ),
        r.route_uid
      );
    }
    db.exec('COMMIT');
  }

  const stops = db
    .prepare(`SELECT stop_uid, name_ja, name_zh, name_en, search_norm FROM stops`)
    .all();

  const dirtyStops = stops.filter(
    (s) => !s.search_norm || CJK_VARIANT_RE.test(s.search_norm)
  );
  if (dirtyStops.length > 0) {
    const updStop = db.prepare(`UPDATE stops SET search_norm = ? WHERE stop_uid = ?`);
    db.exec('BEGIN TRANSACTION');
    for (const s of dirtyStops) {
      updStop.run(
        s.search_norm
          ? normalizeSearchText(s.search_norm)
          : normalizeSearchText(s.name_ja, s.name_zh, s.name_en),
        s.stop_uid
      );
    }
    db.exec('COMMIT');
  }

  const trainStations = db
    .prepare(`SELECT station_id, search_norm FROM train_stations`)
    .all();
  const dirtyTrains = trainStations.filter(
    (t) => t.search_norm && CJK_VARIANT_RE.test(t.search_norm)
  );
  if (dirtyTrains.length > 0) {
    const updTrain = db.prepare(`UPDATE train_stations SET search_norm = ? WHERE station_id = ?`);
    db.exec('BEGIN TRANSACTION');
    for (const t of dirtyTrains) {
      updTrain.run(normalizeSearchText(t.search_norm), t.station_id);
    }
    db.exec('COMMIT');
  }
}

export function syncRegionPois(db, regionId, pois = []) {
  if (!regionId || !Array.isArray(pois) || pois.length === 0) return 0;
  const ins = db.prepare(`
    INSERT OR REPLACE INTO pois
    (poi_id, region_id, area_id, category, name_ja, name_zh, name_en, aliases, tags_json, lat, lon, popularity, search_norm)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.exec('BEGIN TRANSACTION');
  try {
    for (const p of pois) {
      ins.run(
        p.id,
        regionId,
        p.areaId,
        p.category,
        p.nameJa,
        p.nameZh,
        p.nameEn || '',
        p.aliases || '',
        JSON.stringify(p.tags || []),
        p.lat,
        p.lon,
        p.popularity || 50,
        normalizeSearchText(p.nameZh, p.nameJa, p.nameEn, p.aliases, ...(p.tags || []))
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return pois.length;
}

export function syncHokkaidoPois(db) {
  return syncRegionPois(db, 'hokkaido', HOKKAIDO_POIS);
}

/**
 * Safely replaces all transit tables for one operator inside a single BEGIN IMMEDIATE transaction.
 * Refuses to wipe existing live data if the parsed incoming feed is empty/corrupt.
 */
export function replaceOperatorAtomically(
  db,
  operatorId,
  { routesCount, stopsCount, tripsCount },
  writeFn
) {
  if (!operatorId) {
    throw new Error('replaceOperatorAtomically requires operatorId');
  }
  if (!(routesCount > 0 && stopsCount > 0 && tripsCount > 0)) {
    throw new Error(
      `Refusing to replace operator "${operatorId}" with empty data (routes=${routesCount}, stops=${stopsCount}, trips=${tripsCount}); existing live data preserved`
    );
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      'DELETE FROM stop_times WHERE trip_uid IN (SELECT trip_uid FROM trips WHERE operator_id = ?)'
    ).run(operatorId);
    db.prepare('DELETE FROM trips WHERE operator_id = ?').run(operatorId);
    db.prepare('DELETE FROM routes WHERE operator_id = ?').run(operatorId);
    db.prepare('DELETE FROM stops WHERE operator_id = ?').run(operatorId);
    db.prepare('DELETE FROM calendars WHERE operator_id = ?').run(operatorId);
    db.prepare('DELETE FROM calendar_dates WHERE operator_id = ?').run(operatorId);
    db.prepare('DELETE FROM fares WHERE operator_id = ?').run(operatorId);

    const res = writeFn();
    db.exec('COMMIT');
    return res;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

/**
 * Runs a non-blocking PASSIVE WAL checkpoint after bulk ingestion to keep WAL size bounded.
 */
export function checkpointWal(db) {
  try {
    db.exec('PRAGMA wal_checkpoint(PASSIVE)');
  } catch {
    // ignore checkpoint errors if DB is busy
  }
}
