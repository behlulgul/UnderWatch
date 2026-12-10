/**
 * Hero profiles derived only from the game data (underlords_heroes.json):
 * the game's own hint tags (hintWords), alliances (keywords) and base stats.
 * Nothing here is invented - every trait can be traced back to a data field.
 */
import type { HeroData, HeroesData } from '@/utils/heroHelpers';
import { getHeroName } from '@/utils/heroHelpers';

export type Trait =
  | 'frontline'
  | 'backline'
  | 'tank'
  | 'armored'
  | 'magicResistant'
  | 'healer'
  | 'cc'
  | 'hardStun'
  | 'silence'
  | 'displacement'
  | 'manaBurn'
  | 'aoe'
  | 'singleTarget'
  | 'backlineAccess'
  | 'summoner'
  | 'armorReduction'
  | 'debuff'
  | 'buffer'
  | 'scaling'
  | 'spellcaster'
  | 'attacker'
  | 'slowStart';

export const TRAIT_LABELS: Record<Trait, string> = {
  frontline: 'Melee frontline',
  backline: 'Ranged backline',
  tank: 'Tanky',
  armored: 'High armor',
  magicResistant: 'Magic resistance',
  healer: 'Healing',
  cc: 'Crowd control',
  hardStun: 'Stun',
  silence: 'Silence',
  displacement: 'Hook / displacement',
  manaBurn: 'Mana burn',
  aoe: 'Area damage',
  singleTarget: 'Single-target damage',
  backlineAccess: 'Reaches the backline',
  summoner: 'Summons units',
  armorReduction: 'Armor reduction',
  debuff: 'Debuffs',
  buffer: 'Buffs allies',
  scaling: 'Ramps up over time',
  spellcaster: 'Spell damage',
  attacker: 'Attack damage',
  slowStart: 'Slow to act',
};

// The game's own hint tags (#dac_hero_hint_*) mapped to traits.
const HINT_TRAITS: Record<string, Trait[]> = {
  tanky: ['tank'],
  self_shield: ['tank'],
  explosive_shield: ['buffer'],
  magic_immune_with_ability: ['magicResistant'],
  healer: ['healer'],
  healer_single: ['healer'],
  omni_heal: ['healer'],
  group_stun: ['cc', 'hardStun'],
  strong_single_stun: ['cc', 'hardStun'],
  aoe_ministun: ['cc', 'hardStun', 'aoe'],
  freezes_enemies: ['cc'],
  silences: ['cc', 'silence'],
  doom_silence: ['cc', 'silence'],
  hooks_enemies: ['cc', 'displacement'],
  void_cube: ['cc'],
  walrus: ['cc'],
  mana_break: ['manaBurn'],
  aoe_damage: ['aoe'],
  high_group_damage: ['aoe'],
  close_aoe_damage: ['aoe'],
  pbaoe_damage: ['aoe'],
  cone_damage: ['aoe'],
  line_damage: ['aoe'],
  chaining_damage_spell: ['aoe'],
  cleave_attack: ['aoe'],
  attacks_bounce: ['aoe'],
  high_single_target_damage: ['singleTarget'],
  culling_blade: ['singleTarget'],
  life_stealer_attack: ['singleTarget'],
  legion_commander: ['singleTarget'],
  ramping_damage: ['scaling'],
  transforms: ['scaling'],
  jumping_movement: ['backlineAccess'],
  teleport_movement: ['backlineAccess'],
  summons_strong_ally: ['summoner'],
  serpent_wards: ['summoner'],
  natures_prophet: ['summoner'],
  venomancer: ['summoner'],
  single_target_armor_down: ['armorReduction'],
  wide_debuff: ['armorReduction', 'debuff'],
  strong_single_debuff: ['debuff'],
  nearby_allies_attack_faster: ['buffer'],
  buffs_ally_with_cleave: ['buffer'],
  long_cast_time: ['slowStart'],
  attacks_slowly: ['slowStart'],
};

// Alliance keyword ids used for trait inference.
export const KW = {
  assassin: 15,
  mage: 20,
  magus: 49,
  hunter: 18,
  swordsman: 45,
  warrior: 24,
  knight: 19,
  brawny: 34,
  summoner: 39,
  healer: 53,
} as const;

const SPELL_HINTS = new Set(['aoe_damage', 'high_group_damage', 'chaining_damage_spell', 'line_damage']);

export interface HeroProfile {
  id: number;
  name: string;
  tier: number;
  cost: number;
  keywords: number[];
  hints: string[];
  traits: Set<Trait>;
  melee: boolean;
  range: number;
  maxMana: number;
  /** Per star level (index 0 = 1★). */
  dps: number[];
  /** Average damage per attack at 1★. */
  hitDamage: number;
  health: number[];
  armor: number;
  magicResist: number;
  /** Physical effective HP at 1★, used to compare durability. */
  ehp: number;
  abilities: string[];
}

const at = (value: number | number[] | undefined, i: number): number => {
  if (Array.isArray(value)) return value[Math.min(i, value.length - 1)] ?? 0;
  return value ?? 0;
};

export const armorReduction = (armor: number): number => (0.06 * armor) / (1 + 0.06 * Math.abs(armor));

const buildProfile = (h: HeroData): HeroProfile => {
  const hints = (h.hintWords ?? []).map((w) => w.replace(/^#dac_hero_hint_/, ''));
  const traits = new Set<Trait>();
  for (const hint of hints) for (const t of HINT_TRAITS[hint] ?? []) traits.add(t);

  const melee = (h.attackRange ?? 1) <= 1;
  traits.add(melee ? 'frontline' : 'backline');

  const dps = [0, 1, 2].map((i) => {
    const dmg = (at(h.damageMin, i) + at(h.damageMax, i)) / 2;
    const rate = at(h.attackRate as number | number[], i) || 1;
    return dmg / rate;
  });
  const health = [0, 1, 2].map((i) => at(h.health, i));
  const armor = at(h.armor, 0);
  const magicResist = at(h.magicResist, 0);
  const ehp = (health[0] ?? 0) / (1 - armorReduction(armor));

  if (armor >= 10) traits.add('armored');
  if (magicResist >= 20) traits.add('magicResistant');
  if (melee && ((health[0] ?? 0) >= 1400 || armor >= 10)) traits.add('tank');
  if (h.keywords?.includes(KW.assassin)) traits.add('backlineAccess');
  if (h.keywords?.includes(KW.summoner)) traits.add('summoner');
  if (h.keywords?.includes(KW.healer)) traits.add('healer');

  const spell =
    h.keywords?.some((k) => k === KW.mage || k === KW.magus) || hints.some((w) => SPELL_HINTS.has(w));
  if (spell) traits.add('spellcaster');
  const attackAlliance = h.keywords?.some(
    (k) => k === KW.hunter || k === KW.swordsman || k === KW.assassin || k === KW.warrior
  );
  if (!spell || attackAlliance || (dps[0] ?? 0) >= 45) traits.add('attacker');

  return {
    id: h.id,
    name: getHeroName(h),
    tier: h.draftTier,
    cost: h.goldCost,
    keywords: h.keywords ?? [],
    hints,
    traits,
    melee,
    range: h.attackRange ?? 1,
    maxMana: h.maxmana ?? 0,
    dps,
    hitDamage: (at(h.damageMin, 0) + at(h.damageMax, 0)) / 2,
    health,
    armor,
    magicResist,
    ehp,
    abilities: h.abilities ?? [],
  };
};

/** Profiles for every draftable hero (no underlords, contraptions or summons). */
export const buildHeroProfiles = (heroesData: HeroesData | null): Map<number, HeroProfile> => {
  const map = new Map<number, HeroProfile>();
  if (!heroesData?.heroes) return map;
  for (const h of Object.values(heroesData.heroes)) {
    if (!h.keywords?.length || h.id >= 1000 || !h.goldCost || map.has(h.id)) continue;
    map.set(h.id, buildProfile(h));
  }
  return map;
};

/** Rough unit strength used to rank threats: tier and star level dominate in Underlords. */
export const unitPower = (p: HeroProfile, rank: number): number => p.tier * Math.pow(2.2, Math.max(0, rank - 1));
