import { useMemo } from 'react';
import type { Build } from '@/types';
import type { AdvisorEngine } from '../engine/useAdvisorEngine';
import { planBuildTransition } from '../engine/buildPlanning';
import { HeroIcon } from './common';

export function BuildPlanDetails({ build, engine }: { build: Build; engine: AdvisorEngine }) {
  const plan = useMemo(() => engine.heroesData ? planBuildTransition(build, engine.liveCtx, engine.heroesData) : null,
    [build, engine.liveCtx, engine.heroesData]);
  if (!plan) return null;
  if (engine.liveCtx.analysis?.blockingWarnings.length) return <p className="adv-note">Live acquisition and transition paused until valid data arrives. The level guide is not a spending instruction.</p>;
  return (
    <details className="ai-advisor-page__advice-details">
      <summary>Acquisition &amp; transition plan</summary>
      <p className="adv-note">Transition risk: {plan.risk} · Remaining purchases at current targets: at least {plan.minimumGold}g (excludes XP and rolls).</p>
      <ol className="adv-list">{plan.steps.map((step) => <li key={step}>{step}</li>)}</ol>
      <p className="adv-note">Level guidance starts around Lv{plan.nextLevel || '?'}; it is not an instruction to buy XP now.</p>
      <div className="adv-plan-table">
        <table className="adv-table">
          <thead><tr><th>Priority / hero</th><th>Copies / target</th><th>Search / upgrade</th><th>Visible pool / roll model</th></tr></thead>
          <tbody>{plan.acquisition.map((entry) => <tr key={entry.unitId}>
            <td><HeroIcon unitId={entry.unitId} heroesData={engine.heroesData} />P{entry.rollPriority}{entry.core ? ' · core' : ''}{entry.inShop ? ' · SHOP' : ''}</td>
            <td>{entry.copies} owned · {entry.needed} needed · final {entry.targetRank}★</td>
            <td>Lv{entry.buyAtLevel} / {entry.upgradeAtLevel ?? '2★ enough'}{!entry.buyAvailable ? ' · guide level unavailable' : ''}</td>
            <td>{entry.remaining ?? '?'} copies · rolls ~{entry.rollGold ?? '?'}g + buys {entry.purchaseGold}g</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!!plan.alternatives.length && <p className="adv-note">Temporary alternatives: {plan.alternatives.map((alternative) => alternative.hero.name).join(', ')}.</p>}
      <p className="adv-note">Roll cost is a single-copy-per-shop approximation with visible-pool depletion. Free future shops, competing purchases, blacklist behavior and ability power are not simulated. Focus on one investment rather than funding every row.</p>
    </details>
  );
}
