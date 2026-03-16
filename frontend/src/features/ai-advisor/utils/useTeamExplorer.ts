import { useEffect, useRef, useCallback, useState } from 'react';
import type { HeroesData } from '@/utils/heroHelpers';
import type { PoolCount } from '@/utils/poolCalculator';
import {
  scoreTeamWithPower,
  buildRecommendation,
  type FullTeamRecommendation,
  type PinState,
  type StatPriorities,
} from './advisorCalculator';

// ============================================================
// Simulated Annealing — continuous exploration-exploitation
// ============================================================

const ENDGAME_TEAM_SIZE = 10;
const INITIAL_TEMPERATURE = 2.0;
const COOLING_RATE = 0.9995;
const MIN_TEMPERATURE = 0.01;
const BATCH_SIZE = 20;

interface ExplorerState {
  bestTeam: number[];
  bestScore: number;
  currentTeam: number[];
  currentScore: number;
  temperature: number;
  iterations: number;
}

function mutate(
  team: number[],
  lockedIndices: Set<number>,
  candidateIds: number[],
): number[] {
  if (candidateIds.length === 0) return team;
  const swappable = team.map((_, i) => i).filter(i => !lockedIndices.has(i));
  if (swappable.length === 0) return team;

  const slotIdx = swappable[Math.floor(Math.random() * swappable.length)];
  if (slotIdx === undefined) return team;
  const teamSet = new Set(team);

  let attempts = 0;
  let newId: number = candidateIds[0] ?? -1;
  do {
    const idx = Math.floor(Math.random() * candidateIds.length);
    newId = candidateIds[idx] ?? -1;
    attempts++;
  } while ((newId === -1 || teamSet.has(newId)) && attempts < 50);
  if (newId === -1 || teamSet.has(newId)) return team;

  const newTeam = [...team];
  newTeam[slotIdx] = newId;
  return newTeam;
}

// ============================================================
// Hook
// ============================================================

export function useTeamExplorer(
  players: import('@/types').PlayerState[] | null,
  privatePlayer: import('@/types').PrivatePlayerState | null,
  heroesData: HeroesData | null,
  poolCounts: Map<number, PoolCount>,
  pins: PinState,
  priorities: StatPriorities,
  teamSize: number = ENDGAME_TEAM_SIZE,
): { recommendation: FullTeamRecommendation | null; iterations: number } {
  const [result, setResult] = useState<FullTeamRecommendation | null>(null);
  const [iterations, setIterations] = useState(0);
  const stateRef = useRef<ExplorerState | null>(null);
  const inputsRef = useRef({ players, privatePlayer, heroesData, poolCounts, pins, priorities, teamSize });
  inputsRef.current = { players, privatePlayer, heroesData, poolCounts, pins, priorities, teamSize };

  const heroLookup = useRef(new Map<number, { unitId: number; heroName: string; tier: number; keywords: number[] }>());
  const ownedIds = useRef(new Set<number>());
  const ownedCopiesRef = useRef(new Map<number, number>());
  const playerLevelRef = useRef(1);
  const lockedIndices = useRef(new Set<number>());
  const candidateIds = useRef<number[]>([]);
  const rollBudgetRef = useRef(30);

  const resetSeed = useCallback(() => {
    const { players: pl, privatePlayer: pp, heroesData: hd, poolCounts: pc, pins: pn, priorities: pr, teamSize: ts } = inputsRef.current;
    if (!hd?.heroes || !pp || !pl?.length) return;

    const myPlayer = pl.find(p => p.player_slot === pp.player_slot);
    if (!myPlayer) return;
    playerLevelRef.current = myPlayer.level ?? 1;
    const isNowMode = ts < ENDGAME_TEAM_SIZE;
    const effectiveMinLevel = isNowMode ? playerLevelRef.current : playerLevelRef.current;

    // --- ROLL BUDGET ---
    if (isNowMode) {
      // NOW: only simulate ~5 upcoming shops
      rollBudgetRef.current = 5;
    } else {
      // END: estimate remaining rounds from total HP across all players
      // 8 players × 100 HP = 800 max. Damage per round increases with game progress.
      const currentRound = myPlayer.wins + myPlayer.losses + 1;
      const alivePlayers = pl.filter(p => (p.health ?? 0) > 0).length;
      const totalHP = pl.reduce((sum, p) => sum + Math.max(0, p.health ?? 0), 0);
      // Average damage per loss ≈ 2 + round * 0.5 (accelerates over the game)
      const avgDmgPerLoss = 2 + currentRound * 0.5;
      // Each round ~half the alive players lose, each takes avgDmg
      const dmgPerRound = Math.max(1, (alivePlayers / 2) * avgDmgPerLoss);
      const estimatedRoundsLeft = Math.max(5, Math.ceil(totalHP / dmgPerRound));
      // Each round = 1 free shop + assume ~0.3 rerolls per round on average
      rollBudgetRef.current = Math.min(40, Math.round(estimatedRoundsLeft * 1.3));
    }

    const lookup = new Map<number, { unitId: number; heroName: string; tier: number; keywords: number[] }>();
    for (const [key, h] of Object.entries(hd.heroes)) {
      // Skip underlords, contraptions, and heroes without synergy keywords
      if (!h.keywords || h.keywords.length === 0) continue;
      if (key.startsWith('build_')) continue;
      // Underlords have id >= 1000 (annexis=1001, jull=1002, enno=1003, hobgen=1004)
      if (h.id >= 1000) continue;
      if (h.draftTier < 1 || h.draftTier > 5) continue; // Only real heroes (tier 1-5)
      lookup.set(h.id, {
        unitId: h.id,
        heroName: h.displayName?.replace('#dac_hero_name_', '') || key,
        tier: h.draftTier,
        keywords: h.keywords,
      });
    }
    heroLookup.current = lookup;

    // Build owned set AND copies map (rank → copies: 1★=1, 2★=3, 3★=9)
    // Only include owned heroes that exist in the lookup (skip wraiths/contraptions)
    const owned = new Set<number>();
    const copies = new Map<number, number>();
    for (const u of myPlayer.units || []) {
      if (!lookup.has(u.unit_id)) continue; // skip non-hero units
      owned.add(u.unit_id);
      const rank = u.rank ?? 1;
      const unitCopies = Math.pow(3, rank - 1); // 1★=1, 2★=3, 3★=9
      copies.set(u.unit_id, (copies.get(u.unit_id) ?? 0) + unitCopies);
    }
    ownedIds.current = owned;
    ownedCopiesRef.current = copies;

    // Greedy seed — owned heroes start in team but are NOT locked (can be swapped out)
    const teamIds: number[] = [];
    const locked = new Set<number>();

    // Add owned heroes first (not locked — advisor can suggest selling them)
    for (const uid of owned) {
      if (teamIds.length >= ts) break;
      teamIds.push(uid);
    }

    // Add pinned heroes (locked = user explicitly wants them)
    for (const uid of pn.pinnedHeroes) {
      if (teamIds.length >= ts) break;
      if (teamIds.includes(uid)) {
        // Already in team from owned, lock it
        locked.add(teamIds.indexOf(uid));
        continue;
      }
      const pool = pc.get(uid);
      if (pool && pool.remaining > 0) {
        teamIds.push(uid);
        locked.add(teamIds.length - 1);
      }
    }

    // Fill remaining with greedy picks using scoreTeamWithPower
    const teamSet = new Set(teamIds);
    while (teamIds.length < ts) {
      let bestId = -1;
      let bestSc = -Infinity;
      for (const [uid] of lookup) {
        if (teamSet.has(uid)) continue;
        const pool = pc.get(uid);
        if (!pool || pool.remaining <= 0) continue;
        const candidateTeam = [...teamIds, uid];
        const sc = hd ? scoreTeamWithPower(candidateTeam, hd, pc, pr, copies, effectiveMinLevel, rollBudgetRef.current) : 0;
        if (sc > bestSc) { bestSc = sc; bestId = uid; }
      }
      if (bestId === -1) break;
      teamIds.push(bestId);
      teamSet.add(bestId);
    }

    lockedIndices.current = locked;
    const cands: number[] = [];
    for (const [uid] of lookup) {
      const pool = pc.get(uid);
      if (pool && pool.remaining > 0) cands.push(uid);
    }
    candidateIds.current = cands;

    // Score with the new power-based scoring
    const score = hd ? scoreTeamWithPower(teamIds, hd, pc, pr, copies, effectiveMinLevel, rollBudgetRef.current) : 0;
    stateRef.current = {
      bestTeam: [...teamIds], bestScore: score,
      currentTeam: [...teamIds], currentScore: score,
      temperature: INITIAL_TEMPERATURE, iterations: 0,
    };

    if (hd) {
      const rec = buildRecommendation(teamIds, lookup, pc, hd, owned, pn, 0, copies, effectiveMinLevel);
      setResult(rec);
    }
    setIterations(0);
  }, []);

  useEffect(() => { resetSeed(); }, [players, privatePlayer, heroesData, poolCounts, pins, priorities, teamSize, resetSeed]);

  useEffect(() => {
    let cancelled = false;
    let rafId: number;

    const explore = () => {
      if (cancelled) return;
      const state = stateRef.current;
      if (!state) { rafId = requestAnimationFrame(explore); return; }
      const { poolCounts: pc, pins: pn, heroesData: hd, priorities: pr } = inputsRef.current;

      for (let i = 0; i < BATCH_SIZE; i++) {
        const newTeam = mutate(state.currentTeam, lockedIndices.current, candidateIds.current);
        const newScore = hd ? scoreTeamWithPower(newTeam, hd, pc, pr, ownedCopiesRef.current, playerLevelRef.current, rollBudgetRef.current) : 0;
        const delta = newScore - state.currentScore;

        if (delta > 0 || Math.random() < Math.exp(delta / state.temperature)) {
          state.currentTeam = newTeam;
          state.currentScore = newScore;
        }
        if (state.currentScore > state.bestScore) {
          state.bestTeam = [...state.currentTeam];
          state.bestScore = state.currentScore;
        }
        state.temperature = Math.max(MIN_TEMPERATURE, state.temperature * COOLING_RATE);
        state.iterations++;
      }

      if (state.iterations % 500 < BATCH_SIZE && hd) {
        const rec = buildRecommendation(
          state.bestTeam, heroLookup.current, pc, hd, ownedIds.current, pn, state.iterations, ownedCopiesRef.current, playerLevelRef.current
        );
        setResult(rec);
        setIterations(state.iterations);
      }

      rafId = requestAnimationFrame(explore);
    };

    rafId = requestAnimationFrame(explore);
    return () => { cancelled = true; cancelAnimationFrame(rafId); };
  }, [players, privatePlayer, heroesData, poolCounts, pins, priorities, teamSize]);

  return { recommendation: result, iterations };
}
