import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import heroData from '../public/underlords_heroes.json';
import itemsData from '../public/items.json';
import { OptimizerBuildAdvice } from '../src/features/ai-advisor/components/OptimizerBuildAdvice';
import { DEFAULT_ITEM_WEIGHTS } from '../src/features/ai-advisor/engine/itemAdvisor';
import { getLegalItems } from '../src/features/ai-advisor/engine/items';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';
import type { AdvisorEngine } from '../src/features/ai-advisor/engine/useAdvisorEngine';
import type { Build, PlayerState, PrivatePlayerState } from '../src/types';
import type { HeroesData } from '../src/utils/heroHelpers';
import type { ItemsData } from '../src/utils/itemHelpers';
import settingsReducer from '../src/store/settingsSlice';

test('owned items and live offers show their item icons alongside recommendations', () => {
  const heroesData = heroData as HeroesData;
  const profiles = buildHeroProfiles(heroesData);
  const items = getLegalItems(itemsData as ItemsData, true).filter((item) => item.kind !== 'placeable');
  const [owned, offered] = items;
  assert.ok(owned && offered);
  const engine = {
    ctx: { profiles, allProfiles: [...profiles.values()], enemies: [], poolCounts: new Map() },
    heroesData, allItems: items, abilityFacts: new Map(), itemWeights: DEFAULT_ITEM_WEIGHTS,
    liveItemChoices: [offered],
  } as unknown as AdvisorEngine;
  const player = {
    units: [{ unit_id: 4, entindex: 1, rank: 1, position: { x: 0, y: 3 } }],
    item_slots: [{ item_id: owned.id, slot_index: 0, assigned_unit_entindex: 1 }],
    level: 4, board_unit_limit: 4, gold: 10,
  } as PlayerState;
  const build: Build = {
    id: 'test', name: 'Test', createdAt: '', updatedAt: '',
    units: [{ unit_id: 4, rank: 1, position: { x: 0, y: 3 } }],
  };
  const privatePlayer = { shop_units: [] } as unknown as PrivatePlayerState;
  const store = configureStore({ reducer: { settings: settingsReducer } });
  const html = renderToStaticMarkup(
    <Provider store={store}>
      <OptimizerBuildAdvice build={build} engine={engine} player={player} privatePlayer={privatePlayer} now={null} />
    </Provider>
  );
  assert.match(html, /Owned item placement/);
  assert.ok(html.includes(`/icons/items/small/${owned.raw.icon}_psd.png`));
  assert.ok(html.includes(`/icons/items/small/${offered.raw.icon}_psd.png`));
  assert.ok(html.includes(owned.name) && html.includes(offered.name));
});
