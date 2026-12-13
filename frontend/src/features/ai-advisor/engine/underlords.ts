/**
 * Underlord advisor. Abilities come from abilities.json (set_balance): only abilities that are not
 * `disabled` in this game version are considered - in the shipped data all ultimates are disabled.
 * Effects below paraphrase the official ability descriptions (dac_abilities_english.json); talent
 * effects are not in the game data and are not used.
 */
import { UNDERLORDS } from '@/types';
import { recommendFormation, roleOf, type Formation, type Placement } from './positioning';
import type { HeroProfile } from './profiles';
import { analyzeTeam, type TeamAnalysis, type TeamUnit } from './team';

export type UnderlordName = (typeof UNDERLORDS)[number];

/** underlord_id in abilities.json; the board unit id is 1000 + this id. */
export const UNDERLORD_IDS: Record<UnderlordName, number> = { Anessix: 1, Jull: 2, Enno: 3, Hobgen: 4 };
export const underlordUnitId = (name: UnderlordName) => 1000 + UNDERLORD_IDS[name];
export const underlordNameByUnitId = (unitId: number): UnderlordName | null =>
  (Object.keys(UNDERLORD_IDS) as UnderlordName[]).find((n) => underlordUnitId(n) === unitId) ?? null;

export interface UnderlordAbility {
  key: string;
  name: string;
  description: string;
  ultimate: boolean;
  disabled: boolean;
  damageType: string | null;
  talents: string[];
}

export interface UnderlordInfo {
  name: UnderlordName;
  unitId: number;
  abilities: UnderlordAbility[];
}

type AbilityRecord = Record<string, unknown>;

/** Read the underlords' abilities for this game version. */
export const getUnderlords = (
  abilitiesData: { set_balance?: Record<string, AbilityRecord>; set_base?: Record<string, AbilityRecord> } | null,
  describe: (key: string) => { name: string; description: string }
): UnderlordInfo[] => {
  const set = abilitiesData?.set_balance ?? abilitiesData?.set_base;
  if (!set) return [];
  return UNDERLORDS.map((name) => {
    const id = UNDERLORD_IDS[name];
    const abilities = Object.entries(set)
      .filter(([key, a]) => a.underlord_id === id && !key.includes('companion'))
      .map(([key, a]) => {
        const text = describe(key);
        return {
          key,
          name: text.name,
          description: text.description,
          ultimate: !!a.ultimate,
          disabled: !!a.disabled,
          damageType: typeof a.damageType === 'string' ? a.damageType.replace('#DAC_InGame_DamageType_', '') : null,
          talents: Array.isArray(a.talents)
            ? a.talents.filter((x): x is string => typeof x === 'string')
            : typeof a.talents === 'string'
              ? a.talents.split(/\s{2,}|\n/).filter(Boolean)
              : [],
        };
      });
    return { name, unitId: underlordUnitId(name), abilities };
  });
};

export const enabledAbilities = (u: UnderlordInfo) => u.abilities.filter((a) => !a.disabled);

/** One line per underlord for prompts: "Anessix: Pure Pain, Martyr's Boon". */
export const underlordAbilitySummary = (underlords: UnderlordInfo[]): string =>
  underlords.map((u) => `- ${u.name}: ${enabledAbilities(u).map((a) => a.name).join(', ') || 'no data'}`).join('\n');

// ---------------------------------------------------------------------------
// Evaluation

export interface UnderlordPosition {
  x: number;
  y: number;
  /** Row 1 = front (closest to the enemy) ... 4 = back. */
  row: number;
  col: number;
  zone: 'Frontline' | 'Middle' | 'Backline';
  why: string;
}

export interface UnderlordEval {
  info: UnderlordInfo;
  /** Fit with the build's composition (0-100). */
  score: number;
  /** Fit including the current opponents (0-100); equals score without opponents. */
  situational: number;
  synergy: string[];
  cons: string[];
  /** When this underlord is the better pick. */
  betterWhen: string;
  vsOpponents: string[];
  position: UnderlordPosition;
  altPositions: { scenario: string; position: UnderlordPosition }[];
}

interface Ctx {
  team: TeamAnalysis;
  placements: Placement[];
  profiles: Map<number, HeroProfile>;
  enemies: TeamAnalysis[];
}

const has = (u: UnderlordInfo, key: string) => enabledAbilities(u).some((a) => a.key === key);
const abilityName = (u: UnderlordInfo, key: string) =>
  key.endsWith('_passive') ? `${u.name}'s passive` : (u.abilities.find((a) => a.key === key)?.name ?? key);
const count = (t: TeamAnalysis, trait: Parameters<TeamAnalysis['traitCounts']['get']>[0]) => t.traitCounts.get(trait) ?? 0;
const enemyThreat = (enemies: TeamAnalysis[], id: string) => enemies.filter((e) => e.threats.some((t) => t.id === id)).length;
const meleeHeavyEnemies = (enemies: TeamAnalysis[]) => enemies.filter((e) => count(e, 'frontline') >= 4).length;

const BETTER_WHEN: Record<UnderlordName, string> = {
  Anessix: 'better when your build has little healing and you can keep her protected',
  Hobgen: 'better when you rely on one strong attack-based carry or lack area damage',
  Jull: 'better when your frontline is thin or the enemy is melee-heavy',
  Enno: 'better when you need multi-target damage and an underlord that escapes dives and disables',
};

// ---- Positioning helpers --------------------------------------------------

const zoneOf = (y: number): UnderlordPosition['zone'] => (y === 3 ? 'Frontline' : y === 0 ? 'Backline' : 'Middle');
const toPos = (x: number, y: number, why: string): UnderlordPosition => ({ x, y, row: 4 - y, col: x + 1, zone: zoneOf(y), why });
const CENTER = [3, 4, 2, 5, 1, 6, 0, 7];

const freeCells = (placements: Placement[]) => {
  const taken = new Set(placements.map((p) => `${p.x},${p.y}`));
  const cells: { x: number; y: number }[] = [];
  for (let y = 3; y >= 0; y--) for (const x of CENTER) if (!taken.has(`${x},${y}`)) cells.push({ x, y });
  return cells;
};

const neighbours = (placements: Placement[], x: number, y: number) =>
  placements.filter((p) => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) === 1);

const pick = (placements: Placement[], score: (c: { x: number; y: number }) => number) => {
  const cells = freeCells(placements);
  let best = cells[0] ?? { x: 3, y: 2 };
  let bestScore = -Infinity;
  for (const c of cells) {
    const s = score(c) - CENTER.indexOf(c.x) * 0.01;
    if (s > bestScore) {
      bestScore = s;
      best = c;
    }
  }
  return best;
};

const mainCarry = (ctx: Ctx): Placement | undefined => {
  // Damage dealers first: tanks only count when the build has no other attacker.
  const weight = (p: Placement) => {
    const prof = ctx.profiles.get(p.unitId)!;
    const dps = prof.dps[Math.max(0, p.rank - 1)] ?? 0;
    const focus = prof.traits.has('singleTarget') || prof.traits.has('scaling') || !prof.melee ? 1.3 : 1;
    return dps * focus * (prof.traits.has('tank') ? 0.5 : 1);
  };
  return ctx.placements
    .filter((p) => ctx.profiles.get(p.unitId)?.traits.has('attacker'))
    .sort((a, b) => weight(b) - weight(a))[0];
};

const positionFor = (u: UnderlordInfo, ctx: Ctx, scenario: 'default' | 'spread' | 'dive' = 'default'): UnderlordPosition => {
  const P = ctx.placements;
  const adj = (c: { x: number; y: number }) => neighbours(P, c.x, c.y).length;
  switch (u.name) {
    case 'Jull': {
      const c = pick(P, (c) => (c.y === 3 ? 10 : c.y === 2 ? 4 : 0) + adj(c) * 1.5);
      const passive = abilityName(u, 'jull_passive');
      return toPos(c.x, c.y, `Front and centre with allies around him: his passive (${passive}) gains armor per adjacent unit and ${abilityName(u, 'jull_beeftron')} reflects melee damage to adjacent enemies.`);
    }
    case 'Hobgen': {
      const carry = mainCarry(ctx);
      const name = carry?.name ?? 'your main carry';
      const c = carry
        ? pick(P, (c) => {
            const d = Math.max(Math.abs(c.x - carry.x), Math.abs(c.y - carry.y));
            // Adjacent to the carry, preferably beside/behind it rather than in the front row.
            return (d === 1 ? 10 : -d) + (c.y <= 2 ? 1.5 : 0) - (adj(c) - 1) * (scenario === 'spread' ? 2 : 0.5);
          })
        : pick(P, (c) => (c.y === 2 ? 5 : c.y === 1 ? 4 : 0) - (scenario === 'spread' ? adj(c) : 0));
      return toPos(c.x, c.y, `Next to ${name}: ${abilityName(u, 'hobgen_supercharged')} gives attack speed to the closest friendly unit, so the carry should be his nearest ally.`);
    }
    case 'Anessix': {
      const c = pick(P, (c) => {
        const front = P.some((p) => p.x === c.x && p.y === c.y + 1);
        const rowScore = scenario === 'dive' ? (c.y === 2 ? 6 : c.y === 1 ? 3 : 0) : c.y === 2 ? 5 : c.y === 1 ? 5 : c.y === 0 ? 2 : 0;
        return rowScore + (front ? 3 : 0) + (scenario === 'spread' ? -adj(c) : adj(c) * 0.5);
      });
      return toPos(c.x, c.y, `Protected behind your frontline: ${abilityName(u, 'anessix_martyrs_boon')} costs a share of her own max health to heal all allies, so she should not take the first hits.`);
    }
    case 'Enno': {
      const c = pick(P, (c) => (c.y === 2 ? 8 : c.y === 3 ? 6 : c.y === 1 ? 2 : 0) - (scenario === 'spread' ? adj(c) : 0));
      return toPos(c.x, c.y, `Close to the front: ${abilityName(u, 'enno_poison_spin')} only hits enemies within 3 cells, and ${abilityName(u, 'enno_escape_artist')} lets him survive by escaping when low.`);
    }
  }
};

// ---- Scoring --------------------------------------------------------------

const evaluateOne = (u: UnderlordInfo, ctx: Ctx): UnderlordEval => {
  const t = ctx.team;
  const synergy: string[] = [];
  const cons: string[] = [];
  const vs: string[] = [];
  let score = 0.4;
  let situ = 0;
  const healers = count(t, 'healer');
  const tanks = count(t, 'tank');
  const front = count(t, 'frontline');
  const aoe = count(t, 'aoe');
  const cc = count(t, 'cc');
  const enemies = ctx.enemies;
  // Weight an opponent-specific bonus by the share of opponents showing that threat.
  const share = (n: number) => (enemies.length ? n / enemies.length : 0);

  if (u.name === 'Anessix') {
    if (has(u, 'anessix_martyrs_boon')) {
      const n = abilityName(u, 'anessix_martyrs_boon');
      if (healers === 0) {
        score += 0.3;
        synergy.push(`${n} heals all allies over time - your build has no healer.`);
      } else if (healers === 1) {
        score += 0.15;
        synergy.push(`${n} adds team-wide healing on top of your single healer.`);
      } else synergy.push(`${n} heals all allies, but your build already has ${healers} healers.`);
      cons.push(`${n} costs a share of Anessix's own max health - she needs protection.`);
      if (tanks < 2) {
        score -= 0.1;
        cons.push('Few tanky units to shield her.');
      }
      const aoeT = enemyThreat(enemies, 'aoe') + enemyThreat(enemies, 'spell');
      if (aoeT) {
        situ += 0.4 * share(aoeT);
        vs.push(`${n}'s team-wide healing helps against ${aoeT} opponent(s) with heavy area/spell damage.`);
      }
    }
    if (has(u, 'anessix_pure_pain')) {
      const n = abilityName(u, 'anessix_pure_pain');
      score += 0.05;
      synergy.push(`${n} damages a random enemy every second (pure damage per its description).`);
      const tankyT = enemyThreat(enemies, 'tanky');
        if (tankyT) {
        situ += 0.3 * share(tankyT);
        vs.push(`${n}'s pure damage (per its description) is useful against very durable frontlines.`);
      }
    }
    if (has(u, 'anessix_passive')) synergy.push('Her passive summons a companion to fight at her side.');
  }

  if (u.name === 'Hobgen') {
    const carry = mainCarry(ctx);
    if (has(u, 'hobgen_supercharged')) {
      const n = abilityName(u, 'hobgen_supercharged');
      if (carry && t.attackShare >= 0.5) {
        score += 0.15 + 0.2 * t.attackShare;
        synergy.push(`${n} gives attack speed to his closest ally - put him next to ${carry.name}.`);
      } else if (t.spellShare >= 0.6) {
        score -= 0.15;
        cons.push(`${n} grants attack speed, which helps a spell-based build less.`);
      } else synergy.push(`${n} grants attack speed to his closest ally.`);
    }
    if (has(u, 'hobgen_explosivo') || has(u, 'hobgen_passive')) {
      const n = abilityName(u, 'hobgen_explosivo');
      if (aoe <= 1) {
        score += 0.15;
        synergy.push(`${n} splits damage among adjacent enemies and burns them - area damage your build lacks.`);
      } else synergy.push(`${n} adds burn damage to groups of enemies.`);
      const s = enemyThreat(enemies, 'summons');
      if (s) {
        situ += 0.5 * share(s);
        vs.push(`${n} and his burning attacks punish ${s} opponent(s) that flood the board with summons.`);
      }
    }
    if (!carry) cons.push('No clear attack carry to Super-Charge.');
  }

  if (u.name === 'Jull') {
    if (has(u, 'jull_passive') || has(u, 'jull_beeftron')) {
      if (tanks <= 1) {
        score += 0.3;
        synergy.push(`Jull adds the tank your build is missing (${abilityName(u, 'jull_passive')}: armor per adjacent unit; ${abilityName(u, 'jull_beeftron')}: reflects melee damage and heals).`);
      } else if (tanks === 2) {
        score += 0.15;
        synergy.push(`Jull strengthens a frontline of ${tanks} tanky heroes.`);
      } else synergy.push(`Jull adds another durable unit to an already tanky frontline.`);
      if (front >= 3) {
        score += 0.1;
        synergy.push('Enough melee heroes to stand next to him and stack his passive armor.');
      } else {
        score -= 0.1;
        cons.push('Few melee allies next to him - his passive armor stays low.');
      }
      const melee = meleeHeavyEnemies(enemies);
      if (melee && has(u, 'jull_beeftron')) {
        situ += 0.5 * share(melee);
        vs.push(`${abilityName(u, 'jull_beeftron')} reflects melee damage - strong against ${melee} melee-heavy opponent(s).`);
      }
    }
    if (has(u, 'jull_punchtron')) {
      const n = abilityName(u, 'jull_punchtron');
      score += 0.05;
      synergy.push(`${n} pushes his target away and stuns enemies in its path.`);
      const diveT = Math.max(enemyThreat(enemies, 'backline'), enemyThreat(enemies, 'carry'));
      if (diveT) {
        situ += 0.3 * share(diveT);
        vs.push(`${n} displaces divers and carries that reach your heroes.`);
      }
    }
  }

  if (u.name === 'Enno') {
    if (has(u, 'enno_poison_spin')) {
      const n = abilityName(u, 'enno_poison_spin');
      if (aoe <= 1) {
        score += 0.2;
        synergy.push(`${n} hits several enemies within 3 cells - multi-target damage your build lacks.`);
      } else synergy.push(`${n} adds physical damage to several enemies within 3 cells.`);
      if (t.attackShare >= 0.6) score += 0.05;
      cons.push(`${n} needs enemies within 3 cells - Enno must stay near the front.`);
      const sumT = enemyThreat(enemies, 'summons');
      if (sumT) {
        situ += 0.3 * share(sumT);
        vs.push(`${n} spreads damage across summoned units.`);
      }
    }
    if (has(u, 'enno_escape_artist')) {
      const n = abilityName(u, 'enno_escape_artist');
      if (cc <= 1) {
        score += 0.1;
        synergy.push(`${n} stuns adjacent enemies when he lands - extra crowd control.`);
      } else synergy.push(`${n} purges negative effects and escapes when he gets low.`);
      const ccT = enemyThreat(enemies, 'cc');
      const dive = enemyThreat(enemies, 'backline');
      if (ccT) {
        situ += 0.4 * share(ccT);
        vs.push(`${n} purges negative effects - useful against ${ccT} crowd-control-heavy opponent(s).`);
      }
      if (dive) {
        situ += 0.2 * share(dive);
        vs.push(`${n} lets Enno survive opponents that dive your back line.`);
      }
    }
  }

  const base = Math.max(0, Math.min(1, score));
  const situational = enemies.length ? Math.max(0, Math.min(1, base + situ)) : base;
  const altPositions: UnderlordEval['altPositions'] = [];
  const spread = positionFor(u, ctx, 'spread');
  const def = positionFor(u, ctx);
  if (spread.x !== def.x || spread.y !== def.y) {
    altPositions.push({ scenario: 'Against heavy area/spell damage', position: { ...spread, why: 'Fewer adjacent allies so area spells hit fewer units.' } });
  }
  const dive = positionFor(u, ctx, 'dive');
  if (dive.x !== def.x || dive.y !== def.y) {
    altPositions.push({ scenario: 'Against assassins / back-line divers', position: { ...dive, why: 'Away from the back corners, surrounded by allies.' } });
  }
  return {
    info: u,
    score: Math.round(base * 100),
    situational: Math.round(situational * 100),
    synergy,
    cons,
    betterWhen: BETTER_WHEN[u.name],
    vsOpponents: vs,
    position: def,
    altPositions,
  };
};

/** Evaluate every underlord for one build, best first. */
export const evaluateUnderlords = (underlords: UnderlordInfo[], ctx: Ctx): UnderlordEval[] =>
  underlords.map((u) => evaluateOne(u, ctx)).sort((a, b) => b.score - a.score || a.info.name.localeCompare(b.info.name));

/** Ability keys that exist but are disabled in this game version (e.g. ultimates). */
export const disabledAbilityNames = (underlords: UnderlordInfo[]) =>
  underlords.flatMap((u) => u.abilities.filter((a) => a.disabled).map((a) => `${a.name} (${u.name})`));

/** Underlord cell for a given hero layout, adapting to the opponents' main threats. */
export const recommendUnderlordCell = (
  info: UnderlordInfo,
  placements: Placement[],
  profiles: Map<number, HeroProfile>,
  team: TeamAnalysis,
  enemies: TeamAnalysis[]
): UnderlordPosition => {
  const ids = new Set(enemies.flatMap((e) => e.threats.map((t) => t.id)));
  const scenario = ids.has('backline') ? 'dive' : ids.has('aoe') || ids.has('spell') ? 'spread' : 'default';
  return positionFor(info, { team, placements, profiles, enemies }, scenario);
};

export const recommendBoardFormation = (
  units: TeamUnit[],
  contraptions: TeamUnit[],
  profiles: Map<number, HeroProfile>,
  enemies: TeamAnalysis[],
  underlord: { info: UnderlordInfo; rank: number } | null,
): Formation => {
  const analysis = analyzeTeam(units, profiles);
  const formation = recommendFormation(analysis.units, enemies, contraptions);
  if (!underlord) return formation;
  const cell = recommendUnderlordCell(underlord.info, formation.placements, profiles, analysis, enemies);
  return {
    placements: [
      ...formation.placements,
      { unitId: underlord.info.unitId, rank: underlord.rank, name: underlord.info.name, role: 'Underlord', x: cell.x, y: cell.y },
    ],
    notes: [`${underlord.info.name}: row ${cell.row}, col ${cell.col} (${cell.zone}) - ${cell.why}`, ...formation.notes],
  };
};

export interface BuildUnderlordAdvice {
  ranked: UnderlordEval[];
  best: UnderlordEval | null;
  alternatives: UnderlordEval[];
  /** Best pick against the current opponents, when it differs from the composition pick. */
  situational: UnderlordEval | null;
  placements: Placement[];
}

/** Underlord advice for one build, using its own hero positions. */
export const underlordsForBuild = (
  build: { units: { unit_id: number; rank: number; position: { x: number; y: number } }[] },
  profiles: Map<number, HeroProfile>,
  enemies: TeamAnalysis[],
  underlords: UnderlordInfo[]
): BuildUnderlordAdvice => {
  const placements: Placement[] = build.units
    .filter((u) => u.position.y >= 0 && profiles.has(u.unit_id))
    .map((u) => {
      const p = profiles.get(u.unit_id)!;
      return { unitId: u.unit_id, rank: u.rank, name: p.name, role: roleOf(p), x: u.position.x, y: u.position.y };
    });
  const team = analyzeTeam(build.units.map((u) => ({ unitId: u.unit_id, rank: u.rank })), profiles);
  const ranked = underlords.length ? evaluateUnderlords(underlords, { team, placements, profiles, enemies }) : [];
  const best = ranked[0] ?? null;
  const bySituation = [...ranked].sort((a, b) => b.situational - a.situational)[0] ?? null;
  return {
    ranked,
    best,
    alternatives: ranked.slice(1, 3),
    situational: enemies.length && bySituation && best && bySituation.info.name !== best.info.name ? bySituation : null,
    placements,
  };
};
