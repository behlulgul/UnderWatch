import type { PlayerState, PrivatePlayerState } from '@/types';
import type { HeroesData, HeroData } from '@/utils/heroHelpers';
import type { PoolCount } from '@/utils/poolCalculator';
import { shopOdds } from '@/utils/poolCalculator';
import { getSynergyNameByKeyword } from '@/components/ui/SynergyDisplay/utils';
import { getHeroName } from '@/utils/heroHelpers';

// ============================================================
// Synergy Thresholds — activation tiers per synergy keyword
// ============================================================

export const SYNERGY_THRESHOLDS: Record<number, number[]> = {
  15: [3, 6],       // Assassin
  34: [2, 4],       // Brawny
  52: [2, 4],       // Brute (Brutal)
  50: [1],          // Champion
  2:  [2, 4, 6],    // Demon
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
};

const MAX_TEAM_SIZE = 10;
const DEFAULT_RANK = 1; // rank index for stat calculations (0-indexed)

// ============================================================
// Types
// ============================================================

export interface TeamMember {
  unitId: number;
  heroName: string;
  tier: number;
  keywords: number[];
  isOwned: boolean;
  isPinned: boolean;
  isOnBoard: boolean;      // unit is deployed on the board
  isInShop: boolean;       // unit is available in current shop
  availability: number;
  heroPower: number;       // intrinsic value (stats + synergies)
  starMultiplier: number;  // expected star upgrade multiplier
  copiesOwned: number;     // copies player already has (1★=1, 2★=3, 3★=9)
  actualRank: number;      // actual star rank of the unit (1, 2, or 3)
}

export interface SynergyInfo {
  keyword: number;
  name: string;
  count: number;
  level: number;
  thresholds: number[];
  isActive: boolean;
}

export interface OptimalLevelInfo {
  level: number;
  teamRollScore: number;
  tierBreakdown: { tier: number; odds: number; heroCount: number }[];
}

export interface TeamStats {
  health: number;
  armor: number;
  magicResist: number;
  damage: number;
  attackSpeed: number;
  attackRange: number;
}

export type StatKey = keyof TeamStats;

export const STAT_LABELS: Record<StatKey, string> = {
  health: 'Health',
  armor: 'Armor',
  magicResist: 'Magic Resist',
  damage: 'Damage',
  attackSpeed: 'Attack Speed',
  attackRange: 'Attack Range',
};

export type StatPriorities = Record<StatKey, number>; // -2 to +2

export interface FullTeamRecommendation {
  analysis?: import('../engine/advisorContext').AnalysisMetadata;
  members: TeamMember[];
  synergies: SynergyInfo[];
  optimalLevel: OptimalLevelInfo;
  allLevels: OptimalLevelInfo[];
  totalSynergyScore: number;
  teamStats: TeamStats;
  iterations?: number;
}

export interface PinState {
  pinnedHeroes: Set<number>;
  pinnedSynergies: Set<number>;
}

// ============================================================
// Helpers
// ============================================================

export function getSynergyLevel(count: number, thresholds: number[]): number {
  let level = 0;
  for (const t of thresholds) {
    if (count >= t) level = t;
  }
  return level;
}

/**
 * Weighted synergy score: higher tiers are worth exponentially more.
 * tier index 0 = base, tier index 1 = ×1.5, tier index 2 = ×2.25, etc.
 */
const TIER_MULTIPLIER = 1.5;

export function getSynergyScore(count: number, thresholds: number[]): number {
  let activatedTierIndex = -1;
  for (let i = 0; i < thresholds.length; i++) {
    const t = thresholds[i];
    if (t !== undefined && count >= t) activatedTierIndex = i;
  }
  if (activatedTierIndex < 0) return 0;
  const thresholdValue = thresholds[activatedTierIndex] ?? 0;
  return thresholdValue * Math.pow(TIER_MULTIPLIER, activatedTierIndex);
}

function calculateTotalSynergyScore(counts: Map<number, number>): number {
  let total = 0;
  for (const [kw, count] of counts) {
    const thresholds = SYNERGY_THRESHOLDS[kw];
    if (thresholds) total += getSynergyScore(count, thresholds);
  }
  return total;
}

function computeSynergyGain(
  heroKeywords: number[],
  currentCounts: Map<number, number>
): number {
  const before = calculateTotalSynergyScore(currentCounts);
  for (const kw of heroKeywords) {
    currentCounts.set(kw, (currentCounts.get(kw) || 0) + 1);
  }
  const after = calculateTotalSynergyScore(currentCounts);
  for (const kw of heroKeywords) {
    const v = currentCounts.get(kw)!;
    if (v <= 1) currentCounts.delete(kw);
    else currentCounts.set(kw, v - 1);
  }
  return after - before;
}

// ============================================================
// Team Stats Calculator
// ============================================================

function getHeroStat(hero: HeroData, stat: StatKey): number {
  const ri = DEFAULT_RANK; // rank 1 = index 0
  switch (stat) {
    case 'health':
      return Array.isArray(hero.health) ? (hero.health[ri] ?? hero.health[0] ?? 0) : 0;
    case 'armor':
      return typeof hero.armor === 'number' ? hero.armor : (hero.armor?.[ri] ?? hero.armor?.[0] ?? 0);
    case 'magicResist':
      return typeof hero.magicResist === 'number' ? hero.magicResist : (hero.magicResist?.[ri] ?? 0);
    case 'damage': {
      const minD = Array.isArray(hero.damageMin) ? (hero.damageMin[ri] ?? hero.damageMin[0] ?? 0) : 0;
      const maxD = Array.isArray(hero.damageMax) ? (hero.damageMax[ri] ?? hero.damageMax[0] ?? 0) : 0;
      return (minD + maxD) / 2;
    }
    case 'attackSpeed': {
      const rate = Array.isArray(hero.attackRate) ? (hero.attackRate[ri] ?? 0) : hero.attackRate;
      return rate > 0 ? 1 / rate : 0; // attacks per second
    }
    case 'attackRange':
      return hero.attackRange ?? 0;
  }
}

export function calculateTeamStats(
  teamUnitIds: number[],
  heroesData: HeroesData
): TeamStats {
  const stats: TeamStats = { health: 0, armor: 0, magicResist: 0, damage: 0, attackSpeed: 0, attackRange: 0 };
  let count = 0;

  for (const uid of teamUnitIds) {
    const hero = Object.values(heroesData.heroes).find(h => h.id === uid);
    if (!hero) continue;
    count++;
    stats.health += getHeroStat(hero, 'health');
    stats.armor += getHeroStat(hero, 'armor');
    stats.magicResist += getHeroStat(hero, 'magicResist');
    stats.damage += getHeroStat(hero, 'damage');
    stats.attackSpeed += getHeroStat(hero, 'attackSpeed');
    stats.attackRange += getHeroStat(hero, 'attackRange');
  }

  // Average for per-unit stats
  if (count > 0) {
    stats.armor /= count;
    stats.magicResist /= count;
    stats.attackSpeed /= count;
    stats.attackRange /= count;
  }

  return stats;
}

/**
 * Calculate the global average stat per hero across the entire pool.
 * Used for dynamic normalization of stat bars and scoring.
 */
export function calculateAverageHeroStats(heroesData: HeroesData): TeamStats {
  const totals: TeamStats = { health: 0, armor: 0, magicResist: 0, damage: 0, attackSpeed: 0, attackRange: 0 };
  const heroes = Object.values(heroesData.heroes);
  if (heroes.length === 0) return totals;

  for (const hero of heroes) {
    totals.health += getHeroStat(hero, 'health');
    totals.armor += getHeroStat(hero, 'armor');
    totals.magicResist += getHeroStat(hero, 'magicResist');
    totals.damage += getHeroStat(hero, 'damage');
    totals.attackSpeed += getHeroStat(hero, 'attackSpeed');
    totals.attackRange += getHeroStat(hero, 'attackRange');
  }

  const n = heroes.length;
  return {
    health: totals.health / n,
    armor: totals.armor / n,
    magicResist: totals.magicResist / n,
    damage: totals.damage / n,
    attackSpeed: totals.attackSpeed / n,
    attackRange: totals.attackRange / n,
  };
}

/**
 * Calculate the best possible team stats: for each stat, pick the top 10 heroes.
 * Sum stats (health, damage) use the sum of top 10; average stats use the average.
 * This defines the theoretical maximum for bar normalization.
 */
export function calculateBestTeamStats(heroesData: HeroesData): TeamStats {
  const heroes = Object.values(heroesData.heroes);
  const statKeys: StatKey[] = ['health', 'armor', 'magicResist', 'damage', 'attackSpeed', 'attackRange'];
  const sumStats: Set<StatKey> = new Set(['health', 'damage']); // sum for totals
  const result: TeamStats = { health: 0, armor: 0, magicResist: 0, damage: 0, attackSpeed: 0, attackRange: 0 };

  for (const stat of statKeys) {
    const values = heroes.map(h => getHeroStat(h, stat)).sort((a, b) => b - a);
    const top10 = values.slice(0, 10);
    if (sumStats.has(stat)) {
      result[stat] = top10.reduce((s, v) => s + v, 0);
    } else {
      result[stat] = top10.length > 0 ? top10.reduce((s, v) => s + v, 0) / top10.length : 0;
    }
  }

  return result;
}

// ============================================================
// Hero Power & Star Probability
// ============================================================

/**
 * Compute the intrinsic power of a hero within a team context.
 * Stats: normalized vs global average, weighted by user priorities.
 * Synergies: MARGINAL GAIN — total synergy score WITH hero minus WITHOUT hero.
 */
export function calculateHeroPower(
  hero: HeroData,
  teamSynergyCounts: Map<number, number>,
  avgStats: TeamStats,
  priorities: StatPriorities,
): number {
  // 1. Stat score: normalized vs average hero
  const statKeys: StatKey[] = ['health', 'armor', 'magicResist', 'damage', 'attackSpeed', 'attackRange'];
  let statScore = 0;
  for (const stat of statKeys) {
    const val = getHeroStat(hero, stat);
    const avg = avgStats[stat] || 1;
    const normalized = val / avg; // 1.0 = average hero
    const weight = 1 + (priorities[stat] ?? 0) * 0.5; // priority: -2..+2 → 0..2
    statScore += normalized * weight;
  }
  statScore /= statKeys.length; // Average across stats → ~1.0 for average hero

  // 2. Synergy contribution: MARGINAL GAIN
  // Compute total synergy score of team WITH this hero vs WITHOUT this hero.
  const heroKeywords = hero.keywords || [];

  // Score WITH hero (teamSynergyCounts already includes this hero)
  let scoreWith = 0;
  for (const [kw, count] of teamSynergyCounts) {
    const th = SYNERGY_THRESHOLDS[kw];
    if (th) scoreWith += getSynergyScore(count, th);
  }

  // Score WITHOUT hero: subtract this hero's keywords from counts
  let scoreWithout = 0;
  for (const [kw, count] of teamSynergyCounts) {
    const th = SYNERGY_THRESHOLDS[kw];
    if (!th) continue;
    const countWithout = heroKeywords.includes(kw) ? count - 1 : count;
    scoreWithout += getSynergyScore(countWithout, th);
  }

  const synergyGain = scoreWith - scoreWithout;

  // Combine: stat score (~1.0 for avg) + synergy marginal gain (variable)
  // Scale synergy gain to be comparable with stat score
  return statScore + synergyGain * 0.3;
}

/**
 * Calculate expected star multiplier based on pool copies remaining.
 * Approximates the probability of reaching 1★, 2★, 3★.
 *
 * @param remaining - copies left in pool
 * @param totalInTier - total copies left in this tier across all heroes
 * @param tierOdds - probability of rolling this tier (0-1)
 * @param rollBudget - approximate number of rolls a player can do (default 30)
 * @returns expected star multiplier (1.0 for baseline 1★)
 */
export function calculateExpectedStars(
  remaining: number,
  totalInTier: number,
  tierOdds: number,
  copiesOwned: number = 0,
  rollBudget: number = 30,
): number {
  if (totalInTier <= 0 || tierOdds <= 0) {
    // Even with 0 remaining in pool, owned copies still count
    const totalCopies = copiesOwned;
    if (totalCopies >= 9) return 4.0;
    if (totalCopies >= 3) return 2.0;
    return totalCopies > 0 ? 1.0 : 0;
  }

  // Probability of finding a copy per shop slot
  const pOneSlot = remaining > 0 ? tierOdds * (remaining / totalInTier) : 0;
  const pPerRoll = 1 - Math.pow(1 - pOneSlot, 5);

  // Expected NEW copies found + already owned copies
  const expectedNewCopies = pPerRoll * rollBudget;
  const totalCopies = copiesOwned + expectedNewCopies;

  // Star multipliers based on total copies (owned + expected)
  // 1★=1 copy, 2★=3 copies (×2 power), 3★=9 copies (×4 power)
  let starMultiplier = 1.0;
  if (totalCopies >= 9) {
    starMultiplier = 4.0;
  } else if (totalCopies >= 5) {
    starMultiplier = 3.0;
  } else if (totalCopies >= 3) {
    starMultiplier = 2.0;
  } else if (totalCopies >= 1) {
    starMultiplier = 1.0 + (totalCopies - 1) * 0.5;
  } else {
    starMultiplier = totalCopies;
  }

  return starMultiplier;
}

/**
 * Score a full team using hero power × star probability.
 * Used by the explorer for weighted scoring.
 */
export function scoreTeamWithPower(
  teamIds: number[],
  heroesData: HeroesData,
  poolCounts: Map<number, PoolCount>,
  priorities: StatPriorities,
  ownedCopies: Map<number, number> = new Map(),
  minLevel: number = 1,
  rollBudget: number = 30,
  isNowMode: boolean = false,
  ownedRanks: Map<number, number> = new Map(),
): number {
  return createTeamScorer(heroesData, poolCounts, priorities, ownedCopies, minLevel, rollBudget, isNowMode, ownedRanks)(teamIds);
}

const STAT_KEYS: StatKey[] = ['health', 'armor', 'magicResist', 'damage', 'attackSpeed', 'attackRange'];

/**
 * Build a scoring function for one game state. Everything that does not depend on the team
 * (average stats, hero lookups, pool totals per tier, per-hero stat scores and shop chances per
 * level) is computed once, so each team score is cheap - the explorer scores thousands of teams.
 * Gives exactly the same results as scoring each team from scratch.
 */
export function createTeamScorer(
  heroesData: HeroesData,
  poolCounts: Map<number, PoolCount>,
  priorities: StatPriorities,
  ownedCopies: Map<number, number> = new Map(),
  minLevel: number = 1,
  rollBudget: number = 30,
  isNowMode: boolean = false,
  ownedRanks: Map<number, number> = new Map(),
): (teamIds: number[]) => number {
  const avgStats = calculateAverageHeroStats(heroesData);
  const heroes = Object.values(heroesData.heroes);

  const byId = new Map<number, HeroData>();
  for (const h of heroes) if (!byId.has(h.id)) byId.set(h.id, h);

  const tierTotals = new Map<number, number>();
  for (const h of heroes) tierTotals.set(h.draftTier, (tierTotals.get(h.draftTier) ?? 0) + (poolCounts.get(h.id)?.remaining ?? 0));

  const levels: { odds: (typeof shopOdds)[keyof typeof shopOdds] }[] = [];
  for (let lvl = Math.max(minLevel, 1); lvl <= 10; lvl++) {
    const odds = shopOdds[String(lvl) as keyof typeof shopOdds];
    if (odds) levels.push({ odds });
  }
  interface ScoredHero {
    keywords: number[];
    scoringKeywords: number[];
    statScore: number;
    rollChances: number[];
    starMultipliers: number[];
    fallbackMultiplier: number;
    seenInScore: number;
  }
  const scoredHeroes = new Map<number, ScoredHero>();
  const scoredHeroOf = (uid: number): ScoredHero | undefined => {
    let scored = scoredHeroes.get(uid);
    if (!scored) {
      const hero = byId.get(uid);
      if (!hero) return undefined;
      let statScore = 0;
      for (const stat of STAT_KEYS) {
        const avg = avgStats[stat] || 1;
        statScore += (getHeroStat(hero, stat) / avg) * (1 + (priorities[stat] ?? 0) * 0.5);
      }
      statScore /= STAT_KEYS.length;
      const remaining = poolCounts.get(uid)?.remaining ?? 0;
      const totalInTier = tierTotals.get(hero.draftTier) ?? 0;
      const copies = ownedCopies.get(uid) ?? 0;
      const rank = ownedRanks.get(uid) ?? (copies >= 9 ? 3 : copies >= 3 ? 2 : copies > 0 ? 1 : 0);
      const nowMultiplier = rank >= 3 ? 9 : rank >= 2 ? 3 : 1;
      const rollChances = isNowMode ? [] : levels.map(({ odds }) => {
        const tierProb = odds[`tier${hero.draftTier}` as keyof typeof odds] ?? 0;
        if (tierProb === 0 || remaining <= 0 || totalInTier <= 0) return 0;
        return 1 - Math.pow(1 - tierProb * (remaining / totalInTier), 5);
      });
      const starMultipliers = isNowMode ? [] : levels.map(({ odds }) => calculateExpectedStars(
        remaining, totalInTier, odds[`tier${hero.draftTier}` as keyof typeof odds] ?? 0, copies, rollBudget
      ));
      const keywords = (hero.keywords || []).filter((keyword) => !!SYNERGY_THRESHOLDS[keyword]);
      scored = {
        keywords, scoringKeywords: [...new Set(keywords)],
        statScore, rollChances, starMultipliers,
        fallbackMultiplier: isNowMode ? nowMultiplier : copies >= 9 ? 4 : copies >= 3 ? 2 : 1,
        seenInScore: 0,
      };
      scoredHeroes.set(uid, scored);
    }
    return scored;
  };

  const synergyCounts: number[] = [];
  const synergyGain: number[] = [];
  const gainByCount: number[][] = [];
  for (const [keyword, thresholds] of Object.entries(SYNERGY_THRESHOLDS)) {
    gainByCount[Number(keyword)] = Array.from({ length: MAX_TEAM_SIZE + 1 }, (_, count) =>
      getSynergyScore(count, thresholds) - getSynergyScore(count - 1, thresholds));
  }
  const rollScores = new Float64Array(levels.length);
  let scoreSequence = 0;
  return (teamIds: number[]): number => {
    if (scoreSequence === Number.MAX_SAFE_INTEGER) {
      for (const hero of scoredHeroes.values()) hero.seenInScore = 0;
      scoreSequence = 0;
    }
    scoreSequence++;
    rollScores.fill(0);
    const activeKeywords: number[] = [];
    const teamHeroes: ScoredHero[] = [];
    for (const uid of teamIds) {
      const hero = scoredHeroOf(uid);
      if (!hero) continue;
      teamHeroes.push(hero);
      if (!isNowMode) {
        for (let li = 0; li < levels.length; li++) rollScores[li]! += hero.rollChances[li]!;
      }
      if (hero.seenInScore !== scoreSequence) {
        hero.seenInScore = scoreSequence;
        for (const kw of hero.keywords) {
          if (!synergyCounts[kw]) activeKeywords.push(kw);
          synergyCounts[kw] = (synergyCounts[kw] ?? 0) + 1;
        }
      }
    }

    // Current-board multipliers depend on rank only, not the optimal roll level.
    let bestLevelIndex = -1;
    let bestRollScore = -1;
    if (!isNowMode) {
      for (let li = 0; li < levels.length; li++) {
        const rollScore = rollScores[li]!;
        if (rollScore > bestRollScore) {
          bestRollScore = rollScore;
          bestLevelIndex = li;
        }
      }
    }

    // Removing a hero only changes the alliances in that hero's keywords.
    for (const kw of activeKeywords) {
      const count = synergyCounts[kw]!;
      const th = SYNERGY_THRESHOLDS[kw]!;
      synergyGain[kw] = gainByCount[kw]?.[count] ?? getSynergyScore(count, th) - getSynergyScore(count - 1, th);
      synergyCounts[kw] = 0;
    }

    let totalScore = 0;
    for (const hero of teamHeroes) {
      let gain = 0;
      for (const kw of hero.scoringKeywords) gain += synergyGain[kw] ?? 0;
      const power = hero.statScore + gain * 0.3;
      totalScore += power * (isNowMode || bestLevelIndex < 0
        ? hero.fallbackMultiplier
        : hero.starMultipliers[bestLevelIndex]!);
    }
    return totalScore;
  };
}

/**
 * Compute a stat-priority bonus for the scoring function.
 * Normalizes each stat relative to the global hero average × 10 (team size).
 */
export function computeStatBonus(
  teamIds: number[],
  heroesData: HeroesData,
  priorities: StatPriorities
): number {
  const stats = calculateTeamStats(teamIds, heroesData);
  const avgPerHero = calculateAverageHeroStats(heroesData);
  // Normalization = 10 heroes at the global average
  const norms: Record<StatKey, number> = {
    health: avgPerHero.health * 10,           // total health (sum)
    armor: avgPerHero.armor,                  // average per hero
    magicResist: avgPerHero.magicResist || 1,  // average per hero (avoid /0)
    damage: avgPerHero.damage * 10,           // total damage (sum)
    attackSpeed: avgPerHero.attackSpeed,       // average per hero
    attackRange: avgPerHero.attackRange || 1,  // average per hero
  };

  let bonus = 0;
  for (const key of Object.keys(priorities) as StatKey[]) {
    const p = priorities[key];
    if (p === 0) continue;
    const normalized = stats[key] / norms[key];
    bonus += p * normalized;
  }
  return bonus;
}

// ============================================================
// Core: Build Full Team (greedy seed)
// ============================================================

export function buildFullTeam(
  players: PlayerState[],
  privatePlayer: PrivatePlayerState | null,
  heroesData: HeroesData | null,
  poolCounts: Map<number, PoolCount>,
  pins: PinState
): FullTeamRecommendation | null {
  if (!heroesData?.heroes || !privatePlayer || players.length === 0) return null;

  const myPlayer = players.find(p => p.player_slot === privatePlayer.player_slot);
  if (!myPlayer) return null;

  const ownedUnitIds = new Set<number>();
  for (const u of myPlayer.units || []) ownedUnitIds.add(u.unit_id);

  const heroLookup = new Map<number, {
    unitId: number; heroName: string; tier: number; keywords: number[];
  }>();
  for (const hd of Object.values(heroesData.heroes)) {
    const name = getHeroName(hd);
    heroLookup.set(hd.id, { unitId: hd.id, heroName: name, tier: hd.draftTier, keywords: hd.keywords || [] });
  }

  const teamUnitIds: number[] = [];
  const synergyCounts = new Map<number, number>();

  const addToTeam = (unitId: number) => {
    const hero = heroLookup.get(unitId);
    if (!hero) return;
    teamUnitIds.push(unitId);
    for (const kw of hero.keywords) synergyCounts.set(kw, (synergyCounts.get(kw) || 0) + 1);
  };

  for (const uid of ownedUnitIds) {
    if (teamUnitIds.length >= MAX_TEAM_SIZE) break;
    addToTeam(uid);
  }
  for (const uid of pins.pinnedHeroes) {
    if (teamUnitIds.length >= MAX_TEAM_SIZE) break;
    if (teamUnitIds.includes(uid)) continue;
    const pool = poolCounts.get(uid);
    if (!pool || pool.remaining <= 0) continue;
    addToTeam(uid);
  }

  const teamSet = new Set(teamUnitIds);
  while (teamUnitIds.length < MAX_TEAM_SIZE) {
    let bestId = -1;
    let bestScore = -Infinity;
    for (const [uid, hero] of heroLookup) {
      if (teamSet.has(uid)) continue;
      const pool = poolCounts.get(uid);
      if (!pool || pool.remaining <= 0) continue;
      const availability = pool.total > 0 ? pool.remaining / pool.total : 0;
      const synergyGain = computeSynergyGain(hero.keywords, synergyCounts);
      let pinBonus = 1;
      if (pins.pinnedSynergies.size > 0) {
        for (const kw of hero.keywords) {
          if (pins.pinnedSynergies.has(kw)) { pinBonus = 2; break; }
        }
      }
      const score = synergyGain * availability * pinBonus;
      if (score > bestScore) { bestScore = score; bestId = uid; }
    }
    if (bestId === -1) break;
    addToTeam(bestId);
    teamSet.add(bestId);
  }

  return buildRecommendation(teamUnitIds, heroLookup, poolCounts, heroesData, ownedUnitIds, pins, 0);
}

// ============================================================
// Build recommendation object from team IDs
// ============================================================

export function buildRecommendation(
  teamIds: number[],
  heroLookup: Map<number, { unitId: number; heroName: string; tier: number; keywords: number[] }>,
  poolCounts: Map<number, PoolCount>,
  heroesData: HeroesData,
  ownedIds: Set<number>,
  pins: PinState,
  iterations: number,
  ownedCopies: Map<number, number> = new Map(),
  minLevel: number = 1,
  boardIds: Set<number> = new Set(),
  shopIds: Set<number> = new Set(),
  isNowMode: boolean = false,
  ownedRanks: Map<number, number> = new Map(),
  targetCopies?: Map<number, number>,
): FullTeamRecommendation {
  const avgStats = calculateAverageHeroStats(heroesData);
  const allHeroes = Object.values(heroesData.heroes);

  // Pre-compute synergy counts for hero power calculation
  const preSynCounts = new Map<number, number>();
  const preSeen = new Set<number>();
  for (const uid of teamIds) {
    if (preSeen.has(uid)) continue;
    preSeen.add(uid);
    const hero = heroLookup.get(uid);
    if (!hero) continue;
    for (const kw of hero.keywords) preSynCounts.set(kw, (preSynCounts.get(kw) || 0) + 1);
  }

  // Default priorities for display (neutral)
  const displayPriorities: StatPriorities = { health: 0, armor: 0, magicResist: 0, damage: 0, attackSpeed: 0, attackRange: 0 };

  // Optimal level for star calculations (compute later, use level 5 as default)
  const defaultLevel = 5;
  const levelKey = String(defaultLevel) as keyof typeof shopOdds;
  const defaultOdds = shopOdds[levelKey];

  const members: TeamMember[] = teamIds.map(uid => {
    const hero = heroLookup.get(uid)!;
    const pool = poolCounts.get(uid);
    const copies = ownedCopies.get(uid) ?? 0;
    const heroData = allHeroes.find(h => h.id === uid);

    let heroPower = 1.0;
    let starMult = 1.0;

    if (heroData) {
      heroPower = calculateHeroPower(heroData, preSynCounts, avgStats, displayPriorities);

      if (isNowMode) {
        // NOW mode: star multiplier reflects real in-game power
        const rank = ownedRanks.get(uid) ?? (copies >= 9 ? 3 : copies >= 3 ? 2 : copies > 0 ? 1 : 0);
        if (rank >= 3) starMult = 9.0;
        else if (rank >= 2) starMult = 3.0;
        else starMult = 1.0;
      } else if (defaultOdds) {
        const remaining = pool?.remaining ?? 0;
        const tierKey = `tier${hero.tier}` as keyof typeof defaultOdds;
        const tierOdds = defaultOdds[tierKey] ?? 0;
        let totalInTier = 0;
        for (const h of allHeroes) {
          if (h.draftTier === hero.tier) totalInTier += poolCounts.get(h.id)?.remaining ?? 0;
        }
        starMult = calculateExpectedStars(remaining, totalInTier, tierOdds, copies);
      } else if (copies > 0) {
        starMult = copies >= 9 ? 4.0 : copies >= 3 ? 2.0 : 1.0;
      }
    }

    return {
      unitId: uid,
      heroName: hero.heroName,
      tier: hero.tier,
      keywords: hero.keywords,
      isOwned: ownedIds.has(uid),
      isPinned: pins.pinnedHeroes.has(uid),
      isOnBoard: boardIds.has(uid),
      isInShop: shopIds.has(uid),
      availability: ownedIds.has(uid) ? 1 : (pool && pool.total > 0 ? pool.remaining / pool.total : 0),
      heroPower,
      starMultiplier: starMult,
      copiesOwned: copies,
      actualRank: ownedRanks.get(uid) ?? 1,
    };
  });

  const synCounts = new Map<number, number>();
  const seen = new Set<number>();
  for (const uid of teamIds) {
    if (seen.has(uid)) continue;
    seen.add(uid);
    const hero = heroLookup.get(uid);
    if (!hero) continue;
    for (const kw of hero.keywords) synCounts.set(kw, (synCounts.get(kw) || 0) + 1);
  }

  const synergies: SynergyInfo[] = [];
  for (const [kw, count] of synCounts) {
    const th = SYNERGY_THRESHOLDS[kw];
    if (!th) continue;
    const level = getSynergyLevel(count, th);
    synergies.push({ keyword: kw, name: getSynergyNameByKeyword(kw) || 'Unknown', count, level, thresholds: th, isActive: level > 0 });
  }
  synergies.sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    return b.level - a.level || b.count - a.count;
  });

  // All heroes need rolling — owned heroes need copies for upgrades (2★/3★)
  const allLevels: OptimalLevelInfo[] = [];
  for (let lvl = Math.max(minLevel, 1); lvl <= 10; lvl++) {
    const levelKey = String(lvl) as keyof typeof shopOdds;
    const odds = shopOdds[levelKey];
    if (!odds) continue;
    let teamRollScore = 0;
    const tierMap = new Map<number, { odds: number; heroCount: number }>();
    for (const hero of members) {
      if (targetCopies && hero.copiesOwned >= (targetCopies.get(hero.unitId) ?? 1)) continue;
      const tierKey = `tier${hero.tier}` as keyof typeof odds;
      const tierProb = odds[tierKey] ?? 0;
      if (tierProb === 0) continue;
      const pool = poolCounts.get(hero.unitId);
      const remaining = pool?.remaining ?? 0;
      if (remaining <= 0) continue;
      let totalInTier = 0;
      for (const [, h] of Object.entries(heroesData.heroes)) {
        if (h.draftTier === hero.tier) totalInTier += poolCounts.get(h.id)?.remaining ?? 0;
      }
      if (totalInTier <= 0) continue;
      const pOneSlot = tierProb * (remaining / totalInTier);
      teamRollScore += 1 - Math.pow(1 - pOneSlot, 5);
      const existing = tierMap.get(hero.tier);
      if (existing) existing.heroCount++;
      else tierMap.set(hero.tier, { odds: tierProb, heroCount: 1 });
    }
    allLevels.push({
      level: lvl, teamRollScore,
      tierBreakdown: Array.from(tierMap.entries()).map(([tier, d]) => ({ tier, odds: d.odds, heroCount: d.heroCount })).sort((a, b) => a.tier - b.tier),
    });
  }

  const optimalLevel = allLevels.length > 0
    ? allLevels.reduce((best, cur) => cur.teamRollScore > best.teamRollScore ? cur : best)
    : { level: Math.max(minLevel, 1), teamRollScore: 0, tierBreakdown: [] };

  let totalSynergyScore = 0;
  for (const [kw, count] of synCounts) {
    const th = SYNERGY_THRESHOLDS[kw];
    if (th) totalSynergyScore += getSynergyScore(count, th);
  }

  const teamStats = calculateTeamStats(teamIds, heroesData);

  return { members, synergies, optimalLevel, allLevels, totalSynergyScore, teamStats, iterations };
}

// ============================================================
// Synergy scoring (used by explorer)
// ============================================================

export function scoreTeamSynergy(
  teamIds: number[],
  heroLookup: Map<number, { keywords: number[] }>,
): number {
  const counts = new Map<number, number>();
  const seen = new Set<number>();
  for (const uid of teamIds) {
    if (seen.has(uid)) continue;
    seen.add(uid);
    const hero = heroLookup.get(uid);
    if (!hero) continue;
    for (const kw of hero.keywords) counts.set(kw, (counts.get(kw) || 0) + 1);
  }
  let total = 0;
  for (const [kw, count] of counts) {
    const th = SYNERGY_THRESHOLDS[kw];
    if (th) total += getSynergyScore(count, th);
  }
  return total;
}

// ============================================================
// Get all available synergies for UI
// ============================================================

export function getAllSynergies(): { keyword: number; name: string }[] {
  return Object.entries(SYNERGY_THRESHOLDS)
    .map(([kwStr]) => {
      const kw = Number(kwStr);
      return { keyword: kw, name: getSynergyNameByKeyword(kw) || 'Unknown' };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const DEFAULT_PRIORITIES: StatPriorities = {
  health: 0, armor: 0, magicResist: 0, damage: 0, attackSpeed: 0, attackRange: 0,
};
