import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Hammer } from 'lucide-react';
import { Button } from '@/components/ui';
import { buildTier, rankBuilds, type BuildEvaluation } from '../engine/builds';
import { WEIGHT_LABELS, type ScorePart } from '../engine/scoring';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import { Card, Empty, EstimateNote, HeroIcon, LetterBadge, Reasons, ScorePill } from './common';

type TierFilter = 'All' | 'S' | 'A' | 'B';

const PartBars = ({ parts }: { parts: Record<ScorePart, number> }) => (
  <div className="adv-parts">
    {(Object.keys(parts) as ScorePart[]).map((k) => (
      <div key={k} className="adv-parts__row">
        <span>{WEIGHT_LABELS[k]}</span>
        <div className="adv-parts__bar">
          <div style={{ width: `${Math.round(parts[k] * 100)}%` }} />
        </div>
        <span className="adv-parts__value">{Math.round(parts[k] * 100)}</span>
      </div>
    ))}
  </div>
);

const BuildDetail = ({ ev, engine }: { ev: BuildEvaluation; engine: AdvisorEngine }) => {
  const navigate = useNavigate();
  const { heroesData } = engine;
  const core = ev.heroes.filter((h) => h.core);
  const others = ev.heroes.filter((h) => !h.core);
  const missing = ev.heroes.filter((h) => !h.ownedRank);
  const b = ev.build;
  return (
    <div className="adv-detail">
      <div className="adv-detail__head">
        {buildTier(b) && <LetterBadge letter={buildTier(b)!} />}
        <h3>{b.name}</h3>
        <ScorePill value={ev.score} />
        <Button variant="secondary" size="small" onClick={() => navigate('/build-creator', { state: { loadBuild: b } })}>
          <Hammer size={14} /> Open in Build Creator
        </Button>
      </div>
      <div className="adv-meta">
        {[b.difficulty, b.playstyle, b.underlord && `Underlord: ${b.underlord}`, ev.fit !== null && `${ev.reach} (${Math.round(ev.fit * 100)}% owned)`]
          .filter(Boolean)
          .join(' · ')}
      </div>
      {b.description && <p className="adv-desc">{b.description}</p>}

      {ev.steps.length > 0 && (
        <Card title="How to get there from your board">
          <ol className="adv-steps">
            {ev.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </Card>
      )}

      <div className="adv-grid2">
        <Card title="Core heroes">
          {core.length ? (
            <div className="adv-heroes">
              {core.map((h) => (
                <HeroIcon key={h.profile.id} unitId={h.profile.id} heroesData={heroesData} rank={h.targetRank} dim={ev.fit !== null && !h.ownedRank} />
              ))}
            </div>
          ) : (
            <Empty>No core heroes marked for this build.</Empty>
          )}
          {others.length > 0 && (
            <>
              <h4 className="adv-sub">Other heroes</h4>
              <div className="adv-heroes">
                {others.map((h) => (
                  <HeroIcon key={h.profile.id} unitId={h.profile.id} heroesData={heroesData} rank={h.targetRank} dim={ev.fit !== null && !h.ownedRank} />
                ))}
              </div>
            </>
          )}
          {ev.flexible.length > 0 && (
            <>
              <h4 className="adv-sub">Flexible heroes</h4>
              <div className="adv-heroes">
                {ev.flexible.map((f) => (
                  <HeroIcon key={f.profile.id} unitId={f.profile.id} heroesData={heroesData} />
                ))}
              </div>
            </>
          )}
          {ev.fit !== null && missing.length > 0 && (
            <>
              <h4 className="adv-sub">Still needed</h4>
              <ul className="adv-list">
                {missing.map((h) => (
                  <li key={h.profile.id}>
                    {h.profile.name} (tier {h.profile.tier}){h.core ? ' - core' : ''}
                    {h.availability !== null && <span className="adv-muted"> · {Math.round(h.availability * 100)}% of copies left</span>}
                    {h.inShop && <span className="adv-good"> · in your shop</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card title="Alliance targets">
          {ev.allianceTargets.length ? (
            <ul className="adv-list">
              {ev.allianceTargets.map((a) => (
                <li key={a.keyword}>
                  <strong>{a.name}</strong> {a.count} heroes · level {a.level}/{a.thresholds.length}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No alliance is active in this build.</Empty>
          )}
          {ev.items.length > 0 && (
            <>
              <h4 className="adv-sub">Item priorities</h4>
              <ol className="adv-list">
                {ev.items.map((i) => (
                  <li key={i.name}>
                    {i.name}
                    {i.owned && <span className="adv-good"> · owned</span>}
                    {i.bestHolder && <span className="adv-muted"> → {i.bestHolder}</span>}
                  </li>
                ))}
              </ol>
            </>
          )}
        </Card>

        <Card title="Strengths">
          <Reasons items={ev.strengths} max={6} />
          {!ev.strengths.length && <Empty>No clear strengths detected.</Empty>}
        </Card>
        <Card title="Weaknesses & counters">
          <Reasons items={ev.weaknesses} max={6} />
          {ev.watchOut.length > 0 && (
            <>
              <h4 className="adv-sub">Watch out for (current opponents)</h4>
              <Reasons items={ev.watchOut} max={4} />
            </>
          )}
          {!ev.weaknesses.length && !ev.watchOut.length && <Empty>No obvious weakness detected.</Empty>}
        </Card>
      </div>

      <Card title="Score breakdown">
        <PartBars parts={ev.parts} />
      </Card>
    </div>
  );
};

export const BuildAdvisorPanel = ({ engine }: { engine: AdvisorEngine }) => {
  const [filter, setFilter] = useState<TierFilter>('All');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const liveOwned = engine.source === 'live' ? engine.team.owned : new Map<number, number>();
  const liveBoard = engine.source === 'live' ? engine.team.boardIds : [];

  const ranked = useMemo(
    () => rankBuilds(engine.savedBuilds, engine.ctx, liveOwned, liveBoard),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine.savedBuilds, engine.ctx, engine.team, engine.source]
  );
  const shown = filter === 'All' ? ranked : ranked.filter((r) => buildTier(r.build) === filter);
  const selected = shown.find((r) => r.build.id === selectedId) ?? shown[0];
  const bestOf = (tier: string) => ranked.find((r) => buildTier(r.build) === tier);
  const bestS = bestOf('S');
  const bestA = bestOf('A');
  const alternatives = selected
    ? ranked.filter((r) => r !== selected && r.allianceTargets[0]?.keyword !== selected.allianceTargets[0]?.keyword).slice(0, 3)
    : [];

  if (engine.savedBuilds.length === 0) {
    return (
      <Empty>
        No saved builds yet. Import S/A tier builds from ChatGPT (or create your own) in the <strong>Build Creator</strong>, then
        come back to compare them against your game.
      </Empty>
    );
  }

  return (
    <div className="adv-split">
      <div className="adv-split__list">
        <div className="adv-filter">
          {(['All', 'S', 'A', 'B'] as TierFilter[]).map((t) => (
            <button key={t} type="button" className={filter === t ? 'is-active' : ''} onClick={() => setFilter(t)}>
              {t === 'All' ? 'All' : `${t} tier`}
            </button>
          ))}
        </div>
        {(bestS || bestA) && (
          <div className="adv-compare">
            {bestS && (
              <span>
                Best S: <strong>{bestS.build.name}</strong> <ScorePill value={bestS.score} />
              </span>
            )}
            {bestA && (
              <span>
                Best A: <strong>{bestA.build.name}</strong> <ScorePill value={bestA.score} />
              </span>
            )}
          </div>
        )}
        {!engine.hasLiveTeam && <p className="adv-note">No live match: builds are ranked on strategic quality only.</p>}
        <ul className="adv-rank">
          {shown.map((r, i) => (
            <li key={r.build.id}>
              <button
                type="button"
                className={`adv-rank__item ${selected?.build.id === r.build.id ? 'is-active' : ''}`}
                onClick={() => setSelectedId(r.build.id)}
              >
                <span className="adv-rank__pos">{i + 1}</span>
                {buildTier(r.build) ? <LetterBadge letter={buildTier(r.build)!} /> : <span className="adv-letter">-</span>}
                <span className="adv-rank__name">
                  {r.build.name}
                  <span className="adv-muted">
                    {r.fit !== null ? `${r.reach} · ${Math.round(r.fit * 100)}% owned` : r.build.difficulty ?? ''}
                  </span>
                </span>
                <ScorePill value={r.score} />
              </button>
            </li>
          ))}
        </ul>
        {!shown.length && <Empty>No {filter} tier builds saved.</Empty>}
        <EstimateNote />
      </div>
      <div className="adv-split__detail">
        {selected ? <BuildDetail ev={selected} engine={engine} /> : <Empty>Select a build.</Empty>}
        {alternatives.length > 0 && (
          <Card title="Alternative builds (different main alliance)">
            <ul className="adv-list">
              {alternatives.map((a) => (
                <li key={a.build.id}>
                  <button type="button" className="adv-link" onClick={() => setSelectedId(a.build.id)}>
                    {a.build.name}
                  </button>{' '}
                  <ScorePill value={a.score} />{' '}
                  <span className="adv-muted">{a.allianceTargets.slice(0, 3).map((x) => x.name).join(', ')}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
};
