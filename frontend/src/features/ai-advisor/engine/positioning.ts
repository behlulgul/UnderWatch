import type { HeroProfile } from './profiles';
import type { TeamAnalysis, ThreatUnit } from './team';

export type FormationRole = 'Tank' | 'Melee damage' | 'Support' | 'Ranged damage';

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
export const recommendFormation = (team: ThreatUnit[], enemies: TeamAnalysis[] = []): Formation => {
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
