import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile } from 'vite';
import { normalizePlanPreference } from '../server/planner.mjs';
import { createApp } from '../server/index.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const EXPECTED_PREFERENCES = [
  'best',
  'earliest',
  'fewest_transfers',
  'less_walking',
  'cheapest',
  'bus_preferred',
  'rail_preferred',
];

test('ROUTE_PREFERENCE_OPTIONS in plannerHelpers.ts stays 100% in sync with backend normalizePlanPreference', () => {
  const helpersSrc = fs.readFileSync(
    path.join(ROOT_DIR, 'src/components/planner/plannerHelpers.ts'),
    'utf8'
  );
  const blockMatch = helpersSrc.match(
    /export const ROUTE_PREFERENCE_OPTIONS\b[\s\S]*?=\s*\[([\s\S]*?)\];/
  );
  assert.ok(blockMatch, 'ROUTE_PREFERENCE_OPTIONS must be exported from plannerHelpers.ts');

  const extractedValues = [...blockMatch[1].matchAll(/value:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(extractedValues, EXPECTED_PREFERENCES);

  for (const pref of extractedValues) {
    assert.equal(
      normalizePlanPreference(pref),
      pref,
      `Backend normalizePlanPreference must accept frontend preference "${pref}"`
    );
  }
  assert.equal(normalizePlanPreference('invalid_pref'), 'best');
});

test('vite.config.ts splits vendor chunks and dist/app.html references split chunks cleanly', async () => {
  const loaded = await loadConfigFromFile(
    { command: 'build', mode: 'production' },
    path.join(ROOT_DIR, 'vite.config.ts'),
    ROOT_DIR
  );
  assert.ok(loaded?.config, 'vite.config.ts must load cleanly');

  const input = loaded.config.build?.rollupOptions?.input;
  assert.ok(input && typeof input === 'object' && !Array.isArray(input), 'rollupOptions.input must define multi-page entries');
  assert.ok(String(input.main).endsWith('index.html'), 'main input must point to index.html');
  assert.ok(String(input.app).endsWith('app.html'), 'app input must point to app.html');

  const output = loaded.config.build?.rollupOptions?.output;
  assert.ok(output && !Array.isArray(output), 'rollupOptions.output must be an object');
  assert.equal(typeof output.manualChunks, 'function', 'manualChunks must be a function');

  const manualChunks = output.manualChunks;

  // POSIX paths
  assert.equal(manualChunks('/repo/node_modules/react/index.js'), 'vendor-react');
  assert.equal(manualChunks('/repo/node_modules/react-dom/client.js'), 'vendor-react');
  assert.equal(manualChunks('/repo/node_modules/scheduler/cjs/scheduler.production.js'), 'vendor-react');
  assert.equal(manualChunks('/repo/node_modules/leaflet/dist/leaflet-src.esm.js'), 'vendor-leaflet');
  assert.equal(manualChunks('/repo/node_modules/lucide-react/dist/esm/icons/bus.js'), 'vendor-icons');
  assert.equal(manualChunks('/repo/src/components/TripPlannerPanel.tsx'), undefined);

  // Windows backslash paths
  assert.equal(manualChunks('C:\\repo\\node_modules\\react\\index.js'), 'vendor-react');
  assert.equal(manualChunks('C:\\repo\\node_modules\\react-dom\\client.js'), 'vendor-react');
  assert.equal(manualChunks('C:\\repo\\node_modules\\scheduler\\index.js'), 'vendor-react');
  assert.equal(manualChunks('C:\\repo\\node_modules\\leaflet\\dist\\leaflet.js'), 'vendor-leaflet');
  assert.equal(manualChunks('C:\\repo\\node_modules\\lucide-react\\dist\\esm\\icons\\star.js'), 'vendor-icons');

  // Verify built dist/app.html eagerly preloads core vendor chunks, defers vendor-leaflet, and wires PWA with zero Google Fonts
  const distAppPath = path.join(ROOT_DIR, 'dist/app.html');
  assert.ok(fs.existsSync(distAppPath), 'dist/app.html must exist after build');
  const distAppHtml = fs.readFileSync(distAppPath, 'utf8');

  for (const chunkPrefix of ['vendor-react', 'vendor-icons']) {
    assert.match(
      distAppHtml,
      new RegExp(`/assets/${chunkPrefix}-[A-Za-z0-9_-]+\\.js`),
      `dist/app.html must reference core chunk ${chunkPrefix}`
    );
  }
  assert.doesNotMatch(
    distAppHtml,
    /\/assets\/vendor-leaflet-[A-Za-z0-9_-]+\.js/,
    'dist/app.html should NOT eagerly preload vendor-leaflet (deferred for mobile list view)'
  );
  assert.doesNotMatch(distAppHtml, /fonts\.googleapis\.com/i, 'dist/app.html must not load fonts.googleapis.com');
  assert.doesNotMatch(distAppHtml, /fonts\.gstatic\.com/i, 'dist/app.html must not preconnect fonts.gstatic.com');
  assert.match(distAppHtml, /<link[^>]+rel="manifest"[^>]+href="\/manifest\.webmanifest"/);
  assert.match(distAppHtml, /<link[^>]+rel="icon"[^>]+href="\/icon\.svg"/);
  assert.match(distAppHtml, /<link[^>]+rel="apple-touch-icon"[^>]+href="\/icon-192\.png"/);
  assert.match(distAppHtml, /<meta[^>]+name="theme-color"[^>]+content="#0f172a"/);

  const assetsDir = path.join(ROOT_DIR, 'dist/assets');
  const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
  for (const expectedPrefix of [
    'vendor-react-',
    'vendor-leaflet-',
    'vendor-icons-',
    'BusMap-',
    'TripPlannerPanel-',
    'TrainPanel-',
  ]) {
    assert.ok(
      jsFiles.some((f) => f.startsWith(expectedPrefix)),
      `Expected emitted JS chunk starting with ${expectedPrefix}`
    );
  }
  const entryJs = jsFiles.find((f) => f.startsWith('app-'));
  assert.ok(entryJs, 'Expected entry app-*.js chunk');
  assert.ok(
    fs.statSync(path.join(assetsDir, entryJs)).size < 60 * 1000,
    `Entry chunk ${entryJs} should stay lean (< 60 kB raw) after React.lazy splitting`
  );
  for (const file of jsFiles) {
    const sizeBytes = fs.statSync(path.join(assetsDir, file)).size;
    assert.ok(
      sizeBytes < 500 * 1000,
      `Chunk ${file} (${(sizeBytes / 1000).toFixed(2)} kB) must be strictly < 500 kB`
    );
  }
});

test('dist/index.html commercial landing page has zero JS, zero images, inline SVG, deep links, and stays under 18 kB gzip', () => {
  const distLandingPath = path.join(ROOT_DIR, 'dist/index.html');
  assert.ok(fs.existsSync(distLandingPath), 'dist/index.html must exist after build');
  const html = fs.readFileSync(distLandingPath, 'utf8');

  assert.doesNotMatch(html, /<script\b/i, 'dist/index.html must contain ZERO <script> tags');
  assert.doesNotMatch(html, /<img\b/i, 'dist/index.html must contain ZERO <img> tags');
  assert.doesNotMatch(html, /fonts\.googleapis\.com/i, 'dist/index.html must not load fonts.googleapis.com');
  assert.doesNotMatch(html, /fonts\.gstatic\.com/i, 'dist/index.html must not preconnect fonts.gstatic.com');

  assert.match(html, /<link[^>]+rel="manifest"[^>]+href="\/manifest\.webmanifest"/);
  assert.match(html, /<link[^>]+rel="icon"[^>]+href="\/icon\.svg"/);
  assert.match(html, /<link[^>]+rel="apple-touch-icon"[^>]+href="\/icon-192\.png"/);
  assert.match(html, /<meta[^>]+name="theme-color"[^>]+content="#0f172a"/);
  assert.match(html, /<svg\b[^>]*viewBox="0 0 420 260"/i, 'dist/index.html must contain inline Hokkaido schematic <svg>');

  for (const deepLink of ['/app?tab=plan', '/app?tab=routes', '/app?tab=trains', '/app?tab=stops']) {
    assert.ok(html.includes(`href="${deepLink}"`), `dist/index.html must link to ${deepLink}`);
  }

  const cssMatch = html.match(/href="(\/assets\/main-[A-Za-z0-9_-]+\.css)"/);
  assert.ok(cssMatch, 'dist/index.html must link built landing CSS asset');
  const cssBuf = fs.readFileSync(path.join(ROOT_DIR, 'dist', cssMatch[1].slice(1)));
  const totalGzBytes =
    zlib.gzipSync(Buffer.from(html, 'utf8')).length + zlib.gzipSync(cssBuf).length;
  assert.ok(
    totalGzBytes < 18 * 1024,
    `Landing page total gzip size (${(totalGzBytes / 1024).toFixed(2)} kB) must be < 18 kB`
  );
});

test('Express enables gzip HTTP compression on JSON API responses', async () => {
  const app = createApp({
    startPoller: false,
    syncHakobus: false,
    syncTrains: false,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const res = await new Promise((resolve, reject) => {
      const req = http.get(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/hokkaido/routes?limit=60',
          headers: { 'Accept-Encoding': 'gzip' },
        },
        (r) => {
          const chunks = [];
          r.on('data', (c) => chunks.push(c));
          r.on('end', () =>
            resolve({
              status: r.statusCode,
              headers: r.headers,
              bytes: Buffer.concat(chunks).length,
            })
          );
        }
      );
      req.on('error', reject);
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], 'gzip');
    assert.ok(res.bytes > 100 && res.bytes < 6000, `Expected compressed routes payload, got ${res.bytes} bytes`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('source index.html and app.html use zero external Google Fonts and wire PWA manifest & icons', () => {
  for (const fileName of ['index.html', 'app.html']) {
    const html = fs.readFileSync(path.join(ROOT_DIR, fileName), 'utf8');
    assert.doesNotMatch(html, /fonts\.googleapis\.com/i, `${fileName} must not load fonts.googleapis.com`);
    assert.doesNotMatch(html, /fonts\.gstatic\.com/i, `${fileName} must not preconnect fonts.gstatic.com`);
    assert.match(html, /<link[^>]+rel="manifest"[^>]+href="\/manifest\.webmanifest"/);
    assert.match(html, /<link[^>]+rel="icon"[^>]+href="\/icon\.svg"/);
    assert.match(html, /<link[^>]+rel="apple-touch-icon"[^>]+href="\/icon-192\.png"/);
    assert.match(html, /<meta[^>]+name="theme-color"[^>]+content="#0f172a"/);
  }
});

test('public/manifest.webmanifest is valid PWA JSON starting at /app and all referenced icon files exist', () => {
  const manifestPath = path.join(ROOT_DIR, 'public/manifest.webmanifest');
  assert.ok(fs.existsSync(manifestPath), 'public/manifest.webmanifest must exist');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.start_url, '/app');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, '#0f172a');
  assert.equal(manifest.background_color, '#f8fafc');
  assert.ok(typeof manifest.name === 'string' && manifest.name.length > 0);
  assert.ok(typeof manifest.short_name === 'string' && manifest.short_name.length > 0);
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

  const iconSrcs = manifest.icons.map((i) => i.src);
  for (const expectedIcon of ['/icon.svg', '/icon-192.png', '/icon-512.png']) {
    assert.ok(iconSrcs.includes(expectedIcon), `Manifest must include icon ${expectedIcon}`);
    const filePath = path.join(ROOT_DIR, 'public', expectedIcon.slice(1));
    assert.ok(fs.existsSync(filePath), `Icon file ${filePath} must exist`);
    const buf = fs.readFileSync(filePath);
    if (expectedIcon.endsWith('.png')) {
      // Valid PNG magic header
      assert.deepEqual(
        [...buf.subarray(0, 8)],
        [137, 80, 78, 71, 13, 10, 26, 10],
        `${expectedIcon} must be a valid PNG file`
      );
    } else {
      assert.match(buf.toString('utf8'), /<svg[\s>]/, 'icon.svg must be valid SVG');
    }
  }
});

test('public/sw.js uses v2 cache, handles /app vs / navigation keys, and bypasses /api/, /tiles/, and SSE streams', () => {
  const swPath = path.join(ROOT_DIR, 'public/sw.js');
  assert.ok(fs.existsSync(swPath), 'public/sw.js must exist');
  const swSrc = fs.readFileSync(swPath, 'utf8');

  assert.match(swSrc, /jpbus-static-v2/, 'sw.js must bump cache name to jpbus-static-v2');
  assert.match(swSrc, /\/api\//, 'sw.js must check /api/ path to bypass');
  assert.match(swSrc, /\/tiles\//, 'sw.js must check /tiles/ path to bypass');
  assert.match(swSrc, /text\/event-stream/, 'sw.js must bypass SSE text/event-stream requests');
  assert.match(swSrc, /\/assets\//, 'sw.js must cache immutable /assets/ bundles');
  assert.match(swSrc, /request\.mode\s*===\s*['"]navigate['"]/, 'sw.js must handle navigation fallback');
  assert.match(swSrc, /startsWith\(['"]\/app['"]\)/, 'sw.js must distinguish /app navigation cache key');
});

test('Express serves static landing page at GET / and React SPA at GET /app and /app/*', async () => {
  const app = createApp({
    startPoller: false,
    syncHakobus: false,
    syncTrains: false,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const fetchHtml = (reqPath) =>
    new Promise((resolve, reject) => {
      http
        .get({ hostname: '127.0.0.1', port, path: reqPath }, (r) => {
          const chunks = [];
          r.on('data', (c) => chunks.push(c));
          r.on('end', () =>
            resolve({
              status: r.statusCode,
              headers: r.headers,
              body: Buffer.concat(chunks).toString('utf8'),
            })
          );
        })
        .on('error', reject);
    });

  try {
    const landing = await fetchHtml('/');
    assert.equal(landing.status, 200);
    assert.match(landing.headers['cache-control'] || '', /no-cache/);
    assert.doesNotMatch(landing.body, /<script\b/i, 'GET / must serve zero-JS landing page');
    assert.match(landing.body, /href="\/app\?tab=plan"/, 'GET / must link to /app?tab=plan');
    assert.match(landing.body, /<svg\b[^>]*viewBox="0 0 420 260"/i);

    for (const appPath of ['/app', '/app?tab=plan', '/app/deep/route']) {
      const spa = await fetchHtml(appPath);
      assert.equal(spa.status, 200, `GET ${appPath} must return 200 OK`);
      assert.match(spa.headers['cache-control'] || '', /no-cache/);
      assert.match(spa.body, /<div id="root"><\/div>/, `GET ${appPath} must serve React SPA shell`);
      assert.match(spa.body, /\/assets\/app-[A-Za-z0-9_-]+\.js/, `GET ${appPath} must load SPA entry bundle`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GET /api/hokkaido/vehicles?bbox=south,west,north,east filters vehicles strictly inside bbox', async () => {
  const app = createApp({
    startPoller: false,
    syncHakobus: false,
    syncTrains: false,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // Sapporo urban bbox [south, west, north, east] at weekday morning rush (08:15 JST)
    const [south, west, north, east] = [43.01, 141.28, 43.12, 141.44];
    const fetchJson = (reqPath) =>
      new Promise((resolve, reject) => {
        http
          .get({ hostname: '127.0.0.1', port, path: reqPath }, (r) => {
            const chunks = [];
            r.on('data', (c) => chunks.push(c));
            r.on('end', () =>
              resolve({
                status: r.statusCode,
                headers: r.headers,
                body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
              })
            );
          })
          .on('error', reject);
      });

    const filtered = await fetchJson(
      `/api/hokkaido/vehicles?bbox=${south},${west},${north},${east}&date=2026-04-15&time=08:15&limit=260`
    );
    assert.equal(filtered.status, 200);
    assert.ok(Array.isArray(filtered.body.vehicles));
    assert.ok(
      filtered.body.vehicles.length > 0,
      'Expected active morning vehicles inside Sapporo bbox'
    );
    for (const v of filtered.body.vehicles) {
      assert.ok(
        v.lat >= south && v.lat <= north && v.lon >= west && v.lon <= east,
        `Vehicle ${v.id} (${v.lat}, ${v.lon}) fell outside bbox [${south},${west},${north},${east}]`
      );
    }

    // Empty ocean bbox far from Hokkaido must return 0 vehicles
    const ocean = await fetchJson(
      `/api/hokkaido/vehicles?bbox=30.0,150.0,31.0,151.0&date=2026-04-15&time=08:15`
    );
    assert.equal(ocean.status, 200);
    assert.equal(ocean.body.vehicles.length, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
