/// <reference lib="webworker" />
/**
 * Team explorer (simulated annealing) running off the UI thread. Browsers pause
 * requestAnimationFrame for hidden tabs, so a worker keeps searching while you are in the game,
 * and it runs at full speed instead of a few iterations per frame.
 */
import type { HeroesData } from '@/utils/heroHelpers';
import type { PoolCount } from '@/utils/poolCalculator';
import { createTeamScorer, type StatPriorities } from './advisorCalculator';
import { buildFocusBonus } from './buildDecisions';
import type { AnalysisIdentity } from '../engine/advisorContext';

export interface ExplorerStartMessage {
  type: 'start';
  jobId: number;
  analysis: AnalysisIdentity | null;
  team: number[];
  temperature: number;
  locked: number[];
  candidates: number[];
  poolCounts: [number, PoolCount][];
  priorities: StatPriorities;
  ownedCopies: [number, number][];
  ownedRanks: [number, number][];
  minLevel: number;
  rollBudget: number;
  isNowMode: boolean;
  targetIds: number[];
  flexibleIds: number[];
  focusScale: number;
}

export type ExplorerInMessage = { type: 'data'; heroesData: HeroesData } | ExplorerStartMessage | { type: 'stop' };

export interface ExplorerProgressMessage {
  type: 'progress';
  jobId: number;
  analysis: AnalysisIdentity | null;
  bestTeam: number[];
  bestScore: number;
  iterations: number;
  done: boolean;
}

const COOLING_RATE = 0.9995;
const MIN_TEMPERATURE = 0.01;
/** Stop once cooled down and no better team was found for this many iterations. */
const CONVERGED_AFTER = 3000;
/** Hard cap so a search always finishes quickly. */
const MAX_ITERATIONS = 60000;
/** Work per slice before yielding to receive new messages. */
const SLICE_MS = 12;
/** Minimum time between progress messages (the UI re-renders on each). */
const PUBLISH_MS = 60;

let heroesData: HeroesData | null = null;

interface Job {
  id: number;
  analysis: AnalysisIdentity | null;
  score: (team: number[]) => number;
  locked: Set<number>;
  candidates: number[];
  currentTeam: number[];
  currentScore: number;
  bestTeam: number[];
  bestScore: number;
  temperature: number;
  iterations: number;
  lastImprovement: number;
  lastPublish: number;
  publishedScore: number;
  maxIterations: number;
  random: () => number;
}

/** Deterministic generator (mulberry32) seeded from the search inputs, so the same game state gives the same team. */
const seededRandom = (seedText: string) => {
  let seed = 2166136261;
  for (let i = 0; i < seedText.length; i++) seed = Math.imul(seed ^ seedText.charCodeAt(i), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

let job: Job | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

const mutate = (team: number[], locked: Set<number>, candidates: number[], random: () => number): number[] => {
  if (candidates.length === 0) return team;
  const swappable: number[] = [];
  for (let i = 0; i < team.length; i++) if (!locked.has(i)) swappable.push(i);
  if (swappable.length === 0) return team;
  const slot = swappable[Math.floor(random() * swappable.length)]!;
  const teamSet = new Set(team);
  let newId = -1;
  for (let attempts = 0; attempts < 50; attempts++) {
    newId = candidates[Math.floor(random() * candidates.length)] ?? -1;
    if (newId !== -1 && !teamSet.has(newId)) break;
  }
  if (newId === -1 || teamSet.has(newId)) return team;
  const next = team.slice();
  next[slot] = newId;
  return next;
};

const publish = (j: Job, done: boolean) => {
  const msg: ExplorerProgressMessage = { type: 'progress', jobId: j.id, analysis: j.analysis, bestTeam: j.bestTeam, bestScore: j.bestScore, iterations: j.iterations, done };
  j.lastPublish = performance.now();
  j.publishedScore = j.bestScore;
  postMessage(msg);
};

const run = () => {
  timer = null;
  const j = job;
  if (!j) return;
  const end = performance.now() + SLICE_MS;
  let converged = false;
  while (performance.now() < end) {
    for (let i = 0; i < 50; i++) {
      const next = mutate(j.currentTeam, j.locked, j.candidates, j.random);
      const nextScore = j.score(next);
      const delta = nextScore - j.currentScore;
      if (delta > 0 || j.random() < Math.exp(delta / j.temperature)) {
        j.currentTeam = next;
        j.currentScore = nextScore;
      }
      if (j.currentScore > j.bestScore) {
        j.bestTeam = j.currentTeam.slice();
        j.bestScore = j.currentScore;
        j.lastImprovement = j.iterations;
      }
      j.temperature = Math.max(MIN_TEMPERATURE, j.temperature * COOLING_RATE);
      j.iterations++;
    }
    converged =
      (j.temperature <= MIN_TEMPERATURE && j.iterations - j.lastImprovement > CONVERGED_AFTER) || j.iterations >= j.maxIterations;
    if (converged) break;
  }
  if (converged) {
    publish(j, true);
    job = null;
    return;
  }
  if (j.bestScore !== j.publishedScore && performance.now() - j.lastPublish >= PUBLISH_MS) publish(j, false);
  timer = setTimeout(run, 0);
};

self.onmessage = (e: MessageEvent<ExplorerInMessage>) => {
  const msg = e.data;
  if (msg.type === 'data') {
    heroesData = msg.heroesData;
    return;
  }
  if (timer !== null) clearTimeout(timer);
  timer = null;
  job = null;
  if (msg.type === 'stop' || !heroesData) return;

  const baseScore = createTeamScorer(
    heroesData,
    new Map(msg.poolCounts),
    msg.priorities,
    new Map(msg.ownedCopies),
    msg.minLevel,
    msg.rollBudget,
    msg.isNowMode,
    new Map(msg.ownedRanks)
  );
  const targetIds = new Set(msg.targetIds);
  const flexibleIds = new Set(msg.flexibleIds);
  const score = (team: number[]) => baseScore(team) + buildFocusBonus(team, targetIds, flexibleIds, msg.focusScale);
  const start = score(msg.team);
  job = {
    id: msg.jobId,
    analysis: msg.analysis,
    score,
    locked: new Set(msg.locked),
    candidates: msg.candidates,
    currentTeam: msg.team.slice(),
    currentScore: start,
    bestTeam: msg.team.slice(),
    bestScore: start,
    temperature: msg.temperature,
    iterations: 0,
    lastImprovement: 0,
    lastPublish: performance.now(),
    publishedScore: start,
    maxIterations: msg.targetIds.length ? 4000 : MAX_ITERATIONS,
    random: seededRandom(JSON.stringify([msg.team, msg.candidates, msg.locked, msg.poolCounts, msg.priorities,
      msg.ownedCopies, msg.ownedRanks, msg.minLevel, msg.rollBudget, msg.targetIds, msg.flexibleIds])),
  };
  if (job.locked.size >= job.currentTeam.length || job.candidates.every(id => job!.currentTeam.includes(id))) {
    publish(job, true);
    job = null;
    return;
  }
  run();
};
