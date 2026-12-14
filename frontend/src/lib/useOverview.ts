import { useCallback, useEffect, useState } from 'react';
import { getOverview, signInFromLink } from './api';
import type { Overview } from './types';

/** The server sends an update at least every 20 seconds. */
const STALE_MS = 50_000;

export type Connection = 'connecting' | 'live' | 'lost' | 'locked';

/** The live picture from the server. When updates stop, it says so instead of showing old news as current. */
export function useOverview(): { overview: Overview | null; connection: Connection; refresh: () => Promise<void> } {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [connection, setConnection] = useState<Connection>('connecting');

  useEffect(() => {
    const page = { open: true };
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let lastUpdate = Date.now();

    const connect = (): void => {
      source?.close();
      lastUpdate = Date.now();
      source = new EventSource('/api/live');
      source.onmessage = (event: MessageEvent<string>) => {
        lastUpdate = Date.now();
        setOverview(JSON.parse(event.data) as Overview);
        setConnection('live');
      };
      source.onerror = () => {
        source?.close();
        void fetch('/api/overview').then(
          (res) => {
            if (page.open) setConnection(res.status === 401 ? 'locked' : 'lost');
          },
          () => {
            if (page.open) setConnection('lost');
          },
        );
        clearTimeout(retry);
        retry = setTimeout(connect, 3000);
      };
    };

    const watchdog = setInterval(() => {
      if (Date.now() - lastUpdate < STALE_MS) return;
      setConnection((c) => (c === 'locked' ? c : 'lost'));
      connect();
    }, 5000);

    void signInFromLink()
      .catch(() => undefined)
      .then(() => {
        if (page.open) connect();
      });

    return () => {
      page.open = false;
      source?.close();
      clearTimeout(retry);
      clearInterval(watchdog);
    };
  }, []);

  /** Right after saving, so the page never flashes the old details. */
  const refresh = useCallback(async () => {
    const fresh = await getOverview();
    if (fresh) setOverview(fresh);
  }, []);

  return { overview, connection, refresh };
}
