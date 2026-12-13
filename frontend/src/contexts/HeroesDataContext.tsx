import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { HeroesData } from '@/utils/heroHelpers';

// Module-level cache to avoid re-fetching large JSON
let cachedHeroesData: HeroesData | null = null;
let pendingHeroesPromise: Promise<HeroesData> | null = null;

interface HeroesDataContextValue {
  heroesData: HeroesData | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
}

const HeroesDataContext = createContext<HeroesDataContextValue | undefined>(undefined);

const isHeroesData = (value: unknown): value is HeroesData => {
  if (!value || typeof value !== 'object') return false;
  const heroes = (value as { heroes?: unknown }).heroes;
  if (!heroes || typeof heroes !== 'object' || Array.isArray(heroes)) return false;
  return Object.values(heroes).some((hero) => {
    if (!hero || typeof hero !== 'object') return false;
    const record = hero as { id?: unknown; draftTier?: unknown };
    return typeof record.id === 'number' && typeof record.draftTier === 'number';
  });
};

const fetchHeroesData = async (): Promise<HeroesData> => {
  let lastError: unknown;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch('/underlords_heroes.json', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`Failed to load heroes data: ${response.status}`);
      }

      const data: unknown = await response.json();
      if (!isHeroesData(data)) {
        throw new Error('Heroes data response has an invalid format');
      }
      return data;
    } catch (error) {
      lastError = error;
      if (attempt < 2) {
        await new Promise((resolve) => window.setTimeout(resolve, 300 * (attempt + 1)));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to load heroes data');
};

export const HeroesDataProvider = ({ children }: { children: ReactNode }) => {
  const [heroesData, setHeroesData] = useState<HeroesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const loadHeroesData = async () => {
      try {
        setLoading(true);
        setError(null);

        if (cachedHeroesData) {
          if (!cancelled) setHeroesData(cachedHeroesData);
          setLoading(false);
          return;
        }

        if (!pendingHeroesPromise) {
          pendingHeroesPromise = fetchHeroesData()
            .then((data) => {
              cachedHeroesData = data;
              return data;
            })
            .finally(() => {
              pendingHeroesPromise = null;
            });
        }

        const data = await pendingHeroesPromise;
        if (!cancelled) {
          setHeroesData(data);
          console.log('[HeroesDataProvider] Heroes data loaded successfully');
        }
      } catch (err) {
        console.error('[HeroesDataProvider] Failed to load heroes data:', err);
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load heroes data');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadHeroesData();

    return () => {
      cancelled = true;
    };
  }, [retryCount]);

  const retry = () => setRetryCount((count) => count + 1);

  return (
    <HeroesDataContext.Provider value={{ heroesData, loading, error, retry }}>
      {children}
    </HeroesDataContext.Provider>
  );
};

export const useHeroesDataContext = () => {
  const context = useContext(HeroesDataContext);
  if (context === undefined) {
    throw new Error('useHeroesDataContext must be used within a HeroesDataProvider');
  }
  return context;
};


