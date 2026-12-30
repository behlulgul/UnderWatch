import { useEffect, useLayoutEffect, useRef, useCallback, useState } from 'react';
import type { HeroesData } from '@/utils/heroHelpers';
import type { PoolCount } from '@/utils/poolCalculator';
import type { Build } from '@/types';
import { getHeroName } from '@/utils/heroHelpers';
import type { ExplorerInMessage, ExplorerProgressMessage } from './teamExplorer.worker';
import { buildFocusBonus, buildTargetCopies, targetTeam } from './buildDecisions';
import { sameAnalysis, type AnalysisMetadata } from '../engine/advisorContext';
import {
  createTeamScorer,
  buildRecommendation,
  type FullTeamRecommendation,
  type PinState,
  type StatPriorities,
} from './advisorCalculator';

const ENDGAME_TEAM_SIZE = 10;
const INITIAL_TEMPERATURE = 2.0;

interface ExplorerState {
  bestTeam: number[];
  bestScore: number;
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
  targetBuild: Build | null = null,
  currentTeam = teamSize < ENDGAME_TEAM_SIZE,
  resetKey = 0,
  analysis: AnalysisMetadata | null = null,
): { recommendation: FullTeamRecommendation | null; iterations: number } {
  const [result, setResult] = useState<FullTeamRecommendation | null>(null);
  const [iterations, setIterations] = useState(0);
  const stateRef = useRef<ExplorerState | null>(null);
  const inputsRef = useRef({ players, privatePlayer, heroesData, poolCounts, pins, priorities, teamSize, targetBuild, currentTeam, resetKey, analysis });
  inputsRef.current = { players, privatePlayer, heroesData, poolCounts, pins, priorities, teamSize, targetBuild, currentTeam, resetKey, analysis };
  const resultRef = useRef(result);
  resultRef.current = result;
  const jobInputsRef = useRef(inputsRef.current);
  const resultInputsRef = useRef(inputsRef.current);
  const jobAnalysisRef = useRef<AnalysisMetadata | null>(null);
  const seedIdentityRef = useRef<AnalysisMetadata | null>(null);
  const sameSearchSettings = (left: typeof inputsRef.current, right: typeof inputsRef.current) =>
    left.pins === right.pins && left.priorities === right.priorities && left.teamSize === right.teamSize &&
    left.targetBuild === right.targetBuild && left.currentTeam === right.currentTeam && left.resetKey === right.resetKey;

  const heroLookup = useRef(new Map<number, { unitId: number; heroName: string; tier: number; keywords: number[] }>());
  const ownedIds = useRef(new Set<number>());
  const ownedCopiesRef = useRef(new Map<number, number>());
  const ownedRanksRef = useRef(new Map<number, number>());
  const playerLevelRef = useRef(1);
  const rollBudgetRef = useRef(30);
  const boardIdsRef = useRef(new Set<number>());
  const shopIdsRef = useRef(new Set<number>());
  const isNowModeRef = useRef(false);
  const workerRef = useRef<Worker | null>(null);
  const jobIdRef = useRef(0);
  const jobPoolCountsRef = useRef<Map<number, PoolCount>>(new Map());
  /** Inputs of the last search - updates that don't change them (e.g. other players' HP) don't restart it. */
  const signatureRef = useRef('');
  const targetSignatureRef = useRef<string | null>(null);
  const resetKeyRef = useRef(resetKey);
  const startedRef = useRef(false);

  const resetSeed = useCallback(() => {
    const { players: pl, privatePlayer: pp, heroesData: hd, poolCounts: pc, pins: pn, priorities: pr, teamSize: ts, targetBuild: target, currentTeam: isNowMode, analysis: metadata } = inputsRef.current;
    const stamp = (value: FullTeamRecommendation): FullTeamRecommendation => {
      resultInputsRef.current = inputsRef.current;
      return { ...value, analysis: metadata ?? undefined };
    };
    if (metadata && seedIdentityRef.current &&
        (metadata.matchId !== seedIdentityRef.current.matchId || metadata.gameDataVersion !== seedIdentityRef.current.gameDataVersion)) {
      stateRef.current = null;
      signatureRef.current = '';
    }
    seedIdentityRef.current = metadata;
    if (!hd?.heroes || !pp || !pl?.length) {
      signatureRef.current = '';
      stateRef.current = null;
      ++jobIdRef.current;
      workerRef.current?.postMessage({ type: 'stop' } satisfies ExplorerInMessage);
      setResult(null);
      setIterations(0);
      return;
    }

    const myPlayer = pl.find(p => p.player_slot === pp.player_slot);
    if (!myPlayer) {
      signatureRef.current = '';
      stateRef.current = null;
      ++jobIdRef.current;
      workerRef.current?.postMessage({ type: 'stop' } satisfies ExplorerInMessage);
      setResult(null);
      return;
    }
    playerLevelRef.current = myPlayer.level ?? 1;
    isNowModeRef.current = isNowMode;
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
        heroName: getHeroName(h),
        tier: h.draftTier,
        keywords: h.keywords,
      });
    }
    heroLookup.current = lookup;

    // Build owned set, copies map AND ranks map
    // Only include owned heroes that exist in the lookup (skip wraiths/contraptions)
    const owned = new Set<number>();
    const copies = new Map<number, number>();
    const ranks = new Map<number, number>(); // unit_id → max rank (1/2/3)
    for (const u of myPlayer.units || []) {
      if (!lookup.has(u.unit_id)) continue; // skip non-hero units
      owned.add(u.unit_id);
      const rank = u.rank ?? 1;
      const unitCopies = Math.pow(3, rank - 1); // 1★=1, 2★=3, 3★=9
      copies.set(u.unit_id, (copies.get(u.unit_id) ?? 0) + unitCopies);
      ranks.set(u.unit_id, Math.max(ranks.get(u.unit_id) ?? 0, rank));
    }
    ownedIds.current = owned;
    ownedCopiesRef.current = copies;
    ownedRanksRef.current = ranks;

    // Build board & shop ID sets
    const boardSet = new Set<number>();
    const shopSet = new Set<number>();
    for (const u of myPlayer.units || []) {
      if (!lookup.has(u.unit_id)) continue;
      if (u.position.y >= 0) boardSet.add(u.unit_id); // y >= 0 = on the board
    }
    if (pp?.shop_units) {
      for (const su of pp.shop_units) {
        if (lookup.has(su.unit_id)) shopSet.add(su.unit_id);
      }
    }
    boardIdsRef.current = boardSet;
    shopIdsRef.current = shopSet;

    const targetIds = target ? targetTeam(target, new Set(lookup.keys())) : [];
    const flexibleIds = target?.flexibleHeroes?.filter(id => lookup.has(id) && !targetIds.includes(id)) ?? [];
    const targetSignature = JSON.stringify([target?.id ?? null, targetIds, flexibleIds, target ? [...buildTargetCopies(target)] : []]);
    if (targetSignatureRef.current !== null && targetSignatureRef.current !== targetSignature) stateRef.current = null;
    targetSignatureRef.current = targetSignature;
    const neededForBoard = Math.min(ts, targetIds.length);
    const targetOwned = targetIds.filter(id => owned.has(id)).length;
    const focusScale = isNowMode && neededForBoard > 0 ? 0.1 + 0.1 * Math.min(1, targetOwned / neededForBoard) : 1;
    const signature = JSON.stringify([
      metadata?.gameDataVersion,
      ts, isNowMode, effectiveMinLevel, target && !isNowMode ? 0 : rollBudgetRef.current,
      [...copies], [...ranks], [...boardSet], [...shopSet],
      [...lookup.keys()].map(uid => pc.get(uid)?.remaining ?? 0),
      [...pn.pinnedHeroes], [...pn.pinnedSynergies], pr, target?.id, targetIds, flexibleIds,
      target ? [...buildTargetCopies(target)] : [],
    ]);
    if (signature === signatureRef.current && stateRef.current) {
      if (!sameSearchSettings(inputsRef.current, resultInputsRef.current) ||
          (metadata && (!resultRef.current?.analysis || !sameAnalysis(metadata, resultRef.current.analysis)))) {
        ++jobIdRef.current;
        workerRef.current?.postMessage({ type: 'stop' } satisfies ExplorerInMessage);
        // Identical search inputs can be reused, but an old job cannot publish into a new snapshot.
        setResult(stamp(buildRecommendation(
          stateRef.current.bestTeam, lookup, pc, hd, owned, pn, 0, copies, effectiveMinLevel,
          boardSet, shopSet, isNowMode, ranks, target && !isNowMode ? buildTargetCopies(target) : undefined
        )));
        setIterations(0);
      }
      return;
    }
    signatureRef.current = signature;
    const baseScorer = createTeamScorer(hd, pc, pr, copies, effectiveMinLevel, rollBudgetRef.current, isNowMode, ranks);
    const targetSet = new Set(targetIds);
    const flexibleSet = new Set(flexibleIds);
    const scorer = (team: number[]) => baseScorer(team) + buildFocusBonus(team, targetSet, flexibleSet, focusScale);

    if (target && !isNowMode) {
      ++jobIdRef.current;
      workerRef.current?.postMessage({ type: 'stop' } satisfies ExplorerInMessage);
      stateRef.current = { bestTeam: targetIds, bestScore: scorer(targetIds) };
      setResult(stamp(buildRecommendation(targetIds, lookup, pc, hd, owned, pn, 0, copies, effectiveMinLevel, boardSet, shopSet, false, ranks, buildTargetCopies(target))));
      setIterations(0);
      return;
    }

    // --- WARM START: reuse previous best team if available ---
    // Most state changes (buy/sell/shop refresh) only affect 1-2 units,
    // so the previous best team is likely still close to optimal.
    const prevBest = stateRef.current?.bestTeam;
    const validCandidateSet = new Set(isNowMode
      ? [...owned, ...Array.from(shopSet).filter(id => !owned.has(id))]
      : Array.from(lookup.keys()).filter(uid => { const p = pc.get(uid); return p && p.remaining > 0; })
    );

    const teamIds: number[] = [];
    const locked = new Set<number>();
    let isWarmStart = false;

    // Reserve slots for pins before filling from the previous result.
    for (const uid of pn.pinnedHeroes) {
      if (teamIds.length >= ts) break;
      if (validCandidateSet.has(uid)) {
        teamIds.push(uid);
        locked.add(teamIds.length - 1);
      }
    }

    if (prevBest && prevBest.length > 0) {
      // Carry over members that are still valid in the current candidate pool
      for (const uid of prevBest) {
        if (teamIds.length >= ts) break;
        if (!validCandidateSet.has(uid)) continue; // unit no longer available
        if (!teamIds.includes(uid)) {
          teamIds.push(uid);
          // If pinned, lock it
          if (pn.pinnedHeroes.has(uid)) locked.add(teamIds.length - 1);
        }
      }
      isWarmStart = teamIds.length > 0;
    }

    // If not warm-started (first run), add owned heroes as initial seed
    if (!isWarmStart) {
      for (const uid of owned) {
        if (teamIds.length >= ts) break;
        if (!teamIds.includes(uid)) teamIds.push(uid);
      }
    }

    // Fill remaining slots with greedy picks
    const teamSet = new Set(teamIds);
    const greedyCandidates = isNowMode
      ? [...owned, ...Array.from(shopSet).filter(id => !owned.has(id))]
      : Array.from(lookup.keys());
    while (teamIds.length < ts) {
      let bestId = -1;
      let bestSc = -Infinity;
      for (const uid of greedyCandidates) {
        if (teamSet.has(uid)) continue;
        if (!isNowMode) {
          const pool = pc.get(uid);
          if (!pool || pool.remaining <= 0) continue;
        }
        const candidateTeam = [...teamIds, uid];
        const sc = scorer(candidateTeam);
        if (sc > bestSc) { bestSc = sc; bestId = uid; }
      }
      if (bestId === -1) break;
      teamIds.push(bestId);
      teamSet.add(bestId);
    }

    // Candidate IDs for simulated annealing mutations
    const cands: number[] = [];
    if (isNowMode) {
      // NOW mode: only owned + shop units
      for (const uid of owned) cands.push(uid);
      for (const uid of shopSet) {
        if (!owned.has(uid)) cands.push(uid);
      }
    } else {
      // END mode: any hero with remaining pool
      for (const [uid] of lookup) {
        const pool = pc.get(uid);
        if (pool && pool.remaining > 0) cands.push(uid);
      }
    }

    const score = scorer(teamIds);
    stateRef.current = { bestTeam: [...teamIds], bestScore: score };
    jobPoolCountsRef.current = pc;

    // Show the greedy team immediately; the worker refines it in the background.
    setResult(stamp(buildRecommendation(teamIds, lookup, pc, hd, owned, pn, 0, copies, effectiveMinLevel, boardSet, shopSet, isNowMode, ranks)));
    setIterations(0);

    const jobId = ++jobIdRef.current;
    jobInputsRef.current = inputsRef.current;
    jobAnalysisRef.current = metadata;
    const msg: ExplorerInMessage = {
      type: 'start',
      jobId,
      analysis: metadata,
      team: teamIds,
      // Warm start: lower temperature since we're already near optimal
      temperature: isWarmStart ? INITIAL_TEMPERATURE * 0.3 : INITIAL_TEMPERATURE,
      locked: [...locked],
      candidates: cands,
      poolCounts: [...pc],
      priorities: pr,
      ownedCopies: [...copies],
      ownedRanks: [...ranks],
      minLevel: effectiveMinLevel,
      rollBudget: rollBudgetRef.current,
      isNowMode,
      targetIds: target ? targetIds : [],
      flexibleIds,
      focusScale,
    };
    workerRef.current?.postMessage(msg);
  }, []);

  useEffect(() => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./teamExplorer.worker.ts', import.meta.url), { type: 'module' });
    } catch (error) {
      console.error('Team optimizer worker unavailable; using the initial greedy estimate.', error);
      startedRef.current = true;
      resetSeed();
      return;
    }
    worker.onmessage = (e: MessageEvent<ExplorerProgressMessage>) => {
      const m = e.data;
      if (m.type !== 'progress' || m.jobId !== jobIdRef.current) return;
      const currentInputs = inputsRef.current;
      const jobInputs = jobInputsRef.current;
      if (currentInputs.pins !== jobInputs.pins || currentInputs.priorities !== jobInputs.priorities ||
          currentInputs.teamSize !== jobInputs.teamSize || currentInputs.targetBuild !== jobInputs.targetBuild ||
          currentInputs.currentTeam !== jobInputs.currentTeam || currentInputs.resetKey !== jobInputs.resetKey ||
          (currentInputs.analysis && (!m.analysis || !sameAnalysis(m.analysis, currentInputs.analysis)))) return;
      const { pins: pn, heroesData: hd } = inputsRef.current;
      setIterations(m.iterations);
      const state = stateRef.current;
      if (!hd || !state || m.bestScore <= state.bestScore) return;
      stateRef.current = { bestTeam: m.bestTeam, bestScore: m.bestScore };
      resultInputsRef.current = jobInputs;
      setResult({ ...buildRecommendation(
        m.bestTeam, heroLookup.current, jobPoolCountsRef.current, hd, ownedIds.current, pn, m.iterations, ownedCopiesRef.current, playerLevelRef.current,
        boardIdsRef.current, shopIdsRef.current, isNowModeRef.current, ownedRanksRef.current
      ), analysis: jobAnalysisRef.current ?? undefined });
    };
    worker.onerror = (error) => console.error('Team optimizer worker failed; keeping the initial estimate.', error.message);
    workerRef.current = worker;
    if (inputsRef.current.heroesData) worker.postMessage({ type: 'data', heroesData: inputsRef.current.heroesData } satisfies ExplorerInMessage);
    // Force the next reset to post a job to the new worker.
    signatureRef.current = '';
    startedRef.current = true;
    resetSeed();
    return () => {
      startedRef.current = false;
      worker.terminate();
      workerRef.current = null;
    };
  }, [resetSeed]);

  useEffect(() => {
    if (heroesData) workerRef.current?.postMessage({ type: 'data', heroesData } satisfies ExplorerInMessage);
  }, [heroesData]);

  // Before paint, so a new snapshot is never shown next to the previous snapshot's team.
  useLayoutEffect(() => {
    if (!startedRef.current) return; // the worker effect above runs the first search
    if (resetKeyRef.current !== resetKey) {
      resetKeyRef.current = resetKey;
      stateRef.current = null;
      signatureRef.current = '';
    }
    resetSeed();
  }, [players, privatePlayer, heroesData, poolCounts, pins, priorities, teamSize, targetBuild, currentTeam, resetKey,
    analysis?.snapshotId, analysis?.configVersion, analysis?.gameDataVersion, analysis?.selectedBuildId, resetSeed]);
  // A new snapshot is re-stamped by the effect right after this render. Until then keep showing the team
  // for the same match, settings and build: returning null here blanked and remounted the whole optimizer
  // on every game update, closing open details and resetting scroll and focus.
  const stamped = result?.analysis;
  const currentResult = sameSearchSettings(inputsRef.current, resultInputsRef.current) &&
    (!analysis || (stamped && stamped.matchId === analysis.matchId && stamped.gameDataVersion === analysis.gameDataVersion &&
      stamped.configVersion === analysis.configVersion && stamped.selectedBuildId === analysis.selectedBuildId)) ? result : null;
  return { recommendation: currentResult, iterations: currentResult ? iterations : 0 };
}
