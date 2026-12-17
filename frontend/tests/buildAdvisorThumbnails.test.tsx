import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import heroData from '../public/underlords_heroes.json';
import { BuildAdvisorPanel } from '../src/features/ai-advisor/components/BuildAdvisorPanel';
import { matchBuildHeroes, rankByHeroMatches } from '../src/features/ai-advisor/engine/builds';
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
    description: 'First step\nSecond step',
    metadata: { source: 'Example source', verified: false },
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
  assert.match(html, /Find builds by heroes/);
  assert.match(html, /Build overview/);
  assert.match(html, /First step\nSecond step/);
  assert.match(html, /Unverified build/);
  assert.match(html, /<strong>Source:<\/strong> Example source/);
});

test('hero search ranks partial matches and identifies flexible alternatives', () => {
  const build = (id: string, units: number[], flexibleHeroes: number[] = []): Build => ({
    id, name: id, createdAt: '', updatedAt: '', flexibleHeroes,
    units: units.map((unit_id, x) => ({ unit_id, rank: 1, position: { x, y: 3 } })),
  });
  const one = { build: build('one', [4]) };
  const two = { build: build('two', [4, 26], [26, 13]) };
  const none = { build: build('none', [81]) };
  const another = { build: build('another', [13]) };
  const ranked = [one, none, two, another];

  assert.deepEqual(matchBuildHeroes(two.build, [4, 26, 13, 13]), {
    mainIds: [4, 26], flexibleIds: [13], count: 3,
  });
  assert.deepEqual(rankByHeroMatches(ranked, [4, 13]), [two, one, another]);
  assert.deepEqual(rankByHeroMatches(ranked, [999]), []);
  assert.deepEqual(rankByHeroMatches(ranked, []), ranked);
});
