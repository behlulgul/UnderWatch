import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import heroData from '../public/underlords_heroes.json';
import { exportBuildsJson } from '../src/features/build-creator/utils/buildExport';
import { parseBuildImport, planBuildImport } from '../src/features/build-creator/utils/buildImport';
import type { Build } from '../src/types';
import type { HeroesData } from '../src/utils/heroHelpers';

const data = heroData as HeroesData;
const build: Build = {
  id: 'one', name: 'Test team', description: 'Keep punctuation,} and text.',
  createdAt: '2025-01-01', updatedAt: '2025-01-02', featured: true,
  tier: 'S', difficulty: 'Medium', playstyle: 'Balanced',
  underlord: 'Jull', underlordPosition: { row: 1, col: 4 }, underlordStyle: 'Shake It Off',
  underlordReason: 'Protect the team',
  underlordAlternatives: [{ name: 'Anessix', style: 'Pure Pain', position: { row: 3, col: 4 }, reason: 'Sustain' }],
  items: ['Blink Dagger'], flexibleHeroes: [13],
  levelingStrategy: { level5: { goal: 'Upgrade', buy: ['Tusk'], roll: true } },
  metadata: { gameMode: 'Standard', verified: true, source: 'Test source' },
  units: [
    { unit_id: 4, rank: 3, core: true, buyAtLevel: 4, upgradeAtLevel: 5, rollPriority: 1,
      entindex: 12, keywords: [1, 2], items: [{ item_id: 10100, slot_index: 0, assigned_unit_entindex: 12 }],
      position: { x: 2, y: 3 } },
    { unit_id: 26, rank: 2, position: { x: 6, y: -1 } },
  ],
};

test('exports multiple builds in import format and preserves board, bench and guide data', () => {
  const second: Build = { id: 'two', name: 'Another', createdAt: '', updatedAt: '',
    units: [{ unit_id: 1, rank: 1, position: { x: 0, y: 0 } }] };
  const json = exportBuildsJson([build, second], data);
  const result = parseBuildImport(json, data, () => 'new-id');
  assert.deepEqual(result.errors, []);
  assert.equal(result.builds.length, 2);
  const restored = result.builds[0]!.build;
  assert.deepEqual(restored.units, build.units);
  assert.equal(restored.description, build.description);
  assert.equal(restored.featured, true);
  assert.equal(restored.underlord, build.underlord);
  assert.deepEqual(restored.underlordPosition, build.underlordPosition);
  assert.equal(restored.underlordStyle, build.underlordStyle);
  assert.equal(restored.underlordReason, build.underlordReason);
  assert.deepEqual(restored.underlordAlternatives, build.underlordAlternatives);
  assert.deepEqual(restored.items, build.items);
  assert.deepEqual(restored.flexibleHeroes, build.flexibleHeroes);
  assert.deepEqual(restored.levelingStrategy, build.levelingStrategy);
  assert.deepEqual(restored.metadata, { ...build.metadata, verified: false });
  assert.deepEqual(result.builds[1]!.build.units, second.units);
  const existing = { ...build, featured: false };
  assert.equal(planBuildImport(result.builds, [existing])[0]!.build.featured, false);
  assert.equal(planBuildImport(result.builds, [])[0]!.build.featured, true);
});

test('export rejects unrepresentable or ambiguous saved builds instead of dropping data', () => {
  assert.throws(() => exportBuildsJson([], data), /at least one/);
  assert.throws(() => exportBuildsJson([build], null), /Hero data/);
  assert.throws(() => exportBuildsJson([{ ...build, units: [{ ...build.units[0]!, unit_id: 99999 }] }], data), /hero 99999/);
  assert.throws(() => exportBuildsJson([{ ...build, units: [build.units[0]!, { ...build.units[1]!, position: build.units[0]!.position }] }], data), /overlapping/);
  assert.throws(() => exportBuildsJson([{ ...build, units: [{ ...build.units[0]!, position: { x: 8, y: 0 } }] }], data), /invalid/);
  assert.throws(() => exportBuildsJson([{ ...build, flexibleHeroes: [4] }], data), /flexible heroes/);
  assert.throws(() => exportBuildsJson([{ ...build, flexibleHeroes: [13, 13] }], data), /flexible heroes/);
  assert.throws(() => exportBuildsJson([build, { ...build, id: 'other' }], data), /unique/);
});

test('preserves item slots without assignment fields from older saved data', () => {
  const saved: Build = JSON.parse(JSON.stringify(build));
  saved.units[0]!.items = JSON.parse('[{"item_id":10100,"slot_index":0}]');
  const result = parseBuildImport(exportBuildsJson([saved], data), data, () => 'id');
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.builds[0]!.build.units[0]!.items, saved.units[0]!.items);
});

test('import still accepts ordinary name-based JSON', () => {
  const result = parseBuildImport('{"name":"Simple","heroes":["Lich"]}', data, () => 'id');
  assert.deepEqual(result.errors, []);
  assert.equal(result.builds[0]!.build.units[0]!.unit_id, 52);
});
