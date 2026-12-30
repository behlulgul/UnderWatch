import { useMemo } from 'react';
import type { PlayerState } from '@/types';
import { getHeroNameById } from '@/utils/heroHelpers';
import { isPositioningContraption, planMoves, POSITIONING_CONTRAPTIONS, roleOf, type Placement } from '../engine/positioning';
import { assignItems, type ItemAdvisorContext } from '../engine/itemAdvisor';
import type { HeroProfile } from '../engine/profiles';
import { recommendBoardFormation, underlordNameByUnitId } from '../engine/underlords';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import { Card, HeroIcon, MiniBoard, Reasons } from './common';

/** Player-facing cell name: rows counted from the front, columns from the left. */
const cellName = (x: number, y: number) =>
  `${y === 3 ? 'front row' : y === 0 ? 'back row' : `row ${4 - y}`}, column ${x + 1}`;

export const OptimizerFormation = ({ engine, player }: {
  engine: AdvisorEngine;
  player: PlayerState;
}) => {
  const { ctx, heroesData, allItems, abilityFacts, itemWeights, underlords } = engine;
  const liveUnits = Array.isArray(player.units) ? player.units : [];
  const currentBoard = useMemo(() => {
    const placements: (Placement & { key: string })[] = [];
    const occupied = new Set<string>();
    let invalidPositions = 0;
    let unknownUnits = 0;
    for (const [index, unit] of liveUnits.entries()) {
      const profile = ctx.profiles.get(unit.unit_id);
      const contraption = POSITIONING_CONTRAPTIONS[unit.unit_id];
      const underlord = underlordNameByUnitId(unit.unit_id);
      if (!profile && !contraption && !underlord) {
        if (unit.unit_id > 0 && unit.position?.y >= 0) unknownUnits++;
        continue;
      }
      const position = unit.position;
      if (position && position.y < 0) continue;
      if (!position || !Number.isInteger(position.x) || position.x < 0 || position.x > 7 ||
          !Number.isInteger(position.y) || position.y < 0 || position.y > 3) {
        invalidPositions++;
        continue;
      }
      const cell = `${position.x},${position.y}`;
      if (occupied.has(cell)) {
        invalidPositions++;
        continue;
      }
      occupied.add(cell);
      placements.push({
        key: `${unit.entindex}-${index}`,
        unitId: unit.unit_id,
        rank: unit.rank,
        name: profile?.name ?? contraption?.name ?? underlord ?? getHeroNameById(unit.unit_id, heroesData),
        role: profile ? roleOf(profile) : contraption ? contraption.role : 'Underlord',
        x: position.x,
        y: position.y,
      });
    }
    return { placements, invalidPositions, unknownUnits };
  }, [liveUnits, ctx.profiles, heroesData]);

  const boardHeroes = useMemo(
    () => currentBoard.placements.filter((unit) => ctx.profiles.has(unit.unitId)),
    [currentBoard.placements, ctx.profiles]
  );
  const heroes = useMemo(
    () => [...new Set(boardHeroes.map((unit) => unit.unitId))].map((id) => ctx.profiles.get(id)).filter((profile): profile is HeroProfile => !!profile),
    [boardHeroes, ctx.profiles]
  );
  const underlordUnit = currentBoard.placements.find((unit) => underlordNameByUnitId(unit.unitId));
  const underlordInfo = underlords.find((info) => info.unitId === underlordUnit?.unitId);

  const formation = useMemo(() => {
    const units = boardHeroes.map((unit) => ({ unitId: unit.unitId, rank: unit.rank }));
    const contraptions = currentBoard.placements
      .filter((unit) => isPositioningContraption(unit.unitId))
      .map((unit) => ({ unitId: unit.unitId, rank: unit.rank }));
    const underlord = underlordUnit && underlordInfo ? { info: underlordInfo, rank: underlordUnit.rank } : null;
    return recommendBoardFormation(units, contraptions, ctx.profiles, ctx.enemies.map((enemy) => enemy.analysis), underlord);
  }, [boardHeroes, currentBoard.placements, underlordUnit, underlordInfo, ctx.profiles, ctx.enemies]);
  const plan = useMemo(() => planMoves(currentBoard.placements, formation), [currentBoard.placements, formation]);

  const itemAdvice = useMemo(() => {
    const slots = player.item_slots ?? [];
    const items = slots.flatMap((slot) => {
      const item = allItems.find((candidate) => candidate.id === slot.item_id);
      return item && item.kind !== 'placeable' ? [item] : [];
    });
    const context: ItemAdvisorContext = {
      facts: abilityFacts,
      allProfiles: ctx.allProfiles,
      team: heroes,
      build: null,
      enemies: ctx.enemies,
      level: player.level,
      weights: itemWeights,
    };
    const unknownCount = slots.filter((slot) => !allItems.some((item) => item.id === slot.item_id)).length;
    return { ...assignItems(items, heroes, context), unknownCount };
  }, [player.item_slots, player.level, allItems, abilityFacts, ctx.allProfiles, ctx.enemies, heroes, itemWeights]);

  const completeBoard = currentBoard.invalidPositions === 0 && currentBoard.unknownUnits === 0 && (!underlordUnit || !!underlordInfo);
  const canRecommend = boardHeroes.length > 0 && completeBoard && plan.total === currentBoard.placements.length;
  const targetMarks = new Map(plan.targets.map((target) => {
    const current = currentBoard.placements.find((unit) => unit.key === target.key);
    return [`${target.x},${target.y}`, current && current.x === target.x && current.y === target.y ? 'ok' : 'target'] as const;
  }));
  const itemByTarget = new Map<string, string>();
  const assignedHeroes = new Set<number>();
  for (const target of plan.targets) {
    if (assignedHeroes.has(target.unitId)) continue;
    const item = itemAdvice.pairs.find((pair) => pair.score?.hero.id === target.unitId);
    if (item) {
      itemByTarget.set(target.key, item.item.name);
      assignedHeroes.add(target.unitId);
    }
  }
  const duplicateHeroes = boardHeroes.some((hero, index) => boardHeroes.findIndex((other) => other.unitId === hero.unitId) !== index);
  const notes = plan.mirrored && underlordInfo
    ? formation.notes.filter((note) => !note.startsWith(`${underlordInfo.name}: row `))
    : formation.notes;

  return (
    <Card title="Current board · optimized formation" className="adv-optimizer-formation">
      <p className="adv-note">Suggested positions for units currently on your board, independent of the target build. Apply changes manually.</p>
      {canRecommend ? (
        <>
          <h4 className="adv-sub">Suggested formation{plan.mirrored ? ' · mirrored' : ''}</h4>
          <MiniBoard placements={plan.targets} heroesData={heroesData} marks={targetMarks} />
          {plan.steps.length ? <details open className="adv-optimizer-formation__details adv-optimizer-formation__moves">
            <summary>{plan.steps.length} move(s) suggested</summary>
            <ol className="adv-moves">
              {plan.steps.map((step) => <li key={step.key}>
                <HeroIcon unitId={step.unitId} heroesData={heroesData} />
                <span>{cellName(step.from.x, step.from.y)} → {cellName(step.to.x, step.to.y)}
                  {step.swapWith && ` (swap with ${step.swapWith})`}
                </span>
              </li>)}
            </ol>
          </details> : <p className="adv-muted">Your board matches the suggested formation.</p>}
        </>
      ) : currentBoard.placements.length > 0 ? (
        <>
          <h4 className="adv-sub">Current board</h4>
          <MiniBoard placements={currentBoard.placements} heroesData={heroesData} />
        </>
      ) : <p className="adv-muted">Current board positions are unavailable.</p>}
      {currentBoard.invalidPositions > 0 && <p className="adv-muted">Some units have invalid, missing or overlapping board positions; formation advice is unavailable.</p>}
      {currentBoard.unknownUnits > 0 && <p className="adv-muted">Some board units are not recognized; formation advice is unavailable.</p>}
      {underlordUnit && !underlordInfo && <p className="adv-muted">Underlord ability data is not available yet; formation advice is unavailable.</p>}
      {!boardHeroes.length && currentBoard.placements.length > 0 && <p className="adv-muted">No recognized heroes on your board yet.</p>}
      {boardHeroes.length > 0 && completeBoard && !canRecommend && <p className="adv-muted">A complete formation could not be calculated for the current board.</p>}
      {canRecommend && (
        <>
          <details className="adv-optimizer-formation__details">
            <summary>Current board</summary>
            <MiniBoard placements={currentBoard.placements} heroesData={heroesData} />
          </details>
          {itemAdvice.pairs.some((pair) => !pair.score) && (
            <p className="adv-muted">No available holder: {itemAdvice.pairs.filter((pair) => !pair.score).map((pair) => pair.item.name).join(', ')}</p>
          )}
          {itemAdvice.unknownCount > 0 && <p className="adv-muted">{itemAdvice.unknownCount} owned item(s) could not be identified and were excluded.</p>}
          <details className="adv-optimizer-formation__details">
            <summary>Positions, items and formation details</summary>
            <table className="adv-table">
            <thead>
              <tr><th>Unit</th><th>Role</th><th>Position</th><th>Suggested item</th></tr>
            </thead>
            <tbody>
              {[...plan.targets].sort((a, b) => b.y - a.y || a.x - b.x).map((placement) => {
                const item = itemByTarget.get(placement.key);
                return (
                  <tr key={placement.key}>
                    <td><HeroIcon unitId={placement.unitId} rank={placement.rank} heroesData={heroesData} /></td>
                    <td>{placement.role}</td>
                    <td>Row {4 - placement.y}, col {placement.x + 1}</td>
                    <td>{item ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
            </table>
            {duplicateHeroes && <p className="adv-note">Item suggestions for duplicate heroes apply to any one copy.</p>}
            <Reasons items={notes} max={6} />
            <p className="adv-note">Row 1 is the front row; columns count from the left. Item matches are estimates, not guaranteed optimal assignments.</p>
          </details>
        </>
      )}
    </Card>
  );
};
