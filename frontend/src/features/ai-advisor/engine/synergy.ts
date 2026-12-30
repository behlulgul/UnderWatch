import { allianceName } from './alliances';
import type { HeroProfile, Trait } from './profiles';

export interface PairSynergy {
  score: number; // 0..1
  reasons: string[];
}

const has = (p: HeroProfile, t: Trait) => p.traits.has(t);

/** Complementary mechanics between two heroes (order independent). Shared alliances count too. */
const COMPLEMENTS: { test: (a: HeroProfile, b: HeroProfile) => boolean; value: number; reason: (a: HeroProfile, b: HeroProfile) => string }[] = [
  {
    test: (a, b) => has(a, 'tank') && has(b, 'backline') && (has(b, 'attacker') || has(b, 'spellcaster')),
    value: 0.2,
    reason: (a, b) => `${a.name} holds the front while ${b.name} deals damage from range`,
  },
  {
    test: (a, b) => has(a, 'healer') && (has(b, 'tank') || has(b, 'frontline')),
    value: 0.15,
    reason: (a, b) => `${a.name}'s healing keeps ${b.name} alive longer`,
  },
  {
    test: (a, b) => has(a, 'cc') && has(b, 'aoe'),
    value: 0.15,
    reason: (a, b) => `${a.name}'s crowd control holds enemies inside ${b.name}'s area damage`,
  },
  {
    test: (a, b) => has(a, 'buffer') && has(b, 'attacker'),
    value: 0.15,
    reason: (a, b) => `${a.name}'s buff boosts ${b.name}'s attacks`,
  },
  {
    test: (a, b) => has(a, 'armorReduction') && has(b, 'attacker') && !has(b, 'armorReduction'),
    value: 0.15,
    reason: (a, b) => `${a.name}'s armor reduction amplifies ${b.name}'s physical damage`,
  },
  {
    test: (a, b) => has(a, 'hardStun') && has(b, 'singleTarget'),
    value: 0.1,
    reason: (a, b) => `${a.name}'s stun sets up ${b.name}'s burst on one target`,
  },
];

// Pair results depend only on the two immutable profiles, and advisor scoring asks for the same pairs constantly.
const pairCache = new WeakMap<HeroProfile, WeakMap<HeroProfile, PairSynergy>>();

export const pairSynergy = (a: HeroProfile, b: HeroProfile): PairSynergy => {
  let row = pairCache.get(a);
  if (!row) pairCache.set(a, (row = new WeakMap()));
  let result = row.get(b);
  if (!result) row.set(b, (result = computePairSynergy(a, b)));
  return result;
};

const computePairSynergy = (a: HeroProfile, b: HeroProfile): PairSynergy => {
  if (a.id === b.id) return { score: 0, reasons: [] };
  let score = 0;
  const reasons: string[] = [];
  const shared = a.keywords.filter((k) => b.keywords.includes(k));
  if (shared.length) {
    score += Math.min(0.5, 0.3 * shared.length);
    reasons.push(`Shared alliance: ${shared.map(allianceName).join(', ')}`);
  }
  for (const c of COMPLEMENTS) {
    if (c.test(a, b)) {
      score += c.value;
      reasons.push(c.reason(a, b));
    } else if (c.test(b, a)) {
      score += c.value;
      reasons.push(c.reason(b, a));
    }
  }
  return { score: Math.min(1, score), reasons };
};

/** Average of a hero's best pair synergies with a team (top 3), plus the reasons behind them. */
export const teamSynergy = (hero: HeroProfile, team: HeroProfile[]): PairSynergy => {
  const pairs = team
    .filter((t) => t.id !== hero.id)
    .map((t) => pairSynergy(hero, t))
    .sort((x, y) => y.score - x.score)
    .slice(0, 3);
  if (pairs.length === 0) return { score: 0.5, reasons: [] };
  const score = pairs.reduce((s, p) => s + p.score, 0) / pairs.length;
  return { score, reasons: [...new Set(pairs.flatMap((p) => p.reasons))].slice(0, 3) };
};

/** Best partners for a hero among a candidate pool. */
export const bestPartners = (hero: HeroProfile, pool: HeroProfile[], limit = 10) =>
  pool
    .filter((p) => p.id !== hero.id)
    .map((p) => ({ hero: p, ...pairSynergy(hero, p) }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || a.hero.tier - b.hero.tier)
    .slice(0, limit);
