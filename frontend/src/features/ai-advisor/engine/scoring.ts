/**
 * Recommendation scoring. Scores are estimated strategic rankings (0-100), not win probabilities.
 * Weights are user-configurable (see ScoringWeights).
 */
import type { PoolCount } from '@/utils/poolCalculator';
import { shopOdds } from '@/utils/poolCalculator';
import { allianceGain } from './alliances';
import type { GameItem } from './items';
import { scoreItemForHero } from './items';
import type { HeroProfile, Trait } from './profiles';
import { TRAIT_LABELS } from './profiles';
import { teamSynergy } from './synergy';
import { analyzeTeam, counterScore, type TeamAnalysis, type TeamUnit } from './team';
import type { AnalysisMetadata } from './advisorContext';
import type { PlayerState, PrivatePlayerState } from '@/types';

export interface ScoringWeights {
  synergy: number;
  alliance: number;
  counter: number;
  item: number;
  survivability: number;
  phase: number;
}

export type ScorePart = keyof ScoringWeights;

export const DEFAULT_WEIGHTS: ScoringWeights = {
  synergy: 25,
  alliance: 20,
  counter: 20,
  item: 15,
  survivability: 10,
  phase: 10,
};

export const WEIGHT_LABELS: Record<ScorePart, string> = {
  synergy: 'Hero synergy',
  alliance: 'Alliance value',
  counter: 'Counter effectiveness',
  item: 'Item compatibility',
  survivability: 'Survivability',
  phase: 'Game phase suitability',
};

const WEIGHTS_KEY = 'aiAdvisor.weights';

export const loadWeights = (): ScoringWeights => {
  try {
    const raw = localStorage.getItem(WEIGHTS_KEY);
    if (raw) return { ...DEFAULT_WEIGHTS, ...(JSON.parse(raw) as Partial<ScoringWeights>) };
  } catch {
    // ignore corrupt settings
  }
  return { ...DEFAULT_WEIGHTS };
};

export const saveWeights = (weights: ScoringWeights) => localStorage.setItem(WEIGHTS_KEY, JSON.stringify(weights));

/** Weighted sum of parts (each 0..1) scaled to 0..100. */
export const weightedScore = (parts: Record<ScorePart, number>, weights: ScoringWeights): number => {
  const keys = Object.keys(weights) as ScorePart[];
  const total = keys.reduce((s, k) => s + Math.max(0, weights[k]), 0) || 1;
  return Math.round((keys.reduce((s, k) => s + Math.max(0, weights[k]) * (parts[k] ?? 0), 0) / total) * 100);
};

export type GamePhase = 'Early' | 'Mid' | 'Late';

export const phaseOf = (level: number): GamePhase => (level <= 4 ? 'Early' : level <= 7 ? 'Mid' : 'Late');

export const tierOdds = (level: number, tier: number): number => {
  const row = shopOdds[String(Math.min(10, Math.max(1, level))) as keyof typeof shopOdds];
  return (row as Record<string, number>)[`tier${tier}`] ?? 0;
};

/** How well a hero tier fits the current level: how often it shows up now and how much power the phase needs. */
export const phaseFit = (tier: number, level: number): number => {
  if (!level) return 0.5;
  const row = shopOdds[String(Math.min(10, Math.max(1, level))) as keyof typeof shopOdds] as Record<string, number>;
  const maxOdds = Math.max(...Object.values(row));
  const oddsRel = maxOdds ? tierOdds(level, tier) / maxOdds : 0;
  const need = level >= 8 ? tier / 5 : level >= 5 ? 1 - Math.abs(tier - 3) / 3 : 1 - (tier - 1) / 4;
  return 0.6 * oddsRel + 0.4 * need;
};

export interface EnemyInfo {
  name: string;
  playerSlot?: number;
  timestamp?: string;
  heldItems?: GameItem[];
  health: number;
  analysis: TeamAnalysis;
}

export interface GameContext {
  analysis?: AnalysisMetadata;
  player?: PlayerState;
  privatePlayer?: PrivatePlayerState | null;
  players?: PlayerState[];
  profiles: Map<number, HeroProfile>;
  allProfiles: HeroProfile[];
  items: GameItem[];
  /** Items the player owns (for item compatibility). */
  ownedItems: GameItem[];
  level: number;
  poolCounts: Map<number, PoolCount>;
  shopUnitIds: Set<number>;
  enemies: EnemyInfo[];
  weights: ScoringWeights;
}

export interface HeroScore {
  hero: HeroProfile;
  total: number; // 0..100
  parts: Record<ScorePart, number>;
  reasons: string[];
  /** Advantages and disadvantages of picking this hero now. */
  pros: string[];
  cons: string[];
  availability: number | null; // remaining / total in the pool
  inShop: boolean;
}

const tierEhpCache = new WeakMap<HeroProfile[], Map<number, number>>();
const maxTierEhp = (profiles: HeroProfile[], tier: number): number => {
  let byTier = tierEhpCache.get(profiles);
  if (!byTier) tierEhpCache.set(profiles, (byTier = new Map()));
  let max = byTier.get(tier);
  if (max === undefined) byTier.set(tier, (max = Math.max(...profiles.filter((p) => p.tier === tier).map((p) => p.ehp), 1)));
  return max;
};

/** Score a hero for a team (the hero is evaluated as if added to / part of the team). */
export const scoreHeroForTeam = (hero: HeroProfile, teamIds: number[], ctx: GameContext): HeroScore => {
  const team = [...new Set(teamIds)].filter((id) => id !== hero.id).map((id) => ctx.profiles.get(id)).filter((p): p is HeroProfile => !!p);
  const reasons: string[] = [];

  const syn = teamSynergy(hero, team);
  reasons.push(...syn.reasons.slice(0, 2));

  const ally = allianceGain(hero, team.map((t) => t.id), ctx.profiles);
  reasons.push(...ally.reasons.slice(0, 2));

  let counter = 0.5;
  if (ctx.enemies.length) {
    const scores = ctx.enemies.map((e) => counterScore(hero, e.analysis));
    counter = scores.reduce((s, c) => s + c.score, 0) / scores.length;
    const best = scores.flatMap((c) => c.reasons)[0];
    if (best && counter >= 0.4) reasons.push(`Counters: ${best}`);
  }

  let item = 0.5;
  if (ctx.ownedItems.length) {
    const itemCtx = { allProfiles: ctx.allProfiles, enemies: ctx.enemies.map((e) => e.analysis) };
    const best = ctx.ownedItems
      .filter((i) => i.kind !== 'placeable')
      .map((i) => scoreItemForHero(i, hero, itemCtx))
      .sort((a, b) => b.score - a.score)[0];
    if (best) {
      item = best.score;
      if (best.score >= 0.65) reasons.push(`Good holder for your ${best.item.name}`);
    }
  }

  // Only trait counts are needed here; a full analyzeTeam per scored hero was the advisor's main hotspot.
  const traitCount = (trait: Trait) => team.reduce((sum, member) => sum + (member.traits.has(trait) ? 1 : 0), 0);
  const frontline = traitCount('frontline');
  const maxEhp = maxTierEhp(ctx.allProfiles, hero.tier);
  let survivability = hero.melee ? hero.ehp / maxEhp : 0.4 + 0.3 * (hero.ehp / maxEhp);
  if (hero.melee && team.length >= 3 && frontline < 2) {
    survivability = Math.max(survivability, 0.95);
    reasons.push('Your frontline is thin');
  }
  if (hero.traits.has('healer') && !traitCount('healer')) {
    survivability = Math.max(survivability, 0.8);
    reasons.push('Adds healing your team lacks');
  }
  if (hero.traits.has('cc') && !traitCount('cc') && team.length >= 3) {
    reasons.push('Adds crowd control your team lacks');
  }

  const pool = ctx.poolCounts.get(hero.id);
  const availability = pool && pool.total > 0 ? pool.remaining / pool.total : null;
  let phase = phaseFit(hero.tier, ctx.level);
  if (availability !== null) {
    phase *= 0.4 + 0.6 * availability;
    if (availability === 0) reasons.push('None left in the pool');
  }
  const inShop = ctx.shopUnitIds.has(hero.id);
  if (inShop) reasons.push('In your shop now');

  const parts: Record<ScorePart, number> = { synergy: syn.score, alliance: ally.value, counter, item, survivability: Math.min(1, survivability), phase };

  const cons: string[] = [];
  if (availability !== null && availability > 0 && availability < 0.3) cons.push(`Few copies left in the pool (${Math.round(availability * 100)}%)`);
  if (ctx.level && phase < 0.35 && !inShop) cons.push(`Hard to find at level ${ctx.level} (tier ${hero.tier} odds ${Math.round(tierOdds(ctx.level, hero.tier) * 100)}% per slot)`);
  if (ctx.enemies.length && counter < 0.25) cons.push("Doesn't answer your opponents' main threats");
  if (team.length >= 2 && ally.value < 0.1) cons.push('Adds no alliance progress to your board');
  if (team.length >= 2 && syn.score < 0.15) cons.push('Little synergy with your current heroes');
  if (hero.melee && hero.ehp < 1000) cons.push('Fragile for a melee hero');
  if (hero.traits.has('slowStart')) cons.push('Slow to act (long cast time or slow attacks)');

  return {
    hero,
    total: weightedScore(parts, ctx.weights),
    parts,
    reasons: [...new Set(reasons)],
    pros: [...new Set(reasons)].filter((r) => r !== 'None left in the pool').slice(0, 4),
    cons,
    availability,
    inShop,
  };
};

export interface MyBuildAnalysis {
  analysis: TeamAnalysis;
  values: (HeroScore & { rank: number })[];
  replace: (HeroScore & { rank: number })[];
  add: HeroScore[];
  nextSteps: string[];
}

const ANSWER_FOR_WEAKNESS: { match: RegExp; trait: Trait }[] = [
  { match: /frontline/i, trait: 'tank' },
  { match: /crowd control/i, trait: 'cc' },
  { match: /healing/i, trait: 'healer' },
  { match: /area damage/i, trait: 'aoe' },
];

/** Evaluate the player's own heroes and suggest what to add, replace and prioritise. */
export const analyzeMyBuild = (units: TeamUnit[], ctx: GameContext): MyBuildAnalysis => {
  const analysis = analyzeTeam(units, ctx.profiles);
  const ids = [...new Set(units.map((u) => u.unitId))].filter((id) => ctx.profiles.has(id));
  const rankOf = (id: number) => Math.max(...units.filter((u) => u.unitId === id).map((u) => u.rank), 1);

  const values = ids
    .map((id) => {
      const s = scoreHeroForTeam(ctx.profiles.get(id)!, ids, ctx);
      const rank = rankOf(id);
      // Stars are a big investment: weigh them into the keep/replace decision.
      return { ...s, rank, total: Math.min(100, s.total + (rank - 1) * 12) };
    })
    .sort((a, b) => b.total - a.total);

  const replace = values.length >= 4 ? values.filter((v) => v.rank < 3).slice(-2).reverse() : [];

  const add = ctx.allProfiles
    .filter((p) => !ids.includes(p.id))
    .map((p) => scoreHeroForTeam(p, ids, ctx))
    .filter((s) => s.availability !== 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);

  const nextSteps: string[] = [];
  for (const near of analysis.nearAlliances.slice(0, 2)) {
    const pick = add.find((a) => a.hero.keywords.includes(near.keyword));
    if (pick) nextSteps.push(`Add ${pick.hero.name} to activate ${near.name} (${near.count + 1}/${near.next}).`);
  }
  for (const weakness of analysis.weaknesses) {
    const answer = ANSWER_FOR_WEAKNESS.find((a) => a.match.test(weakness));
    if (!answer) continue;
    const pick = add.find((a) => a.hero.traits.has(answer.trait));
    if (pick) nextSteps.push(`${weakness.split(' - ')[0]!.replace(/\.$/, '')}: ${pick.hero.name} adds ${TRAIT_LABELS[answer.trait].toLowerCase()}.`);
  }
  const weakest = replace[0];
  const bestAdd = add[0];
  // Only suggest a swap when the gain is meaningful, not noise in the estimate.
  if (weakest && bestAdd && bestAdd.total >= weakest.total + 5) {
    nextSteps.push(`Consider replacing ${weakest.hero.name} with ${bestAdd.hero.name} (${weakest.total} → ${bestAdd.total}).`);
  }
  return { analysis, values, replace, add, nextSteps: [...new Set(nextSteps)] };
};
