import type { Build, PlayerState, PrivatePlayerState } from '@/types';
import type { HeroesData } from '@/utils/heroHelpers';
import { getHeroShopProbability, getPoolCountsExcludingShop, shopOdds, type PoolCount } from '@/utils/poolCalculator';
import type { HeroProfile } from '../engine/profiles';
import type { OptimalLevelInfo } from './advisorCalculator';
import { buildTargetCopies } from './buildDecisions';

export interface BuildHeroLevelPlan {
  unitId: number;
  name: string;
  cost: number;
  targetRank: number;
  buyAtLevel: number;
  upgradeAtLevel: number | null;
  rollPriority: 1 | 2 | 3;
  buyAvailable: boolean;
  upgradeAvailable: boolean | null;
}

export function getBuildRollPlan(
  build: Build,
  player: PlayerState,
  privatePlayer: PrivatePlayerState,
  profiles: Map<number, HeroProfile>,
  heroesData: HeroesData,
  pool: Map<number, PoolCount>,
) {
  if (!Number.isInteger(player.level) || player.level < 1 || player.level > 10 || !Array.isArray(player.units)) return null;
  const targets = buildTargetCopies(build, player.level);
  const copies = new Map<number, number>();
  for (const unit of player.units) {
    if (!Number.isInteger(unit.rank) || unit.rank < 1 || unit.rank > 3) continue;
    copies.set(unit.unit_id, (copies.get(unit.unit_id) ?? 0) + 3 ** (unit.rank - 1));
  }
  const missingData = [...targets.keys()].filter((id) => !profiles.has(id) || !pool.has(id));
  const needed = [...targets].flatMap(([id, target]) => {
    const hero = profiles.get(id);
    if (!hero || !pool.has(id) || (copies.get(id) ?? 0) >= target) return [];
    return [{ hero, copies: copies.get(id) ?? 0, target }];
  });
  const shopKnown = Array.isArray(privatePlayer.shop_units);
  const nextPool = shopKnown ? getPoolCountsExcludingShop(pool, privatePlayer.shop_units) : pool;
  const allLevels: OptimalLevelInfo[] = [];
  for (let level = player.level; level <= 10; level++) {
    const tiers = new Map<number, { odds: number; heroCount: number }>();
    let teamRollScore = 0;
    for (const { hero } of needed) {
      const chance = getHeroShopProbability(hero.id, level, nextPool, heroesData);
      if (chance <= 0) continue;
      teamRollScore += chance;
      const odds = shopOdds[String(level) as keyof typeof shopOdds][`tier${hero.tier}` as keyof (typeof shopOdds)['1']];
      const tier = tiers.get(hero.tier);
      if (tier) tier.heroCount++;
      else tiers.set(hero.tier, { odds, heroCount: 1 });
    }
    allLevels.push({ level, teamRollScore, tierBreakdown: [...tiers].map(([tier, value]) => ({ tier, ...value })).sort((a, b) => a.tier - b.tier) });
  }
  const optimalLevel = allLevels.reduce((best, current) => current.teamRollScore > best.teamRollScore ? current : best);
  return { needed, missingData, shopKnown, allLevels, optimalLevel };
}

export function getBuildArchetypeHint(name: string): { investment: string; final: string } | null {
  const hints: { pattern: RegExp; investment: string; final: string }[] = [
    { pattern: /poisoner.*assassin/i, investment: '6–7', final: '9' },
    { pattern: /fallen.*hunter/i, investment: '7–8', final: '9' },
    { pattern: /heartless.*hunter/i, investment: '7–8', final: '9' },
    { pattern: /\bknights?\b/i, investment: '5–6', final: '8–9' },
    { pattern: /\bbrawny\b/i, investment: '5–6', final: '9' },
    { pattern: /\bmages?\b/i, investment: '7–8', final: '9' },
    { pattern: /\bshamans?\b/i, investment: '8–9', final: '10' },
    { pattern: /\bbrutes?\b/i, investment: '7–8', final: '9' },
  ];
  const hint = hints.find((entry) => entry.pattern.test(name));
  return hint ? { investment: hint.investment, final: hint.final } : null;
}

export function getBuildLevelPlan(build: Build, profiles: Map<number, HeroProfile>): BuildHeroLevelPlan[] {
  const seen = new Set<number>();
  return build.units.flatMap((unit) => {
    const hero = profiles.get(unit.unit_id);
    if (!hero || seen.has(unit.unit_id) || hero.tier < 1 || hero.tier > 5) return [];
    seen.add(unit.unit_id);
    const tierKey = `tier${hero.tier}` as keyof (typeof shopOdds)['4'];
    const firstLevel = [4, 5, 6, 7, 8, 9, 10].find(
      (level) => shopOdds[String(level) as keyof typeof shopOdds][tierKey] > 0
    );
    if (firstLevel === undefined) return [];
    const suggestedUpgrade = [4, 5, 7, 8, 9][hero.tier - 1]!;
    const buyAtLevel = unit.buyAtLevel ?? Math.max(firstLevel, hero.tier === 4 ? 8 : hero.tier === 5 ? 9 : 4);
    const upgradeAtLevel = unit.upgradeAtLevel ?? (unit.rank >= 2 ? suggestedUpgrade : null);
    const levelOdds = shopOdds[String(buyAtLevel) as keyof typeof shopOdds];
    const upgradeOdds = upgradeAtLevel === null ? null : shopOdds[String(upgradeAtLevel) as keyof typeof shopOdds];
    return [{
      unitId: unit.unit_id,
      name: hero.name,
      cost: hero.cost,
      targetRank: unit.rank,
      buyAtLevel,
      upgradeAtLevel,
      rollPriority: unit.rollPriority ?? (unit.core ? 1 : unit.rank >= 3 ? 2 : 3),
      buyAvailable: !!levelOdds && levelOdds[tierKey] > 0,
      upgradeAvailable: upgradeAtLevel === null ? null : !!upgradeOdds && upgradeOdds[tierKey] > 0,
    }];
  });
}
