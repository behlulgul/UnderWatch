import type { GameItem } from './items';
import type { HeroProfile } from './profiles';
import { phaseFit, type EnemyInfo, type GameContext } from './scoring';
import { counterScore, type CounterMatch, type ItemStatCategory, type ThreatUnit } from './team';

export interface EnemyReport {
  enemy: EnemyInfo;
  mainDamage: string;
  coreHeroes: ThreatUnit[];
  counters: { hero: HeroProfile; match: CounterMatch; total: number }[];
  items: GameItem[];
  positioning: string[];
}

const describeDamage = (attack: number, spell: number): string => {
  if (attack >= 0.65) return `Mostly attacks (${Math.round(attack * 100)}%)`;
  if (spell >= 0.65) return `Mostly spells (${Math.round(spell * 100)}%)`;
  return `Mixed (${Math.round(attack * 100)}% attacks / ${Math.round(spell * 100)}% spells)`;
};

/** Threats, weaknesses and counters for one opponent. */
export const analyzeEnemy = (enemy: EnemyInfo, ctx: GameContext): EnemyReport => {
  const a = enemy.analysis;
  const counters = ctx.allProfiles
    .map((hero) => {
      const match = counterScore(hero, a);
      const pool = ctx.poolCounts.get(hero.id);
      const available = !pool || pool.remaining > 0;
      // Prefer counters you can realistically find at your level.
      const total = available ? Math.round((match.score * 0.75 + phaseFit(hero.tier, ctx.level) * 0.25) * 100) : 0;
      return { hero, match, total };
    })
    .filter((c) => c.match.reasons.length > 0 && c.total > 0)
    .sort((x, y) => y.total - x.total)
    .slice(0, 5);

  const wanted = new Map<ItemStatCategory, number>();
  for (const t of a.threats) for (const s of t.itemStats ?? []) wanted.set(s, (wanted.get(s) ?? 0) + t.weight);
  const relevance = (i: GameItem) => Math.max(0, ...[...i.stats].map((stat) => wanted.get(stat) ?? 0));
  const items = ctx.items
    .filter((i) => i.kind === 'defensive' || i.kind === 'support')
    .filter((i) => relevance(i) > 0)
    .sort((x, y) => relevance(y) - relevance(x) || x.tier - y.tier)
    .slice(0, 5);

  const positioning = [...new Set(a.threats.map((t) => t.positioning).filter((p): p is string => !!p))];

  return {
    enemy,
    mainDamage: describeDamage(a.attackShare, a.spellShare),
    coreHeroes: a.units.slice(0, 3),
    counters,
    items,
    positioning,
  };
};
