import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import reducer, { abandonMatch, clearMatch, updateMatch } from '../src/store/matchSlice';
import type { Build, MatchData, PlayerState, PrivatePlayerState } from '../src/types';
import {
  compareAnalysisInputs, createAdvisorContext, MAX_ADVICE_AGE_MS, sameAnalysis, stampAnalysis,
} from '../src/features/ai-advisor/engine/advisorContext';
import { economyConflict, guardEconomyAdvice } from '../src/features/ai-advisor/utils/adviceReliability';
import type { EconomyAdvice } from '../src/features/ai-advisor/utils/economyAdvice';
import { OptimizerDecisionPanel } from '../src/features/ai-advisor/components/OptimizerDecisionPanel';
import { evaluateBuild } from '../src/features/ai-advisor/engine/builds';
import { DEFAULT_WEIGHTS, type GameContext } from '../src/features/ai-advisor/engine/scoring';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';
import heroData from '../public/underlords_heroes.json';
import type { HeroesData } from '../src/utils/heroHelpers';
import { buildCoachPrompt } from '../src/features/ai-advisor/engine/coachPrompt';

const now = Date.parse('2025-12-13T10:00:00Z');
const player = (slot = 0, sequence = 10): PlayerState => ({
  player_slot: slot, sequence_number: sequence, timestamp: new Date(now).toISOString(),
  health: 80, gold: 30, level: 5, board_unit_limit: 1,
  units: [{ unit_id: 4, rank: 1, entindex: 1, position: { x: 0, y: 3 } }],
} as PlayerState);
const pp = (sequence = 3): PrivatePlayerState => ({
  player_slot: 0, sequence_number: sequence, timestamp: new Date(now).toISOString(),
  shop_units: [], shop_generation_id: sequence,
} as unknown as PrivatePlayerState);
const packet = (publicSequence = 10, privateSequence = 3): MatchData => ({
  match: { match_id: 'first', player_count: 2, started_at: null },
  public_player_states: [player(0, publicSequence), player(1, publicSequence + 20)],
  private_player_state: pp(privateSequence),
  current_round: { round_number: 4, round_phase: 'prep' },
  timestamp: now / 1000,
});
const context = (overrides: Partial<Parameters<typeof createAdvisorContext>[0]> = {}) => {
  const data = packet();
  return createAdvisorContext({
    match: data.match, players: data.public_player_states, privatePlayer: data.private_player_state,
    round: data.current_round, revision: 1, selectedBuild: null, selectedBuildId: '',
    gameDataVersion: 'heroes-v1', configVersion: 'config-v1', connected: true, heroesReady: true,
    snapshotWarnings: [], now, ...overrides,
  });
};
const advice = (action: EconomyAdvice['action']): EconomyAdvice => ({
  action, headline: action.toUpperCase(), reasons: ['Short reason.'], limitations: [],
});

test('rejects older sequences independently for each public player and the private shop', () => {
  const initial = reducer(undefined, updateMatch(packet()));
  const next = packet(9, 4);
  next.public_player_states[1] = player(1, 31);
  next.timestamp++;
  const state = reducer(initial, updateMatch(next));
  assert.equal(state.players[0]?.sequence_number, 10);
  assert.equal(state.players[1]?.sequence_number, 31);
  assert.equal(state.privatePlayer?.sequence_number, 4);
  assert.match(state.snapshotWarnings.join(' '), /older player 0 sequence/);
  const olderShop = packet(11, 2);
  olderShop.timestamp += 2;
  const third = reducer(state, updateMatch(olderShop));
  assert.equal(third.privatePlayer?.sequence_number, 4);
  assert.ok(!third.shopHistory.some((entry) => entry.generationId === 2));
});

test('an unchanged snapshot keeps state references so memoized views skip re-rendering', () => {
  const initial = reducer(undefined, updateMatch(packet()));
  const repeat = packet();
  repeat.timestamp++;
  const same = reducer(initial, updateMatch(repeat));
  for (const key of ['currentMatch', 'currentRound', 'players', 'privatePlayer', 'snapshotWarnings'] as const) {
    assert.equal(same[key], initial[key], key);
  }
  const changed = packet();
  changed.public_player_states[1] = player(1, 31);
  changed.timestamp += 2;
  const next = reducer(same, updateMatch(changed));
  assert.equal(next.players[0], same.players[0]);
  assert.notEqual(next.players[1], same.players[1]);
});

test('rejects older envelopes including late updates from a previous match', () => {
  const initial = reducer(undefined, updateMatch(packet()));
  const old = packet(12, 5);
  old.timestamp--;
  old.match.match_id = 'old-match';
  const state = reducer(initial, updateMatch(old));
  assert.equal(state.currentMatch?.match_id, 'first');
  assert.equal(state.snapshotRevision, initial.snapshotRevision);
  assert.match(state.snapshotWarnings.join(' '), /older match update/);
});

test('a duplicate sequence cannot refresh the board or shop source timestamp', () => {
  const initial = reducer(undefined, updateMatch(packet()));
  const duplicate = packet();
  duplicate.timestamp += 200;
  duplicate.public_player_states[0]!.timestamp = new Date(now + 200_000).toISOString();
  duplicate.private_player_state!.timestamp = new Date(now + 200_000).toISOString();
  const state = reducer(initial, updateMatch(duplicate));
  assert.equal(state.players[0]?.timestamp, initial.players[0]?.timestamp);
  assert.equal(state.privatePlayer?.timestamp, initial.privatePlayer?.timestamp);
});

test('a new match accepts reset sequences; clearing or abandoning invalidates the snapshot', () => {
  const initial = reducer(undefined, updateMatch(packet()));
  const fresh = packet(0, 0);
  fresh.timestamp++;
  fresh.match.match_id = 'second';
  const state = reducer(initial, updateMatch(fresh));
  assert.equal(state.players[0]?.sequence_number, 0);
  assert.equal(state.privatePlayer?.sequence_number, 0);
  for (const action of [clearMatch(), abandonMatch()]) {
    const cleared = reducer(state, action);
    assert.equal(cleared.currentMatch, null);
    assert.ok(cleared.snapshotRevision > state.snapshotRevision);
    assert.deepEqual(cleared.snapshotWarnings, []);
  }
});

test('fresh own data is usable but remains explicitly heuristic', () => {
  const live = context();
  assert.deepEqual(live.metadata.blockingWarnings, []);
  assert.equal(live.metadata.confidence, 'limited');
  assert.equal(live.player, live.players[0]);
  assert.deepEqual(live.metadata.sequences, { players: { 0: 10, 1: 30 }, privatePlayer: 3 });
  assert.equal(guardEconomyAdvice(stampAnalysis(advice('buy'), live.metadata), live.metadata)?.action, 'buy');
});

test('transport refresh cannot make old source timestamps fresh; age boundary is exact', () => {
  const atLimit = context({ now: now + MAX_ADVICE_AGE_MS });
  assert.equal(atLimit.metadata.blockingWarnings.length, 0);
  const stale = context({ now: now + MAX_ADVICE_AGE_MS + 1 });
  assert.match(stale.metadata.blockingWarnings.join(' '), /older than 90 seconds/);
  for (const action of ['roll', 'level', 'buy', 'deploy', 'save'] as const) {
    assert.equal(guardEconomyAdvice(stampAnalysis(advice(action), context().metadata), stale.metadata)?.action, 'wait');
  }
});

test('missing sequences, missing shops, disconnection, invalid economy and clock skew block spending', () => {
  const noShop = pp();
  Reflect.set(noShop, 'shop_units', null);
  const cases: Parameters<typeof context>[0][] = [
    { connected: false }, { heroesReady: false }, { privatePlayer: null }, { players: [] },
    { privatePlayer: noShop },
    { privatePlayer: { ...pp(), sequence_number: -1 } },
    { privatePlayer: { ...pp(), timestamp: 'invalid' } },
    { now: now - 5001 },
    { players: [{ ...player(), gold: Number.NaN }] },
    { selectedBuildId: 'deleted', selectedBuild: null },
  ];
  for (const overrides of cases) {
    const live = context(overrides);
    assert.ok(live.metadata.blockingWarnings.length > 0, JSON.stringify(overrides));
    assert.equal(guardEconomyAdvice(stampAnalysis(advice('roll'), live.metadata), live.metadata)?.action, 'wait');
  }
});

test('old snapshot, match, build, data and configuration results never pass the identity guard', () => {
  const current = context().metadata;
  for (const key of ['snapshotId', 'matchId', 'selectedBuildId', 'gameDataVersion', 'configVersion'] as const) {
    const old = { ...current, [key]: 'old' };
    assert.equal(sameAnalysis(old, current), false, key);
    assert.equal(guardEconomyAdvice(stampAnalysis(advice('buy'), old), current)?.action, 'wait', key);
    assert.equal(compareAnalysisInputs(current, { module: old })[0]?.status, 'different');
  }
  assert.deepEqual(compareAnalysisInputs(current, { done: current, pending: undefined }).map((row) => row.status), ['same', 'pending']);
});

test('a stale opponent is a visible limitation, not a fictional neutral opponent', () => {
  const opponent = { ...player(1), timestamp: new Date(now - MAX_ADVICE_AGE_MS - 1).toISOString() };
  const live = context({ players: [player(), opponent] });
  assert.equal(live.metadata.blockingWarnings.length, 0);
  assert.match(live.metadata.warnings.join(' '), /shared-pool estimates/);
});

test('build ranking carries its source metadata and suppresses actionable transition steps when stale', () => {
  const build: Build = { id: 'tusk', name: 'Tusk', units: [
    { unit_id: 4, rank: 2, position: { x: 0, y: 3 } },
  ], createdAt: '', updatedAt: '' };
  const profiles = buildHeroProfiles(heroData as HeroesData);
  const ctx: GameContext = {
    profiles, allProfiles: [...profiles.values()], items: [], ownedItems: [], level: 5,
    enemies: [], poolCounts: new Map(), shopUnitIds: new Set(), weights: DEFAULT_WEIGHTS,
    analysis: context().metadata,
  };
  const fresh = evaluateBuild(build, ctx, new Map([[4, 1]]), [4]);
  const stale = evaluateBuild(build, { ...ctx, analysis: context({ connected: false }).metadata }, new Map([[4, 1]]), [4]);
  assert.ok(fresh.steps.length);
  assert.deepEqual(stale.steps, []);
  assert.equal(fresh.score, stale.score);
  assert.equal(fresh.metadata, ctx.analysis);
  const prompt = buildCoachPrompt({
    ctx: { ...ctx, analysis: stale.metadata }, units: [], myBuild: null, strategies: null, enemies: [], gaps: [],
  });
  assert.match(prompt, /Snapshot: first:1/);
  assert.match(prompt, /Do not recommend spending gold/);
});

test('current situation and selected build are visibly separate, with differences reported as alternatives', () => {
  const current = advice('level');
  const build = advice('roll');
  const conflict = economyConflict(current, build);
  assert.ok(conflict);
  const html = renderToStaticMarkup(<OptimizerDecisionPanel economy={build} currentEconomy={current}
    conflict={conflict} buildName="Knights" heroesData={null} threeStars={[]} inCombat={false} />);
  assert.match(html, /Your current situation/);
  assert.match(html, /Build plan · Knights/);
  assert.match(html, /alternatives, not two consecutive instructions/);
  assert.ok(html.indexOf('LEVEL') < html.indexOf('Build plan'));
  assert.equal(economyConflict(current, advice('level')), null);
  assert.equal(economyConflict(advice('wait'), build), null);
});
