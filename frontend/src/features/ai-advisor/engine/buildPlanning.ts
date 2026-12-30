import type { Build, PlayerState, PrivatePlayerState } from '@/types';
import { getHeroShopProbability, getPoolCountsExcludingShop, type PoolCount } from '@/utils/poolCalculator';
import type { HeroesData } from '@/utils/heroHelpers';
import { buildTargetCopies } from '../utils/buildDecisions';
import { getBuildLevelPlan } from '../utils/buildLevelPlan';
import { recommendTransitions } from '../utils/transitionAdvice';
import { allianceStatuses } from './alliances';
import { dataVersion } from './advisorContext';
import { evaluateBuild } from './builds';
import { recommendFormation } from './positioning';
import { unitPower, type HeroProfile } from './profiles';
import { scoreHeroForTeam, tierOdds, type GameContext } from './scoring';
import { analyzeTeam } from './team';

export function ownedCopies(player: PlayerState | undefined) {
  const copies = new Map<number, number>();
  for (const unit of player?.units ?? []) {
    if (Number.isInteger(unit.rank) && unit.rank >= 1 && unit.rank <= 3) {
      copies.set(unit.unit_id, (copies.get(unit.unit_id) ?? 0) + 3 ** (unit.rank - 1));
    }
  }
  return copies;
}

export function estimateLevelCost(player: PlayerState): number | null {
  return player.level < 10 && Number.isFinite(player.xp) && player.xp >= 0 &&
    Number.isFinite(player.next_level_xp) && player.next_level_xp > player.xp
    ? Math.ceil((player.next_level_xp - player.xp) / 5) * 5 : null;
}

export function estimateAcquisition(
  id: number, needed: number, level: number, privatePlayer: PrivatePlayerState,
  pool: Map<number, PoolCount>, data: HeroesData,
): number | null {
  if (needed <= 0) return 0;
  if (!Array.isArray(privatePlayer.shop_units) || !Number.isFinite(privatePlayer.reroll_cost) || privatePlayer.reroll_cost < 0 ||
      !Number.isInteger(level) || level < 1 || level > 10 || !pool.has(id)) return null;
  const offered = privatePlayer.shop_units.filter((unit) => unit.unit_id === id).length;
  const future = Math.max(0, needed - offered);
  if (future > 0 && privatePlayer.reroll_cost === 0) return null;
  const remaining = getPoolCountsExcludingShop(pool, privatePlayer.shop_units);
  if ((remaining.get(id)?.remaining ?? 0) < future) return null;
  let gold = 0;
  for (let i = 0; i < future; i++) {
    const chance = getHeroShopProbability(id, level, remaining, data);
    if (!(chance > 0)) return null;
    gold += privatePlayer.reroll_cost / chance;
    const count = remaining.get(id)!;
    remaining.set(id, { ...count, remaining: count.remaining - 1 });
  }
  return Math.round(gold);
}

export function planAcquisition(build: Build, ctx: GameContext, data: HeroesData) {
  const copies = ownedCopies(ctx.player);
  const targets = buildTargetCopies(build, ctx.level);
  const pp = ctx.privatePlayer;
  return getBuildLevelPlan(build, ctx.profiles).map((entry) => {
    const hero = ctx.profiles.get(entry.unitId)!;
    const count = copies.get(entry.unitId) ?? 0;
    const needed = Math.max(0, (targets.get(entry.unitId) ?? 3 ** (entry.targetRank - 1)) - count);
    const inShop = !!pp?.shop_units?.some((unit) => unit.unit_id === entry.unitId);
    const core = !!build.units.find((unit) => unit.unit_id === entry.unitId)?.core;
    const chance = data && ctx.poolCounts.has(entry.unitId) && ctx.level > 0
      ? getHeroShopProbability(entry.unitId, ctx.level, pp ? getPoolCountsExcludingShop(ctx.poolCounts, pp.shop_units ?? []) : ctx.poolCounts, data) : null;
    return {
      ...entry, core, copies: count, needed, inShop,
      remaining: ctx.poolCounts.get(entry.unitId)?.remaining ?? null,
      purchaseGold: needed * hero.cost,
      rollGold: pp ? estimateAcquisition(entry.unitId, needed, ctx.level, pp, ctx.poolCounts, data) : null,
      chance,
    };
  }).sort((a, b) => Number(a.needed === 0) - Number(b.needed === 0) ||
    Number(b.inShop) - Number(a.inShop) || a.rollPriority - b.rollPriority || Number(b.core) - Number(a.core) ||
    a.buyAtLevel - b.buyAtLevel || a.cost - b.cost || a.unitId - b.unitId);
}

export function planBuildTransition(build: Build, ctx: GameContext, data: HeroesData) {
  const acquisition = planAcquisition(build, ctx, data);
  const targetIds = new Set(build.units.map((unit) => unit.unit_id));
  const flexible = new Set(build.flexibleHeroes ?? []);
  const units = ctx.player?.units ?? [];
  const board = units.filter((unit) => unit.position.y >= 0);
  const temporary = units.filter((unit) => !targetIds.has(unit.unit_id));
  const keep = units.filter((unit) => targetIds.has(unit.unit_id) || flexible.has(unit.unit_id));
  const preserve = allianceStatuses(board.map((unit) => unit.unit_id), ctx.profiles).filter((alliance) => alliance.level > 0);
  const alternatives = recommendTransitions(build, units, ctx.privatePlayer?.shop_units ?? [], ctx.profiles, ctx.poolCounts, ctx.level,
    ctx.player?.board_unit_limit ?? ctx.level);
  const unfinished = acquisition.filter((entry) => entry.needed > 0);
  const risk = !ctx.player ? 'unknown' : ctx.player.health <= 30 || unfinished.filter((entry) => !entry.copies).length > build.units.length / 2
    ? 'high' : unfinished.length ? 'medium' : 'low';
  return {
    acquisition, keep, temporary, preserve, alternatives, risk,
    minimumGold: unfinished.reduce((sum, entry) => sum + entry.purchaseGold, 0),
    nextLevel: unfinished.length ? Math.max(ctx.level || 1, Math.min(...unfinished.map((entry) => entry.buyAtLevel))) : ctx.level,
    steps: [
      ...(ctx.player?.health !== undefined && ctx.player.health <= 30 ? ['Stabilize your current board before a full switch.'] : []),
      'Keep deployed heroes until their replacements are owned and ready.',
      ...(preserve.length ? [`Preserve ${preserve.slice(0, 2).map((alliance) => alliance.name).join(' / ')} while replacing temporary heroes.`] : []),
      ...(unfinished[0] ? [`${unfinished[0].inShop ? 'Check the shop for' : 'Look next for'} ${unfinished[0].name}; ${unfinished[0].needed} copies to the current target.`] : ['Current build copy targets are complete.']),
    ],
  };
}

/** Bounded greedy search, seeded by different available alliances; never a certified meta build. */
export function discoverBuilds(ctx: GameContext, limit = 3): Build[] {
  if (!ctx.player || !ctx.profiles.size || ctx.analysis?.blockingWarnings.length) return [];
  const owned = new Map<number, number>();
  for (const unit of ctx.player.units ?? []) owned.set(unit.unit_id, Math.max(owned.get(unit.unit_id) ?? 0, unit.rank));
  const copies = ownedCopies(ctx.player);
  const board = (ctx.player.units ?? []).filter((unit) => unit.position.y >= 0).map((unit) => unit.unit_id);
  const available = ctx.allProfiles.filter((hero) => hero.cost > 0 && hero.tier >= 1 && hero.tier <= 5 &&
    (owned.has(hero.id) || ctx.shopUnitIds.has(hero.id) || (ctx.poolCounts.get(hero.id)?.remaining ?? 0) > 0));
  const ranked = available.map((hero) => ({ hero, score: scoreHeroForTeam(hero, board, ctx).total }))
    .sort((a, b) => b.score - a.score || a.hero.id - b.hero.id);
  const keywords = [...new Set([...allianceStatuses(board, ctx.profiles).map((a) => a.keyword),
    ...ranked.slice(0, 8).flatMap(({ hero }) => hero.keywords)])].slice(0, 6);
  const size = Math.min(10, Math.max(ctx.level, 8), available.length);
  const seen = new Set<string>();
  const candidates: Build[] = [];
  for (const keyword of keywords) {
    const seed = ranked.find(({ hero }) => hero.keywords.includes(keyword));
    if (!seed) continue;
    const ids = [seed.hero.id];
    const shortlist = [...new Set([...ranked.filter(({ hero }) => hero.keywords.includes(keyword)).map(({ hero }) => hero.id),
      ...ranked.slice(0, 20).map(({ hero }) => hero.id), ...owned.keys()])].filter((id) => available.some((hero) => hero.id === id));
    while (ids.length < size) {
      const next = shortlist.filter((id) => !ids.includes(id))
        .map((id) => ({ id, score: scoreHeroForTeam(ctx.profiles.get(id)!, ids, ctx).total }))
        .sort((a, b) => b.score - a.score || a.id - b.id)[0];
      if (!next) break;
      ids.push(next.id);
    }
    const signature = [...ids].sort((a, b) => a - b).join(',');
    if (seen.has(signature)) continue;
    seen.add(signature);
    const alliances = allianceStatuses(ids, ctx.profiles).filter((alliance) => alliance.level > 0);
    if (!alliances.length) continue;
    const core = [...ids].sort((a, b) =>
      unitPower(ctx.profiles.get(b)!, owned.get(b) ?? 2) - unitPower(ctx.profiles.get(a)!, owned.get(a) ?? 2)).slice(0, 2);
    const investment = ctx.player.health >= 50 && ctx.player.gold >= 30 ? core.find((id) =>
      ctx.profiles.get(id)!.cost <= 2 && (copies.get(id) ?? 0) >= 5 && (copies.get(id) ?? 0) < 9 &&
      (ctx.poolCounts.get(id)?.remaining ?? 0) >= 9 - (copies.get(id) ?? 0)) : undefined;
    const formation = recommendFormation(analyzeTeam(ids.map((unitId) => ({ unitId, rank: owned.get(unitId) ?? 2 })), ctx.profiles).units);
    const date = new Date(ctx.analysis?.capturedAt ?? 0).toISOString();
    candidates.push({
      id: `discovered-${dataVersion(signature)}`, name: `Live plan - ${alliances.slice(0, 2).map((a) => a.name).join(' / ')}`,
      description: 'Generated from visible ownership, shop, pool, items and opponent threats. Heuristic candidate, not a historically verified meta build.',
      createdAt: date, updatedAt: date,
      units: formation.placements.map((placement) => ({
        unit_id: placement.unitId, rank: investment === placement.unitId ? 3 : Math.max(2, owned.get(placement.unitId) ?? 1), core: core.includes(placement.unitId),
        position: { x: placement.x, y: placement.y },
        buyAtLevel: Array.from({ length: 10 }, (_, i) => i + 1).find((level) => tierOdds(level, ctx.profiles.get(placement.unitId)!.tier) > 0),
        rollPriority: core.includes(placement.unitId) ? 1 : 3,
      })),
      flexibleHeroes: ranked.filter(({ hero }) => !ids.includes(hero.id) && hero.keywords.some((kw) => alliances.some((a) => a.keyword === kw)))
        .slice(0, 3).map(({ hero }) => hero.id),
      metadata: { gameMode: 'Standard', gameVersion: '2020-09', source: 'UnderWatch live bounded search', verified: false },
    });
  }
  return candidates.map((build) => ({ build, evaluation: evaluateBuild(build, ctx, owned, board) }))
    .sort((a, b) => b.evaluation.score - a.evaluation.score).slice(0, limit).map(({ build }) => build);
}

/** `directions` is a callback because the build search is expensive and only needed in the early game. */
export function earlyGameAdvice(ctx: GameContext, strongestOwned: { unitId: number }[], directions: () => Build[]) {
  if (!ctx.player || ctx.level > 4) return null;
  const alliances = allianceStatuses(strongestOwned.map((member) => member.unitId), ctx.profiles);
  return {
    strongestOwned: strongestOwned.map((member) => ctx.profiles.get(member.unitId)).filter((hero): hero is HeroProfile => !!hero),
    temporaryAlliance: alliances.find((alliance) => alliance.level > 0) ?? alliances[0] ?? null,
    upgrades: [...ownedCopies(ctx.player)].filter(([, copies]) => copies === 2).map(([id]) => ctx.profiles.get(id)).filter((hero): hero is HeroProfile => !!hero),
    directions: directions().slice(0, 3),
    note: 'Use owned upgrades and temporary alliances; do not lock into a final build from the first shop.',
  };
}
