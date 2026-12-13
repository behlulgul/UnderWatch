import type { Build, ShopUnit, Unit } from '@/types';
import { shopOdds, type PoolCount } from '@/utils/poolCalculator';
import { allianceGain } from '../engine/alliances';
import type { HeroProfile } from '../engine/profiles';
import { targetTeam, type TransitionScore } from './buildDecisions';

export interface TransitionAdvice extends TransitionScore {
  hero: HeroProfile;
}

export function recommendTransitions(
  build: Build,
  units: Unit[],
  shop: ShopUnit[],
  profiles: Map<number, HeroProfile>,
  pool: Map<number, PoolCount>,
  level: number,
  boardLimit: number,
): TransitionAdvice[] {
  const targets = targetTeam(build, new Set(profiles.keys()));
  const owned = new Map<number, number>();
  for (const unit of units) {
    owned.set(unit.unit_id, (owned.get(unit.unit_id) ?? 0) + 3 ** (Math.max(1, Math.min(3, unit.rank)) - 1));
  }
  if (!targets.length || targets.every(id => owned.has(id))) return [];

  const targetSet = new Set(targets);
  const targetKeywords = new Set(targets.flatMap(id => profiles.get(id)?.keywords ?? []));
  const board = [...new Set(units.filter(u => u.position.y >= 0 && profiles.has(u.unit_id)).map(u => u.unit_id))];
  const boardSet = new Set(board);
  const shopIds = new Set(shop.map(u => u.unit_id));
  const canHoldFront = (hero: HeroProfile) => hero.melee && !hero.traits.has('backlineAccess');
  const frontline = board.filter(id => {
    const hero = profiles.get(id);
    return hero && canHoldFront(hero);
  }).length;
  const needFrontline = frontline < Math.max(1, Math.ceil(Math.min(boardLimit, board.length + 1) / 2));
  const odds = shopOdds[String(Math.max(1, Math.min(10, Math.floor(level)))) as keyof typeof shopOdds];

  return [...profiles.values()].flatMap(hero => {
    if (targetSet.has(hero.id) || hero.tier < 1 || hero.tier > 3 || hero.cost <= 0) return [];
    const copies = owned.get(hero.id) ?? 0;
    const visible = shopIds.has(hero.id);
    const tierOdds = odds?.[`tier${hero.tier}` as keyof typeof odds] ?? 0;
    if (!copies && !visible && (tierOdds <= 0 || (pool.get(hero.id)?.remaining ?? 0) <= 0)) return [];

    const teams = boardSet.has(hero.id) || board.length < boardLimit
      ? [board]
      : board.map(id => board.filter(other => other !== id));
    const gain = teams.map(team => allianceGain(hero, team, profiles))
      .sort((a, b) => b.value - a.value)[0];
    const sharesTarget = hero.keywords.some(keyword => targetKeywords.has(keyword));
    const helpsFront = canHoldFront(hero) && needFrontline;
    const upgradeProgress = copies >= 3 ? 12 : copies === 2 ? 10 : copies === 1 ? 4 : 0;
    const score = Math.max(0, Math.min(100, Math.round(
      42 + Math.min(12, hero.ehp / 200) + Math.min(8, (hero.dps[0] ?? 0) / 12) +
      (gain?.value ?? 0) * 14 + (sharesTarget ? 8 : 0) + (helpsFront ? 10 : 0) + upgradeProgress
    )));
    const reasons = [
      helpsFront ? 'Adds needed frontline' : '',
      gain?.reasons[0] ?? '',
      sharesTarget ? 'Shares a target-build alliance' : '',
      copies >= 3 ? 'Already upgraded' : copies === 2 ? 'One copy from 2-star' : copies === 1 ? 'Progress toward 2-star' : '',
    ].filter(Boolean);
    return [{ hero, score, reason: reasons.join(' · ') || 'Temporary board strength' }];
  }).sort((a, b) => b.score - a.score || a.hero.id - b.hero.id);
}
