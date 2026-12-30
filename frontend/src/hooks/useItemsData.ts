import { useState, useEffect } from 'react';
import type { ItemsData } from '@/utils/itemHelpers';

// Module-level cache to avoid re-parsing JSON and creating duplicate objects
let cachedItemsData: ItemsData | null = null;
let pendingItemsPromise: Promise<ItemsData> | null = null;

export const useItemsData = () => {
  const [itemsData, setItemsData] = useState<ItemsData | null>(cachedItemsData);
  const [loaded, setLoaded] = useState(cachedItemsData !== null);

  useEffect(() => {
    let cancelled = false;

    const loadItemsData = async () => {
      try {
        // Use module-level cache if available
        if (cachedItemsData) {
          if (!cancelled) {
            setItemsData(cachedItemsData);
            setLoaded(true);
          }
          return;
        }

        // Older versions kept a copy here that never refreshed after an app update.
        localStorage.removeItem('itemsData');

        if (!pendingItemsPromise) {
          pendingItemsPromise = fetch('/items.json')
            .then(res => res.json())
            .then((data: ItemsData) => {
              cachedItemsData = data;
              return data;
            })
            .finally(() => {
              pendingItemsPromise = null;
            });
        }

        const data = await pendingItemsPromise;
        if (!cancelled) {
          setItemsData(data);
          setLoaded(true);
        }
      } catch (err) {
        console.error('Failed to load items data:', err);
        if (!cancelled) {
          setLoaded(true);
        }
      }
    };

    loadItemsData();

    return () => {
      cancelled = true;
    };
  }, []);

  return { itemsData, loaded };
};
