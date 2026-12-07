import type { DisplayLang } from '../types';

export function formatName(
  lang: DisplayLang,
  zh?: string,
  ja?: string,
  en?: string
): { primary: string; secondary: string | null } {
  const cleanZh = (zh || '').trim();
  const cleanJa = (ja || '').trim();
  const cleanEn = (en || '').trim();

  if (lang === 'ja') {
    return {
      primary: cleanJa || cleanZh || cleanEn || '—',
      secondary: cleanEn && cleanEn !== cleanJa ? cleanEn : null,
    };
  }
  if (lang === 'en') {
    return {
      primary: cleanEn || cleanZh || cleanJa || '—',
      secondary: cleanJa && cleanJa !== cleanEn ? cleanJa : null,
    };
  }
  // zh-ja (default: Traditional Chinese primary + Japanese subtitle if different)
  const primary = cleanZh || cleanJa || cleanEn || '—';
  const secondary = cleanJa && cleanJa !== primary ? cleanJa : null;
  return { primary, secondary };
}

export function formatEtaBadge(etaMinutes: number): {
  label: string;
  tone: 'arriving' | 'soon' | 'normal';
} {
  if (etaMinutes <= 1) return { label: '即將進站', tone: 'arriving' };
  if (etaMinutes <= 5) return { label: `${etaMinutes} 分`, tone: 'soon' };
  if (etaMinutes < 60) return { label: `${etaMinutes} 分`, tone: 'normal' };
  const h = Math.floor(etaMinutes / 60);
  const m = etaMinutes % 60;
  return { label: m > 0 ? `${h}時${m}分` : `${h}小時`, tone: 'normal' };
}

export function formatDelay(delaySec: number | null | undefined): {
  label: string;
  className: string;
} {
  if (delaySec === null || delaySec === undefined) {
    return { label: 'GPS 即時', className: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
  }
  const min = Math.round(delaySec / 60);
  if (Math.abs(min) <= 1) {
    return { label: '準點運行', className: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
  }
  if (min > 1) {
    return { label: `延誤 +${min} 分`, className: 'bg-amber-100 text-amber-800 border-amber-300' };
  }
  return { label: `提早 ${Math.abs(min)} 分`, className: 'bg-sky-100 text-sky-800 border-sky-200' };
}
