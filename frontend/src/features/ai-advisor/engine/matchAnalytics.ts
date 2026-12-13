import type { Build, PlayerState, PrivatePlayerState, RoundInfo } from '@/types';
import type { HeroesData } from '@/utils/heroHelpers';
import { calculatePoolCounts } from '@/utils/poolCalculator';
import { ADVISOR_ENGINE_VERSION, dataVersion, type AnalysisMetadata } from './advisorContext';
import { analyzeDecision, type AdvisorAction, type DecisionPlan } from './decisionEngine';
import type { AbilityFacts } from './itemAdvisor';
import type { GameItem } from './items';
import { ownedCopies } from './buildPlanning';
import type { GameContext, ScoringWeights } from './scoring';
import { analyzeTeam } from './team';

export const JOURNAL_KEY = 'aiAdvisor.decisionJournal.v1';
export const JOURNAL_LIMIT = 80;
export interface DecisionRecord {
  id: string;
  inputKey: string;
  recordedAt: number;
  metadata: AnalysisMetadata;
  round: RoundInfo;
  players: PlayerState[];
  privatePlayer: PrivatePlayerState;
  build: Build | null;
  currentTeamIds: number[];
  pins: number[];
  weights: ScoringWeights;
  main: AdvisorAction;
}

export function actionSignature(action: AdvisorAction) {
  return JSON.stringify([action.type, action.unitId, action.entindex, action.targetLevel,
    [...(action.targetIds ?? [])].sort((a, b) => a - b), action.goldCost, action.goldReleased, action.reserveGold]);
}

export function captureDecision(plan: DecisionPlan, ctx: GameContext, build: Build | null, round: RoundInfo, pins: Set<number>): DecisionRecord | null {
  if (!ctx.player || !ctx.privatePlayer) return null;
  const players = (ctx.players ?? [ctx.player]).map((player) => {
    const copy = { ...player, account_id: 0 };
    delete copy.persona_name;
    delete copy.bot_persona_name;
    return copy;
  });
  const inputKey = dataVersion([
    plan.metadata.matchId, plan.metadata.configVersion, plan.metadata.gameDataVersion, plan.metadata.blockingWarnings,
    round, players.map(({ timestamp, sequence_number, ...state }) => state),
    (({ timestamp, sequence_number, ...state }) => state)(ctx.privatePlayer),
    [...plan.currentTeamIds].sort((a, b) => a - b), [...pins].sort((a, b) => a - b),
  ]);
  return structuredClone({
    id: crypto.randomUUID(),
    inputKey, recordedAt: Date.now(), metadata: plan.metadata, round, players, privatePlayer: ctx.privatePlayer,
    build, currentTeamIds: plan.currentTeamIds, pins: [...pins], weights: ctx.weights, main: plan.main,
  });
}

export function appendDecision(records: DecisionRecord[], record: DecisionRecord): DecisionRecord[] {
  const last = records.at(-1);
  if (last?.inputKey === record.inputKey && actionSignature(last.main) === actionSignature(record.main)) return records;
  return [...records, record].slice(-JOURNAL_LIMIT);
}

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const numbers = (value: unknown): value is number[] => Array.isArray(value) && value.every(finite);
const strings = (value: unknown) => Array.isArray(value) && value.every((entry) => typeof entry === 'string');
const units = (value: unknown) => Array.isArray(value) && value.every((unit) => object(unit) && finite(unit.unit_id) &&
  finite(unit.rank) && unit.rank >= 1 && unit.rank <= 3 && object(unit.position) && finite(unit.position.x) && finite(unit.position.y));

export function decodeJournal(raw: string | null): DecisionRecord[] {
  if (raw === null) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!object(parsed) || parsed.version !== 1 || !Array.isArray(parsed.records) || parsed.records.length > JOURNAL_LIMIT) {
    throw new Error('Unsupported or oversized decision journal. Clear it explicitly to restart recording.');
  }
  for (const record of parsed.records) {
    if (!object(record)) throw new Error('Invalid decision journal record.');
    const weights = record.weights;
    const privatePlayer = record.privatePlayer;
    if (typeof record.id !== 'string' || typeof record.inputKey !== 'string' || !finite(record.recordedAt) ||
      !object(record.metadata) || typeof record.metadata.engineVersion !== 'string' ||
      typeof record.metadata.snapshotId !== 'string' || !(record.metadata.matchId === null || typeof record.metadata.matchId === 'string') ||
      typeof record.metadata.gameDataVersion !== 'string' || typeof record.metadata.configVersion !== 'string' ||
      !finite(record.metadata.generatedAt) || !strings(record.metadata.blockingWarnings) || !strings(record.metadata.warnings) ||
      !object(record.round) || !finite(record.round.round_number) || !['prep', 'combat'].includes(String(record.round.round_phase)) ||
      !numbers(record.currentTeamIds) || !numbers(record.pins) || !object(weights) ||
      !['synergy', 'alliance', 'counter', 'item', 'survivability', 'phase'].every((key) => finite(weights[key])) ||
      !object(privatePlayer) || !finite(privatePlayer.player_slot) || !Array.isArray(privatePlayer.shop_units) ||
      !privatePlayer.shop_units.every((offer) => object(offer) && finite(offer.unit_id)) ||
      !Array.isArray(record.players) || !record.players.length ||
      !record.players.every((player) => object(player) && finite(player.player_slot) && finite(player.health) && finite(player.gold) &&
        finite(player.level) && units(player.units) && Array.isArray(player.units) && player.units.every((unit: unknown) => object(unit) && finite(unit.entindex)) &&
        (player.item_slots === undefined || (Array.isArray(player.item_slots) && player.item_slots.every((slot) => object(slot) && finite(slot.item_id))))) ||
      !record.players.some((player: PlayerState) => player.player_slot === privatePlayer.player_slot) ||
      !(record.build === null || (object(record.build) && typeof record.build.id === 'string' && typeof record.build.name === 'string' &&
        units(record.build.units) && (record.build.flexibleHeroes === undefined || numbers(record.build.flexibleHeroes)))) ||
      !object(record.main) || typeof record.main.type !== 'string' || typeof record.main.title !== 'string' ||
      !strings(record.main.reasons) || !strings(record.main.warnings) ||
      (record.main.targetIds !== undefined && !numbers(record.main.targetIds)) ||
      !(record.main.goldCost === null || finite(record.main.goldCost))) {
      throw new Error('Invalid decision journal record. Recording stopped; existing storage was not overwritten.');
    }
  }
  // Each record was validated above; no executable code or imported module is stored.
  return parsed.records as DecisionRecord[];
}

export function replayDecision(record: DecisionRecord, base: GameContext, data: HeroesData, allItems: GameItem[], abilityFacts: Map<number, AbilityFacts>) {
  if (record.metadata.engineVersion !== ADVISOR_ENGINE_VERSION || record.metadata.gameDataVersion !== base.analysis?.gameDataVersion) {
    return { status: 'not-comparable' as const, plan: null };
  }
  const player = record.players.find((candidate) => candidate.player_slot === record.privatePlayer.player_slot)!;
  const itemFor = (id: number) => allItems.find((item) => item.id === id);
  const ctx: GameContext = {
    ...base, analysis: record.metadata, weights: record.weights, player, players: record.players,
    privatePlayer: record.privatePlayer, level: player.level,
    poolCounts: calculatePoolCounts(record.players, data),
    shopUnitIds: new Set(record.privatePlayer.shop_units.map((unit) => unit.unit_id)),
    ownedItems: (player.item_slots ?? []).flatMap((slot) => { const item = itemFor(slot.item_id); return item ? [item] : []; }),
    enemies: record.players.filter((other) => other.player_slot !== player.player_slot && other.health > 0)
      .map((other) => ({
        name: `Player ${other.player_slot}`, playerSlot: other.player_slot, timestamp: other.timestamp, health: other.health,
        analysis: analyzeTeam(other.units.filter((unit) => unit.position.y >= 0).map((unit) => ({ unitId: unit.unit_id, rank: unit.rank })), base.profiles),
      })).filter((enemy) => enemy.analysis.units.length > 0),
  };
  const plan = analyzeDecision({ ctx, data, build: record.build, currentTeamIds: record.currentTeamIds, pins: new Set(record.pins), abilityFacts });
  return { status: actionSignature(plan.main) === actionSignature(record.main) ? 'same' as const : 'changed' as const, plan };
}

export function observedChanges(before: DecisionRecord, after: DecisionRecord): string[] {
  if (before.metadata.matchId !== after.metadata.matchId) return ['New match'];
  const own = (record: DecisionRecord) => record.players.find((player) => player.player_slot === record.privatePlayer.player_slot)!;
  const a = own(before), b = own(after);
  const changes: string[] = [];
  if (before.build?.id !== after.build?.id) changes.push('Build changed');
  if (b.level > a.level) changes.push(`Level ${a.level} → ${b.level}`);
  if (b.health !== a.health) changes.push(`Health ${a.health} → ${b.health}`);
  if (b.gold !== a.gold) changes.push(`Gold ${a.gold} → ${b.gold}`);
  const oldCopies = ownedCopies(a), newCopies = ownedCopies(b);
  for (const [id, copies] of newCopies) {
    if (copies > (oldCopies.get(id) ?? 0)) changes.push(`Hero #${id}: +${copies - (oldCopies.get(id) ?? 0)} copies`);
    const oldRank = Math.max(0, ...a.units.filter((unit) => unit.unit_id === id).map((unit) => unit.rank));
    const newRank = Math.max(...b.units.filter((unit) => unit.unit_id === id).map((unit) => unit.rank));
    if (oldRank > 0 && newRank > oldRank) changes.push(`Hero #${id}: ${oldRank}★ → ${newRank}★`);
  }
  if (after.privatePlayer.shop_generation_id !== before.privatePlayer.shop_generation_id) changes.push('Shop refreshed (manual roll not confirmed)');
  return changes;
}

export function journalSummary(records: DecisionRecord[]) {
  const groups = new Map<string, Set<string>>();
  const matches = new Map<string | null, DecisionRecord[]>();
  for (const record of records) {
    const actions = groups.get(record.inputKey) ?? new Set<string>();
    actions.add(actionSignature(record.main)); groups.set(record.inputKey, actions);
    const match = matches.get(record.metadata.matchId) ?? []; match.push(record); matches.set(record.metadata.matchId, match);
  }
  const outcomes = [...matches.values()].flatMap((match) => {
    const last = match.at(-1)!;
    const player = last.players.find((candidate) => candidate.player_slot === last.privatePlayer.player_slot);
    return player && player.final_place > 0 ? [{
      matchId: last.metadata.matchId, place: player.final_place, actions: [...new Set(match.map((record) => record.main.type))],
    }] : [];
  });
  return { inconsistentInputs: [...groups.values()].filter((actions) => actions.size > 1).length, outcomes };
}
