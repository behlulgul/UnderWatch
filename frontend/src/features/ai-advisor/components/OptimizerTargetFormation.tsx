import { UNDERLORDS, type Build, type PlayerState } from '@/types';
import type { HeroesData } from '@/utils/heroHelpers';
import { roleOf, type Placement } from '../engine/positioning';
import type { HeroProfile } from '../engine/profiles';
import { underlordUnitId } from '../engine/underlords';
import { Card, HeroIcon, MiniBoard } from './common';

export function OptimizerTargetFormation({ build, profiles, heroesData, player }: {
  build: Build;
  profiles: Map<number, HeroProfile>;
  heroesData: HeroesData | null;
  player?: PlayerState;
}) {
  const placements: Placement[] = [];
  const unplaced: { unit: Build['units'][number]; rank: number; status?: string }[] = [];
  const statuses = new Map<string, { kind: 'board' | 'bench' | 'missing' | 'unknown'; title: string }>();
  const occupied = new Set<string>();
  const hasLiveData = !!player && Array.isArray(player.units);
  const liveUnits = hasLiveData ? [...player.units] : [];
  liveUnits.sort((a, b) => {
    const priority = (unit: typeof a) => {
      const { x, y } = unit.position ?? {};
      if (!Number.isInteger(x) || !Number.isInteger(y)) return 0;
      if (y < 0) return 2;
      return x >= 0 && x <= 7 && y <= 3 ? 3 : 0;
    };
    return priority(b) - priority(a) || (b.rank ?? 0) - (a.rank ?? 0);
  });
  for (const unit of build.units) {
    const profile = profiles.get(unit.unit_id);
    const position = unit.position;
    const cell = position && `${position.x},${position.y}`;
    const liveIndex = liveUnits.findIndex((owned) => owned.unit_id === unit.unit_id);
    const live = liveIndex >= 0 ? liveUnits.splice(liveIndex, 1)[0] : undefined;
    const validRank = !!live && Number.isInteger(live.rank) && live.rank >= 1 && live.rank <= 3;
    const rank = validRank ? live.rank : unit.rank;
    let status: { kind: 'board' | 'bench' | 'missing' | 'unknown'; title: string } | undefined;
    if (hasLiveData) {
      const pos = live?.position;
      const validPosition = !!pos && Number.isInteger(pos.x) && Number.isInteger(pos.y) &&
        (pos.y < 0 || (pos.x >= 0 && pos.x <= 7 && pos.y <= 3));
      const kind = !live ? 'missing' : !validPosition || !validRank ? 'unknown' : pos.y < 0 ? 'bench' : 'board';
      const description = kind === 'board' ? 'On your board' : kind === 'bench' ? 'On your bench' :
        kind === 'missing' ? 'Not owned' : 'Live position or rank unavailable';
      status = { kind, title: `${profile?.name ?? `Unit ${unit.unit_id}`}: ${description} · build target ${unit.rank}★` };
    }
    if (!profile || !position || !Number.isInteger(position.x) || position.x < 0 || position.x > 7 ||
        !Number.isInteger(position.y) || position.y < 0 || position.y > 3 || !cell || occupied.has(cell)) {
      unplaced.push({ unit, rank, status: status?.title });
      continue;
    }
    occupied.add(cell);
    placements.push({ unitId: unit.unit_id, rank, name: profile.name, role: roleOf(profile), ...position });
    if (status) statuses.set(cell, status);
  }
  const underlord = UNDERLORDS.find((name) => name === build.underlord);
  const underlordPosition = build.underlordPosition;
  let underlordPlaced = false;
  if (underlord && underlordPosition && Number.isInteger(underlordPosition.col) && underlordPosition.col >= 1 &&
      underlordPosition.col <= 8 && Number.isInteger(underlordPosition.row) && underlordPosition.row >= 1 &&
      underlordPosition.row <= 4) {
    const x = underlordPosition.col - 1;
    const y = 4 - underlordPosition.row;
    if (!occupied.has(`${x},${y}`)) {
      placements.push({ unitId: underlordUnitId(underlord), rank: 1, name: underlord, role: 'Underlord', x, y });
      underlordPlaced = true;
    }
  }
  return (
    <Card title={`Target build · ${build.name}`} className="adv-target-formation">
      <p className="adv-note">{hasLiveData
        ? 'Saved target positions. BOARD / BENCH show your current stars; NEED shows the build target.'
        : 'Saved target positions and stars. Waiting for live hero data.'}</p>
      {placements.length > 0 ? <MiniBoard placements={placements} heroesData={heroesData} statuses={statuses} /> :
        <p className="adv-muted">No valid saved board positions.</p>}
      {unplaced.length > 0 && <>
        <p className="adv-note">Not placed on the saved board (bench, unknown hero or invalid/overlapping position):</p>
        <div className="adv-heroes">
          {unplaced.map(({ unit, rank, status }, index) => <span key={`${unit.unit_id}-${index}`} title={status}>
            <HeroIcon unitId={unit.unit_id} rank={rank} heroesData={heroesData} />
            {status && <span className="adv-note"> · {status}</span>}
          </span>)}
        </div>
      </>}
      {build.underlord && !underlordPlaced && <p className="adv-note">Underlord: {build.underlord} · saved position unavailable or occupied.</p>}
    </Card>
  );
}
