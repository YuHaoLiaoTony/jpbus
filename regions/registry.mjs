import { HOKKAIDO_META, HOKKAIDO_REGION_PLUGIN } from './hokkaido/index.mjs';
import { KANTO_META, KANTO_REGION_PLUGIN } from './kanto/index.mjs';
import { KANSAI_META, KANSAI_REGION_PLUGIN } from './kansai/index.mjs';
import { CHUBU_META, CHUBU_REGION_PLUGIN } from './chubu/index.mjs';
import { KYUSHU_META, KYUSHU_REGION_PLUGIN } from './kyushu/index.mjs';
import { OKINAWA_META, OKINAWA_REGION_PLUGIN } from './okinawa/index.mjs';

const BUILTIN_REGIONS = [
  HOKKAIDO_META,
  KANTO_META,
  KANSAI_META,
  CHUBU_META,
  KYUSHU_META,
  OKINAWA_META,
  {
    id: 'tohoku',
    nameZh: '東北（規劃中）',
    nameJa: '東北（準備中）',
    nameEn: 'Tohoku (Planned)',
    status: 'planned',
    center: [38.2682, 140.8694],
    zoom: 8,
    bounds: { minLat: 36.8, maxLat: 41.6, minLon: 139.0, maxLon: 142.1 },
    timezone: 'Asia/Tokyo',
    descriptionZh: '未來可接入仙台市營巴士、青森・盛岡・秋田・山形等東北地區開放資料。',
  },
];

export const REGIONS = [...BUILTIN_REGIONS];

const pluginRegistry = new Map();
pluginRegistry.set(HOKKAIDO_REGION_PLUGIN.id, HOKKAIDO_REGION_PLUGIN);
pluginRegistry.set(KANTO_REGION_PLUGIN.id, KANTO_REGION_PLUGIN);
pluginRegistry.set(KANSAI_REGION_PLUGIN.id, KANSAI_REGION_PLUGIN);
pluginRegistry.set(CHUBU_REGION_PLUGIN.id, CHUBU_REGION_PLUGIN);
pluginRegistry.set(KYUSHU_REGION_PLUGIN.id, KYUSHU_REGION_PLUGIN);
pluginRegistry.set(OKINAWA_REGION_PLUGIN.id, OKINAWA_REGION_PLUGIN);

export function getRegion(regionId) {
  return REGIONS.find((r) => r.id === regionId) || null;
}

export function getRegionPlugin(regionId) {
  return pluginRegistry.get(regionId) || null;
}

export function getActiveRegionPlugins() {
  return [...pluginRegistry.values()].filter((p) => p?.meta?.status === 'active');
}

export function getActiveRegions() {
  return getActiveRegionPlugins().map((p) => p.meta);
}

export function registerRegionPlugin(plugin) {
  if (!plugin || !plugin.id || !plugin.meta) {
    throw new Error('registerRegionPlugin requires a plugin with id and meta');
  }
  pluginRegistry.set(plugin.id, plugin);
  const idx = REGIONS.findIndex((r) => r.id === plugin.id);
  if (idx >= 0) {
    REGIONS[idx] = plugin.meta;
  } else {
    REGIONS.push(plugin.meta);
  }
  return plugin;
}

export function unregisterRegionPlugin(regionId) {
  const existed = pluginRegistry.delete(regionId);
  const builtin = BUILTIN_REGIONS.find((r) => r.id === regionId);
  const idx = REGIONS.findIndex((r) => r.id === regionId);
  if (builtin) {
    if (idx >= 0) REGIONS[idx] = builtin;
  } else if (idx >= 0) {
    REGIONS.splice(idx, 1);
  }
  return existed;
}
