import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';
import { type ReactNode, useState } from 'react';

/**
 * React Query provider with IndexedDB-backed cache persistence.
 *
 * Persisting the query cache is how we get WeChat-style offline reading:
 * open the app with no network and the last-seen conversations + events
 * show up instantly from local storage instead of a blank screen.
 *
 * Invalidation + writes still go through the network — this layer only
 * adds a durable cache. `maxAge` keeps cold data from going stale for too
 * long; `buster` lets us force a full wipe on breaking shape changes.
 */

const CACHE_KEY = 'talklick.rq.cache.v1';
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

const persister = createAsyncStoragePersister({
  storage: {
    getItem: async (key) => ((await get(key)) as string | null) ?? null,
    setItem: async (key, value) => {
      await set(key, value);
    },
    removeItem: async (key) => {
      await del(key);
    },
  },
  key: CACHE_KEY,
});

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            refetchOnWindowFocus: false,
            retry: 1,
            // `gcTime` must exceed persister's maxAge, or entries expire
            // in memory before rehydration reaches them on reload.
            gcTime: MAX_AGE_MS,
          },
        },
      }),
  );

  return (
    <PersistQueryClientProvider
      client={client}
      persistOptions={{ persister, maxAge: MAX_AGE_MS, buster: 'v2-actor-card' }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
