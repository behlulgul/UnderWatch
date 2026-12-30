import { useMemo, useState } from 'react';
import { ItemDisplay } from '@/components/ui/ItemDisplay';
import { useItemsLocalization } from '@/features/items/hooks/useItemsLocalization';
import type { GameItem } from '../engine/items';
import type { Build } from '@/types';
import {
  DEFAULT_ITEM_WEIGHTS,
  ITEM_WEIGHT_LABELS,
  THREAT_ANSWERS,
  analyzeItemChoices,
  assignItems,
  buildItemPriorities,
  guideListsItem,
  itemProfile,
  opportunityCost,
  rankHolders,
  rankItemsForHero,
  situationalNote,
  type BuildItemPick,
  type ItemAdvisorContext,
  type ItemHeroScore,
  type ItemScorePart,
} from '../engine/itemAdvisor';
import type { HeroProfile } from '../engine/profiles';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import { Card, Empty, HeroIcon, Reasons, ScorePill, TeamSourcePicker, TraitTags } from './common';

type Localization = ReturnType<typeof useItemsLocalization>['itemsLocalization'];

const ItemCell = ({ item, loc, tier = true }: { item: GameItem; loc: Localization; tier?: boolean }) => (
  <span className="adv-item">
    <ItemDisplay items={item.raw} itemsLocalization={loc} size="small" />
    <span>
      {item.name}
      {tier && <span className="adv-muted"> · tier {item.tier}</span>}
    </span>
  </span>
);

const ProsCons = ({ pros, cons, max = 3 }: { pros: string[]; cons: string[]; max?: number }) => (
  <div className="adv-proscons">
    {pros.slice(0, max).map((p) => (
      <div key={p} className="adv-pro">+ {p}</div>
    ))}
    {cons.slice(0, max).map((c) => (
      <div key={c} className="adv-con">− {c}</div>
    ))}
  </div>
);

const PartBars = ({ parts }: { parts: Record<ItemScorePart, number> }) => (
  <div className="adv-parts">
    {(Object.keys(ITEM_WEIGHT_LABELS) as ItemScorePart[]).map((k) => (
      <div key={k} className="adv-parts__row">
        <span>{ITEM_WEIGHT_LABELS[k]}</span>
        <div className="adv-parts__bar">
          <div style={{ width: `${Math.round(parts[k] * 100)}%` }} />
        </div>
        <span className="adv-parts__value">{Math.round(parts[k] * 100)}</span>
      </div>
    ))}
  </div>
);

const Priority = ({ value }: { value: 'High' | 'Medium' | 'Low' }) => (
  <span className={`adv-prio adv-prio--${value.toLowerCase()}`}>{value}</span>
);

const Effects = ({ item }: { item: GameItem }) => {
  const p = itemProfile(item);
  return (
    <div className="adv-effects">
      {p.effects.map((e) => (
        <span key={e.label} className="adv-tag">
          {e.label}
        </span>
      ))}
      {p.drawbacks.map((d) => (
        <span key={d} className="adv-tag adv-tag--bad">
          {d}
        </span>
      ))}
    </div>
  );
};

const ItemWeightsEditor = ({ engine }: { engine: AdvisorEngine }) => {
  const { itemWeights: w, setItemWeights } = engine;
  const total = (Object.values(w) as number[]).reduce((s, v) => s + Math.max(0, v), 0) || 1;
  return (
    <div className="adv-weights adv-item-weights">
      {(Object.keys(ITEM_WEIGHT_LABELS) as ItemScorePart[]).map((k) => (
        <label key={k} className="adv-weights__row">
          <span>{ITEM_WEIGHT_LABELS[k]}</span>
          <input type="range" min={0} max={50} value={w[k]} onChange={(e) => setItemWeights({ ...w, [k]: Number(e.target.value) })} />
          <span className="adv-weights__value">{Math.round((Math.max(0, w[k]) / total) * 100)}%</span>
        </label>
      ))}
      <button type="button" className="adv-link" onClick={() => setItemWeights({ ...DEFAULT_ITEM_WEIGHTS })}>
        Reset item weights
      </button>
    </div>
  );
};

export const ItemAdvisorPanel = ({ engine, targetBuild }: { engine: AdvisorEngine; targetBuild: Build | null }) => {
  const { ctx, team, heroesData, allItems, liveItemChoices, ownedWithHolders, itemWeights, matchedBuild, savedBuilds, abilityFacts } = engine;
  const { itemsLocalization: loc } = useItemsLocalization();

  const teamHeroes = useMemo(
    () => [...new Set(team.units.map((u) => u.unitId))].map((id) => ctx.profiles.get(id)).filter((p): p is HeroProfile => !!p),
    [team, ctx.profiles]
  );
  const actx = useMemo<ItemAdvisorContext>(
    () => ({ facts: abilityFacts, allProfiles: ctx.allProfiles, team: teamHeroes, build: targetBuild ?? matchedBuild, enemies: ctx.enemies, level: ctx.level, weights: itemWeights }),
    [abilityFacts, ctx.allProfiles, teamHeroes, targetBuild, matchedBuild, ctx.enemies, ctx.level, itemWeights]
  );

  const [manual, setManual] = useState<number[] | null>(null);
  const [showWeights, setShowWeights] = useState(false);
  const pickable = useMemo(() => ctx.items.filter((i) => i.kind !== 'placeable'), [ctx.items]);
  const choices = useMemo(
    () => (manual ? manual.map((id) => allItems.find((i) => i.id === id)).filter((i): i is GameItem => !!i) : liveItemChoices),
    [manual, allItems, liveItemChoices]
  );
  const usingLive = !manual && liveItemChoices.length > 0;
  const pick = useMemo(() => analyzeItemChoices(choices, ownedWithHolders, actx), [choices, ownedWithHolders, actx]);

  const heldBy = useMemo(() => {
    const m = new Map<number, GameItem>();
    for (const o of ownedWithHolders) if (o.holderId !== null) m.set(o.holderId, o.item);
    return m;
  }, [ownedWithHolders]);
  const currentItem = (heroId: number) => heldBy.get(heroId);

  const addChoice = (id: number) => setManual([...(manual ?? liveItemChoices.map((i) => i.id)), id].slice(-6));
  const removeChoice = (id: number) => setManual((manual ?? liveItemChoices.map((i) => i.id)).filter((x) => x !== id));

  // "Best hero to equip" is a separate decision from "best item to pick".
  const [equipId, setEquipId] = useState<number | null>(null);
  const equipOptions = useMemo(() => {
    const seen = new Map<number, GameItem>();
    for (const i of [...choices, ...ownedWithHolders.map((o) => o.item)]) seen.set(i.id, i);
    return [...seen.values()];
  }, [choices, ownedWithHolders]);
  const equipItem = equipOptions.find((i) => i.id === equipId) ?? pick.best?.item ?? equipOptions[0] ?? null;
  const equipHolders = useMemo(
    () => (equipItem ? rankHolders(equipItem, teamHeroes.length ? teamHeroes : ctx.allProfiles, actx).slice(0, teamHeroes.length ? 10 : 5) : []),
    [equipItem, teamHeroes, ctx.allProfiles, actx]
  );

  const placement = useMemo(
    () => (ownedWithHolders.length && teamHeroes.length ? assignItems(ownedWithHolders.map((o) => o.item), teamHeroes, actx) : null),
    [ownedWithHolders, teamHeroes, actx]
  );

  const [buildId, setBuildId] = useState<string | null>(null);
  const priorityBuild = savedBuilds.find((b) => b.id === buildId) ?? targetBuild ?? matchedBuild ?? savedBuilds.find((b) => b.featured) ?? savedBuilds[0] ?? null;
  const priorities = useMemo(
    () => (priorityBuild ? buildItemPriorities(priorityBuild, ctx.items, ctx.profiles, actx) : null),
    [priorityBuild, ctx.items, ctx.profiles, actx]
  );

  const heroChoices = teamHeroes.length ? teamHeroes : ctx.allProfiles;
  const [heroId, setHeroId] = useState<number | null>(null);
  const hero = heroChoices.find((h) => h.id === heroId) ?? heroChoices[0];
  const heroItems = useMemo(() => (hero ? rankItemsForHero(hero, ctx.items, actx, 8) : []), [hero, ctx.items, actx]);

  const threatSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of ctx.enemies) for (const t of e.analysis.threats) if (THREAT_ANSWERS[t.id]) counts.set(THREAT_ANSWERS[t.id]!.label, (counts.get(THREAT_ANSWERS[t.id]!.label) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [ctx.enemies]);

  const best = pick.best;
  const holderLine = (s: ItemHeroScore | null) => {
    if (!s) return <span className="adv-muted">No eligible hero</span>;
    const cur = currentItem(s.hero.id);
    return (
      <span className="adv-holder">
        <HeroIcon unitId={s.hero.id} heroesData={heroesData} />
        <ScorePill value={s.total} />
        {cur && <span className="adv-muted">now holds {cur.name}</span>}
      </span>
    );
  };
  const pickRow = (p: BuildItemPick) => (
    <li key={`${p.item.id}-${p.hero.id}`}>
      <ItemCell item={p.item} loc={loc} tier={false} /> <span className="adv-muted">→</span> <HeroIcon unitId={p.hero.id} heroesData={heroesData} />{' '}
      <ScorePill value={p.score} />
    </li>
  );

  return (
    <div className="adv-stack">
      <TeamSourcePicker engine={engine} />

      <Card
        title="Item choice - best item to pick"
        aside={
          <button type="button" className="adv-link" onClick={() => setShowWeights((v) => !v)}>
            {showWeights ? 'Hide weights' : 'Item weights'}
          </button>
        }
      >
        {showWeights && <ItemWeightsEditor engine={engine} />}
        <div className="adv-choices">
          <span className={usingLive ? 'adv-good' : 'adv-muted'}>
            {usingLive ? 'Live offer from the game' : manual ? 'Manual choices' : 'No item offer right now'}
          </span>
          {choices.map((i) => (
            <span key={i.id} className="adv-chip">
              <ItemCell item={i} loc={loc} tier={false} />
              <button type="button" title="Remove" onClick={() => removeChoice(i.id)}>
                ×
              </button>
            </span>
          ))}
          <select value="" onChange={(e) => e.target.value && addChoice(Number(e.target.value))}>
            <option value="">+ Add item…</option>
            {[1, 2, 3, 4, 5].map((t) => (
              <optgroup key={t} label={`Tier ${t}`}>
                {pickable
                  .filter((i) => i.tier === t && !choices.some((c) => c.id === i.id))
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          {manual && (
            <button type="button" className="adv-link" onClick={() => setManual(null)}>
              {liveItemChoices.length ? 'Use live offer' : 'Clear'}
            </button>
          )}
        </div>

        {choices.length === 0 ? (
          <Empty>When the game offers you items, they appear here automatically. You can also add the choices you see manually.</Empty>
        ) : (
          <>
            {best && (
              <>
                <h4 className="adv-sub">1. Best overall choice</h4>
                <div className="adv-pick-best">
                  <div className="adv-pick-best__head">
                    <ItemCell item={best.item} loc={loc} />
                    <ScorePill value={best.score} />
                    <Priority value={best.priority} />
                  </div>
                  <Effects item={best.item} />
                  {best.planned ? (
                    <p className="adv-desc">
                      <strong>Equip on:</strong> {best.planned.hero.name}
                      {currentItem(best.planned.hero.id) ? ` (now holds ${currentItem(best.planned.hero.id)!.name})` : ' (no item now)'}
                      {best.displaced &&
                        (best.displaced.to
                          ? ` - move ${best.displaced.item.name} to ${best.displaced.to.name}.`
                          : ` - ${best.displaced.item.name} has no better holder and comes off.`)}
                    </p>
                  ) : (
                    best.bestFit && (
                      <p className="adv-desc">
                        <strong>Best holder:</strong> {best.bestFit.hero.name}
                      </p>
                    )
                  )}
                  <ProsCons pros={(best.planned ?? best.bestFit)?.reasons ?? []} cons={(best.planned ?? best.bestFit)?.cons ?? []} max={4} />
                  {teamHeroes.length > 0 && <p className="adv-muted">Team item value +{best.gain} (score points gained by taking it, after re-placing your items).</p>}
                </div>
              </>
            )}

            <details className="adv-more">
            <summary>Full comparison: ranking, holders, reasons, build and enemy fit</summary>
            <h4 className="adv-sub">2. Ranking of all available items</h4>
            <table className="adv-table">
              <tbody>
                {pick.ranked.map((c, i) => (
                  <tr key={c.item.id}>
                    <td className="adv-rank__pos">{i + 1}</td>
                    <td>
                      <ItemCell item={c.item} loc={loc} />
                    </td>
                    <td>
                      <ScorePill value={c.score} />
                    </td>
                    <td>
                      <Priority value={c.priority} />
                    </td>
                    <td>{c.planned ? c.planned.hero.name : (c.bestFit?.hero.name ?? '-')}</td>
                    <td className="adv-muted">{teamHeroes.length ? `+${c.gain} team value` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h4 className="adv-sub">3. Best hero for each item</h4>
            <table className="adv-table">
              <tbody>
                {pick.ranked.map((c) => (
                  <tr key={c.item.id}>
                    <td>
                      <ItemCell item={c.item} loc={loc} tier={false} />
                    </td>
                    <td>
                      {c.holders.slice(0, 3).map((h, i) => (
                        <div key={h.hero.id} className={i ? 'adv-muted' : ''}>
                          {holderLine(h)}
                        </div>
                      ))}
                      {!c.holders.length && <span className="adv-muted">No eligible hero on your board</span>}
                      {c.planned && c.bestFit && c.planned.hero.id !== c.bestFit.hero.id && (
                        <div className="adv-note">
                          Best fit is {c.bestFit.hero.name}, but {currentItem(c.bestFit.hero.id)?.name ?? 'another item'} is worth more there - give it to{' '}
                          {c.planned.hero.name} instead.
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h4 className="adv-sub">4. Explanation of each recommendation</h4>
            <ul className="adv-strategies">
              {pick.ranked.map((c, i) => {
                const s = c.planned ?? c.bestFit;
                return (
                  <li key={c.item.id} className={i === 0 ? 'is-best' : ''}>
                    <div className="adv-strategies__head">
                      <strong>{c.item.name}</strong> <ScorePill value={c.score} /> <Priority value={c.priority} />
                      {s && <span className="adv-muted">→ {s.hero.name}</span>}
                    </div>
                    <Effects item={c.item} />
                    <ProsCons pros={s?.reasons ?? []} cons={s?.cons ?? []} max={4} />
                  </li>
                );
              })}
            </ul>

            {best && pick.ranked.length > 1 && (
              <>
                <h4 className="adv-sub">5. Alternative choices</h4>
                <ul className="adv-list">
                  {pick.ranked.slice(1).map((c) => {
                    const lose = opportunityCost(best, c);
                    return (
                      <li key={c.item.id}>
                        <strong>{c.item.name}</strong> → {c.planned?.hero.name ?? c.bestFit?.hero.name ?? '-'}. {situationalNote(c.profile)}
                        {lose.length > 0 && <div className="adv-muted">Taking {best.item.name} instead: {lose.join('; ')}.</div>}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

            <h4 className="adv-sub">6. Build-specific compatibility</h4>
            <p className="adv-desc">
              {matchedBuild
                ? `Compared with your build "${matchedBuild.name}"${engine.source === 'live' ? ' (the saved build closest to your board)' : ''}.`
                : 'No saved build matches your board - build synergy uses your current heroes only.'}
            </p>
            <table className="adv-table">
              <tbody>
                {pick.ranked.map((c) => {
                  const s = c.planned ?? c.bestFit;
                  return (
                    <tr key={c.item.id}>
                      <td>{c.item.name}</td>
                      <td>
                        <ScorePill value={Math.round((s?.parts.build ?? 0) * 100)} title="Build synergy (0-100)" />
                      </td>
                      <td className="adv-muted">{matchedBuild && guideListsItem(matchedBuild, c.item) ? 'Listed in the build guide' : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <h4 className="adv-sub">7. Enemy-specific considerations</h4>
            {threatSummary.length ? (
              <p className="adv-desc">
                Opponents show: {threatSummary.map(([label, n]) => `${label} (${n})`).join(', ')}.
              </p>
            ) : (
              <p className="adv-desc">No clear enemy threats visible yet.</p>
            )}
            <p className="adv-desc">
              {pick.enemyShift
                ? `The enemy boards change the pick: ignoring them, ${pick.enemyShift.without.name} would rank first; their threats make ${pick.enemyShift.with.name} the better choice.`
                : ctx.enemies.length
                  ? 'The enemy boards do not change the pick.'
                  : ''}
            </p>
            <table className="adv-table">
              <tbody>
                {pick.ranked.map((c) => {
                  const s = c.planned ?? c.bestFit;
                  return (
                    <tr key={c.item.id}>
                      <td>{c.item.name}</td>
                      <td>
                        <ScorePill value={Math.round((s?.parts.enemy ?? 0) * 100)} title="Enemy counter value (0-100)" />
                      </td>
                      <td className="adv-muted">{s?.reasons.filter((r) => r.startsWith('Answers')).join(' · ')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </details>

            {pick.notes.length > 0 && (
              <details className="adv-gaps" open>
                <summary>Limited information</summary>
                <ul>
                  {pick.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
        <p className="adv-note">
          Scores (0-100) are strategic compatibility estimates built only from item and hero data in this game version - not win
          probabilities. Item tier is just one part of the score.
        </p>
      </Card>

      <Card
        title="Best hero to equip"
        aside={
          equipOptions.length > 0 && (
            <select value={equipItem?.id ?? ''} onChange={(e) => setEquipId(Number(e.target.value))}>
              {equipOptions.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          )
        }
      >
        {!equipItem ? (
          <Empty>Pick or add an item above to see which hero should hold it.</Empty>
        ) : (
          <>
            <ItemCell item={equipItem} loc={loc} />
            <Effects item={equipItem} />
            {!teamHeroes.length && <p className="adv-note">No team - showing the best holders among all heroes.</p>}
            <table className="adv-table">
              <tbody>
                {equipHolders.map((h, i) => (
                  <tr key={h.hero.id} className={i === 0 ? '' : 'is-weak'}>
                    <td>
                      <HeroIcon unitId={h.hero.id} heroesData={heroesData} />
                    </td>
                    <td>
                      <ScorePill value={h.total} />
                    </td>
                    <td className="adv-muted">{currentItem(h.hero.id) ? `holds ${currentItem(h.hero.id)!.name}` : ''}</td>
                    <td>
                      <ProsCons pros={h.reasons} cons={h.cons} max={2} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {equipHolders[0] && (
              <>
                <h4 className="adv-sub">Score breakdown - {equipHolders[0].hero.name}</h4>
                <PartBars parts={equipHolders[0].parts} />
              </>
            )}
          </>
        )}
      </Card>

      {engine.source === 'live' && (
        <Card title="Your items - suggested placement">
          {!ownedWithHolders.length ? (
            <Empty>{engine.hasLiveTeam ? 'You have no items yet.' : 'Your items appear here during a match.'}</Empty>
          ) : !placement ? (
            <Empty>Put heroes on your board to get placement suggestions.</Empty>
          ) : (
            <table className="adv-table">
              <tbody>
                {placement.pairs.map((p, idx) => {
                  const owned = ownedWithHolders[idx];
                  const now = owned?.holderId != null ? ctx.profiles.get(owned.holderId) : null;
                  const target = p.score?.hero ?? null;
                  const move = target && now?.id !== target.id;
                  return (
                    <tr key={`${p.item.id}-${idx}`}>
                      <td>
                        <ItemCell item={p.item} loc={loc} tier={false} />
                      </td>
                      <td className="adv-muted">{now ? `on ${now.name}` : 'unequipped'}</td>
                      <td>
                        {target ? (
                          <span className={move ? 'adv-con' : 'adv-pro'}>
                            {move ? `→ move to ${target.name}` : '✓ keep'} <ScorePill value={p.score!.total} />
                          </span>
                        ) : (
                          <span className="adv-muted">No eligible free hero</span>
                        )}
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
        title="Build item priorities"
        aside={
          savedBuilds.length > 0 && (
            <select value={priorityBuild?.id ?? ''} onChange={(e) => setBuildId(e.target.value)}>
              {savedBuilds.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )
        }
      >
        {!priorities || !priorityBuild ? (
          <Empty>Save or import builds in the Build Creator to get item priorities per build.</Empty>
        ) : (
          <>
            <div className="adv-grid3">
              <div>
                <h4 className="adv-sub">Offensive</h4>
                <ul className="adv-list">{priorities.offensive.map(pickRow)}</ul>
              </div>
              <div>
                <h4 className="adv-sub">Defensive</h4>
                <ul className="adv-list">{priorities.defensive.map(pickRow)}</ul>
              </div>
              <div>
                <h4 className="adv-sub">Utility</h4>
                <ul className="adv-list">{priorities.utility.map(pickRow)}</ul>
              </div>
            </div>
            <h4 className="adv-sub">Core heroes</h4>
            <ul className="adv-list">
              {priorities.core.map((c) => (
                <li key={c.hero.id}>
                  <HeroIcon unitId={c.hero.id} heroesData={heroesData} />: {c.picks.map((p) => `${p.item.name} (${p.score})`).join(', ') || '-'}
                </li>
              ))}
            </ul>
            {priorities.flexible.length > 0 && (
              <>
                <h4 className="adv-sub">Flexible heroes</h4>
                <ul className="adv-list">
                  {priorities.flexible.map((c) => (
                    <li key={c.hero.id}>
                      <HeroIcon unitId={c.hero.id} heroesData={heroesData} />: {c.picks.map((p) => `${p.item.name} (${p.score})`).join(', ') || '-'}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h4 className="adv-sub">Situational - against…</h4>
            <ul className="adv-list">
              {priorities.situational.map((s) => (
                <li key={s.threat}>
                  <strong>{s.threat}:</strong> {s.picks.map((p) => `${p.item.name} on ${p.hero.name}`).join(', ')}
                </li>
              ))}
            </ul>
            {(priorityBuild.items?.length ?? 0) > 0 && (
              <p className="adv-muted">Build guide items: {priorityBuild.items!.join(', ')}</p>
            )}
            <p className="adv-note">Judged on the build alone (no live enemies or level). Core heroes come from the build's CORE marks.</p>
          </>
        )}
      </Card>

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
                {heroItems.map((s) => (
                  <tr key={s.item.id}>
                    <td>
                      <ItemCell item={s.item} loc={loc} />
                    </td>
                    <td>
                      <ScorePill value={s.total} />
                    </td>
                    <td>
                      <Reasons items={s.reasons} max={2} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="adv-note">Only items in this game version that the hero can use are listed (ranged-only, melee-only and ability items are filtered).</p>
          </>
        )}
      </Card>
    </div>
  );
};
