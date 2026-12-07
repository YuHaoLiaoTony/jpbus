import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { parse } from 'csv-parse/sync';
import {
  getRegionDb,
  DATA_DIR,
  normalizeSearchText,
  replaceOperatorAtomically,
  checkpointWal,
} from './db.mjs';
import { getActiveRegionPlugins, getRegionPlugin } from '../regions/registry.mjs';

const CACHE_DIR = path.join(DATA_DIR, 'cache');

function parseGtfsTime(str) {
  if (!str) return null;
  const parts = str.trim().split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  const s = parts[2] ? Number(parts[2]) : 0;
  if (Number.isNaN(h) || Number.isNaN(m) || Number.isNaN(s)) return null;
  return h * 3600 + m * 60 + s;
}

function readCsvFromZip(zip, filename) {
  const entry = zip.getEntry(filename);
  if (!entry) return [];
  const raw = entry.getData().toString('utf8').replace(/^\uFEFF/, '');
  if (!raw.trim()) return [];
  try {
    return parse(raw, {
      columns: true,
      skip_empty_lines: true,
      relax_quotes: true,
      relax_column_count: true,
      trim: true,
    });
  } catch (err) {
    console.warn(`  [warn] Failed parsing ${filename}: ${err.message}`);
    return [];
  }
}

async function downloadFeedZip(feed, force = false) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cachePath = path.join(CACHE_DIR, `${feed.id}.zip`);
  const hasCached = fs.existsSync(cachePath) && fs.statSync(cachePath).size > 1000;

  if (!force && hasCached) {
    const stat = fs.statSync(cachePath);
    const ageHours = (Date.now() - stat.mtimeMs) / 3600000;
    if (ageHours < 12) {
      return cachePath;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(feed.gtfsUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'JPBus-Hokkaido/1.0 (OpenData GTFS Reader)' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} downloading ${feed.gtfsUrl}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 200) {
      throw new Error(`Downloaded zip too small (${buf.length} bytes) from ${feed.gtfsUrl}`);
    }
    const tmpPath = `${cachePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, cachePath);
    return cachePath;
  } catch (err) {
    if (hasCached) {
      console.warn(`  [warn] Download failed for ${feed.id}, falling back to cached zip: ${err.message}`);
      return cachePath;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function buildTranslationMap(rows) {
  // Support both GTFS-JP v2 (table_name, field_name, language, translation, record_id, field_value)
  // and legacy GTFS translations (trans_id, lang, translation)
  const byRecord = new Map();
  const byValue = new Map();

  for (const r of rows) {
    const lang = (r.language || r.lang || '').trim();
    const translation = (r.translation || '').trim();
    if (!lang || !translation) continue;
    if (lang !== 'zh-Hant' && lang !== 'en') continue;

    if (r.table_name && r.field_name && r.record_id) {
      const key = `${r.table_name}|${r.field_name}|${r.record_id}|${lang}`;
      if (!byRecord.has(key)) byRecord.set(key, translation);
    }
    const fv = (r.field_value || r.trans_id || '').trim();
    if (fv) {
      const key = `${fv}|${lang}`;
      if (!byValue.has(key)) byValue.set(key, translation);
    }
  }

  return {
    get(table, field, recordId, fallbackJa, lang) {
      if (recordId) {
        const hit = byRecord.get(`${table}|${field}|${recordId}|${lang}`);
        if (hit) return hit;
      }
      if (fallbackJa) {
        const hit = byValue.get(`${fallbackJa}|${lang}`);
        if (hit) return hit;
      }
      return '';
    },
  };
}

export async function ingestOperator(feed, { force = false, db: dbOverride = null } = {}) {
  const db = dbOverride || getRegionDb(feed.regionId || 'hokkaido');
  const t0 = Date.now();
  const zipPath = await downloadFeedZip(feed, force);
  const zip = new AdmZip(zipPath);

  const agencies = readCsvFromZip(zip, 'agency.txt');
  const feedInfo = readCsvFromZip(zip, 'feed_info.txt')[0] || {};
  const rawRoutes = readCsvFromZip(zip, 'routes.txt');
  const routeFilterSet = Array.isArray(feed.routeIdsFilter) && feed.routeIdsFilter.length > 0
    ? new Set(feed.routeIdsFilter)
    : null;
  const routes = routeFilterSet
    ? rawRoutes.filter((r) => routeFilterSet.has(r.route_id))
    : rawRoutes;
  const rawStops = readCsvFromZip(zip, 'stops.txt');
  const calendars = readCsvFromZip(zip, 'calendar.txt');
  const calendarDates = readCsvFromZip(zip, 'calendar_dates.txt');
  const rawTrips = readCsvFromZip(zip, 'trips.txt');
  const trips = routeFilterSet
    ? rawTrips.filter((t) => routeFilterSet.has(t.route_id))
    : rawTrips;
  const allowedTripIds = routeFilterSet ? new Set(trips.map((t) => t.trip_id)) : null;
  const rawStopTimes = readCsvFromZip(zip, 'stop_times.txt');
  const stopTimes = allowedTripIds
    ? rawStopTimes.filter((st) => allowedTripIds.has(st.trip_id))
    : rawStopTimes;
  const usedStopIds = allowedTripIds ? new Set(stopTimes.map((st) => st.stop_id)) : null;
  const stops = usedStopIds
    ? rawStops.filter((s) => usedStopIds.has(s.stop_id))
    : rawStops;
  const translations = readCsvFromZip(zip, 'translations.txt');
  const fareAttrs = readCsvFromZip(zip, 'fare_attributes.txt');
  const rawFareRules = readCsvFromZip(zip, 'fare_rules.txt');
  const fareRules = routeFilterSet
    ? rawFareRules.filter((fr) => !fr.route_id || routeFilterSet.has(fr.route_id))
    : rawFareRules;

  const tr = buildTranslationMap(translations);
  const agency = agencies[0] || {};

  // Group stop_times by trip_id to compute first/last time and stop count
  const validStopIds = new Set();
  for (const s of stops) {
    const lat = Number(s.stop_lat);
    const lon = Number(s.stop_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
    validStopIds.add(s.stop_id);
  }

  const tripStats = new Map();
  const cleanStopTimes = [];
  for (const st of stopTimes) {
    if (!validStopIds.has(st.stop_id)) continue;
    const arr = parseGtfsTime(st.arrival_time);
    const dep = parseGtfsTime(st.departure_time);
    const arrSec = arr ?? dep;
    const depSec = dep ?? arr;
    if (arrSec === null || depSec === null) continue;
    const seq = Number(st.stop_sequence);
    if (!Number.isFinite(seq)) continue;

    cleanStopTimes.push({
      trip_id: st.trip_id,
      stop_id: st.stop_id,
      seq,
      arrSec,
      depSec,
      headsign: st.stop_headsign || '',
    });

    let stat = tripStats.get(st.trip_id);
    if (!stat) {
      stat = { firstDep: depSec, lastArr: arrSec, count: 1 };
      tripStats.set(st.trip_id, stat);
    } else {
      if (depSec < stat.firstDep) stat.firstDep = depSec;
      if (arrSec > stat.lastArr) stat.lastArr = arrSec;
      stat.count += 1;
    }
  }

  // Build fare map
  const farePriceById = new Map();
  for (const fa of fareAttrs) {
    const price = Number(fa.price);
    if (fa.fare_id && Number.isFinite(price)) {
      farePriceById.set(fa.fare_id, {
        price,
        currency: fa.currency_type || 'JPY',
      });
    }
  }

  const opId = feed.id;
  const uid = (id) => `${opId}:${id}`;

  // Pre-compute stop/endpoint lookups and validate non-empty counts BEFORE acquiring SQLite write lock
  const stopNameMap = new Map();
  for (const s of stops) {
    if (!validStopIds.has(s.stop_id)) continue;
    const ja = s.stop_name || s.stop_id;
    const zh = tr.get('stops', 'stop_name', s.stop_id, ja, 'zh-Hant') || ja;
    stopNameMap.set(s.stop_id, { ja, zh });
  }
  const routeEndpoints = new Map();
  const firstLastByTrip = new Map();
  for (const st of cleanStopTimes) {
    let fl = firstLastByTrip.get(st.trip_id);
    if (!fl) {
      fl = { minSeq: st.seq, firstStop: st.stop_id, maxSeq: st.seq, lastStop: st.stop_id };
      firstLastByTrip.set(st.trip_id, fl);
    } else {
      if (st.seq < fl.minSeq) {
        fl.minSeq = st.seq;
        fl.firstStop = st.stop_id;
      }
      if (st.seq > fl.maxSeq) {
        fl.maxSeq = st.seq;
        fl.lastStop = st.stop_id;
      }
    }
  }
  for (const t of trips) {
    if (routeEndpoints.has(t.route_id)) continue;
    const fl = firstLastByTrip.get(t.trip_id);
    if (!fl) continue;
    const a = stopNameMap.get(fl.firstStop);
    const b = stopNameMap.get(fl.lastStop);
    if (a && b && a.ja !== b.ja) {
      routeEndpoints.set(t.route_id, {
        ja: `${a.ja}～${b.ja}`,
        zh: `${a.zh}～${b.zh}`,
      });
    }
  }

  const routeIdSet = new Set(routes.map((r) => r.route_id));
  const validTripsList = trips.filter((t) => {
    if (!routeIdSet.has(t.route_id)) return false;
    const stat = tripStats.get(t.trip_id);
    return Boolean(stat && stat.count >= 2);
  });

  const stats = replaceOperatorAtomically(
    db,
    opId,
    {
      routesCount: routes.length,
      stopsCount: validStopIds.size,
      tripsCount: validTripsList.length,
    },
    () => {
      // Insert stops
      const insStop = db.prepare(`
        INSERT OR REPLACE INTO stops
        (stop_uid, operator_id, region_id, stop_id, name_ja, name_zh, name_en, lat, lon, platform_code, zone_id, search_norm)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      let stopCount = 0;
      for (const s of stops) {
        if (!validStopIds.has(s.stop_id)) continue;
        const nameJa = s.stop_name || s.stop_id;
        const nameZh = tr.get('stops', 'stop_name', s.stop_id, nameJa, 'zh-Hant');
        const nameEn = tr.get('stops', 'stop_name', s.stop_id, nameJa, 'en');
        insStop.run(
          uid(s.stop_id),
          opId,
          feed.regionId,
          s.stop_id,
          nameJa,
          nameZh,
          nameEn,
          Number(s.stop_lat),
          Number(s.stop_lon),
          s.platform_code || '',
          s.zone_id || '',
          normalizeSearchText(nameJa, nameZh, nameEn, s.stop_code || '')
        );
        stopCount++;
      }

      // Insert routes
      const insRoute = db.prepare(`
        INSERT OR REPLACE INTO routes
        (route_uid, operator_id, region_id, route_id, short_name, long_name_ja, long_name_zh, long_name_en, color, text_color, route_type, search_norm)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const validRouteIds = new Set();
      for (const r of routes) {
        const ep = routeEndpoints.get(r.route_id);
        const shortName = (r.route_short_name || '').trim();
        const baseLongJa = (r.route_long_name || '').trim();
        const longJa =
          baseLongJa ||
          (shortName && ep
            ? `${feed.nameJa} ${shortName}系統（${ep.ja}）`
            : shortName || r.route_id);
        const longZh =
          tr.get('routes', 'route_long_name', r.route_id, baseLongJa, 'zh-Hant') ||
          (shortName && ep ? `${feed.nameJa} ${shortName}系統（${ep.zh}）` : '') ||
          tr.get('routes', 'route_short_name', r.route_id, shortName, 'zh-Hant');
        const longEn =
          tr.get('routes', 'route_long_name', r.route_id, baseLongJa, 'en') ||
          tr.get('routes', 'route_short_name', r.route_id, shortName, 'en');
        const rawColor = (r.route_color || '').replace(/^#/, '');
        const color =
          feed.colorOverride ||
          (/^[0-9a-fA-F]{6}$/.test(rawColor) && rawColor.toUpperCase() !== 'FFFFFF'
            ? `#${rawColor}`
            : feed.color);
        const rawTextColor = (r.route_text_color || '').replace(/^#/, '');
        const textColor = /^[0-9a-fA-F]{6}$/.test(rawTextColor) ? `#${rawTextColor}` : '#FFFFFF';
        insRoute.run(
          uid(r.route_id),
          opId,
          feed.regionId,
          r.route_id,
          shortName,
          longJa,
          longZh,
          longEn,
          color,
          textColor,
          feed.routeTypeOverride ?? (Number(r.route_type) || 3),
          normalizeSearchText(
            shortName,
            longJa,
            longZh,
            longEn,
            feed.nameJa,
            feed.nameZh,
            feed.nameEn
          )
        );
        validRouteIds.add(r.route_id);
      }

      // Insert calendars
      const insCal = db.prepare(`
        INSERT OR REPLACE INTO calendars
        (service_uid, operator_id, service_id, mon, tue, wed, thu, fri, sat, sun, start_date, end_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      let minDate = feedInfo.feed_start_date || '';
      let maxDate = feedInfo.feed_end_date || '';
      for (const c of calendars) {
        if (!c.service_id) continue;
        insCal.run(
          uid(c.service_id),
          opId,
          c.service_id,
          Number(c.monday) || 0,
          Number(c.tuesday) || 0,
          Number(c.wednesday) || 0,
          Number(c.thursday) || 0,
          Number(c.friday) || 0,
          Number(c.saturday) || 0,
          Number(c.sunday) || 0,
          c.start_date || '20000101',
          c.end_date || '20991231'
        );
        if (c.start_date && (!minDate || c.start_date < minDate)) minDate = c.start_date;
        if (c.end_date && (!maxDate || c.end_date > maxDate)) maxDate = c.end_date;
      }

      // Insert calendar_dates
      const insCalDate = db.prepare(`
        INSERT OR REPLACE INTO calendar_dates (operator_id, service_id, date, exception_type)
        VALUES (?, ?, ?, ?)
      `);
      for (const cd of calendarDates) {
        if (!cd.service_id || !cd.date) continue;
        insCalDate.run(opId, cd.service_id, cd.date, Number(cd.exception_type) || 1);
      }

      // Insert trips
      const insTrip = db.prepare(`
        INSERT OR REPLACE INTO trips
        (trip_uid, operator_id, route_uid, service_id, trip_id, headsign_ja, headsign_zh, headsign_en, direction_id, first_dep_sec, last_arr_sec, stop_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const validTripIds = new Set();
      let tripCount = 0;
      for (const t of validTripsList) {
        const stat = tripStats.get(t.trip_id);
        const headJa = t.trip_headsign || '';
        const headZh = tr.get('trips', 'trip_headsign', t.trip_id, headJa, 'zh-Hant');
        const headEn = tr.get('trips', 'trip_headsign', t.trip_id, headJa, 'en');
        insTrip.run(
          uid(t.trip_id),
          opId,
          uid(t.route_id),
          t.service_id || '',
          t.trip_id,
          headJa,
          headZh,
          headEn,
          Number(t.direction_id) || 0,
          stat.firstDep,
          stat.lastArr,
          stat.count
        );
        validTripIds.add(t.trip_id);
        tripCount++;
      }

      // Insert stop_times
      const insStopTime = db.prepare(`
        INSERT OR REPLACE INTO stop_times
        (trip_uid, stop_uid, stop_sequence, arrival_sec, departure_sec, stop_headsign)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const st of cleanStopTimes) {
        if (!validTripIds.has(st.trip_id)) continue;
        insStopTime.run(uid(st.trip_id), uid(st.stop_id), st.seq, st.arrSec, st.depSec, st.headsign);
      }

      // Insert fares (origin_id -> destination_id)
      const insFare = db.prepare(`
        INSERT OR IGNORE INTO fares (operator_id, origin_zone, dest_zone, price, currency)
        VALUES (?, ?, ?, ?, ?)
      `);
      let fareCount = 0;
      if (Number.isFinite(feed.flatFareOverride)) {
        const zoneIds = [...new Set(stops.map((s) => s.zone_id || s.stop_id).filter(Boolean))];
        for (const oz of zoneIds) {
          for (const dz of zoneIds) {
            insFare.run(opId, oz, dz, feed.flatFareOverride, 'JPY');
            fareCount++;
          }
        }
      } else {
        for (const fr of fareRules) {
          if (!fr.origin_id || !fr.destination_id || !fr.fare_id) continue;
          const fa = farePriceById.get(fr.fare_id);
          if (!fa) continue;
          insFare.run(opId, fr.origin_id, fr.destination_id, fa.price, fa.currency);
          fareCount++;
          if (fareCount > 80000) break; // guard against huge quadratic fare tables
        }
      }

      // Upsert operator metadata
      db.prepare(`
        INSERT OR REPLACE INTO operators
        (operator_id, region_id, area_id, name_ja, name_zh, name_en, color, url, phone, source_name, feed_start_date, feed_end_date, has_gtfs_rt, route_count, stop_count, trip_count, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        opId,
        feed.regionId,
        feed.areaId,
        feed.nameJa,
        feed.nameZh,
        feed.nameEn,
        feed.color,
        agency.agency_url || '',
        agency.agency_phone || '',
        feed.sourceName || '',
        minDate,
        maxDate,
        feed.hasGtfsRt ? 1 : 0,
        validRouteIds.size,
        stopCount,
        tripCount,
        new Date().toISOString()
      );

      return { routes: validRouteIds.size, stops: stopCount, trips: tripCount };
    }
  );

  const ms = Date.now() - t0;
  console.log(
    `[OK] ${opId.padEnd(16)} | ${feed.nameZh} | routes=${stats.routes} stops=${stats.stops} trips=${stats.trips} (${ms}ms)`
  );
  return { ok: true, id: opId, ...stats };
}

export async function ingestRegion(regionId = 'hokkaido', { force = false, only = null } = {}) {
  const plugin = getRegionPlugin(regionId);
  if (!plugin) {
    throw new Error(`Unknown region: ${regionId}`);
  }
  const db = getRegionDb(regionId);
  const staticFeeds = plugin.staticFeeds || [];
  const feeds = only ? staticFeeds.filter((f) => only.includes(f.id)) : staticFeeds;
  const results = [];
  for (const feed of feeds) {
    try {
      const normalizedFeed = feed.regionId ? feed : { ...feed, regionId };
      const r = await ingestOperator(normalizedFeed, { force, db });
      results.push(r);
    } catch (err) {
      console.error(`[ERR] ${feed.id} (${feed.nameZh}): ${err.message}`);
      results.push({ ok: false, id: feed.id, error: err.message });
    }
  }
  for (const ing of plugin.customIngesters || []) {
    if (only && !only.includes(ing.id)) continue;
    try {
      const r = await ing.run(db);
      results.push(r);
    } catch (err) {
      console.error(`[ERR] ${ing.id} (${ing.nameZh || ing.id}): ${err.message}`);
      results.push({ ok: false, id: ing.id, error: err.message });
    }
  }
  checkpointWal(db);
  return results;
}

export async function ingestAllRegions({ force = false } = {}) {
  const out = {};
  for (const plugin of getActiveRegionPlugins()) {
    out[plugin.id] = await ingestRegion(plugin.id, { force });
  }
  return out;
}

export async function ingestHokkaido({ force = false, only = null } = {}) {
  return ingestRegion('hokkaido', { force, only });
}

// Run when invoked directly via CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const force = process.argv.includes('--force');
  const allFlag = process.argv.includes('--all');
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.replace('--only=', '').split(',') : null;
  const regionArg = process.argv.find((a) => a.startsWith('--region='));
  const regionId = regionArg ? regionArg.replace('--region=', '') : 'hokkaido';

  if (allFlag) {
    console.log('Starting multi-region GTFS-JP ingestion...');
    const byRegion = await ingestAllRegions({ force });
    for (const [rid, results] of Object.entries(byRegion)) {
      const okCount = results.filter((r) => r.ok).length;
      console.log(`Finished [${rid}]: ${okCount}/${results.length} operators ingested successfully.`);
    }
  } else {
    console.log(`Starting ${regionId} GTFS-JP ingestion...`);
    const results = await ingestRegion(regionId, { force, only });
    const okCount = results.filter((r) => r.ok).length;
    console.log(`Finished [${regionId}]: ${okCount}/${results.length} operators ingested successfully.`);
  }
}
