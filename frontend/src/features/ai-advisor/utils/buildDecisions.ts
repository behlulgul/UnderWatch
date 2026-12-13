import type { Build, ShopUnit, Unit } from '@/types';

export function targetTeam(build: Build, validIds: Set<number>): number[] {
  return [...new Set(build.units.map(u => u.unit_id).filter(id => validIds.has(id)))].slice(0, 10);
}

export function buildFocusBonus(team: number[], targetIds: Set<number>, flexibleIds: Set<number>, scale = 1): number {
  return scale * team.reduce((sum, id) => sum + (targetIds.has(id) ? 5 : flexibleIds.has(id) ? 2 : 0), 0);
}

export function buildTargetCopies(build: Build, level = 10): Map<number, number> {
  const targets = new Map<number, number>();
  for (const unit of build.units) {
    const savedTarget = 3 ** (Math.max(1, Math.min(3, unit.rank)) - 1);
    targets.set(unit.unit_id, Math.max(targets.get(unit.unit_id) ?? 0, level <= 7 ? Math.max(savedTarget, 3) : savedTarget));
  }
  return targets;
}

export interface TransitionScore {
  score: number;
  reason: string;
}

export function scoreBuildDecisions(
  build: Build, units: Unit[], shop: ShopUnit[], nowIds: Set<number>,
  transitions: Map<number, TransitionScore> = new Map(), level = 10,
) {
  const targets = buildTargetCopies(build, level);
  const flexible = new Set(build.flexibleHeroes ?? []);
  const copies = new Map<number, number>();
  for (const unit of units) copies.set(unit.unit_id, (copies.get(unit.unit_id) ?? 0) + 3 ** (Math.max(1, Math.min(3, unit.rank)) - 1));

  const projected = new Map(copies);
  const buys = shop.map((unit) => {
    const owned = projected.get(unit.unit_id) ?? 0;
    const upgrade = owned % 3 === 2 || (
      owned === (copies.get(unit.unit_id) ?? 0) && !!(unit.will_combine_two_stars || unit.will_combine_three_stars)
    );
    const target = targets.get(unit.unit_id);
    if (target !== undefined) {
      if (owned >= target) return { unit, score: 0, reason: 'Target copies reached' };
      projected.set(unit.unit_id, owned + 1);
      return { unit, score: upgrade ? 100 : owned === 0 ? 90 : 80, reason: upgrade ? 'Immediate upgrade' : `${owned}/${target} useful copies` };
    }
    if (owned >= 9) return { unit, score: 0, reason: 'Already 3-star' };
    const transition = transitions.get(unit.unit_id);
    if (transition) {
      if (owned >= 3) return { unit, score: 0, reason: 'Temporary hero already at least 2-star' };
      projected.set(unit.unit_id, owned + 1);
      return { unit, score: upgrade ? Math.max(90, transition.score) : transition.score, reason: upgrade ? 'Immediate temporary 2-star upgrade' : transition.reason };
    }
    if (flexible.has(unit.unit_id)) return { unit, score: 55, reason: 'Flexible alternative' };
    if (nowIds.has(unit.unit_id)) return { unit, score: 40, reason: 'Temporary board improvement' };
    return { unit, score: 0, reason: 'Outside the build' };
  });
  const sells = units.map((unit) => {
    if (targets.has(unit.unit_id)) return { unit, score: 0, reason: 'Target build hero' };
    if (flexible.has(unit.unit_id)) return { unit, score: 20, reason: 'Flexible alternative' };
    if (nowIds.has(unit.unit_id)) return { unit, score: 30, reason: 'Useful on the current board' };
    if (transitions.has(unit.unit_id) && unit.position.y >= 0) return { unit, score: 40, reason: 'Temporary board hero; replace when ready' };
    if (transitions.has(unit.unit_id)) return { unit, score: 60, reason: 'Temporary reserve; sell when a replacement is ready' };
    return { unit, score: unit.position.y >= 0 ? 60 : 85, reason: unit.position.y >= 0 ? 'Replace when a stronger board is available' : 'Not needed for the build or current board' };
  });
  return { buys, sells };
}
