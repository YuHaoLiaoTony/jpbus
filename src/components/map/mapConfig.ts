import L from 'leaflet';
import type { LiveTrainMarker, LiveVehicle } from '../../types';

export type TileStyle = 'osm' | 'gsi_pale' | 'gsi_std' | 'gsi_photo';

export const TILE_LAYERS: Record<TileStyle, { name: string; url: string; attribution: string }> = {
  osm: {
    name: '街道地圖 (OSM)',
    url: '/tiles/osm/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  gsi_pale: {
    name: '日本官方極速圖',
    url: '/tiles/gsi_pale/{z}/{x}/{y}.png',
    attribution: '&copy; 国土地理院 (GSI Japan)',
  },
  gsi_std: {
    name: '日本官方標準圖',
    url: '/tiles/gsi_std/{z}/{x}/{y}.png',
    attribution: '&copy; 国土地理院 (GSI Japan)',
  },
  gsi_photo: {
    name: '日本衛星空拍圖',
    url: '/tiles/gsi_photo/{z}/{x}/{y}.jpg',
    attribution: '&copy; 国土地理院 (GSI Japan)',
  },
};

export const QUICK_CITIES: {
  label: string;
  lat: number;
  lon: number;
  zoom: number;
  badge?: string;
}[] = [
  { label: '札幌', lat: 43.0686, lon: 141.3508, zoom: 13 },
  { label: '小樽', lat: 43.1977, lon: 140.9937, zoom: 13 },
  { label: '旭川', lat: 43.7632, lon: 142.3588, zoom: 13 },
  { label: '富良野', lat: 43.3468, lon: 142.3914, zoom: 12 },
  { label: '帶廣', lat: 42.918, lon: 143.202, zoom: 12, badge: 'GPS' },
  { label: '函館', lat: 41.7737, lon: 140.7264, zoom: 13, badge: 'GPS' },
  { label: '釧路', lat: 42.9906, lon: 144.382, zoom: 12 },
  { label: '網走', lat: 44.0206, lon: 144.2734, zoom: 12 },
];

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createBusIcon(v: LiveVehicle, isHighlighted: boolean): L.DivIcon {
  const isRt = v.source === 'gtfs-rt';
  const bg = isRt ? '#059669' : v.operatorColor || '#2563EB';
  const size = isHighlighted ? 34 : isRt ? 32 : 26;
  const ring = isRt
    ? `<span class="gps-pulse-ring" style="position:absolute;inset:-4px;border-radius:9999px;border:2px solid #10b981;"></span>`
    : '';
  const arrowRotation = Number.isFinite(v.bearing) ? v.bearing : 0;

  return L.divIcon({
    className: 'bus-marker-wrapper',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `
      <div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
        ${ring}
        <div style="
          width:${size}px;height:${size}px;border-radius:9999px;
          background:${bg};color:#fff;border:2.5px solid #ffffff;
          box-shadow:0 3px 10px rgba(15,23,42,0.35);
          display:flex;align-items:center;justify-content:center;
          font-size:${isHighlighted ? 14 : 12}px;font-weight:700;
          position:relative;z-index:2;
        ">
          <svg width="${isHighlighted ? 16 : 13}" height="${isHighlighted ? 16 : 13}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/>
            <path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/>
            <circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>
          </svg>
        </div>
        ${
          arrowRotation > 0
            ? `<div style="position:absolute;inset:-4px;transform:rotate(${arrowRotation}deg);pointer-events:none;z-index:1;">
                 <div style="width:0;height:0;margin:0 auto;border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:6px solid ${bg};"></div>
               </div>`
            : ''
        }
      </div>
    `,
  });
}

export function createTrainIcon(t: LiveTrainMarker): L.DivIcon {
  const bg = t.color || '#009944';
  return L.divIcon({
    className: 'train-marker-wrapper',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    html: `
      <div style="position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center;">
        <span class="gps-pulse-ring" style="position:absolute;inset:-4px;border-radius:9999px;border:2px solid ${bg};"></span>
        <div style="
          width:30px;height:30px;border-radius:8px;
          background:${bg};color:#fff;border:2.5px solid #ffffff;
          box-shadow:0 3px 10px rgba(15,23,42,0.4);
          display:flex;align-items:center;justify-content:center;
          position:relative;z-index:2;
        ">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15-1-1"/><path d="m15 15 1-1"/>
            <path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/>
            <path d="m8 19-2 3"/><path d="m16 19 2 3"/>
          </svg>
        </div>
      </div>
    `,
  });
}

export function createPlanEndpointIcon(label: string, bg: string): L.DivIcon {
  return L.divIcon({
    className: 'plan-endpoint-marker',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:${bg};color:#fff;border:3px solid #fff;box-shadow:0 3px 8px rgba(15,23,42,0.4);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:12px;">${label}</div>`,
  });
}
