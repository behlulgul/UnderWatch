import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import heroData from '../public/underlords_heroes.json';
import { OptimizerTargetFormation } from '../src/features/ai-advisor/components/OptimizerTargetFormation';
import { buildHeroProfiles } from '../src/features/ai-advisor/engine/profiles';
import type { Build, PlayerState, Unit } from '../src/types';
import { getHeroIconPath, type HeroesData } from '../src/utils/heroHelpers';

const heroesData = heroData as HeroesData;
const profiles = buildHeroProfiles(heroesData);
const makeBuild = (name: string, unitId: number): Build => ({
  id: name, name, createdAt: '', updatedAt: '',
  units: [{ unit_id: unitId, rank: 2, position: { x: 1, y: 3 } }],
});

test('target formation follows the selected saved build, including its underlord', () => {
  const knights = { ...makeBuild('Knights', 4), underlord: 'Jull', underlordPosition: { row: 4, col: 4 } };
  const first = renderToStaticMarkup(<OptimizerTargetFormation build={knights} profiles={profiles} heroesData={heroesData} />);
  const second = renderToStaticMarkup(<OptimizerTargetFormation build={makeBuild('Other', 26)} profiles={profiles} heroesData={heroesData} />);
  assert.match(first, /Target build · Knights/);
  assert.ok(first.includes(getHeroIconPath(4, heroesData)));
  assert.ok(first.includes(getHeroIconPath(1002, heroesData)));
  assert.ok(!first.includes(getHeroIconPath(26, heroesData)));
  assert.match(second, /Target build · Other/);
  assert.ok(second.includes(getHeroIconPath(26, heroesData)));
  assert.ok(!second.includes(getHeroIconPath(4, heroesData)));
});

test('bench and overlapping units remain visible instead of disappearing', () => {
  const build = makeBuild('Plan', 4);
  build.units.push(
    { unit_id: 26, rank: 1, position: { x: 0, y: -1 } },
    { unit_id: 81, rank: 1, position: { x: 1, y: 3 } },
  );
  build.underlord = 'Jull';
  build.underlordPosition = { row: 1, col: 2 };
  const html = renderToStaticMarkup(<OptimizerTargetFormation build={build} profiles={profiles} heroesData={heroesData} />);
  assert.match(html, /Not placed on the saved board/);
  assert.ok(html.includes(getHeroIconPath(26, heroesData)));
  assert.ok(html.includes(getHeroIconPath(81, heroesData)));
  assert.match(html, /Underlord: Jull.*position unavailable or occupied/);
});

test('selected targets reflect live board and bench ranks without adding other heroes', () => {
  const build = makeBuild('Knights', 4);
  build.units.push(
    { unit_id: 26, rank: 3, position: { x: 2, y: 3 } },
    { unit_id: 81, rank: 2, position: { x: 3, y: 3 } },
  );
  const unit = (id: number, rank: number, y: number): Unit => ({
    unit_id: id, rank, entindex: id, position: { x: 0, y },
  });
  const player = { units: [unit(4, 3, 3), unit(26, 1, -1), unit(1, 2, 3)] } as PlayerState;
  const html = renderToStaticMarkup(<OptimizerTargetFormation build={build} profiles={profiles} heroesData={heroesData} player={player} />);
  assert.match(html, /Tusk: On your board · build target 2★/);
  assert.match(html, /data-short-label="BD"/);
  assert.match(html, /title="Tusk">[\s\S]*?adv-hero__stars">★★★/);
  assert.match(html, /Lycan: On your bench · build target 3★/);
  assert.match(html, /data-short-label="BN"/);
  assert.match(html, /title="Lycan">[\s\S]*?adv-hero__stars">★<\/span>/);
  assert.match(html, /Not owned · build target 2★/);
  assert.match(html, /data-short-label="N"/);
  assert.ok(!html.includes(getHeroIconPath(1, heroesData)));
  const changed = renderToStaticMarkup(<OptimizerTargetFormation build={build} profiles={profiles} heroesData={heroesData}
    player={{ ...player, units: [unit(4, 1, -1)] }} />);
  assert.match(changed, /Tusk: On your bench/);
  assert.match(changed, /Lycan: Not owned/);
});

test('missing live data is not treated as missing ownership, and one copy does not satisfy duplicate targets', () => {
  const build = makeBuild('Duplicates', 4);
  build.units.push({ unit_id: 4, rank: 1, position: { x: 2, y: 3 } });
  const waiting = renderToStaticMarkup(<OptimizerTargetFormation build={build} profiles={profiles} heroesData={heroesData} />);
  assert.match(waiting, /Waiting for live hero data/);
  assert.doesNotMatch(waiting, /Not owned/);
  const player = { units: [{ unit_id: 4, rank: 2, position: { x: 0, y: 3 }, entindex: 1 }] } as PlayerState;
  const html = renderToStaticMarkup(<OptimizerTargetFormation build={build} profiles={profiles} heroesData={heroesData} player={player} />);
  assert.equal((html.match(/class="adv-board__status adv-board__status--board"/g) ?? []).length, 1);
  assert.equal((html.match(/class="adv-board__status adv-board__status--missing"/g) ?? []).length, 1);
  const invalid = { ...player, units: [{ ...player.units[0]!, position: { x: 8, y: 1 } }] };
  const invalidHtml = renderToStaticMarkup(<OptimizerTargetFormation build={build} profiles={profiles} heroesData={heroesData} player={invalid} />);
  assert.match(invalidHtml, /Live position or rank unavailable/);
});
