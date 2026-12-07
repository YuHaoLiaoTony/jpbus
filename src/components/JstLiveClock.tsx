import { useEffect, useState } from 'react';
import { getCurrentJstClock, type JstClockSnapshot } from '../hooks/useJstClock';

interface JstLiveClockProps {
  showDate?: boolean;
}

/**
 * Isolated leaf component for the 1-second live JST clock tick so root App & HeaderBar
 * never re-render 60 times/minute. Pauses in background tabs and syncs immediately on visibility.
 */
export function JstLiveClock({ showDate = false }: JstLiveClockProps) {
  const [clock, setClock] = useState<JstClockSnapshot>(() => getCurrentJstClock());

  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden) return;
      setClock(getCurrentJstClock());
    }, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setClock(getCurrentJstClock());
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return <>{showDate ? `${clock.date} ${clock.display}` : clock.display}</>;
}
