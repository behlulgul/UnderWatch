import { useMemo, useState } from 'react';
import { ItemDisplay } from '@/components/ui/ItemDisplay';
import { useItemsLocalization } from '@/features/items/hooks/useItemsLocalization';
import { useAbilitiesData } from '@/features/heroes/hooks/useAbilitiesData';
import { formatAbilityDescription, getAbilityDescription } from '@/components/ui/AbilityDisplay/utils';
import { allianceName } from '../engine/alliances';
import { bestHoldersForItem, bestItemsForHero, type ItemContext } from '../engine/items';
import { recommendFormation } from '../engine/positioning';
import { DEFAULT_WEIGHTS, WEIGHT_LABELS, type ScorePart } from '../engine/scoring';
import { bestPartners } from '../engine/synergy';
import { analyzeTeam } from '../engine/team';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import { Card, Empty, EstimateNote, HeroIcon, LetterBadge, MiniBoard, NeedsTeam, Reasons, TeamSourcePicker, TraitTags } from './common';

const useItemContext = (engine: AdvisorEngine): ItemContext => {
  const { ctx, team } = engine;
  return useMemo(() => {
    const counts = new Map<number, number>();
    for (const id of new Set(team.units.map((u) => u.unitId))) {
      for (const kw of ctx.profiles.get(id)?.keywords ?? []) counts.set(kw, (counts.get(kw) ?? 0) + 1);
    }
    return { allProfiles: ctx.allProfiles, teamKeywordCounts: counts, enemies: ctx.enemies.map((e) => e.analysis) };
  }, [ctx, team]);
};

export const ItemsPanel = ({ engine }: { engine: AdvisorEngine }) => {
  const { ctx, team, heroesData } = engine;
  const { itemsLocalization } = useItemsLocalization();
  const itemCtx = useItemContext(engine);
  const teamHeroes = useMemo(
    () => [...new Set(team.units.map((u) => u.unitId))].map((id) => ctx.profiles.get(id)).filter((p) => !!p) as NonNullable<ReturnType<typeof ctx.profiles.get>>[],
    [team, ctx]
  );
  const heroChoices = teamHeroes.length ? teamHeroes : ctx.allProfiles;
  const [heroId, setHeroId] = useState<number | null>(null);
  const hero = heroChoices.find((h) => h.id === heroId) ?? heroChoices[0];
  const ranked = useMemo(() => (hero ? bestItemsForHero(hero, ctx.items, itemCtx, 9) : []), [hero, ctx.items, itemCtx]);
  const equipItems = ctx.ownedItems.filter((i) => i.kind !== 'placeable');

  return (
    <div className="adv-stack">
      <TeamSourcePicker engine={engine} />
      {engine.source === 'live' && (
        <Card title="Your items - best holders">
          {equipItems.length === 0 ? (
            <Empty>{engine.hasLiveTeam ? 'You have no items yet.' : 'Your items appear here during a match.'}</Empty>
          ) : teamHeroes.length === 0 ? (
            <Empty>Put heroes on your board to get holder suggestions.</Empty>
          ) : (
            <table className="adv-table">
              <tbody>
                {equipItems.map((item, idx) => {
                  const holders = bestHoldersForItem(item, teamHeroes, itemCtx);
                  return (
                    <tr key={`${item.id}-${idx}`}>
                      <td className="adv-item">
                        <ItemDisplay items={item.raw} itemsLocalization={itemsLocalization} size="small" />
                        <span>{item.name}</span>
                      </td>
                      <td>
                        {holders.map((h, i) => (
                          <div key={h.hero.id} className={i ? 'adv-muted' : ''}>
                            <LetterBadge letter={h.score.priority} /> {h.hero.name}
                            {i === 0 && <Reasons items={h.score.reasons} max={2} />}
                          </div>
                        ))}
                        {!holders.length && <span className="adv-muted">No legal holder on your board</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      )}

      <Card
        title="Best items for a hero"
        aside={
          <select value={hero?.id ?? ''} onChange={(e) => setHeroId(Number(e.target.value))}>
            {heroChoices.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        }
      >
        {hero && (
          <>
            <div className="adv-hero-line">
              <HeroIcon unitId={hero.id} heroesData={heroesData} /> <TraitTags profile={hero} />
            </div>
            <table className="adv-table">
              <tbody>
                {ranked.slice(0, 6).map((s, i) => (
                  <tr key={s.item.id}>
                    <td className="adv-item">
                      <ItemDisplay items={s.item.raw} itemsLocalization={itemsLocalization} size="small" />
                      <span>
                        {s.item.name} <span className="adv-muted">· tier {s.item.tier}</span>
                      </span>
                    </td>
                    <td>
                      <LetterBadge letter={s.priority} />
                    </td>
                    <td>
                      <Reasons items={s.reasons} max={3} />
                      {i === 0 && ranked.length > 6 && (
                        <span className="adv-muted">Alternatives: {ranked.slice(6).map((a) => a.item.name).join(', ')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="adv-note">
              Only items available in this game version are listed; items the hero can't use (ranged-only, needs an ability) are excluded.
            </p>
          </>
        )}
      </Card>
    </div>
  );
};

export const PositioningPanel = ({ engine }: { engine: AdvisorEngine }) => {
  const { ctx, team, heroesData } = engine;
  const [against, setAgainst] = useState<string>('all');
  const enemies = against === 'all' ? ctx.enemies : ctx.enemies.filter((e) => e.name === against);
  const formation = useMemo(() => {
    const analysis = analyzeTeam(team.units, ctx.profiles);
    return recommendFormation(analysis.units, enemies.map((e) => e.analysis));
  }, [team, ctx.profiles, enemies]);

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
      </div>
      {!team.units.length ? (
        <NeedsTeam engine={engine} what="a formation" />
      ) : (
        <div className="adv-grid2">
          <Card title="Recommended formation">
            <MiniBoard placements={formation.placements} heroesData={heroesData} />
            <div className="adv-legend">
              <span className="adv-board__cell--tank">Tank</span>
              <span className="adv-board__cell--melee">Melee damage</span>
              <span className="adv-board__cell--support">Support</span>
              <span className="adv-board__cell--ranged">Ranged damage</span>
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
