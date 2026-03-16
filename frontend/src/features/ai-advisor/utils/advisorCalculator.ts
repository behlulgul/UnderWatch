import type { PlayerState, PrivatePlayerState } from '@/types';
import type { HeroesData } from '@/utils/heroHelpers';
import type { PoolCount } from '@/utils/poolCalculator';
import { shopOdds } from '@/utils/poolCalculator';
import { getSynergyNameByKeyword } from '@/components/ui/SynergyDisplay/utils';

// ============================================================
// Synergy Thresholds — activation tiers per synergy keyword
// ============================================================

export const SYNERGY_THRESHOLDS: Record<number, number[]> = {
  15: [3, 6],       // Assassin
  34: [2, 4],       // Brawny
  52: [2, 4],       // Brute (Brutal)
  50: [1],          // Champion
  2:  [1],          // Demon (unique bonus)
  3:  [2],          // Dragon
  42: [3, 6],       // Fallen
  53: [2, 4],       // Healer
  8:  [2, 4, 6],    // Human
  18: [3, 6],       // Hunter
  19: [2, 4, 6],    // Knight
  20: [3, 6],       // Mage
  49: [1],          // Magus
  9:  [2, 4],       // Scaled (Naga)
  48: [3],          // Poisoner
  47: [2, 4],       // Rogue
  35: [2, 4, 6],    // Savage
  40: [3],          // Spirit (SpiritBrother)
  39: [2, 4],       // Summoner
  45: [3, 6],       // Swordsman
  12: [2, 4],       // Troll
  13: [2, 4, 6],    // Heartless (Undead)
  54: [2, 4],       // Vigilant
  55: [3],          // Void
  24: [3, 6],       // Warrior
  // Shaman not in keyword_mappings — skip for now
};

// ============================================================
// Types
// ============================================================

export interface HeroRecommendation {
  unitId: number;
  heroName: string;
  tier: number;
  keywords: number[];
  score: number;
  synergyGain: number;
  availability: number;
  rollProbability: number;
  newSynergies: SynergyDelta[];
  upgradedSynergies: SynergyDelta[];
}

export interface SynergyDelta {
  keyword: number;
  name: string;
  currentCount: number;
  newCount: number;
  currentLevel: number;  // 0 = inactive
  newLevel: number;
  isNewActivation: boolean;
  isUpgrade: boolean;
}

export interface CurrentTeamState {
  units: { unitId: number; rank: number }[];
  level: number;
  boardUnitLimit: number;
  synergyCounts: Map<number, number>; // keyword -> unique unit count
  synergyLevels: Map<number, number>; // keyword -> current activated level (0 if none)
}

// ============================================================
// Helpers
// ============================================================

/**
 * Get the active synergy level for a given count and threshold array.
 * Returns the highest threshold that is <= count, or 0 if none.
 */
function getSynergyLevel(count: number, thresholds: number[]): number {
  let level = 0;
  for (const t of thresholds) {
    if (count >= t) level = t;
  }
  return level;
}

/**
 * Build the current team state from the private player's data.
 */
export function buildCurrentTeamState(
  players: PlayerState[],
  privatePlayer: PrivatePlayerState | null,
  heroesData: HeroesData | null
): CurrentTeamState | null {
  if (!privatePlayer || !heroesData?.heroes || !players.length) return null;

  // Find the player matching private player slot
  const myPlayer = players.find(p => p.player_slot === privatePlayer.player_slot);
  if (!myPlayer) return null;

  // Extract units
  const units = (myPlayer.units || []).map(u => ({
    unitId: u.unit_id,
    rank: u.rank || 1,
  }));

  // Count unique units per synergy keyword
  const synergyCounts = new Map<number, number>();
  const seenUnitIds = new Set<number>();

  for (const unit of myPlayer.units || []) {
    if (seenUnitIds.has(unit.unit_id)) continue;
    seenUnitIds.add(unit.unit_id);

    const heroData = Object.values(heroesData.heroes).find(h => h.id === unit.unit_id);
    if (!heroData) continue;

    for (const kw of heroData.keywords || []) {
      synergyCounts.set(kw, (synergyCounts.get(kw) || 0) + 1);
    }
  }

  // Calculate current synergy levels
  const synergyLevels = new Map<number, number>();
  for (const [kw, count] of synergyCounts) {
    const thresholds = SYNERGY_THRESHOLDS[kw];
    if (thresholds) {
      synergyLevels.set(kw, getSynergyLevel(count, thresholds));
    }
  }

  return {
    units,
    level: myPlayer.level,
    boardUnitLimit: myPlayer.board_unit_limit,
    synergyCounts,
    synergyLevels,
  };
}

// ============================================================
// Core Scoring Algorithm
// ============================================================

/**
 * Calculate synergy gain when adding a hero to the current team.
 * Returns { score, newSynergies, upgradedSynergies }.
 */
function calculateSynergyGain(
  heroKeywords: number[],
  currentCounts: Map<number, number>,
): { synergyGain: number; newSynergies: SynergyDelta[]; upgradedSynergies: SynergyDelta[] } {
  const newSynergies: SynergyDelta[] = [];
  const upgradedSynergies: SynergyDelta[] = [];
  let synergyGain = 0;

  for (const kw of heroKeywords) {
    const thresholds = SYNERGY_THRESHOLDS[kw];
    if (!thresholds) continue;

    const currentCount = currentCounts.get(kw) || 0;
    const newCount = currentCount + 1;
    const currentLevel = getSynergyLevel(currentCount, thresholds);
    const newLevel = getSynergyLevel(newCount, thresholds);
    const name = getSynergyNameByKeyword(kw) || 'Unknown';

    const delta: SynergyDelta = {
      keyword: kw,
      name,
      currentCount,
      newCount,
      currentLevel,
      newLevel,
      isNewActivation: currentLevel === 0 && newLevel > 0,
      isUpgrade: newLevel > currentLevel && currentLevel > 0,
    };

    if (delta.isNewActivation) {
      synergyGain += 3;
      newSynergies.push(delta);
    } else if (delta.isUpgrade) {
      synergyGain += 3;
      upgradedSynergies.push(delta);
    } else if (currentCount > 0) {
      // Contributing to a synergy but not reaching a new threshold
      synergyGain += 1;
    }
  }

  return { synergyGain, newSynergies, upgradedSynergies };
}

/**
 * Calculate the probability of rolling a specific hero in the shop.
 */
function calculateRollProbability(
  unitId: number,
  tier: number,
  level: number,
  poolCounts: Map<number, PoolCount>,
  heroesData: HeroesData
): number {
  const tierKey = `tier${tier}` as keyof (typeof shopOdds)[keyof typeof shopOdds];
  const levelKey = String(Math.min(10, Math.max(1, level))) as keyof typeof shopOdds;
  const tierProb = shopOdds[levelKey]?.[tierKey] ?? 0;

  if (tierProb === 0) return 0;

  const poolCount = poolCounts.get(unitId);
  const remaining = poolCount?.remaining ?? 0;
  if (remaining <= 0) return 0;

  // Total remaining copies in this tier across all heroes
  let totalInTier = 0;
  for (const [, h] of Object.entries(heroesData.heroes)) {
    if (h.draftTier === tier) {
      totalInTier += poolCounts.get(h.id)?.remaining ?? 0;
    }
  }
  if (totalInTier <= 0) return 0;

  // Probability per slot, then 5 independent slots
  const pOneSlot = tierProb * (remaining / totalInTier);
  return 1 - Math.pow(1 - pOneSlot, 5);
}

/**
 * Generate hero recommendations for the current team state.
 * Returns top N recommendations sorted by score descending.
 */
export function generateRecommendations(
  teamState: CurrentTeamState,
  poolCounts: Map<number, PoolCount>,
  heroesData: HeroesData,
  topN: number = 10
): HeroRecommendation[] {
  const ownedUnitIds = new Set(teamState.units.map(u => u.unitId));
  const candidates: HeroRecommendation[] = [];

  for (const [heroKey, heroData] of Object.entries(heroesData.heroes)) {
    // Skip heroes already owned
    if (ownedUnitIds.has(heroData.id)) continue;

    // Skip heroes with 0 remaining in pool
    const pool = poolCounts.get(heroData.id);
    if (!pool || pool.remaining <= 0) continue;

    const tier = heroData.draftTier;
    const keywords = heroData.keywords || [];

    // Calculate synergy gain
    const { synergyGain, newSynergies, upgradedSynergies } =
      calculateSynergyGain(keywords, teamState.synergyCounts);

    // Skip heroes that add no synergy value at all
    if (synergyGain === 0) continue;

    // Availability: remaining / total
    const availability = pool.total > 0 ? pool.remaining / pool.total : 0;

    // Roll probability based on player level
    const rollProbability = calculateRollProbability(
      heroData.id, tier, teamState.level, poolCounts, heroesData
    );

    // Skip heroes that cannot appear at current level
    if (rollProbability === 0) continue;

    // Composite score
    const score = synergyGain * availability * rollProbability;

    // Resolve display name
    const displayName = heroData.displayName?.replace('#dac_hero_name_', '') || heroKey;

    candidates.push({
      unitId: heroData.id,
      heroName: displayName,
      tier,
      keywords,
      score,
      synergyGain,
      availability,
      rollProbability,
      newSynergies,
      upgradedSynergies,
    });
  }

  // Sort by score descending
  candidates.sort((a, b) => b.score - a.score);

  return candidates.slice(0, topN);
}

/**
 * Get all active synergies for display, with their current level info.
 */
export function getActiveSynergies(
  teamState: CurrentTeamState
): { keyword: number; name: string; count: number; level: number; thresholds: number[] }[] {
  const result: { keyword: number; name: string; count: number; level: number; thresholds: number[] }[] = [];

  for (const [kw, count] of teamState.synergyCounts) {
    const thresholds = SYNERGY_THRESHOLDS[kw];
    if (!thresholds) continue;
    const level = teamState.synergyLevels.get(kw) || 0;
    const name = getSynergyNameByKeyword(kw) || 'Unknown';
    result.push({ keyword: kw, name, count, level, thresholds });
  }

  // Sort: active first (by level desc), then by count desc
  result.sort((a, b) => {
    if (a.level !== b.level) return b.level - a.level;
    return b.count - a.count;
  });

  return result;
}
