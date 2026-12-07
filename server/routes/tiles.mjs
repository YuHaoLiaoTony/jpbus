import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../db.mjs';
import { setBoundedMap } from '../cache.mjs';

const TILE_CACHE_DIR = path.join(DATA_DIR, 'tile_cache');
const TILE_TTL_MS = 7 * 24 * 3600 * 1000; // 7 days
const TILE_MEM_LIMIT = 600;
const tileMemCache = new Map(); // key -> { buf, contentType }
const tileInflight = new Map(); // key -> Promise<{ buf, contentType }>

const TILE_UPSTREAMS = {
  osm: {
    ext: 'png',
    contentType: 'image/png',
    url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
  },
  gsi_pale: {
    ext: 'png',
    contentType: 'image/png',
    url: (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/pale/${z}/${x}/${y}.png`,
  },
  gsi_std: {
    ext: 'png',
    contentType: 'image/png',
    url: (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/std/${z}/${x}/${y}.png`,
  },
  gsi_photo: {
    ext: 'jpg',
    contentType: 'image/jpeg',
    url: (z, x, y) => `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`,
  },
};

export function createTilesRouter() {
  const router = Router();

  // Fast same-origin HTTP/2 map tile proxy with 2-tier RAM + Disk cache (7-day browser & server TTL)
  router.get('/:style/:z/:x/:yFile', async (req, res) => {
    const { style, z: zStr, x: xStr, yFile } = req.params;
    const upstream = TILE_UPSTREAMS[style];
    const yMatch = String(yFile || '').match(/^(\d+)\.(png|jpg)$/);
    if (!upstream || !/^\d+$/.test(zStr) || !/^\d+$/.test(xStr) || !yMatch) {
      return res.status(400).end();
    }
    const z = Number(zStr);
    const x = Number(xStr);
    const y = Number(yMatch[1]);
    const maxTile = (1 << z) - 1;
    if (z < 4 || z > 18 || x < 0 || y < 0 || x > maxTile || y > maxTile) {
      return res.status(400).end();
    }

    const key = `${style}/${z}/${x}/${y}`;
    const sendBuf = (buf, contentType) => {
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      res.end(buf);
    };

    // Tier 1: Hot in-memory bounded cache (~0.1ms)
    const memHit = tileMemCache.get(key);
    if (memHit) {
      return sendBuf(memHit.buf, memHit.contentType);
    }

    // Tier 2: Local disk cache (~1ms)
    const diskPath = path.join(TILE_CACHE_DIR, style, String(z), `${x}_${y}.${upstream.ext}`);
    try {
      const stat = await fs.promises.stat(diskPath);
      if (Date.now() - stat.mtimeMs < TILE_TTL_MS && stat.size > 100) {
        const buf = await fs.promises.readFile(diskPath);
        setBoundedMap(tileMemCache, key, { buf, contentType: upstream.contentType }, TILE_MEM_LIMIT);
        return sendBuf(buf, upstream.contentType);
      }
    } catch {
      // cache miss
    }

    // Tier 3: Deduplicated upstream fetch
    let task = tileInflight.get(key);
    if (!task) {
      task = (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const upRes = await fetch(upstream.url(z, x, y), {
            signal: controller.signal,
            headers: { 'User-Agent': 'JPBus-Hokkaido/1.0 (+https://jpbus.ai.mdevs.uk)' },
          });
          if (!upRes.ok) return null;
          const buf = Buffer.from(await upRes.arrayBuffer());
          const contentType = upRes.headers.get('content-type') || upstream.contentType;
          setBoundedMap(tileMemCache, key, { buf, contentType }, TILE_MEM_LIMIT);
          fs.promises
            .mkdir(path.dirname(diskPath), { recursive: true })
            .then(() => fs.promises.writeFile(diskPath, buf))
            .catch(() => {});
          return { buf, contentType };
        } finally {
          clearTimeout(timer);
        }
      })();
      tileInflight.set(key, task);
      task.finally(() => tileInflight.delete(key));
    }

    try {
      const fetched = await task;
      if (!fetched) return res.status(404).end();
      return sendBuf(fetched.buf, fetched.contentType);
    } catch {
      return res.status(502).end();
    }
  });

  return router;
}
