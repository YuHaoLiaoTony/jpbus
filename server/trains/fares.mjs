import { parseResultCgiFares } from './parsers.mjs';
import { setBoundedMap } from '../cache.mjs';

const JR_RESULT_CGI = 'https://jrhokkaidonorikae.com/pc/cgi/result.cgi';
const USER_AGENT = 'Mozilla/5.0 (compatible; JPBus-Hokkaido/1.0)';
const FARE_CACHE_MAX = 3000;
const fareCache = new Map();


/**
 * Fetches official JR Hokkaido / Donan Isaribi fare between two stations (cached in memory + SQLite).
 */
export async function getOfficialTrainFare(db, fromNameJa, toNameJa, jst) {
  if (!fromNameJa || !toNameJa || fromNameJa === toNameJa) return null;
  const sortedPair = [fromNameJa, toNameJa].sort();
  const pairKey = `${sortedPair[0]}|${sortedPair[1]}`;

  const mem = fareCache.get(pairKey);
  if (mem && Date.now() - mem.ts < 24 * 3600 * 1000) {
    return mem.fare;
  }

  // Check SQLite cache (valid for 7 days)
  try {
    const row = db.prepare(`SELECT * FROM train_fares WHERE pair_key = ?`).get(pairKey);
    if (row && Date.now() - Date.parse(row.updated_at) < 7 * 24 * 3600 * 1000) {
      const fare = {
        distanceKm: row.distance_km,
        baseFare: row.base_fare,
        expressFee: row.express_fee,
        rapidReservedFee: row.rapid_reserved_fee,
        greenFee: row.green_fee,
      };
      setBoundedMap(fareCache, pairKey, { fare, ts: Date.now() }, FARE_CACHE_MAX);
      return fare;
    }
  } catch {
    // ignore cache read errors
  }

  const nowJst = new Date(Date.now() + 9 * 3600 * 1000);
  const year = jst?.dateStr ? jst.dateStr.slice(0, 4) : String(nowJst.getUTCFullYear());
  const month = jst?.dateStr ? jst.dateStr.slice(4, 6) : String(nowJst.getUTCMonth() + 1).padStart(2, '0');
  const day = jst?.dateStr ? jst.dateStr.slice(6, 8) : String(nowJst.getUTCDate()).padStart(2, '0');

  const queryFare = async (hour) => {
    const qs = new URLSearchParams({
      search_target: 'route',
      search_way: 'time',
      sum_target: '7',
      faretype: '2',
      jr: 'on',
      privately: 'on',
      dep_node: fromNameJa,
      arv_node: toNameJa,
      via_node01: '',
      via_node02: '',
      via_node03: '',
      year,
      month,
      day,
      hour: String(hour),
      minute: '00',
      search_type: 'departure',
      sort: 'time',
      max_route: '5',
      sprexprs: 'on',
      utrexprs: 'on',
      exprs: 'on',
      slputr: 'on',
      slpexprs: 'on',
      sprnozomi: 'on',
      transfer: 'normal',
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(`${JR_RESULT_CGI}?${qs.toString()}`, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT },
      });
      if (!res.ok) return null;
      return parseResultCgiFares(await res.text());
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const parsed = (await queryFare('10')) || (await queryFare('07'));
    if (!parsed) return null;

    setBoundedMap(fareCache, pairKey, { fare: parsed, ts: Date.now() }, FARE_CACHE_MAX);
    try {
      db.prepare(`
        INSERT OR REPLACE INTO train_fares
        (pair_key, from_name_ja, to_name_ja, distance_km, base_fare, express_fee, rapid_reserved_fee, green_fee, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        pairKey,
        sortedPair[0],
        sortedPair[1],
        parsed.distanceKm,
        parsed.baseFare,
        parsed.expressFee,
        parsed.rapidReservedFee,
        parsed.greenFee,
        new Date().toISOString()
      );
    } catch {
      // ignore cache write errors
    }
    return parsed;
  } catch {
    return null;
  }
}
