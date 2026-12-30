import { getSynergyLevelsByKeyword, getSynergyNameByKeyword } from '@/components/ui/SynergyDisplay/utils';
import { SYNERGY_THRESHOLDS } from '../utils/advisorCalculator';
import type { HeroProfile } from './profiles';

const thresholdCache = new Map<number, number[]>();

/** Unit counts at which an alliance activates, from the game's synergy data. */
export const allianceThresholds = (keyword: number): number[] => {
  const cached = thresholdCache.get(keyword);
  if (cached) return cached;
  let levels: number[] = [];
  try {
    levels = getSynergyLevelsByKeyword(keyword).map((l) => l.unitcount).filter((n) => n > 0);
  } catch {
    levels = [];
  }
  const result = levels.length ? levels : (SYNERGY_THRESHOLDS[keyword] ?? []);
  thresholdCache.set(keyword, result);
  return result;
};

const nameCache = new Map<number, string>();

/** Display name of an alliance ("SpiritBrother" -> "Spirit Brother"). */
export const allianceName = (keyword: number): string => {
  let name = nameCache.get(keyword);
  if (name === undefined) {
    name = (getSynergyNameByKeyword(keyword) ?? `#${keyword}`).replace(/([a-z])([A-Z])/g, '$1 $2');
    nameCache.set(keyword, name);
  }
  return name;
};

export interface AllianceStatus {
  keyword: number;
  name: string;
  count: number;
  thresholds: number[];
  /** Number of thresholds reached (0 = inactive). */
  level: number;
  /** Next threshold to reach, or null when maxed. */
  next: number | null;
  /** Units missing to reach the next threshold. */
  missing: number;
}

/** Alliance counts for a set of heroes; each hero type counts once, like in the game. */
export const allianceStatuses = (heroIds: Iterable<number>, profiles: Map<number, HeroProfile>): AllianceStatus[] => {
  const counts = new Map<number, number>();
  for (const id of new Set(heroIds)) {
    for (const kw of profiles.get(id)?.keywords ?? []) counts.set(kw, (counts.get(kw) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([keyword, count]) => {
      const thresholds = allianceThresholds(keyword);
      const level = thresholds.filter((t) => count >= t).length;
      const next = thresholds.find((t) => t > count) ?? null;
      return { keyword, name: allianceName(keyword), count, thresholds, level, next, missing: next ? next - count : 0 };
    })
    .sort((a, b) => b.level - a.level || a.missing - b.missing || b.count - a.count);
};

/**
 * Value (0..1) of adding a hero to a team for alliances: completing a threshold is worth most,
 * getting one step closer to one is worth a little.
 */
export const allianceGain = (
  hero: HeroProfile,
  teamIds: number[],
  profiles: Map<number, HeroProfile>
): { value: number; reasons: string[] } => {
  const others = new Set(teamIds.filter((id) => id !== hero.id));
  const counts = new Map<number, number>();
  for (const id of others) {
    for (const kw of profiles.get(id)?.keywords ?? []) counts.set(kw, (counts.get(kw) ?? 0) + 1);
  }
  let value = 0;
  const reasons: string[] = [];
  for (const kw of hero.keywords) {
    const thresholds = allianceThresholds(kw);
    const before = counts.get(kw) ?? 0;
    const after = before + 1;
    const next = thresholds.find((t) => t > before);
    if (!next) continue;
    if (after >= next) {
      value += 0.6;
      reasons.push(`Activates ${allianceName(kw)} (${after}/${next})`);
    } else if (before > 0) {
      value += 0.25 * (after / next);
      reasons.push(`${allianceName(kw)} ${after}/${next}`);
    } else {
      value += 0.05;
    }
  }
  return { value: Math.min(1, value), reasons };
};
