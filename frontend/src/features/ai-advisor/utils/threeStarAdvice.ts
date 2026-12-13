import type { Build, PlayerState, PrivatePlayerState } from '@/types';
import type { HeroesData } from '@/utils/heroHelpers';
import { getHeroShopProbability, getPoolCountsExcludingShop, type PoolCount } from '@/utils/poolCalculator';
import { SYNERGY_THRESHOLDS, type FullTeamRecommendation } from './advisorCalculator';
import { unitPower, type HeroProfile } from '../engine/profiles';
import type { AbilityFacts } from '../engine/itemAdvisor';
import { estimateAcquisition } from '../engine/buildPlanning';

export interface ThreeStarAdvice {
  unitId: number;
  name: string;
  tier: number;
  cost: number;
  copies: number;
  rank: number;
  remaining: number | null;
  priority: 1 | 2 | 3 | 'complete' | 'unknown';
  reasons: string[];
  nextShopChance: number | null;
  bestLevel: number | null;
  investment?: {
    purchaseGold: number;
    rollGold: number | null;
    levelGold: number | null;
    basePowerGain: number;
    abilityRoles: string[];
  };
}

export function recommendThreeStars(
  player: PlayerState,
  privatePlayer: PrivatePlayerState,
  profiles: Map<number, HeroProfile>,
  heroesData: HeroesData,
  pool: Map<number, PoolCount>,
  endTeam: FullTeamRecommendation,
  currentTeam: FullTeamRecommendation | null,
  build: Build | null,
  abilityFacts?: Map<number, AbilityFacts>,
): ThreeStarAdvice[] {
  if (!Array.isArray(player.units)) return [];
  const buildIds = build ? new Set(build.units.map((unit) => unit.unit_id)) : null;
  const owned = new Map<number, { copies: number; rank: number; onBoard: boolean }>();
  for (const unit of player.units) {
    if (buildIds && !buildIds.has(unit.unit_id)) continue;
    if (!profiles.has(unit.unit_id) || !Number.isInteger(unit.rank) || unit.rank < 1 || unit.rank > 3) continue;
    const previous = owned.get(unit.unit_id) ?? { copies: 0, rank: 0, onBoard: false };
    previous.copies += 3 ** (unit.rank - 1);
    previous.rank = Math.max(previous.rank, unit.rank);
    previous.onBoard ||= !!unit.position && unit.position.y >= 0;
    owned.set(unit.unit_id, previous);
  }
  const boardIds = new Set(player.units.filter((unit) => unit.position?.y >= 0 && profiles.has(unit.unit_id) &&
    Number.isInteger(unit.rank) && unit.rank >= 1 && unit.rank <= 3).map((unit) => unit.unit_id));
  const board = [...boardIds].map((id) => profiles.get(id)!);
  const topDps = Math.max(0, ...board.map((hero) => hero.dps[0] ?? 0));
  const topTank = Math.max(0, ...board.filter((hero) => hero.melee).map((hero) => hero.ehp));
  const allianceCounts = new Map<number, number>();
  for (const hero of board) for (const keyword of hero.keywords) allianceCounts.set(keyword, (allianceCounts.get(keyword) ?? 0) + 1);
  const targetIds = new Set(endTeam.members.map((member) => member.unitId));
  for (const member of currentTeam?.members ?? []) targetIds.add(member.unitId);
  const buildRanks = new Map(build?.units.map((unit) => [unit.unit_id, unit.rank]) ?? []);
  const hasShop = Array.isArray(privatePlayer.shop_units);
  const nextPool = hasShop ? getPoolCountsExcludingShop(pool, privatePlayer.shop_units) : pool;
  const validLevel = Number.isInteger(player.level) && player.level >= 1 && player.level <= 10;
  const economySafe = Number.isFinite(player.health) && player.health > 30 && Number.isFinite(player.gold) && player.gold >= 10;

  const advice: ThreeStarAdvice[] = [...owned].map(([id, state]) => {
    const hero = profiles.get(id)!;
    const facts = abilityFacts?.get(id);
    const poolCount = pool.get(id);
    const remaining = poolCount && Number.isFinite(poolCount.remaining) ? poolCount.remaining : null;
    const needed = Math.max(0, 9 - state.copies);
    const inPlan = build ? buildRanks.has(id) : targetIds.has(id);
    const buildRank = buildRanks.get(id);
    const explicitTarget = buildRank !== undefined && buildRank >= 3;
    const carry = state.onBoard && topDps > 0 && (hero.dps[0] ?? 0) === topDps;
    const tank = state.onBoard && hero.melee && topTank > 0 && hero.ehp === topTank;
    const activeAlliance = state.onBoard && hero.keywords.some((kw) => {
      const threshold = SYNERGY_THRESHOLDS[kw]?.[0];
      return threshold !== undefined && (allianceCounts.get(kw) ?? 0) >= threshold;
    });
    const utility = !!facts && (facts.stuns || facts.heals || facts.summons);
    const keyHero = carry || tank || explicitTarget || (state.onBoard && utility);
    const reasons: string[] = [];
    if (explicitTarget) reasons.push('Saved build targets 3★.');
    else if (buildRank !== undefined) reasons.push(`Saved build targets ${buildRank}★.`);
    else if (build) reasons.push('Outside the selected build.');
    if (carry) reasons.push('Highest base attack DPS on your board (estimated carry).');
    if (tank) reasons.push('Highest base durability among your board melee heroes.');
    if (activeAlliance) reasons.push('Contributes to an active alliance.');
    if (utility) reasons.push('Provides ability-based control, healing or summons; combat impact is not quantified.');
    const dps2 = hero.dps[1] ?? 0;
    const dps3 = hero.dps[2] ?? 0;
    const hp2 = hero.health[1] ?? 0;
    const hp3 = hero.health[2] ?? 0;
    if (dps2 > 0 && dps3 > dps2) reasons.push(`3★ base attack DPS: +${Math.round((dps3 / dps2 - 1) * 100)}% vs 2★.`);
    else if (hp2 > 0 && hp3 > hp2) reasons.push(`3★ base health: +${Math.round((hp3 / hp2 - 1) * 100)}% vs 2★.`);
    if (remaining === null) reasons.push('Pool availability is unknown.');
    else if (remaining < needed) reasons.push(`Estimated pool (${remaining}) is below the ${needed} copies needed.`);
    else if (needed && remaining <= needed * 2) reasons.push('Pool is contested or has little margin; avoid overcommitting.');

    let priority: ThreeStarAdvice['priority'] = 3;
    const poolPossible = remaining !== null && remaining >= needed;
    if (state.copies >= 9) {
      priority = 'complete';
      reasons.push(state.rank >= 3 ? 'Already 3★.' : 'Nine copies owned; check for a pending merge.');
    } else if (remaining === null && inPlan && (!build || explicitTarget)) {
      priority = 'unknown';
    } else if (inPlan && poolPossible && (!build || explicitTarget)) {
      const progressEnough = hero.cost <= 2 ? (state.copies >= 3 && keyHero) || state.copies >= 5
        : hero.cost === 3 ? state.copies >= 7 : state.copies >= 8 && explicitTarget;
      if (progressEnough || (explicitTarget && hero.cost <= 2)) priority = 2;
      const focusProgress = hero.cost <= 2 ? (state.copies >= 5 && keyHero) || state.copies >= 7
        : hero.cost === 3 ? state.copies >= 7 && keyHero : state.copies >= 8 && explicitTarget;
      if (focusProgress && economySafe && remaining > needed * 2) priority = 1;
    }
    if (priority !== 'complete' && hero.cost >= 4) reasons.push('High-cost 3★ is expensive; prefer 2★ unless unusually close.');
    if (priority !== 'complete' && !economySafe) reasons.push('Low health, gold or missing economy data: avoid committing to a long chase.');
    if (priority === 3 && remaining !== null && remaining >= needed && inPlan && (!build || explicitTarget)) {
      reasons.push('Not enough progress to prioritize a 3★ chase.');
    }

    let nextShopChance: number | null = null;
    let bestLevel: number | null = null;
    if (validLevel && remaining !== null && hasShop && needed > 0) {
      nextShopChance = getHeroShopProbability(id, player.level, nextPool, heroesData);
      let bestChance = nextShopChance;
      bestLevel = player.level;
      for (let level = player.level + 1; level <= 10; level++) {
        const chance = getHeroShopProbability(id, level, nextPool, heroesData);
        if (chance > bestChance) {
          bestChance = chance;
          bestLevel = level;
        }
      }
      if (bestChance <= 0) bestLevel = null;
    }
    const rollGold = validLevel ? estimateAcquisition(id, needed, player.level, privatePlayer, pool, heroesData) : null;
    const levelGold = player.level < 10 && Number.isFinite(player.xp) && Number.isFinite(player.next_level_xp) && player.next_level_xp > player.xp
      ? Math.ceil((player.next_level_xp - player.xp) / 5) * 5 : null;
    if (needed && rollGold !== null) reasons.push(`Rough chase: ${rollGold}g in rolls + ${needed * hero.cost}g in purchases; stop and reassess after each shop.`);
    return {
      unitId: id, name: hero.name, tier: hero.tier, cost: hero.cost, copies: state.copies, rank: state.rank, remaining,
      priority, reasons, nextShopChance, bestLevel,
      investment: {
        purchaseGold: needed * hero.cost, rollGold, levelGold,
        basePowerGain: Math.max(0, unitPower(hero, 3) - unitPower(hero, 2)),
        abilityRoles: facts ? [facts.stuns ? 'control' : '', facts.heals ? 'healing' : '', facts.summons ? 'summons' : '', facts.spellDamage ? 'spell damage' : ''].filter(Boolean) : [],
      },
    };
  });

  const compare = (a: ThreeStarAdvice, b: ThreeStarAdvice) => {
    const order = (value: ThreeStarAdvice['priority']) => value === 'complete' ? 5 : value === 'unknown' ? 4 : value;
    return order(a.priority) - order(b.priority) || b.copies - a.copies || a.tier - b.tier || a.name.localeCompare(b.name);
  };
  advice.sort(compare);
  let hasFocus = false;
  for (const item of advice) {
    if (item.priority !== 1) continue;
    if (hasFocus) item.priority = 2;
    else hasFocus = true;
  }
  advice.sort(compare);
  return advice;
}
