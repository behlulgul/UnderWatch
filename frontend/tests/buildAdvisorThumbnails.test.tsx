import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import heroData from '../public/underlords_heroes.json';
import { BuildAdvisorPanel } from '../src/features/ai-advisor/components/BuildAdvisorPanel';
import { DEFAULT_ITEM_WEIGHTS } from '../src/features/ai-advisor/engine/itemAdvisor';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';
import { DEFAULT_WEIGHTS } from '../src/features/ai-advisor/engine/scoring';
import type { AdvisorEngine } from '../src/features/ai-advisor/engine/useAdvisorEngine';
import type { Build } from '../src/types';
import { getHeroIconPath, type HeroesData } from '../src/utils/heroHelpers';

test('build list shows portraits for the heroes in each saved build', () => {
  const heroesData = heroData as HeroesData;
  const profiles = buildHeroProfiles(heroesData);
  const build: Build = {
    id: 'build', name: 'Test team', createdAt: '', updatedAt: '',
    units: [
      { unit_id: 4, rank: 2, position: { x: 0, y: 3 } },
      { unit_id: 26, rank: 1, position: { x: 1, y: 3 } },
    ],
  };
  const engine = {
    savedBuilds: [build], source: 'none', hasLiveTeam: false,
    team: { owned: new Map(), boardIds: [] }, heroesData, underlords: [],
    abilityFacts: new Map(), itemWeights: DEFAULT_ITEM_WEIGHTS,
    ctx: {
      profiles, allProfiles: [...profiles.values()], enemies: [], poolCounts: new Map(),
      shopUnitIds: new Set(), ownedItems: [], items: [], level: 0, weights: DEFAULT_WEIGHTS,
    },
  } as unknown as AdvisorEngine;
  engine.liveCtx = engine.ctx;
  const html = renderToStaticMarkup(<MemoryRouter><BuildAdvisorPanel engine={engine} /></MemoryRouter>);
  const list = /<ul class="adv-rank">([\s\S]*?)<\/ul>/.exec(html)?.[1];
  assert.ok(list);
  assert.ok(list.includes(getHeroIconPath(4, heroesData)));
  assert.ok(list.includes(getHeroIconPath(26, heroesData)));
  assert.equal((list.match(/class="adv-hero__img"/g) ?? []).length, 2);
  assert.match(list, /Test team/);
});
