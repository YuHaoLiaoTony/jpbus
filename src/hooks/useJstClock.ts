import { useCallback, useState } from 'react';
import type { TimeSimConfig } from '../types';

export interface JstClockSnapshot {
  date: string;
  time: string;
  display: string;
}

export function getCurrentJstClock(): JstClockSnapshot {
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = now.getUTCFullYear();
  const m = pad(now.getUTCMonth() + 1);
  const d = pad(now.getUTCDate());
  const hh = pad(now.getUTCHours());
  const mm = pad(now.getUTCMinutes());
  const ss = pad(now.getUTCSeconds());
  return {
    date: `${y}-${m}-${d}`,
    time: `${hh}:${mm}`,
    display: `${hh}:${mm}:${ss}`,
  };
}

export function useJstClock() {
  const [timeSim, setTimeSim] = useState<TimeSimConfig>(() => {
    const c = getCurrentJstClock();
    return { enabled: false, date: c.date, time: c.time };
  });

  const resetTimeSim = useCallback(() => {
    const c = getCurrentJstClock();
    setTimeSim({ enabled: false, date: c.date, time: c.time });
  }, []);

  return { timeSim, setTimeSim, resetTimeSim };
}

export const useTimeSim = useJstClock;
