import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRateLimiter } from '../server/rate_limit.mjs';
import { computeNextWeeklyJstRun, startWeeklyRefreshScheduler } from '../server/scheduler.mjs';
import { createApp } from '../server/index.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeMockReqRes(ip = '203.0.113.5') {
  const headers = {};
  const res = {
    statusCode: 200,
    body: null,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    getHeader(name) {
      return headers[name.toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    headers,
  };
  const req = { ip, socket: { remoteAddress: ip } };
  return { req, res };
}

test('createRateLimiter enforces max requests, returns 429 + Retry-After, and resets after window', () => {
  let now = 1_700_000_000_000;
  const limiter = createRateLimiter({
    windowMs: 60_000,
    max: 3,
    keyPrefix: 'test-rl',
    nowFn: () => now,
  });

  // First 3 requests succeed with accurate headers
  for (let i = 1; i <= 3; i += 1) {
    const { req, res } = makeMockReqRes('198.51.100.10');
    let nextCalled = false;
    limiter(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true, `Request #${i} should pass`);
    assert.equal(res.statusCode, 200);
    assert.equal(res.getHeader('x-ratelimit-limit'), '3');
    assert.equal(res.getHeader('x-ratelimit-remaining'), String(3 - i));
    assert.equal(res.getHeader('x-ratelimit-reset'), String(Math.ceil((now + 60_000) / 1000)));
  }

  // 4th request within window must return 429 + Retry-After + localized JSON error
  now += 15_000; // 45s remaining in window
  {
    const { req, res } = makeMockReqRes('198.51.100.10');
    let nextCalled = false;
    limiter(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false, 'Request #4 must be blocked');
    assert.equal(res.statusCode, 429);
    assert.equal(res.getHeader('retry-after'), '45');
    assert.equal(res.getHeader('x-ratelimit-remaining'), '0');
    assert.deepEqual(res.body, {
      ok: false,
      error: '請求過於頻繁，請稍後再試',
      retryAfterSec: 45,
    });
  }

  // Different IP is unaffected
  {
    const { req, res } = makeMockReqRes('198.51.100.20');
    let nextCalled = false;
    limiter(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(res.getHeader('x-ratelimit-remaining'), '2');
  }

  // Once window expires, original IP resets cleanly
  now += 45_000; // now === resetAt
  {
    const { req, res } = makeMockReqRes('198.51.100.10');
    let nextCalled = false;
    limiter(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true, 'Request after window expiry must succeed');
    assert.equal(res.statusCode, 200);
    assert.equal(res.getHeader('x-ratelimit-remaining'), '2');
  }
});

test('createRateLimiter caps tracked IPs to prevent memory exhaustion under random IP flood', () => {
  const limiter = createRateLimiter({
    windowMs: 60_000,
    max: 10,
    keyPrefix: 'flood',
  });

  // Flood 5,250 distinct IPs — default cap is 5,000
  for (let i = 0; i < 5250; i += 1) {
    const ip = `10.${Math.floor(i / 65536) % 256}.${Math.floor(i / 256) % 256}.${i % 256}`;
    const { req, res } = makeMockReqRes(ip);
    limiter(req, res, () => {});
  }

  assert.equal(
    limiter.getTrackedCount(),
    5000,
    'Bounded rate limiter must strictly cap tracked IPs at 5,000'
  );
});

test('computeNextWeeklyJstRun accurately computes next Monday 03:30 JST across all cases', () => {
  // 1. Weekday: Wednesday 2026-04-15 12:00 JST = 2026-04-15T03:00:00Z
  // Next Monday 2026-04-20 03:30 JST = 2026-04-19T18:30:00.000Z
  const wedMs = Date.parse('2026-04-15T03:00:00.000Z');
  assert.equal(
    new Date(computeNextWeeklyJstRun(wedMs)).toISOString(),
    '2026-04-19T18:30:00.000Z'
  );

  // 2. Monday before 03:30 JST: Monday 2026-04-20 02:15 JST = 2026-04-19T17:15:00Z
  // Same Monday 03:30 JST = 2026-04-19T18:30:00.000Z
  const monBeforeMs = Date.parse('2026-04-19T17:15:00.000Z');
  assert.equal(
    new Date(computeNextWeeklyJstRun(monBeforeMs)).toISOString(),
    '2026-04-19T18:30:00.000Z'
  );

  // 3. Monday exact 03:30 JST -> rolls forward to next Monday 2026-04-27 03:30 JST
  const monExactMs = Date.parse('2026-04-19T18:30:00.000Z');
  assert.equal(
    new Date(computeNextWeeklyJstRun(monExactMs)).toISOString(),
    '2026-04-26T18:30:00.000Z'
  );

  // 4. Monday after 03:30 JST: Monday 2026-04-20 09:00 JST = 2026-04-20T00:00:00Z
  // Next Monday 2026-04-27 03:30 JST = 2026-04-26T18:30:00.000Z
  const monAfterMs = Date.parse('2026-04-20T00:00:00.000Z');
  assert.equal(
    new Date(computeNextWeeklyJstRun(monAfterMs)).toISOString(),
    '2026-04-26T18:30:00.000Z'
  );

  // 5. Sunday late night JST: Sunday 2026-04-19 23:45 JST = 2026-04-19T14:45:00Z
  const sunLateMs = Date.parse('2026-04-19T14:45:00.000Z');
  assert.equal(
    new Date(computeNextWeeklyJstRun(sunLateMs)).toISOString(),
    '2026-04-19T18:30:00.000Z'
  );
});

test('startWeeklyRefreshScheduler tracks status and stops cleanly', () => {
  const disabled = startWeeklyRefreshScheduler({
    runRefresh: async () => ({ ok: true }),
    enabled: false,
  });
  const s0 = disabled.getStatus();
  assert.equal(s0.enabled, false);
  assert.equal(s0.schedule, 'Mon 03:30 JST');
  assert.equal(s0.nextRunAt, null);
  assert.equal(s0.lastRunAt, null);
  assert.equal(s0.lastStatus, null);

  const active = startWeeklyRefreshScheduler({
    runRefresh: async () => ({ ok: true }),
    enabled: true,
  });
  try {
    const s1 = active.getStatus();
    assert.equal(s1.enabled, true);
    assert.ok(typeof s1.nextRunAt === 'string' && !Number.isNaN(Date.parse(s1.nextRunAt)));
    assert.ok(Date.parse(s1.nextRunAt) > Date.now());
  } finally {
    active.stop();
  }
  const s2 = active.getStatus();
  assert.equal(s2.enabled, false);
  assert.equal(s2.nextRunAt, null);
});

test('GET /api/health exposes scheduler status and rate-limited endpoints emit X-RateLimit headers', async () => {
  const app = createApp({
    startPoller: false,
    syncHakobus: false,
    syncTrains: false,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.ok(health.scheduler && typeof health.scheduler === 'object');
    assert.equal(typeof health.scheduler.enabled, 'boolean');
    assert.equal(health.scheduler.schedule, 'Mon 03:30 JST');
    assert.equal('nextRunAt' in health.scheduler, true);
    assert.equal('lastRunAt' in health.scheduler, true);
    assert.equal('lastStatus' in health.scheduler, true);
    assert.equal('lastError' in health.scheduler, true);

    // Rate limiter headers mounted on /api/hokkaido/places
    const placesRes = await fetch(`${baseUrl}/api/hokkaido/places?q=札幌&limit=3&external=0`);
    assert.equal(placesRes.status, 200);
    assert.equal(placesRes.headers.get('x-ratelimit-limit'), '90');
    assert.equal(placesRes.headers.get('x-ratelimit-remaining'), '89');
    assert.ok(Number(placesRes.headers.get('x-ratelimit-reset')) > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('SEO pack files (robots.txt, sitemap.xml, og-image.png, index.html meta tags) exist and are valid', () => {
  // 1. public/robots.txt
  const robotsPath = path.join(ROOT_DIR, 'public/robots.txt');
  assert.ok(fs.existsSync(robotsPath), 'public/robots.txt must exist');
  const robots = fs.readFileSync(robotsPath, 'utf8');
  assert.match(robots, /User-agent:\s*\*/);
  assert.match(robots, /Allow:\s*\/\s*$/m);
  assert.match(robots, /Allow:\s*\/app\s*$/m);
  assert.match(robots, /Disallow:\s*\/api\//);
  assert.match(robots, /Disallow:\s*\/tiles\//);
  assert.match(robots, /Sitemap:\s*https:\/\/jpbus\.ai\.mdevs\.uk\/sitemap\.xml/);

  // 2. public/sitemap.xml
  const sitemapPath = path.join(ROOT_DIR, 'public/sitemap.xml');
  assert.ok(fs.existsSync(sitemapPath), 'public/sitemap.xml must exist');
  const sitemap = fs.readFileSync(sitemapPath, 'utf8');
  assert.match(sitemap, /^<\?xml\s+version="1\.0"\s+encoding="UTF-8"\?>/);
  assert.match(sitemap, /<urlset\s+xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(sitemap, /<loc>https:\/\/jpbus\.ai\.mdevs\.uk\/<\/loc>/);
  assert.match(sitemap, /<priority>1\.0<\/priority>/);
  assert.match(sitemap, /<loc>https:\/\/jpbus\.ai\.mdevs\.uk\/app<\/loc>/);
  assert.match(sitemap, /<priority>0\.9<\/priority>/);
  assert.match(sitemap, /<\/urlset>/);

  // 3. public/og-image.png (valid PNG signature + IHDR 1200x630 + compact < 80 kB)
  const ogPath = path.join(ROOT_DIR, 'public/og-image.png');
  assert.ok(fs.existsSync(ogPath), 'public/og-image.png must exist');
  const ogBuf = fs.readFileSync(ogPath);
  assert.deepEqual(
    [...ogBuf.subarray(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10],
    'public/og-image.png must have valid PNG magic header'
  );
  assert.equal(ogBuf.subarray(12, 16).toString('ascii'), 'IHDR');
  const width = ogBuf.readUInt32BE(16);
  const height = ogBuf.readUInt32BE(20);
  assert.equal(width, 1200, `Expected OG image width 1200, got ${width}`);
  assert.equal(height, 630, `Expected OG image height 630, got ${height}`);
  assert.ok(
    ogBuf.length < 80 * 1024,
    `Expected OG image < 80 kB, got ${(ogBuf.length / 1024).toFixed(1)} kB`
  );

  // 4. index.html SEO & social meta tags
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.match(indexHtml, /<link[^>]+rel="canonical"[^>]+href="https:\/\/jpbus\.ai\.mdevs\.uk\/"/);
  assert.match(indexHtml, /<meta[^>]+property="og:url"[^>]+content="https:\/\/jpbus\.ai\.mdevs\.uk\/"/);
  assert.match(indexHtml, /<meta[^>]+property="og:image"[^>]+content="https:\/\/jpbus\.ai\.mdevs\.uk\/og-image\.png"/);
  assert.match(indexHtml, /<meta[^>]+property="og:image:width"[^>]+content="1200"/);
  assert.match(indexHtml, /<meta[^>]+property="og:image:height"[^>]+content="630"/);
  assert.match(indexHtml, /<meta[^>]+name="twitter:card"[^>]+content="summary_large_image"/);
  assert.match(indexHtml, /<meta[^>]+name="twitter:image"[^>]+content="https:\/\/jpbus\.ai\.mdevs\.uk\/og-image\.png"/);
});
