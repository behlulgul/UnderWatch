import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import heroData from '../public/underlords_heroes.json';
import { OptimizerDecisionPanel } from '../src/features/ai-advisor/components/OptimizerDecisionPanel';
import type { ThreeStarAdvice } from '../src/features/ai-advisor/utils/threeStarAdvice';
import type { HeroesData } from '../src/utils/heroHelpers';

const hero: ThreeStarAdvice = {
  unitId: 4, name: 'Tusk', tier: 1, cost: 1, copies: 6, rank: 2, remaining: 15,
  priority: 2, reasons: ['Alliance contribution.', 'Low gold.'],
  nextShopChance: 0.073, bestLevel: 8,
};

test('shows a concise summary while keeping hero explanations expandable', () => {
  const html = renderToStaticMarkup(<OptimizerDecisionPanel
    economy={{ action: 'wait', headline: 'WAIT FOR DATA', reasons: ['Waiting for player data.'], limitations: [] }}
    threeStars={[hero]} heroesData={heroData as HeroesData} inCombat
  />);
  assert.match(html, /WAIT FOR DATA/);
  assert.match(html, /Waiting for player data/);
  assert.doesNotMatch(html, /next preparation phase/);
  assert.match(html, /P2.*6\/9.*1g/);
  assert.match(html, /Pool ~15.*Next roll ~7\.3%.*Best reachable Lv8/);
  assert.match(html, /<details class="ai-advisor-page__three-star-hero"><summary>[\s\S]*?<\/summary><p[^>]*>Alliance contribution\. Low gold\.<\/p><\/details>/);
});

test('shows the decision reason and keeps data limitations in closed details', () => {
  const html = renderToStaticMarkup(<OptimizerDecisionPanel
    economy={{ action: 'roll', headline: 'ROLL FOR UPGRADES', reasons: ['Health 20.', 'An upgrade is close.'], limitations: ['Opponent data is unavailable.'] }}
    threeStars={[]} heroesData={null} inCombat
  />);
  assert.match(html, /An upgrade is close\./);
  assert.match(html, /For the next preparation phase/);
  assert.match(html, /<details class="ai-advisor-page__advice-details"><summary>Details · 1 data note<\/summary>/);
  assert.match(html, /Opponent data is unavailable\./);
});

test('identifies the selected build and distinguishes an empty roster from missing data', () => {
  const html = renderToStaticMarkup(<OptimizerDecisionPanel economy={null} threeStars={[]}
    heroesData={null} inCombat={false} buildName="Knights" hasOwnedData />);
  assert.match(html, /For Knights/);
  assert.match(html, /No selected build heroes owned yet/);
  const waiting = renderToStaticMarkup(<OptimizerDecisionPanel economy={null} threeStars={[]}
    heroesData={null} inCombat={false} buildName="Knights" />);
  assert.match(waiting, /Waiting for owned hero data/);
});
