import { useEffect, useRef } from 'react';

/**
 * Lightweight native EventSource hook (0 external dependencies).
 * - Connects only when `url` is non-null and the tab is visible.
 * - Closes automatically when the tab moves to background (`document.hidden`) and
 *   reconnects immediately when visible again to receive a fresh snapshot.
 */
export function useLiveStream<T>(
  url: string | null,
  onUpdate: (data: T) => void
) {
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  useEffect(() => {
    if (!url || typeof EventSource === 'undefined') return;

    let es: EventSource | null = null;

    const connect = () => {
      if (es || document.hidden) return;
      es = new EventSource(url);
      es.addEventListener('update', (ev: MessageEvent) => {
        try {
          const parsed = JSON.parse(ev.data) as T;
          onUpdateRef.current(parsed);
        } catch {
          // ignore malformed event payload
        }
      });
    };

    const disconnect = () => {
      if (es) {
        es.close();
        es = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        disconnect();
      } else {
        connect();
      }
    };

    connect();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      disconnect();
    };
  }, [url]);
}
