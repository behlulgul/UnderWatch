/**
 * Strategy options: rank up to three ways forward (saved builds first, alliance plans as fallback),
 * each with reasons, advantages, disadvantages, a short-term step and a long-term goal.
 */
import type { Build } from '@/types';
import { allianceStatuses, allianceThresholds } from './alliances';
import { rankBuilds, buildTier, type BuildEvaluation } from './builds';
import { scoreHeroForTeam, WEIGHT_LABELS, type GameContext, type ScorePart } from './scoring';
import type { TeamUnit } from './team';

export interface StrategyOption {
  title: string;
  kind: 'build' | 'alliance';
  score: number;
  why: string[];
  pros: string[];
  cons: string[];
  shortTerm: string[];
  longTerm: string;
  parts?: Record<ScorePart, number>;
  buildId?: string;
}

export interface StrategyRanking {
  options: StrategyOption[];
  verdict: string | null;
}

const fromBuild = (ev: BuildEvaluation): StrategyOption => {
  const tier = buildTier(ev.build);
  const missingCore = ev.heroes.filter((h) => h.core && !h.ownedRank);
  const pros: string[] = [];
  if (ev.metrics.currentFit.value !== null) pros.push(`Current star progress: ${ev.metrics.currentFit.value}/100`);
  if (ev.allianceTargets.length) pros.push(`Targets ${ev.allianceTargets.slice(0, 3).map((a) => `${a.name} ${a.level}`).join(', ')}`);
  pros.push(...ev.strengths.slice(0, 2));
  if (ev.parts.counter >= 0.6) pros.push('Answers several of your opponents\' threats');
  const cons: string[] = [];
  if (missingCore.length) cons.push(`Still missing ${missingCore.length} core hero${missingCore.length > 1 ? 'es' : ''}: ${missingCore.map((h) => h.profile.name).join(', ')}`);
  cons.push(...ev.weaknesses.slice(0, 2));
  if (ev.watchOut.length) cons.push(`Weak into ${ev.watchOut[0]}`);
  if (ev.fit !== null && ev.fit < 0.3) cons.push('You own little of it yet - a long transition');
  return {
    title: `${tier ? `${tier} tier · ` : ''}${ev.build.name}`,
    kind: 'build',
    score: ev.score,
    why: [`${ev.reach} (legacy blended fit)`, `Composition quality ${ev.metrics.quality.value ?? 'unknown'}`],
    pros,
    cons,
    shortTerm: ev.steps.slice(0, 2),
    longTerm: `Complete ${ev.build.name}${ev.allianceTargets.length ? ` with ${ev.allianceTargets.slice(0, 3).map((a) => a.name).join(' + ')}` : ''}.`,
    parts: ev.parts,
    buildId: ev.build.id,
  };
};

/** Fallback plans: push one of the alliances you already started. */
const allianceOptions = (units: TeamUnit[], ctx: GameContext): StrategyOption[] => {
  const ids = [...new Set(units.map((u) => u.unitId))];
  return allianceStatuses(ids, ctx.profiles)
    .filter((a) => a.count >= 2 && a.next !== null)
    .slice(0, 5)
    .map((a) => {
      const candidates = ctx.allProfiles
        .filter((p) => p.keywords.includes(a.keyword) && !ids.includes(p.id))
        .map((p) => scoreHeroForTeam(p, ids, ctx))
        .filter((s) => s.availability !== 0)
        .sort((x, y) => y.total - x.total);
      const top = candidates.slice(0, Math.max(1, a.missing));
      const score = top.length ? Math.round(top.reduce((s, c) => s + c.total, 0) / top.length) : 0;
      const maxLevel = allianceThresholds(a.keyword).length;
      return {
        title: `Push ${a.name} to level ${a.level + 1}`,
        kind: 'alliance' as const,
        score,
        why: [`${a.name} ${a.count}/${a.next} - ${a.missing} more hero${a.missing > 1 ? 'es' : ''} needed`],
        pros: [
          `Builds on heroes you already have (${a.count} ${a.name})`,
          ...(top[0] ? top[0].pros.slice(0, 2) : []),
        ],
        cons: [
          ...(candidates.length < a.missing ? [`Not enough ${a.name} heroes available to finish it`] : []),
          ...(top[0]?.cons.slice(0, 2) ?? []),
          ...(a.level + 1 < maxLevel ? [] : [`${a.name} is maxed after this level`]),
        ],
        shortTerm: top.length ? [`Look for ${top.map((t) => t.hero.name).join(', ')}.`] : ['No suitable hero left in the pool.'],
        longTerm: `Make ${a.name} the core of your build.`,
      };
    })
    .filter((o) => o.score > 0);
};

export const rankStrategies = (
  units: TeamUnit[],
  ctx: GameContext,
  builds: Build[],
  owned: Map<number, number>,
  boardIds: number[]
): StrategyRanking => {
  const options = rankBuilds(builds, ctx, owned, boardIds).filter((b) => b.compatibility !== 'incompatible').slice(0, 3).map(fromBuild);
  if (options.length < 3) options.push(...allianceOptions(units, ctx).slice(0, 3 - options.length));
  options.sort((a, b) => b.score - a.score);
  const top = options.slice(0, 3);

  let verdict: string | null = null;
  const [first, second] = top;
  if (first && second) {
    let edge = '';
    if (first.parts && second.parts) {
      const keys = Object.keys(first.parts) as ScorePart[];
      const best = keys.sort((x, y) => first.parts![y] - second.parts![y] - (first.parts![x] - second.parts![x]))[0];
      if (best && first.parts[best] > second.parts[best]) edge = ` Its biggest edge is ${WEIGHT_LABELS[best].toLowerCase()}.`;
    }
    const gap = first.score - second.score;
    verdict = `${first.title} is the best option (${first.score} vs ${second.score}).${edge}${
      gap <= 3 ? ` The top options are close - pick based on which heroes show up in your shop.` : ''
    }`;
  } else if (first) {
    verdict = `${first.title} is the only option found.`;
  }
  return { options: top, verdict };
};

/** What the advisor cannot see right now, so recommendations are not over-trusted. */
export const dataGaps = (ctx: GameContext, opts: { inMatch: boolean; usingSavedBuild: boolean; hasTeam: boolean; savedBuilds: number }): string[] => {
  const gaps: string[] = [];
  if (!opts.inMatch) gaps.push('No live match: counters, pool availability, shop and your items are not considered.');
  else {
    if (!ctx.enemies.length) gaps.push("Opponents' boards are not known yet: counter scores are neutral.");
    if (!ctx.ownedItems.length && !opts.usingSavedBuild) gaps.push('You have no items yet: item compatibility is neutral.');
  }
  if (opts.usingSavedBuild) gaps.push('Analysing a saved build: star levels are its targets, not units you own.');
  if (!ctx.level) gaps.push('Player level unknown: game phase suitability is estimated.');
  if (!opts.hasTeam) gaps.push('No heroes to analyse.');
  if (!opts.savedBuilds) gaps.push('No saved builds: long-term strategies fall back to alliance plans.');
  return gaps;
};
