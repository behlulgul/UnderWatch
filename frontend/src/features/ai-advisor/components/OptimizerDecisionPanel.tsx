import type { HeroesData } from '@/utils/heroHelpers';
import type { EconomyAdvice } from '../utils/economyAdvice';
import type { ThreeStarAdvice } from '../utils/threeStarAdvice';
import { HeroIcon } from './common';
import type { compareAnalysisInputs } from '../engine/advisorContext';
import type { DecisionPlan } from '../engine/decisionEngine';

function UnifiedDecision({ plan, inCombat, summaryShownAbove }: { plan: DecisionPlan; inCombat: boolean; summaryShownAbove?: boolean }) {
  const { main } = plan;
  return <>
    {summaryShownAbove ? <h2 className="ai-advisor-page__section-title">Why this action</h2> : <>
    <h2 className="ai-advisor-page__section-title">Recommended action</h2>
    <strong className={`ai-advisor-page__economy-action ai-advisor-page__economy-action--${main.type.toLowerCase()}`}>{main.title}</strong>
    <p className="adv-muted">{main.reasons[main.reasons.length - 1]}</p>
    <p className="adv-note">{inCombat ? 'Next preparation · ' : ''}Cost: {main.goldCost ?? '?'}g
      {main.goldReleased !== undefined && ` · Sale income: ${main.goldReleased}g`}
      {main.reserveGold !== undefined && ` · Keep ${main.reserveGold}g reserve`} · Risk: {main.risk}</p>
    <p className="adv-muted">Then: {main.next}</p>
    </>}
    <details className="ai-advisor-page__advice-details">
      <summary>Alternative, reasoning &amp; next rounds</summary>
      {plan.alternative && <p className="adv-note">Alternative, not an extra action: {plan.alternative.title} ({plan.alternative.goldCost ?? '?'}g). {plan.alternative.reasons.at(-1)}</p>}
      <ul className="adv-list">{[...main.reasons.slice(0, -1), ...plan.conflicts, ...main.warnings].map((reason, index) => <li key={index}>{reason}</li>)}</ul>
      <ol className="adv-list">{plan.rounds.map((round) => <li key={round.when}>{round.when}: {round.instruction}</li>)}</ol>
      <p className="adv-note">Base-stat gain estimate: {main.expectedBaseGain === null ? 'Unknown' : main.expectedBaseGain.toFixed(1)}.
        {' '}Not combat damage or win probability; abilities, slot refills and competing actions are not simulated.</p>
      <ul className="adv-list">{plan.comparison.map((action, index) => <li key={index}>
        {action.title}: {action.goldCost ?? '?'}g · Base-stat gain {action.expectedBaseGain === null ? 'unknown' : action.expectedBaseGain.toFixed(1)}
      </li>)}</ul>
      <p className="adv-note">Two-round conditional cash: {plan.forecast.afterTwoRounds === null ? 'Unknown' : `${plan.forecast.afterTwoRounds}g`}. {plan.forecast.note}</p>
      <p className="adv-note">Heuristic policy, not calibrated financial or combat expectations.</p>
    </details>
  </>;
}

function EconomySummary({ economy, inCombat }: { economy: EconomyAdvice | null; inCombat: boolean }) {
  const detailsCount = economy ? economy.reasons.length - 1 + economy.limitations.length : 0;
  return economy ? (
    <>
      <strong className={`ai-advisor-page__economy-action ai-advisor-page__economy-action--${economy.action}`}>
        {economy.headline}
      </strong>
      <p className="adv-muted">{economy.reasons[economy.reasons.length - 1]}</p>
      {inCombat && economy.action !== 'wait' && <p className="adv-note">For the next preparation phase.</p>}
      {detailsCount > 0 && (
        <details className="ai-advisor-page__advice-details">
          <summary>Why?</summary>
          <ul className="ai-advisor-page__economy-reasons">
            {economy.reasons.slice(0, -1).map((reason) => <li key={reason}>{reason}</li>)}
            {economy.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}
          </ul>
          <p className="adv-note">Estimated advice; check the shop and economy before spending.</p>
        </details>
      )}
    </>
  ) : <p className="adv-muted">Calculating from the latest live data.</p>;
}

export function OptimizerDecisionPanel({ decision, summaryShownAbove, economy, currentEconomy, conflict, moduleInputs, dataPaused, threeStars, heroesData, inCombat, buildName, hasOwnedData }: {
  decision?: DecisionPlan | null;
  /** The headline is shown by DecisionHero; only the reasoning goes here. */
  summaryShownAbove?: boolean;
  economy: EconomyAdvice | null;
  currentEconomy?: EconomyAdvice | null;
  conflict?: string | null;
  moduleInputs?: ReturnType<typeof compareAnalysisInputs>;
  dataPaused?: boolean;
  threeStars: ThreeStarAdvice[];
  heroesData: HeroesData | null;
  inCombat: boolean;
  buildName?: string;
  hasOwnedData?: boolean;
}) {
  const renderThreeStar = (entry: ThreeStarAdvice) => (
    <details key={entry.unitId} className="ai-advisor-page__three-star-hero">
      <summary>
        <span className="ai-advisor-page__three-star-heading">
          <HeroIcon unitId={entry.unitId} rank={entry.rank} heroesData={heroesData} />
          <strong className="ai-advisor-page__three-star-priority">
            {entry.priority === 'complete' ? (entry.rank >= 3 ? 'DONE' : 'READY') :
              entry.priority === 'unknown' ? 'POOL UNKNOWN' : `P${entry.priority}`}
            {' · '}{entry.copies}/9 · {entry.cost}g
          </strong>
        </span>
        <span className="adv-muted">
          {entry.remaining === null ? 'Pool unknown' : `Pool ~${entry.remaining}`}
          {entry.nextShopChance !== null && ` · Next roll ~${(entry.nextShopChance * 100).toFixed(1)}%`}
          {entry.bestLevel !== null && ` · Best reachable Lv${entry.bestLevel}`}
        </span>
      </summary>
      <p className="adv-muted">{entry.reasons.join(' ')}</p>
      {entry.investment && <p className="adv-note">Remaining purchases: {entry.investment.purchaseGold}g · Approximate paid rolls: {entry.investment.rollGold ?? '?'}g · Next level: {entry.investment.levelGold ?? '?'}g.
        {' '}Ability roles: {entry.investment.abilityRoles.join(', ') || 'No utility role identified'}. Ability damage is not simulated.</p>}
    </details>
  );
  return (
    <>
      <section className="ai-advisor-page__section">
        {decision && <UnifiedDecision plan={decision} inCombat={inCombat} summaryShownAbove={summaryShownAbove} />}
        <details open={!decision} className="ai-advisor-page__advice-details">
        <summary>Current board vs selected build</summary>
        <h2 className="ai-advisor-page__section-title">Your current situation</h2>
        <EconomySummary economy={currentEconomy === undefined ? economy : currentEconomy} inCombat={inCombat} />
        {buildName && <>
          <h3 className="ai-advisor-page__section-title">Build plan · {buildName}</h3>
          <EconomySummary economy={economy} inCombat={inCombat} />
          {conflict && <p className="adv-note" role="status">{conflict}</p>}
        </>}
        </details>
        {moduleInputs && <details className="ai-advisor-page__advice-details">
          <summary>Data check</summary>
          <ul className="ai-advisor-page__economy-reasons">
            {moduleInputs.map(({ name, status }) => <li key={name}>{name}: {status === 'same' ? 'same snapshot / build / data / config' : status}</li>)}
          </ul>
          <p className="adv-note">Owned search excludes the shop. Current advice ignores the target build; the build plan includes it.</p>
        </details>}
      </section>
      {decision && decision.bench.length > 0 && <details className="ai-advisor-page__section">
        <summary className="ai-advisor-page__section-title">Bench · protected heroes &amp; sale candidates</summary>
        <p className="adv-note">Do not sell all candidates automatically. Follow the main action and recheck after each change.</p>
        {decision.bench.map((entry) => <p className="adv-muted" key={entry.unit.entindex}>
          <strong>{entry.hero.name}: {entry.status}</strong> · {entry.reason}
          {entry.gold !== null && ` · Reported sale: ${entry.gold}g`}
        </p>)}
      </details>}
      <details open className="ai-advisor-page__section ai-advisor-page__three-star">
        <summary className="ai-advisor-page__section-title">3★ Investment Priorities</summary>
        {threeStars.length === 0 ? <p className="adv-muted">{dataPaused ? 'Waiting for fresh game data.' : buildName && hasOwnedData ? 'No selected build heroes owned yet.' : 'Waiting for owned hero data.'}</p> : (
          <>
            <p className="adv-note">{threeStars.some((entry) => entry.priority !== 3) ? 'P1: focus · P2: consider · P3: avoid 3★' : 'No 3★ worth chasing right now.'}</p>
            {threeStars.filter((entry) => entry.priority !== 3).map(renderThreeStar)}
            {threeStars.some((entry) => entry.priority === 3) && <details className="ai-advisor-page__advice-details">
              <summary>Not worth chasing ({threeStars.filter((entry) => entry.priority === 3).length})</summary>
              {threeStars.filter((entry) => entry.priority === 3).map(renderThreeStar)}
            </details>}
            <details className="ai-advisor-page__advice-details">
              <summary>About these estimates</summary>
              <p className="adv-note">Pool counts depend on visible player data. Next-roll odds exclude the current shop; a higher-level maximum is not a level-up recommendation. Role and stat estimates exclude abilities. Priorities are not saved build settings.</p>
            </details>
          </>
        )}
      </details>
    </>
  );
}
