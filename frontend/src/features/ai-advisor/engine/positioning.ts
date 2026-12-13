import type { HeroProfile } from './profiles';
import type { TeamAnalysis, ThreatUnit } from './team';

export type FormationRole = 'Tank' | 'Melee damage' | 'Support' | 'Ranged damage' | 'Underlord' | 'Barricade' | 'Target Dummy';

export const POSITIONING_CONTRAPTIONS: Record<number, { name: string; role: 'Barricade' | 'Target Dummy' }> = {
  117: { name: 'Target Dummy', role: 'Target Dummy' },
  143: { name: 'Barricade', role: 'Barricade' },
};

export const isPositioningContraption = (unitId: number): boolean =>
  Object.hasOwn(POSITIONING_CONTRAPTIONS, unitId);

export interface Placement {
  unitId: number;
  rank: number;
  name: string;
  role: FormationRole;
  /** Board coordinates: x 0-7 (left to right), y 0-3 (3 = front row, closest to the enemy). */
  x: number;
  y: number;
}

export interface Formation {
  placements: Placement[];
  notes: string[];
}

const CENTER_OUT = [3, 4, 2, 5, 1, 6, 0, 7];
const SPREAD_COLS = [[1, 3, 5, 7, 0, 2, 4, 6], [2, 4, 6, 0, 3, 5, 1, 7]];

export const roleOf = (p: HeroProfile): FormationRole => {
  if (p.melee) return p.traits.has('tank') || p.traits.has('armored') || p.ehp >= 1500 ? 'Tank' : 'Melee damage';
  if (p.traits.has('healer') || (p.traits.has('buffer') && !p.traits.has('attacker'))) return 'Support';
  return 'Ranged damage';
};

/**
 * Recommend a formation for a team. Base layout: tanks front and centre, melee damage behind or
 * beside them, supports in the middle, ranged damage at the back. Adjusted for enemy threats.
 */
export const recommendFormation = (
  team: ThreatUnit[],
  enemies: TeamAnalysis[] = [],
  contraptions: { unitId: number; rank: number }[] = [],
): Formation => {
  const threatIds = new Set(enemies.flatMap((e) => e.threats.map((t) => t.id)));
  const spread = threatIds.has('aoe') || threatIds.has('spell');
  const diveThreat = threatIds.has('backline');
  const notes: string[] = [];

  const units = [...team].sort((a, b) => b.power - a.power);
  const byRole = (role: FormationRole) => units.filter((u) => roleOf(u.profile) === role);
  // Rows from front (y=3) to back (y=0).
  const rows: { y: number; units: ThreatUnit[] }[] = [];
  const tanks = byRole('Tank');
  const melee = byRole('Melee damage');
  const support = byRole('Support');
  const ranged = byRole('Ranged damage');

  const placements: Placement[] = [];
  const taken = new Set<string>();
  const place = (u: ThreatUnit, preferredY: number, rowIndex: number) => {
    const order = spread ? (SPREAD_COLS[rowIndex % 2] ?? CENTER_OUT) : CENTER_OUT;
    for (let dy = 0; dy < 4; dy++) {
      for (const y of [preferredY - dy, preferredY + dy]) {
        if (y < 0 || y > 3) continue;
        const x = order.find((col) => !taken.has(`${col},${y}`));
        if (x !== undefined) {
          taken.add(`${x},${y}`);
          placements.push({ unitId: u.profile.id, rank: u.rank, name: u.profile.name, role: roleOf(u.profile), x, y });
          return;
        }
      }
    }
  };
  const placeContraption = (unit: { unitId: number; rank: number }) => {
    const details = POSITIONING_CONTRAPTIONS[unit.unitId];
    if (!details) return;
    for (const y of [3, 2, 1, 0]) {
      const x = CENTER_OUT.find((col) => !taken.has(`${col},${y}`));
      if (x === undefined) continue;
      taken.add(`${x},${y}`);
      placements.push({ unitId: unit.unitId, rank: unit.rank, name: details.name, role: details.role, x, y });
      return;
    }
  };
  [...contraptions]
    .filter((u) => isPositioningContraption(u.unitId))
    .sort((a, b) => Number(a.unitId !== 143) - Number(b.unitId !== 143))
    .forEach(placeContraption);
  if (contraptions.some((u) => u.unitId === 143)) {
    notes.push('Barricades are placed on the front line to protect the heroes behind them.');
  }
  if (contraptions.some((u) => u.unitId === 117)) {
    notes.push('Target Dummy is placed on the front line to draw enemy attacks away from your heroes.');
  }

  rows.push({ y: 3, units: [...tanks, ...melee].slice(0, 8) });
  const frontOverflow = [...tanks, ...melee].slice(8);
  rows.push({ y: 2, units: [...frontOverflow, ...(diveThreat ? [] : support)] });
  if (diveThreat) {
    // Keep valuable ranged units out of the last row and corners, with supports around them.
    rows.push({ y: 1, units: [...ranged, ...support] });
    notes.push('Enemy can reach your back line: carries are moved forward to row 3 and kept in the centre.');
  } else {
    rows.push({ y: 0, units: ranged });
  }

  rows.forEach((row, i) => row.units.forEach((u) => place(u, row.y, i)));

  if (spread && !enemies.some((e) => e.threats.some((t) => t.positioning))) {
    notes.push('Enemy deals heavy area/spell damage: units are spaced out to avoid clusters.');
  }
  if (tanks.length === 0 && units.length >= 3) notes.push('No tanky unit - your melee heroes will have to hold the front.');
  if (ranged.length > 0 && tanks.length + melee.length < 2) notes.push('Few melee units: ranged heroes will be exposed - consider adding frontline.');
  for (const e of enemies) {
    for (const t of e.threats) if (t.positioning && !notes.includes(t.positioning)) notes.push(t.positioning);
  }
  return { placements, notes };
};

/** A unit currently on the board. `key` tells apart two copies of the same hero. */
export interface BoardUnit {
  key: string;
  unitId: number;
  rank: number;
  x: number;
  y: number;
}

export interface MoveStep {
  key: string;
  unitId: number;
  name: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** Unit that is in the target cell - the game swaps the two when you drop onto it. */
  swapWith?: string;
}

export interface MovePlan {
  /** Target cell for every unit on the board. */
  targets: (Placement & { key: string })[];
  steps: MoveStep[];
  inPlace: number;
  total: number;
  mirrored: boolean;
}

const mirror = (placements: Placement[]): Placement[] => placements.map((p) => ({ ...p, x: 7 - p.x }));

const assign = (current: BoardUnit[], placements: Placement[]) => {
  const free = [...current];
  const targets: (Placement & { key: string })[] = [];
  let cost = 0;
  for (const p of placements) {
    // Same hero, preferring the same star level and the closest copy.
    let bestIdx = -1;
    let bestScore = Infinity;
    free.forEach((u, i) => {
      if (u.unitId !== p.unitId) return;
      const score = (u.rank === p.rank ? 0 : 100) + Math.abs(u.x - p.x) + Math.abs(u.y - p.y);
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    });
    if (bestIdx < 0) continue;
    const [u] = free.splice(bestIdx, 1);
    if (!u) continue;
    targets.push({ ...p, key: u.key, rank: u.rank });
    if (u.x !== p.x || u.y !== p.y) cost += 10 + Math.abs(u.x - p.x) + Math.abs(u.y - p.y);
  }
  return { targets, cost };
};

/** Turn a recommended formation into drag-and-drop steps from the current board. */
export const planMoves = (current: BoardUnit[], formation: Formation, orientation: 'auto' | 'normal' | 'mirrored' = 'auto'): MovePlan => {
  const normal = assign(current, formation.placements);
  const flipped = assign(current, mirror(formation.placements));
  const mirrored = orientation === 'mirrored' || (orientation === 'auto' && flipped.cost < normal.cost);
  const { targets } = mirrored ? flipped : normal;

  // Simulate the moves: dropping onto an occupied cell swaps the two units, like in the game.
  const pos = new Map(current.map((u) => [u.key, { x: u.x, y: u.y }]));
  const names = new Map(targets.map((t) => [t.key, t.name]));
  const at = (x: number, y: number) => [...pos.entries()].find(([, p]) => p.x === x && p.y === y)?.[0];
  const steps: MoveStep[] = [];
  for (const t of targets) {
    const from = pos.get(t.key);
    if (!from || (from.x === t.x && from.y === t.y)) continue;
    const occupant = at(t.x, t.y);
    steps.push({
      key: t.key,
      unitId: t.unitId,
      name: t.name,
      from: { ...from },
      to: { x: t.x, y: t.y },
      swapWith: occupant ? (names.get(occupant) ?? 'another unit') : undefined,
    });
    if (occupant) pos.set(occupant, { ...from });
    pos.set(t.key, { x: t.x, y: t.y });
  }
  const inPlace = targets.filter((t) => {
    const u = current.find((c) => c.key === t.key);
    return u && u.x === t.x && u.y === t.y;
  }).length;
  return { targets, steps, inPlace, total: targets.length, mirrored };
};
