import { useMemo } from 'react';
import type { Build, Unit } from '@/types';
import { ItemDisplay } from '@/components/ui/ItemDisplay';
import { useItemsLocalization } from '@/features/items/hooks/useItemsLocalization';
import {
  analyzeItemChoices, assignItems, buildItemPriorities, guideListsItem, rankHolders,
  type ItemAdvisorContext, type OwnedItem,
} from '../engine/itemAdvisor';
import type { GameItem } from '../engine/items';
import type { HeroProfile } from '../engine/profiles';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import { isPositioningContraption } from '../engine/positioning';
import { underlordNameByUnitId } from '../engine/underlords';
import { Card, HeroIcon } from './common';

type ItemEngine = Pick<AdvisorEngine, 'me' | 'heroesData' | 'allItems' | 'liveItemChoices' | 'abilityFacts' | 'itemWeights'> & {
  liveCtx: Pick<AdvisorEngine['liveCtx'], 'profiles' | 'allProfiles' | 'enemies' | 'items' | 'privatePlayer'>;
};

const onBoard = (unit: Unit) => Number.isInteger(unit.position?.x) && unit.position.x >= 0 && unit.position.x < 8 &&
  Number.isInteger(unit.position?.y) && unit.position.y >= 0 && unit.position.y < 4;

export function OptimizerItemAdvice({ engine, build, blockingWarnings }: {
  engine: ItemEngine;
  build: Build | null;
  blockingWarnings: string[];
}) {
  const { me, liveCtx: ctx, heroesData, allItems, liveItemChoices, abilityFacts, itemWeights } = engine;
  const { itemsLocalization } = useItemsLocalization();
  const boardHeroes = useMemo(() => [...new Set((me?.units ?? [])
    .filter(onBoard)
    .map((unit) => unit.unit_id))]
    .map((id) => ctx.profiles.get(id)).filter((hero): hero is HeroProfile => !!hero), [me?.units, ctx.profiles]);
  const owned = useMemo<OwnedItem[]>(() => {
    const holders = new Map((me?.units ?? []).map((unit) => [unit.entindex, unit.unit_id]));
    return (me?.item_slots ?? []).flatMap((slot) => {
      const item = allItems.find((candidate) => candidate.id === slot.item_id);
      return item && item.kind !== 'placeable'
        ? [{ item, holderId: slot.assigned_unit_entindex === null ? null : holders.get(slot.assigned_unit_entindex) ?? null }]
        : [];
    });
  }, [me?.units, me?.item_slots, allItems]);
  const unknownOwned = (me?.item_slots ?? []).some((slot) => !allItems.some((item) => item.id === slot.item_id));
  const unknownOffers = (ctx.privatePlayer?.oldest_unclaimed_reward?.choices ?? [])
    .some((choice) => choice.available !== false && !allItems.some((item) => item.id === choice.item_id));
  const incompleteBoard = (me?.units ?? []).some((unit) => {
    if (unit.position?.y < 0 || unit.unit_id <= 0) return false;
    if (!ctx.profiles.has(unit.unit_id)) return !isPositioningContraption(unit.unit_id) && !underlordNameByUnitId(unit.unit_id);
    return !onBoard(unit);
  });
  const ready = !blockingWarnings.length && !!me && Array.isArray(me.units) && Array.isArray(me.item_slots) &&
    allItems.length > 0 && !unknownOwned && !unknownOffers && !incompleteBoard && boardHeroes.length > 0;
  const context = useMemo<ItemAdvisorContext>(() => ({
    facts: abilityFacts, allProfiles: ctx.allProfiles, team: boardHeroes, build,
    enemies: ctx.enemies, level: me?.level ?? 0, weights: itemWeights,
  }), [abilityFacts, ctx.allProfiles, boardHeroes, build, ctx.enemies, me?.level, itemWeights]);
  const offers = useMemo(() => ready
    ? analyzeItemChoices(liveItemChoices.filter((item) => item.kind !== 'placeable'), owned, context)
    : null, [ready, liveItemChoices, owned, context]);
  const pick = offers?.best?.planned && offers.best.gain > 0 ? offers.best : null;
  const placement = useMemo(() => ready
    ? assignItems([...owned.map((entry) => entry.item), ...(pick ? [pick.item] : [])], boardHeroes, context)
    : null, [ready, owned, pick, boardHeroes, context]);
  const boardOffers = ready ? liveItemChoices.filter((item) => item.kind === 'placeable') : [];
  const future = useMemo(() => {
    if (!build) return null;
    const heroes = [...new Set(build.units.map((unit) => unit.unit_id))]
      .map((id) => ctx.profiles.get(id)).filter((hero): hero is HeroProfile => !!hero);
    const futureContext: ItemAdvisorContext = {
      facts: abilityFacts, allProfiles: ctx.allProfiles, team: heroes, build,
      enemies: [], level: 0, weights: itemWeights,
    };
    const missing: string[] = [];
    const listed = (build.items ?? []).flatMap((name) => {
      const item = ctx.items.find((candidate) => guideListsItem({ ...build, items: [name] }, candidate));
      if (!item) {
        missing.push(name);
        return [];
      }
      return [{ item, holder: item.kind === 'placeable' ? null : rankHolders(item, heroes, futureContext)[0] ?? null }];
    });
    if (build.items?.length) return { picks: listed.slice(0, 6), missing, listed: true };
    const priorities = buildItemPriorities(build, ctx.items, ctx.profiles, futureContext);
    const unique = new Map([...priorities.offensive, ...priorities.defensive, ...priorities.utility]
      .map((entry) => [entry.item.id, entry]));
    return {
      picks: [...unique.values()].slice(0, 6).map((entry) => ({
        item: entry.item, holder: rankHolders(entry.item, heroes, futureContext)[0] ?? null,
      })),
      missing, listed: false,
    };
  }, [build, ctx.profiles, ctx.items, ctx.allProfiles, abilityFacts, itemWeights]);
  const itemLabel = (item: GameItem) => <span className="adv-item">
    <ItemDisplay items={item.raw} itemsLocalization={itemsLocalization} size="small" />
    <strong>{item.name}</strong>
  </span>;

  return <Card title="Items · choose & equip" className="adv-optimizer-items">
    <h4>Current board{build ? ` · ${build.name}` : ''}</h4>
    {!ready ? <p className="adv-muted" role="status">
      {blockingWarnings.length ? `Live item advice paused: ${blockingWarnings[0]}` :
        unknownOwned || unknownOffers ? 'Unknown owned or offered items: cannot safely compare the full item assignment.' :
        incompleteBoard ? 'Board hero positions or identities are incomplete; live item advice paused.' :
        !allItems.length ? 'Waiting for item data.' :
        !me || !Array.isArray(me.units) || !Array.isArray(me.item_slots) ? 'Waiting for live board and item inventory data.' :
        'Deploy heroes for live item recommendations.'}
    </p> : <>
      {pick?.planned ? <div className="adv-optimizer-items__pick">
        <strong>{boardOffers.length ? 'Hero-item pick' : 'Choose'}</strong>
        {itemLabel(pick.item)} <span>→</span>
        <HeroIcon unitId={pick.planned.hero.id} heroesData={heroesData} />
        <p className="adv-note">{pick.planned.reasons[0] ?? 'Improves the estimated team item assignment.'}</p>
      </div> : <p className="adv-muted">
        {liveItemChoices.length ? boardOffers.length === liveItemChoices.length
          ? 'Board items only: choose for your formation, not a hero.'
          : 'No immediate equipment upgrade estimated from this offer.' : 'No live item offer right now.'}
      </p>}
      {boardOffers.map((item) => <div className="adv-optimizer-items__row" key={item.id}>
        {itemLabel(item)} <span>→ Place on board{guideListsItem(build, item) ? ' · build guide priority' : ''}</span>
      </div>)}
      {(offers?.ranked.length ?? 0) > 1 && <details>
        <summary>Other offered equipment</summary>
        {offers?.ranked.filter((choice) => choice !== pick).map((choice) => <div className="adv-optimizer-items__row" key={choice.item.id}>
          {itemLabel(choice.item)} <span>→</span>
          {choice.planned ? <HeroIcon unitId={choice.planned.hero.id} heroesData={heroesData} /> : <span>No better legal slot</span>}
        </div>)}
      </details>}
      <h4>{pick ? `Equip after choosing ${pick.item.name}` : 'Equip owned items now'}</h4>
      {!placement?.pairs.length && <p className="adv-muted">No owned equipment to assign.</p>}
      {placement?.pairs.map((pair, index) => <div className="adv-optimizer-items__row" key={`${pair.item.id}-${index}`}>
        {itemLabel(pair.item)} <span>→</span>
        {pair.score ? <HeroIcon unitId={pair.score.hero.id} heroesData={heroesData} /> : <span>Keep unequipped · no better legal slot</span>}
      </div>)}
    </>}
    {future && <details open>
      <summary>{future.listed ? 'Build guide targets' : 'Estimated build targets'} · {build?.name}</summary>
      <p className="adv-note">Future plan, not live offers or owned equipment. Holder suggestions are alternatives, not a simultaneous loadout.</p>
      {future.picks.map(({ item, holder }) => <div className="adv-optimizer-items__row" key={item.id}>
        {itemLabel(item)} <span>→</span>
        {item.kind === 'placeable' ? <span>Place on board</span> : holder
          ? <HeroIcon unitId={holder.hero.id} heroesData={heroesData} /> : <span>No eligible build hero</span>}
      </div>)}
      {future.missing.length > 0 && <p className="adv-muted">Guide items unavailable in this game data: {future.missing.join(', ')}.</p>}
    </details>}
    <p className="adv-note">Estimated fit, not a guaranteed outcome. Only deployed heroes receive live assignments; each listed holder has one item slot. Manual offers: Items tab.</p>
  </Card>;
}
