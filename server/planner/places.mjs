import { normalizeSearchText } from '../db.mjs';
import { haversineKm } from '../dynamics.mjs';
import { getRegion, getRegionPlugin } from '../../regions/registry.mjs';

const POI_CATEGORY_BADGE = {
  sightseeing: { label: '景點', color: '#0EA5E9' },
  food: { label: '美食', color: '#F97316' },
  shopping: { label: '百貨購物', color: '#EC4899' },
  supermarket: { label: '超市超商', color: '#16A34A' },
  onsen: { label: '溫泉', color: '#EF4444' },
  ski: { label: '滑雪', color: '#6366F1' },
  transport: { label: '交通', color: '#0284C7' },
};

// Map common Taiwanese traveler brand/category keywords to Japanese OSM Photon queries
const CHAIN_KEYWORD_JA_MAP = [
  [/7-?11|小七|seven/i, 'セブン-イレブン'],
  [/lawson|羅森/i, 'ローソン'],
  [/全家|family\s*mart/i, 'ファミリーマート'],
  [/seicomart|小蜜蜂/i, 'セイコーマート'],
  [/超商|便利商店/i, 'セイコーマート'],
  [/業務超市/i, '業務スーパー'],
  [/maxvalu/i, 'マックスバリュ'],
  [/松本清/i, 'マツモトキヨシ'],
  [/大國藥妝/i, 'ダイコクドラッグ'],
  [/藥妝|薬妝/i, 'ツルハドラッグ'],
  [/無印良品|muji/i, '無印良品'],
  [/uniqlo|優衣庫/i, 'ユニクロ'],
  [/星巴克|starbucks/i, 'スターバックス'],
  [/麥當勞|mcdonald/i, 'マクドナルド'],
  [/飯店|酒店|旅館/i, 'ホテル'],
];

export function buildPhotonQuery(qRaw) {
  let out = qRaw;
  let isChain = false;
  for (const [re, ja] of CHAIN_KEYWORD_JA_MAP) {
    if (re.test(out)) {
      out = out.replace(re, ja);
      isChain = true;
    }
  }
  return { photonQ: out, isChain };
}

/**
 * Unified place search combining curated regional POIs, Rail/Subway/Streetcar stations,
 * GTFS Bus/Tram stops, offline food places, and graceful OpenStreetMap Photon fallback.
 */
export async function searchPlaces(
  db,
  {
    regionId = 'hokkaido',
    q = '',
    category = '',
    lat = null,
    lon = null,
    limit = 18,
    allowExternal = true,
    sort = 'relevance',
  } = {}
) {
  const region = getRegionPlugin(regionId);
  const regionMeta = region?.meta || getRegion(regionId);
  const regionNameZh = regionMeta?.nameZh || regionId;
  const defaultAreaId = region?.areas?.find((a) => a.id !== 'all')?.id || 'all';
  const getRailOpNameZh = (opId) =>
    region?.railAdapter?.getOperatorNameZh ? region.railAdapter.getOperatorNameZh(opId) : opId;

  const qRaw = String(q || '').trim();
  const catFilter = String(category || '').trim();
  const qNorm = normalizeSearchText(qRaw);
  const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
  const hasRefCoords = Number.isFinite(lat) && Number.isFinite(lon);
  const sortByDistance = sort === 'distance' && hasRefCoords;
  const cosSq = hasRefCoords ? Math.cos((lat * Math.PI) / 180) ** 2 : 1;
  const results = [];
  const seenKeys = new Set();

  const pushUnique = (item) => {
    const key = `${item.kind}:${item.id}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push(item);
  };

  // 1. Curated regional POIs (fastest, highest relevance for landmarks/dept stores/supermarkets)
  {
    const conds = [`region_id = ?`];
    const params = [regionId];
    if (catFilter && catFilter !== 'all') {
      conds.push(`category = ?`);
      params.push(catFilter);
    }
    for (const tok of tokens) {
      conds.push(`search_norm LIKE ?`);
      params.push(`%${tok}%`);
    }
    let orderSql;
    if (sortByDistance) {
      orderSql = `((lat - ?) * (lat - ?) + (lon - ?) * (lon - ?) * ?) ASC, popularity DESC`;
      params.push(lat, lat, lon, lon, cosSq);
    } else {
      orderSql = qNorm
        ? `CASE WHEN lower(name_zh) LIKE ? OR lower(name_ja) LIKE ? THEN 0 ELSE 1 END, popularity DESC`
        : `popularity DESC`;
      if (qNorm) params.push(`${qNorm}%`, `${qNorm}%`);
    }
    params.push(catFilter && catFilter !== 'all' ? Math.max(limit, 30) : qNorm ? 12 : 14);

    const rows = db
      .prepare(
        `SELECT poi_id, area_id, category, name_ja, name_zh, name_en, tags_json, lat, lon, popularity
         FROM pois WHERE ${conds.join(' AND ')} ORDER BY ${orderSql} LIMIT ?`
      )
      .all(...params);

    for (const p of rows) {
      const cat = POI_CATEGORY_BADGE[p.category] || POI_CATEGORY_BADGE.sightseeing;
      let tags = [];
      try {
        tags = JSON.parse(p.tags_json || '[]');
      } catch {
        tags = [];
      }
      pushUnique({
        id: p.poi_id,
        kind: 'poi',
        category: p.category,
        nameZh: p.name_zh,
        nameJa: p.name_ja,
        nameEn: p.name_en,
        subtitle: tags.slice(0, 3).join(' · ') || `${regionNameZh}景點`,
        badge: cat.label,
        color: cat.color,
        lat: p.lat,
        lon: p.lon,
        areaId: p.area_id,
        score: (p.popularity || 60) + 30,
      });
    }
  }

  // 2. Rail / Subway / Streetcar stations (skip when filtering strictly by POI category)
  if ((!catFilter || catFilter === 'all') && (qNorm || results.length < limit)) {
    const conds = [`region_id = ?`];
    const params = [regionId];
    for (const tok of tokens) {
      conds.push(`search_norm LIKE ?`);
      params.push(`%${tok}%`);
    }
    let orderSql;
    if (sortByDistance) {
      orderSql = `((lat - ?) * (lat - ?) + (lon - ?) * (lon - ?) * ?) ASC, is_major DESC`;
      params.push(lat, lat, lon, lon, cosSq);
    } else {
      orderSql = qNorm
        ? `CASE WHEN lower(name_ja) = ? OR lower(name_zh) = ? OR lower(station_code) = ? THEN 0 ELSE 1 END, is_major DESC`
        : `is_major DESC`;
      if (qNorm) params.push(qNorm, qNorm, qNorm);
    }
    params.push(qNorm ? 10 : 8);

    const rows = db
      .prepare(
        `SELECT station_id, area_id, operator_id, name_ja, name_zh, name_en, station_code, line_color, lat, lon, is_major
         FROM train_stations WHERE ${conds.join(' AND ')} ORDER BY ${orderSql} LIMIT ?`
      )
      .all(...params);

    for (const s of rows) {
      const kind =
        s.operator_id.includes('subway')
          ? 'subway'
          : s.operator_id.includes('tram')
            ? 'tram'
            : 'train';
      pushUnique({
        id: s.station_id,
        kind,
        stationId: s.station_id,
        nameZh: s.name_zh,
        nameJa: s.name_ja,
        nameEn: s.name_en,
        subtitle: `${getRailOpNameZh(s.operator_id)}${s.station_code ? ` · ${s.station_code}` : ''}`,
        badge: kind === 'subway' ? '地下鐵' : kind === 'tram' ? '市電' : 'JR/鐵道',
        color: s.line_color || '#009944',
        lat: s.lat,
        lon: s.lon,
        areaId: s.area_id,
        score: (s.is_major || 50) + 18,
      });
    }
  }

  // 3. GTFS Bus & Tram stops (skip when filtering strictly by POI category)
  if ((!catFilter || catFilter === 'all') && (qNorm || (Number.isFinite(lat) && Number.isFinite(lon)))) {
    const conds = [`s.region_id = ?`];
    const params = [regionId];
    for (const tok of tokens) {
      conds.push(`s.search_norm LIKE ?`);
      params.push(`%${tok}%`);
    }
    if (!qNorm && Number.isFinite(lat) && Number.isFinite(lon)) {
      const dLat = 1.5 / 111;
      const dLon = 1.5 / (111 * Math.cos((lat * Math.PI) / 180));
      conds.push(`s.lat BETWEEN ? AND ? AND s.lon BETWEEN ? AND ?`);
      params.push(lat - dLat, lat + dLat, lon - dLon, lon + dLon);
    }
    let orderClause = '';
    if (sortByDistance) {
      orderClause = `ORDER BY ((s.lat - ?) * (s.lat - ?) + (s.lon - ?) * (s.lon - ?) * ?) ASC`;
      params.push(lat, lat, lon, lon, cosSq);
    }
    params.push(sortByDistance ? (qNorm ? 24 : 20) : qNorm ? 12 : 10);

    let rows = db
      .prepare(
        `SELECT s.stop_uid, s.operator_id, s.name_ja, s.name_zh, s.name_en, s.lat, s.lon,
                o.name_zh AS op_zh, o.area_id, o.color AS op_color
         FROM stops s
         JOIN operators o ON s.operator_id = o.operator_id
         WHERE ${conds.join(' AND ')}
         ${orderClause}
         LIMIT ?`
      )
      .all(...params);

    // Fallback for Japanese grid shorthand queries like "北5西17" (-> 北5条西17) or "北西17" (-> 北*西17 / 西*北17)
    if (rows.length === 0 && tokens.length === 1) {
      const tok = tokens[0];
      const fullGrid = tok.match(/^([北南])(\d+)([東西])(\d+)$/);
      const shortGrid = !fullGrid ? tok.match(/^([北南東西])([北南東西])(\d+)$/) : null;
      if (fullGrid || shortGrid) {
        const fbConds = [`s.region_id = ?`];
        const fbParams = [regionId];
        if (fullGrid) {
          fbConds.push(`s.search_norm LIKE ?`);
          fbParams.push(`%${fullGrid[1]}${fullGrid[2]}条${fullGrid[3]}${fullGrid[4]}%`);
        } else {
          const [, d1, d2, num] = shortGrid;
          fbConds.push(`((s.search_norm LIKE ? AND s.search_norm LIKE ?) OR (s.search_norm LIKE ? AND s.search_norm LIKE ?))`);
          fbParams.push(`%${d1}%`, `%${d2}${num}%`, `%${d2}%`, `%${d1}${num}%`);
        }
        let fbOrder = '';
        if (sortByDistance) {
          fbOrder = `ORDER BY ((s.lat - ?) * (s.lat - ?) + (s.lon - ?) * (s.lon - ?) * ?) ASC`;
          fbParams.push(lat, lat, lon, lon, cosSq);
        }
        fbParams.push(sortByDistance ? 24 : 16);
        rows = db
          .prepare(
            `SELECT s.stop_uid, s.operator_id, s.name_ja, s.name_zh, s.name_en, s.lat, s.lon,
                    o.name_zh AS op_zh, o.area_id, o.color AS op_color
             FROM stops s
             JOIN operators o ON s.operator_id = o.operator_id
             WHERE ${fbConds.join(' AND ')}
             ${fbOrder}
             LIMIT ?`
          )
          .all(...fbParams);
      }
    }

    // Deduplicate sibling platforms with identical name + operator in search dropdown
    // Cap nearby stops when browsing "all" without query in distance mode so stops don't crowd out POIs
    const maxStops = sortByDistance && !qNorm ? 5 : 12;
    const seenStopLabel = new Set();
    for (const s of rows) {
      if (seenStopLabel.size >= maxStops) break;
      const labelKey = `${s.operator_id}|${s.name_ja}`;
      if (seenStopLabel.has(labelKey)) continue;
      seenStopLabel.add(labelKey);
      const isTram = s.operator_id === 'hakodate_tram' || s.operator_id === 'sapporo_tram';
      pushUnique({
        id: s.stop_uid,
        kind: isTram ? 'tram' : 'bus',
        stopUid: s.stop_uid,
        nameZh: s.name_zh || s.name_ja,
        nameJa: s.name_ja,
        nameEn: s.name_en || '',
        subtitle: s.op_zh,
        badge: isTram ? '市電' : '公車站',
        color: s.op_color || '#2563EB',
        lat: s.lat,
        lon: s.lon,
        areaId: s.area_id,
        score: isTram ? 75 : 55,
      });
    }
  }

  // 3.5 Offline Regional Food / Restaurant Database (local SQLite, 100% offline)
  if (catFilter === 'food' || ((!catFilter || catFilter === 'all') && qNorm)) {
    const conds = [`region_id = ?`];
    const params = [regionId];
    for (const tok of tokens) {
      conds.push(`search_norm LIKE ?`);
      params.push(`%${tok}%`);
    }

    let orderSql;
    if (sortByDistance) {
      orderSql = `((lat - ?) * (lat - ?) + (lon - ?) * (lon - ?) * ?) ASC, popularity DESC`;
      params.push(lat, lat, lon, lon, cosSq);
    } else if (hasRefCoords) {
      if (qNorm) {
        orderSql = `CASE WHEN lower(name_zh) LIKE ? OR lower(name_ja) LIKE ? THEN 0 ELSE 1 END, popularity DESC, ((lat - ?) * (lat - ?) + (lon - ?) * (lon - ?) * ?) ASC`;
        params.push(`%${qNorm}%`, `%${qNorm}%`, lat, lat, lon, lon, cosSq);
      } else {
        // When browsing "美食" tab with an origin selected, favor nearby high-quality restaurants
        orderSql = `((lat - ?) * (lat - ?) + (lon - ?) * (lon - ?) * ?) ASC, popularity DESC`;
        params.push(lat, lat, lon, lon, cosSq);
      }
    } else {
      orderSql = qNorm
        ? `CASE WHEN lower(name_zh) LIKE ? OR lower(name_ja) LIKE ? THEN 0 ELSE 1 END, popularity DESC`
        : `popularity DESC`;
      if (qNorm) params.push(`%${qNorm}%`, `%${qNorm}%`);
    }

    const foodLimit = catFilter === 'food' ? Math.max(limit, 36) : Math.max(limit, 20);
    params.push(foodLimit);

    let foodRows = [];
    try {
      foodRows = db
        .prepare(
          `SELECT place_id, area_id, zone_id, zone_zh, amenity, cuisine, cuisine_zh,
                  name_ja, name_zh, name_en, address, opening_hours, lat, lon, popularity
           FROM food_places
           WHERE ${conds.join(' AND ')}
           ORDER BY ${orderSql}
           LIMIT ?`
        )
        .all(...params);
    } catch {
      foodRows = [];
    }

    const seenFoodSpot = new Set();
    for (const f of foodRows) {
      const spotKey = `${f.zone_id}|${f.name_ja}|${f.lat.toFixed(3)}|${f.lon.toFixed(3)}`;
      if (seenFoodSpot.has(spotKey)) continue;
      seenFoodSpot.add(spotKey);

      const subParts = [f.cuisine_zh || '美食', f.zone_zh || regionNameZh];
      if (f.address) {
        subParts.push(f.address);
      } else if (f.opening_hours && f.opening_hours.length <= 28) {
        subParts.push(f.opening_hours);
      }

      const exactNameBonus =
        qNorm &&
        (f.name_ja.toLowerCase().includes(qNorm) || f.name_zh.toLowerCase().includes(qNorm))
          ? 20
          : 0;

      pushUnique({
        id: f.place_id,
        kind: 'osm',
        category: 'food',
        nameZh: f.name_zh || f.name_ja,
        nameJa: f.name_ja,
        nameEn: f.name_en || '',
        subtitle: subParts.filter(Boolean).join(' · '),
        badge: f.cuisine_zh || '美食',
        color: '#F97316',
        lat: f.lat,
        lon: f.lon,
        areaId: f.area_id,
        score: (f.popularity || 40) + exactNameBonus,
      });
    }
  }

  // 4. Optional OpenStreetMap Photon lookup when local search found 0 matches
  //    OR when user specifically searches a convenience store/supermarket/drugstore/hotel chain
  const { photonQ, isChain } = buildPhotonQuery(qRaw);
  if (allowExternal && qRaw.length >= 2 && (results.length === 0 || (isChain && results.length < 6))) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        const bounds = regionMeta?.bounds || { minLat: 20, maxLat: 46, minLon: 122, maxLon: 154 };
        const bboxStr = `${bounds.minLon},${bounds.minLat},${bounds.maxLon},${bounds.maxLat}`;
        const biasLat = Number.isFinite(lat) ? lat : regionMeta?.center?.[0];
        const biasLon = Number.isFinite(lon) ? lon : regionMeta?.center?.[1];
        const biasQs =
          Number.isFinite(biasLat) && Number.isFinite(biasLon)
            ? `&lat=${biasLat}&lon=${biasLon}`
            : '';
        const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(photonQ)}&bbox=${bboxStr}&limit=6${biasQs}`;
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { 'User-Agent': 'JPBus/1.0' },
        });
        if (res.ok) {
          const data = await res.json();
          for (const f of data?.features || []) {
            const [fLon, fLat] = f.geometry?.coordinates || [];
            const props = f.properties || {};
            if (!Number.isFinite(fLat) || !Number.isFinite(fLon) || !props.name) continue;
            const city = props.city || props.county || props.state || regionNameZh;
            const osmVal = String(props.osm_value || '');
            const badge =
              osmVal === 'convenience'
                ? '超商'
                : osmVal === 'supermarket'
                  ? '超市'
                  : osmVal === 'hotel'
                    ? '飯店'
                    : osmVal === 'department_store' || osmVal === 'mall'
                      ? '百貨'
                      : 'OSM地標';
            const color =
              osmVal === 'convenience' || osmVal === 'supermarket'
                ? '#16A34A'
                : osmVal === 'hotel'
                  ? '#7C3AED'
                  : '#64748B';
            pushUnique({
              id: `osm:${props.osm_type || 'N'}${props.osm_id || `${fLat.toFixed(4)}_${fLon.toFixed(4)}`}`,
              kind: 'osm',
              nameZh: props.name,
              nameJa: props.name,
              nameEn: '',
              subtitle: `${city}${props.street ? ` · ${props.street}` : ''}（OpenStreetMap）`,
              badge,
              color,
              lat: fLat,
              lon: fLon,
              areaId: defaultAreaId,
              score: 42,
            });
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Silently ignore external timeout/failure
    }
  }

  if (hasRefCoords) {
    for (const item of results) {
      if (Number.isFinite(item.lat) && Number.isFinite(item.lon)) {
        item.distanceKm = Math.round(haversineKm(lat, lon, item.lat, item.lon) * 1000) / 1000;
      }
    }
  }
  if (sortByDistance) {
    results.sort((a, b) => {
      const da = typeof a.distanceKm === 'number' ? a.distanceKm : Number.POSITIVE_INFINITY;
      const db = typeof b.distanceKm === 'number' ? b.distanceKm : Number.POSITIVE_INFINITY;
      if (da !== db) return da - db;
      return b.score - a.score;
    });
  } else {
    results.sort((a, b) => b.score - a.score);
  }
  return results.slice(0, limit).map(({ score, ...rest }) => rest);
}
