import type { Build } from '@/types';
import type { HeroesData } from '@/utils/heroHelpers';
import { getHeroShopProbability, getPoolCountsExcludingShop } from '@/utils/poolCalculator';
import { buildRecommendation } from '../utils/advisorCalculator';
import { recommendEconomy, type EconomyAdvice } from '../utils/economyAdvice';
import { recommendThreeStars } from '../utils/threeStarAdvice';
import { buildTargetCopies } from '../utils/buildDecisions';
import type { AnalysisMetadata } from './advisorContext';
import { manageBench } from './benchManager';
import { estimateLevelCost, ownedCopies, planBuildTransition } from './buildPlanning';
import type { AbilityFacts } from './itemAdvisor';
import { unitPower } from './profiles';
import type { GameContext } from './scoring';

export type AdvisorActionType = 'BUY' | 'ROLL' | 'LEVEL' | 'SAVE' | 'SELL' | 'DEPLOY' | 'POSITION' | 'EQUIP_ITEM' | 'KEEP_BUILD' | 'CHANGE_BUILD' | 'WAIT';
export interface AdvisorAction {
  type: AdvisorActionType;
  title: string;
  source: 'current' | 'build' | 'safety';
  reasons: string[];
  warnings: string[];
  unitId?: number;
  entindex?: number;
  targetIds?: number[];
  targetLevel?: number;
  goldCost: number | null;
  goldReleased?: number;
  reserveGold?: number;
  expectedBaseGain: number | null;
  risk: 'low' | 'medium' | 'high' | 'unknown';
  next: string;
}

export interface DecisionPlan {
  metadata: AnalysisMetadata;
  main: AdvisorAction;
  alternative: AdvisorAction | null;
  current: EconomyAdvice | null;
  build: EconomyAdvice | null;
  comparison: AdvisorAction[];
  conflicts: string[];
  bench: ReturnType<typeof manageBench>;
  threeStars: ReturnType<typeof recommendThreeStars>;
  transition: ReturnType<typeof planBuildTransition> | null;
  rounds: { when: string; instruction: string }[];
  forecast: { income: number | null; afterTwoRounds: number | null; interest: null; streak: null; note: string };
  currentTeamIds: number[];
}

export function recommendationForIds(ids: number[], ctx: GameContext, data: HeroesData) {
  const player = ctx.player;
  const owned = new Set((player?.units ?? []).map((unit) => unit.unit_id));
  const ranks = new Map<number, number>();
  for (const unit of player?.units ?? []) ranks.set(unit.unit_id, Math.max(ranks.get(unit.unit_id) ?? 0, unit.rank));
  const lookup = new Map(ctx.allProfiles.map((hero) => [hero.id, { unitId: hero.id, heroName: hero.name, tier: hero.tier, keywords: hero.keywords }]));
  return buildRecommendation([...new Set(ids)].filter((id) => lookup.has(id)), lookup, ctx.poolCounts, data, owned,
    { pinnedHeroes: new Set(), pinnedSynergies: new Set() }, 0, ownedCopies(player), player?.level ?? 1,
    new Set((player?.units ?? []).filter((unit) => unit.position.y >= 0).map((unit) => unit.unit_id)), ctx.shopUnitIds, true, ranks);
}

export function analyzeDecision(input: {
  ctx: GameContext; data: HeroesData; build: Build | null;
  currentTeamIds?: number[]; pins?: Set<number>; abilityFacts?: Map<number, AbilityFacts>;
}): DecisionPlan {
  const { ctx, data, build } = input;
  const metadata = ctx.analysis;
  if (!metadata) throw new Error('Decision analysis requires snapshot metadata.');
  const player = ctx.player;
  const pp = ctx.privatePlayer;
  const board = (player?.units ?? []).filter((unit) => unit.position.y >= 0 && ctx.profiles.has(unit.unit_id));
  const currentTeamIds = input.currentTeamIds ?? board.map((unit) => unit.unit_id);
  const wait = (reason: string): AdvisorAction => ({
    type: 'WAIT', title: 'Wait for fresh data', source: 'safety', reasons: [reason], warnings: metadata.warnings,
    goldCost: 0, expectedBaseGain: null, risk: 'unknown', next: 'Wait for a valid game update. Sync reloads builds; it cannot force the game to send data.',
  });
  const empty: DecisionPlan = {
    metadata, main: wait(metadata.blockingWarnings[0] ?? 'Player or shop data is missing.'), alternative: null,
    current: null, build: null, comparison: [], conflicts: [], bench: [], threeStars: [], transition: null, rounds: [],
    forecast: { income: null, afterTwoRounds: null, interest: null, streak: null, note: 'Income, interest and streak effects are not confirmed.' },
    currentTeamIds,
  };
  if (metadata.blockingWarnings.length || !player || !pp) return empty;
  const currentTeam = recommendationForIds(currentTeamIds, ctx, data);
  const targetTeam = build ? recommendationForIds(build.units.map((unit) => unit.unit_id), ctx, data) : currentTeam;
  const currentStars = recommendThreeStars(player, pp, ctx.profiles, data, ctx.poolCounts, currentTeam, currentTeam, null, input.abilityFacts);
  const threeStars = build ? recommendThreeStars(player, pp, ctx.profiles, data, ctx.poolCounts, targetTeam, currentTeam, build, input.abilityFacts) : currentStars;
  const current = recommendEconomy(player, pp, ctx.players ?? [player], ctx.profiles, data, ctx.poolCounts, currentTeam, currentTeam, null, currentStars);
  const selected = build ? recommendEconomy(player, pp, ctx.players ?? [player], ctx.profiles, data, ctx.poolCounts, targetTeam, currentTeam, build, threeStars) : null;
  const copies = ownedCopies(player);
  const nextPool = getPoolCountsExcludingShop(ctx.poolCounts, pp.shop_units);
  const urgent = current.urgent ?? false;
  const risk = urgent ? 'high' : 'medium';
  const name = (id: number) => ctx.profiles.get(id)?.name ?? `#${id}`;
  const baseUpgrade = (id: number): number => {
    const hero = ctx.profiles.get(id);
    const count = copies.get(id) ?? 0;
    if (!hero || (count !== 2 && count !== 8)) return 0;
    const deployed = board.filter((unit) => unit.unit_id === id);
    if (!deployed.length) return 0;
    return Math.max(0, unitPower(hero, count === 2 ? 2 : 3) -
      deployed.reduce((sum, unit) => sum + unitPower(hero, unit.rank), 0));
  };
  const toAction = (advice: EconomyAdvice, source: AdvisorAction['source']): AdvisorAction => {
    const id = advice.unitId;
    const targets = advice.targetIds ?? [];
    const reserveUnit = (player.units ?? []).filter((unit) => unit.position.y < 0 && ctx.profiles.has(unit.unit_id))
      .sort((a, b) => unitPower(ctx.profiles.get(b.unit_id)!, b.rank) - unitPower(ctx.profiles.get(a.unit_id)!, a.rank))[0];
    const expectedBaseGain = advice.action === 'roll' ? targets.reduce((sum, target) =>
      sum + getHeroShopProbability(target, player.level, nextPool, data) * baseUpgrade(target), 0)
      : advice.action === 'buy' && id ? baseUpgrade(id)
      : advice.action === 'level' && reserveUnit ? unitPower(ctx.profiles.get(reserveUnit.unit_id)!, reserveUnit.rank) : null;
    const title = advice.action === 'buy' && id ? `Buy ${name(id)}`
      : advice.action === 'roll' ? `Roll once${targets.length ? ` for ${targets.slice(0, 2).map(name).join(' / ')}` : ''}`
      : advice.action === 'level' ? `Level up to ${advice.targetLevel ?? player.level + 1}`
      : advice.action === 'deploy' && id ? `Deploy ${name(id)}` : advice.action === 'save' ? 'Save gold' : advice.headline;
    const actionTypes: Record<EconomyAdvice['action'], AdvisorActionType> = {
      buy: 'BUY', deploy: 'DEPLOY', level: 'LEVEL', roll: 'ROLL', save: 'SAVE', wait: 'WAIT',
    };
    return {
      type: actionTypes[advice.action], title, source,
      reasons: advice.reasons.slice(-2), warnings: advice.limitations,
      unitId: id, entindex: advice.entindex, targetIds: targets, targetLevel: advice.targetLevel,
      goldCost: advice.goldCost ?? (advice.action === 'wait' || advice.action === 'save' ? 0 : null),
      reserveGold: advice.reserveGold, expectedBaseGain, risk: advice.action === 'save' ? 'low' : risk,
      next: advice.action === 'roll' ? 'Check the new shop. Buy the upgrade if affordable; reassess before another roll.'
        : advice.action === 'buy' ? 'Merge/deploy if possible, then reassess with the new board.'
        : advice.action === 'level' ? 'Fill the extra slot with an owned hero, then reassess.'
        : advice.action === 'deploy' ? 'Reassess the filled board before buying XP or rolling.'
        : 'Recheck the next shop or preparation phase; do not spend just to follow a level guide.',
    };
  };
  const currentAction = toAction(current, 'current');
  const buildAction = selected ? toAction(selected, 'build') : null;
  const bench = manageBench(player, build, ctx.profiles, threeStars, input.pins);
  let main = buildAction ?? currentAction;
  const conflicts: string[] = [];
  const distinct = (a: AdvisorAction, b: AdvisorAction) => a.type !== b.type || a.unitId !== b.unitId ||
    a.targetLevel !== b.targetLevel || a.targetIds?.join(',') !== b.targetIds?.join(',');
  if (buildAction && distinct(currentAction, buildAction)) {
    if (urgent && !['SAVE', 'WAIT'].includes(currentAction.type)) {
      main = currentAction;
      conflicts.push('Health pressure: stabilize the owned board first; postpone the long-term build investment.');
    } else {
      conflicts.push('The selected build sets the investment direction; the current-board option remains an alternative.');
    }
  }
  if (currentAction.type === 'DEPLOY') main = currentAction;
  const immediate = [currentAction, buildAction].filter((action): action is AdvisorAction => !!action && action.type === 'BUY')
    .find((action) => pp.shop_units.some((offer) => offer.unit_id === action.unitId && (offer.will_combine_two_stars || offer.will_combine_three_stars)));
  if (immediate && main.type !== 'DEPLOY') {
    main = immediate;
    if (buildAction && distinct(immediate, buildAction)) conflicts.push('A confirmed shop merge takes priority over a speculative roll or future level.');
  }
  const benchFull = (player.units ?? []).filter((unit) => unit.position.y < 0).length >= 8;
  const canHoldHit = (ids: number[]) => !benchFull || ids.some((id) => copies.get(id) === 2 || copies.get(id) === 8) ||
    bench.some((entry) => entry.status === 'sell' && entry.gold !== null);
  const targets = build ? buildTargetCopies(build, player.level) : new Map(currentTeamIds.map((id) =>
    [id, currentStars.some((entry) => entry.unitId === id && (entry.priority === 1 || entry.priority === 2) && entry.copies >= 5) ? 9 : 3]));
  const blockedOffer = pp.shop_units.find((offer) => targets.has(offer.unit_id) &&
    !offer.will_combine_two_stars && !offer.will_combine_three_stars &&
    (copies.get(offer.unit_id) ?? 0) < (targets.get(offer.unit_id) ?? 0) &&
    (main.type === 'BUY' ? offer.unit_id === main.unitId : main.type === 'WAIT'));
  if (benchFull && blockedOffer) {
    const sale = bench.find((entry) => entry.status === 'sell' && entry.gold !== null &&
      Number.isFinite(blockedOffer.gold_cost) && player.gold + entry.gold! >= blockedOffer.gold_cost!);
    main = sale ? {
      type: 'SELL', title: `Sell reserve ${sale.hero.name}`, source: 'safety', unitId: sale.unit.unit_id, entindex: sale.unit.entindex,
      goldCost: 0, goldReleased: sale.gold!, expectedBaseGain: null, risk: 'medium', reasons: [sale.reason, `Free one bench slot for ${name(blockedOffer.unit_id)}.`],
      warnings: ['Do not sell a deployed hero. Confirm the same shop offer is still present.'],
      next: `Buy ${name(blockedOffer.unit_id)} if still affordable, then stop and reassess.`,
    } : { ...wait('Bench is full and no safe, priced reserve sale is confirmed.'), title: 'Keep the board; check bench space', next: 'Do not roll away the target offer. Review protected bench heroes.' };
  }
  if (main.type === 'ROLL' && !canHoldHit(main.targetIds ?? [])) {
    main = { ...wait('Bench is full: no immediate merge or safe priced reserve sale is available.'), title: 'Review bench space before rolling' };
  }
  if (main.type === 'ROLL' && main.goldCost !== null && main.goldCost > 0) {
    const purchaseReserve = Math.max(...(main.targetIds ?? []).flatMap((id) => {
      const hero = ctx.profiles.get(id); return hero ? [hero.cost] : [];
    }));
    const reserve = urgent ? 0 : main.reserveGold ?? 0;
    if (!Number.isFinite(purchaseReserve) || player.gold - main.goldCost - purchaseReserve < reserve) {
      conflicts.push('Roll rejected: preserve enough gold to buy the hit as well as the chosen reserve.');
      main = { ...toAction({ action: 'save', headline: 'SAVE GOLD', reasons: ['Keep the upgrade purchase cost and reserve before rolling.'], limitations: [], goldCost: 0, reserveGold: reserve }, 'safety'), risk: urgent ? 'high' : 'low' };
    }
  }
  const comparison = [currentAction, ...(buildAction ? [buildAction] : [])];
  if (!comparison.some((action) => action.type === 'SAVE')) comparison.push(toAction({
    action: 'save', headline: 'SAVE GOLD', reasons: ['Keep gold for the next observed opportunity.'], limitations: [], goldCost: 0,
  }, 'current'));
  const needed = [...targets].filter(([id, target]) => (copies.get(id) ?? 0) < target).map(([id]) => id);
  const reserve = urgent ? 0 : selected?.reserveGold ?? current.reserveGold ?? 20;
  const rollTargets = needed.filter((id) => getHeroShopProbability(id, player.level, nextPool, data) > 0 &&
    player.gold - pp.reroll_cost - (ctx.profiles.get(id)?.cost ?? Infinity) >= reserve);
  if (!benchFull && Number.isFinite(pp.reroll_cost) && pp.reroll_cost >= 0 && rollTargets.length) {
    comparison.push(toAction({ action: 'roll', headline: 'ROLL', goldCost: pp.reroll_cost, reserveGold: reserve, targetIds: rollTargets,
      reasons: ['Feasible one-shop search; no upgrade is guaranteed.'], limitations: [] }, build ? 'build' : 'current'));
  }
  const levelCost = estimateLevelCost(player);
  if (levelCost !== null && player.gold - levelCost >= reserve &&
    player.units.some((unit) => unit.position.y < 0 && ctx.profiles.has(unit.unit_id)) &&
    board.length >= player.board_unit_limit) {
    comparison.push(toAction({ action: 'level', headline: 'LEVEL', goldCost: levelCost, reserveGold: reserve, targetLevel: player.level + 1,
      reasons: ['Feasible extra board slot for an owned reserve; compare against an immediate upgrade.'], limitations: [] }, build ? 'build' : 'current'));
  }
  for (const offer of pp.shop_units.filter((offer) => needed.includes(offer.unit_id) && Number.isFinite(offer.gold_cost) &&
    offer.gold_cost! >= 0 && offer.gold_cost! <= player.gold && (!benchFull || offer.will_combine_two_stars || offer.will_combine_three_stars))) {
    comparison.push(toAction({ action: 'buy', headline: 'BUY', unitId: offer.unit_id, goldCost: offer.gold_cost,
      reasons: ['A needed hero is visible and affordable.'], limitations: [] }, build ? 'build' : 'current'));
  }
  const canFundHit = (action: AdvisorAction) => action.goldCost === 0 || (!!action.targetIds?.length && action.targetIds.every((id) =>
    player.gold - (action.goldCost ?? Infinity) - (ctx.profiles.get(id)?.cost ?? Infinity) >= (urgent ? 0 : action.reserveGold ?? 0)));
  const feasibleComparison = comparison.filter((action, index) => !comparison.slice(0, index).some((other) => !distinct(action, other)) &&
    (action.type !== 'ROLL' || (canHoldHit(action.targetIds ?? []) && canFundHit(action))));
  const alternatives = feasibleComparison.filter((action) => distinct(action, main));
  const alternative = alternatives.find((action) => action.type !== 'WAIT') ?? alternatives[0] ?? null;
  const income = Number.isFinite(pp.gold_earned_this_round) && pp.gold_earned_this_round >= 0 ? pp.gold_earned_this_round : null;
  const cost = main.goldCost;
  const forecast = {
    income, afterTwoRounds: income !== null && cost !== null ? player.gold - cost + (main.goldReleased ?? 0) + income * 2 : null,
    interest: null, streak: null,
    note: 'Conditional cash scenario only: this reported round income repeats twice. Interest, future streaks, damage and extra purchases are unknown; not an income prediction.',
  };
  return {
    metadata, main, alternative, current, build: selected, comparison: feasibleComparison, conflicts, bench, threeStars,
    transition: build ? planBuildTransition(build, ctx, data) : null, forecast, currentTeamIds,
    rounds: [
      { when: ctx.player?.round_phase === 'combat' ? 'Next preparation' : 'Now / preparation', instruction: main.title },
      { when: 'After this action', instruction: main.next },
      { when: 'Following 1–2 rounds', instruction: main.type === 'ROLL'
        ? 'If the upgrade arrives, stop rolling and rebuild economy. If it does not, reassess health, pool and gold before spending more.'
        : 'Re-evaluate after a new shop, level or health change. The plan is conditional, not a fixed sequence.' },
    ],
  };
}
