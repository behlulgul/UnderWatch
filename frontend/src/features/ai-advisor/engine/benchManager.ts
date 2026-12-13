import type { Build, PlayerState } from '@/types';
import { buildTargetCopies } from '../utils/buildDecisions';
import type { ThreeStarAdvice } from '../utils/threeStarAdvice';
import { ownedCopies } from './buildPlanning';
import { unitPower, type HeroProfile } from './profiles';

export function manageBench(
  player: PlayerState, build: Build | null, profiles: Map<number, HeroProfile>,
  threeStars: ThreeStarAdvice[] = [], pins: Set<number> = new Set(),
) {
  const units = (player.units ?? []).filter((unit) => profiles.has(unit.unit_id));
  const copies = ownedCopies(player);
  const targets = build ? buildTargetCopies(build, player.level) : new Map<number, number>();
  const flexible = new Set(build?.flexibleHeroes ?? []);
  const board = units.filter((unit) => unit.position.y >= 0);
  const boardIds = new Set(board.map((unit) => unit.unit_id));
  const investments = new Set(threeStars.filter((entry) => entry.priority === 1 || entry.priority === 2).map((entry) => entry.unitId));
  const weakest = Math.min(...board.map((unit) => unitPower(profiles.get(unit.unit_id)!, unit.rank)), Infinity);
  const released = new Map<number, number>();
  return units.filter((unit) => unit.position.y < 0).sort((a, b) => a.rank - b.rank || a.entindex - b.entindex).map((unit) => {
    const count = (copies.get(unit.unit_id) ?? 0) - (released.get(unit.unit_id) ?? 0);
    const target = targets.get(unit.unit_id) ?? (boardIds.has(unit.unit_id) ? 3 : 0);
    const amount = 3 ** (unit.rank - 1);
    const needed = count - amount < target;
    const hero = profiles.get(unit.unit_id)!;
    let status: 'keep' | 'upgrade' | 'temporary' | 'sell';
    let reason: string;
    if (pins.has(unit.unit_id) || investments.has(unit.unit_id) || needed) {
      status = 'keep'; reason = 'Protected by the current board, selected build, investment target or pin.';
    } else if (count === 2 || count === 8) {
      status = 'upgrade'; reason = 'One copy from an upgrade; selling would break that progress.';
    } else if (flexible.has(unit.unit_id) || unitPower(hero, unit.rank) >= weakest) {
      status = 'temporary'; reason = 'A useful reserve or flexible replacement; keep until the board is settled.';
    } else {
      status = 'sell'; reason = target > 0 ? 'Surplus copies beyond the current star target.' : 'Outside protected targets and weaker than the current frontline estimate.';
      released.set(unit.unit_id, (released.get(unit.unit_id) ?? 0) + amount);
    }
    return {
      unit, hero, status, reason,
      gold: Number.isFinite(unit.gold_value) && unit.gold_value! >= 0 ? unit.gold_value! : null,
    };
  });
}
