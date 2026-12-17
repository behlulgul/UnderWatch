/**
 * Build Advisor: rank saved builds (Build Creator / ChatGPT imports) against the current game,
 * so a build is never recommended only because of its tier.
 */
import type { Build } from '@/types';
import { allianceStatuses, type AllianceStatus } from './alliances';
import { scoreItemForHero } from './items';
import type { HeroProfile } from './profiles';
import { phaseFit, tierOdds, weightedScore, type GameContext, type ScorePart } from './scoring';
import { teamSynergy } from './synergy';
import { analyzeTeam, counterScore } from './team';
import { buildCompatibility } from './advisorContext';

export interface BuildMetric {
  value: number | null;
  status: 'known' | 'partial' | 'unknown';
  reason: string;
}
export type BuildMetricKey = 'quality' | 'currentFit' | 'accessibility' | 'matchup' | 'execution';
export const BUILD_METRIC_LABELS: Record<BuildMetricKey, string> = {
  quality: 'Build quality', currentFit: 'Current fit', accessibility: 'Accessibility',
  matchup: 'Matchup', execution: 'Execution',
};

export interface BuildHeroStatus {
  profile: HeroProfile;
  targetRank: number;
  ownedRank: number; // 0 = not owned
  core: boolean;
  availability: number | null;
  inShop: boolean;
}

export type BuildReach = 'Close to complete' | 'Reachable' | 'Long shot' | 'Not started';

export interface BuildEvaluation {
  metadata?: GameContext['analysis'];
  build: Build;
  /** Overall ranking score 0-100 (strategic quality, blended with fit when in a match). */
  score: number;
  strategic: number;
  /** Legacy blended fit: ownership plus availability, not an owned percentage. */
  fit: number | null;
  reach: BuildReach;
  parts: Record<ScorePart, number>;
  heroes: BuildHeroStatus[];
  flexible: { profile: HeroProfile; owned: boolean }[];
  allianceTargets: AllianceStatus[];
  strengths: string[];
  weaknesses: string[];
  watchOut: string[];
  items: { name: string; owned: boolean; bestHolder?: string }[];
  steps: string[];
  metrics: Record<BuildMetricKey, BuildMetric>;
  compatibility: ReturnType<typeof buildCompatibility>;
}

const TIER_FACTOR: Record<string, number> = { S: 1, A: 0.85, B: 0.7 };
const DIFFICULTY_FACTOR: Record<string, number> = { Easy: 1, Medium: 0.85, Hard: 0.7 };

/** Build tier, falling back to a name prefix like "S Tier - Knights" for builds imported without a tier field. */
export const buildTier = (build: Build): string | undefined =>
  build.tier ?? /^\s*([SAB])[\s-]*tier\b/i.exec(build.name)?.[1]?.toUpperCase();

export const matchBuildHeroes = (build: Build, selectedIds: readonly number[]) => {
  const main = new Set(build.units.map((unit) => unit.unit_id));
  const flexible = new Set(build.flexibleHeroes ?? []);
  const selected = [...new Set(selectedIds)];
  const mainIds = selected.filter((id) => main.has(id));
  const flexibleIds = selected.filter((id) => !main.has(id) && flexible.has(id));
  return { mainIds, flexibleIds, count: mainIds.length + flexibleIds.length };
};

export const rankByHeroMatches = <T extends { build: Build }>(ranked: T[], selectedIds: readonly number[]): T[] => {
  if (!selectedIds.length) return ranked;
  return ranked
    .map((entry) => ({ entry, count: matchBuildHeroes(entry.build, selectedIds).count }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count)
    .map(({ entry }) => entry);
};

export const evaluateBuild = (build: Build, ctx: GameContext, owned: Map<number, number>, boardIds: number[]): BuildEvaluation => {
  const inMatch = owned.size > 0;
  const heroes: BuildHeroStatus[] = build.units
    .map((u) => {
      const profile = ctx.profiles.get(u.unit_id);
      if (!profile) return null;
      const pool = ctx.poolCounts.get(u.unit_id);
      return {
        profile,
        targetRank: u.rank,
        ownedRank: owned.get(u.unit_id) ?? 0,
        core: !!u.core,
        availability: pool && pool.total > 0 ? pool.remaining / pool.total : null,
        inShop: ctx.shopUnitIds.has(u.unit_id),
      };
    })
    .filter((h): h is BuildHeroStatus => h !== null);
  const profiles = heroes.map((h) => h.profile);
  const ids = profiles.map((p) => p.id);

  // Fit: how much of the build you already have, core heroes counting double.
  let fit: number | null = null;
  if (inMatch && heroes.length) {
    let have = 0;
    let total = 0;
    for (const h of heroes) {
      const w = h.core ? 2 : 1;
      total += w;
      if (h.ownedRank) have += w * Math.min(1, 0.6 + 0.4 * (h.ownedRank / Math.max(1, h.targetRank)));
    }
    const missing = heroes.filter((h) => !h.ownedRank);
    const avail = missing.length
      ? missing.reduce((s, h) => s + (h.availability ?? 0.5), 0) / missing.length
      : 1;
    fit = 0.75 * (have / total) + 0.25 * avail;
  }

  const team = analyzeTeam(build.units.map((u) => ({ unitId: u.unit_id, rank: u.rank })), ctx.profiles);
  const synergy = profiles.length ? profiles.reduce((s, p) => s + teamSynergy(p, profiles).score, 0) / profiles.length : 0;
  const allianceLevels = team.activeAlliances.reduce((s, a) => s + a.level, 0);
  const alliance = Math.min(1, allianceLevels / 6);

  let counter = 0.5;
  const watchOut: string[] = [];
  if (ctx.enemies.length && profiles.length) {
    const perEnemy = ctx.enemies.map((e) => {
      const avg = profiles.reduce((s, p) => s + counterScore(p, e.analysis).score, 0) / profiles.length;
      return { e, avg };
    });
    counter = perEnemy.reduce((s, x) => s + x.avg, 0) / perEnemy.length;
    for (const { e, avg } of perEnemy) {
      if (avg < 0.3 && e.analysis.threats.length) {
        watchOut.push(`${e.name}: ${e.analysis.threats.map((t) => t.threat.toLowerCase()).slice(0, 2).join(', ')}`);
      }
    }
  }

  let item = 0.5;
  const itemCtx = { allProfiles: ctx.allProfiles, enemies: ctx.enemies.map((e) => e.analysis) };
  const equip = ctx.ownedItems.filter((i) => i.kind !== 'placeable');
  if (equip.length && profiles.length) {
    item = equip.reduce((s, i) => s + Math.max(...profiles.map((p) => scoreItemForHero(i, p, itemCtx).score)), 0) / equip.length;
  }

  const tanks = team.traitCounts.get('tank') ?? 0;
  const front = team.traitCounts.get('frontline') ?? 0;
  const survivability = Math.min(1, Math.min(1, tanks / 3) * 0.6 + (front >= 3 ? 0.2 : 0) + ((team.traitCounts.get('healer') ?? 0) > 0 ? 0.2 : 0));

  const avgTier = profiles.length ? profiles.reduce((s, p) => s + p.tier, 0) / profiles.length : 3;
  const phase =
    (ctx.level ? phaseFit(Math.round(avgTier), ctx.level) : 0.6) * 0.6 +
    (DIFFICULTY_FACTOR[build.difficulty ?? ''] ?? 0.85) * 0.2 +
    (TIER_FACTOR[buildTier(build) ?? ''] ?? 0.75) * 0.2;

  const parts: Record<ScorePart, number> = { synergy, alliance, counter, item, survivability, phase };
  const strategic = weightedScore(parts, ctx.weights);
  const score = fit === null ? strategic : Math.round(0.55 * fit * 100 + 0.45 * strategic);
  const complete = heroes.length === build.units.length;
  const metric = (value: number | null, reason: string, partial = false): BuildMetric => ({
    value, reason, status: value === null ? 'unknown' : partial ? 'partial' : 'known',
  });
  const totalWeight = heroes.reduce((s, h) => s + (h.core ? 2 : 1), 0);
  const ownership = totalWeight ? heroes.reduce((s, h) => s + (h.core ? 2 : 1) *
    (h.ownedRank ? Math.min(1, h.ownedRank / Math.max(1, h.targetRank)) : 0), 0) / totalWeight : 0;
  const missingHeroes = heroes.filter((h) => h.ownedRank < h.targetRank);
  const knownPool = missingHeroes.filter((h) => h.availability !== null);
  const availability = !missingHeroes.length ? 1 : knownPool.length
    ? knownPool.reduce((s, h) => s + (h.inShop ? 1 : h.availability!), 0) / knownPool.length : null;
  const liveCopies = new Map<number, number>();
  for (const unit of ctx.player?.units ?? []) liveCopies.set(unit.unit_id, (liveCopies.get(unit.unit_id) ?? 0) + 3 ** (unit.rank - 1));
  const purchaseGold = heroes.reduce((s, h) => s + Math.max(0, 3 ** (h.targetRank - 1) - (liveCopies.get(h.profile.id) ?? 0)) * h.profile.cost, 0);
  const quality = weightedScore(parts, {
    ...ctx.weights, counter: 0, item: 0, phase: 0,
  });
  const metrics: BuildEvaluation['metrics'] = {
    quality: metric(heroes.length ? quality : null, 'Composition synergy, alliances and survivability; excludes live ownership, enemies and economy.', !complete),
    currentFit: metric(inMatch && heroes.length && !ctx.analysis?.blockingWarnings.length ? Math.round(ownership * 100) : null, 'Core-weighted owned star progress only; no pool contribution.', !complete),
    accessibility: metric(inMatch && availability !== null && !ctx.analysis?.blockingWarnings.length ? Math.round(availability * 100) : null,
      'Visible remaining pool share for unfinished heroes; present shop offers count as accessible. Not a completion probability.',
      knownPool.length < missingHeroes.length || !complete || !!ctx.analysis?.warnings.length),
    matchup: metric(ctx.enemies.length ? Math.round(counter * 100) : null, 'Heuristic answers to visible enemy threats; not combat simulation.', true),
    execution: metric(ctx.player && complete && heroes.length && !ctx.analysis?.blockingWarnings.length && Number.isFinite(ctx.player.gold)
      ? Math.round(100 * Math.min(1, ctx.player.gold / Math.max(1, purchaseGold))) : null,
      `Minimum remaining purchases: ${purchaseGold}g; excludes rerolls, XP and future income.`, true),
  };
  const reach: BuildReach =
    fit === null ? 'Not started' : fit >= 0.7 ? 'Close to complete' : fit >= 0.35 ? 'Reachable' : 'Long shot';

  const flexible = (build.flexibleHeroes ?? [])
    .map((id) => ctx.profiles.get(id))
    .filter((p): p is HeroProfile => !!p)
    .map((profile) => ({ profile, owned: owned.has(profile.id) }));

  const ownedItemNames = new Set(ctx.ownedItems.map((i) => i.name.toLowerCase()));
  const items = (build.items ?? []).map((name) => {
    const game = ctx.items.find((i) => i.name.toLowerCase() === name.toLowerCase());
    const bestHolder = game
      ? profiles
          .map((p) => ({ p, s: scoreItemForHero(game, p, itemCtx) }))
          .filter((x) => x.s.legal)
          .sort((a, b) => b.s.score - a.s.score)[0]?.p.name
      : undefined;
    return { name, owned: ownedItemNames.has(name.toLowerCase()), bestHolder };
  });

  return {
    metadata: ctx.analysis,
    metrics,
    compatibility: buildCompatibility(build),
    build,
    score,
    strategic,
    fit,
    reach,
    parts,
    heroes,
    flexible,
    allianceTargets: allianceStatuses(ids, ctx.profiles).filter((a) => a.level > 0),
    strengths: team.strengths,
    weaknesses: team.weaknesses,
    watchOut,
    items,
    steps: inMatch && !ctx.analysis?.blockingWarnings.length ? transitionSteps(heroes, flexible, ctx, owned, boardIds, items) : [],
  };
};

const transitionSteps = (
  heroes: BuildHeroStatus[],
  flexible: { profile: HeroProfile; owned: boolean }[],
  ctx: GameContext,
  owned: Map<number, number>,
  boardIds: number[],
  items: BuildEvaluation['items']
): string[] => {
  const steps: string[] = [];
  const have = heroes.filter((h) => h.ownedRank).sort((a, b) => Number(b.core) - Number(a.core) || b.profile.tier - a.profile.tier);
  if (have.length) {
    steps.push(
      `Keep: ${have
        .map((h) => `${h.profile.name}${h.ownedRank < h.targetRank ? ` (${h.ownedRank}★ → ${h.targetRank}★)` : ''}`)
        .join(', ')}.`
    );
  }

  const inShop = heroes.filter((h) => !h.ownedRank && h.inShop);
  if (inShop.length) steps.push(`Buy now from your shop: ${inShop.map((h) => h.profile.name).join(', ')}.`);

  const missingCore = heroes
    .filter((h) => !h.ownedRank && h.core && !h.inShop)
    .sort((a, b) => (b.availability ?? 0.5) - (a.availability ?? 0.5) || a.profile.tier - b.profile.tier);
  if (missingCore.length) {
    steps.push(
      `Find the core heroes next: ${missingCore
        .map((h) => `${h.profile.name}${h.availability !== null ? ` (${Math.round(h.availability * 100)}% of copies left)` : ''}`)
        .join(', ')}.`
    );
  }
  const missingOther = heroes.filter((h) => !h.ownedRank && !h.core && !h.inShop);
  if (missingOther.length) steps.push(`Then add: ${missingOther.map((h) => h.profile.name).join(', ')}.`);

  const upgrades = heroes.filter((h) => h.ownedRank && h.ownedRank < h.targetRank && h.core);
  if (upgrades.length) steps.push(`Upgrade core heroes to their target stars: ${upgrades.map((h) => h.profile.name).join(', ')}.`);

  const buildIds = new Set([...heroes.map((h) => h.profile.id), ...flexible.map((f) => f.profile.id)]);
  const sell = [...owned.keys()]
    .filter((id) => !buildIds.has(id) && ctx.profiles.has(id))
    .map((id) => ctx.profiles.get(id)!)
    .sort((a, b) => Number(boardIds.includes(a.id)) - Number(boardIds.includes(b.id)) || a.tier - b.tier);
  if (sell.length) steps.push(`Phase out (sell when you need the slot or gold): ${sell.map((p) => p.name).join(', ')}.`);

  const missingTiers = heroes.filter((h) => !h.ownedRank).map((h) => h.profile.tier);
  const topTier = missingTiers.length ? Math.max(...missingTiers) : 0;
  if (topTier >= 3) {
    let bestLevel = 0;
    let bestOdds = 0;
    for (let level = Math.max(1, ctx.level); level <= 10; level++) {
      const odds = tierOdds(level, topTier);
      if (odds > bestOdds + 0.001) {
        bestOdds = odds;
        bestLevel = level;
      }
      if (odds >= 0.2) break;
    }
    if (bestLevel > ctx.level) {
      steps.push(`Level up to ${bestLevel} to see tier ${topTier} heroes more often (${Math.round(bestOdds * 100)}% per slot).`);
    }
  }

  const itemSteps = items.filter((i) => i.owned && i.bestHolder);
  if (itemSteps.length) steps.push(`Items: ${itemSteps.map((i) => `${i.name} → ${i.bestHolder}`).join(', ')}.`);
  return steps;
};

/** Rank saved builds for the current situation, best first. */
export const rankBuilds = (builds: Build[], ctx: GameContext, owned: Map<number, number>, boardIds: number[]): BuildEvaluation[] =>
  builds
    .filter((b) => b.units.length > 0)
    .map((b) => evaluateBuild(b, ctx, owned, boardIds))
    .sort((a, b) => b.score - a.score);
