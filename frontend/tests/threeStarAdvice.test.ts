import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import heroData from '../public/underlords_heroes.json';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';
import { recommendThreeStars } from '../src/features/ai-advisor/utils/threeStarAdvice';
import { recommendEconomy } from '../src/features/ai-advisor/utils/economyAdvice';
import { calculatePoolCounts } from '../src/utils/poolCalculator';
import type { Build, PlayerState, PrivatePlayerState, Unit } from '../src/types';
import type { FullTeamRecommendation } from '../src/features/ai-advisor/utils/advisorCalculator';
import type { HeroesData } from '../src/utils/heroHelpers';

const data = heroData as HeroesData;
const profiles = buildHeroProfiles(data);
const unit = (id: number, entindex: number, rank = 1, y = -1): Unit => ({
  unit_id: id, entindex, rank, position: { x: entindex % 8, y },
});
const player = (units: Unit[], overrides: Partial<PlayerState> = {}): PlayerState => ({
  player_slot: 0, health: 80, gold: 30, level: 7, board_unit_limit: 1, xp: 0, next_level_xp: 5,
  win_streak: 0, lose_streak: 0, units, ...overrides,
} as PlayerState);
const pp = { player_slot: 0, shop_units: [], reroll_cost: 2 } as unknown as PrivatePlayerState;
const rec = (...ids: number[]) => ({ members: ids.map((unitId) => ({ unitId })) }) as FullTeamRecommendation;
const build = (id: number, rank: number): Build => ({
  id: 'target', name: 'Target', createdAt: '', updatedAt: '',
  units: [{ unit_id: id, rank, position: { x: 0, y: 3 } }],
});
const fiveTusk = [unit(4, 1, 2, 3), unit(4, 2), unit(4, 3)];

test('focuses an owned low-cost carry with five copies and a healthy available pool', () => {
  const me = player(fiveTusk);
  const advice = recommendThreeStars(me, pp, profiles, data, calculatePoolCounts([me], data), rec(4), null, null);
  assert.equal(advice[0]?.copies, 5);
  assert.equal(advice[0]?.priority, 1);
  assert.ok(advice[0]?.reasons.some((reason) => reason.includes('estimated carry')));
  assert.ok((advice[0]?.bestLevel ?? 0) >= me.level);
  const shop = { ...pp, shop_units: [{ unit_id: 4, gold_cost: 1 }] };
  assert.equal(recommendEconomy(me, shop, [me], profiles, data, calculatePoolCounts([me], data), rec(4), null, null).action, 'buy');
});

test('a saved 2-star target is not treated as a 3-star chase', () => {
  const me = player(fiveTusk);
  const advice = recommendThreeStars(me, pp, profiles, data, calculatePoolCounts([me], data), rec(4), null, build(4, 2));
  assert.equal(advice[0]?.priority, 3);
  assert.ok(advice[0]?.reasons.some((reason) => reason.includes('targets 2★')));
});

test('selected builds show only owned target heroes, even when the previous recommendation differs', () => {
  const me = player([...fiveTusk, unit(81, 5, 1, 3)]);
  const pool = calculatePoolCounts([me], data);
  const selected = recommendThreeStars(me, pp, profiles, data, pool, rec(4), rec(4), build(81, 3));
  assert.deepEqual(selected.map((entry) => entry.unitId), [81]);
  assert.equal(recommendThreeStars(me, pp, profiles, data, pool, rec(4), null, build(26, 3)).length, 0);
  assert.equal(recommendThreeStars(me, pp, profiles, data, pool, rec(4), null, null).length, 2);
});

test('considers a three-cost carry at seven copies and respects an explicit expensive target', () => {
  const lycan = player([unit(26, 1, 2, 3), unit(26, 2, 2), unit(26, 3)]);
  assert.equal(recommendThreeStars(lycan, pp, profiles, data, calculatePoolCounts([lycan], data), rec(26), null, null)[0]?.priority, 1);
  const axe = player([unit(1, 1, 2, 3), unit(1, 2, 2), unit(1, 3), unit(1, 4)], { level: 10 });
  const pool = calculatePoolCounts([axe], data);
  const target = build(1, 3);
  assert.equal(recommendThreeStars(axe, pp, profiles, data, pool, rec(1), null, target)[0]?.priority, 2);
  const shop = { ...pp, shop_units: [{ unit_id: 1, gold_cost: 5 }] };
  assert.equal(recommendEconomy(axe, shop, [axe], profiles, data, pool, rec(1), null, target).action, 'buy');
});

test('limits pursuit when the estimated pool cannot supply the needed copies', () => {
  const me = player(fiveTusk);
  const pool = calculatePoolCounts([me], data);
  pool.set(4, { total: 30, remaining: 1 });
  const advice = recommendThreeStars(me, pp, profiles, data, pool, rec(4), null, null);
  assert.equal(advice[0]?.priority, 3);
  assert.ok(advice[0]?.reasons.some((reason) => reason.includes('below the 4 copies needed')));
  pool.delete(4);
  assert.equal(recommendThreeStars(me, pp, profiles, data, pool, rec(4), null, null)[0]?.priority, 'unknown');
});

test('expensive heroes are not automatically chased and low health downgrades the focus', () => {
  const me = player(fiveTusk, { health: 20 });
  assert.equal(recommendThreeStars(me, pp, profiles, data, calculatePoolCounts([me], data), rec(4), null, null)[0]?.priority, 2);
  const axe = player([unit(1, 1, 2, 3), unit(1, 2, 2), unit(1, 3), unit(1, 4)], { level: 10 });
  const pool = calculatePoolCounts([axe], data);
  assert.equal(recommendThreeStars(axe, pp, profiles, data, pool, rec(1), null, null)[0]?.priority, 3);
  assert.equal(recommendEconomy(axe, { ...pp, reroll_cost: 0 }, [axe], profiles, data, pool, rec(1), null, null).action, 'save');
});

test('marks completed copies and permits at most one focus candidate', () => {
  const units = [...fiveTusk, unit(81, 4, 2, 3), unit(81, 5), unit(81, 6), unit(2, 7, 3, 3)];
  const me = player(units);
  const advice = recommendThreeStars(me, pp, profiles, data, calculatePoolCounts([me], data), rec(4, 81, 2), null, null);
  assert.equal(advice.filter((entry) => entry.priority === 1).length, 1);
  assert.equal(advice.find((entry) => entry.unitId === 2)?.priority, 'complete');
});

test('next-roll chance excludes copies currently in the shop', () => {
  const me = player(fiveTusk);
  const pool = calculatePoolCounts([me], data);
  const emptyShop = recommendThreeStars(me, pp, profiles, data, pool, rec(4), null, null)[0]!;
  const shop = { ...pp, shop_units: [{ unit_id: 4 }] };
  const withShop = recommendThreeStars(me, shop, profiles, data, pool, rec(4), null, null)[0]!;
  assert.ok((withShop.nextShopChance ?? 0) < (emptyShop.nextShopChance ?? 0));
  const invalidLevel = player(fiveTusk, { level: 0 });
  const withoutOdds = recommendThreeStars(invalidLevel, pp, profiles, data, pool, rec(4), null, null)[0]!;
  assert.equal(withoutOdds.nextShopChance, null);
  assert.equal(withoutOdds.bestLevel, null);
});
