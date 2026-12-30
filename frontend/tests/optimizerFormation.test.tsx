import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import heroData from '../public/underlords_heroes.json';
import itemsData from '../public/items.json';
import { OptimizerFormation } from '../src/features/ai-advisor/components/OptimizerFormation';
import { DEFAULT_ITEM_WEIGHTS } from '../src/features/ai-advisor/engine/itemAdvisor';
import { getLegalItems } from '../src/features/ai-advisor/engine/items';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';
import type { AdvisorEngine } from '../src/features/ai-advisor/engine/useAdvisorEngine';
import type { PlayerState, Unit } from '../src/types';
import { getHeroIconPath, type HeroesData } from '../src/utils/heroHelpers';
import type { ItemsData } from '../src/utils/itemHelpers';

const unit = (id: number, entindex: number, rank: number, y: number): Unit => ({
  unit_id: id, entindex, rank, position: { x: entindex % 8, y },
});

test('formation uses deployed heroes, contraptions, underlord and owned items instead of the bench', () => {
  const heroesData = heroData as HeroesData;
  const profiles = buildHeroProfiles(heroesData);
  const allItems = getLegalItems(itemsData as ItemsData, true);
  const item = allItems.find((candidate) => candidate.kind !== 'placeable')!;
  const engine = {
    ctx: { profiles, allProfiles: [...profiles.values()], enemies: [] },
    heroesData, allItems, abilityFacts: new Map(), itemWeights: DEFAULT_ITEM_WEIGHTS,
    underlords: [{ name: 'Jull', unitId: 1002, abilities: [] }],
  } as unknown as AdvisorEngine;
  const player = {
    units: [
      unit(4, 1, 1, 3), unit(4, 2, 2, -1), unit(81, 3, 1, 3),
      unit(117, 4, 1, 3), unit(143, 5, 1, 3), unit(1002, 6, 1, 3),
    ],
    item_slots: [{ item_id: item.id, slot_index: 0, assigned_unit_entindex: 1 }],
    level: 4,
  } as PlayerState;
  const html = renderToStaticMarkup(
    <OptimizerFormation engine={engine} player={player} />
  );
  assert.match(html, /Current board · optimized formation/);
  assert.match(html, /independent of the target build/);
  assert.doesNotMatch(html, /Deploy:|Move to bench:/);
  assert.match(html, /Target Dummy/);
  assert.match(html, /Barricade/);
  assert.match(html, /Jull/);
  assert.ok(html.includes(item.name));
  assert.doesNotMatch(html, /Lycan/);
  assert.match(html, /<details class="adv-optimizer-formation__details"><summary>Positions, items and formation details<\/summary>/);
  assert.equal((html.match(/class="adv-board__cell/g) ?? []).length, 64);
  const suggested = html.split('<h4 class="adv-sub">Suggested formation')[1]!.split('<details')[0]!;
  assert.ok(suggested.includes(getHeroIconPath(4, heroesData)));
  assert.match(suggested, /adv-hero__stars">★<\/span>/);
  assert.doesNotMatch(suggested, /adv-hero__stars">★★<\/span>/);
  assert.ok(suggested.includes(getHeroIconPath(81, heroesData)));
  assert.ok(suggested.includes(getHeroIconPath(117, heroesData)));
  assert.ok(suggested.includes(getHeroIconPath(143, heroesData)));
  assert.ok(suggested.includes(getHeroIconPath(1002, heroesData)));
  const currentBoard = html.split('<summary>Current board</summary>')[1]!;
  const frontRow = currentBoard.split('<div class="adv-board__row">')[1]!;
  const cells = frontRow.split('<div class="adv-board__cell');
  assert.ok(cells[2]?.includes(getHeroIconPath(4, heroesData)));
  assert.match(cells[2]!, /adv-hero__stars">★<\/span>/);
  assert.ok(cells[4]?.includes(getHeroIconPath(81, heroesData)));
  assert.ok(cells[5]?.includes(getHeroIconPath(117, heroesData)));
  assert.ok(cells[6]?.includes(getHeroIconPath(143, heroesData)));
  assert.ok(cells[7]?.includes(getHeroIconPath(1002, heroesData)));
  assert.match(html, /<details class="adv-optimizer-formation__details"><summary>Current board<\/summary>/);
});

test('missing underlord data is surfaced rather than inventing a position', () => {
  const heroesData = heroData as HeroesData;
  const profiles = buildHeroProfiles(heroesData);
  const engine = {
    ctx: { profiles, allProfiles: [...profiles.values()], enemies: [] },
    heroesData, allItems: [], abilityFacts: new Map(), itemWeights: DEFAULT_ITEM_WEIGHTS, underlords: [],
  } as unknown as AdvisorEngine;
  const player = {
    units: [unit(4, 1, 1, 3), unit(1002, 2, 1, 3)], item_slots: [], level: 4,
  } as unknown as PlayerState;
  const html = renderToStaticMarkup(
    <OptimizerFormation engine={engine} player={player} />
  );
  assert.match(html, /Underlord ability data is not available yet/);
  const currentBoard = html.split('<h4 class="adv-sub">Current board</h4>')[1]!;
  assert.ok(currentBoard.includes(getHeroIconPath(1002, heroesData)));
  assert.doesNotMatch(html, /Suggested formation<\/h4>/);
});

test('formation does not require the separate owned-team optimizer', () => {
  const heroesData = heroData as HeroesData;
  const profiles = buildHeroProfiles(heroesData);
  const engine = {
    ctx: { profiles, allProfiles: [...profiles.values()], enemies: [] },
    heroesData, allItems: [], abilityFacts: new Map(), itemWeights: DEFAULT_ITEM_WEIGHTS, underlords: [],
  } as unknown as AdvisorEngine;
  const player = { units: [unit(4, 1, 1, 3)], item_slots: [], level: 4 } as unknown as PlayerState;
  const html = renderToStaticMarkup(
    <OptimizerFormation engine={engine} player={player} />
  );
  assert.match(html, /Suggested formation/);
  assert.ok(html.includes(getHeroIconPath(4, heroesData)));
  assert.doesNotMatch(html, /Calculating your owned team/);
});

test('formation keeps multiple deployed copies and excludes bench-only heroes', () => {
  const heroesData = heroData as HeroesData;
  const profiles = buildHeroProfiles(heroesData);
  const engine = {
    ctx: { profiles, allProfiles: [...profiles.values()], enemies: [] },
    heroesData, allItems: [], abilityFacts: new Map(), itemWeights: DEFAULT_ITEM_WEIGHTS, underlords: [],
  } as unknown as AdvisorEngine;
  const player = { units: [unit(4, 1, 1, 3), unit(4, 2, 2, 0), unit(26, 3, 1, -1)], item_slots: [], level: 4 } as unknown as PlayerState;
  const html = renderToStaticMarkup(<OptimizerFormation engine={engine} player={player} />);
  const suggested = html.split('<h4 class="adv-sub">Suggested formation')[1]!.split('<details')[0]!;
  assert.equal((suggested.match(/alt="Tusk"/g) ?? []).length, 2);
  assert.match(suggested, /adv-hero__stars">★<\/span>/);
  assert.match(suggested, /adv-hero__stars">★★<\/span>/);
  assert.doesNotMatch(html, /Lycan/);
});

test('reports board units that cannot be displayed accurately', () => {
  const heroesData = heroData as HeroesData;
  const profiles = buildHeroProfiles(heroesData);
  const engine = {
    ctx: { profiles, allProfiles: [...profiles.values()], enemies: [] },
    heroesData, allItems: [], abilityFacts: new Map(), itemWeights: DEFAULT_ITEM_WEIGHTS, underlords: [],
  } as unknown as AdvisorEngine;
  const player = { units: [unit(4, 1, 1, 5), unit(99999, 2, 1, 3)], item_slots: [], level: 4 } as unknown as PlayerState;
  const html = renderToStaticMarkup(
    <OptimizerFormation engine={engine} player={player} />
  );
  assert.match(html, /invalid, missing or overlapping board positions/);
  assert.match(html, /board units are not recognized/);
  assert.match(html, /Current board positions are unavailable/);
});
