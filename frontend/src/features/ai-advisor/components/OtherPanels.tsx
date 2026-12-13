import { useMemo, useState } from 'react';
import { Move } from 'lucide-react';
import { useAbilitiesData } from '@/features/heroes/hooks/useAbilitiesData';
import { formatAbilityDescription, getAbilityDescription } from '@/components/ui/AbilityDisplay/utils';
import { getHeroNameById } from '@/utils/heroHelpers';
import { allianceName } from '../engine/alliances';
import { isPositioningContraption, planMoves, type Placement } from '../engine/positioning';
import { recommendBoardFormation } from '../engine/underlords';
import { DEFAULT_WEIGHTS, WEIGHT_LABELS, type ScorePart } from '../engine/scoring';
import { bestPartners } from '../engine/synergy';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import { Card, Empty, EstimateNote, HeroIcon, MiniBoard, NeedsTeam, Reasons, TeamSourcePicker, TraitTags } from './common';

export const PositioningPanel = ({ engine }: { engine: AdvisorEngine }) => {
  const { ctx, team, heroesData } = engine;
  const [against, setAgainst] = useState<string>('all');
  const [optimizing, setOptimizing] = useState(false);
  const [orientation, setOrientation] = useState<'auto' | 'normal' | 'mirrored'>('auto');
  const enemies = against === 'all' ? ctx.enemies : ctx.enemies.filter((e) => e.name === against);
  const formation = useMemo(() => {
    // Only units on the board are positioned; the formation must not depend on their current cells.
    const boardHeroes = team.boardUnits.filter((u) => ctx.profiles.has(u.unitId));
    const units = boardHeroes.length ? boardHeroes.map((u) => ({ unitId: u.unitId, rank: u.rank })) : team.units;
    const contraptions = team.boardUnits
      .filter((u) => isPositioningContraption(u.unitId))
      .map((u) => ({ unitId: u.unitId, rank: u.rank }));
    const info = engine.underlords.find((u) => u.name === team.underlordName);
    const underlord = info && team.underlordUnit ? { info, rank: team.underlordUnit.rank } : null;
    return recommendBoardFormation(units, contraptions, ctx.profiles, enemies.map((e) => e.analysis), underlord);
  }, [team, ctx.profiles, enemies, engine.underlords]);
  const boardUnits = useMemo(
    () => (team.underlordUnit ? [...team.boardUnits, team.underlordUnit] : team.boardUnits),
    [team]
  );
  const plan = useMemo(() => planMoves(boardUnits, formation, orientation), [boardUnits, formation, orientation]);

  const roleOfKey = new Map(plan.targets.map((t) => [t.key, t.role]));
  const currentPlacements: Placement[] = boardUnits.map((u) => ({
    unitId: u.unitId,
    rank: u.rank,
    name: ctx.profiles.get(u.unitId)?.name ?? getHeroNameById(u.unitId, heroesData),
    role: roleOfKey.get(u.key) ?? 'Melee damage',
    x: u.x,
    y: u.y,
  }));
  const moving = new Set(plan.steps.map((s) => s.key));
  const nowMarks = new Map<string, 'move' | 'ok'>(
    boardUnits.map((u) => [`${u.x},${u.y}`, moving.has(u.key) ? 'move' : 'ok'] as const)
  );
  const targetMarks = new Map<string, 'target' | 'ok'>(
    plan.targets.map((t) => [`${t.x},${t.y}`, moving.has(t.key) ? 'target' : 'ok'] as const)
  );
  const cell = (p: { x: number; y: number }) => `row ${4 - p.y}, col ${p.x + 1}`;
  const done = plan.inPlace === plan.total && plan.total > 0;

  return (
    <div className="adv-stack">
      <div className="adv-toolbar">
        <TeamSourcePicker engine={engine} />
        {ctx.enemies.length > 0 && (
          <label className="adv-source">
            Against:
            <select value={against} onChange={(e) => setAgainst(e.target.value)}>
              <option value="all">All opponents</option>
              {ctx.enemies.map((e) => (
                <option key={e.name} value={e.name}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {team.boardUnits.length > 0 && (
          <button
            type="button"
            className={`adv-weights-btn adv-optimizer-btn ${optimizing ? 'is-active' : ''}`}
            onClick={() => setOptimizing((v) => !v)}
          >
            <Move size={14} /> {optimizing ? 'Close Position Optimizer' : 'Position Optimizer'}
          </button>
        )}
        {optimizing && <label className="adv-source">Formation side:
          <select value={orientation} onChange={(event) => {
            const value = event.target.value;
            if (value === 'auto' || value === 'normal' || value === 'mirrored') setOrientation(value);
          }}>
            <option value="auto">Auto · fewer moves</option>
            <option value="normal">Normal</option>
            <option value="mirrored">Mirrored</option>
          </select>
        </label>}
      </div>
      {!team.units.length ? (
        <NeedsTeam engine={engine} what="a formation" />
      ) : optimizing ? (
        <>
          <Card
            title="Position Optimizer"
            aside={
              <span className={done ? 'adv-good' : 'adv-muted'}>
                {done ? 'All units in place ✓' : `${plan.inPlace}/${plan.total} units in place`}
              </span>
            }
          >
            <p className="adv-note">
              UnderWatch can't move units for you - the game's data feed is read-only. Drag the heroes in the game during the
              preparation phase; {engine.source === 'live' ? 'each step is ticked off automatically as the game reports the new positions.' : 'this is a saved build, so nothing updates live.'}
            </p>
            {engine.source === 'live' && engine.roundPhase === 'combat' && (
              <p className="adv-con">Combat phase - units can't be moved until the next preparation phase.</p>
            )}
            <div className="adv-grid2">
              <div>
                <h4 className="adv-sub">Now</h4>
                <MiniBoard placements={currentPlacements} heroesData={heroesData} marks={nowMarks} />
              </div>
              <div>
                <h4 className="adv-sub">Target{plan.mirrored ? ' (mirrored)' : ''}</h4>
                <MiniBoard placements={plan.targets} heroesData={heroesData} marks={targetMarks} />
              </div>
            </div>
          </Card>
          <Card title={done ? 'Done' : `Moves (${plan.steps.length})`}>
            {plan.steps.length ? (
              <ol className="adv-moves">
                {plan.steps.map((s) => (
                  <li key={s.key}>
                    <HeroIcon unitId={s.unitId} heroesData={heroesData} />
                    <span>
                      {cell(s.from)} → <strong>{cell(s.to)}</strong>
                      {s.swapWith && <span className="adv-muted"> (swaps with {s.swapWith})</span>}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <Empty>Your board already matches the recommended formation.</Empty>
            )}
            <p className="adv-note">Row 1 is the front row (closest to the enemy), columns count from the left - same orientation as the Player Boards page.</p>
            <p className="adv-note">Normal and mirrored are horizontal alternatives. Auto minimizes movement, not combat risk; enemy cell distances and attack paths are not simulated.</p>
            <h4 className="adv-sub">Why this formation</h4>
            <Reasons items={formation.notes.length ? formation.notes : ['Standard formation: tanks in front, damage behind.']} max={6} />
          </Card>
        </>
      ) : (
        <div className="adv-grid2">
          <Card title="Recommended formation">
            <MiniBoard placements={formation.placements} heroesData={heroesData} />
            <div className="adv-legend">
              <span className="adv-board__cell--tank">Tank</span>
              <span className="adv-board__cell--melee">Melee damage</span>
              <span className="adv-board__cell--support">Support</span>
              <span className="adv-board__cell--ranged">Ranged damage</span>
              <span className="adv-board__cell--barricade">Barricade</span>
              <span className="adv-board__cell--target-dummy">Target Dummy</span>
            </div>
          </Card>
          <Card title="Placement">
            <table className="adv-table">
              <tbody>
                {[...formation.placements]
                  .sort((a, b) => b.y - a.y || a.x - b.x)
                  .map((p) => (
                    <tr key={`${p.unitId}-${p.x}-${p.y}`}>
                      <td>
                        <HeroIcon unitId={p.unitId} heroesData={heroesData} rank={p.rank} />
                      </td>
                      <td>{p.role}</td>
                      <td className="adv-muted">
                        Row {4 - p.y} (1 = front), col {p.x + 1}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <h4 className="adv-sub">Notes</h4>
            <Reasons items={formation.notes.length ? formation.notes : ['Standard formation: tanks in front, damage behind.']} max={6} />
          </Card>
        </div>
      )}
    </div>
  );
};

export const SynergyPanel = ({ engine }: { engine: AdvisorEngine }) => {
  const { ctx, heroesData } = engine;
  const { abilitiesData, abilityDescriptions } = useAbilitiesData();
  const [heroId, setHeroId] = useState<number | null>(null);
  const hero = ctx.allProfiles.find((h) => h.id === heroId) ?? ctx.allProfiles[0];
  const partners = useMemo(() => (hero ? bestPartners(hero, ctx.allProfiles, 10) : []), [hero, ctx.allProfiles]);
  if (!hero) return <Empty>Loading heroes…</Empty>;
  const ability = hero.abilities[0];
  const abilityText = ability ? getAbilityDescription(ability, abilityDescriptions) : null;
  const abilityData = ability ? (abilitiesData?.set_base?.[ability] ?? null) : null;

  return (
    <div className="adv-stack">
      <div className="adv-toolbar">
        <label className="adv-source">
          Hero:
          <select value={hero.id} onChange={(e) => setHeroId(Number(e.target.value))}>
            {ctx.allProfiles.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} (tier {h.tier})
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="adv-grid2">
        <Card title={<HeroIcon unitId={hero.id} heroesData={heroesData} />}>
          <div className="adv-meta">
            Tier {hero.tier} · {hero.keywords.map(allianceName).join(', ')} · {hero.melee ? 'Melee' : `Ranged (${hero.range})`}
          </div>
          <TraitTags profile={hero} />
          <div className="adv-stats">
            <span>HP {hero.health.join('/')}</span>
            <span>DPS {hero.dps.map((d) => Math.round(d)).join('/')}</span>
            <span>Armor {hero.armor}</span>
            <span>Magic resist {hero.magicResist}%</span>
            <span>Mana {hero.maxMana || '-'}</span>
          </div>
          {abilityText && (
            <>
              <h4 className="adv-sub">{abilityText.name}</h4>
              <p className="adv-desc">{formatAbilityDescription(abilityText.description, abilityData)}</p>
            </>
          )}
        </Card>
        <Card title="Best partners">
          <table className="adv-table">
            <tbody>
              {partners.map((p) => (
                <tr key={p.hero.id}>
                  <td>
                    <HeroIcon unitId={p.hero.id} heroesData={heroesData} />
                  </td>
                  <td>
                    <span className="adv-score adv-score--mid">{Math.round(p.score * 100)}</span>
                  </td>
                  <td>
                    <Reasons items={p.reasons} max={3} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
      <EstimateNote />
    </div>
  );
};

export const WeightsPanel = ({ engine, onClose }: { engine: AdvisorEngine; onClose: () => void }) => {
  const { weights, setWeights } = engine;
  const total = (Object.values(weights) as number[]).reduce((s, v) => s + Math.max(0, v), 0) || 1;
  return (
    <Card
      title="Scoring weights"
      aside={
        <span className="adv-actions">
          <button type="button" className="adv-link" onClick={() => setWeights({ ...DEFAULT_WEIGHTS })}>
            Reset
          </button>
          <button type="button" className="adv-link" onClick={onClose}>
            Close
          </button>
        </span>
      }
      className="adv-weights"
    >
      {(Object.keys(weights) as ScorePart[]).map((k) => (
        <label key={k} className="adv-weights__row">
          <span>{WEIGHT_LABELS[k]}</span>
          <input
            type="range"
            min={0}
            max={50}
            value={weights[k]}
            onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })}
          />
          <span className="adv-weights__value">{Math.round((Math.max(0, weights[k]) / total) * 100)}%</span>
        </label>
      ))}
      <p className="adv-note">Weights are normalised to 100%. They change how heroes and builds are ranked, not the game itself.</p>
    </Card>
  );
};
