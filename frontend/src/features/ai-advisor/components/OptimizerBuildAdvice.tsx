import { useMemo } from 'react';
import type { Build, PlayerState, PrivatePlayerState } from '@/types';
import { getHeroNameById } from '@/utils/heroHelpers';
import { HeroPortrait } from '@/components/ui';
import { ItemDisplay } from '@/components/ui/ItemDisplay';
import { useItemsLocalization } from '@/features/items/hooks/useItemsLocalization';
import { analyzeItemChoices, assignItems, type ItemAdvisorContext, type OwnedItem } from '../engine/itemAdvisor';
import type { HeroProfile } from '../engine/profiles';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import type { FullTeamRecommendation } from '../utils/advisorCalculator';
import { scoreBuildDecisions } from '../utils/buildDecisions';
import { recommendTransitions } from '../utils/transitionAdvice';
import { Card, HeroIcon, ScorePill } from './common';
import { manageBench } from '../engine/benchManager';

export const OptimizerBuildAdvice = ({ build, engine, player, privatePlayer, now, bench }: {
  build: Build;
  engine: AdvisorEngine;
  player: PlayerState;
  privatePlayer: PrivatePlayerState;
  now: FullTeamRecommendation | null;
  bench?: ReturnType<typeof manageBench>;
}) => {
  const { ctx, heroesData, allItems, abilityFacts, itemWeights, liveItemChoices } = engine;
  const { itemsLocalization } = useItemsLocalization();
  const units = useMemo(() => (player.units ?? []).filter(u => ctx.profiles.has(u.unit_id)), [player.units, ctx.profiles]);
  const nowIds = useMemo(() => new Set(now?.members.map(m => m.unitId) ?? []), [now]);
  const transitions = useMemo(() => recommendTransitions(
    build, units, privatePlayer.shop_units ?? [], ctx.profiles, ctx.poolCounts, player.level, player.board_unit_limit,
  ), [build, units, privatePlayer.shop_units, ctx.profiles, ctx.poolCounts, player.level, player.board_unit_limit]);
  const transitionScores = useMemo(() => new Map(transitions.map(t => [t.hero.id, t])), [transitions]);
  const decisions = useMemo(() => scoreBuildDecisions(
    build, units, privatePlayer.shop_units ?? [], nowIds, transitionScores, player.level,
  ), [build, units, privatePlayer.shop_units, nowIds, transitionScores, player.level]);
  const boardHeroes = useMemo(() => [...new Set(units.filter(u => u.position.y >= 0).map(u => u.unit_id))]
    .map(id => ctx.profiles.get(id)).filter((p): p is HeroProfile => !!p), [units, ctx.profiles]);
  const owned = useMemo<OwnedItem[]>(() => {
    const byEnt = new Map(units.map(u => [u.entindex, u.unit_id]));
    return (player.item_slots ?? []).flatMap(slot => {
      const item = allItems.find(i => i.id === slot.item_id);
      if (!item || item.kind === 'placeable') return [];
      return [{ item, holderId: slot.assigned_unit_entindex == null ? null : byEnt.get(slot.assigned_unit_entindex) ?? null }];
    });
  }, [player.item_slots, units, allItems]);
  const itemContext = useMemo<ItemAdvisorContext>(() => ({
    facts: abilityFacts, allProfiles: ctx.allProfiles, team: boardHeroes, build,
    enemies: ctx.enemies, level: player.level, weights: itemWeights,
  }), [abilityFacts, ctx.allProfiles, ctx.enemies, boardHeroes, build, player.level, itemWeights]);
  const offers = useMemo(() => analyzeItemChoices(liveItemChoices, owned, itemContext), [liveItemChoices, owned, itemContext]);
  const placement = useMemo(() => assignItems(owned.map(o => o.item), boardHeroes, itemContext), [owned, boardHeroes, itemContext]);
  const benchFull = units.filter(u => u.position.y < 0).length >= 8;
  const safeSales = new Set((bench ?? manageBench(player, build, ctx.profiles))
    .filter((entry) => entry.status === 'sell').map((entry) => entry.unit.entindex));
  const canSell = safeSales.size > 0;

  return (
    <div className="adv-stack">
      <Card title="Build decisions">
        <p className="adv-note">Scores are estimates, not win rates. Buy and sell scores are separate. Through level 7, target heroes may be upgraded to 2-star even if the build asks for 1-star. Repeated shop copies assume earlier copies are bought first.</p>
        <h3>Temporary alternatives · until the target roster is owned</h3>
        {transitions.length === 0 && <p className="adv-muted">No temporary alternatives needed or available.</p>}
        <div className="ai-advisor-page__shop-row">
          {transitions.slice(0, 6).map(({ hero, score, reason }) =>
            <div key={hero.id} className="ai-advisor-page__shop-card">
              <HeroPortrait unitId={hero.id} rank={0} heroesData={heroesData} />
              <span className="ai-advisor-page__shop-card-name">{hero.name}</span>
              <ScorePill value={score} title={`Temporary hero priority: ${reason}`} />
              <span>{units.some(u => u.unit_id === hero.id) ? 'OWNED' : privatePlayer.shop_units?.some(u => u.unit_id === hero.id) ? 'IN SHOP' : 'LOOK FOR'}</span>
              <span className="adv-muted">{reason}</span>
              <span className="adv-muted">Replace when a stronger target hero is ready</span>
            </div>
          )}
        </div>
        <h3>Shop · buy priority</h3>
        {decisions.buys.length === 0 && <p className="adv-muted">No shop heroes visible.</p>}
        <div className="ai-advisor-page__shop-row">
          {decisions.buys.map(({ unit, score, reason }, index) => {
            const upgrade = unit.will_combine_two_stars || unit.will_combine_three_stars;
            const blocked = benchFull && !upgrade;
            const unaffordable = unit.gold_cost != null && unit.gold_cost > player.gold;
            return <div key={index} className="ai-advisor-page__shop-card">
              <HeroPortrait unitId={unit.unit_id} rank={0} heroesData={heroesData} />
              <span className="ai-advisor-page__shop-card-name">{getHeroNameById(unit.unit_id, heroesData)}</span>
              <ScorePill value={score} title={`Buy priority: ${reason}`} />
              <span>{score >= 80 ? (blocked || unaffordable ? 'WAIT' : 'BUY CANDIDATE') : score > 0 ? 'SITUATIONAL' : 'SKIP'}</span>
              <span className="adv-muted">{reason}</span>
              {blocked && <span className="adv-muted">{canSell ? 'Free a slot first' : 'Bench full; no safe sale'}</span>}
              {unaffordable && <span className="adv-muted">Not enough gold</span>}
            </div>;
          })}
        </div>
        <h3>Owned heroes · sell priority</h3>
        <div className="ai-advisor-page__shop-row">
          {[...decisions.sells].sort((a, b) => b.score - a.score).map(({ unit, score, reason }) =>
            <div key={unit.entindex} className="ai-advisor-page__shop-card">
              <HeroPortrait unitId={unit.unit_id} rank={unit.rank} heroesData={heroesData} />
              <span className="ai-advisor-page__shop-card-name">{getHeroNameById(unit.unit_id, heroesData)}</span>
              <ScorePill value={score} title={`Sell priority: ${reason}`} />
              <span>{score >= 85 && safeSales.has(unit.entindex) ? 'SALE CANDIDATE' : 'KEEP'}</span>
              <span className="adv-muted">{reason}</span>
            </div>
          )}
        </div>
      </Card>
      <Card title="Live item offers and holders">
        {!liveItemChoices.length && <p className="adv-muted">No item offer right now. Use the Items tab to enter choices manually.</p>}
        {offers.ranked.map(choice => <div key={choice.item.id} className="adv-item">
          <ItemDisplay items={choice.item.raw} itemsLocalization={itemsLocalization} size="small" />
          <span>
            <strong>{choice.item.name}</strong> <ScorePill value={choice.score} /> · gain {choice.gain > 0 ? '+' : ''}{choice.gain}
            {' → '}{choice.planned ? <HeroIcon unitId={choice.planned.hero.id} heroesData={heroesData} /> : 'No available holder'}
            {offers.best?.item.id === choice.item.id && choice.planned && choice.gain > 0 && ' · BEST PICK'}
          </span>
        </div>)}
        {offers.ranked.length > 0 && boardHeroes.length > 0 && (!offers.best?.planned || offers.best.gain <= 0) && <p className="adv-muted">No offer is estimated to improve the current item assignment.</p>}
        {!boardHeroes.length && <p className="adv-muted">Deploy heroes for holder recommendations.</p>}
        {placement.pairs.length > 0 && <h3>Owned item placement</h3>}
        {placement.pairs.map((pair, index) => <div key={index} className="adv-item">
          <ItemDisplay items={pair.item.raw} itemsLocalization={itemsLocalization} size="small" />
          <span>{pair.item.name}{' → '}{pair.score ? <><HeroIcon unitId={pair.score.hero.id} heroesData={heroesData} /> <ScorePill value={pair.score.total} /></> : 'No available holder'}</span>
        </div>)}
        <p className="adv-note">Item scores measure holder fit; gain ranks the offer after owned items are reassigned.</p>
      </Card>
    </div>
  );
};
