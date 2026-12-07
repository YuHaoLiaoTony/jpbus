import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function loadUserPrefsModule() {
  const filePath = path.join(ROOT_DIR, 'src/utils/userPreferences.ts');
  const source = fs.readFileSync(filePath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filePath,
  });
  const encoded = Buffer.from(transpiled.outputText, 'utf8').toString('base64');
  return import(`data:text/javascript;base64,${encoded}`);
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
  };
}

test('sanitizeUserPreferences validates every field and safely falls back on invalid input', async () => {
  const mod = await loadUserPrefsModule();

  assert.deepEqual(mod.sanitizeUserPreferences(null), mod.DEFAULT_USER_PREFERENCES);
  assert.deepEqual(mod.sanitizeUserPreferences('bad'), mod.DEFAULT_USER_PREFERENCES);

  const valid = mod.sanitizeUserPreferences({
    defaultTab: 'plan',
    defaultRegion: 'okinawa',
    lastRegion: 'kyushu',
    lang: 'ja',
    mobileStartView: 'map',
  });
  assert.deepEqual(valid, {
    defaultTab: 'plan',
    defaultRegion: 'okinawa',
    lastRegion: 'kyushu',
    lang: 'ja',
    mobileStartView: 'map',
  });

  // 'settings' must NOT be accepted as a startup defaultTab
  const invalid = mod.sanitizeUserPreferences({
    defaultTab: 'settings',
    defaultRegion: '../etc/passwd',
    lastRegion: '   ',
    lang: 'fr',
    mobileStartView: 'desktop',
  });
  assert.deepEqual(invalid, mod.DEFAULT_USER_PREFERENCES);

  // 'last' is accepted as defaultRegion
  const lastMode = mod.sanitizeUserPreferences({
    defaultTab: 'stops',
    defaultRegion: 'last',
    lastRegion: 'kansai',
  });
  assert.equal(lastMode.defaultTab, 'stops');
  assert.equal(lastMode.defaultRegion, 'last');
  assert.equal(lastMode.lastRegion, 'kansai');
});

test('loadUserPreferences and saveUserPreferences round-trip cleanly and tolerate storage errors', async () => {
  const mod = await loadUserPrefsModule();
  const storage = createMemoryStorage();

  assert.deepEqual(mod.loadUserPreferences(storage), mod.DEFAULT_USER_PREFERENCES);

  const custom = {
    defaultTab: 'plan',
    defaultRegion: 'kanto',
    lastRegion: 'hokkaido',
    lang: 'en',
    mobileStartView: 'map',
  };
  mod.saveUserPreferences(custom, storage);
  assert.deepEqual(mod.loadUserPreferences(storage), custom);

  // Corrupted JSON falls back cleanly
  storage.setItem(mod.USER_PREFS_STORAGE_KEY, '{not-json');
  assert.deepEqual(mod.loadUserPreferences(storage), mod.DEFAULT_USER_PREFERENCES);

  // Throwing storage does not crash
  const brokenStorage = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('quota');
    },
  };
  assert.deepEqual(mod.loadUserPreferences(brokenStorage), mod.DEFAULT_USER_PREFERENCES);
  assert.doesNotThrow(() => mod.saveUserPreferences(custom, brokenStorage));
});

test('resolveInitialTab, resolveInitialRegion, and resolveInitialMobileView honor URL overrides over saved prefs', async () => {
  const mod = await loadUserPrefsModule();
  const prefs = {
    defaultTab: 'plan',
    defaultRegion: 'last',
    lastRegion: 'okinawa',
    lang: 'zh-ja',
    mobileStartView: 'map',
  };

  // No URL params -> uses saved preferences
  assert.equal(mod.resolveInitialTab('', prefs), 'plan');
  assert.equal(mod.resolveInitialRegion('', prefs), 'okinawa');
  assert.equal(mod.resolveInitialMobileView('', prefs), 'map');

  // Explicit URL ?tab= and ?region= override saved preferences
  assert.equal(mod.resolveInitialTab('?tab=routes', prefs), 'routes');
  assert.equal(mod.resolveInitialTab('?tab=settings', prefs), 'settings');
  assert.equal(mod.resolveInitialMobileView('?tab=settings', prefs), 'list');
  assert.equal(mod.resolveInitialRegion('?region=kanto', prefs), 'kanto');

  // Invalid URL params fall back to saved preferences
  assert.equal(mod.resolveInitialTab('?tab=unknown', prefs), 'plan');
  assert.equal(mod.resolveInitialRegion('?region=last', prefs), 'okinawa');
  assert.equal(mod.resolveInitialRegion('?region=bad/value', prefs), 'okinawa');

  // Fixed defaultRegion mode
  const fixedRegionPrefs = { ...prefs, defaultRegion: 'kyushu' };
  assert.equal(mod.resolveInitialRegion('', fixedRegionPrefs), 'kyushu');
});

test('SettingsPanel is lazy-loaded in App.tsx, wired in HeaderBar.tsx, and uses explicit type="button"', () => {
  const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /const SettingsPanel = lazy\(/, 'SettingsPanel must be lazy-loaded');
  assert.match(appSrc, /resolveInitialTab\(/);
  assert.match(appSrc, /resolveInitialRegion\(/);
  assert.match(appSrc, /onToggleSettings=\{handleToggleSettings\}/);

  const headerSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/HeaderBar.tsx'), 'utf8');
  assert.match(headerSrc, /onToggleSettings/);
  assert.match(headerSrc, /aria-label="個人偏好設定"/);

  const panelSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/SettingsPanel.tsx'), 'utf8');
  assert.match(panelSrc, /預設開啟頁面/);
  assert.match(panelSrc, /role="radiogroup"/);
  const buttonTags = [...panelSrc.matchAll(/<button\b([^>]*)>/g)];
  assert.ok(buttonTags.length >= 6);
  for (const m of buttonTags) {
    assert.match(
      m[1],
      /type="button"/,
      `Every button in SettingsPanel must declare type="button": ${m[0]}`
    );
  }
});
