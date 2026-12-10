/**
 * Item Advisor: picks the best item from a set of choices and the best hero to equip it.
 *
 * Every effect comes from a field in items.json (set_balance) and every hero capability from
 * underlords_heroes.json + abilities.json - nothing is invented. Item fields prefixed with
 * offensive_/defensive_/support_ are separate bonuses, not the item's own effect, so they are ignored.
 * Scores (0-100) are strategic compatibility estimates, not win probabilities.
 */
import type { Build } from '@/types';
import { allianceName, allianceThresholds } from './alliances';
import type { GameItem } from './items';
import type { HeroProfile } from './profiles';
import type { EnemyInfo } from './scoring';

// ---------------------------------------------------------------------------
// Hero ability facts (from abilities.json)
// ---------------------------------------------------------------------------

export interface AbilityFacts {
  /** Has a castable ability (costs mana) available at 1-2★. */
  hasActive: boolean;
  /** A castable ability deals damage (has a damage type or damage value). */
  spellDamage: boolean;
  heals: boolean;
  summons: boolean;
  stuns: boolean;
  /** Names (keys) of the castable abilities, for explanations. */
  actives: string[];
}

type AbilityRecord = Record<string, unknown>;
export type AbilitySet = Record<string, AbilityRecord>;

// Damage-looking keys that are attack buffs, shields or timings rather than spell damage.
const NOT_SPELL_DAMAGE = /^(bonus_attack_damage|bonus_damage_from_cast|bonus_physical_damage|damage_reduction|damage_absorb|bonus_damage_pct|damage_tick|damage_radius|winner_bonus_damage_kill_mult)$/;

const EMPTY_FACTS: AbilityFacts = { hasActive: false, spellDamage: false, heals: false, summons: false, stuns: false, actives: [] };

export const abilityFactsFor = (abilityKeys: string[], abilities: AbilitySet | null | undefined): AbilityFacts => {
  if (!abilities) return EMPTY_FACTS;
  const facts: AbilityFacts = { ...EMPTY_FACTS, actives: [] };
  for (const key of abilityKeys) {
    const a = abilities[key];
    if (!a || a.disabled || a.three_star) continue;
    const manaCost = Array.isArray(a.manaCost) ? Number(a.manaCost[0]) : Number(a.manaCost ?? 0);
    if (!(manaCost > 0)) continue;
    facts.hasActive = true;
    facts.actives.push(key);
    const keys = Object.keys(a);
    if ('damageType' in a || keys.some((k) => /damage/.test(k) && !NOT_SPELL_DAMAGE.test(k))) facts.spellDamage = true;
    if (keys.some((k) => /^heal/.test(k))) facts.heals = true;
    if ('summonID' in a) facts.summons = true;
    if ('stun_duration' in a || 'bash_duration' in a) facts.stuns = true;
  }
  return facts;
};

export const buildAbilityFacts = (profiles: Iterable<HeroProfile>, abilities: AbilitySet | null | undefined): Map<number, AbilityFacts> => {
  const map = new Map<number, AbilityFacts>();
  for (const p of profiles) map.set(p.id, abilityFactsFor(p.abilities, abilities));
  return map;
};

const prettyAbility = (key: string) =>
  key
    .split('_')
    .slice(1)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

// ---------------------------------------------------------------------------
// Item effects (from items.json fields)
// ---------------------------------------------------------------------------

export type EffectTag =
  | 'attackDamage'
  | 'attackSpeed'
  | 'spellDamage'
  | 'burst'
  | 'mana'
  | 'cooldown'
  | 'armor'
  | 'magicResist'
  | 'health'
  | 'evasion'
  | 'lifesteal'
  | 'heal'
  | 'armorReduction'
  | 'cleave'
  | 'bash'
  | 'silence'
  | 'disarm'
  | 'manaBurn'
  | 'areaDamage'
  | 'reflect'
  | 'magicImmune'
  | 'summon'
  | 'summonSupport'
  | 'healAmp'
  | 'percentHp'
  | 'attackRange'
  | 'killScaling'
  | 'disable'
  | 'crit'
  | 'slow'
  | 'revive'
  | 'alliance';

export type EffectGroup = 'offense' | 'defense' | 'utility';

export const EFFECT_GROUP: Record<EffectTag, EffectGroup> = {
  attackDamage: 'offense',
  attackSpeed: 'offense',
  spellDamage: 'offense',
  burst: 'offense',
  armorReduction: 'offense',
  cleave: 'offense',
  crit: 'offense',
  percentHp: 'offense',
  areaDamage: 'offense',
  attackRange: 'offense',
  killScaling: 'offense',
  armor: 'defense',
  magicResist: 'defense',
  health: 'defense',
  evasion: 'defense',
  lifesteal: 'defense',
  heal: 'defense',
  reflect: 'defense',
  magicImmune: 'defense',
  revive: 'defense',
  mana: 'utility',
  cooldown: 'utility',
  bash: 'utility',
  silence: 'utility',
  disarm: 'utility',
  manaBurn: 'utility',
  disable: 'utility',
  slow: 'utility',
  summon: 'utility',
  summonSupport: 'utility',
  healAmp: 'utility',
  alliance: 'utility',
};

const FIELD_TAGS: Record<string, EffectTag> = {
  attack_damage: 'attackDamage',
  damage: 'attackDamage',
  bonus_chance_damage: 'attackDamage',
  attack_speed: 'attackSpeed',
  bonus_spell_damage: 'spellDamage',
  ability_damage: 'burst',
  mana_per_second: 'mana',
  mana_gain: 'mana',
  mana_restored: 'mana',
  replenish_amount: 'mana',
  cooldown_percentage: 'cooldown',
  bonus_armor: 'armor',
  armor: 'armor',
  bonus_magical_resistance: 'magicResist',
  barrier_amount: 'magicResist',
  health_bonus: 'health',
  bonus_health: 'health',
  evasion_pct: 'evasion',
  evasion: 'evasion',
  lifesteal_percentage: 'lifesteal',
  life_steal_percent: 'lifesteal',
  lifesteal: 'lifesteal',
  heal_amount: 'heal',
  health_regen: 'heal',
  bonus_hp_regen: 'heal',
  target_armor: 'armorReduction',
  cleave_damage_pct: 'cleave',
  bash_chance: 'bash',
  silence_duration: 'silence',
  disarm_duration: 'disarm',
  damage_per_burn: 'manaBurn',
  attack_damage_over_time: 'areaDamage',
  bolt_damage: 'areaDamage',
  blast_damage: 'areaDamage',
  damage_taken_reflect_percentage: 'reflect',
  magic_immune_duration: 'magicImmune',
  summon_unit_id: 'summon',
  summon_damage_increase: 'summonSupport',
  healing_amplify_pct: 'healAmp',
  max_health_percent_as_damage: 'percentHp',
  attack_range: 'attackRange',
  damage_per_kill_kill_mult: 'killScaling',
  hp_per_kill_kill_mult: 'killScaling',
  sheep_duration: 'disable',
  eul_duration: 'disable',
  target_crit_multiplier: 'crit',
  cold_attack_speed: 'slow',
  blast_debuff_attack_speed: 'slow',
  ally_zombie_duration: 'revive',
  add_synergy_on_equip: 'alliance',
};

export interface ItemEffect {
  tag: EffectTag;
  /** Field name and value exactly as in the game data, e.g. "Bonus spell damage: 20-28". */
  label: string;
}

export interface ItemProfile {
  item: GameItem;
  effects: ItemEffect[];
  tags: Set<EffectTag>;
  drawbacks: string[];
  /** Affects nearby allies (aura or radius effect) - placement matters more than the holder. */
  aura: boolean;
  rangedOnly: boolean;
  meleeOnly: boolean;
  requiresAbility: boolean;
  /** Proc / scaling effects driven by the holder's attacks. */
  attackDriven: boolean;
}

const humanize = (key: string) => {
  const s = key.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const fmtValue = (v: unknown): string => {
  if (Array.isArray(v)) {
    const first = v[0];
    const last = v[v.length - 1];
    return first === last ? String(first) : `${first}-${last}`;
  }
  return String(v);
};

const firstNum = (v: unknown): number => Number(Array.isArray(v) ? v[0] : v);

const profileCache = new WeakMap<GameItem, ItemProfile>();

export const itemProfile = (item: GameItem): ItemProfile => {
  const cached = profileCache.get(item);
  if (cached) return cached;
  const raw = item.raw as Record<string, unknown>;
  const effects: ItemEffect[] = [];
  const drawbacks: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (/^(offensive|defensive|support)_/.test(key)) continue;
    if (key === 'attack_speed' && firstNum(value) < 0) {
      drawbacks.push(`Attack speed: ${fmtValue(value)}`);
      continue;
    }
    if (key === 'health_loss_per_second') drawbacks.push(`Health loss per second: ${fmtValue(value)}`);
    if (key === 'mana_gain_pct_decrease') drawbacks.push(`Mana gain decrease (%): ${fmtValue(value)}`);
    if (key === 'drops_on_death' && value) drawbacks.push('Drops on death');
    const tag = FIELD_TAGS[key];
    if (!tag) continue;
    if (typeof value === 'number' && value <= 0 && tag !== 'slow') continue;
    if (key === 'add_synergy_on_equip') {
      const kw = item.grantsKeyword;
      effects.push({ tag, label: `Grants the ${kw !== null ? allianceName(kw) : String(value)} alliance` });
      continue;
    }
    if (key === 'summon_unit_id') {
      effects.push({ tag, label: 'Summons a unit' });
      continue;
    }
    effects.push({ tag, label: `${humanize(key)}: ${fmtValue(value)}` });
  }
  const aura = !!raw.aiAura || Object.keys(raw).some((k) => !/^(offensive|defensive|support)_/.test(k) && /_radius$/.test(k) && k !== 'bolt_search_radius');
  const profile: ItemProfile = {
    item,
    effects,
    tags: new Set(effects.map((e) => e.tag)),
    drawbacks,
    aura,
    rangedOnly: !!raw.ranged_only,
    meleeOnly: !!raw.melee_only || !!raw.aiIsMelee,
    requiresAbility: !!raw.requires_ability || !!raw.aiRequiresAbility,
    attackDriven: !!raw.aiPrefAttackSpeed || !!raw.aiPrefAttackDPS,
  };
  profileCache.set(item, profile);
  return profile;
};

/** Most important group of an item (its first offense/defense/utility effect). */
export const primaryGroup = (p: ItemProfile): EffectGroup => {
  const counts: Record<EffectGroup, number> = { offense: 0, defense: 0, utility: 0 };
  for (const t of p.tags) counts[EFFECT_GROUP[t]] += 1;
  if (p.item.kind === 'defensive' && counts.defense) return 'defense';
  if (p.item.kind === 'offensive' && counts.offense) return 'offense';
  return (Object.keys(counts) as EffectGroup[]).sort((a, b) => counts[b] - counts[a])[0] ?? 'utility';
};

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export interface ItemWeights {
  hero: number;
  build: number;
  effect: number;
  enemy: number;
  phase: number;
}
export type ItemScorePart = keyof ItemWeights;

export const DEFAULT_ITEM_WEIGHTS: ItemWeights = { hero: 30, build: 25, effect: 20, enemy: 15, phase: 10 };

export const ITEM_WEIGHT_LABELS: Record<ItemScorePart, string> = {
  hero: 'Hero compatibility',
  build: 'Build synergy',
  effect: 'Item effectiveness',
  enemy: 'Enemy counter value',
  phase: 'Game phase suitability',
};

const ITEM_WEIGHTS_KEY = 'aiAdvisor.itemWeights';

export const loadItemWeights = (): ItemWeights => {
  try {
    const raw = localStorage.getItem(ITEM_WEIGHTS_KEY);
    if (raw) return { ...DEFAULT_ITEM_WEIGHTS, ...(JSON.parse(raw) as Partial<ItemWeights>) };
  } catch {
    // ignore corrupt settings
  }
  return { ...DEFAULT_ITEM_WEIGHTS };
};

export const saveItemWeights = (w: ItemWeights) => localStorage.setItem(ITEM_WEIGHTS_KEY, JSON.stringify(w));

/** Context shared by all item scores. */
export interface ItemAdvisorContext {
  facts: Map<number, AbilityFacts>;
  allProfiles: HeroProfile[];
  /** Heroes of the analysed team (live board or build). */
  team: HeroProfile[];
  build: Build | null;
  enemies: EnemyInfo[];
  level: number;
  weights: ItemWeights;
}

interface Ranks {
  dps: number[];
  hit: number[];
  ehp: number[];
}
const rankCache = new WeakMap<HeroProfile[], Ranks>();
const ranksOf = (all: HeroProfile[]): Ranks => {
  let r = rankCache.get(all);
  if (!r) {
    r = { dps: all.map((p) => p.dps[0] ?? 0), hit: all.map((p) => p.hitDamage), ehp: all.map((p) => p.ehp) };
    rankCache.set(all, r);
  }
  return r;
};
const rankIn = (value: number, values: number[]) => (values.length ? values.filter((v) => v < value).length / values.length : 0.5);
const pct = (rank: number) => `top ${Math.max(1, Math.round((1 - rank) * 100))}%`;
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export interface ItemHeroScore {
  item: GameItem;
  hero: HeroProfile;
  legal: boolean;
  /** 0-100. */
  total: number;
  parts: Record<ItemScorePart, number>;
  reasons: string[];
  cons: string[];
}

/** How well a hero's kit uses an item (0..1) with the reasons. */
const heroFit = (p: ItemProfile, hero: HeroProfile, ctx: ItemAdvisorContext, reasons: string[], cons: string[]): number | null => {
  const facts = ctx.facts.get(hero.id) ?? EMPTY_FACTS;
  if (p.rangedOnly && hero.melee) {
    cons.push('Ranged heroes only');
    return null;
  }
  if (p.item.raw.melee_only && !hero.melee) {
    cons.push('Melee heroes only');
    return null;
  }
  if (p.requiresAbility && !facts.hasActive) {
    cons.push(`${hero.name} has no castable ability to use it`);
    return null;
  }

  const ranks = ranksOf(ctx.allProfiles);
  const dpsRank = rankIn(hero.dps[0] ?? 0, ranks.dps);
  const hitRank = rankIn(hero.hitDamage, ranks.hit);
  const ehpRank = rankIn(hero.ehp, ranks.ehp);
  const attacker = hero.traits.has('attacker');
  const activeNames = facts.actives.map(prettyAbility).join(', ');
  const scores: number[] = [];
  const add = (score: number, reason?: string | null, con?: string | null) => {
    scores.push(clamp01(score));
    if (reason && !reasons.includes(reason)) reasons.push(reason);
    if (con && !cons.includes(con)) cons.push(con);
  };
  // Hybrid heroes (spell damage + attacks) get less from pure attack items than true attack carries.
  const attackWeight = hero.traits.has('spellcaster') ? 0.8 : 1;
  const attackFit = () => (attacker ? (0.3 + 0.7 * dpsRank) * attackWeight : 0.1);
  const durableFit = () => (hero.melee ? 0.55 + 0.45 * ehpRank : 0.25 + 0.2 * ehpRank);

  for (const tag of p.tags) {
    switch (tag) {
      case 'attackDamage':
        add(attackFit(), attacker && dpsRank >= 0.5 ? `Strong attacker (${pct(dpsRank)} attack DPS)` : null, !attacker ? `${hero.name} is not an attack-based hero` : null);
        break;
      case 'attackSpeed': {
        const fit = attacker ? (0.15 + 0.4 * dpsRank + 0.45 * hitRank) * attackWeight : 0.1;
        add(
          fit,
          attacker && hitRank >= 0.5 ? `Hits hard (${pct(hitRank)} damage per attack) - attack speed multiplies that` : null,
          !attacker || hitRank < 0.35 ? `Low damage per attack (${Math.round(hero.hitDamage)}) - attack speed adds little` : null
        );
        break;
      }
      case 'crit':
      case 'armorReduction':
      case 'percentHp':
      case 'manaBurn':
      case 'bash':
      case 'killScaling':
      case 'slow':
        add(p.attackDriven || tag !== 'slow' ? attackFit() : durableFit(), attacker && dpsRank >= 0.5 ? 'Attacks often enough to trigger on-hit effects' : null);
        break;
      case 'silence':
        add(attackFit(), attacker ? 'Silence triggers from its attacks' : null);
        break;
      case 'cleave':
        add(hero.melee ? 0.3 + 0.7 * dpsRank : 0, hero.melee ? 'Melee attacker - cleave hits several enemies' : null, hero.melee ? null : 'Cleave only works on melee attacks');
        break;
      case 'lifesteal':
        add(attacker ? 0.25 + 0.55 * dpsRank + (hero.melee ? 0.2 : 0) : 0.1, attacker ? 'Heals from its own attack damage' : null, attacker ? null : 'Lifesteal needs attack damage');
        break;
      case 'attackRange':
        add(!hero.melee && attacker ? 0.3 + 0.7 * dpsRank : 0.1);
        break;
      case 'spellDamage':
        add(
          facts.spellDamage ? 0.7 + (hero.traits.has('spellcaster') ? 0.15 : 0) + (facts.stuns ? 0.1 : 0) + (hero.traits.has('aoe') ? 0.05 : 0) : 0,
          facts.spellDamage ? `Damaging ability: ${activeNames}` : null,
          facts.spellDamage ? null : `${hero.name}'s abilities don't deal damage - spell damage is wasted`
        );
        break;
      case 'mana':
      case 'cooldown': {
        const impact = (facts.spellDamage ? 0.15 : 0) + (facts.heals ? 0.15 : 0) + (facts.stuns ? 0.15 : 0) + (facts.summons ? 0.1 : 0);
        add(facts.hasActive ? 0.4 + impact : 0, facts.hasActive ? `Casts ${activeNames} more often` : null, facts.hasActive ? null : 'No castable ability');
        break;
      }
      case 'disable':
        add(facts.hasActive ? 0.6 : 0.2);
        break;
      case 'armor':
      case 'evasion':
      case 'reflect':
      case 'health':
      case 'heal':
      case 'revive':
        add(durableFit(), hero.melee ? `Frontline hero (${pct(ehpRank)} durability) - takes the most hits` : null, hero.melee ? null : 'Backline heroes get less value from defensive stats');
        break;
      case 'magicResist':
        add(hero.melee ? 0.6 + 0.3 * ehpRank : 0.45, null);
        break;
      case 'magicImmune':
        add(0.35 + 0.65 * Math.max(dpsRank, facts.spellDamage ? 0.6 : 0), dpsRank >= 0.6 ? 'Keeps a damage carry acting through spells and disables' : null);
        break;
      case 'areaDamage':
        add(p.attackDriven ? attackFit() : durableFit(), p.meleeOnly && hero.melee ? 'Melee unit stays in range of its area damage' : null);
        break;
      case 'summonSupport':
        add(facts.summons ? 0.9 : 0.4, facts.summons ? `Its summons benefit (${activeNames})` : null);
        break;
      case 'healAmp':
        add(facts.heals ? 0.85 : 0.4, facts.heals ? `Has a healing ability: ${activeNames}` : null);
        break;
      case 'burst':
      case 'summon':
        add(0.5);
        break;
      case 'alliance': {
        const kw = p.item.grantsKeyword;
        if (kw !== null && hero.keywords.includes(kw)) {
          cons.push(`${hero.name} is already ${allianceName(kw)} - the hat adds nothing`);
          add(0.02);
        } else add(attacker ? 0.55 : 0.45);
        break;
      }
    }
  }
  if (p.meleeOnly && !hero.melee && !p.item.raw.melee_only) cons.push('Built for melee heroes');

  let fit = scores.length ? scores.reduce((s, v) => s + v, 0) / scores.length : 0.4;
  if (p.meleeOnly && !hero.melee) fit -= 0.3;
  if (p.aura) {
    fit = 0.7 * fit + 0.3 * durableFit();
    reasons.push('Aura/radius effect - best on a durable unit in the middle of your board');
  }
  for (const d of p.drawbacks) {
    if (/Mana gain/.test(d)) {
      if (facts.hasActive) {
        fit -= 0.3;
        cons.push(`${d} - hurts a caster`);
      } else reasons.push('No castable ability, so the mana penalty costs nothing');
    } else if (/Attack speed/.test(d)) {
      if (attacker) {
        fit -= 0.25;
        cons.push(`${d} - hurts an attacker`);
      }
    } else if (/Health loss/.test(d)) {
      fit -= hero.melee ? 0.05 : 0.15;
      cons.push(d);
    }
  }
  return clamp01(fit);
};

const normalizeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Whether a build guide (Build.items holds free-text names) lists this item. */
export const guideListsItem = (build: Build | null, item: GameItem): boolean => {
  const target = normalizeName(item.name);
  return (build?.items ?? []).some((name) => {
    const n = normalizeName(name);
    return !!n && (n === target || (n.length >= 4 && (target.includes(n) || n.includes(target))));
  });
};

const keywordCounts = (team: HeroProfile[]) => {
  const counts = new Map<number, number>();
  for (const h of team) for (const kw of h.keywords) counts.set(kw, (counts.get(kw) ?? 0) + 1);
  return counts;
};

interface TeamShape {
  spellShare: number;
  attackShare: number;
  frontline: number;
  casters: number;
  summoners: number;
  healers: number;
  counts: Map<number, number>;
  core: Set<number>;
  flex: Set<number>;
}

const shapeCache = new WeakMap<ItemAdvisorContext, TeamShape>();
const teamShape = (ctx: ItemAdvisorContext): TeamShape => {
  let s = shapeCache.get(ctx);
  if (s) return s;
  const team = ctx.team;
  const spell = team.filter((h) => ctx.facts.get(h.id)?.spellDamage && h.traits.has('spellcaster')).length;
  const attack = team.filter((h) => h.traits.has('attacker')).length;
  const total = spell + attack || 1;
  s = {
    spellShare: team.length ? spell / total : 0.5,
    attackShare: team.length ? attack / total : 0.5,
    frontline: team.filter((h) => h.melee).length,
    casters: team.filter((h) => ctx.facts.get(h.id)?.hasActive).length,
    summoners: team.filter((h) => ctx.facts.get(h.id)?.summons).length,
    healers: team.filter((h) => ctx.facts.get(h.id)?.heals).length,
    counts: keywordCounts(team),
    core: new Set((ctx.build?.units ?? []).filter((u) => u.core).map((u) => u.unit_id)),
    flex: new Set(ctx.build?.flexibleHeroes ?? []),
  };
  shapeCache.set(ctx, s);
  return s;
};

const buildFit = (p: ItemProfile, hero: HeroProfile, ctx: ItemAdvisorContext, reasons: string[], cons: string[]): number => {
  const shape = teamShape(ctx);
  const parts: number[] = [];
  if (guideListsItem(ctx.build, p.item)) {
    parts.push(0.95);
    reasons.push(`Listed in the "${ctx.build?.name}" build guide`);
  }
  if (p.tags.has('alliance') && p.item.grantsKeyword !== null) {
    const kw = p.item.grantsKeyword;
    const have = shape.counts.get(kw) ?? 0;
    const next = allianceThresholds(kw).find((t) => t > have);
    if (hero.keywords.includes(kw)) parts.push(0);
    else if (next && have + 1 >= next) {
      parts.push(1);
      reasons.push(`Completes ${allianceName(kw)} (${have + 1}/${next})`);
    } else if (next && have > 0) {
      parts.push(0.6);
      reasons.push(`Progresses ${allianceName(kw)} (${have + 1}/${next})`);
    } else {
      parts.push(0.1);
      cons.push(`No other ${allianceName(kw)} heroes - the hat's alliance does little`);
    }
  }
  const group = primaryGroup(p);
  if (ctx.team.length) {
    if (p.tags.has('spellDamage') || p.tags.has('mana') || p.tags.has('cooldown')) {
      parts.push(0.3 + 0.7 * Math.min(1, shape.casters / Math.max(3, ctx.team.length / 2)) * (0.5 + 0.5 * shape.spellShare));
      if (shape.spellShare >= 0.5) reasons.push('Your team deals much of its damage with spells');
    } else if (group === 'offense') {
      parts.push(0.3 + 0.7 * shape.attackShare);
      if (shape.attackShare >= 0.6) reasons.push('Your team deals most of its damage with attacks');
    } else if (group === 'defense') {
      const thin = shape.frontline < 2 && ctx.team.length >= 3;
      parts.push(thin ? 0.85 : 0.5);
      if (thin) reasons.push('Your frontline is thin');
    }
    if (p.tags.has('summonSupport')) parts.push(shape.summoners >= 2 ? 0.95 : 0.3);
    if (p.tags.has('healAmp')) parts.push(shape.healers ? 0.8 : 0.35);
  }
  let fit = parts.length ? parts.reduce((s, v) => s + v, 0) / parts.length : 0.5;
  if (shape.core.has(hero.id)) {
    fit += 0.15;
    reasons.push(`${hero.name} is a core hero of this build`);
  } else if (shape.flex.has(hero.id)) fit -= 0.05;
  return clamp01(fit);
};

const effectiveness = (p: ItemProfile, cons: string[]): number => {
  const fit = 0.25 + 0.12 * (p.item.tier - 1) + 0.05 * Math.min(4, p.effects.length) - 0.1 * p.drawbacks.length;
  for (const d of p.drawbacks) if (!cons.some((c) => c.startsWith(d))) cons.push(d);
  return clamp01(fit);
};

/** Which item effects answer each enemy threat (CounterRule ids from team.ts). */
export const THREAT_ANSWERS: Record<string, { tags: EffectTag[]; label: string; backlineHolder?: boolean }> = {
  spell: { tags: ['magicResist', 'magicImmune', 'health', 'silence', 'manaBurn'], label: 'spell-heavy damage' },
  attack: { tags: ['armor', 'evasion', 'disarm', 'reflect', 'slow'], label: 'attack-heavy damage' },
  backline: { tags: ['health', 'armor', 'evasion', 'magicImmune'], label: 'backline divers (Assassins)', backlineHolder: true },
  healing: { tags: ['silence', 'manaBurn', 'percentHp', 'burst', 'crit'], label: 'healing sustain' },
  summons: { tags: ['areaDamage', 'cleave'], label: 'summons' },
  aoe: { tags: ['health', 'heal', 'magicResist', 'revive'], label: 'area damage' },
  carry: { tags: ['bash', 'silence', 'disarm', 'disable'], label: 'a strong carry' },
  tanky: { tags: ['armorReduction', 'percentHp', 'attackSpeed'], label: 'a durable frontline' },
  cc: { tags: ['magicImmune', 'health'], label: 'crowd control' },
};

const enemyFit = (p: ItemProfile, hero: HeroProfile, ctx: ItemAdvisorContext, reasons: string[]): number => {
  if (!ctx.enemies.length) return 0.5;
  let total = 0;
  let matched = 0;
  const hits = new Map<string, number>();
  for (const e of ctx.enemies) {
    for (const rule of e.analysis.threats) {
      const answer = THREAT_ANSWERS[rule.id];
      if (!answer) continue;
      total += rule.weight;
      const helps = answer.tags.some((t) => p.tags.has(t)) && (!answer.backlineHolder || !hero.melee);
      if (helps) {
        matched += rule.weight;
        hits.set(answer.label, (hits.get(answer.label) ?? 0) + 1);
      }
    }
  }
  for (const [label, n] of [...hits].sort((a, b) => b[1] - a[1]).slice(0, 2)) {
    reasons.push(`Answers ${label} (${n} of ${ctx.enemies.length} opponents)`);
  }
  return total ? clamp01(0.15 + 0.85 * (matched / total)) : 0.5;
};

const expectedTier = (level: number) => (level <= 3 ? 1 : level <= 5 ? 2 : level <= 7 ? 3 : level <= 8 ? 4 : 5);

const phaseFit = (p: ItemProfile, ctx: ItemAdvisorContext, reasons: string[], cons: string[]): number => {
  if (!ctx.level) return 0.5;
  let fit = 1 - Math.abs(p.item.tier - expectedTier(ctx.level)) / 4;
  if (p.tags.has('killScaling')) {
    if (ctx.level <= 6) {
      fit += 0.25;
      reasons.push('Stacks with kills - strongest when picked early');
    } else fit -= 0.15;
  }
  if (p.drawbacks.includes('Drops on death') && ctx.level <= 6) {
    fit -= 0.2;
    cons.push('Drops on death - risky while your board is still weak');
  }
  return clamp01(fit);
};

export const weightedItemScore = (parts: Record<ItemScorePart, number>, w: ItemWeights): number => {
  const keys = Object.keys(w) as ItemScorePart[];
  const total = keys.reduce((s, k) => s + Math.max(0, w[k]), 0) || 1;
  return Math.round((keys.reduce((s, k) => s + Math.max(0, w[k]) * (parts[k] ?? 0), 0) / total) * 100);
};

export const scoreItemOnHero = (item: GameItem, hero: HeroProfile, ctx: ItemAdvisorContext): ItemHeroScore => {
  const p = itemProfile(item);
  const reasons: string[] = [];
  const cons: string[] = [];
  const hero01 = heroFit(p, hero, ctx, reasons, cons);
  if (hero01 === null) {
    return { item, hero, legal: false, total: 0, parts: { hero: 0, build: 0, effect: 0, enemy: 0, phase: 0 }, reasons, cons };
  }
  const parts: Record<ItemScorePart, number> = {
    hero: hero01,
    build: buildFit(p, hero, ctx, reasons, cons),
    effect: effectiveness(p, cons),
    enemy: enemyFit(p, hero, ctx, reasons),
    phase: phaseFit(p, ctx, reasons, cons),
  };
  return { item, hero, legal: true, total: weightedItemScore(parts, ctx.weights), parts, reasons, cons };
};

export const itemPriority = (score: number): 'High' | 'Medium' | 'Low' => (score >= 70 ? 'High' : score >= 50 ? 'Medium' : 'Low');

/** All eligible holders for an item, best first. */
export const rankHolders = (item: GameItem, heroes: HeroProfile[], ctx: ItemAdvisorContext): ItemHeroScore[] =>
  heroes
    .map((h) => scoreItemOnHero(item, h, ctx))
    .filter((s) => s.legal)
    .sort((a, b) => b.total - a.total);

/** Best items for one hero. */
export const rankItemsForHero = (hero: HeroProfile, items: GameItem[], ctx: ItemAdvisorContext, limit = 6): ItemHeroScore[] =>
  items
    .filter((i) => i.kind !== 'placeable')
    .map((i) => scoreItemOnHero(i, hero, ctx))
    .filter((s) => s.legal)
    .sort((a, b) => b.total - a.total || b.item.tier - a.item.tier)
    .slice(0, limit);

// ---------------------------------------------------------------------------
// Assignment (each hero holds one item) and opportunity cost
// ---------------------------------------------------------------------------

export interface Assignment {
  pairs: { item: GameItem; score: ItemHeroScore | null }[];
  value: number;
}

/** Greedy best-pair assignment of items to heroes (one item per hero). */
export const assignItems = (items: GameItem[], heroes: HeroProfile[], ctx: ItemAdvisorContext): Assignment => {
  const all: { idx: number; s: ItemHeroScore }[] = [];
  items.forEach((item, idx) => {
    if (item.kind === 'placeable') return;
    for (const h of heroes) {
      const s = scoreItemOnHero(item, h, ctx);
      if (s.legal) all.push({ idx, s });
    }
  });
  all.sort((a, b) => b.s.total - a.s.total);
  const usedItems = new Set<number>();
  const usedHeroes = new Set<number>();
  const chosen = new Map<number, ItemHeroScore>();
  for (const { idx, s } of all) {
    if (usedItems.has(idx) || usedHeroes.has(s.hero.id)) continue;
    usedItems.add(idx);
    usedHeroes.add(s.hero.id);
    chosen.set(idx, s);
  }
  const pairs = items.map((item, idx) => ({ item, score: chosen.get(idx) ?? null }));
  return { pairs, value: pairs.reduce((s, p) => s + (p.score?.total ?? 0), 0) };
};

export interface OwnedItem {
  item: GameItem;
  /** Unit id of the hero holding it now (null = unequipped). */
  holderId: number | null;
}

export interface ChoiceAnalysis {
  item: GameItem;
  profile: ItemProfile;
  /** Hero the item should go to when your other items are placed optimally too. */
  planned: ItemHeroScore | null;
  /** Hero that fits the item best on its own (may already hold something better). */
  bestFit: ItemHeroScore | null;
  holders: ItemHeroScore[];
  /** Team item value gained by taking this item (score points). */
  gain: number;
  /** Displayed 0-100 score: the item's score on its planned holder. */
  score: number;
  priority: 'High' | 'Medium' | 'Low';
  /** Owned item that has to move (or come off) to make room. */
  displaced: { item: GameItem; from: HeroProfile; to: HeroProfile | null } | null;
}

export interface PickAnalysis {
  ranked: ChoiceAnalysis[];
  best: ChoiceAnalysis | null;
  /** Set when the pick would be different if enemy boards were ignored. */
  enemyShift: { without: GameItem; with: GameItem } | null;
  notes: string[];
}

const analyzeOne = (
  item: GameItem,
  owned: OwnedItem[],
  heroes: HeroProfile[],
  base: Assignment,
  ctx: ItemAdvisorContext
): ChoiceAnalysis => {
  const profile = itemProfile(item);
  const holders = rankHolders(item, heroes.length ? heroes : ctx.allProfiles, ctx);
  if (!heroes.length) {
    const top = holders.slice(0, 3);
    const score = top.length ? Math.round(top.reduce((s, h) => s + h.total, 0) / top.length) : 0;
    return { item, profile, planned: null, bestFit: holders[0] ?? null, holders, gain: score, score, priority: itemPriority(score), displaced: null };
  }
  const withIt = assignItems([...owned.map((o) => o.item), item], heroes, ctx);
  const planned = withIt.pairs[withIt.pairs.length - 1]?.score ?? null;
  let displaced: ChoiceAnalysis['displaced'] = null;
  if (planned) {
    const idx = base.pairs.findIndex((p) => p.score?.hero.id === planned.hero.id);
    if (idx >= 0) {
      const moved = withIt.pairs[idx]?.score?.hero ?? null;
      displaced = { item: base.pairs[idx]!.item, from: planned.hero, to: moved };
    }
  }
  const score = planned?.total ?? 0;
  return {
    item,
    profile,
    planned,
    bestFit: holders[0] ?? null,
    holders,
    gain: Math.round(withIt.value - base.value),
    score,
    priority: itemPriority(score),
    displaced,
  };
};

const rankChoices = (list: ChoiceAnalysis[]) => [...list].sort((a, b) => b.gain - a.gain || b.score - a.score);

/** Analyse a set of item choices for a team. */
export const analyzeItemChoices = (choices: GameItem[], owned: OwnedItem[], ctx: ItemAdvisorContext): PickAnalysis => {
  const heroes = ctx.team;
  const notes: string[] = [];
  if (!heroes.length) notes.push('No team to analyse - scores use the best possible holders from all heroes, so they are only a rough guide.');
  else if (heroes.length < 3) notes.push(`Only ${heroes.length} hero(es) on the board - the composition is incomplete, so holder advice may change as you add heroes.`);
  if (!ctx.enemies.length) notes.push('No enemy boards are visible yet - enemy counter value is neutral for every item.');
  if (!ctx.level) notes.push('Game phase unknown (no live level) - phase suitability is neutral.');
  if (owned.length && heroes.length && owned.length >= heroes.length) {
    notes.push('You have at least as many items as heroes - a new item only helps if it beats one you already hold.');
  }

  const base = heroes.length ? assignItems(owned.map((o) => o.item), heroes, ctx) : { pairs: [], value: 0 };
  const ranked = rankChoices(choices.map((c) => analyzeOne(c, owned, heroes, base, ctx)));

  let enemyShift: PickAnalysis['enemyShift'] = null;
  if (ctx.enemies.length && ranked.length > 1) {
    const noEnemy: ItemAdvisorContext = { ...ctx, weights: { ...ctx.weights, enemy: 0 } };
    const baseNo = heroes.length ? assignItems(owned.map((o) => o.item), heroes, noEnemy) : { pairs: [], value: 0 };
    const rankedNo = rankChoices(choices.map((c) => analyzeOne(c, owned, heroes, baseNo, noEnemy)));
    if (rankedNo[0] && ranked[0] && rankedNo[0].item.id !== ranked[0].item.id) enemyShift = { without: rankedNo[0].item, with: ranked[0].item };
  }
  if (ctx.enemies.some((e) => e.analysis.threats.some((t) => t.id === 'healing'))) {
    notes.push('Opponents rely on healing, but no item in this game version reduces healing - silence (Bloodthorn), mana burn (Diffusal Blade) and burst damage are the available answers.');
  }
  return { ranked, best: ranked[0] ?? null, enemyShift, notes };
};

const PART_DIFF_TEXT: Record<ItemScorePart, string> = {
  hero: 'fits its holder better',
  build: 'fits your build better',
  effect: 'has stronger raw effects',
  enemy: 'answers your opponents better',
  phase: 'suits the current game phase better',
};

/** What you give up by taking `pick` instead of `other`. */
export const opportunityCost = (pick: ChoiceAnalysis, other: ChoiceAnalysis): string[] => {
  const a = pick.planned ?? pick.bestFit;
  const b = other.planned ?? other.bestFit;
  if (!a || !b) return [];
  const out: string[] = [];
  for (const k of Object.keys(a.parts) as ItemScorePart[]) {
    const diff = b.parts[k] - a.parts[k];
    if (diff >= 0.1) out.push(`${other.item.name} ${PART_DIFF_TEXT[k]} (+${Math.round(diff * 100)})`);
  }
  const lostGroups = [...other.profile.tags].filter((t) => !pick.profile.tags.has(t)).map((t) => other.profile.effects.find((e) => e.tag === t)?.label).filter(Boolean) as string[];
  if (lostGroups.length) out.push(`You miss: ${lostGroups.slice(0, 3).join(', ')}`);
  return out;
};

const SITUATIONAL: { tags: EffectTag[]; text: string }[] = [
  { tags: ['magicResist', 'magicImmune'], text: 'Better against spell-heavy opponents.' },
  { tags: ['armor', 'evasion', 'reflect', 'disarm'], text: 'Better against opponents whose damage comes from attacks.' },
  { tags: ['silence', 'manaBurn'], text: 'Better against healers and spell-reliant carries.' },
  { tags: ['armorReduction', 'percentHp'], text: 'Better against durable, high-armor frontlines.' },
  { tags: ['areaDamage', 'cleave'], text: 'Better against summons and clustered boards.' },
  { tags: ['spellDamage', 'mana', 'cooldown'], text: 'Better when a caster carries your damage.' },
  { tags: ['attackDamage', 'attackSpeed', 'crit'], text: 'Better when an attack carry carries your damage.' },
  { tags: ['health', 'heal', 'revive', 'lifesteal'], text: 'Better when your frontline dies too early.' },
  { tags: ['alliance'], text: 'Better when it completes an alliance level.' },
];

export const situationalNote = (p: ItemProfile): string =>
  SITUATIONAL.find((s) => s.tags.some((t) => p.tags.has(t)))?.text ?? 'A situational pick.';

// ---------------------------------------------------------------------------
// Build-specific item priorities
// ---------------------------------------------------------------------------

export interface BuildItemPick {
  item: GameItem;
  hero: HeroProfile;
  score: number;
}

export interface BuildItemPriorities {
  offensive: BuildItemPick[];
  defensive: BuildItemPick[];
  utility: BuildItemPick[];
  core: { hero: HeroProfile; picks: BuildItemPick[] }[];
  flexible: { hero: HeroProfile; picks: BuildItemPick[] }[];
  situational: { threat: string; picks: BuildItemPick[] }[];
}

export const buildItemPriorities = (build: Build, items: GameItem[], profiles: Map<number, HeroProfile>, base: ItemAdvisorContext): BuildItemPriorities => {
  const team = [...new Set(build.units.map((u) => u.unit_id))].map((id) => profiles.get(id)).filter((p): p is HeroProfile => !!p);
  // Build lists are judged on their own: no live enemies, no live level.
  const ctx: ItemAdvisorContext = { ...base, team, build, enemies: [], level: 0 };
  const equip = items.filter((i) => i.kind !== 'placeable');
  const bestHolder = (item: GameItem, heroes: HeroProfile[]) => {
    const top = rankHolders(item, heroes, ctx)[0];
    return top ? { item, hero: top.hero, score: top.total } : null;
  };
  const byKind = (kinds: GameItem['kind'][]) =>
    equip
      .filter((i) => kinds.includes(i.kind))
      .map((i) => bestHolder(i, team))
      .filter((x): x is BuildItemPick => !!x)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

  const coreIds = new Set(build.units.filter((u) => u.core).map((u) => u.unit_id));
  const coreHeroes = coreIds.size ? team.filter((h) => coreIds.has(h.id)) : team.slice(0, 3);
  const flexHeroes = (build.flexibleHeroes ?? []).map((id) => profiles.get(id)).filter((p): p is HeroProfile => !!p);
  const picksFor = (hero: HeroProfile, n: number) =>
    rankItemsForHero(hero, equip, ctx, n).map((s) => ({ item: s.item, hero, score: s.total }));

  const situational = Object.entries(THREAT_ANSWERS)
    .filter(([id]) => ['spell', 'attack', 'backline', 'healing', 'tanky', 'summons'].includes(id))
    .map(([, answer]) => {
      const threatCtx = ctx;
      const picks = equip
        .filter((i) => answer.tags.some((t) => itemProfile(i).tags.has(t)))
        .map((i) => {
          const holders = team.filter((h) => !answer.backlineHolder || !h.melee);
          const top = rankHolders(i, holders.length ? holders : team, threatCtx)[0];
          return top ? { item: i, hero: top.hero, score: top.total } : null;
        })
        .filter((x): x is BuildItemPick => !!x)
        .sort((a, b) => b.score - a.score)
        .slice(0, 2);
      return { threat: answer.label, picks };
    })
    .filter((s) => s.picks.length);

  return {
    offensive: byKind(['offensive']),
    defensive: byKind(['defensive']),
    utility: byKind(['support', 'hat']),
    core: coreHeroes.map((hero) => ({ hero, picks: picksFor(hero, 2) })),
    flexible: flexHeroes.map((hero) => ({ hero, picks: picksFor(hero, 1) })),
    situational,
  };
};
