import { useMemo } from 'react';
import type { Build, PlayerState, PrivatePlayerState } from '@/types';
import { getHeroNameById } from '@/utils/heroHelpers';
import { HeroPortrait } from '@/components/ui';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import type { FullTeamRecommendation } from '../utils/advisorCalculator';
import { scoreBuildDecisions } from '../utils/buildDecisions';
import { recommendTransitions } from '../utils/transitionAdvice';
import { Card, ScorePill } from './common';
import { manageBench } from '../engine/benchManager';

export const OptimizerBuildAdvice = ({ build, engine, player, privatePlayer, now, bench }: {
  build: Build;
  engine: AdvisorEngine;
  player: PlayerState;
  privatePlayer: PrivatePlayerState;
  now: FullTeamRecommendation | null;
  bench?: ReturnType<typeof manageBench>;
}) => {
  const { ctx, heroesData } = engine;
  const units = useMemo(() => (player.units ?? []).filter(u => ctx.profiles.has(u.unit_id)), [player.units, ctx.profiles]);
  const nowIds = useMemo(() => new Set(now?.members.map(m => m.unitId) ?? []), [now]);
  const transitions = useMemo(() => recommendTransitions(
    build, units, privatePlayer.shop_units ?? [], ctx.profiles, ctx.poolCounts, player.level, player.board_unit_limit,
  ), [build, units, privatePlayer.shop_units, ctx.profiles, ctx.poolCounts, player.level, player.board_unit_limit]);
  const transitionScores = useMemo(() => new Map(transitions.map(t => [t.hero.id, t])), [transitions]);
  const decisions = useMemo(() => scoreBuildDecisions(
    build, units, privatePlayer.shop_units ?? [], nowIds, transitionScores, player.level,
  ), [build, units, privatePlayer.shop_units, nowIds, transitionScores, player.level]);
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
    </div>
  );
};
