import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Build, Unit } from '../src/types';
import { buildFocusBonus, scoreBuildDecisions, targetTeam } from '../src/features/ai-advisor/utils/buildDecisions';
import { buildRecommendation, calculateAverageHeroStats, calculateHeroPower, createTeamScorer, DEFAULT_PRIORITIES } from '../src/features/ai-advisor/utils/advisorCalculator';
import { recommendTransitions } from '../src/features/ai-advisor/utils/transitionAdvice';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';
import type { HeroData, HeroesData } from '../src/utils/heroHelpers';
import heroData from '../public/underlords_heroes.json';

const unit = (id: number, rank = 1, y = -1): Unit => ({
  unit_id: id, entindex: id * 10 + rank, rank, position: { x: 0, y },
});
const build: Build = {
  id: 'build', name: 'Test', createdAt: '', updatedAt: '',
  units: [
    { unit_id: 1, rank: 2, position: { x: 0, y: 0 } },
    { unit_id: 2, rank: 1, position: { x: 1, y: 0 } },
  ],
  flexibleHeroes: [3],
};

test('target team follows the selected build and excludes unknown or duplicate heroes', () => {
  const withDuplicate = { ...build, units: [...build.units, build.units[0]!, { unit_id: 99, rank: 1, position: { x: 0, y: 0 } }] };
  assert.deepEqual(targetTeam(withDuplicate, new Set([1, 2, 3])), [1, 2]);
  assert.equal(buildFocusBonus([1, 3, 4], new Set([1, 2]), new Set([3])), 7);
});

test('shop scores respect target copies, upgrades, duplicate offers and completed three-stars', () => {
  const result = scoreBuildDecisions(build, [unit(1), unit(1), unit(4, 3)], [
    { unit_id: 1, will_combine_two_stars: true }, { unit_id: 1 },
    { unit_id: 2 }, { unit_id: 3 }, { unit_id: 4 }, { unit_id: 5 },
  ], new Set([4]));
  assert.deepEqual(result.buys.map(b => b.score), [100, 0, 90, 55, 0, 0]);
});

test('sell scores protect target and flexible heroes and distinguish board from bench', () => {
  const result = scoreBuildDecisions(build, [unit(1), unit(3), unit(4), unit(5, 1, 0), unit(6, 1, 0)], [], new Set([5]));
  assert.deepEqual(result.sells.map(s => s.score), [0, 20, 85, 30, 60]);
});

test('early targets can reach 2-star without buying surplus copies', () => {
  const shop = [{ unit_id: 2 }, { unit_id: 2 }, { unit_id: 2 }];
  const early = scoreBuildDecisions(build, [unit(2)], shop, new Set(), new Map(), 4);
  assert.deepEqual(early.buys.map(b => b.score), [80, 100, 0]);
  assert.equal(early.buys[1]?.reason, 'Immediate upgrade');
  const late = scoreBuildDecisions(build, [unit(2)], shop, new Set(), new Map(), 8);
  assert.deepEqual(late.buys.map(b => b.score), [0, 0, 0]);
});

test('temporary upgrades stop at 2-star and board units are not marked for sale', () => {
  const transitions = new Map([[4, { score: 75, reason: 'Frontline' }]]);
  const decisions = scoreBuildDecisions(build, [unit(4, 1, 0), unit(4)], [{ unit_id: 4 }, { unit_id: 4 }], new Set(), transitions, 4);
  assert.deepEqual(decisions.buys.map(b => b.score), [90, 0]);
  assert.equal(decisions.sells[0]?.score, 40);
  assert.equal(decisions.sells[1]?.score, 60);
  assert.equal(scoreBuildDecisions(build, [unit(4, 2, 0)], [{ unit_id: 4 }], new Set(), transitions, 4).buys[0]?.score, 0);
});

test('transition suggestions use the actual board, target alliances, pool and level', () => {
  const profiles = buildHeroProfiles(heroData as HeroesData);
  const pool = new Map([...profiles.keys()].map(id => [id, { remaining: 10, total: 10 }]));
  const target = { ...build, units: [
    { unit_id: 26, rank: 1, position: { x: 0, y: 0 } },
    { unit_id: 81, rank: 1, position: { x: 1, y: 0 } },
  ] };
  const board = [unit(27, 1, 0)];
  const suggestions = recommendTransitions(target, board, [], profiles, pool, 1, 3);
  const tusk = suggestions.find(s => s.hero.id === 4);
  assert.ok(tusk);
  assert.match(tusk.reason, /needed frontline/);
  assert.match(tusk.reason, /target-build alliance/);
  assert.ok(suggestions.every(s => s.hero.tier <= 2 && s.hero.id !== 26 && s.hero.id !== 81));
  pool.set(4, { remaining: 0, total: 30 });
  assert.equal(recommendTransitions(target, board, [], profiles, pool, 1, 3).some(s => s.hero.id === 4), false);
  assert.equal(recommendTransitions(target, board, [{ unit_id: 4 }], profiles, pool, 1, 3).some(s => s.hero.id === 4), true);
  assert.deepEqual(recommendTransitions(target, [...board, unit(26), unit(81)], [], profiles, pool, 4, 3), []);
});

test('a shop hero scores as a 1-star, while an owned 2-star keeps its strength', () => {
  const data = heroData as HeroesData;
  const profiles = buildHeroProfiles(data);
  const pool = new Map([...profiles.keys()].map(id => [id, { remaining: 10, total: 10 }]));
  const shopScorer = createTeamScorer(data, pool, DEFAULT_PRIORITIES, new Map(), 4, 30, true);
  const ownedScorer = createTeamScorer(data, pool, DEFAULT_PRIORITIES, new Map([[4, 1]]), 4, 30, true, new Map([[4, 1]]));
  assert.equal(shopScorer([4]), ownedScorer([4]));
  const starred = createTeamScorer(data, pool, DEFAULT_PRIORITIES, new Map([[4, 3]]), 4, 30, true, new Map([[4, 2]]));
  assert.ok(starred([4]) > starred([81]) + buildFocusBonus([81], new Set([81]), new Set(), 0.2));
});

test('optimizer scores stay consistent across teams, duplicates and scoring modes', () => {
  const data = heroData as HeroesData;
  const ids = [...new Set(Object.entries(data.heroes)
    .filter(([key, hero]) => !key.startsWith('build_') && hero.id < 1000 &&
      hero.draftTier >= 1 && hero.draftTier <= 5 && hero.keywords?.length)
    .map(([, hero]) => hero.id))];
  const pool = new Map(ids.map((id, i) => [id, { remaining: i % 19 + 1, total: 30 }]));
  const owned = new Map(ids.slice(0, 10).map((id, i) => [id, i % 3 === 0 ? 3 : 1]));
  const ranks = new Map([...owned].map(([id, copies]) => [id, copies === 3 ? 2 : 1]));
  const teams = [
    { ids: [32, 46, 11, 1, 9, 14, 6, 21, 13, 40], now: 23.922395830665252, end: 24.426100769676594 },
    { ids: [4, 4, 26, -123], now: 4.018245123206738, end: 6.085498899428809 },
    { ids: [], now: 0, end: 0 },
    { ids: [32], now: 2.514074371764339, end: 1.676049581176226 },
    { ids: [49, 5, 2, 25, 15, 43, 41, 52, 39, 50], now: 18.889289739556197, end: 22.971424024429858 },
  ];
  for (const isNowMode of [true, false]) {
    const score = createTeamScorer(data, pool, DEFAULT_PRIORITIES, owned, 4, 25, isNowMode, ranks);
    for (const team of [...teams, ...[...teams].reverse()]) {
      assert.ok(Math.abs(score(team.ids) - (isNowMode ? team.now : team.end)) < 1e-10);
    }
  }
});

test('optimizer preserves marginal synergy for repeated keywords and unavailable roll levels', () => {
  const originals = Object.values((heroData as HeroesData).heroes);
  const first = { ...originals.find((hero) => hero.id === 4)!, keywords: [24, 24, 999] };
  const second = { ...originals.find((hero) => hero.id === 26)!, keywords: [24, 19] };
  const data: HeroesData = { heroes: { first, second } };
  const counts = new Map([[24, 3], [19, 1], [999, 1]]);
  const average = calculateAverageHeroStats(data);
  const firstPower = calculateHeroPower(first, counts, average, DEFAULT_PRIORITIES);
  const secondPower = calculateHeroPower(second, counts, average, DEFAULT_PRIORITIES);
  const owned = new Map([[4, 3], [26, 9]]);
  const team = [4, 4, 26, -123];
  const now = createTeamScorer(data, new Map(), DEFAULT_PRIORITIES, owned, 11, 25, true);
  const end = createTeamScorer(data, new Map(), DEFAULT_PRIORITIES, owned, 11, 25, false);
  assert.equal(now(team), firstPower * 3 + firstPower * 3 + secondPower * 9);
  assert.equal(end(team), firstPower * 2 + firstPower * 2 + secondPower * 4);
});

test('roll level ignores heroes whose saved star target is complete', () => {
  const hero = (id: number, draftTier: number): HeroData => ({
    id, draftTier, dota_unit_name: '', displayName: `${id}`, texturename: '',
    damageMin: [10], damageMax: [10], health: [100], armor: 0, magicResist: 0,
    attackAnimationPoint: 0, attackRange: 1, attackRate: 1, movespeed: 0, maxmana: 0,
    goldCost: draftTier, keywords: [24], abilities: [], hintWords: [],
    model: '', model_scale: 1, soundSet: '', healthBarOffset: 0,
  });
  const heroesData = { heroes: { first: hero(1, 1), second: hero(2, 5) } };
  const lookup = new Map([
    [1, { unitId: 1, heroName: '1', tier: 1, keywords: [24] }],
    [2, { unitId: 2, heroName: '2', tier: 5, keywords: [24] }],
  ]);
  const pool = new Map([[1, { remaining: 20, total: 30 }], [2, { remaining: 8, total: 10 }]]);
  const pins = { pinnedHeroes: new Set<number>(), pinnedSynergies: new Set<number>() };
  const targets = new Map([[1, 1], [2, 3]]);
  const make = (owned: Map<number, number>) =>
    buildRecommendation([1, 2], lookup, pool, heroesData, new Set(owned.keys()), pins, 0, owned, 1, new Set(), new Set(), false, new Map(), targets);
  const missing = make(new Map([[1, 1]]));
  assert.equal(missing.optimalLevel.level, 10);
  assert.deepEqual(missing.optimalLevel.tierBreakdown.map(t => t.tier), [5]);
  assert.equal(make(new Map([[1, 1], [2, 3]])).optimalLevel.teamRollScore, 0);
});
