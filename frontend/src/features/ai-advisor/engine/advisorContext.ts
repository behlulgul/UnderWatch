import type { Build, MatchInfo, PlayerState, PrivatePlayerState, RoundInfo } from '@/types';

export const ADVISOR_ENGINE_VERSION = 'strategy-v2';
// An operational safety limit, not a game rule or a prediction of combat duration.
export const MAX_ADVICE_AGE_MS = 90_000;

export interface AnalysisIdentity {
  matchId: string | null;
  snapshotId: string;
  selectedBuildId: string | null;
  gameDataVersion: string;
  configVersion: string;
}

export interface AnalysisMetadata extends AnalysisIdentity {
  sequences: { players: Record<number, number | null>; privatePlayer: number | null };
  capturedAt: number | null;
  generatedAt: number;
  engineVersion: string;
  confidence: 'limited' | 'unavailable';
  warnings: string[];
  blockingWarnings: string[];
}

export interface AnalysisResult<T> {
  value: T;
  metadata: AnalysisMetadata;
}

export const dataVersion = (value: unknown): string => {
  const text = JSON.stringify(value) ?? 'null';
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
};

export const sameAnalysis = (left: AnalysisIdentity, right: AnalysisIdentity): boolean =>
  left.matchId === right.matchId && left.snapshotId === right.snapshotId &&
  left.selectedBuildId === right.selectedBuildId && left.gameDataVersion === right.gameDataVersion &&
  left.configVersion === right.configVersion;

export function buildCompatibility(build: Build): 'compatible' | 'unknown' | 'incompatible' {
  const { gameMode, gameVersion } = build.metadata ?? {};
  if (gameMode && gameMode.toLowerCase() !== 'standard') return 'incompatible';
  if (gameVersion && !/^(2020-09|september 2020)$/i.test(gameVersion)) return 'incompatible';
  return gameMode && gameVersion ? 'compatible' : 'unknown';
}

const sourceTime = (timestamp: string | undefined): number | null => {
  if (!timestamp) return null;
  const time = Date.parse(timestamp);
  return Number.isFinite(time) ? time : null;
};

export function createAdvisorContext(input: {
  match: MatchInfo | null;
  players: PlayerState[];
  privatePlayer: PrivatePlayerState | null;
  round: RoundInfo;
  revision: number;
  selectedBuild: Build | null;
  selectedBuildId: string;
  gameDataVersion: string;
  configVersion: string;
  heroesReady: boolean;
  connected: boolean;
  snapshotWarnings: string[];
  now: number;
}) {
  const { match, players, privatePlayer, round, now } = input;
  const player = players.find((p) => p.player_slot === privatePlayer?.player_slot);
  const playerAt = sourceTime(player?.timestamp);
  const privateAt = sourceTime(privatePlayer?.timestamp);
  const blockingWarnings: string[] = [];
  const warnings = [...input.snapshotWarnings];
  if (!match || !player || !privatePlayer) blockingWarnings.push('Live player data is missing.');
  if (!input.connected) blockingWarnings.push('Live connection is unavailable.');
  if (!input.heroesReady) blockingWarnings.push('Hero data is unavailable.');
  if (input.selectedBuildId && !input.selectedBuild) blockingWarnings.push('Selected build is unavailable. Select a build or clear the selection.');
  if (input.selectedBuild && buildCompatibility(input.selectedBuild) === 'incompatible') {
    blockingWarnings.push('Selected build targets a different game version or mode.');
  }
  for (const [label, time] of [['Board', playerAt], ['Shop', privateAt]] as const) {
    if (time === null) blockingWarnings.push(`${label} timestamp is missing.`);
    else if (now - time > MAX_ADVICE_AGE_MS) blockingWarnings.push(`${label} data is older than 90 seconds.`);
    else if (time - now > 5_000) blockingWarnings.push(`${label} timestamp is in the future. Check the system clock.`);
  }
  const validSequence = (sequence: number | undefined) => Number.isInteger(sequence) && sequence! >= 0;
  if (!validSequence(player?.sequence_number) || !validSequence(privatePlayer?.sequence_number)) {
    blockingWarnings.push('Player or shop sequence is unavailable.');
  }
  if (!player || !Number.isFinite(player.health) || player.health <= 0 ||
      !Number.isFinite(player.gold) || player.gold < 0 || !Number.isInteger(player.level) ||
      player.level < 1 || player.level > 10 || !Array.isArray(player.units) || !player.units.length) {
    blockingWarnings.push('Valid health, gold, level and owned heroes are required.');
  }
  if (!Array.isArray(privatePlayer?.shop_units)) blockingWarnings.push('Current shop contents are unavailable.');
  const opponents = players.filter((p) => p.player_slot !== player?.player_slot && p.health > 0);
  if (!opponents.length || opponents.some((p) => {
    const time = sourceTime(p.timestamp);
    return !Array.isArray(p.units) || time === null || now - time > MAX_ADVICE_AGE_MS;
  })) warnings.push('Opponent and shared-pool estimates use incomplete or outdated visible data.');
  warnings.push(...blockingWarnings);
  const metadata: AnalysisMetadata = {
    matchId: match?.match_id ?? null,
    snapshotId: `${match?.match_id ?? 'none'}:${input.revision}`,
    selectedBuildId: input.selectedBuildId || null,
    gameDataVersion: input.gameDataVersion,
    configVersion: input.configVersion,
    sequences: {
      players: Object.fromEntries(players.map((p) => [p.player_slot, validSequence(p.sequence_number) ? p.sequence_number : null])),
      privatePlayer: validSequence(privatePlayer?.sequence_number) ? privatePlayer!.sequence_number : null,
    },
    capturedAt: playerAt !== null && privateAt !== null ? Math.min(playerAt, privateAt) : null,
    generatedAt: now,
    engineVersion: ADVISOR_ENGINE_VERSION,
    confidence: blockingWarnings.length ? 'unavailable' : 'limited',
    warnings,
    blockingWarnings,
  };
  return {
    match, players, privatePlayer, player, round, selectedBuild: input.selectedBuild, metadata,
    gameMode: 'Standard (September 2020 target; not verified from GSI)',
    gameVersion: 'Unknown: GSI does not report a verified game version',
  };
}

export const stampAnalysis = <T>(value: T, metadata: AnalysisMetadata): AnalysisResult<T> => ({ value, metadata });

export function compareAnalysisInputs(expected: AnalysisMetadata, modules: Record<string, AnalysisMetadata | undefined>) {
  return Object.entries(modules).map(([name, metadata]) => ({
    name,
    status: !metadata ? 'pending' : sameAnalysis(expected, metadata) ? 'same' : 'different',
  }));
}
