import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import heroData from '../public/underlords_heroes.json';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';
import { recommendEconomy } from '../src/features/ai-advisor/utils/economyAdvice';
import { calculatePoolCounts } from '../src/utils/poolCalculator';
import type { Build, PlayerState, PrivatePlayerState, Unit } from '../src/types';
import type { FullTeamRecommendation } from '../src/features/ai-advisor/utils/advisorCalculator';
import type { HeroesData } from '../src/utils/heroHelpers';

const data = heroData as HeroesData;
const profiles = buildHeroProfiles(data);
const unit = (id: number, entindex: number, rank = 1, y = 3): Unit => ({
  unit_id: id, entindex, rank, position: { x: entindex % 8, y },
});
const player = (overrides: Partial<PlayerState> = {}): PlayerState => ({
  player_slot: 0, health: 90, gold: 30, level: 5, xp: 0, next_level_xp: 5,
  win_streak: 0, lose_streak: 0, board_unit_limit: 1, units: [unit(4, 1)], ...overrides,
} as PlayerState);
const privatePlayer = (overrides: Partial<PrivatePlayerState> = {}): PrivatePlayerState => ({
  player_slot: 0, shop_units: [], reroll_cost: 2, ...overrides,
} as PrivatePlayerState);
const recommendation = { members: [{ unitId: 4 }] } as FullTeamRecommendation;
const decide = (me: PlayerState, pp = privatePlayer(), others: PlayerState[] = [], build: Build | null = null) =>
  recommendEconomy(me, pp, [me, ...others], profiles, data, calculatePoolCounts([me, ...others], data), recommendation, null, build);

test('low health rolls for an available one-copy upgrade', () => {
  const me = player({ health: 20, gold: 4, units: [unit(4, 1), unit(4, 2, 1, -1)] });
  assert.equal(decide(me).action, 'roll');
});

test('levels when an affordable board slot can be filled from the bench', () => {
  const me = player({ units: [unit(4, 1), unit(81, 2, 1, -1)] });
  assert.equal(decide(me).action, 'level');
});

test('saves when gold is insufficient and uses free rolls when targets remain', () => {
  assert.equal(decide(player({ gold: 1 })).action, 'save');
  assert.equal(decide(player({ gold: 1 }), privatePlayer({ reroll_cost: 0 })).headline, 'USE FREE ROLL');
});

test('does not spend the last gold on a roll when the upgrade cannot be bought', () => {
  const me = player({ health: 20, gold: 2, units: [unit(4, 1), unit(4, 2, 1, -1)] });
  assert.equal(decide(me).action, 'save');
});

test('deploys an owned hero into an empty slot before buying XP', () => {
  const me = player({ board_unit_limit: 2, units: [unit(4, 1), unit(81, 2, 1, -1)] });
  assert.equal(decide(me).action, 'deploy');
});

test('buys an affordable target already in the shop before rerolling', () => {
  const pp = privatePlayer({ reroll_cost: 0, shop_units: [{ unit_id: 4, gold_cost: 1 }] });
  assert.equal(decide(player(), pp).action, 'buy');
});

test('visible stronger opponents change the decision when upgrades are near', () => {
  const me = player({ units: [unit(4, 1), unit(4, 2, 1, -1), unit(81, 3, 1, -1)] });
  assert.equal(decide(me).action, 'level');
  const enemy = player({ player_slot: 1, units: [unit(1, 10, 3)] });
  const advice = decide(me, privatePlayer(), [enemy]);
  assert.equal(advice.action, 'roll');
  assert.ok(advice.reasons.some((reason) => reason.includes('below the median')));
});

test('opponents health and a losing streak trigger an urgent roll before the reserve threshold', () => {
  const me = player({ health: 55, gold: 6, lose_streak: 2, units: [unit(4, 1), unit(4, 2, 1, -1)] });
  assert.equal(decide(me).action, 'save');
  const enemy = player({ player_slot: 1, health: 90, units: [unit(1, 10, 3)] });
  assert.equal(decide(me, privatePlayer(), [enemy]).action, 'roll');
});

test('does not tell the player to buy a shop target when the bench is full', () => {
  const bench = Array.from({ length: 8 }, (_, index) => unit(143, index + 10, 1, -1));
  const me = player({ units: [unit(4, 1), ...bench] });
  const pp = privatePlayer({ shop_units: [{ unit_id: 4, gold_cost: 1 }] });
  assert.equal(decide(me, pp).headline, 'BENCH FULL');
  pp.shop_units[0]!.will_combine_two_stars = true;
  assert.equal(decide(me, pp).action, 'buy');
});

test('does not chase a completed target or recommend leveling at level 10', () => {
  const build: Build = { id: 'b', name: 'Test', createdAt: '', updatedAt: '', units: [
    { unit_id: 4, rank: 1, position: { x: 0, y: 3 } },
  ] };
  const me = player({ level: 10, units: [unit(4, 1), unit(81, 2, 1, -1)] });
  assert.equal(decide(me, privatePlayer({ reroll_cost: 0 }), [], build).action, 'save');
});

test('selected build decisions ignore stale optimizer heroes and follow early 2-star targets', () => {
  const build: Build = { id: 'b', name: 'Knights', createdAt: '', updatedAt: '', units: [
    { unit_id: 81, rank: 1, position: { x: 0, y: 3 } },
  ] };
  const me = player({ units: [unit(4, 1), unit(81, 2, 1, -1)] });
  const inShop = privatePlayer({ shop_units: [{ unit_id: 81, gold_cost: 1 }] });
  const advice = decide(me, inShop, [], build);
  assert.equal(advice.action, 'buy');
  assert.match(advice.reasons.at(-1)!, /Knights/);
  assert.ok(advice.reasons.at(-1)!.includes(profiles.get(81)!.name));
  const oldTeamShop = privatePlayer({ shop_units: [{ unit_id: 4, gold_cost: 1 }] });
  assert.notEqual(decide(me, oldTeamShop, [], build).action, 'buy');
  assert.notEqual(decide({ ...me, level: 8 }, inShop, [], build).action, 'buy');
});

test('waits for core data and reports missing enemy boards or reroll cost', () => {
  assert.equal(decide(player({ health: null as unknown as number })).action, 'wait');
  const advice = decide(player(), privatePlayer({ reroll_cost: null as unknown as number }));
  assert.ok(advice.limitations.some((reason) => reason.includes('Opponent boards')));
  assert.ok(advice.limitations.some((reason) => reason.includes('Reroll cost')));
  assert.notEqual(advice.action, 'roll');
});
