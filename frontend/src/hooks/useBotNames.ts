import { useState, useEffect, useCallback } from 'react';

// Shared by every component that shows a player name.
let cachedBotNames: Record<string, string> | null = null;
let pendingBotNames: Promise<Record<string, string>> | null = null;

const loadBotNames = () => {
  pendingBotNames ??= fetch('/dac_botnames.json')
    .then(res => res.json())
    .then((data: Record<string, string>) => {
      cachedBotNames = data;
      return data;
    })
    .finally(() => {
      pendingBotNames = null;
    });
  return pendingBotNames;
};

export const useBotNames = () => {
  const [botNames, setBotNames] = useState<Record<string, string>>(cachedBotNames ?? {});
  const [loaded, setLoaded] = useState(cachedBotNames !== null);

  useEffect(() => {
    let cancelled = false;

    if (cachedBotNames) {
      setBotNames(cachedBotNames);
      setLoaded(true);
      return;
    }

    // Older versions kept a copy here that never refreshed after an app update.
    localStorage.removeItem('botNames');

    loadBotNames()
      .then(data => {
        if (!cancelled) {
          setBotNames(data);
          setLoaded(true);
        }
      })
      .catch(err => {
        console.error('Failed to load bot names:', err);
        if (!cancelled) {
          setLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const getBotName = useCallback((botPersonaName?: string): string | undefined => {
    if (!botPersonaName) return undefined;
    
    // Remove # prefix if it exists (game sends bot names with # prefix)
    const key = botPersonaName.startsWith('#') ? botPersonaName.slice(1) : botPersonaName;
    
    return botNames[key] || botPersonaName;
  }, [botNames]);

  return { getBotName, loaded };
};
