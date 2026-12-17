import type { ReactNode } from 'react';
import type { HeroesData } from '@/utils/heroHelpers';
import { getHeroIconPath, getHeroNameById } from '@/utils/heroHelpers';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import type { Placement } from '../engine/positioning';
import { TRAIT_LABELS, type HeroProfile, type Trait } from '../engine/profiles';

export const HeroIcon = ({
  unitId,
  heroesData,
  rank,
  label = true,
  dim = false,
}: {
  unitId: number;
  heroesData: HeroesData | null;
  rank?: number;
  label?: boolean;
  dim?: boolean;
}) => {
  const name = getHeroNameById(unitId, heroesData);
  return (
    <span className={`adv-hero ${dim ? 'adv-hero--dim' : ''}`} title={name}>
      <img className="adv-hero__img" src={getHeroIconPath(unitId, heroesData)} alt={name} />
      {label && <span className="adv-hero__name">{name}</span>}
      {rank ? <span className="adv-hero__stars">{'★'.repeat(rank)}</span> : null}
    </span>
  );
};

export const ScorePill = ({ value, title }: { value: number; title?: string }) => {
  const tone = value >= 75 ? 'high' : value >= 55 ? 'mid' : 'low';
  return (
    <span className={`adv-score adv-score--${tone}`} title={title ?? 'Estimated strategic score (0-100), not a win probability'}>
      {value}
    </span>
  );
};

export const LetterBadge = ({ letter }: { letter: string }) => (
  <span className={`adv-letter adv-letter--${letter.toLowerCase()}`}>{letter}</span>
);

export const Reasons = ({ items, max = 4 }: { items: string[]; max?: number }) =>
  items.length ? (
    <ul className="adv-reasons">
      {items.slice(0, max).map((r) => (
        <li key={r}>{r}</li>
      ))}
    </ul>
  ) : null;

export const TraitTags = ({ profile, only }: { profile: HeroProfile; only?: Trait[] }) => (
  <span className="adv-tags">
    {[...profile.traits]
      .filter((t) => (only ? only.includes(t) : t !== 'frontline' && t !== 'backline'))
      .map((t) => (
        <span key={t} className="adv-tag">
          {TRAIT_LABELS[t]}
        </span>
      ))}
  </span>
);

export const Card = ({ title, aside, children, className = '' }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`adv-card ${className}`}>
    {(title || aside) && (
      <header className="adv-card__header">
        {title && <h3 className="adv-card__title">{title}</h3>}
        {aside}
      </header>
    )}
    {children}
  </section>
);

export const Empty = ({ children }: { children: ReactNode }) => <div className="adv-empty">{children}</div>;

export const EstimateNote = () => (
  <p className="adv-note">
    Scores are estimated strategic rankings from game data (hero hints, alliances, stats, items) - not measured win rates.
  </p>
);

/** Choose whether to analyse the live board or a saved build (works without a match). */
export const TeamSourcePicker = ({ engine }: { engine: AdvisorEngine }) => (
  <label className="adv-source">
    Analyse:
    <select value={engine.source} onChange={(e) => engine.setSource(e.target.value)}>
      <option value="live">{engine.hasLiveTeam ? 'My live board' : 'My live board (no match)'}</option>
      {engine.savedBuilds.map((b) => (
        <option key={b.id} value={b.id}>
          Saved build: {b.name}
        </option>
      ))}
    </select>
  </label>
);

export const NeedsTeam = ({ engine, what }: { engine: AdvisorEngine; what: string }) => (
  <Empty>
    No heroes to analyse. Start a match, or pick a saved build above to see {what}.
    {engine.savedBuilds.length === 0 && ' (Import or save builds in the Build Creator first.)'}
  </Empty>
);

/** 8x4 board, front row on top (closest to the enemy). `marks` highlights cells by "x,y". */
export const MiniBoard = ({
  placements,
  heroesData,
  marks,
  statuses,
}: {
  placements: Placement[];
  heroesData: HeroesData | null;
  marks?: Map<string, 'move' | 'ok' | 'target'>;
  statuses?: Map<string, { kind: 'board' | 'bench' | 'missing' | 'unknown'; title: string }>;
}) => (
  <div className="adv-board">
    {[3, 2, 1, 0].map((y) => (
      <div key={y} className="adv-board__row">
        <span className="adv-board__label">{y === 3 ? 'Front' : y === 0 ? 'Back' : ''}</span>
        {Array.from({ length: 8 }, (_, x) => {
          const p = placements.find((pl) => pl.x === x && pl.y === y);
          const mark = marks?.get(`${x},${y}`);
          const status = statuses?.get(`${x},${y}`);
          return (
            <div
              key={x}
              className={`adv-board__cell ${p ? `adv-board__cell--${p.role === 'Target Dummy' ? 'target-dummy' : p.role.split(' ')[0]!.toLowerCase()}` : ''} ${mark ? `adv-board__cell--mark-${mark}` : ''}`}
              title={status?.title}
            >
              {p && <HeroIcon unitId={p.unitId} heroesData={heroesData} rank={p.rank} label={false} dim={status?.kind === 'missing'} />}
              {status && <span className={`adv-board__status adv-board__status--${status.kind}`} aria-label={status.title}
                data-short-label={status.kind === 'board' ? 'BD' : status.kind === 'bench' ? 'BN' : status.kind === 'missing' ? 'N' : '?'}>
                {status.kind === 'board' ? 'BOARD' : status.kind === 'bench' ? 'BENCH' : status.kind === 'missing' ? 'NEED' : '?'}
              </span>}
            </div>
          );
        })}
      </div>
    ))}
  </div>
);
