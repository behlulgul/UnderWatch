import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { planMoves, recommendFormation } from '../src/features/ai-advisor/engine/positioning.ts';

test('formation places barricades and target dummies on the front line without overlapping', () => {
  const formation = recommendFormation([], [], [
    { unitId: 117, rank: 1 },
    { unitId: 143, rank: 2 },
    { unitId: 143, rank: 1 },
  ]);
  const contraptions = formation.placements;

  assert.deepEqual(contraptions.map((p) => p.name), ['Barricade', 'Barricade', 'Target Dummy']);
  assert.ok(contraptions.every((p) => p.y === 3));
  assert.equal(new Set(contraptions.map((p) => `${p.x},${p.y}`)).size, contraptions.length);
  assert.ok(formation.notes.some((note) => note.includes('Barricades')));
  assert.ok(formation.notes.some((note) => note.includes('Target Dummy')));
});

test('position optimizer includes contraptions in its move plan', () => {
  const formation = recommendFormation([], [], [{ unitId: 117, rank: 1 }, { unitId: 143, rank: 1 }]);
  const plan = planMoves([
    { key: 'dummy', unitId: 117, rank: 1, x: 0, y: 0 },
    { key: 'barricade', unitId: 143, rank: 1, x: 7, y: 0 },
  ], formation);

  assert.equal(plan.targets.length, 2);
  assert.equal(plan.steps.length, 2);
  assert.deepEqual(new Set(plan.targets.map((target) => target.unitId)), new Set([117, 143]));
});

test('explicit normal and mirrored alternatives preserve rows and override movement-only selection', () => {
  const formation = recommendFormation([], [], [{ unitId: 117, rank: 1 }]);
  const current = [{ key: 'dummy', unitId: 117, rank: 1, x: 7, y: 0 }];
  const normal = planMoves(current, formation, 'normal');
  const flipped = planMoves(current, formation, 'mirrored');
  assert.equal(normal.mirrored, false);
  assert.equal(flipped.mirrored, true);
  assert.equal(flipped.targets[0]!.x, 7 - normal.targets[0]!.x);
  assert.equal(flipped.targets[0]!.y, normal.targets[0]!.y);
});
