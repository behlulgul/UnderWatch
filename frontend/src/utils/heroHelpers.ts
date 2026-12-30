// Hero data structure types
export interface HeroData {
  // Core identification
  id: number;
  dota_unit_name: string;
  displayName: string;
  texturename: string;
  
  // Stats that scale with star level (arrays)
  damageMin: number[];
  damageMax: number[];
  health: number[];
  armor: number | number[];
  magicResist: number | number[];
  
  // Combat stats
  attackAnimationPoint: number;
  attackRange: number;
  attackRate: number | number[];
  movespeed: number;
  maxmana: number;
  
  // Game mechanics
  draftTier: number;
  goldCost: number;
  keywords: number[];
  
  // Abilities and hints
  abilities: string[];
  extra_abilities?: string[];
  hintWords: string[];
  
  // Visual and audio
  model: string;
  model_scale: number | number[];
  soundSet: string;
  healthBarOffset: number;
  
  // Optional fields that some heroes have
  projectile_speed?: number;
  projectile_model?: string;
  baseclass?: string | null;
  assassin_modifier?: string | null;
  aiAura?: boolean;
  aiPassiveAbility?: boolean;
  prevent_mana_items?: number | number[];
  precache?: string[];
  content_enable_group?: string | null;
}

export interface HeroesData {
  heroes: {
    [heroName: string]: HeroData;
  };
}

/** Official English names keyed by unit id (the game data only ships localization keys). */
export const HERO_NAMES: Record<number, string> = {
  // Tier 1
  11: 'Anti-Mage',
  9: 'Batrider',
  6: 'Bounty Hunter',
  13: 'Crystal Maiden',
  112: 'Dazzle',
  5: 'Drow Ranger',
  2: 'Enchantress',
  52: 'Lich',
  111: 'Magnus',
  31: 'Phantom Assassin',
  113: 'Shadow Demon',
  20: 'Slardar',
  125: 'Snapfire',
  4: 'Tusk',
  131: 'Vengeful Spirit',
  27: 'Venomancer',
  // Tier 2
  109: 'Bristleback',
  21: 'Chaos Knight',
  123: 'Earth Spirit',
  15: 'Juggernaut',
  41: 'Kunkka',
  97: 'Legion Commander',
  24: 'Luna',
  132: 'Meepo',
  25: "Nature's Prophet",
  81: 'Pudge',
  17: 'Queen of Pain',
  133: 'Spirit Breaker',
  121: 'Storm Spirit',
  30: 'Windranger',
  // Tier 3
  32: 'Abaddon',
  46: 'Alchemist',
  14: 'Beastmaster',
  122: 'Ember Spirit',
  114: 'Lifestealer',
  26: 'Lycan',
  28: 'Omniknight',
  18: 'Puck',
  8: 'Shadow Shaman',
  34: 'Slark',
  134: 'Spectre',
  36: 'Terrorblade',
  22: 'Treant Protector',
  // Tier 4
  130: 'Death Prophet',
  40: 'Doom',
  39: 'Lina',
  50: 'Lone Druid',
  86: 'Mirana',
  135: 'Pangolier',
  136: 'Rubick',
  110: 'Sven',
  45: 'Templar Assassin',
  53: 'Tidehunter',
  37: 'Viper',
  124: 'Void Spirit',
  // Tier 5
  1: 'Axe',
  49: 'Dragon Knight',
  96: 'Faceless Void',
  43: 'Keeper of the Light',
  48: 'Medusa',
  42: 'Troll Warlord',
  137: 'Wraith King',
  // Underlords
  1001: 'Anessix',
  1002: 'Jull',
  1003: 'Enno',
  1004: 'Hobgen',
  // Contraptions
  117: 'Target Dummy',
  127: 'Mango Tree',
  143: 'Barricade',
};

/** Fallback for units missing from HERO_NAMES: "#dac_hero_name_storm_spirit" -> "Storm Spirit". */
const nameFromKey = (key: string): string =>
  key
    .replace(/^#dac_(hero|contraption)_name_/, '')
    .replace(/^npc_dota_hero_/, '')
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

/** English display name for a hero. */
export const getHeroName = (hero: Pick<HeroData, 'id' | 'displayName' | 'dota_unit_name'> | null | undefined): string => {
  if (!hero) return 'Unknown Hero';
  return HERO_NAMES[hero.id] ?? (nameFromKey(hero.displayName || hero.dota_unit_name || '') || 'Unknown Hero');
};

/** English display name for a unit id (falls back to the hero data, then "#id"). */
export const getHeroNameById = (unitId: number, heroesData?: HeroesData | null): string => {
  if (HERO_NAMES[unitId]) return HERO_NAMES[unitId];
  const hero = heroesData?.heroes ? Object.values(heroesData.heroes).find((h) => h.id === unitId) : undefined;
  return hero ? getHeroName(hero) : `#${unitId}`;
};

export const FALLBACK_HERO_ICON = '/icons/hero_icons_scaled_56x56/npc_dota_hero_abaddon_png.png';

/** Small square in-game icon (used for underlords and as a fallback). */
export const getLegacyHeroIconPath = (dotaUnitName: string): string =>
  `/icons/hero_icons_scaled_56x56/${dotaUnitName}_png.png`;

/** High-resolution portrait (142x188, from the Dota Underlords wiki). Only regular heroes have one. */
export const getHeroPortraitPath = (dotaUnitName: string): string =>
  `/icons/hero_portraits/${dotaUnitName}.png`;

// Helper function to get hero icon path from unit ID
export const getHeroIconPath = (unitId: number, heroesData: HeroesData | null): string => {
  if (!heroesData || !heroesData.heroes) {
    return FALLBACK_HERO_ICON;
  }
  
  // Check if this is a contraption unit
  const contraptionIds = [117, 143, 127];
  if (contraptionIds.includes(unitId)) {
    // Map contraption IDs to their image files
    const contraptionImageMap: { [key: number]: string } = {
      117: 'build_target_dummy_psd.png',
      143: 'build_barricade_psd.png',
      127: 'build_mango_tree_psd.png'
    };
    return `/icons/items/${contraptionImageMap[unitId]}`;
  }
  
  // Find hero by ID and return dota_unit_name
  for (const [, heroData] of Object.entries(heroesData.heroes)) {
    if (heroData.id === unitId) {
      // Underlords (id > 1000) have no wiki portrait
      return unitId > 1000
        ? getLegacyHeroIconPath(heroData.dota_unit_name)
        : getHeroPortraitPath(heroData.dota_unit_name);
    }
  }
  
  return FALLBACK_HERO_ICON;
};

// Helper function to get star icon path
export const getStarIconPath = (rank: number): string => {
  const starRank = Math.min(rank, 3);
  return `/icons/UI_icons/star_icons/star_rank${starRank}_psd.png`;
};

// Helper function to get hero tier from unit ID
export const getHeroTier = (unitId: number, heroesData: HeroesData | null): number => {
  if (!heroesData || !heroesData.heroes) {
    return 1; // Default tier if no data available
  }
  
  // Find hero by ID and return draftTier
  for (const [, heroData] of Object.entries(heroesData.heroes)) {
    if (heroData.id === unitId) {
      return heroData.draftTier;
    }
  }
  
  return 1; // Default tier if hero not found
};

// Helper function to get tier glow CSS class
export const getTierGlowClass = (tier: number): string => {
  const tierNumber = Math.min(Math.max(tier, 1), 5); // Clamp between 1-5
  return `hero-image--tier-${tierNumber}`;
};