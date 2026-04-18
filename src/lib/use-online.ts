import { useEffect, useState } from 'react';

/**
 * `navigator.onLine` as a React value. Flips on the `online` / `offline`
 * browser events — good enough for the status banner; real transport
 * health is tracked separately by the WebSocket hook.
 */
export function useOnline(): boolean {
  const [online, setOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}
