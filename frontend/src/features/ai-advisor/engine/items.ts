/**
 * Item advice from items.json (set_balance). Only items without a content_enable_group are
 * legal in the configured game version - "rotation" items were rotated out of the pool.
 * Hard restrictions come from the data: requires_ability, ranged_only.
 */
import { ITEM_NAMES } from '@/utils/itemNames';
import type { ItemData, ItemsData } from '@/utils/itemHelpers';
import { getKeywordBySynergyName } from '@/components/ui/SynergyDisplay/utils';
import { allianceName, allianceThresholds } from './alliances';
import type { HeroProfile } from './profiles';
import type { ItemStatCategory, TeamAnalysis } from './team';

export type ItemKind = 'offensive' | 'defensive' | 'support' | 'hat' | 'placeable';

export interface GameItem {
  id: number;
  key: string;
  name: string;
  tier: number;
  kind: ItemKind;
  icon: string;
  raw: ItemData;
  stats: Set<ItemStatCategory>;
  /** Alliance granted by a hat item. */
  grantsKeyword: number | null;
}

const KIND: Record<string, ItemKind> = {
  equipment_offensive: 'offensive',
  equipment_defensive: 'defensive',
  equipment_support: 'support',
  equipment_hat: 'hat',
  placeable: 'placeable',
};

const prettify = (key: string) =>
  key
    .replace(/_(new|rot\d+)$/, '')
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

const statCategories = (item: ItemData): Set<ItemStatCategory> => {
  const stats = new Set<ItemStatCategory>();
  for (const key of Object.keys(item)) {
    // offensive_/defensive_/support_ fields are separate bonuses, not the item's base stats.
    if (/^(offensive|defensive|support)_/.test(key)) continue;
    if (/armor|block_damage|evasion/.test(key) && !/armor_reduction|minus_armor/.test(key)) stats.add('armor');
    if (/magical_resist|magic_resist|magic_immune/.test(key)) stats.add('magicResist');
    if (/health_bonus|bonus_health|extra_lives/.test(key)) stats.add('health');
    if (/heal(?!th)|regen|lifesteal/.test(key)) stats.add('heal');
  }
  return stats;
};

/** Items that can be found in the configured game version (or every item, to look up owned ones). */
export const getLegalItems = (itemsData: ItemsData | null, includeRotatedOut = false): GameItem[] => {
  const set = itemsData?.set_balance ?? itemsData?.set_base;
  if (!set) return [];
  const items: GameItem[] = [];
  for (const [key, item] of Object.entries(set)) {
    if (item.content_enable_group && !includeRotatedOut) continue;
    const kind = KIND[item.type as string];
    if (!kind) continue;
    const hatSynergy = typeof item.add_synergy_on_equip === 'string' ? item.add_synergy_on_equip : null;
    items.push({
      id: item.id,
      key,
      name: ITEM_NAMES[item.id] ?? prettify(key),
      tier: Number(item.tier) || 1,
      kind,
      icon: item.icon,
      raw: item,
      stats: statCategories(item),
      grantsKeyword: hatSynergy ? getKeywordBySynergyName(hatSynergy) : null,
    });
  }
  return items.sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
};

export interface ItemContext {
  /** Profiles of all heroes, to rank DPS and durability fairly. */
  allProfiles: HeroProfile[];
  /** Alliance counts of the team the hero belongs to (for hats). */
  teamKeywordCounts?: Map<number, number>;
  /** Enemy teams, so items answering their threats rank higher. */
  enemies?: TeamAnalysis[];
}

export interface ItemScore {
  item: GameItem;
  score: number; // 0..1
  legal: boolean;
  reasons: string[];
  priority: 'S' | 'A' | 'B' | 'C';
}

export const priorityOf = (score: number): ItemScore['priority'] =>
  score >= 0.85 ? 'S' : score >= 0.7 ? 'A' : score >= 0.55 ? 'B' : 'C';

const rankIn = (value: number, values: number[]): number => {
  if (values.length === 0) return 0.5;
  const below = values.filter((v) => v < value).length;
  return below / values.length;
};

export const scoreItemForHero = (item: GameItem, hero: HeroProfile, ctx: ItemContext): ItemScore => {
  const raw = item.raw;
  const reasons: string[] = [];
  const result = (score: number, legal = true): ItemScore => {
    const s = Math.max(0, Math.min(1, score));
    return { item, score: legal ? s : 0, legal, reasons, priority: priorityOf(legal ? s : 0) };
  };

  if (raw.ranged_only && hero.melee) {
    reasons.push('Ranged heroes only');
    return result(0, false);
  }
  if (raw.requires_ability && hero.maxMana <= 0) {
    reasons.push('Needs a hero with a castable ability');
    return result(0, false);
  }

  const dpsRank = rankIn(hero.dps[0] ?? 0, ctx.allProfiles.map((p) => p.dps[0] ?? 0));
  const ehpRank = rankIn(hero.ehp, ctx.allProfiles.map((p) => p.ehp));
  const isAttacker = hero.traits.has('attacker');
  const isCaster = hero.maxMana > 0 && (hero.traits.has('spellcaster') || hero.traits.has('cc') || hero.traits.has('healer'));
  let score = 0.2;

  switch (item.kind) {
    case 'offensive':
      score += 0.4 * dpsRank;
      if (dpsRank >= 0.6) reasons.push(`High attack damage for its tier (top ${Math.round((1 - dpsRank) * 100)}%)`);
      break;
    case 'defensive':
      score += hero.melee ? 0.25 + 0.25 * ehpRank : 0.1 * ehpRank;
      reasons.push(hero.melee ? 'Frontline hero takes the most hits' : 'Backline heroes get less value from defensive items');
      break;
    case 'support':
      score += 0.15;
      break;
    case 'hat': {
      const kw = item.grantsKeyword;
      if (kw === null) break;
      if (hero.keywords.includes(kw)) {
        reasons.push(`${hero.name} is already ${allianceName(kw)}`);
        return result(0.05);
      }
      const have = ctx.teamKeywordCounts?.get(kw) ?? 0;
      const next = allianceThresholds(kw).find((t) => t > have);
      if (next && have + 1 >= next) {
        score += 0.6;
        reasons.push(`Adds ${allianceName(kw)} and activates it (${have + 1}/${next})`);
      } else if (next && have > 0) {
        score += 0.25;
        reasons.push(`Adds ${allianceName(kw)} (${have + 1}/${next})`);
      } else {
        reasons.push(`Adds ${allianceName(kw)} - little value without other ${allianceName(kw)} heroes`);
      }
      break;
    }
    case 'placeable':
      return result(0, false);
  }

  if (raw.aiPrefAttackSpeed || raw.aiPrefAttackDPS) {
    if (isAttacker) {
      score += 0.2 * dpsRank;
      if (dpsRank >= 0.5) reasons.push('Works best on attack-based heroes');
    } else score -= 0.15;
  }
  if (raw.aiRequiresAbility) {
    if (isCaster) {
      score += 0.25;
      reasons.push('Boosts the hero\'s ability');
    } else score -= 0.2;
  }
  if (raw.aiIsMelee) {
    if (hero.melee) {
      score += 0.1;
      reasons.push('Built for melee heroes');
    } else {
      score -= 0.3;
      reasons.push('Meant for melee heroes');
    }
  }
  if (raw.aiAura) {
    if (hero.melee || hero.traits.has('tank')) {
      score += 0.1;
      reasons.push('Aura - best on a durable unit in the middle of your board');
    }
  }
  if (raw.aiSkip) {
    score -= 0.1;
    reasons.push('Situational item');
  }

  for (const enemy of ctx.enemies ?? []) {
    for (const rule of enemy.threats) {
      const helps = rule.itemStats?.filter((s) => item.stats.has(s)) ?? [];
      if (helps.length) {
        score += 0.08;
        const reason = `Helps against: ${rule.threat.toLowerCase()}`;
        if (!reasons.includes(reason)) reasons.push(reason);
      }
    }
  }

  score += (item.tier - 1) * 0.02;
  return result(score);
};

/** Best legal items for a hero, highest score first. */
export const bestItemsForHero = (hero: HeroProfile, items: GameItem[], ctx: ItemContext, limit = 6): ItemScore[] =>
  items
    .filter((i) => i.kind !== 'placeable')
    .map((i) => scoreItemForHero(i, hero, ctx))
    .filter((s) => s.legal)
    .sort((a, b) => b.score - a.score || b.item.tier - a.item.tier)
    .slice(0, limit);

/** Best holders for one item among a set of heroes. */
export const bestHoldersForItem = (item: GameItem, heroes: HeroProfile[], ctx: ItemContext, limit = 3): { hero: HeroProfile; score: ItemScore }[] =>
  heroes
    .map((hero) => ({ hero, score: scoreItemForHero(item, hero, ctx) }))
    .filter((x) => x.score.legal)
    .sort((a, b) => b.score.score - a.score.score)
    .slice(0, limit);
