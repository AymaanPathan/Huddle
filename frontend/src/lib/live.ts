import { useEffect, useState, useSyncExternalStore } from 'react';
import { messageOf } from './api';

// One connection to the server tells every page which circles changed.

type Listener = (circles: string[]) => void;
const listeners = new Set<Listener>();
const statusListeners = new Set<() => void>();
let source: EventSource | null = null;
let connected = false;

function connect(): void {
  if (source) return;
  source = new EventSource('/api/live');
  source.onopen = () => {
    setConnected(true);
  };
  source.onerror = () => {
    setConnected(false);
  };
  source.onmessage = (event: MessageEvent<string>) => {
    const { circles } = JSON.parse(event.data) as { circles: string[] };
    listeners.forEach((fn) => {
      fn(circles);
    });
  };
}

function setConnected(value: boolean): void {
  connected = value;
  statusListeners.forEach((fn) => {
    fn();
  });
}

export function useConnected(): boolean {
  return useSyncExternalStore(
    (fn) => {
      statusListeners.add(fn);
      return () => statusListeners.delete(fn);
    },
    () => connected,
  );
}

/**
 * Loads data and loads it again whenever the server says this circle changed.
 * `circle` null means "any circle", for the list of circles.
 */
export function useData<T>(load: () => Promise<T>, key: string, circle: string | null) {
  const [data, setData] = useState<{ key: string; value: T } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    load()
      .then((value) => {
        if (!current) return;
        setData({ key, value });
        setError(null);
      })
      .catch((err: unknown) => {
        if (current) setError(messageOf(err));
      });
    return () => {
      current = false;
    };
    // `load` is a new function each render; `key` says when it asks for something else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);

  useEffect(() => {
    connect();
    const listener: Listener = (circles) => {
      if (circle === null || circles.length === 0 || circles.includes(circle)) setVersion((v) => v + 1);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [circle]);

  return {
    data: data?.key === key ? data.value : null,
    error,
    reload: () => {
      setVersion((v) => v + 1);
    },
  };
}
