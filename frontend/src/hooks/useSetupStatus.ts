import { useCallback, useEffect, useState } from 'react';
import { apiService } from '@/services/api';
import type { SetupStatus } from '@/types';

const POLL_INTERVAL_MS = 5000;
// The game sends a heartbeat every 30s while running, so anything older means the game is closed.
const GAME_ALIVE_WINDOW_MS = 45000;

export type GameLinkState = 'unknown' | 'not-configured' | 'waiting' | 'receiving';

export const getGameLinkState = (status: SetupStatus | null): GameLinkState => {
  if (!status) return 'unknown';
  if (status.last_gsi_update) {
    const age = Date.now() - new Date(status.last_gsi_update).getTime();
    if (age < GAME_ALIVE_WINDOW_MS) return 'receiving';
  }
  return status.config_installed ? 'waiting' : 'not-configured';
};

export const useSetupStatus = () => {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await apiService.getSetupStatus());
      setError(null);
    } catch {
      setError('Cannot reach UnderWatch. Make sure the app is running.');
    }
  }, []);

  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [refresh]);

  return { status, error, refresh, setStatus, gameLink: getGameLinkState(status) };
};
