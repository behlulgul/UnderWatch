import { useMemo } from 'react';
import type { Build } from '@/types';
import type { HeroProfile } from '../engine/profiles';
import { getBuildArchetypeHint, getBuildLevelPlan } from '../utils/buildLevelPlan';

const LEVEL_GOALS = [
  'Early board', 'Early alliances', 'Find core heroes', 'Upgrade core heroes',
  'Complete main team', 'Complete alliances', 'Final board',
];
const ROLL_GUIDANCE = [
  'Save unless a reroll strategy needs upgrades.',
  'Reroll builds only; protect your economy.',
  'Situational; roll if upgrades are close.',
  'Consider rolling for close core upgrades.',
  'Roll if the board needs stabilizing.',
  'Usually save; roll to stabilize if necessary.',
  'Usually save; roll for important upgrades.',
];

export function BuildLevelPlan({ build, profiles, currentLevel }: {
  build: Build;
  profiles: Map<number, HeroProfile>;
  currentLevel?: number;
}) {
  const heroes = useMemo(() => getBuildLevelPlan(build, profiles), [build, profiles]);
  const archetype = getBuildArchetypeHint(build.name);
  return (
    <details className="ai-advisor-page__section ai-advisor-page__advice-details">
      <summary>Build level plan · Lv4–10</summary>
      <p className="adv-note">Estimated from the roster and shop odds unless supplied by the build. Buy useful heroes earlier if offered; follow live economy advice before rolling.</p>
      {archetype && <p className="adv-note">Name-based guide: invest at Lv{archetype.investment} · aim for Lv{archetype.final}.</p>}
      {heroes.length < new Set(build.units.map((unit) => unit.unit_id)).size &&
        <p className="adv-note">Some heroes could not be resolved and are omitted.</p>}
      {[4, 5, 6, 7, 8, 9, 10].map((level) => {
        const step = build.levelingStrategy?.[`level${level}`];
        const buy = heroes.filter((hero) => hero.buyAtLevel === level || (level === 4 && hero.buyAtLevel < 4));
        const upgrades = heroes.filter((hero) => hero.upgradeAtLevel === level || (level === 4 && hero.upgradeAtLevel !== null && hero.upgradeAtLevel < 4));
        return (
          <div className="ai-advisor-page__level-plan-step" key={level}>
            <strong>Lv{level}{level === currentLevel ? ' · NOW' : ''}: {step?.goal ?? LEVEL_GOALS[level - 4]}</strong>
            {buy.length > 0 && <div>Find: {buy.map((hero) => `${hero.name}${hero.buyAvailable ? '' : ' (unavailable at this level)'}`).join(', ')}</div>}
            {upgrades.length > 0 && <div>Upgrade: {upgrades.map((hero) => `${hero.name} (${hero.targetRank}★, P${hero.rollPriority}${hero.upgradeAvailable ? '' : ', unavailable at this level'})`).join(', ')}</div>}
            {step && step.buy.length > 0 && <div>Build notes: {step.buy.join(', ')}</div>}
            <div>Roll: {step ? (typeof step.roll === 'boolean' ? (step.roll ? 'Yes' : 'No') : step.roll) : ROLL_GUIDANCE[level - 4]}</div>
          </div>
        );
      })}
      <details className="ai-advisor-page__advice-details">
        <summary>Hero investment levels</summary>
        {heroes.map((hero) => <div key={hero.unitId}>
          {hero.name} · {hero.cost}g · find Lv{hero.buyAtLevel} · {hero.upgradeAtLevel === null ? 'no upgrade target' : `upgrade Lv${hero.upgradeAtLevel} to ${hero.targetRank}★`} · P{hero.rollPriority}
          {!hero.buyAvailable && ' · unavailable at that level'}
          {hero.upgradeAvailable === false && ' · upgrade unavailable at that level'}
        </div>)}
      </details>
      <p className="adv-note">P1: high · P2: medium · P3: low. Build notes are unverified, not fixed spending rules.</p>
    </details>
  );
}
