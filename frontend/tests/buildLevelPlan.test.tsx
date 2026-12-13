import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import heroData from '../public/underlords_heroes.json';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';
import { BuildLevelPlan } from '../src/features/ai-advisor/components/BuildLevelPlan';
import { getBuildArchetypeHint, getBuildLevelPlan, getBuildRollPlan } from '../src/features/ai-advisor/utils/buildLevelPlan';
import { parseBuildImport } from '../src/features/build-creator/utils/buildImport';
import { calculatePoolCounts, shopOdds } from '../src/utils/poolCalculator';
import type { Build, PlayerState, PrivatePlayerState } from '../src/types';
import type { HeroesData } from '../src/utils/heroHelpers';

const data = heroData as HeroesData;
const profiles = buildHeroProfiles(data);
const makeBuild = (): Build => ({
  id: 'test', name: 'Test', createdAt: '', updatedAt: '',
  units: [
    { unit_id: 4, rank: 3, core: true, position: { x: 0, y: 3 } },
    { unit_id: 26, rank: 2, position: { x: 1, y: 3 } },
    { unit_id: 1, rank: 2, position: { x: 2, y: 3 } },
  ],
});

test('standard shop odds match the supplied levels 4–10', () => {
  const expected = [
    [45, 40, 15, 0, 0], [35, 40, 25, 0, 0], [25, 35, 35, 5, 0],
    [20, 30, 40, 10, 0], [18, 24, 35, 20, 3], [15, 21, 30, 28, 6], [12, 18, 28, 32, 10],
  ];
  expected.forEach((row, i) => {
    const odds = shopOdds[String(i + 4) as keyof typeof shopOdds];
    assert.deepEqual(Object.values(odds).map((value) => Math.round(value * 100)), row);
  });
});

test('build-specific plans use hero availability and preserve saved overrides', () => {
  const build = makeBuild();
  assert.equal(getBuildLevelPlan(build, profiles)[2]?.buyAtLevel, 9);
  build.units[2]!.buyAtLevel = 4;
  build.units[2]!.upgradeAtLevel = 7;
  build.units[2]!.rollPriority = 1;
  const [tusk, lycan, axe] = getBuildLevelPlan(build, profiles);
  assert.equal(tusk?.buyAtLevel, 4);
  assert.equal(tusk?.rollPriority, 1);
  assert.equal(lycan?.upgradeAtLevel, 7);
  assert.equal(axe?.buyAvailable, false);
  assert.equal(axe?.upgradeAvailable, false);
  assert.equal(axe?.rollPriority, 1);
  const html = renderToStaticMarkup(<BuildLevelPlan build={build} profiles={profiles} currentLevel={7} />);
  assert.match(html, /Lv7.*NOW/);
  assert.match(html, /Axe.*unavailable at this level/);
  assert.match(html, /roll if upgrades are close/i);
});

test('known archetype hints stay distinct from unknown build names', () => {
  assert.deepEqual(getBuildArchetypeHint('3 Star Knights'), { investment: '5–6', final: '8–9' });
  assert.equal(getBuildArchetypeHint('Poisoner Assassins')?.investment, '6–7');
  assert.equal(getBuildArchetypeHint('Heartless Fallen Hunters')?.investment, '7–8');
  assert.equal(getBuildArchetypeHint('Custom composition'), null);
});

test('roll plan follows the selected build, owned copies and current shop', () => {
  const first: Build = { ...makeBuild(), units: [{ unit_id: 4, rank: 1, position: { x: 0, y: 3 } }] };
  const second: Build = { ...makeBuild(), name: 'Other', units: [{ unit_id: 26, rank: 2, position: { x: 0, y: 3 } }] };
  const player = { player_slot: 0, level: 5, units: [{ unit_id: 4, rank: 1, position: { x: 0, y: 3 } }] } as PlayerState;
  const pool = calculatePoolCounts([player], data);
  const shop = { shop_units: [] } as unknown as PrivatePlayerState;
  const early = getBuildRollPlan(first, player, shop, profiles, data, pool)!;
  assert.deepEqual(early.needed.map(({ hero, copies, target }) => [hero.id, copies, target]), [[4, 1, 3]]);
  assert.deepEqual(getBuildRollPlan(second, player, shop, profiles, data, pool)!.needed.map(({ hero }) => hero.id), [26]);
  const occupiedShop = { ...shop, shop_units: [{ unit_id: 4 }] };
  assert.ok(getBuildRollPlan(first, player, occupiedShop, profiles, data, pool)!.allLevels[0]!.teamRollScore < early.allLevels[0]!.teamRollScore);
  const late = getBuildRollPlan(first, { ...player, level: 8 }, shop, profiles, data, pool)!;
  assert.equal(late.needed.length, 0);
  assert.equal(late.optimalLevel.teamRollScore, 0);
  assert.equal(getBuildRollPlan(first, { ...player, level: 0 }, shop, profiles, data, pool), null);
  const missing = getBuildRollPlan(first, player, shop, profiles, data, new Map())!;
  assert.deepEqual(missing.missingData, [4]);
});

test('import preserves level strategy and per-hero fields, while warning about invalid values', () => {
  const result = parseBuildImport(JSON.stringify({
    name: 'Plan', heroes: [
      { hero: 'Tusk', stars: 3, buyAtLevel: 4, upgradeAtLevel: 5, rollPriority: 1 },
      { hero: 'Axe', stars: 2, buyAtLevel: 11 },
    ],
    levelingStrategy: {
      level5: { goal: 'Upgrade early', buy: ['Tusk'], roll: 'Situational' },
      level6: { goal: 'Bad', buy: 'not an array', roll: false },
    },
  }), data, () => 'id');
  assert.deepEqual(result.errors, []);
  const preview = result.builds[0]!;
  assert.equal(preview.build.units[0]?.buyAtLevel, 4);
  assert.equal(preview.build.units[0]?.upgradeAtLevel, 5);
  assert.equal(preview.build.units[0]?.rollPriority, 1);
  assert.deepEqual(preview.build.levelingStrategy?.level5, { goal: 'Upgrade early', buy: ['Tusk'], roll: 'Situational' });
  assert.equal(preview.build.levelingStrategy?.level6, undefined);
  assert.ok(preview.warnings.some((warning) => warning.includes('buyAtLevel')));
  assert.ok(preview.warnings.some((warning) => warning.includes('level6')));
});

test('import preserves era and source but cannot self-certify verified metadata', () => {
  const result = parseBuildImport(JSON.stringify({
    name: 'Untrusted source', heroes: [{ hero: 'Tusk', stars: 2 }],
    metadata: { gameMode: 'Standard', gameVersion: '2020-09', source: 'Example guide', verified: true },
  }), data, () => 'metadata-id');
  assert.deepEqual(result.errors, []);
  const preview = result.builds[0]!;
  assert.equal(preview.build.metadata?.gameVersion, '2020-09');
  assert.equal(preview.build.metadata?.source, 'Example guide');
  assert.equal(preview.build.metadata?.verified, false);
  assert.ok(preview.warnings.some((warning) => /verif/i.test(warning)));
});
