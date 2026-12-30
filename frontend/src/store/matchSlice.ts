import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { MatchData, PlayerState, PrivatePlayerState, RoundInfo, MatchInfo, CombatResult, ShopHistoryEntry } from '@/types';

interface MatchState {
  currentMatch: MatchInfo | null;
  players: PlayerState[];
  privatePlayer: PrivatePlayerState | null;
  privatePlayerAccountId: number | null;  // Resolved by backend (player_slot matching)
  currentRound: RoundInfo;
  lastUpdate: number | null;
  snapshotRevision: number;
  snapshotWarnings: string[];
  combatHistory: Record<number, CombatResult[]>;  // account_id -> CombatResult[]
  shopHistory: ShopHistoryEntry[];
  combatDisplayMode: 'revealing' | 'main';
}

// Load mode from localStorage or default to 'main'
const getInitialMode = (): 'revealing' | 'main' => {
  try {
    const saved = localStorage.getItem('combatDisplayMode');
    if (saved === 'revealing' || saved === 'main') {
      return saved;
    }
  } catch (e) {
    // localStorage not available, use default
  }
  return 'main';
};

const initialState: MatchState = {
  currentMatch: null,
  players: [],
  privatePlayer: null,
  privatePlayerAccountId: null,
  currentRound: {
    round_number: 1,
    round_phase: 'prep',
  },
  lastUpdate: null,
  snapshotRevision: 0,
  snapshotWarnings: [],
  combatHistory: {},
  shopHistory: [],
  combatDisplayMode: getInitialMode(),
};

const matchSlice = createSlice({
  name: 'match',
  initialState,
  reducers: {
    updateMatch: (state, action: PayloadAction<MatchData>) => {
      const payload = action.payload;
      const matchIdChanged = state.currentMatch?.match_id != null && payload.match.match_id !== state.currentMatch.match_id;
      // Unchanged values keep their reference so memoized components skip re-rendering.
      if (state.snapshotWarnings.length) state.snapshotWarnings = [];
      if (state.lastUpdate !== null && payload.timestamp < state.lastUpdate) {
        state.snapshotWarnings = ['Ignored an older match update.'];
        return;
      }

      if (matchIdChanged) {
        state.shopHistory = [];
      }
      const previousPlayers = matchIdChanged ? [] : state.players;
      const previousPrivate = matchIdChanged ? null : state.privatePlayer;
      const accept = <T extends { sequence_number: number }>(incoming: T, previous: T | undefined | null, label: string): T => {
        if (previous && Number.isInteger(previous.sequence_number) && Number.isInteger(incoming.sequence_number) &&
            incoming.sequence_number < previous.sequence_number) {
          state.snapshotWarnings.push(`Ignored an older ${label} sequence.`);
          return previous;
        }
        if (previous && Number.isInteger(previous.sequence_number) && incoming.sequence_number === previous.sequence_number) return previous;
        return incoming;
      };
      const current = state.currentMatch;
      if (!current || current.match_id !== payload.match.match_id || current.started_at !== payload.match.started_at ||
          current.player_count !== payload.match.player_count) {
        state.currentMatch = payload.match;
      }
      const nextPlayers = payload.public_player_states.map((player) =>
        accept(player, previousPlayers.find((p) => p.player_slot === player.player_slot), `player ${player.player_slot}`));
      if (nextPlayers.length !== state.players.length || nextPlayers.some((player, i) => player !== state.players[i])) {
        state.players = nextPlayers;
      }
      state.privatePlayer = payload.private_player_state
        ? accept(payload.private_player_state,
          previousPrivate?.player_slot === payload.private_player_state.player_slot ? previousPrivate : null, 'shop')
        : null;
      state.privatePlayerAccountId = payload.private_player_account_id ?? null;
      if (state.currentRound.round_number !== payload.current_round.round_number ||
          state.currentRound.round_phase !== payload.current_round.round_phase) {
        state.currentRound = payload.current_round;
      }
      state.lastUpdate = payload.timestamp;
      state.snapshotRevision++;

      // Append current shop to history if this generation not already present
      const pp = state.privatePlayer;
      if (pp?.shop_units != null && pp.shop_generation_id != null) {
        const alreadyHas = state.shopHistory.some((e) => e.generationId === pp.shop_generation_id);
        if (!alreadyHas) {
          state.shopHistory.push({
            generationId: pp.shop_generation_id,
            shopUnits: [...pp.shop_units],
          });
        }
      }

      // Merge new combat results into history
      if (payload.combat_results) {
        for (const [accountIdStr, newCombats] of Object.entries(payload.combat_results)) {
          const accountId = Number(accountIdStr);
          if (!state.combatHistory[accountId]) {
            state.combatHistory[accountId] = [];
          }
          // Append new combats (backend sends only new ones)
          state.combatHistory[accountId].push(...newCombats);
        }
      }
    },
    clearMatch: (state) => {
      state.currentMatch = null;
      state.players = [];
      state.privatePlayer = null;
      state.privatePlayerAccountId = null;
      state.currentRound = {
        round_number: 1,
        round_phase: 'prep',
      };
      state.lastUpdate = null;
      state.snapshotRevision++;
      state.snapshotWarnings = [];
      state.combatHistory = {};
      state.shopHistory = [];
    },
    abandonMatch: (state) => {
      // Frontend is stateless - clear all match data when match is abandoned
      // Backend is the source of truth for all historical data
      state.currentMatch = null;
      state.players = [];
      state.privatePlayer = null;
      state.privatePlayerAccountId = null;
      state.currentRound = {
        round_number: 1,
        round_phase: 'prep',
      };
      state.lastUpdate = null;
      state.snapshotRevision++;
      state.snapshotWarnings = [];
      state.combatHistory = {};
      state.shopHistory = [];
    },
    setShopHistory: (state, action: PayloadAction<ShopHistoryEntry[]>) => {
      state.shopHistory = action.payload;
    },
    setCombatHistory: (state, action: PayloadAction<Record<number, CombatResult[]>>) => {
      // Set full combat history (e.g., from API fetch on refresh)
      state.combatHistory = action.payload;
    },
    setCombatDisplayMode: (state, action: PayloadAction<'revealing' | 'main'>) => {
      state.combatDisplayMode = action.payload;
      // Persist to localStorage
      try {
        localStorage.setItem('combatDisplayMode', action.payload);
      } catch (e) {
        // localStorage not available, ignore
      }
    },
  },
});

export const { updateMatch, clearMatch, abandonMatch, setCombatHistory, setShopHistory, setCombatDisplayMode } = matchSlice.actions;
export default matchSlice.reducer;

