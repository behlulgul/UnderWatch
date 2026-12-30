import type { Build, PlayerState, PrivatePlayerState } from '@/types';
import type { HeroesData } from '@/utils/heroHelpers';
import { getHeroShopProbability, getPoolCountsExcludingShop, type PoolCount } from '@/utils/poolCalculator';
import { unitPower, type HeroProfile } from '../engine/profiles';
import type { FullTeamRecommendation } from './advisorCalculator';
import { buildTargetCopies } from './buildDecisions';
import { recommendThreeStars, type ThreeStarAdvice } from './threeStarAdvice';
import { estimateLevelCost } from '../engine/buildPlanning';

export interface EconomyAdvice {
  action: 'roll' | 'level' | 'save' | 'buy' | 'deploy' | 'wait';
  headline: string;
  reasons: string[];
  limitations: string[];
  unitId?: number;
  entindex?: number;
  goldCost?: number;
  reserveGold?: number;
  targetIds?: number[];
  targetLevel?: number;
  urgent?: boolean;
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const medianOf = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export function recommendEconomy(
  player: PlayerState,
  privatePlayer: PrivatePlayerState,
  players: PlayerState[],
  profiles: Map<number, HeroProfile>,
  heroesData: HeroesData,
  pool: Map<number, PoolCount>,
  endTeam: FullTeamRecommendation,
  currentTeam: FullTeamRecommendation | null,
  build: Build | null,
  threeStarAdvice?: ThreeStarAdvice[],
): EconomyAdvice {
  const unavailable = (message: string): EconomyAdvice => ({
    action: 'wait', headline: 'WAIT FOR DATA', reasons: [message], limitations: [],
  });
  if (!isNumber(player.health) || player.health <= 0 || !isNumber(player.gold) || player.gold < 0 ||
      !isNumber(player.level) || player.level < 1 || player.level > 10 || !Array.isArray(player.units)) {
    return unavailable('Waiting for valid health, gold, level and owned hero data.');
  }

  const owned = player.units.filter((u) => profiles.has(u.unit_id));
  const board = owned.filter((u) => u.position && u.position.y >= 0);
  if (!board.length) return unavailable('Waiting for heroes on your board before evaluating the economy.');
  const reasons = [`Health ${player.health} · gold ${player.gold} · level ${player.level}.`];
  const limitations: string[] = [];
  const copies = new Map<number, number>();
  const ranks = new Map<number, number>();
  for (const unit of owned) {
    if (!isNumber(unit.rank) || unit.rank < 1 || unit.rank > 3) continue;
    copies.set(unit.unit_id, (copies.get(unit.unit_id) ?? 0) + 3 ** (unit.rank - 1));
    ranks.set(unit.unit_id, Math.max(ranks.get(unit.unit_id) ?? 0, unit.rank));
  }

  const strength = (units: typeof owned) => units.reduce((sum, unit) => {
    const profile = profiles.get(unit.unit_id);
    return profile && isNumber(unit.rank) && unit.rank >= 1 && unit.rank <= 3 ? sum + unitPower(profile, unit.rank) : sum;
  }, 0);
  const aliveOpponents = players.filter((p) => p.player_slot !== player.player_slot && isNumber(p.health) && p.health > 0);
  const opponentHealth = aliveOpponents.map((p) => p.health);
  const healthBehind = opponentHealth.length > 0 && player.health <= medianOf(opponentHealth) - 25;
  if (opponentHealth.length) {
    reasons.push(`Living opponents' median health: ${medianOf(opponentHealth)}.`);
  } else {
    limitations.push('Living opponents\' health is unavailable.');
  }
  const enemyStrengths = aliveOpponents
    .filter((p) => Array.isArray(p.units))
    .map((p) => p.units.filter((u) => u.position && u.position.y >= 0 && profiles.has(u.unit_id)))
    .filter((units) => units.length > 0)
    .map(strength);
  let behind = false;
  if (enemyStrengths.length) {
    const median = medianOf(enemyStrengths);
    behind = strength(board) < median * 0.8;
    reasons.push(behind
      ? `Your board's estimated strength is below the median of ${enemyStrengths.length} visible opponent(s).`
      : `Your board is not far below the median of ${enemyStrengths.length} visible opponent(s).`);
    limitations.push('Board strength is an estimate based on hero tiers and stars, not combat outcomes.');
  } else {
    limitations.push('Opponent boards are unavailable; relative board strength was not evaluated.');
  }

  const losing = isNumber(player.lose_streak) && player.lose_streak >= 2;
  const winning = isNumber(player.win_streak) && player.win_streak >= 2;
  if (losing) reasons.push(`Losing streak: ${player.lose_streak}.`);
  else if (winning) reasons.push(`Winning streak: ${player.win_streak}.`);
  const urgent = player.health <= 30 || (player.health <= 50 && (behind || losing)) ||
    (player.health <= 60 && healthBehind && (behind || losing));
  const reserve = urgent ? 0 : (behind || player.health <= 50 ? 10 : 20);
  const targetCopies = build ? buildTargetCopies(build, player.level) : new Map<number, number>();
  const threeStars = build ? [] : (threeStarAdvice ?? recommendThreeStars(
    player, privatePlayer, profiles, heroesData, pool, endTeam, currentTeam, null
  ));
  const threeStarTargets = new Set(threeStars.filter((entry) => entry.priority === 1 || entry.priority === 2).map((entry) => entry.unitId));
  const targetIds = build
    ? new Set([...targetCopies.keys()].filter((id) => profiles.has(id)))
    : new Set(endTeam.members.map((member) => member.unitId));
  if (!build) for (const member of currentTeam?.members ?? []) targetIds.add(member.unitId);
  if (build && targetIds.size < targetCopies.size) limitations.push('Some selected build heroes are unavailable in hero data.');
  if (build && targetIds.size === 0) return unavailable('No selected build heroes can be evaluated.');
  const targetNames = (ids: number[]) => {
    const names = ids.slice(0, 3).map((id) => profiles.get(id)?.name ?? `#${id}`);
    return names.join(', ') + (ids.length > 3 ? ` +${ids.length - 3}` : '');
  };
  const needed = [...targetIds].filter((id) => {
    const count = copies.get(id) ?? 0;
    const rank = ranks.get(id) ?? 0;
    const target = build ? targetCopies.get(id)! : rank >= 2 ? (count >= 5 && threeStarTargets.has(id) ? 9 : 3) : 3;
    return count < target;
  });

  const shop = Array.isArray(privatePlayer.shop_units) ? privatePlayer.shop_units : [];
  if (!Array.isArray(privatePlayer.shop_units)) limitations.push('Shop contents are unavailable; check the current shop before rerolling.');
  const benchFull = player.units.filter((unit) => unit.position?.y < 0).length >= 8;
  const targetsInShop = shop.filter((unit) => targetIds.has(unit.unit_id) && needed.includes(unit.unit_id));
  // Shop order says nothing about value: take the offer that completes an upgrade now, if there is one.
  const mergeValue = (unit: (typeof shop)[number]) => unit.will_combine_three_stars ? 3 : unit.will_combine_two_stars ? 2
    : (copies.get(unit.unit_id) ?? 0) % 3 === 2 ? 1 : 0;
  const offeredTarget = targetsInShop.filter((unit) =>
    (!benchFull || unit.will_combine_two_stars || unit.will_combine_three_stars) &&
    isNumber(unit.gold_cost) && unit.gold_cost >= 0 && unit.gold_cost <= player.gold)
    .sort((a, b) => mergeValue(b) - mergeValue(a))[0];
  if (offeredTarget) {
    reasons.push(build ? `Buy ${targetNames([offeredTarget.unit_id])} for ${build.name} before rerolling.` :
      'An affordable target hero is in the current shop; consider buying it before rerolling.');
    return { action: 'buy', headline: 'BUY TARGET FIRST', reasons, limitations, urgent, unitId: offeredTarget.unit_id, goldCost: offeredTarget.gold_cost };
  }
  if (targetsInShop.some((unit) => !isNumber(unit.gold_cost) || unit.gold_cost < 0)) {
    reasons.push('A target hero is in the shop, but its cost is unavailable. Check it before spending or rerolling.');
    return { action: 'wait', headline: 'CHECK THE SHOP', reasons, limitations, urgent };
  }
  if (benchFull && targetsInShop.some((unit) => isNumber(unit.gold_cost) && unit.gold_cost <= player.gold)) {
    reasons.push('A target hero is in the shop but the bench is full; make room before buying or rerolling.');
    return { action: 'wait', headline: 'BENCH FULL', reasons, limitations, urgent };
  }

  const nextPool = getPoolCountsExcludingShop(pool, shop);
  const availableTargets = needed.filter((id) => getHeroShopProbability(id, player.level, nextPool, heroesData) > 0);
  const near = needed.filter((id) => {
    const count = copies.get(id) ?? 0;
    return (count === 2 || count === 8) && availableTargets.includes(id);
  });
  if (near.length) reasons.push(`${near.length} target hero(es) need one copy to upgrade and can appear at this level.`);
  else reasons.push('No target upgrade is one available copy away at this level.');

  const rerollCost = privatePlayer.reroll_cost;
  const knownRollCost = isNumber(rerollCost) && rerollCost >= 0;
  const affordableAfterRoll = (id: number) => {
    const hero = profiles.get(id);
    return knownRollCost && hero && isNumber(hero.cost) && hero.cost > 0 && player.gold >= rerollCost + hero.cost;
  };
  const purchasableTargets = availableTargets.filter(affordableAfterRoll);
  const purchasableNear = near.filter(affordableAfterRoll);
  const canRoll = knownRollCost && Array.isArray(privatePlayer.shop_units) &&
    player.gold >= rerollCost && purchasableTargets.length > 0;
  if (knownRollCost) reasons.push(`Reroll cost: ${rerollCost}g.`);
  else limitations.push('Reroll cost is unavailable.');
  if (near.length && !purchasableNear.length && knownRollCost) {
    reasons.push('Keep enough gold after a reroll to buy a needed upgrade.');
  }

  const boardIds = new Set(board.map((unit) => unit.entindex));
  const extraUnit = owned.some((unit) => !boardIds.has(unit.entindex) && unit.position?.y < 0);
  const boardLimitKnown = isNumber(player.board_unit_limit) && player.board_unit_limit > 0;
  if (!boardLimitKnown) limitations.push('Board unit limit is unavailable.');
  const levelCost = estimateLevelCost(player);
  if (levelCost !== null) reasons.push(`${player.next_level_xp - player.xp} XP to level ${player.level + 1} (approximately ${levelCost}g).`);
  else if (player.level < 10) limitations.push('XP progress is unavailable; leveling cost cannot be estimated.');
  if (extraUnit) reasons.push('An owned reserve hero can use an extra board slot.');
  if (extraUnit && boardLimitKnown && board.length < player.board_unit_limit) {
    reasons.push('Your board already has an empty slot; deploy a reserve hero before spending on XP.');
    const reserveUnit = owned.find((unit) => unit.position?.y < 0);
    return { action: 'deploy', headline: 'DEPLOY FIRST', reasons, limitations, urgent, unitId: reserveUnit?.unit_id, entindex: reserveUnit?.entindex, goldCost: 0 };
  }

  const canLevel = levelCost !== null && player.gold >= levelCost;
  const canSpendOnLevel = canLevel && (urgent || player.gold - levelCost >= reserve);
  const canSpendOnRoll = canRoll && (urgent || rerollCost === 0 || player.gold - rerollCost >= reserve);
  const shopScore = (level: number) => needed.reduce(
    (sum, id) => sum + getHeroShopProbability(id, level, nextPool, heroesData), 0
  );
  const currentOdds = shopScore(player.level);
  const nextOdds = player.level < 10 ? shopScore(player.level + 1) : 0;
  const nextLevelImprovesOdds = nextOdds > currentOdds * 1.15;

  if (rerollCost === 0 && canRoll) {
    reasons.push(build ? `Free roll: look for ${targetNames(purchasableTargets)}.` :
      'The next reroll is free and at least one needed target can appear.');
    return { action: 'roll', headline: 'USE FREE ROLL', reasons, limitations, urgent, goldCost: 0, targetIds: purchasableTargets, reserveGold: reserve };
  }
  if (purchasableNear.length && canSpendOnRoll && (urgent || behind || losing || rerollCost === 0 || !canSpendOnLevel)) {
    reasons.push(build ? `Roll for ${targetNames(purchasableNear)}; ${urgent ? 'your health is low' : 'an upgrade is one copy away'}.` :
      urgent ? 'Low health makes an immediate upgrade more valuable than saving.' : 'An immediate upgrade can strengthen the board without waiting for a level.');
    return { action: 'roll', headline: 'ROLL FOR UPGRADES', reasons, limitations, urgent, goldCost: rerollCost, reserveGold: reserve, targetIds: purchasableNear };
  }
  const levelAddsUnit = extraUnit && boardLimitKnown && board.length >= player.board_unit_limit;
  if (canSpendOnLevel && (levelAddsUnit || nextLevelImprovesOdds)) {
    reasons.push(levelAddsUnit ? 'Leveling now allows another owned hero onto the board.' :
      build ? `The next level improves shop odds for ${build.name}.` : 'The next level improves target shop odds.');
    return { action: 'level', headline: 'LEVEL UP', reasons, limitations, urgent, goldCost: levelCost ?? undefined, reserveGold: reserve, targetLevel: player.level + 1 };
  }
  if (purchasableNear.length && canSpendOnRoll) {
    reasons.push(build ? `Roll for ${targetNames(purchasableNear)}; an upgrade is one copy away.` :
      'Available upgrades make rolling useful at the current level.');
    return { action: 'roll', headline: 'ROLL FOR UPGRADES', reasons, limitations, urgent, goldCost: rerollCost, reserveGold: reserve, targetIds: purchasableNear };
  }
  if (urgent && canLevel && levelCost !== null && !levelAddsUnit && !nextLevelImprovesOdds) {
    reasons.push('Leveling has no visible immediate board or shop benefit; save until a useful purchase appears.');
  } else if (urgent && !canRoll && !canLevel) {
    reasons.push('A useful reroll or the next level is not currently confirmed as affordable.');
  } else {
    reasons.push(`Save gold${reserve ? `; use ${reserve}g as a cautious reserve` : ''} until ${build ? 'a build upgrade' : 'an upgrade'} or useful level-up is available.`);
  }
  return { action: 'save', headline: 'SAVE GOLD', reasons, limitations, urgent, goldCost: 0, reserveGold: reserve };
}
