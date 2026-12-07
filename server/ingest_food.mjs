import fs from 'node:fs';
import path from 'node:path';
import { getDb, DATA_DIR, normalizeSearchText } from './db.mjs';

const CACHE_DIR = path.join(DATA_DIR, 'cache');

export const HOKKAIDO_FOOD_ZONES = [
  {
    id: 'sapporo',
    areaId: 'do-o',
    zoneZh: '札幌',
    aliases: '札幌 札幌市 sapporo',
    // [south, west, north, east]
    bbox: [42.90, 141.15, 43.17, 141.52],
  },
  {
    id: 'otaru_niseko',
    areaId: 'do-o',
    zoneZh: '小樽・二世谷',
    aliases: '小樽 余市 二世谷 新雪谷 otaru yoichi niseko',
    bbox: [42.75, 140.55, 43.26, 141.14],
  },
  {
    id: 'chitose_noboribetsu',
    areaId: 'do-o',
    zoneZh: '千歲・登別・洞爺',
    aliases: '千歲 新千歲 北廣島 支笏湖 登別 洞爺湖 室蘭 苫小牧 chitose noboribetsu toyako',
    bbox: [42.30, 140.70, 42.99, 141.75],
    excludeBboxes: [
      [42.90, 141.15, 43.17, 141.52], // sapporo
      [42.75, 140.55, 43.26, 141.14], // otaru_niseko
    ],
  },
  {
    id: 'hakodate',
    areaId: 'do-nan',
    zoneZh: '函館',
    aliases: '函館 大沼 湯之川 五稜郭 hakodate onuma',
    bbox: [41.70, 140.55, 42.06, 140.90],
  },
  {
    id: 'asahikawa',
    areaId: 'do-hoku',
    zoneZh: '旭川',
    aliases: '旭川 旭山 層雲峽 asahikawa',
    bbox: [43.65, 142.20, 43.88, 143.02],
  },
  {
    id: 'furano_biei',
    areaId: 'do-hoku',
    zoneZh: '富良野・美瑛',
    aliases: '富良野 美瑛 青池 星野 furano biei tomamu',
    bbox: [43.02, 142.25, 43.64, 142.75],
  },
  {
    id: 'obihiro',
    areaId: 'do-to',
    zoneZh: '帶廣・十勝',
    aliases: '帶廣 十勝 音更 obihiro tokachi',
    bbox: [42.72, 142.95, 43.06, 143.45],
  },
  {
    id: 'kushiro_akan',
    areaId: 'do-to',
    zoneZh: '釧路・阿寒',
    aliases: '釧路 阿寒湖 摩周 弟子屈 kushiro akan mashu',
    bbox: [42.92, 144.00, 43.62, 144.62],
  },
  {
    id: 'abashiri_shiretoko',
    areaId: 'do-to',
    zoneZh: '網走・知床',
    aliases: '網走 知床 宇登呂 斜里 北見 abashiri shiretoko kitami',
    bbox: [43.75, 143.80, 44.15, 145.15],
  },
  {
    id: 'wakkanai',
    areaId: 'do-hoku',
    zoneZh: '稚內',
    aliases: '稚內 宗谷 wakkanai',
    bbox: [45.28, 141.55, 45.54, 142.05],
  },
];

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
];

const CUISINE_RULES = [
  {
    cuisineZh: '湯咖哩',
    keywords: '湯咖哩 咖哩 スープカレー soup curry',
    cuisineRe: /soup_?curry/i,
    nameRe: /スープカレー|soup\s*curry|suage|garaku|奥芝商店|ピカンティ|picante|マジックスパイス|ラマイ|ramai|ドミニカ|サムライ|samurai.*curry/i,
  },
  {
    cuisineZh: '成吉思汗',
    keywords: '成吉思汗 烤羊肉 羊肉 ジンギスカン jingisukan lamb',
    cuisineRe: /jingisukan|genghis|lamb/i,
    nameRe: /ジンギスカン|成吉思汗|だるま.*羊肉|松尾ジンギスカン|サッポロビール園|羊肉/i,
  },
  {
    cuisineZh: '炸豬排',
    keywords: '炸豬排 豬排 豬排飯 とんかつ トンカツ 豚かつ カツ丼 tonkatsu katsu',
    cuisineRe: /tonkatsu|katsu/i,
    nameRe: /とんかつ|トンカツ|豚かつ|豚カツ|かつ徳|玉藤|かつや|和幸|まい泉|さぼてん|檍|カツ丼|かつ丼/i,
  },
  {
    cuisineZh: '拉麵',
    keywords: '拉麵 沾麵 味噌拉麵 鹽味拉麵 醬油拉麵 ラーメン らーめん 拉麺 麺 ramen',
    cuisineRe: /ramen|noodle/i,
    nameRe: /ラーメン|らーめん|らぁめん|らぁ麺|拉麺|拉麵|麺屋|麺処|製麺|一幻|信玄|彩未|すみれ|けやき|山頭火|梅光軒|青葉|純連|てつや|一蘭|一風堂|山岡家|つけ麺|油そば|まぜそば/i,
  },
  {
    cuisineZh: '豚丼',
    keywords: '豚丼 豬肉丼 帶廣豚丼 butadon',
    cuisineRe: /butadon/i,
    nameRe: /豚丼|ぶた丼|ぱんちょう|ぶたはげ|いっぴん|とん田/i,
  },
  {
    cuisineZh: '壽司',
    keywords: '壽司 迴轉壽司 握壽司 寿司 すし 鮨 sushi',
    cuisineRe: /sushi/i,
    nameRe: /寿司|すし|鮨|壽司|トリトン|花まる|なごやか亭|スシロー|くら寿司|はま寿司|魚べい|政寿司/i,
  },
  {
    cuisineZh: '海鮮',
    keywords: '海鮮 海鮮丼 螃蟹 帝王蟹 海膽 鮭魚卵 刺身 漁市場 seafood kaisendon crab',
    cuisineRe: /seafood|fish|crab|oyster|unagi/i,
    nameRe: /海鮮|海鮮丼|かに|カニ|蟹|うに|ウニ|雲丹|いくら|刺身|魚河岸|市場食堂|どんぶり茶屋|きくよ食堂|滝波食堂|はちきょう|うなぎ|鰻/i,
  },
  {
    cuisineZh: '燒肉',
    keywords: '燒肉 烤肉 和牛燒肉 內臟 焼肉 ホルモン yakiniku bbq',
    cuisineRe: /yakiniku|bbq|barbecue|korean/i,
    nameRe: /焼肉|焼き肉|ホルモン|牛角|叙々苑|徳寿|平和園|金花郎|炭火焼|カルビ|韓国料理/i,
  },
  {
    cuisineZh: '咖哩',
    keywords: '咖哩 咖哩飯 印度咖哩 カレー curry',
    cuisineRe: /curry|indian|nepalese/i,
    nameRe: /カレー|curry|ココイチ|coco壱|インデアン|ナン|インド料理|ネパール/i,
  },
  {
    cuisineZh: '蕎麥麵',
    keywords: '蕎麥麵 そば 蕎麦 soba',
    cuisineRe: /soba/i,
    nameRe: /そば|蕎麦|ソバ/i,
  },
  {
    cuisineZh: '烏龍麵',
    keywords: '烏龍麵 うどん udon',
    cuisineRe: /udon/i,
    nameRe: /うどん|饂飩|丸亀製麺|はなまる/i,
  },
  {
    cuisineZh: '天婦羅',
    keywords: '天婦羅 天丼 炸蝦 天ぷら てんぷら tempura',
    cuisineRe: /tempura/i,
    nameRe: /天ぷら|てんぷら|天麩羅|天丼|てんや/i,
  },
  {
    cuisineZh: '牛排',
    keywords: '牛排 漢堡排 鐵板燒 ステーキ ハンバーグ steak teppanyaki',
    cuisineRe: /steak|grill|teppanyaki|beef/i,
    nameRe: /ステーキ|ハンバーグ|びっくりドンキー|鉄板焼|ビフテキ|ローストビーフ|steak/i,
  },
  {
    cuisineZh: '漢堡',
    keywords: '漢堡 速食 炸雞 ハンバーガー burger',
    cuisineRe: /burger|chicken|fried_chicken|sandwich|hotdog/i,
    nameRe: /バーガー|burger|ラッキーピエロ|モス|マクドナルド|ケンタッキー|サブウェイ|ザンギ|唐揚げ|からあげ/i,
  },
  {
    cuisineZh: '居酒屋',
    keywords: '居酒屋 串燒 燒鳥 爐端燒 酒吧 焼き鳥 炉端 izakaya yakitori bar',
    cuisineRe: /izakaya|yakitori|kushiyaki|oden|okonomiyaki|takoyaki|shabu|sukiyaki/i,
    nameRe: /居酒屋|やきとり|焼鳥|焼き鳥|串鳥|串カツ|鳥貴族|炉端|ろばた|おでん|もつ鍋|しゃぶしゃぶ|すき焼き|お好み焼|たこ焼|大衆酒場|酒場|ダイニングバー/i,
  },
  {
    cuisineZh: '中華料理',
    keywords: '中華 中華料理 餃子 煎餃 小籠包 炒飯 台灣料理 麻婆豆腐 chinese gyoza',
    cuisineRe: /chinese|taiwanese|dumpling|gyoza|dim_sum/i,
    nameRe: /中華|餃子|ギョーザ|ぎょうざ|王将|みよしの|小籠包|飲茶|点心|炒飯|台湾料理|四川|北京|上海|広東|飯店/i,
  },
  {
    cuisineZh: '義式',
    keywords: '義式 義大利麵 披薩 義式料理 イタリアン パスタ ピザ italian pasta pizza',
    cuisineRe: /italian|pizza|pasta|french|western|spanish/i,
    nameRe: /イタリアン|パスタ|ピザ|ピッツァ|サイゼリヤ|フレンチ|ビストロ|洋食|オムライス|ドリア|pizza|pasta|trattoria|bistro/i,
  },
  {
    cuisineZh: '甜點',
    keywords: '甜點 冰淇淋 霜淇淋 聖代 蛋糕 布丁 和菓子 パフェ ジェラート ソフトクリーム スイーツ 菓子 dessert ice cream',
    cuisineRe: /ice_cream|dessert|cake|pastry|crepe|donut|wagashi|sweets/i,
    nameRe: /スイーツ|パフェ|ジェラート|ソフトクリーム|アイスクリーム|ケーキ|パティスリー|菓子|六花亭|ルタオ|LeTAO|きのとや|北菓楼|柳月|白い恋人|ミスタードーナツ|クレープ|タルト|プリン|大福|餅|団子|和菓子|ショコラ|gelato|parfait|patisserie|sweets/i,
  },
  {
    cuisineZh: '麵包',
    keywords: '麵包 麵包店 烘焙 吐司 可頌 ベーカリー パン bakery',
    cuisineRe: /bakery|bread|bagel/i,
    nameRe: /ベーカリー|パン屋|ブランジェリー|bakery|boulangerie|どんぐり.*パン|ペンギンベーカリー|乃が美/i,
  },
  {
    cuisineZh: '咖啡',
    keywords: '咖啡 咖啡廳 喫茶店 下午茶 早午餐 カフェ 珈琲 cafe coffee',
    cuisineRe: /coffee|cafe|tea|breakfast|pancake/i,
    nameRe: /カフェ|珈琲|コーヒー|喫茶|スターバックス|starbucks|ドトール|タリーズ|コメダ|森彦|宮越屋|可否茶館|cafe|coffee|roast|tea\s*house/i,
  },
  {
    cuisineZh: '定食',
    keywords: '定食 食堂 丼飯 日式料理 和食 牛丼 親子丼 家庭料理 japanese',
    cuisineRe: /japanese|regional|donburi|bento|set_meal|teishoku/i,
    nameRe: /食堂|定食|和食|日本料理|割烹|料亭|郷土料理|吉野家|すき家|松屋|なか卯|やよい軒|大戸屋|丼|飯/i,
  },
];

const CHAIN_PENALTY_RE =
  /マクドナルド|mcdonald|スターバックス|starbucks|ドトール|doutor|タリーズ|tully|吉野家|すき家|松屋|ケンタッキー|kfc|モスバーガー|mos burger|サブウェイ|subway|サイゼリヤ|ガスト|ココス|ロイヤルホスト|ミスタードーナツ|サーティワン/i;

export function classifyFoodVenue(tags = {}) {
  const amenity = String(tags.amenity || tags.shop || 'restaurant');
  const cuisineRaw = String(tags.cuisine || '');
  const nameJa = String(tags['name:ja'] || tags.name || '').trim();
  const nameZh = String(tags['name:zh-Hant'] || tags['name:zh'] || nameJa).trim();
  const nameEn = String(tags['name:en'] || '').trim();
  const combinedName = `${nameJa} ${nameZh} ${nameEn}`;

  let matched = null;
  for (const rule of CUISINE_RULES) {
    if ((cuisineRaw && rule.cuisineRe.test(cuisineRaw)) || rule.nameRe.test(combinedName)) {
      matched = rule;
      break;
    }
  }

  if (!matched) {
    if (amenity === 'cafe') {
      matched = CUISINE_RULES.find((r) => r.cuisineZh === '咖啡');
    } else if (amenity === 'bar' || amenity === 'pub' || amenity === 'izakaya') {
      matched = CUISINE_RULES.find((r) => r.cuisineZh === '居酒屋');
    } else if (amenity === 'ice_cream' || amenity === 'pastry' || amenity === 'confectionery') {
      matched = CUISINE_RULES.find((r) => r.cuisineZh === '甜點');
    } else if (amenity === 'bakery') {
      matched = CUISINE_RULES.find((r) => r.cuisineZh === '麵包');
    } else if (amenity === 'fast_food') {
      matched = CUISINE_RULES.find((r) => r.cuisineZh === '漢堡');
    }
  }

  const cuisineZh = matched ? matched.cuisineZh : '美食';
  const extraKeywords = matched ? matched.keywords : '美食 餐廳 料理 restaurant';

  // Popularity heuristic (40..62) so curated POIs (85..99) stay top in relevance mode,
  // while well-tagged local restaurants rank above bare unnamed-cuisine chains.
  let popularity = 40;
  if (matched) popularity += 6;
  if (tags.opening_hours) popularity += 4;
  if (tags.website || tags['contact:website']) popularity += 4;
  if (nameEn) popularity += 3;
  if (tags['name:zh'] || tags['name:zh-Hant']) popularity += 4;
  if (tags.wikidata || tags.wikipedia) popularity += 5;
  if (amenity === 'restaurant') popularity += 2;
  if (CHAIN_PENALTY_RE.test(combinedName)) popularity -= 6;

  const addrParts = [
    tags['addr:city'],
    tags['addr:suburb'] || tags['addr:quarter'],
    tags['addr:neighbourhood'],
    tags['addr:street'],
  ].filter(Boolean);

  return {
    amenity,
    cuisine: cuisineRaw,
    cuisineZh,
    extraKeywords,
    nameJa,
    nameZh: nameZh || nameJa,
    nameEn,
    address: addrParts.join(' '),
    openingHours: String(tags.opening_hours || '').trim(),
    popularity,
  };
}

function buildOverpassQuery(bbox) {
  const [s, w, n, e] = bbox;
  const box = `${s},${w},${n},${e}`;
  return `[out:json][timeout:60];
(
  node["amenity"~"^(restaurant|fast_food|cafe|bar|pub|izakaya|ice_cream|food_court)$"]["name"](${box});
  way["amenity"~"^(restaurant|fast_food|cafe|bar|pub|izakaya|ice_cream|food_court)$"]["name"](${box});
  node["shop"~"^(bakery|pastry|confectionery)$"]["name"](${box});
  way["shop"~"^(bakery|pastry|confectionery)$"]["name"](${box});
);
out center tags;`;
}

async function fetchZoneElements(zone, { force = false } = {}) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cachePath = path.join(CACHE_DIR, `osm_food_${zone.id}.json`);

  if (!force && fs.existsSync(cachePath)) {
    const stat = fs.statSync(cachePath);
    if (stat.size > 100) {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      console.log(`  [cache] ${zone.id} (${zone.zoneZh}): ${cached.length} raw elements`);
      return cached;
    }
  }

  const query = buildOverpassQuery(zone.bbox);
  let lastErr = null;

  for (let attempt = 0; attempt < OVERPASS_ENDPOINTS.length; attempt++) {
    const endpoint = OVERPASS_ENDPOINTS[attempt];
    try {
      console.log(`  [fetch] ${zone.id} (${zone.zoneZh}) via ${new URL(endpoint).hostname}...`);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 75000);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': 'JPBus-Hokkaido-FoodIngest/1.0',
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
        const json = await res.json();
        const elements = Array.isArray(json.elements) ? json.elements : [];
        fs.writeFileSync(cachePath, JSON.stringify(elements));
        console.log(`  [saved] ${zone.id}: ${elements.length} raw elements`);
        return elements;
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastErr = err;
      console.warn(`  [warn] ${zone.id} failed on ${endpoint}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 2500));
    }
  }

  throw lastErr || new Error(`Failed to fetch Overpass data for ${zone.id}`);
}

export function importFoodElementsIntoDb(db, zone, elements) {
  const now = new Date().toISOString();
  const ins = db.prepare(`
    INSERT OR REPLACE INTO food_places
    (place_id, region_id, area_id, zone_id, zone_zh, amenity, cuisine, cuisine_zh,
     name_ja, name_zh, name_en, address, opening_hours, lat, lon, popularity, search_norm, updated_at)
    VALUES (?, 'hokkaido', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let count = 0;
  db.exec('BEGIN TRANSACTION');
  try {
    for (const el of elements) {
      const tags = el.tags || {};
      const lat = el.type === 'node' ? el.lat : el.center?.lat;
      const lon = el.type === 'node' ? el.lon : el.center?.lon;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (
        zone.excludeBboxes?.some(
          ([s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e
        )
      ) {
        continue;
      }
      if (!tags.name || String(tags.name).trim().length === 0) continue;

      const info = classifyFoodVenue(tags);
      if (!info.nameJa) continue;

      const placeId = `osm:${el.type}/${el.id}`;
      const searchNorm = normalizeSearchText(
        info.nameZh,
        info.nameJa,
        info.nameEn,
        info.cuisineZh,
        info.cuisine,
        info.extraKeywords,
        zone.zoneZh,
        zone.aliases,
        info.address
      );

      ins.run(
        placeId,
        zone.areaId,
        zone.id,
        zone.zoneZh,
        info.amenity,
        info.cuisine,
        info.cuisineZh,
        info.nameJa,
        info.nameZh,
        info.nameEn,
        info.address,
        info.openingHours,
        lat,
        lon,
        info.popularity,
        searchNorm,
        now
      );
      count++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return count;
}

export async function ingestHokkaidoFood({ zoneIds = null, force = false } = {}) {
  const db = getDb();
  const targetZones = zoneIds?.length
    ? HOKKAIDO_FOOD_ZONES.filter((z) => zoneIds.includes(z.id))
    : HOKKAIDO_FOOD_ZONES;

  const summary = [];
  for (let i = 0; i < targetZones.length; i++) {
    const zone = targetZones[i];
    try {
      const elements = await fetchZoneElements(zone, { force });
      const inserted = importFoodElementsIntoDb(db, zone, elements);
      summary.push({ zone: zone.id, zoneZh: zone.zoneZh, count: inserted, ok: true });
      console.log(`✓ [${i + 1}/${targetZones.length}] ${zone.zoneZh} (${zone.id}): ${inserted} 家美食已寫入 SQLite`);
    } catch (err) {
      summary.push({ zone: zone.id, zoneZh: zone.zoneZh, count: 0, ok: false, error: err.message });
      console.error(`✗ [${i + 1}/${targetZones.length}] ${zone.zoneZh} (${zone.id}) 失敗: ${err.message}`);
    }
    // Polite pacing between Overpass requests if we actually hit the network
    if (i < targetZones.length - 1) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM food_places WHERE region_id = 'hokkaido'`)
    .get();
  console.log(`\n=== 北海道離線美食庫匯入完成：共 ${totalRow.cnt} 筆 ===`);
  return { total: totalRow.cnt, summary };
}

// CLI execution
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const zoneIds = args.filter((a) => !a.startsWith('--'));
  ingestHokkaidoFood({ zoneIds: zoneIds.length ? zoneIds : null, force }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
