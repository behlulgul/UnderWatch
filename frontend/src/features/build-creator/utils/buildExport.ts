import type { Build } from '@/types';
import { getHeroNameById, type HeroesData } from '@/utils/heroHelpers';
import { BOARD_COLS, BOARD_ROWS, createHeroResolver, parseBuildImport } from './buildImport';
import { MAX_BUILD_UNITS } from '@/utils/buildHelpers';

/** Export saved builds in the same name-based format accepted by Build Import. */
export function exportBuildsJson(builds: Build[], heroesData: HeroesData | null): string {
  if (!builds.length) throw new Error('Select at least one saved build to export.');
  if (!heroesData?.heroes) throw new Error('Hero data is not available yet.');
  const names = new Set<string>();
  const resolveHero = createHeroResolver(heroesData);
  const heroName = (id: number, buildName: string) => {
    const name = getHeroNameById(id, heroesData);
    if (resolveHero(name) !== id) throw new Error(`${buildName}: hero ${id} cannot be exported reliably.`);
    return name;
  };
  const exported = builds.map((build) => {
    const nameKey = build.name.trim().toLowerCase();
    if (!nameKey || names.has(nameKey)) throw new Error('Build names must be nonempty and unique to export.');
    names.add(nameKey);
    if (!build.units.length || build.units.length > MAX_BUILD_UNITS) {
      throw new Error(`${build.name}: the number of heroes is invalid.`);
    }
    if (!build.underlord && (build.underlordPosition || build.underlordStyle || build.underlordReason || build.underlordAlternatives?.length)) {
      throw new Error(`${build.name}: underlord advice has no underlord.`);
    }
    const flexibleIds = build.flexibleHeroes ?? [];
    if (new Set(flexibleIds).size !== flexibleIds.length || flexibleIds.some((id) => build.units.some((unit) => unit.unit_id === id))) {
      throw new Error(`${build.name}: flexible heroes must be unique and separate from the main roster.`);
    }
    const occupied = new Set<string>();
    const heroes = build.units.map((unit) => {
      const { x, y } = unit.position;
      if (!Number.isInteger(x) || x < 0 || x >= BOARD_COLS || !Number.isInteger(y) ||
          y < -1 || y >= BOARD_ROWS || !Number.isInteger(unit.rank) || unit.rank < 1 || unit.rank > 3 ||
          occupied.has(`${x},${y}`)) {
        throw new Error(`${build.name}: a hero has an invalid or overlapping position or star level.`);
      }
      occupied.add(`${x},${y}`);
      return {
        hero: heroName(unit.unit_id, build.name),
        stars: unit.rank,
        ...(y === -1 ? { benchCol: x + 1 } : { row: BOARD_ROWS - y, col: x + 1 }),
        ...(unit.core !== undefined ? { core: unit.core } : {}),
        ...(unit.buyAtLevel !== undefined ? { buyAtLevel: unit.buyAtLevel } : {}),
        ...(unit.upgradeAtLevel !== undefined ? { upgradeAtLevel: unit.upgradeAtLevel } : {}),
        ...(unit.rollPriority !== undefined ? { rollPriority: unit.rollPriority } : {}),
        ...(unit.entindex !== undefined ? { entindex: unit.entindex } : {}),
        ...(unit.keywords !== undefined ? { keywords: unit.keywords } : {}),
        ...(unit.items !== undefined ? { itemSlots: unit.items } : {}),
      };
    });
    const underlord = build.underlord ? {
      recommended: build.underlord,
      position: build.underlordPosition,
      fightingStyle: build.underlordStyle,
      reason: build.underlordReason,
      alternatives: build.underlordAlternatives,
    } : undefined;
    return {
      name: build.name,
      description: build.description,
      tier: build.tier,
      difficulty: build.difficulty,
      playstyle: build.playstyle,
      underlord,
      items: build.items,
      flexible: build.flexibleHeroes?.map((id) => heroName(id, build.name)),
      featured: build.featured,
      levelingStrategy: build.levelingStrategy,
      metadata: build.metadata,
      heroes,
    };
  });
  const json = JSON.stringify({ builds: exported }, null, 2);
  const preview = parseBuildImport(json, heroesData, () => 'export-preview');
  const warnings = preview.builds.flatMap(({ build, warnings }) => warnings
    .filter((warning) => !warning.startsWith('Imported verification claims') && !warning.endsWith('not recognised - kept as written.'))
    .map((warning) => `${build.name}: ${warning}`));
  if (preview.errors.length || warnings.length) {
    throw new Error([...preview.errors, ...warnings].join(' '));
  }
  return json;
}
