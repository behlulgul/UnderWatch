import type { GameItem } from './items';
import { unitPower, type HeroProfile } from './profiles';
import { phaseFit, type EnemyInfo, type GameContext } from './scoring';
import { counterScore, type CounterMatch, type ItemStatCategory, type ThreatUnit } from './team';
import { MAX_ADVICE_AGE_MS } from './advisorContext';
import type { Build } from '@/types';

export interface EnemyReport {
  enemy: EnemyInfo;
  mainDamage: string;
  coreHeroes: ThreatUnit[];
  counters: { hero: HeroProfile; match: CounterMatch; total: number }[];
  items: GameItem[];
  positioning: string[];
  danger: number | null;
  matchedBuild: string | null;
  contested: { name: string; copies: number }[];
  observedItems: GameItem[];
  dataStatus: 'known' | 'partial' | 'unknown';
}

const describeDamage = (attack: number, spell: number): string => {
  if (attack >= 0.65) return `Mostly attacks (${Math.round(attack * 100)}%)`;
  if (spell >= 0.65) return `Mostly spells (${Math.round(spell * 100)}%)`;
  return `Mixed (${Math.round(attack * 100)}% attacks / ${Math.round(spell * 100)}% spells)`;
};

/** Threats, weaknesses and counters for one opponent. */
export const analyzeEnemy = (enemy: EnemyInfo, ctx: GameContext, builds: Build[] = []): EnemyReport => {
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
  const ownIds = new Set((ctx.player?.units ?? []).map((unit) => unit.unit_id));
  const raw = ctx.players?.find((player) => player.player_slot === enemy.playerSlot);
  const contested = [...new Set((raw?.units ?? []).map((unit) => unit.unit_id))].filter((id) => ownIds.has(id))
    .map((id) => ({
      name: ctx.profiles.get(id)?.name ?? `#${id}`,
      copies: (raw?.units ?? []).filter((unit) => unit.unit_id === id).reduce((sum, unit) => sum + 3 ** (unit.rank - 1), 0),
    }));
  const ids = new Set(a.units.map((unit) => unit.profile.id));
  const matched = builds.map((build) => ({
    build, overlap: new Set(build.units.filter((unit) => ids.has(unit.unit_id)).map((unit) => unit.unit_id)).size,
  })).sort((x, y) => y.overlap - x.overlap)[0];
  const own = (ctx.player?.units ?? []).filter((unit) => unit.position.y >= 0)
    .flatMap((unit) => { const hero = ctx.profiles.get(unit.unit_id); return hero ? [{ hero, rank: unit.rank }] : []; });
  const ownPower = own.reduce((sum, unit) => sum + unitPower(unit.hero, unit.rank), 0);
  const enemyPower = a.units.reduce((sum, unit) => sum + unit.power, 0);
  const relativePower = enemyPower / Math.max(1, ownPower + enemyPower);
  const capturedAt = ctx.analysis?.generatedAt ?? Date.now();
  const stamp = enemy.timestamp ? Date.parse(enemy.timestamp) : Number.NaN;
  const dataStatus = !a.units.length ? 'unknown' : !Number.isFinite(stamp) || capturedAt - stamp > MAX_ADVICE_AGE_MS || stamp - capturedAt > 5_000 ? 'partial' : 'known';

  return {
    enemy,
    mainDamage: describeDamage(a.attackShare, a.spellShare),
    coreHeroes: a.units.slice(0, 3),
    counters,
    items,
    positioning,
    danger: own.length && dataStatus === 'known' ? Math.round(100 * (0.6 * relativePower +
      0.4 * (1 - own.reduce((sum, unit) => sum + counterScore(unit.hero, a).score, 0) / own.length))) : null,
    matchedBuild: matched && matched.overlap >= 2 ? `${matched.build.name} (${matched.overlap} visible heroes overlap; estimate)` : null,
    contested,
    observedItems: enemy.heldItems ?? [],
    dataStatus,
  };
};
