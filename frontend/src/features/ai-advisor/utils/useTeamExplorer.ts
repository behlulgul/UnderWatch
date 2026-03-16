import { useEffect, useRef, useCallback, useState } from 'react';
import type { HeroesData } from '@/utils/heroHelpers';
import type { PoolCount } from '@/utils/poolCalculator';
import {
  SYNERGY_THRESHOLDS,
  getSynergyLevel,
  scoreTeamSynergy,
  buildRecommendation,
  computeStatBonus,
  type FullTeamRecommendation,
  type PinState,
  type StatPriorities,
} from './advisorCalculator';

// ============================================================
// Simulated Annealing — continuous exploration-exploitation
// ============================================================

const MAX_TEAM = 10;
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

/** Score team: synergy + availability + pin bonus + stat priorities */
function scoreTeamWeighted(
  teamIds: number[],
  heroLookup: Map<number, { keywords: number[]; tier: number }>,
  poolCounts: Map<number, PoolCount>,
  ownedIds: Set<number>,
  pins: PinState,
  heroesData: HeroesData | null,
  priorities: StatPriorities,
): number {
  const synScore = scoreTeamSynergy(teamIds, heroLookup);

  let availSum = 0;
  let availCount = 0;
  for (const uid of teamIds) {
    if (ownedIds.has(uid)) continue;
    const pool = poolCounts.get(uid);
    if (pool && pool.total > 0) availSum += pool.remaining / pool.total;
    availCount++;
  }
  const avgAvail = availCount > 0 ? availSum / availCount : 1;

  let pinBonus = 0;
  if (pins.pinnedSynergies.size > 0) {
    const counts = new Map<number, number>();
    const seen = new Set<number>();
    for (const uid of teamIds) {
      if (seen.has(uid)) continue;
      seen.add(uid);
      const hero = heroLookup.get(uid);
      if (!hero) continue;
      for (const kw of hero.keywords) counts.set(kw, (counts.get(kw) || 0) + 1);
    }
    for (const kw of pins.pinnedSynergies) {
      const count = counts.get(kw) || 0;
      const th = SYNERGY_THRESHOLDS[kw];
      if (th && getSynergyLevel(count, th) > 0) pinBonus += 2;
    }
  }

  // Stat priority bonus
  let statBonus = 0;
  if (heroesData) {
    statBonus = computeStatBonus(teamIds, heroesData, priorities);
  }

  return (synScore + pinBonus + statBonus) * (0.5 + 0.5 * avgAvail);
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
): { recommendation: FullTeamRecommendation | null; iterations: number } {
  const [result, setResult] = useState<FullTeamRecommendation | null>(null);
  const [iterations, setIterations] = useState(0);
  const stateRef = useRef<ExplorerState | null>(null);
  const inputsRef = useRef({ players, privatePlayer, heroesData, poolCounts, pins, priorities });
  inputsRef.current = { players, privatePlayer, heroesData, poolCounts, pins, priorities };

  const heroLookup = useRef(new Map<number, { unitId: number; heroName: string; tier: number; keywords: number[] }>());
  const ownedIds = useRef(new Set<number>());
  const lockedIndices = useRef(new Set<number>());
  const candidateIds = useRef<number[]>([]);

  const resetSeed = useCallback(() => {
    const { players: pl, privatePlayer: pp, heroesData: hd, poolCounts: pc, pins: pn, priorities: pr } = inputsRef.current;
    if (!hd?.heroes || !pp || !pl?.length) return;

    const myPlayer = pl.find(p => p.player_slot === pp.player_slot);
    if (!myPlayer) return;

    const lookup = new Map<number, { unitId: number; heroName: string; tier: number; keywords: number[] }>();
    for (const [key, h] of Object.entries(hd.heroes)) {
      lookup.set(h.id, {
        unitId: h.id,
        heroName: h.displayName?.replace('#dac_hero_name_', '') || key,
        tier: h.draftTier,
        keywords: h.keywords || [],
      });
    }
    heroLookup.current = lookup;

    const owned = new Set<number>();
    for (const u of myPlayer.units || []) owned.add(u.unit_id);
    ownedIds.current = owned;

    // Greedy seed
    const teamIds: number[] = [];
    const locked = new Set<number>();
    const addHero = (uid: number, lock: boolean) => {
      if (teamIds.length >= MAX_TEAM) return;
      teamIds.push(uid);
      if (lock) locked.add(teamIds.length - 1);
    };

    for (const uid of owned) addHero(uid, true);
    for (const uid of pn.pinnedHeroes) {
      if (!teamIds.includes(uid)) {
        const pool = pc.get(uid);
        if (pool && pool.remaining > 0) addHero(uid, true);
      }
    }

    const teamSet = new Set(teamIds);
    while (teamIds.length < MAX_TEAM) {
      let bestId = -1;
      let bestSc = -Infinity;
      for (const [uid, hero] of lookup) {
        if (teamSet.has(uid)) continue;
        const pool = pc.get(uid);
        if (!pool || pool.remaining <= 0) continue;
        const avail = pool.total > 0 ? pool.remaining / pool.total : 0;
        const before = scoreTeamSynergy(teamIds, lookup);
        teamIds.push(uid);
        const after = scoreTeamSynergy(teamIds, lookup);
        teamIds.pop();
        let pinBonus = 1;
        for (const kw of hero.keywords) {
          if (pn.pinnedSynergies.has(kw)) { pinBonus = 2; break; }
        }
        const sc = (after - before) * avail * pinBonus;
        if (sc > bestSc) { bestSc = sc; bestId = uid; }
      }
      if (bestId === -1) break;
      addHero(bestId, false);
      teamSet.add(bestId);
    }

    lockedIndices.current = locked;
    const cands: number[] = [];
    for (const [uid] of lookup) {
      const pool = pc.get(uid);
      if (pool && pool.remaining > 0) cands.push(uid);
    }
    candidateIds.current = cands;

    const score = scoreTeamWeighted(teamIds, lookup, pc, owned, pn, hd, pr);
    stateRef.current = {
      bestTeam: [...teamIds], bestScore: score,
      currentTeam: [...teamIds], currentScore: score,
      temperature: INITIAL_TEMPERATURE, iterations: 0,
    };

    const rec = buildRecommendation(teamIds, lookup, pc, hd, owned, pn, 0);
    setResult(rec);
    setIterations(0);
  }, []);

  useEffect(() => { resetSeed(); }, [players, privatePlayer, heroesData, poolCounts, pins, priorities, resetSeed]);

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
        const newScore = scoreTeamWeighted(newTeam, heroLookup.current, pc, ownedIds.current, pn, hd, pr);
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
          state.bestTeam, heroLookup.current, pc, hd, ownedIds.current, pn, state.iterations
        );
        setResult(rec);
        setIterations(state.iterations);
      }

      rafId = requestAnimationFrame(explore);
    };

    rafId = requestAnimationFrame(explore);
    return () => { cancelled = true; cancelAnimationFrame(rafId); };
  }, [players, privatePlayer, heroesData, poolCounts, pins, priorities]);

  return { recommendation: result, iterations };
}
