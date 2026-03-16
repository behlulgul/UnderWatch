import { useMemo, useState } from 'react';
import { AppLayout, MainContentTemplate } from '@/components/layout';
import { EmptyState } from '@/components/shared';
import { HeroPortrait } from '@/components/ui';
import { useAppSelector } from '@/hooks/redux';
import { useHeroesDataContext } from '@/contexts/HeroesDataContext';
import { calculatePoolCounts, shopOdds } from '@/utils/poolCalculator';
import { getSynergyNameByKeyword } from '@/components/ui/SynergyDisplay/utils';
import {
  buildCurrentTeamState,
  generateRecommendations,
  getActiveSynergies,
  type HeroRecommendation,
  type SynergyDelta,
} from './utils/advisorCalculator';
import './AiAdvisorPage.css';

export const AiAdvisorPage = () => {
  const { currentMatch, players, privatePlayer } = useAppSelector((state) => state.match);
  const { heroesData } = useHeroesDataContext();
  const [selectedHero, setSelectedHero] = useState<HeroRecommendation | null>(null);

  const poolCounts = useMemo(() => {
    if (!players || !heroesData) return new Map();
    return calculatePoolCounts(players, heroesData);
  }, [players, heroesData]);

  const teamState = useMemo(() => {
    if (!players || !privatePlayer || !heroesData) return null;
    return buildCurrentTeamState(players, privatePlayer, heroesData);
  }, [players, privatePlayer, heroesData]);

  const recommendations = useMemo(() => {
    if (!teamState || !heroesData || poolCounts.size === 0) return [];
    return generateRecommendations(teamState, poolCounts, heroesData, 12);
  }, [teamState, poolCounts, heroesData]);

  const activeSynergies = useMemo(() => {
    if (!teamState) return [];
    return getActiveSynergies(teamState);
  }, [teamState]);

  // Roll odds for the player's current level
  const currentOdds = useMemo(() => {
    if (!teamState) return null;
    const levelKey = String(Math.min(10, Math.max(1, teamState.level))) as keyof typeof shopOdds;
    return shopOdds[levelKey];
  }, [teamState]);

  const tierColors: Record<number, string> = {
    1: '#b0b0b0', 2: '#4ec04e', 3: '#5b9bd5', 4: '#c76dda', 5: '#f7c948',
  };

  return (
    <AppLayout>
      <MainContentTemplate centered={false} className="ai-advisor-page">
        <div className="ai-advisor-page__container">
          <div className="ai-advisor-page__header">
            <h1 className="ai-advisor-page__title">
              <span className="ai-advisor-page__title-icon">🧠</span>
              AI Advisor
            </h1>
          </div>

          {!currentMatch ? (
            <EmptyState
              title="No Active Match"
              message="Waiting for GSI data from Dota Underlords..."
              showSpinner
            />
          ) : !teamState ? (
            <EmptyState
              title="Waiting for Player Data"
              message="Player state not yet available..."
              showSpinner
            />
          ) : (
            <div className="ai-advisor-page__content">
              {/* Left Panel: Current State */}
              <div className="ai-advisor-page__panel ai-advisor-page__panel--left">
                <div className="ai-advisor-page__section">
                  <h2 className="ai-advisor-page__section-title">Your Team</h2>
                  <div className="ai-advisor-page__team-info">
                    <div className="ai-advisor-page__stat">
                      <span className="ai-advisor-page__stat-label">Level</span>
                      <span className="ai-advisor-page__stat-value">{teamState.level}</span>
                    </div>
                    <div className="ai-advisor-page__stat">
                      <span className="ai-advisor-page__stat-label">Units</span>
                      <span className="ai-advisor-page__stat-value">
                        {teamState.units.length} / {teamState.boardUnitLimit}
                      </span>
                    </div>
                  </div>

                  <div className="ai-advisor-page__team-units">
                    {teamState.units.map((unit, i) => (
                      <HeroPortrait key={`${unit.unitId}-${i}`} unitId={unit.unitId} rank={unit.rank} heroesData={heroesData} />
                    ))}
                  </div>
                </div>

                <div className="ai-advisor-page__section">
                  <h2 className="ai-advisor-page__section-title">Synergies</h2>
                  <div className="ai-advisor-page__synergies">
                    {activeSynergies.map((syn) => (
                      <div
                        key={syn.keyword}
                        className={`ai-advisor-page__synergy ${syn.level > 0 ? 'ai-advisor-page__synergy--active' : ''}`}
                      >
                        <span className="ai-advisor-page__synergy-name">{syn.name}</span>
                        <span className="ai-advisor-page__synergy-count">
                          {syn.count}
                          <span className="ai-advisor-page__synergy-thresholds">
                            /{syn.thresholds.join('/')}
                          </span>
                        </span>
                        {syn.level > 0 && (
                          <span className="ai-advisor-page__synergy-badge">✓ {syn.level}</span>
                        )}
                      </div>
                    ))}
                    {activeSynergies.length === 0 && (
                      <div className="ai-advisor-page__empty-hint">No units yet</div>
                    )}
                  </div>
                </div>

                <div className="ai-advisor-page__section">
                  <h2 className="ai-advisor-page__section-title">Roll Odds (Lvl {teamState.level})</h2>
                  {currentOdds && (
                    <div className="ai-advisor-page__odds">
                      {([1, 2, 3, 4, 5] as const).map((tier) => {
                        const prob = currentOdds[`tier${tier}` as keyof typeof currentOdds];
                        return (
                          <div key={tier} className="ai-advisor-page__odd-row">
                            <span className="ai-advisor-page__odd-tier" style={{ color: tierColors[tier] }}>
                              ★{tier}
                            </span>
                            <div className="ai-advisor-page__odd-bar-bg">
                              <div
                                className="ai-advisor-page__odd-bar"
                                style={{ width: `${prob * 100}%`, backgroundColor: tierColors[tier] }}
                              />
                            </div>
                            <span className="ai-advisor-page__odd-value">{Math.round(prob * 100)}%</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Center Panel: Recommendations */}
              <div className="ai-advisor-page__panel ai-advisor-page__panel--center">
                <h2 className="ai-advisor-page__section-title">
                  Top Recommendations
                  <span className="ai-advisor-page__section-subtitle">
                    Click a hero for details
                  </span>
                </h2>

                {recommendations.length === 0 ? (
                  <div className="ai-advisor-page__empty-hint">
                    No recommendations — add some units first!
                  </div>
                ) : (
                  <div className="ai-advisor-page__recommendations">
                    {recommendations.map((rec, index) => (
                      <button
                        key={rec.unitId}
                        className={`ai-advisor-page__rec-card ${selectedHero?.unitId === rec.unitId ? 'ai-advisor-page__rec-card--selected' : ''}`}
                        onClick={() => setSelectedHero(rec)}
                        type="button"
                      >
                        <span className="ai-advisor-page__rec-rank">#{index + 1}</span>
                        <HeroPortrait unitId={rec.unitId} rank={1} heroesData={heroesData} />
                        <div className="ai-advisor-page__rec-info">
                          <span className="ai-advisor-page__rec-name">{rec.heroName}</span>
                          <div className="ai-advisor-page__rec-tags">
                            <span
                              className="ai-advisor-page__rec-tier"
                              style={{ color: tierColors[rec.tier] }}
                            >
                              ★{rec.tier}
                            </span>
                            {rec.newSynergies.length > 0 && (
                              <span className="ai-advisor-page__rec-badge ai-advisor-page__rec-badge--new">
                                +{rec.newSynergies.length} new
                              </span>
                            )}
                            {rec.upgradedSynergies.length > 0 && (
                              <span className="ai-advisor-page__rec-badge ai-advisor-page__rec-badge--upgrade">
                                ↑{rec.upgradedSynergies.length}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="ai-advisor-page__rec-scores">
                          <div className="ai-advisor-page__rec-score-main">
                            {(rec.score * 100).toFixed(1)}
                          </div>
                          <div className="ai-advisor-page__rec-score-detail">
                            <span title="Shop probability">{(rec.rollProbability * 100).toFixed(0)}% shop</span>
                            <span title="Pool availability">{(rec.availability * 100).toFixed(0)}% pool</span>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Right Panel: What-If Preview */}
              <div className="ai-advisor-page__panel ai-advisor-page__panel--right">
                <h2 className="ai-advisor-page__section-title">What If?</h2>
                {!selectedHero ? (
                  <div className="ai-advisor-page__empty-hint">
                    Select a hero to preview synergy changes
                  </div>
                ) : (
                  <div className="ai-advisor-page__preview">
                    <div className="ai-advisor-page__preview-header">
                      <HeroPortrait unitId={selectedHero.unitId} rank={1} heroesData={heroesData} />
                      <div className="ai-advisor-page__preview-name">
                        <span className="ai-advisor-page__preview-hero-name">{selectedHero.heroName}</span>
                        <span
                          className="ai-advisor-page__preview-tier"
                          style={{ color: tierColors[selectedHero.tier] }}
                        >
                          Tier {selectedHero.tier}
                        </span>
                      </div>
                    </div>

                    <div className="ai-advisor-page__preview-synergies">
                      <h3 className="ai-advisor-page__preview-subtitle">Hero Synergies</h3>
                      <div className="ai-advisor-page__preview-kw-list">
                        {selectedHero.keywords.map((kw) => (
                          <span key={kw} className="ai-advisor-page__preview-kw">
                            {getSynergyNameByKeyword(kw) || `#${kw}`}
                          </span>
                        ))}
                      </div>
                    </div>

                    {selectedHero.newSynergies.length > 0 && (
                      <div className="ai-advisor-page__preview-section">
                        <h3 className="ai-advisor-page__preview-subtitle ai-advisor-page__preview-subtitle--new">
                          ✨ New Synergies Activated
                        </h3>
                        {selectedHero.newSynergies.map((delta) => (
                          <SynergyDeltaRow key={delta.keyword} delta={delta} />
                        ))}
                      </div>
                    )}

                    {selectedHero.upgradedSynergies.length > 0 && (
                      <div className="ai-advisor-page__preview-section">
                        <h3 className="ai-advisor-page__preview-subtitle ai-advisor-page__preview-subtitle--upgrade">
                          ⬆ Synergies Upgraded
                        </h3>
                        {selectedHero.upgradedSynergies.map((delta) => (
                          <SynergyDeltaRow key={delta.keyword} delta={delta} />
                        ))}
                      </div>
                    )}

                    <div className="ai-advisor-page__preview-section">
                      <h3 className="ai-advisor-page__preview-subtitle">Score Breakdown</h3>
                      <div className="ai-advisor-page__preview-scores">
                        <div className="ai-advisor-page__preview-score-row">
                          <span>Synergy Gain</span>
                          <span className="ai-advisor-page__preview-score-val">{selectedHero.synergyGain}</span>
                        </div>
                        <div className="ai-advisor-page__preview-score-row">
                          <span>Pool Availability</span>
                          <span className="ai-advisor-page__preview-score-val">{(selectedHero.availability * 100).toFixed(0)}%</span>
                        </div>
                        <div className="ai-advisor-page__preview-score-row">
                          <span>Shop Probability</span>
                          <span className="ai-advisor-page__preview-score-val">{(selectedHero.rollProbability * 100).toFixed(1)}%</span>
                        </div>
                        <div className="ai-advisor-page__preview-score-row ai-advisor-page__preview-score-row--total">
                          <span>Final Score</span>
                          <span className="ai-advisor-page__preview-score-val">{(selectedHero.score * 100).toFixed(2)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </MainContentTemplate>
    </AppLayout>
  );
};

// Small sub-component for synergy delta display
const SynergyDeltaRow = ({ delta }: { delta: SynergyDelta }) => (
  <div className="ai-advisor-page__delta-row">
    <span className="ai-advisor-page__delta-name">{delta.name}</span>
    <span className="ai-advisor-page__delta-change">
      {delta.currentCount} → {delta.newCount}
      {delta.isNewActivation && (
        <span className="ai-advisor-page__delta-badge ai-advisor-page__delta-badge--new">NEW</span>
      )}
      {delta.isUpgrade && (
        <span className="ai-advisor-page__delta-badge ai-advisor-page__delta-badge--upgrade">
          {delta.currentLevel}→{delta.newLevel}
        </span>
      )}
    </span>
  </div>
);
