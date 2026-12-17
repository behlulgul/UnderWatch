import {
  BUILD_DIFFICULTIES,
  BUILD_PLAYSTYLES,
  BUILD_TIERS,
  UNDERLORDS,
  type Build,
  type BuildUnit,
} from '@/types';
import { HERO_NAMES, getHeroName, type HeroData, type HeroesData } from '@/utils/heroHelpers';
import { ITEM_NAMES } from '@/utils/itemNames';
import { MAX_BUILD_UNITS } from '@/utils/buildHelpers';
import { getSynergyNameByKeyword } from '@/components/ui/SynergyDisplay/utils';

/**
 * Build import format (what ChatGPT is asked to produce):
 *
 * {
 *   "builds": [
 *     {
 *       "name": "Warrior Knights",
 *       "description": "Short game plan",
 *       "tier": "S", "difficulty": "Medium", "playstyle": "Aggressive",
 *       "underlord": "Hobgen",
 *       "items": ["Blink Dagger", "Mekansm"],
 *       "heroes": [
 *         { "hero": "Tusk", "stars": 2, "row": 1, "col": 4, "core": true, "buyAtLevel": 4, "upgradeAtLevel": 5, "rollPriority": 1 },
 *         "Lich"
 *       ],
 *       "levelingStrategy": { "level5": { "goal": "Upgrade core", "buy": ["Tusk"], "roll": "Situational" } },
 *       "flexible": ["Slardar"]
 *     }
 *   ]
 * }
 *
 * - row: 1 = front line (closest to the enemy) ... 4 = back line. col: 1-8 (left to right).
 * - stars is the target star level. row/col/stars and all build-guide fields are optional;
 *   heroes without a position are placed automatically (front rows first).
 * - A single build object or a plain array of builds is accepted too, as is JSON wrapped in prose or ``` fences.
 */

export const BOARD_ROWS = 4;
export const BOARD_COLS = 8;

// Common nicknames that don't match the official name or the internal unit name.
const HERO_ALIASES: Record<string, string> = {
  am: 'Anti-Mage',
  bh: 'Bounty Hunter',
  cm: 'Crystal Maiden',
  pa: 'Phantom Assassin',
  sd: 'Shadow Demon',
  venge: 'Vengeful Spirit',
  bb: 'Bristleback',
  ck: 'Chaos Knight',
  lc: 'Legion Commander',
  np: "Nature's Prophet",
  furion: "Nature's Prophet",
  prophet: "Nature's Prophet",
  qop: 'Queen of Pain',
  sb: 'Spirit Breaker',
  wr: 'Windranger',
  windrunner: 'Windranger',
  bm: 'Beastmaster',
  naix: 'Lifestealer',
  omni: 'Omniknight',
  ss: 'Shadow Shaman',
  tb: 'Terrorblade',
  treant: 'Treant Protector',
  dp: 'Death Prophet',
  ld: 'Lone Druid',
  potm: 'Mirana',
  pango: 'Pangolier',
  ta: 'Templar Assassin',
  tide: 'Tidehunter',
  dk: 'Dragon Knight',
  fv: 'Faceless Void',
  faceless: 'Faceless Void',
  kotl: 'Keeper of the Light',
  keeper: 'Keeper of the Light',
  troll: 'Troll Warlord',
  wk: 'Wraith King',
  skeletonking: 'Wraith King',
  magnataur: 'Magnus',
  doombringer: 'Doom',
};

const normalize = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Heroes that can be placed in a build (excludes underlords, contraptions and items). */
export const getBuildableHeroes = (heroesData: HeroesData | null): HeroData[] => {
  if (!heroesData?.heroes) return [];
  const seen = new Set<number>();
  return Object.values(heroesData.heroes).filter((h) => {
    if (!h.keywords?.length || h.id >= 1000 || seen.has(h.id)) return false;
    seen.add(h.id);
    return true;
  });
};

/** Returns a resolver that maps a free-form hero name to a unit id (or null). */
export const createHeroResolver = (heroesData: HeroesData | null) => {
  const heroes = getBuildableHeroes(heroesData);
  const byName = new Map<string, number>();
  const add = (name: string | undefined, id: number) => {
    const key = name ? normalize(name) : '';
    if (key && !byName.has(key)) byName.set(key, id);
  };

  for (const h of heroes) {
    add(getHeroName(h), h.id);
    add(HERO_NAMES[h.id], h.id);
    add(h.dota_unit_name?.replace(/^npc_dota_hero_/, ''), h.id);
  }
  const idByOfficialName = new Map(heroes.map((h) => [normalize(getHeroName(h)), h.id]));
  for (const [alias, official] of Object.entries(HERO_ALIASES)) {
    const id = idByOfficialName.get(normalize(official));
    if (id !== undefined) add(alias, id);
  }

  return (rawName: string): number | null => {
    const key = normalize(rawName);
    if (!key) return null;
    const exact = byName.get(key);
    if (exact !== undefined) return exact;
    // Unique partial match, e.g. "Treant Prot" -> Treant Protector, "Keeper of Light" -> Keeper of the Light.
    const candidates = new Set<number>();
    for (const [name, id] of byName) {
      if ((key.length >= 3 && name.startsWith(key)) || (name.length >= 4 && key.startsWith(name))) {
        candidates.add(id);
      }
    }
    return candidates.size === 1 ? ([...candidates][0] ?? null) : null;
  };
};

/** Pull the JSON value out of a ChatGPT answer (handles ``` fences and surrounding text). */
export const extractJson = (text: string): unknown => {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Paste the builds first.');

  const candidates: string[] = [];
  const fence = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(trimmed))) {
    if (match[1]) candidates.push(match[1]);
  }
  candidates.push(trimmed);
  const firstBrace = trimmed.search(/[[{]/);
  if (firstBrace >= 0) {
    const closing = trimmed[firstBrace] === '{' ? '}' : ']';
    const last = trimmed.lastIndexOf(closing);
    if (last > firstBrace) candidates.push(trimmed.slice(firstBrace, last + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate.trim());
    } catch {
      try {
        // Tolerate trailing commas in otherwise invalid chat-generated JSON.
        return JSON.parse(candidate.trim().replace(/,\s*([}\]])/g, '$1'));
      } catch {
        // try the next candidate
      }
    }
  }
  throw new Error('Could not read the text as JSON. Ask ChatGPT to answer with only the JSON block.');
};

const toInt = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  if (typeof value === 'string') {
    const n = parseInt(value, 10);
    return Number.isNaN(n) ? null : n;
  }
  return null;
};

const toBool = (value: unknown): boolean =>
  value === true || (typeof value === 'string' && ['true', 'yes', '1'].includes(value.trim().toLowerCase()));

/** Accepts a JSON array of strings or a comma-separated string. */
const toStringList = (value: unknown): string[] => {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return raw.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter(Boolean);
};

/** Case-insensitive match against a fixed option list ("s tier" -> "S", "aggro" stays unmatched). */
const matchOption = <T extends string>(value: unknown, options: readonly T[]): T | null => {
  if (typeof value !== 'string') return null;
  const key = normalize(value.replace(/\btier\b/i, ''));
  return options.find((o) => normalize(o) === key) ?? null;
};

const ITEM_NAME_BY_KEY = new Map(Object.values(ITEM_NAMES).map((name) => [normalize(name), name]));

type BuildMeta = Pick<
  Build,
  | 'tier'
  | 'difficulty'
  | 'playstyle'
  | 'underlord'
  | 'underlordPosition'
  | 'underlordStyle'
  | 'underlordReason'
  | 'underlordAlternatives'
  | 'items'
  | 'flexibleHeroes'
  | 'levelingStrategy'
  | 'metadata'
  | 'featured'
>;

/** Underlord abilities in the configured game version, used to check imported "fighting styles". */
export interface ImportOptions {
  underlordAbilities?: { name: string; enabled: string[]; disabled: string[] }[];
}

const parsePosition = (raw: unknown): { row: number; col: number } | null | 'invalid' => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const row = toInt(r.row);
  const col = toInt(r.col ?? r.column);
  if (row !== null && col !== null && row >= 1 && row <= BOARD_ROWS && col >= 1 && col <= BOARD_COLS) return { row, col };
  return 'invalid';
};

const matchUnderlord = (value: unknown) => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const key = normalize(value);
  return UNDERLORDS.find((u) => key.startsWith(normalize(u))) ?? null;
};

/**
 * Check a free-text fighting style ("Damage Support - Enthrall") against the underlord's abilities:
 * the game data has no fighting-style ids, only abilities, so this is the closest verifiable check.
 */
const checkStyle = (underlord: string, style: string, options: ImportOptions, warnings: string[]) => {
  const info = options.underlordAbilities?.find((u) => u.name === underlord);
  if (!info) return;
  const text = normalize(style);
  const disabled = info.disabled.filter((a) => normalize(a) && text.includes(normalize(a)));
  const enabled = info.enabled.filter((a) => normalize(a) && text.includes(normalize(a)));
  if (disabled.length) {
    warnings.push(`${underlord} "${style}": ${disabled.join(', ')} is disabled in this game version - this style can't be used as written.`);
  } else if (!enabled.length) {
    warnings.push(`${underlord} "${style}": not a game ability name - kept as an unverified note (available: ${info.enabled.join(', ')}).`);
  }
};

const parseBuildMeta = (
  obj: Record<string, unknown>,
  resolveHero: (name: string) => number | null,
  unitIds: Set<number>,
  warnings: string[],
  options: ImportOptions = {}
): BuildMeta => {
  const meta: BuildMeta = {};

  if (typeof obj.featured === 'boolean') meta.featured = obj.featured;

  const pick = <T extends string>(field: string, options: readonly T[]): T | undefined => {
    if (obj[field] === undefined || obj[field] === null || obj[field] === '') return undefined;
    const matched = matchOption(obj[field], options);
    if (!matched) warnings.push(`${field} "${String(obj[field])}" is not one of ${options.join(' / ')} - ignored.`);
    return matched ?? undefined;
  };
  meta.tier = pick('tier', BUILD_TIERS);
  meta.difficulty = pick('difficulty', BUILD_DIFFICULTIES);
  meta.playstyle = pick('playstyle', BUILD_PLAYSTYLES);

  // Accepts "Hobgen" or { "recommended": "Hobgen", "fightingStyle": "...", "position": {...}, "reason": "...", "alternatives": [...] }.
  const rawUnderlord = obj.underlord as unknown;
  const underlordObj =
    rawUnderlord && typeof rawUnderlord === 'object' ? (rawUnderlord as Record<string, unknown>) : null;
  const underlordName = typeof rawUnderlord === 'string' ? rawUnderlord : (underlordObj?.recommended ?? underlordObj?.name ?? underlordObj?.hero);
  if (typeof underlordName === 'string' && underlordName.trim()) {
    const underlord = matchUnderlord(underlordName);
    if (underlord) meta.underlord = underlord;
    else warnings.push(`Unknown underlord "${underlordName}" (use ${UNDERLORDS.join(' / ')}) - ignored.`);
  }
  const pos = parsePosition(obj.underlordPosition ?? underlordObj?.position);
  if (meta.underlord && pos === 'invalid') warnings.push('Underlord position is outside the board (rows 1-4, cols 1-8) - ignored.');
  else if (meta.underlord && pos && pos !== 'invalid') meta.underlordPosition = pos;

  if (meta.underlord && underlordObj) {
    const style = underlordObj.fightingStyle ?? underlordObj.style;
    if (typeof style === 'string' && style.trim()) {
      meta.underlordStyle = style.trim();
      checkStyle(meta.underlord, meta.underlordStyle, options, warnings);
    }
    if (typeof underlordObj.reason === 'string' && underlordObj.reason.trim()) meta.underlordReason = underlordObj.reason.trim();
    if (Array.isArray(underlordObj.alternatives)) {
      const alternatives: NonNullable<Build['underlordAlternatives']> = [];
      for (const alt of underlordObj.alternatives) {
        const a = (typeof alt === 'string' ? { hero: alt } : alt) as Record<string, unknown> | null;
        const name = matchUnderlord(a?.hero ?? a?.name ?? a?.recommended);
        if (!a || !name) {
          warnings.push('Skipped an alternative underlord that is not Anessix / Enno / Hobgen / Jull.');
          continue;
        }
        if (name === meta.underlord || alternatives.some((x) => x.name === name)) continue;
        const altPos = parsePosition(a.position);
        const altStyle = typeof (a.fightingStyle ?? a.style) === 'string' ? String(a.fightingStyle ?? a.style).trim() : undefined;
        if (altStyle) checkStyle(name, altStyle, options, warnings);
        alternatives.push({
          name,
          ...(altStyle ? { style: altStyle } : {}),
          ...(altPos && altPos !== 'invalid' ? { position: altPos } : {}),
          ...(typeof a.reason === 'string' && a.reason.trim() ? { reason: a.reason.trim() } : {}),
        });
      }
      if (alternatives.length) meta.underlordAlternatives = alternatives;
    }
  }

  const items = toStringList(obj.items).map((item) => {
    const canonical = ITEM_NAME_BY_KEY.get(normalize(item));
    if (!canonical) warnings.push(`Item "${item}" not recognised - kept as written.`);
    return canonical ?? item;
  });
  if (items.length) meta.items = [...new Set(items)];

  const flexible: number[] = [];
  for (const name of toStringList(obj.flexible ?? obj.flexibleHeroes ?? obj.alternatives)) {
    const id = resolveHero(name);
    if (id === null) warnings.push(`Unknown flexible hero "${name}" - skipped.`);
    else if (!unitIds.has(id) && !flexible.includes(id)) flexible.push(id);
  }
  if (flexible.length) meta.flexibleHeroes = flexible;

  if (obj.levelingStrategy !== undefined) {
    if (!obj.levelingStrategy || typeof obj.levelingStrategy !== 'object' || Array.isArray(obj.levelingStrategy)) {
      warnings.push('levelingStrategy must be an object - ignored.');
    } else {
      const strategy: NonNullable<Build['levelingStrategy']> = {};
      for (const [key, value] of Object.entries(obj.levelingStrategy)) {
        if (!/^level(?:[1-9]|10)$/.test(key) || !value || typeof value !== 'object' || Array.isArray(value)) {
          warnings.push(`Invalid leveling strategy step "${key}" - ignored.`);
          continue;
        }
        const step = value as Record<string, unknown>;
        if (typeof step.goal !== 'string' || !step.goal.trim() ||
            !Array.isArray(step.buy) || !step.buy.every((item) => typeof item === 'string') ||
            !(typeof step.roll === 'boolean' || (typeof step.roll === 'string' && step.roll.trim()))) {
          warnings.push(`Invalid leveling strategy step "${key}" (goal, buy and roll required) - ignored.`);
          continue;
        }
        strategy[key as `level${number}`] = { goal: step.goal.trim(), buy: toStringList(step.buy), roll: step.roll };
      }
      if (Object.keys(strategy).length) meta.levelingStrategy = strategy;
    }
  }

  if (obj.metadata && typeof obj.metadata === 'object' && !Array.isArray(obj.metadata)) {
    const raw = obj.metadata as Record<string, unknown>;
    meta.metadata = { verified: false };
    for (const key of ['gameVersion', 'gameMode', 'source', 'sourceDate', 'lastValidated'] as const) {
      if (typeof raw[key] === 'string' && raw[key].trim()) meta.metadata[key] = raw[key].trim();
    }
    if (raw.verified === true) warnings.push('Imported verification claims are untrusted; build kept unverified.');
  }
  for (const key of Object.keys(meta) as (keyof BuildMeta)[]) {
    if (meta[key] === undefined) delete meta[key];
  }
  return meta;
};

// Auto-placement order: front row first, centre columns first.
const COLUMN_ORDER = [3, 4, 2, 5, 1, 6, 0, 7];

export interface ImportedBuildPreview {
  build: Build;
  warnings: string[];
}

export interface BuildImportResult {
  builds: ImportedBuildPreview[];
  errors: string[];
}

const parseBuild = (
  raw: unknown,
  index: number,
  resolveHero: (name: string) => number | null,
  makeId: () => string,
  options: ImportOptions = {}
): { preview?: ImportedBuildPreview; error?: string } => {
  const label = `Build ${index + 1}`;
  if (!raw || typeof raw !== 'object') return { error: `${label}: not an object.` };
  const obj = raw as Record<string, unknown>;

  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : label;
  const description =
    typeof obj.description === 'string' && obj.description.trim() ? obj.description.trim() : undefined;
  const heroList = obj.heroes ?? obj.units ?? obj.team;
  if (!Array.isArray(heroList) || heroList.length === 0) {
    return { error: `${name}: "heroes" list is missing or empty.` };
  }

  const warnings: string[] = [];
  const taken = new Set<string>();
  const placed: BuildUnit[] = [];
  const unplaced: Omit<BuildUnit, 'position'>[] = [];
  // Build-level "core": ["Tusk", ...] list, as an alternative to per-hero "core": true.
  const coreIds = new Set(
    toStringList(obj.core ?? obj.coreHeroes)
      .map(resolveHero)
      .filter((id): id is number => id !== null)
  );

  for (const entry of heroList) {
    const heroObj = (typeof entry === 'string' ? { hero: entry } : entry) as Record<string, unknown> | null;
    const heroName = heroObj && (heroObj.hero ?? heroObj.name);
    if (!heroObj || typeof heroName !== 'string') {
      warnings.push('Skipped an entry without a hero name.');
      continue;
    }
    const unitId = resolveHero(heroName);
    if (unitId === null) {
      warnings.push(`Unknown hero "${heroName}" - skipped.`);
      continue;
    }
    if (placed.length + unplaced.length >= MAX_BUILD_UNITS) {
      warnings.push(`More than ${MAX_BUILD_UNITS} heroes - "${heroName}" skipped.`);
      continue;
    }

    let rank = toInt(heroObj.stars ?? heroObj.star ?? heroObj.rank) ?? 1;
    if (rank < 1 || rank > 3) {
      warnings.push(`"${heroName}": stars must be 1-3, using 1.`);
      rank = 1;
    }

    const core = toBool(heroObj.core) || coreIds.has(unitId);
    const extra: Partial<BuildUnit> = core ? { core: true } : {};
    if (heroObj.entindex !== undefined) {
      if (typeof heroObj.entindex === 'number' && Number.isInteger(heroObj.entindex) && heroObj.entindex >= 0) {
        extra.entindex = heroObj.entindex;
      } else warnings.push(`"${heroName}": invalid entindex - ignored.`);
    }
    if (heroObj.keywords !== undefined) {
      if (Array.isArray(heroObj.keywords) && heroObj.keywords.every((id: unknown) =>
        typeof id === 'number' && Number.isInteger(id) && id >= 0)) {
        extra.keywords = heroObj.keywords;
      } else warnings.push(`"${heroName}": invalid keywords - ignored.`);
    }
    if (heroObj.itemSlots !== undefined) {
      if (Array.isArray(heroObj.itemSlots) && heroObj.itemSlots.every((slot: unknown) => {
        if (!slot || typeof slot !== 'object') return false;
        const item = slot as Record<string, unknown>;
        return typeof item.item_id === 'number' && Number.isInteger(item.item_id) && item.item_id >= 0 &&
          typeof item.slot_index === 'number' && Number.isInteger(item.slot_index) && item.slot_index >= 0 &&
          (item.assigned_unit_entindex === undefined || item.assigned_unit_entindex === null ||
           (typeof item.assigned_unit_entindex === 'number' &&
            Number.isInteger(item.assigned_unit_entindex) && item.assigned_unit_entindex >= 0));
      })) {
        extra.items = heroObj.itemSlots;
      } else warnings.push(`"${heroName}": invalid item slots - ignored.`);
    }
    for (const field of ['buyAtLevel', 'upgradeAtLevel', 'rollPriority'] as const) {
      const value = heroObj[field];
      if (value === undefined) continue;
      const max = field === 'rollPriority' ? 3 : 10;
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
        warnings.push(`"${heroName}": ${field} must be an integer from 1 to ${max} - ignored.`);
      } else if (field === 'rollPriority') {
        extra.rollPriority = value as 1 | 2 | 3;
      } else {
        extra[field] = value;
      }
    }

    if (heroObj.benchCol !== undefined) {
      const benchCol = toInt(heroObj.benchCol);
      if (benchCol !== null && benchCol >= 1 && benchCol <= BOARD_COLS && !taken.has(`${benchCol - 1},-1`)) {
        taken.add(`${benchCol - 1},-1`);
        placed.push({ unit_id: unitId, position: { x: benchCol - 1, y: -1 }, rank, ...extra });
        continue;
      }
      warnings.push(`"${heroName}": bench position is invalid or taken - placed automatically.`);
    }

    const row = toInt(heroObj.row);
    const col = toInt(heroObj.col ?? heroObj.column);
    if (row !== null && col !== null) {
      const valid = row >= 1 && row <= BOARD_ROWS && col >= 1 && col <= BOARD_COLS;
      const y = BOARD_ROWS - row;
      const x = col - 1;
      if (valid && !taken.has(`${x},${y}`)) {
        taken.add(`${x},${y}`);
        placed.push({ unit_id: unitId, position: { x, y }, rank, ...extra });
        continue;
      }
      warnings.push(`"${heroName}": row ${row}, col ${col} is invalid or taken - placed automatically.`);
    }
    unplaced.push({ unit_id: unitId, rank, ...extra });
  }

  for (const unit of unplaced) {
    let position: { x: number; y: number } | null = null;
    for (let y = BOARD_ROWS - 1; y >= 0 && !position; y--) {
      for (const x of COLUMN_ORDER) {
        if (!taken.has(`${x},${y}`)) {
          position = { x, y };
          break;
        }
      }
    }
    if (!position) break;
    taken.add(`${position.x},${position.y}`);
    placed.push({ ...unit, position });
  }

  if (placed.length === 0) return { error: `${name}: none of the heroes could be recognised.` };

  const meta = parseBuildMeta(obj, resolveHero, new Set(placed.map((u) => u.unit_id)), warnings, options);
  const now = new Date().toISOString();
  return {
    preview: {
      build: { id: makeId(), name, description, ...meta, units: placed, createdAt: now, updatedAt: now },
      warnings,
    },
  };
};

/** Parse pasted text into builds. Never throws; problems are returned as errors/warnings. */
export const parseBuildImport = (
  text: string,
  heroesData: HeroesData | null,
  makeId: () => string,
  options: ImportOptions = {}
): BuildImportResult => {
  let data: unknown;
  try {
    data = extractJson(text);
  } catch (e) {
    return { builds: [], errors: [e instanceof Error ? e.message : String(e)] };
  }

  let rawBuilds: unknown[];
  if (Array.isArray(data)) {
    rawBuilds = data;
  } else if (data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).builds)) {
    rawBuilds = (data as { builds: unknown[] }).builds;
  } else {
    rawBuilds = [data];
  }

  const resolveHero = createHeroResolver(heroesData);
  const result: BuildImportResult = { builds: [], errors: [] };
  rawBuilds.forEach((raw, i) => {
    const { preview, error } = parseBuild(raw, i, resolveHero, makeId, options);
    if (preview) result.builds.push(preview);
    if (error) result.errors.push(error);
  });
  if (rawBuilds.length === 0) result.errors.push('No builds found in the pasted text.');
  return result;
};

const nameKey = (name: string): string => name.trim().toLowerCase();

export interface PlannedImport {
  /** The build to save. Reuses the id/createdAt/pin of an existing build with the same name. */
  build: Build;
  /** Existing build that will be overwritten, if any. */
  replaces: Build | null;
  warnings: string[];
}

/**
 * Match imported builds to saved builds by name (case-insensitive), so re-importing updates
 * instead of creating duplicates. Within one import, the last build with a given name wins.
 */
export const planBuildImport = (previews: ImportedBuildPreview[], existing: Build[]): PlannedImport[] => {
  const existingByName = new Map(existing.map((b) => [nameKey(b.name), b]));
  const byName = new Map<string, PlannedImport>();

  for (const { build, warnings } of previews) {
    const key = nameKey(build.name);
    const earlier = byName.get(key);
    const replaces = existingByName.get(key) ?? null;
    const planned: PlannedImport = {
      build: replaces
        ? { ...build, id: replaces.id, name: replaces.name, createdAt: replaces.createdAt, featured: replaces.featured }
        : earlier
          ? { ...build, id: earlier.build.id }
          : build,
      replaces,
      warnings: earlier
        ? [...warnings, `"${build.name}" appears more than once in the import - the last one is used.`]
        : warnings,
    };
    byName.delete(key); // re-insert so the order follows the last occurrence
    byName.set(key, planned);
  }
  return [...byName.values()];
};

/** Prompt to paste into ChatGPT so it answers in the import format, using this game's hero list. */
export const buildChatGptPrompt = (heroesData: HeroesData | null, underlordAbilities?: string): string => {
  const byTier = new Map<number, string[]>();
  for (const hero of getBuildableHeroes(heroesData)) {
    const synergies = (hero.keywords || [])
      .map((k) => getSynergyNameByKeyword(k))
      .filter(Boolean)
      .join(', ');
    const line = synergies ? `${getHeroName(hero)} (${synergies})` : getHeroName(hero);
    const tier = hero.draftTier || 0;
    byTier.set(tier, [...(byTier.get(tier) ?? []), line]);
  }
  const heroLines = [...byTier.entries()]
    .sort(([a], [b]) => a - b)
    .map(([tier, names]) => `Tier ${tier}: ${names.sort().join('; ')}`)
    .join('\n');

  return `You are a Dota Underlords expert. Suggest the 5 strongest end-game builds (10 heroes each) for the current patch.

Use ONLY heroes from this list (exact names, alliances in brackets):
${heroLines}

Underlords: ${UNDERLORDS.join(', ')}${underlordAbilities ? `\nUnderlord abilities available in this game version (ultimates are disabled - do not rely on them):\n${underlordAbilities}` : ''}

Answer with ONLY one JSON code block in exactly this format, no other text:
{
  "builds": [
    {
      "name": "Short build name",
      "description": "2-3 sentences: game plan, early/mid game transition, when to go for it",
      "tier": "S",
      "difficulty": "Medium",
      "playstyle": "Balanced",
      "underlord": { "recommended": "Hobgen", "position": { "row": 2, "col": 4 } },
      "items": ["Blink Dagger", "Mekansm"],
      "heroes": [
        { "hero": "Tusk", "stars": 2, "row": 1, "col": 4, "core": true, "buyAtLevel": 4, "upgradeAtLevel": 5, "rollPriority": 1 }
      ],
      "levelingStrategy": {
        "level4": { "goal": "Early board", "buy": ["Tusk"], "roll": false },
        "level5": { "goal": "Upgrade core", "buy": ["Tusk"], "roll": "Situational" }
      },
      "flexible": ["Slardar"]
    }
  ]
}

Rules:
- Exactly 10 heroes per build, each hero at most once per build.
- "stars": the TARGET star level for the end game (1, 2 or 3), not what you have early.
- "core": true for the 3-5 heroes the build cannot work without; leave it out for the others.
- "buyAtLevel" and "upgradeAtLevel": suggested player levels 1-10, not rounds or hero star levels. "rollPriority": 1 (high), 2 (situational), or 3 (low).
- Include a "levelingStrategy" step for each level 4-10 with goal, buy (array of hero names) and roll (boolean or brief condition). Preserve gold and allow situational deviations.
- Do not claim a historical meta or patch-specific composition is verified without a cited source.
- "row": 1 = front line (closest to the enemy, tanks) ... 4 = back line (ranged carries, supports).
- "col": 1-8 from left to right. Every hero needs a unique row/col pair.
- "tier": S, A or B. "difficulty": Easy, Medium or Hard. "playstyle": Aggressive, Defensive or Balanced.
- "underlord": the recommended underlord from the list above, chosen for this build's heroes and the abilities listed, and its board cell (a row/col not used by a hero).
- "items": 3-6 key items in priority order (official English item names).
- "flexible": 2-4 alternative heroes (not already in "heroes") that can replace non-core heroes.`;
};
