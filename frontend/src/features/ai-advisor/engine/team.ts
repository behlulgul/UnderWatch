/**
 * Team analysis and counter rules. The rules are general Underlords mechanics applied to the
 * data-derived traits; they are heuristics, so results are labelled as estimates in the UI.
 */
import { allianceStatuses, type AllianceStatus } from './alliances';
import { unitPower, type HeroProfile, type Trait } from './profiles';

export interface TeamUnit {
  unitId: number;
  rank: number;
}

export interface ThreatUnit {
  profile: HeroProfile;
  rank: number;
  power: number;
}

export interface TeamAnalysis {
  units: ThreatUnit[];
  alliances: AllianceStatus[];
  activeAlliances: AllianceStatus[];
  nearAlliances: AllianceStatus[];
  traitCounts: Map<Trait, number>;
  /** Share (0..1) of the team's power coming from attack-based heroes vs spell-based heroes. */
  attackShare: number;
  spellShare: number;
  /** Counter rules this team triggers (its main threats). */
  threats: CounterRule[];
  strengths: string[];
  weaknesses: string[];
}

export const resolveUnits = (units: TeamUnit[], profiles: Map<number, HeroProfile>): ThreatUnit[] =>
  units
    .map((u) => {
      const profile = profiles.get(u.unitId);
      return profile ? { profile, rank: u.rank, power: unitPower(profile, u.rank) } : null;
    })
    .filter((u): u is ThreatUnit => u !== null)
    .sort((a, b) => b.power - a.power);

export interface CounterRule {
  id: string;
  /** What makes the enemy dangerous, shown as a threat. */
  threat: string;
  /** Whether a team shows this threat. */
  applies: (t: TeamAnalysis) => boolean;
  /** Hero traits that answer the threat. */
  answers: Trait[];
  /** Why those traits help. */
  why: string;
  weight: number;
  positioning?: string;
  /** Item stat categories that help against the threat. */
  itemStats?: ItemStatCategory[];
}

export type ItemStatCategory = 'armor' | 'magicResist' | 'health' | 'heal';

const count = (t: TeamAnalysis, trait: Trait) => t.traitCounts.get(trait) ?? 0;
const carry = (t: TeamAnalysis) => t.units.find((u) => u.rank >= 3 || (u.profile.tier >= 4 && u.rank >= 2));

export const COUNTER_RULES: CounterRule[] = [
  {
    id: 'spell',
    threat: 'Most damage comes from spells',
    applies: (t) => t.units.length >= 3 && t.spellShare >= 0.55,
    answers: ['silence', 'manaBurn', 'magicResistant'],
    why: 'silences and mana burn delay their spells, magic resistance reduces the damage',
    weight: 1,
    positioning: 'Spread your units so area spells hit fewer of them.',
    itemStats: ['magicResist'],
  },
  {
    id: 'attack',
    threat: 'Most damage comes from attacks',
    applies: (t) => t.units.length >= 3 && t.attackShare >= 0.6,
    answers: ['armored', 'hardStun', 'tank'],
    why: 'armor cuts physical damage and stuns stop attackers from hitting',
    weight: 1,
    itemStats: ['armor'],
  },
  {
    id: 'backline',
    threat: 'Can reach your backline',
    applies: (t) => count(t, 'backlineAccess') >= 2 || t.activeAlliances.some((a) => a.keyword === 15),
    answers: ['hardStun', 'tank', 'aoe'],
    why: 'durable units with stuns or area damage punish heroes that jump into your back line',
    weight: 1,
    positioning: 'Keep your carries away from the back corners and surround them with durable units.',
  },
  {
    id: 'healing',
    threat: 'Sustains with healing',
    applies: (t) => count(t, 'healer') >= 2,
    answers: ['singleTarget', 'silence', 'manaBurn'],
    why: 'burst damage kills before heals land, silences and mana burn stop the heals',
    weight: 0.8,
  },
  {
    id: 'summons',
    threat: 'Floods the board with summons',
    applies: (t) => count(t, 'summoner') >= 2,
    answers: ['aoe'],
    why: 'area damage clears many summoned units at once',
    weight: 0.8,
  },
  {
    id: 'aoe',
    threat: 'Heavy area damage',
    applies: (t) => count(t, 'aoe') >= 3,
    answers: ['healer', 'tank'],
    why: 'healing and durable units survive repeated area damage',
    weight: 0.8,
    positioning: 'Avoid tight clusters - leave gaps between your units.',
    itemStats: ['health', 'heal'],
  },
  {
    id: 'carry',
    threat: 'Relies on a strong carry',
    applies: (t) => carry(t) !== undefined,
    answers: ['hardStun', 'silence', 'displacement', 'singleTarget'],
    why: 'stuns, silences and hooks lock down a single carry, burst damage removes it',
    weight: 0.9,
  },
  {
    id: 'tanky',
    threat: 'Very durable frontline',
    applies: (t) => count(t, 'tank') >= 3,
    answers: ['armorReduction', 'scaling', 'singleTarget'],
    why: 'armor reduction and ramping or single-target damage break through tanks',
    weight: 0.7,
  },
  {
    id: 'cc',
    threat: 'Lots of crowd control',
    applies: (t) => count(t, 'cc') >= 3,
    answers: ['magicResistant', 'tank', 'healer'],
    why: 'durable units and sustain outlast stuns; magic immunity ignores many disables',
    weight: 0.7,
  },
];

export const analyzeTeam = (units: TeamUnit[], profiles: Map<number, HeroProfile>): TeamAnalysis => {
  const resolved = resolveUnits(units, profiles);
  const alliances = allianceStatuses(resolved.map((u) => u.profile.id), profiles);
  const traitCounts = new Map<Trait, number>();
  const seen = new Set<number>();
  let attack = 0;
  let spell = 0;
  for (const u of resolved) {
    if (!seen.has(u.profile.id)) {
      seen.add(u.profile.id);
      for (const t of u.profile.traits) traitCounts.set(t, (traitCounts.get(t) ?? 0) + 1);
    }
    const isSpell = u.profile.traits.has('spellcaster');
    const isAttack = u.profile.traits.has('attacker');
    if (isSpell && isAttack) {
      attack += u.power / 2;
      spell += u.power / 2;
    } else if (isSpell) spell += u.power;
    else attack += u.power;
  }
  const total = attack + spell || 1;

  const analysis: TeamAnalysis = {
    units: resolved,
    alliances,
    activeAlliances: alliances.filter((a) => a.level > 0),
    nearAlliances: alliances.filter((a) => a.missing === 1 && a.count >= 2),
    traitCounts,
    attackShare: attack / total,
    spellShare: spell / total,
    threats: [],
    strengths: [],
    weaknesses: [],
  };
  analysis.threats = COUNTER_RULES.filter((r) => r.applies(analysis));

  const size = seen.size;
  const c = (t: Trait) => traitCounts.get(t) ?? 0;
  if (size >= 4) {
    if (c('frontline') < 2) analysis.weaknesses.push('Thin frontline - your back line will be reached quickly.');
    if (c('cc') === 0) analysis.weaknesses.push('No crowd control to interrupt enemy carries.');
    if (c('healer') === 0 && size >= 6) analysis.weaknesses.push('No healing - long fights favor the enemy.');
    if (c('aoe') === 0) analysis.weaknesses.push('No area damage - summons and wide boards are hard to clear.');
    if (analysis.attackShare >= 0.8) analysis.weaknesses.push('Almost all damage is from attacks - armor and evasion items hurt it.');
    if (analysis.spellShare >= 0.7) analysis.weaknesses.push('Relies on spells - silences, mana burn and magic resistance hurt it.');
    if (c('backline') >= size - 1) analysis.weaknesses.push('Mostly ranged units - very vulnerable once the front falls.');
  }
  for (const a of analysis.activeAlliances.filter((x) => x.level >= 2)) {
    analysis.strengths.push(`${a.name} level ${a.level} active`);
  }
  if (c('cc') >= 2) analysis.strengths.push(`${c('cc')} heroes with crowd control`);
  if (c('healer') >= 2) analysis.strengths.push('Strong sustain from healers');
  if (c('aoe') >= 3) analysis.strengths.push('Lots of area damage');
  if (c('tank') >= 3) analysis.strengths.push('Durable frontline');
  if (c('backlineAccess') >= 2) analysis.strengths.push('Can dive the enemy back line');
  return analysis;
};

export interface CounterMatch {
  score: number; // 0..1
  reasons: string[];
  confidence: 'High' | 'Medium' | 'Low';
}

/** How well a hero answers the threats of an enemy team. */
export const counterScore = (hero: HeroProfile, enemy: TeamAnalysis): CounterMatch => {
  if (enemy.threats.length === 0) return { score: 0.5, reasons: [], confidence: 'Low' };
  let total = 0;
  let matched = 0;
  const reasons: string[] = [];
  for (const rule of enemy.threats) {
    total += rule.weight;
    const answers = rule.answers.filter((t) => hero.traits.has(t));
    if (answers.length) {
      matched += rule.weight;
      reasons.push(`${rule.threat.toLowerCase()} → ${rule.why}`);
    }
  }
  const score = total ? matched / total : 0.5;
  const confidence = reasons.length >= 2 ? 'High' : reasons.length === 1 ? 'Medium' : 'Low';
  return { score, reasons, confidence };
};
