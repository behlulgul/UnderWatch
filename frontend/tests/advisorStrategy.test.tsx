import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import heroData from '../public/underlords_heroes.json';
import itemsData from '../public/items.json';
import type { Build, PlayerState, PrivatePlayerState, Unit } from '../src/types';
import type { HeroesData } from '../src/utils/heroHelpers';
import type { ItemsData } from '../src/utils/itemHelpers';
import { calculatePoolCounts } from '../src/utils/poolCalculator';
import { createAdvisorContext } from '../src/features/ai-advisor/engine/advisorContext';
import { optimalAssignment } from '../src/features/ai-advisor/engine/assignment';
import { manageBench } from '../src/features/ai-advisor/engine/benchManager';
import { discoverBuilds, estimateAcquisition, planAcquisition } from '../src/features/ai-advisor/engine/buildPlanning';
import { evaluateBuild } from '../src/features/ai-advisor/engine/builds';
import { analyzeDecision } from '../src/features/ai-advisor/engine/decisionEngine';
import { analyzeEnemy } from '../src/features/ai-advisor/engine/enemy';
import { assignItems, DEFAULT_ITEM_WEIGHTS, scoreItemOnHero } from '../src/features/ai-advisor/engine/itemAdvisor';
import { getLegalItems } from '../src/features/ai-advisor/engine/items';
import { appendDecision, captureDecision, decodeJournal, JOURNAL_LIMIT, observedChanges, replayDecision } from '../src/features/ai-advisor/engine/matchAnalytics';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';
import { DEFAULT_WEIGHTS, type GameContext } from '../src/features/ai-advisor/engine/scoring';
import { analyzeTeam } from '../src/features/ai-advisor/engine/team';
import { OptimizerDecisionPanel } from '../src/features/ai-advisor/components/OptimizerDecisionPanel';

const data = heroData as HeroesData;
const profiles = buildHeroProfiles(data);
const now = Date.parse('2025-12-13T10:00:00Z');
const unit = (id: number, entindex: number, rank = 1, y = 3): Unit => ({
  unit_id: id, entindex, rank, position: { x: entindex % 8, y }, gold_value: 1,
});
const build = (id = 81, rank = 2): Build => ({
  id: `build-${id}`, name: `Target ${id}`, createdAt: '', updatedAt: '',
  units: [{ unit_id: id, rank, core: true, position: { x: 0, y: 3 } }],
  metadata: { gameMode: 'Standard', gameVersion: '2020-09', verified: false },
});
function context(own: Partial<PlayerState> = {}, privateState: Partial<PrivatePlayerState> = {}, selected: Build | null = null, others: PlayerState[] = []): GameContext {
  const player = {
    account_id: 12345, persona_name: 'Private name', player_slot: 0, health: 90, gold: 30, level: 5,
    xp: 0, next_level_xp: 5, win_streak: 0, lose_streak: 0, board_unit_limit: 1, units: [unit(4, 1)],
    item_slots: [], timestamp: new Date(now).toISOString(), sequence_number: 1, final_place: 0, round_phase: 'prep',
    ...own,
  } as PlayerState;
  const pp = {
    player_slot: 0, shop_units: [], reroll_cost: 2, timestamp: new Date(now).toISOString(),
    sequence_number: 2, gold_earned_this_round: 5, shop_generation_id: 1, ...privateState,
  } as PrivatePlayerState;
  const players = [player, ...others];
  const live = createAdvisorContext({
    match: { match_id: 'strategy-test', player_count: players.length, started_at: null }, players, privatePlayer: pp,
    round: { round_number: 5, round_phase: 'prep' }, revision: 1, selectedBuild: selected, selectedBuildId: selected?.id ?? '',
    gameDataVersion: 'test-data', configVersion: 'test-config', heroesReady: true, connected: true, snapshotWarnings: [], now,
  });
  return {
    player, privatePlayer: pp, players, analysis: live.metadata, profiles, allProfiles: [...profiles.values()],
    items: [], ownedItems: [], level: player.level, poolCounts: calculatePoolCounts(players, data),
    shopUnitIds: new Set(pp.shop_units.map((offer) => offer.unit_id)), enemies: [], weights: DEFAULT_WEIGHTS,
  };
}
const decide = (ctx: GameContext, selected: Build | null = null, pins = new Set<number>()) => analyzeDecision({ ctx, data, build: selected, pins });

test('assignment defeats greedy, permits unused holders, rejects illegal edges and invalid matrices', () => {
  assert.deepEqual(optimalAssignment([[100, 99], [98, 0]]), [1, 0]);
  assert.deepEqual(optimalAssignment([[null, 8], [null, 7], [null, -1]]), [1, null, null]);
  assert.deepEqual(optimalAssignment([[], []]), [null, null]);
  assert.throws(() => optimalAssignment([[1], [1, 2]]));
  assert.throws(() => optimalAssignment([[Number.NaN]]));
});

test('real item assignment reaches the exhaustive optimum and leaves surplus items unassigned', () => {
  const heroes = [profiles.get(4)!, profiles.get(81)!];
  const items = getLegalItems(itemsData as ItemsData).filter((item) => item.kind !== 'placeable').slice(0, 3);
  const ctx = { team: heroes, allProfiles: [...profiles.values()], facts: new Map(), build: null, enemies: [], level: 5, weights: DEFAULT_ITEM_WEIGHTS };
  const assignment = assignItems(items, heroes, ctx);
  let maximum = 0;
  for (let a = -1; a < items.length; a++) for (let b = -1; b < items.length; b++) {
    if (a >= 0 && a === b) continue;
    const scores = [a, b].map((index, holder) => index < 0 ? null : scoreItemOnHero(items[index]!, heroes[holder]!, ctx));
    if (scores.some((score) => score && !score.legal)) continue;
    maximum = Math.max(maximum, scores.reduce((sum, score) => sum + (score?.total ?? 0), 0));
  }
  assert.equal(assignment.value, maximum);
  assert.ok(assignment.pairs.filter((pair) => pair.score).length <= 2);
});

test('build quality is ownership-independent and current fit excludes the pool', () => {
  const selected = build(81);
  const ctx = context();
  const empty = evaluateBuild(selected, ctx, new Map(), []);
  const owned = evaluateBuild(selected, ctx, new Map([[81, 2]]), [81]);
  assert.equal(empty.metrics.quality.value, owned.metrics.quality.value);
  const depleted = { ...ctx, poolCounts: new Map([...ctx.poolCounts].map(([id, pool]) => [id, { ...pool, remaining: 0 }])) };
  assert.equal(evaluateBuild(selected, depleted, new Map([[4, 1]]), [4]).metrics.currentFit.value,
    evaluateBuild(selected, ctx, new Map([[4, 1]]), [4]).metrics.currentFit.value);
  assert.equal(empty.metrics.matchup.value, null);
  assert.equal(evaluateBuild(selected, { ...ctx, player: undefined }, new Map(), []).metrics.execution.value, null);
});

test('discovery produces deterministic unverified valid unique compositions and retains highest owned rank', () => {
  const ctx = context({ units: [unit(4, 1, 3), unit(4, 2, 1, -1), unit(81, 3)] });
  const candidates = discoverBuilds(ctx);
  assert.ok(candidates.length > 0 && candidates.length <= 3);
  assert.deepEqual(candidates, discoverBuilds(ctx));
  for (const candidate of candidates) {
    assert.equal(candidate.metadata?.verified, false);
    assert.equal(new Set(candidate.units.map((entry) => entry.unit_id)).size, candidate.units.length);
    assert.ok(candidate.units.every((entry) => profiles.has(entry.unit_id)));
    const tusk = candidate.units.find((entry) => entry.unit_id === 4);
    if (tusk) assert.equal(tusk.rank, 3);
  }
  const unavailable = { ...ctx, player: { ...ctx.player!, units: [unit(4, 1)] }, shopUnitIds: new Set<number>(),
    poolCounts: new Map([...ctx.poolCounts].map(([id, pool]) => [id, { ...pool, remaining: id === 4 ? pool.remaining : 0 }])) };
  assert.ok(discoverBuilds(unavailable).every((candidate) => candidate.units.every((entry) => entry.unit_id === 4)));
});

test('acquisition accounts for visible offers, depletion, unavailable tiers and completed targets', () => {
  const ctx = context({}, { shop_units: [{ unit_id: 4, gold_cost: 1 }] });
  assert.equal(estimateAcquisition(4, 1, 5, ctx.privatePlayer!, ctx.poolCounts, data), 0);
  assert.equal(estimateAcquisition(4, 2, 5, { ...ctx.privatePlayer!, reroll_cost: 0 }, ctx.poolCounts, data), null);
  assert.ok(estimateAcquisition(4, 2, 5, ctx.privatePlayer!, ctx.poolCounts, data)! > 0);
  const depleted = new Map(ctx.poolCounts);
  depleted.set(4, { ...depleted.get(4)!, remaining: 1 });
  assert.equal(estimateAcquisition(4, 2, 5, ctx.privatePlayer!, depleted, data), null);
  const tier5 = [...profiles.values()].find((hero) => hero.tier === 5)!;
  assert.equal(estimateAcquisition(tier5.id, 1, 4, ctx.privatePlayer!, ctx.poolCounts, data), null);
  assert.equal(planAcquisition(build(4, 1), { ...ctx, level: 8 }, data)[0]!.needed, 0);
});

test('bench management protects pins, build copies and near upgrades without inventing sale prices', () => {
  const ctx = context({ units: [unit(1, 1, 3), unit(4, 2, 1, -1), unit(4, 3, 1, -1), unit(81, 4, 1, -1), unit(26, 5, 1, -1)] });
  const result = manageBench(ctx.player!, build(81), profiles, [], new Set([26]));
  assert.ok(result.filter((entry) => entry.unit.unit_id === 4).every((entry) => entry.status === 'upgrade'));
  assert.equal(result.find((entry) => entry.unit.unit_id === 81)?.status, 'keep');
  assert.equal(result.find((entry) => entry.unit.unit_id === 26)?.status, 'keep');
  const surplus = context({ level: 8, units: [unit(1, 1, 3), ...Array.from({ length: 3 }, (_, i) => unit(4, i + 2, 1, -1))] });
  const entries = manageBench(surplus.player!, build(4, 1), profiles);
  assert.equal(entries.filter((entry) => entry.status === 'sell').length, 1);
  delete surplus.player!.units[1]!.gold_value;
  assert.equal(manageBench(surplus.player!, null, profiles)[0]!.gold, null);
});

test('unified decisions wait on stale data, deploy before XP, and buy confirmed upgrades before paid rolls', () => {
  const stale = context();
  stale.analysis = { ...stale.analysis!, blockingWarnings: ['Board data is old.'] };
  assert.equal(decide(stale).main.type, 'WAIT');
  assert.deepEqual(decide(stale).bench, []);
  assert.equal(decide(context({ board_unit_limit: 2, units: [unit(4, 1), unit(81, 2, 1, -1)] })).main.type, 'DEPLOY');
  const ready = context({ units: [unit(4, 1), unit(4, 2, 1, -1)] },
    { shop_units: [{ unit_id: 4, gold_cost: 1, will_combine_two_stars: true }] });
  const action = decide(ready).main;
  assert.equal(action.type, 'BUY'); assert.equal(action.unitId, 4); assert.equal(action.goldCost, 1);
  assert.ok(action.expectedBaseGain! > 0);
});

test('selected build buys its own target, but immediate current upgrades and danger override future investment', () => {
  const selected = build(81);
  const ctx = context({ units: [unit(4, 1), unit(4, 2, 1, -1)] },
    { shop_units: [{ unit_id: 81, gold_cost: 2 }] }, selected);
  assert.equal(decide(ctx, selected).main.unitId, 81);
  ctx.privatePlayer!.shop_units.push({ unit_id: 4, gold_cost: 1, will_combine_two_stars: true });
  assert.equal(decide(ctx, selected).main.unitId, 4);
  const urgent = context({ health: 20, gold: 6, units: [unit(4, 1), unit(4, 2, 1, -1)] }, {}, selected);
  assert.equal(decide(urgent, selected).main.source, 'current');
});

test('an offer that completes an upgrade beats an earlier shop slot', () => {
  const ctx = context({ board_unit_limit: 2, units: [unit(4, 1), unit(4, 2, 1, -1), unit(81, 3)] },
    { shop_units: [{ unit_id: 81, gold_cost: 2 }, { unit_id: 4, gold_cost: 1, will_combine_two_stars: true }] });
  assert.equal(decide(ctx).main.unitId, 4);
});

test('a roll keeps the hit purchase cost as well as reserve; comparisons contain only affordable rolls', () => {
  const ctx = context({ gold: 22, next_level_xp: 100, units: [unit(4, 1), unit(4, 2, 1, -1)] });
  const plan = decide(ctx);
  assert.equal(plan.current?.action, 'roll');
  assert.equal(plan.main.type, 'SAVE');
  assert.ok(!plan.comparison.some((action) => action.type === 'ROLL'));
  assert.notEqual(plan.alternative?.type, 'ROLL');
});

test('full bench requires a safe priced reserve sale and ignores completed level-8 build copies', () => {
  const selected = build(81);
  const bench = [4, 26, 23, 12, 8, 3, 5, 6].map((id, i) => unit(id, 10 + i, 1, -1));
  const ctx = context({ units: [unit(1, 1, 3), ...bench] }, { shop_units: [{ unit_id: 81, gold_cost: 2 }] }, selected);
  assert.equal(decide(ctx, selected).main.type, 'SELL');
  for (const entry of ctx.player!.units) delete entry.gold_value;
  assert.equal(decide(ctx, selected).main.type, 'WAIT');
  const completed = build(1, 1);
  const done = context({ level: 8, units: [unit(1, 1), ...bench] }, { shop_units: [{ unit_id: 1, gold_cost: 1 }] }, completed);
  assert.notEqual(decide(done, completed).main.type, 'SELL');
  const protectedBench = Array.from({ length: 8 }, (_, index) => unit(4, 20 + index, 2, -1));
  const blockedRoll = context({ units: [unit(1, 1, 3), ...protectedBench] }, { reroll_cost: 0 });
  assert.equal(decide(blockedRoll, selected, new Set([4])).main.type, 'WAIT');
});

test('enemy danger reflects ranks and missing/future timestamps are not treated as fresh evidence', () => {
  const ctx = context();
  const enemyId = [...profiles.values()].find((hero) => hero.tier === 4)!.id;
  const enemy = (rank: number) => ({ name: 'Opponent', health: 80, timestamp: new Date(now).toISOString(),
    analysis: analyzeTeam([{ unitId: enemyId, rank }], profiles) });
  assert.ok(analyzeEnemy(enemy(3), ctx).danger! > analyzeEnemy(enemy(2), ctx).danger!);
  assert.equal(analyzeEnemy({ ...enemy(1), timestamp: undefined }, ctx).danger, null);
  assert.equal(analyzeEnemy({ ...enemy(1), timestamp: new Date(now + 6000).toISOString() }, ctx).danger, null);
});

test('one visible main action retains the two perspectives, budget and conditional rounds in details', () => {
  const ctx = context({ units: [unit(4, 1), unit(4, 2, 1, -1)] },
    { shop_units: [{ unit_id: 4, gold_cost: 1, will_combine_two_stars: true }] });
  const plan = decide(ctx);
  const html = renderToStaticMarkup(<OptimizerDecisionPanel decision={plan} economy={plan.current} currentEconomy={plan.current}
    threeStars={plan.threeStars} heroesData={data} inCombat={false} />);
  assert.match(html, /Recommended action/);
  assert.match(html, /Buy Tusk/);
  assert.match(html, /Current board vs selected build/);
  assert.match(html, /Cost: 1g/);
  assert.match(html, /Conditional cash scenario/);
});

test('journal removes player identity, bounds records, detects corruption and replays independently of today’s board', () => {
  const ctx = context({ units: [unit(4, 1), unit(4, 2, 1, -1)] },
    { shop_units: [{ unit_id: 4, gold_cost: 1, will_combine_two_stars: true }] });
  const plan = decide(ctx);
  const entry = captureDecision(plan, ctx, null, { round_number: 5, round_phase: 'prep' }, new Set())!;
  const raw = JSON.stringify({ version: 1, records: [entry] });
  assert.ok(!raw.includes('12345') && !raw.includes('Private name'));
  const decoded = decodeJournal(raw);
  assert.equal(decoded.length, 1);
  const today = context({ health: 10, gold: 0, level: 10, units: [unit(81, 100, 3)] });
  assert.equal(replayDecision(decoded[0]!, today, data, [], new Map()).status, 'same');
  assert.equal(replayDecision({ ...entry, metadata: { ...entry.metadata, gameDataVersion: 'old' } }, today, data, [], new Map()).status, 'not-comparable');
  assert.throws(() => decodeJournal('{broken'));
  assert.throws(() => decodeJournal(JSON.stringify({ version: 1, records: [{ ...entry, players: [] }] })));
  let records = [entry];
  assert.equal(appendDecision(records, entry), records);
  for (let i = 0; i < JOURNAL_LIMIT + 10; i++) records = appendDecision(records, { ...entry, id: `${i}`, inputKey: `${i}` });
  assert.equal(records.length, JOURNAL_LIMIT);
  const after = { ...entry, players: [{ ...entry.players[0]!, level: 6, units: [unit(4, 1, 2)] }],
    privatePlayer: { ...entry.privatePlayer, shop_generation_id: 2 } };
  assert.match(observedChanges(entry, after).join(' '), /Level 5 → 6.*1★ → 2★.*manual roll not confirmed/);
});
