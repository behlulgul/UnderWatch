import { useMemo, useState, useCallback, useRef, useEffect, type Dispatch, type SetStateAction } from 'react';
import { MainContentTemplate } from '@/components/layout';
import { EmptyState, NoMatchState } from '@/components/shared';
import { HeroPortrait, SynergyDisplay } from '@/components/ui';
import { useAppSelector } from '@/hooks/redux';
import { getSynergyNameByKeyword } from '@/components/ui/SynergyDisplay/utils';
import {
  getAllSynergies,
  calculateBestTeamStats,
  DEFAULT_PRIORITIES,
  STAT_LABELS,
  type PinState,
  type StatPriorities,
  type StatKey,
} from './utils/advisorCalculator';
import { useTeamExplorer } from './utils/useTeamExplorer';
import './AiAdvisorPage.css';
import { getHeroName, getHeroNameById } from '@/utils/heroHelpers';
import { RefreshCw, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useAdvisorEngine } from './engine/useAdvisorEngine';
import { BuildAdvisorPanel } from './components/BuildAdvisorPanel';
import { EnemyPanel, MyBuildPanel } from './components/MyBuildEnemyPanels';
import { PositioningPanel, SynergyPanel, WeightsPanel } from './components/OtherPanels';
import { ItemAdvisorPanel } from './components/ItemAdvisorPanel';
import { CoachBar } from './components/CoachBar';
import { OptimizerBuildAdvice } from './components/OptimizerBuildAdvice';
import { OptimizerFormation } from './components/OptimizerFormation';
import { OptimizerTargetFormation } from './components/OptimizerTargetFormation';
import { OptimizerItemAdvice } from './components/OptimizerItemAdvice';
import { analyzeDecision } from './engine/decisionEngine';
import { discoverBuilds, earlyGameAdvice } from './engine/buildPlanning';
import { apiService } from '@/services/api';
import { BuildPlanDetails } from './components/BuildPlanDetails';
import { AdvisorAnalytics, useDecisionJournal } from './components/AdvisorAnalytics';
import { captureDecision, type DecisionRecord } from './engine/matchAnalytics';
import { OptimizerDecisionPanel } from './components/OptimizerDecisionPanel';
import { DecisionHero } from './components/DecisionHero';
import { BuildLevelPlan } from './components/BuildLevelPlan';
import { getBuildRollPlan } from './utils/buildLevelPlan';
import { AnalysisDetails, AnalysisStatus } from './components/AnalysisStatus';
import { compareAnalysisInputs, dataVersion, stampAnalysis } from './engine/advisorContext';
import type { AdvisorEngine } from './engine/useAdvisorEngine';
import './components/AdvisorPanels.css';

type AdvisorTab = 'optimizer' | 'builds' | 'mine' | 'enemies' | 'items' | 'positioning' | 'synergy' | 'analytics';
interface OptimizerSettings {
  pins: PinState;
  priorities: StatPriorities;
  setPinnedHeroes: Dispatch<SetStateAction<Set<number>>>;
  setPinnedSynergies: Dispatch<SetStateAction<Set<number>>>;
  setPriorities: Dispatch<SetStateAction<StatPriorities>>;
}

const TABS: { id: AdvisorTab; label: string; hint: string }[] = [
  { id: 'optimizer', label: 'Team Optimizer', hint: 'Best team search with pins and stat priorities' },
  { id: 'builds', label: 'Build Advisor', hint: 'Compare your saved builds against your game' },
  { id: 'mine', label: 'My Build', hint: 'Alliances, hero values, what to add or replace' },
  { id: 'enemies', label: 'Enemies', hint: 'Threats, weaknesses and counters per opponent' },
  { id: 'items', label: 'Items', hint: 'Best items and holders' },
  { id: 'positioning', label: 'Positioning', hint: 'Recommended formation' },
  { id: 'synergy', label: 'Hero Synergy', hint: 'Best partners for any hero' },
  { id: 'analytics', label: 'History & Replay', hint: 'Opt-in local decision tracking and regression replay' },
];

export const AiAdvisorPage = () => {
  const journal = useDecisionJournal();
  const [tab, setTab] = useState<AdvisorTab>(() => (localStorage.getItem('aiAdvisor.tab') as AdvisorTab) || 'optimizer');
  const [showWeights, setShowWeights] = useState(false);
  const [targetBuildId, setTargetBuildId] = useState(() => localStorage.getItem('aiAdvisor.targetBuild') ?? '');
  const [syncKey, setSyncKey] = useState(0);
  const [pinnedHeroes, setPinnedHeroes] = useState<Set<number>>(new Set());
  const [pinnedSynergies, setPinnedSynergies] = useState<Set<number>>(new Set());
  const [priorities, setPriorities] = useState<StatPriorities>({ ...DEFAULT_PRIORITIES });
  const pins: PinState = useMemo(() => ({ pinnedHeroes, pinnedSynergies }), [pinnedHeroes, pinnedSynergies]);
  const optimizerConfigVersion = useMemo(
    () => dataVersion([[...pinnedHeroes].sort((a, b) => a - b), [...pinnedSynergies].sort((a, b) => a - b), priorities, syncKey]),
    [pinnedHeroes, pinnedSynergies, priorities, syncKey]
  );
  const engine = useAdvisorEngine(targetBuildId, optimizerConfigVersion);
  const targetBuildIdRef = useRef(targetBuildId);
  targetBuildIdRef.current = targetBuildId;
  const connectionStatus = useAppSelector((state) => state.connection.status);
  const connectionStatusRef = useRef(connectionStatus);
  connectionStatusRef.current = connectionStatus;
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<{ text: string; error: boolean } | null>(null);
  const targetBuild = engine.live.selectedBuild;
  const syncAdvisor = async () => {
    if (syncing) return;
    setSyncing(true);
    setSyncMessage(null);
    setSyncKey((value) => value + 1);
    try {
      const builds = await engine.refreshBuilds(true);
      if (targetBuildIdRef.current && !builds.some((build) => build.id === targetBuildIdRef.current)) {
        setSyncMessage({ text: 'Selected build no longer exists. Choose another build.', error: true });
      } else {
        setSyncMessage({
          text: connectionStatusRef.current === 'connected'
            ? 'Builds synced. Optimizer restarted using the latest received game data.'
            : 'Builds synced, but the live connection is unavailable; game data may be stale.',
          error: connectionStatusRef.current !== 'connected',
        });
      }
    } catch (error) {
      console.error('Failed to sync advisor builds:', error);
      setSyncMessage({ text: 'Sync failed: could not refresh saved builds. Previous builds remain available.', error: true });
    } finally {
      setSyncing(false);
    }
  };
  const selectTab = (t: AdvisorTab) => {
    setTab(t);
    localStorage.setItem('aiAdvisor.tab', t);
  };

  return (
    <>
      <MainContentTemplate centered={false} className="ai-advisor-page">
        <div className="ai-advisor-page__container">
          <div className="ai-advisor-page__header">
            <h1 className="ai-advisor-page__title">
              <Sparkles className="ai-advisor-page__title-icon" size={26} color="var(--brand)" />
              AI Advisor
            </h1>
            <div className="ai-advisor-page__header-actions">
              <button type="button" className="adv-weights-btn" onClick={syncAdvisor} disabled={syncing}
                title="Reload saved builds and restart optimizer calculations">
                <RefreshCw size={14} /> {syncing ? 'Syncing…' : 'Sync'}
              </button>
              {tab !== 'optimizer' && (
                <button type="button" className="adv-weights-btn" onClick={() => setShowWeights((v) => !v)}>
                  <SlidersHorizontal size={14} /> Scoring weights
                </button>
              )}
            </div>
          </div>
          {syncMessage && <p className="adv-note" role={syncMessage.error ? 'alert' : 'status'}>{syncMessage.text}</p>}
          <AnalysisStatus engine={engine} />
          {journal.error && <p className="adv-con" role="alert">Decision history: {journal.error}</p>}
          <nav className="adv-tabs" aria-label="AI Advisor sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.hint}
                className={`adv-tabs__tab ${tab === t.id ? 'is-active' : ''}`}
                onClick={() => selectTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>
          {showWeights && tab !== 'optimizer' && <WeightsPanel engine={engine} onClose={() => setShowWeights(false)} />}
          {tab !== 'optimizer' && <CoachBar engine={engine} />}
          {tab === 'optimizer' && <TeamOptimizer engine={engine} targetBuild={targetBuild} targetBuildId={targetBuildId} syncKey={syncKey}
            recordingEnabled={journal.enabled} onDecisionRecord={journal.record}
            settings={{ pins, priorities, setPinnedHeroes, setPinnedSynergies, setPriorities }} onTargetChange={(id) => {
            setTargetBuildId(id);
            setSyncMessage(null);
            localStorage.setItem('aiAdvisor.targetBuild', id);
          }} />}
          {tab === 'builds' && <BuildAdvisorPanel engine={engine} onUseBuild={async (build) => {
            const existing = engine.savedBuilds.find((saved) => saved.id === build.id);
            if (!existing || dataVersion(existing) !== dataVersion(build)) {
              await apiService.saveBuild(build);
              const refreshed = await engine.refreshBuilds(true);
              const saved = refreshed.find((candidate) => candidate.id === build.id);
              if (!saved) throw new Error('Saved plan could not be loaded. Please retry Sync.');
              if (build.metadata && (!saved.metadata || saved.metadata.gameVersion !== build.metadata.gameVersion ||
                saved.metadata.gameMode !== build.metadata.gameMode || saved.metadata.verified !== build.metadata.verified)) {
                throw new Error('Server did not retain plan metadata. Restart the backend with the updated code, then retry.');
              }
            }
            setTargetBuildId(build.id);
            localStorage.setItem('aiAdvisor.targetBuild', build.id);
            selectTab('optimizer');
          }} />}
          {tab === 'mine' && <MyBuildPanel engine={engine} />}
          {tab === 'enemies' && <EnemyPanel engine={engine} />}
          {tab === 'items' && <ItemAdvisorPanel engine={engine} targetBuild={targetBuild} />}
          {tab === 'positioning' && <PositioningPanel engine={engine} />}
          {tab === 'synergy' && <SynergyPanel engine={engine} />}
          {tab === 'analytics' && <AdvisorAnalytics engine={engine} journal={journal} />}
          <AnalysisDetails engine={engine} />
        </div>
      </MainContentTemplate>
    </>
  );
};

/** The original simulated-annealing team optimizer. */
const TeamOptimizer = ({ engine, targetBuild, targetBuildId, syncKey, settings, onTargetChange, recordingEnabled, onDecisionRecord }: {
  engine: AdvisorEngine;
  targetBuild: import('@/types').Build | null;
  targetBuildId: string;
  syncKey: number;
  settings: OptimizerSettings;
  onTargetChange: (id: string) => void;
  recordingEnabled: boolean;
  onDecisionRecord: (entry: DecisionRecord) => void;
}) => {
  const { match: currentMatch, round: currentRound, players, privatePlayer, metadata } = engine.live;
  const { heroesData, heroesDataLoading, heroesDataError, retryHeroesData, poolCounts } = engine;

  const [heroSearch, setHeroSearch] = useState('');
  const { pins, priorities, setPinnedHeroes, setPinnedSynergies, setPriorities } = settings;
  const { pinnedHeroes, pinnedSynergies } = pins;

  // Player's current board size
  const boardUnitLimit = useMemo(() => {
    if (!players || !privatePlayer) return 3;
    const me = players.find(p => p.player_slot === privatePlayer.player_slot);
    return me?.board_unit_limit ?? 3;
  }, [players, privatePlayer]);

  const { recommendation: nowRec } = useTeamExplorer(
    players ?? null, privatePlayer ?? null, heroesData, poolCounts, pins, priorities, boardUnitLimit, targetBuild, true, syncKey, metadata
  );
  const ownedOnlyPlayer = useMemo(
    () => privatePlayer ? { ...privatePlayer, shop_units: [] } : null,
    [privatePlayer]
  );
  const { recommendation: ownedRec } = useTeamExplorer(
    players ?? null, ownedOnlyPlayer, heroesData, poolCounts, pins, priorities, boardUnitLimit, null, true, syncKey, metadata
  );
  const { recommendation: endRec } = useTeamExplorer(
    players ?? null, privatePlayer ?? null, heroesData, poolCounts, pins, priorities, 10, targetBuild, false, syncKey, metadata
  );
  const recommendation = endRec; // backward compat for synergies panel
  const decision = useMemo(() => heroesData ? analyzeDecision({
    ctx: engine.liveCtx, data: heroesData, build: targetBuild,
    currentTeamIds: ownedRec?.members.map((member) => member.unitId),
    pins: pinnedHeroes, abilityFacts: engine.abilityFacts,
  }) : null, [heroesData, engine.liveCtx, targetBuild, ownedRec, pinnedHeroes, engine.abilityFacts]);
  useEffect(() => {
    if (!recordingEnabled || !decision) return;
    const entry = captureDecision(decision, engine.liveCtx, targetBuild, currentRound, pinnedHeroes);
    if (entry) onDecisionRecord(entry);
  }, [recordingEnabled, decision, engine.liveCtx, targetBuild, currentRound, pinnedHeroes, onDecisionRecord]);
  const threeStarAdvice = decision?.threeStars ?? [];
  const currentEconomy = decision?.current ?? null;
  const economyAdvice = decision?.build ?? currentEconomy;
  const early = useMemo(() => earlyGameAdvice(engine.liveCtx,
    ownedRec?.members ?? [], () => discoverBuilds(engine.liveCtx)), [engine.liveCtx, ownedRec]);
  const buildRollAnalysis = useMemo(() => stampAnalysis(
    targetBuild && engine.me && privatePlayer && heroesData
      ? getBuildRollPlan(targetBuild, engine.me, privatePlayer, engine.ctx.profiles, heroesData, poolCounts)
      : null, metadata
  ), [targetBuild, engine.me, privatePlayer, engine.ctx.profiles, heroesData, poolCounts, metadata]);
  const moduleInputs = compareAnalysisInputs(metadata, {
    'Shared expert context': engine.ctx.analysis,
    'Board + shop search': nowRec?.analysis,
    'Owned board search': ownedRec?.analysis,
    'Target search': endRec?.analysis,
    'Current economy': decision?.metadata,
    '3-star analysis': decision?.metadata,
    ...(targetBuild ? {
      'Build economy': decision?.metadata,
      'Build roll plan': buildRollAnalysis.value ? buildRollAnalysis.metadata : undefined,
    } : {}),
  });
  const buildRollPlan = metadata.blockingWarnings.length ? null : buildRollAnalysis.value;
  const rollLevels = metadata.blockingWarnings.length ? undefined : targetBuild ? buildRollPlan?.allLevels : recommendation?.allLevels;
  const optimalRollLevel = metadata.blockingWarnings.length ? undefined : targetBuild ? buildRollPlan?.optimalLevel : recommendation?.optimalLevel;

  const allSynergies = useMemo(() => getAllSynergies(), []);

  const heroList = useMemo(() => {
    if (!heroesData?.heroes) return [];
    return Object.values(heroesData.heroes)
      // Only draftable heroes: skip underlords (id > 1000) and contraptions (no gold cost)
      .filter((h) => h.id < 1000 && h.goldCost > 0)
      .map((h) => ({
        unitId: h.id,
        name: getHeroName(h),
        tier: h.draftTier,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [heroesData]);

  const filteredHeroes = useMemo(() => {
    if (!heroSearch.trim()) return heroList.slice(0, 20);
    const q = heroSearch.toLowerCase();
    return heroList.filter(h => h.name.toLowerCase().includes(q)).slice(0, 20);
  }, [heroList, heroSearch]);

  const togglePinHero = useCallback((unitId: number) => {
    setPinnedHeroes(prev => { const n = new Set(prev); if (n.has(unitId)) n.delete(unitId); else n.add(unitId); return n; });
  }, []);
  const togglePinSynergy = useCallback((keyword: number) => {
    setPinnedSynergies(prev => { const n = new Set(prev); if (n.has(keyword)) n.delete(keyword); else n.add(keyword); return n; });
  }, []);

  const adjustPriority = useCallback((stat: StatKey, delta: number) => {
    setPriorities(prev => ({
      ...prev,
      [stat]: Math.max(-2, Math.min(2, prev[stat] + delta)),
    }));
  }, []);

  const tc: Record<number, string> = { 1: '#b0b0b0', 2: '#4ec04e', 3: '#5b9bd5', 4: '#c76dda', 5: '#f7c948' };
  const tuneCount = pinnedHeroes.size + pinnedSynergies.size + Object.values(priorities).filter((value) => value !== 0).length;

  // Bar max = best possible team (top 10 heroes per stat)
  const statMaxes = useMemo(() => {
    if (!heroesData) return { health: 1, armor: 1, magicResist: 1, damage: 1, attackSpeed: 1, attackRange: 1 };
    return calculateBestTeamStats(heroesData);
  }, [heroesData]);
  const statColors: Record<StatKey, string> = {
    health: '#e74c3c', armor: '#f39c12', magicResist: '#9b59b6', damage: '#e67e22', attackSpeed: '#2ecc71', attackRange: '#3498db',
  };

  return (
    <>
          <label className="adv-source">
            Target build:
            <select value={targetBuildId} onChange={e => onTargetChange(e.target.value)}>
              <option value="">Automatic optimizer</option>
              {targetBuildId && !targetBuild && <option value={targetBuildId}>Selected build unavailable</option>}
              {engine.savedBuilds.filter(b => b.units.length > 0).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          {targetBuild && <p className="adv-note">End-game team follows this build; the current team favors its heroes and flexible alternatives. Hero pins affect the current team only.</p>}

          {!currentMatch ? (
            <NoMatchState />
          ) : !heroesData && heroesDataError ? (
            <EmptyState
              title="Game data unavailable"
              message={heroesDataError}
              action={<button type="button" className="adv-weights-btn" onClick={retryHeroesData}>Retry loading data</button>}
            />
          ) : !heroesData && heroesDataLoading ? (
            <EmptyState title="Loading game data" message="Loading hero data required by the optimizer..." showSpinner />
          ) : (!players?.length || !privatePlayer || !players.some(p => p.player_slot === privatePlayer.player_slot)) ? (
            <EmptyState title="Waiting for live game data" message="The match is active, but player data has not arrived yet." showSpinner />
          ) : !recommendation ? (
            <EmptyState title="Computing..." message="Building optimal team..." showSpinner />
          ) : (
            <div className="ai-advisor-page__content">
              {decision && <DecisionHero plan={decision} player={engine.me} privatePlayer={privatePlayer} round={currentRound}
                heroesData={heroesData} buildIds={new Set(targetBuild?.units.map((unit) => unit.unit_id))} />}

              <details className="ai-advisor-page__tune">
                <summary>
                  <SlidersHorizontal size={14} aria-hidden="true" /> Tune search
                  {tuneCount > 0 && <span className="ai-advisor-page__tune-count">{tuneCount} active</span>}
                </summary>
                {/* Stat Priorities */}
                <div className="ai-advisor-page__section">
                  <h2 className="ai-advisor-page__section-title">Stat Priorities</h2>
                  <div className="ai-advisor-page__stat-priorities">
                    {(Object.keys(STAT_LABELS) as StatKey[]).map(stat => (
                      <div key={stat} className="ai-advisor-page__stat-prio-row">
                        <span className="ai-advisor-page__stat-prio-label">{STAT_LABELS[stat]}</span>
                        <div className="ai-advisor-page__stat-prio-controls">
                          <button type="button" className="ai-advisor-page__stat-prio-btn"
                            onClick={() => adjustPriority(stat, -1)}
                            disabled={priorities[stat] <= -2}>−</button>
                          <span className={`ai-advisor-page__stat-prio-val ${priorities[stat] > 0 ? 'ai-advisor-page__stat-prio-val--pos' : ''} ${priorities[stat] < 0 ? 'ai-advisor-page__stat-prio-val--neg' : ''}`}>
                            {priorities[stat] > 0 ? '+' : ''}{priorities[stat]}
                          </span>
                          <button type="button" className="ai-advisor-page__stat-prio-btn"
                            onClick={() => adjustPriority(stat, 1)}
                            disabled={priorities[stat] >= 2}>+</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Pin Synergies */}
                <div className="ai-advisor-page__section">
                  <h2 className="ai-advisor-page__section-title">Pin Synergies</h2>
                  <div className="ai-advisor-page__pin-grid">
                    {allSynergies.map(syn => (
                      <button key={syn.keyword} type="button"
                        className={`ai-advisor-page__pin-btn ${pinnedSynergies.has(syn.keyword) ? 'ai-advisor-page__pin-btn--active' : ''}`}
                        onClick={() => togglePinSynergy(syn.keyword)}>{syn.name}</button>
                    ))}
                  </div>
                </div>

                {/* Pin Heroes */}
                <div className="ai-advisor-page__section">
                  <h2 className="ai-advisor-page__section-title">Pin Heroes</h2>
                  <input type="text" className="ai-advisor-page__search" placeholder="Search..." value={heroSearch}
                    onChange={e => setHeroSearch(e.target.value)} />
                  {pinnedHeroes.size > 0 && (
                    <div className="ai-advisor-page__pinned-heroes">
                      {Array.from(pinnedHeroes).map(uid => {
                        const hero = heroList.find(h => h.unitId === uid);
                        return hero ? (
                          <button key={uid} type="button" className="ai-advisor-page__pinned-hero"
                            onClick={() => togglePinHero(uid)} title={`Unpin ${hero.name}`}>
                            <HeroPortrait unitId={uid} rank={1} heroesData={heroesData} />
                            <span className="ai-advisor-page__pinned-hero-x">✕</span>
                          </button>
                        ) : null;
                      })}
                    </div>
                  )}
                  <div className="ai-advisor-page__hero-picker">
                    {filteredHeroes.map(hero => (
                      <button key={hero.unitId} type="button"
                        className={`ai-advisor-page__hero-pick ${pinnedHeroes.has(hero.unitId) ? 'ai-advisor-page__hero-pick--pinned' : ''}`}
                        onClick={() => togglePinHero(hero.unitId)}>
                        <span className="ai-advisor-page__hero-pick-tier" style={{ color: tc[hero.tier] }} title={`Tier ${hero.tier}`}>T{hero.tier}</span>
                        <span className="ai-advisor-page__hero-pick-name">{hero.name}</span>
                        {pinnedHeroes.has(hero.unitId) && <span>📌</span>}
                      </button>
                    ))}
                  </div>
                </div>
              </details>

              {/* CENTER: Full Team + Stats Bars */}
              <div className="ai-advisor-page__panel ai-advisor-page__panel--center">

                <div className="ai-advisor-page__formation-comparison">
                  {engine.me && <OptimizerFormation engine={engine} player={engine.me} />}
                  {targetBuild && <OptimizerTargetFormation build={targetBuild} profiles={engine.ctx.profiles} heroesData={heroesData} player={engine.me} />}
                </div>
                <div id="advisor-items">
                  <OptimizerItemAdvice engine={engine} build={targetBuild} blockingWarnings={metadata.blockingWarnings} />
                </div>

                {/* Shop and Sell Recommendations */}
                {targetBuild && engine.me && privatePlayer && !metadata.blockingWarnings.length &&
                  <details className="ai-advisor-page__advice-details"><summary>Build options · not additional spending instructions</summary>
                    <OptimizerBuildAdvice build={targetBuild} engine={engine} player={engine.me} privatePlayer={privatePlayer} now={nowRec} bench={decision?.bench} />
                  </details>}
                {!targetBuild && !metadata.blockingWarnings.length && <details className="ai-advisor-page__advice-details">
                  <summary>Shop &amp; bench candidates · follow the main action first</summary>{(() => {
                  if (!players || !privatePlayer || !heroesData?.heroes) return null;
                  const me = players.find(p => p.player_slot === privatePlayer.player_slot);
                  if (!me?.units) return null;

                  // === SHARED CALCULATION ===
                  const totalCapacity = (me.board_unit_limit ?? 3) + 8;
                  // Only count real heroes (exclude underlords/items = units without keywords in heroesData)
                  const realUnits = me.units.filter(u => {
                    const hd = Object.values(heroesData.heroes).find(h => h.id === u.unit_id);
                    return hd && hd.keywords?.length && hd.id < 1000;
                  });
                  const isBenchFull = realUnits.length >= totalCapacity;

                  const nowIds = new Set(nowRec?.members.map(m => m.unitId) ?? []);
                  const endIds = new Set(endRec?.members.map(m => m.unitId) ?? []);

                  const hasNowSellable = realUnits.some(u => !nowIds.has(u.unit_id));
                  const hasEndSellable = realUnits.some(u => !endIds.has(u.unit_id));

                  const shopUnits = privatePlayer.shop_units || [];
                  const approvedShopBuys = new Map<number, { isNow: boolean, isEnd: boolean, isBoth: boolean }>();
                  let bestSwapIdx = -1;

                  if (isBenchFull && shopUnits.length > 0) {
                    let bestPriority = -1;
                    shopUnits.forEach((su, idx) => {
                      if (su.will_combine_two_stars || su.will_combine_three_stars) return; // upgrades skip the filter
                      const isNow = nowIds.has(su.unit_id);
                      const isEnd = endIds.has(su.unit_id);
                      if (!isNow && !isEnd) return;
                      // Priority: BOTH(3) > NOW(2) > END(1)
                      const p = (isNow && isEnd) ? 3 : isNow ? 2 : 1;
                      if (p > bestPriority) { bestPriority = p; bestSwapIdx = idx; }
                    });
                  }

                  shopUnits.forEach((su, idx) => {
                    const isUpgrade = su.will_combine_two_stars || su.will_combine_three_stars;
                    let isNow = nowIds.has(su.unit_id);
                    let isEnd = endIds.has(su.unit_id);

                    if (isBenchFull && !isUpgrade) {
                      if (idx !== bestSwapIdx) {
                        isNow = false;
                        isEnd = false;
                      } else {
                        if (isNow && !hasNowSellable) isNow = false;
                        if (isEnd && !hasEndSellable) isEnd = false;
                      }
                    }

                    if (isNow || isEnd) {
                      approvedShopBuys.set(su.unit_id, { isNow, isEnd, isBoth: isNow && isEnd });
                    }
                  });

                  // Count active shop buy recommendations synced with Shop UI
                  const shopBuyCount = Array.from(approvedShopBuys.values()).filter(s => s.isNow || s.isEnd).length;
                  const hasShopBuyRec = shopBuyCount > 0;

                  // Build set of unit IDs that the shop is recommending to buy
                  const shopBuyIds = new Set(
                    Array.from(approvedShopBuys.entries())
                      .filter(([, status]) => status.isNow || status.isEnd)
                      .map(([id]) => id)
                  );

                  // Analyze what kind of buys we are recommending
                  const hasApprovedNowBuy = Array.from(approvedShopBuys.values()).some(s => s.isNow);
                  const hasApprovedEndBuy = Array.from(approvedShopBuys.values()).some(s => s.isEnd && !s.isNow);

                  const safeSales = new Set(decision?.bench.filter((entry) => entry.status === 'sell').map((entry) => entry.unit.entindex));
                  const toSell = me.units.filter(u => {
                    if (!safeSales.has(u.entindex)) return false;
                    const hd = Object.values(heroesData.heroes).find(h => h.id === u.unit_id);
                    if (!hd || !hd.keywords?.length || hd.id >= 1000) return false;
                    // Never recommend selling a unit we're also recommending to buy!
                    if (shopBuyIds.has(u.unit_id)) return false;
                    // Always sell: units not in NOW and not in END (pure junk)
                    if (!nowIds.has(u.unit_id) && !endIds.has(u.unit_id)) return true;
                    // Conditional swaps when bench is full
                    if (isBenchFull) {
                      // If we are recommending a NOW buy, we can sacrifice any non-NOW unit
                      if (hasApprovedNowBuy && !nowIds.has(u.unit_id)) return true;
                      // If we are ONLY recommending an END buy, we can sacrifice any non-END unit
                      // (even if it's in NOW, because END priority is higher in the user's mind for this specific branch)
                      if (hasApprovedEndBuy && !endIds.has(u.unit_id)) return true;
                    }
                    return false;
                  }).sort((a, b) => {
                    // Sort: pure junk first, then END-only, by gold value ascending
                    const aInEnd = endIds.has(a.unit_id) ? 1 : 0;
                    const bInEnd = endIds.has(b.unit_id) ? 1 : 0;
                    if (aInEnd !== bInEnd) return aInEnd - bInEnd;
                    return (a.gold_value ?? 1) - (b.gold_value ?? 1);
                  });

                  // When bench is full, limit swap candidates to match buy count
                  // Pure junk is always shown; only END-swap candidates are limited
                  if (isBenchFull && hasShopBuyRec) {
                    const pureJunk = toSell.filter(u => !nowIds.has(u.unit_id) && !endIds.has(u.unit_id));
                    const swapCandidates = toSell.filter(u => !nowIds.has(u.unit_id) && endIds.has(u.unit_id));
                    const limitedSwaps = swapCandidates.slice(0, Math.max(0, shopBuyCount - pureJunk.length));
                    toSell.length = 0;
                    toSell.push(...pureJunk, ...limitedSwaps);
                  }

                  return (
                    <>
                      {/* Shop UI */}
                      {shopUnits.length > 0 && (
                        <>
                          <h2 className="ai-advisor-page__section-title">
                            🛒 Current Shop
                            {isBenchFull && <span className="ai-advisor-page__bench-full-badge">⚠️ BENCH FULL</span>}
                          </h2>
                          <div className="ai-advisor-page__shop-row">
                            {shopUnits.map((su, idx) => {
                              const status = approvedShopBuys.get(su.unit_id);
                              const isNow = status?.isNow ?? false;
                              const isEnd = status?.isEnd ?? false;
                              const isBoth = status?.isBoth ?? false;
                              const cardClass = isBoth ? 'ai-advisor-page__shop-card--both' : isNow ? 'ai-advisor-page__shop-card--now' : isEnd ? 'ai-advisor-page__shop-card--end' : '';

                              const heroName = getHeroNameById(su.unit_id, heroesData);

                              return (
                                <div key={idx} className={`ai-advisor-page__shop-card ${cardClass}`}>
                                  <HeroPortrait unitId={su.unit_id} rank={0} heroesData={heroesData} />
                                  <span className="ai-advisor-page__shop-card-name">{heroName}</span>
                                  {su.gold_cost != null && <span className="ai-advisor-page__shop-card-cost">{su.gold_cost}g</span>}
                                  {isBoth && <span className="ai-advisor-page__shop-card-buy ai-advisor-page__shop-card-buy--both">⭐ BOTH</span>}
                                  {!isBoth && isNow && <span className="ai-advisor-page__shop-card-buy ai-advisor-page__shop-card-buy--now">⚡ NOW</span>}
                                  {!isBoth && isEnd && <span className="ai-advisor-page__shop-card-buy ai-advisor-page__shop-card-buy--end">🏆 END</span>}
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}

                      {/* Sell UI */}
                      {toSell.length > 0 && (
                        <>
                          <h2 className="ai-advisor-page__section-title">🔻 Sell ({toSell.length})</h2>
                          <div className="ai-advisor-page__shop-row">
                            {toSell.map((u, idx) => {
                              const heroName = getHeroNameById(u.unit_id, heroesData);
                              const inEnd = endIds.has(u.unit_id);
                              return (
                                <div key={idx} className={`ai-advisor-page__shop-card ai-advisor-page__shop-card--sell`}>
                                  <HeroPortrait unitId={u.unit_id} rank={u.rank ?? 1} heroesData={heroesData} />
                                  <span className="ai-advisor-page__shop-card-name">{heroName}</span>
                                  {u.gold_value != null && <span className="ai-advisor-page__shop-card-cost">{u.gold_value}g</span>}
                                  {inEnd && <span className="ai-advisor-page__shop-card-buy ai-advisor-page__shop-card-buy--end" style={{ opacity: 0.6 }}>🏆 END</span>}
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </>
                  );
                })()}</details>}

                {/* NOW Team — Actions Only (diff between current board and recommendation) */}
                {nowRec && !metadata.blockingWarnings.length && <details className="ai-advisor-page__advice-details">
                  <summary>Board/shop alternatives · not the main action</summary>{(() => {
                  const me = players?.find(p => p.player_slot === privatePlayer?.player_slot);
                  // Current board units with rank info (position.y >= 0 = on board)
                  const currentBoardUnits = new Map<number, number>(); // unit_id → rank
                  for (const u of me?.units ?? []) {
                    if (u.position.y >= 0) {
                      const hd = heroesData?.heroes ? Object.values(heroesData.heroes).find(h => h.id === u.unit_id) : null;
                      if (hd && hd.keywords?.length && hd.id < 1000) {
                        currentBoardUnits.set(u.unit_id, Math.max(currentBoardUnits.get(u.unit_id) ?? 0, u.rank ?? 1));
                      }
                    }
                  }
                  const recIds = new Set(nowRec.members.map(m => m.unitId));
                  // Units to ADD: in recommendation but not currently on board
                  const toAdd = nowRec.members.filter(m => !currentBoardUnits.has(m.unitId));
                  // Units to REMOVE: on board but not in recommendation
                  const toRemove = [...currentBoardUnits.entries()].filter(([uid]) => !recIds.has(uid));
                  const isOptimal = toAdd.length === 0 && toRemove.length === 0;

                  return (
                    <>
                      <h2 className="ai-advisor-page__section-title">⚡ Now Team ({boardUnitLimit} slots)</h2>
                      {isOptimal ? (
                        <div className="ai-advisor-page__team-optimal">✓ Current board matches this candidate</div>
                      ) : (
                        <div className="ai-advisor-page__team-grid">
                          {/* Units to REMOVE from board */}
                          {toRemove.map(([uid, unitRank]) => {
                            const heroName = getHeroNameById(uid, heroesData);
                            const heroData = heroesData?.heroes ? Object.values(heroesData.heroes).find(h => h.id === uid) : null;
                            const tier = heroData?.draftTier ?? 1;
                            const starClass = `ai-advisor-page__team-card--star${unitRank}`;
                            return (
                              <div key={uid} className={`ai-advisor-page__team-card ${starClass} ai-advisor-page__team-card--remove`}>
                                <HeroPortrait unitId={uid} rank={unitRank} heroesData={heroesData} />
                                <div className="ai-advisor-page__team-card-info">
                                  <span className="ai-advisor-page__team-card-name">{heroName}</span>
                                  <div className="ai-advisor-page__team-card-tags">
                                    <span className="ai-advisor-page__team-card-tier" style={{ color: tc[tier] }}>Tier {tier}</span>
                                    <span className="ai-advisor-page__team-card-badge ai-advisor-page__team-card-badge--remove">REPLACEMENT OPTION</span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                          {/* Units to ADD to board */}
                          {[...toAdd].sort((a, b) => (b.heroPower * b.starMultiplier) - (a.heroPower * a.starMultiplier)).map(m => {
                            const rank = m.actualRank;
                            const starClass = `ai-advisor-page__team-card--star${rank}`;
                            const actionBadge = m.isOwned
                              ? { label: '↑ DEPLOY', cls: 'ai-advisor-page__team-card-badge--bench' }
                              : m.isInShop
                                ? { label: 'BUY OPTION', cls: 'ai-advisor-page__team-card-badge--buy' }
                                : { label: '+ ADD', cls: 'ai-advisor-page__team-card-badge--bench' };
                            return (
                              <div key={m.unitId} className={`ai-advisor-page__team-card ${starClass} ${!m.isOwned && m.isInShop ? 'ai-advisor-page__team-card--shop' : ''}`}>
                                <HeroPortrait unitId={m.unitId} rank={rank} heroesData={heroesData} />
                                <div className="ai-advisor-page__team-card-info">
                                  <span className="ai-advisor-page__team-card-name">{m.heroName}</span>
                                  <div className="ai-advisor-page__team-card-tags">
                                    <span className="ai-advisor-page__team-card-tier" style={{ color: tc[m.tier] }}>Tier {m.tier}</span>
                                    <span className={`ai-advisor-page__team-card-badge ${actionBadge.cls}`}>{actionBadge.label}</span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}</details>}

                <details className="ai-advisor-page__long-term" open={!!targetBuild}>
                <summary className="ai-advisor-page__section-title">
                  {targetBuild ? `Target build roster (${recommendation.members.length})` : 'Long-term team (10)'}
                  <span className="ai-advisor-page__title-score" title="Heuristic search score, not a win probability">
                    {' · '}Score <strong>{recommendation.totalSynergyScore}</strong>
                  </span>
                </summary>
                <div className="ai-advisor-page__team-grid">
                  {[...recommendation.members].sort((a, b) => (b.heroPower * b.starMultiplier) - (a.heroPower * a.starMultiplier)).map((m, i) => {
                    // Expected final star: based on starMultiplier thresholds
                    const targetRank = targetBuild?.units.find(u => u.unit_id === m.unitId)?.rank;
                    // Only promise 3★ when the 3★ advisor says it's worth chasing, so the two never disagree.
                    const chase3 = threeStarAdvice.some(a => a.unitId === m.unitId && (a.priority === 1 || a.priority === 2 || a.priority === 'complete'));
                    const expectedStar = targetRank ? Math.max(1, Math.min(3, targetRank)) : m.starMultiplier >= 3 && chase3 ? 3 : m.starMultiplier >= 2 ? 2 : 1;
                    // Progress tracking: copies owned vs target for expected star
                    const targetCopies = expectedStar >= 3 ? 9 : expectedStar >= 2 ? 3 : 1;
                    const currentCopies = m.copiesOwned;
                    const isDone = currentCopies >= targetCopies;
                    const progressPct = Math.min(100, (currentCopies / targetCopies) * 100);
                    const starClass = `ai-advisor-page__team-card--star${expectedStar}`;
                    return (
                    <div key={m.unitId}
                      className={`ai-advisor-page__team-card ${starClass} ${m.isPinned ? 'ai-advisor-page__team-card--pinned' : ''} ${isDone ? 'ai-advisor-page__team-card--done' : ''}`}>
                      <span className="ai-advisor-page__team-index">{i + 1}</span>
                      <HeroPortrait unitId={m.unitId} rank={expectedStar} heroesData={heroesData} />
                      <div className="ai-advisor-page__team-card-info">
                        <span className="ai-advisor-page__team-card-name">{m.heroName}</span>
                        <div className="ai-advisor-page__team-card-tags">
                          <span className="ai-advisor-page__team-card-tier" style={{ color: tc[m.tier] }}>Tier {m.tier}</span>
                          {/* Progress badge */}
                          {isDone ? (
                            <span className="ai-advisor-page__team-card-badge ai-advisor-page__team-card-badge--done">✅ {expectedStar}★</span>
                          ) : currentCopies > 0 ? (
                            <span className="ai-advisor-page__team-card-badge ai-advisor-page__team-card-badge--progress">
                              {currentCopies}/{targetCopies} → {expectedStar}★
                            </span>
                          ) : (
                            <span className="ai-advisor-page__team-card-badge ai-advisor-page__team-card-badge--need">NEED</span>
                          )}
                          {m.isPinned && <span className="ai-advisor-page__team-card-badge ai-advisor-page__team-card-badge--pinned">📌</span>}
                          <span className="ai-advisor-page__team-card-power" title="Hero Power">⚡{m.heroPower.toFixed(1)}</span>
                          {!m.isOwned && <span className="ai-advisor-page__team-card-avail">{(m.availability * 100).toFixed(0)}%</span>}
                        </div>
                        {/* Mini progress bar */}
                        {!isDone && (
                          <div className="ai-advisor-page__team-card-progress-bar">
                            <div className="ai-advisor-page__team-card-progress-fill"
                              style={{ width: `${progressPct}%`, backgroundColor: expectedStar >= 3 ? '#f7c948' : expectedStar >= 2 ? '#4ec04e' : '#5b9bd5' }} />
                          </div>
                        )}
                        <div className="ai-advisor-page__team-card-kw">
                          {m.keywords.map(kw => (
                            <span key={kw}
                              className={`ai-advisor-page__team-card-kw-tag ${pinnedSynergies.has(kw) ? 'ai-advisor-page__team-card-kw-tag--pinned' : ''}`}>
                              {getSynergyNameByKeyword(kw) || `#${kw}`}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>

                {/* Team Stats Bars */}
                <h2 className="ai-advisor-page__section-title" style={{ marginTop: '1rem' }}>Team Stats</h2>
                <div className="ai-advisor-page__stats-bars">
                  {(Object.keys(STAT_LABELS) as StatKey[]).map(stat => {
                    const val = recommendation.teamStats[stat];
                    const pct = Math.min(100, (val / (statMaxes[stat] || 1)) * 100);
                    return (
                      <div key={stat} className="ai-advisor-page__stat-bar-row">
                        <span className="ai-advisor-page__stat-bar-label">{STAT_LABELS[stat]}</span>
                        <div className="ai-advisor-page__stat-bar-bg">
                          <div className="ai-advisor-page__stat-bar-fill"
                            style={{ width: `${pct}%`, backgroundColor: statColors[stat] }} />
                        </div>
                        <span className="ai-advisor-page__stat-bar-value">{val < 10 ? val.toFixed(2) : Math.round(val)}</span>
                      </div>
                    );
                  })}
                </div>

                {/* Synergies */}
                <h2 className="ai-advisor-page__section-title" style={{ marginTop: '1rem' }}>Team Synergies</h2>
                <div className="ai-advisor-page__synergy-grid">
                  {[...recommendation.synergies].sort((a, b) => b.level - a.level || b.count - a.count).map(syn => {
                    // Color based on activation tier: gold=max, green=max-1, blue=max-2, grey=inactive
                    const thresholds = syn.thresholds;
                    const activatedIndex = [...thresholds].reverse().findIndex(t => syn.count >= t);
                    const tierFromTop = activatedIndex >= 0 ? activatedIndex : -1;
                    let chipColor = '';
                    if (!syn.isActive) chipColor = '';
                    else if (tierFromTop === 0) chipColor = 'ai-advisor-page__syn-chip--gold';
                    else if (tierFromTop === 1) chipColor = 'ai-advisor-page__syn-chip--green';
                    else chipColor = 'ai-advisor-page__syn-chip--blue';
                    // Demon display override: show as 2/2/2
                    const displayThresholds = thresholds.join('/');
                    return (
                      <div key={syn.keyword}
                        className={`ai-advisor-page__syn-chip ${chipColor}`}>
                        <span className="ai-advisor-page__syn-chip-icon"><SynergyDisplay keyword={syn.keyword} showPips={false} /></span>
                        <span className="ai-advisor-page__syn-chip-name">{syn.name}</span>
                        <span className="ai-advisor-page__syn-chip-count">{syn.count} of {displayThresholds}</span>
                        {syn.isActive && <span className="ai-advisor-page__syn-chip-level">Lv{syn.level}</span>}
                      </div>
                    );
                  })}
                </div>
                </details>
              </div>

              {/* RIGHT: Optimal Level */}
              <div className="ai-advisor-page__panel ai-advisor-page__panel--right">
                <OptimizerDecisionPanel decision={decision} summaryShownAbove economy={targetBuild ? economyAdvice : currentEconomy} currentEconomy={currentEconomy}
                  moduleInputs={moduleInputs} threeStars={threeStarAdvice}
                  dataPaused={metadata.blockingWarnings.length > 0}
                  heroesData={heroesData} inCombat={currentRound?.round_phase === 'combat'}
                  buildName={targetBuild?.name} hasOwnedData={!metadata.blockingWarnings.length && !!engine.me && Array.isArray(engine.me.units)} />
                {early && !metadata.blockingWarnings.length && <details className="ai-advisor-page__section">
                  <summary>Early game plan</summary>
                  <p className="adv-note">{early.note}</p>
                  <p className="adv-muted">Owned board estimate: {early.strongestOwned.map((hero) => hero.name).join(', ') || 'Calculating…'}</p>
                  <p className="adv-muted">Temporary alliance: {early.temporaryAlliance?.name ?? 'Unknown'}.
                    {' '}Close upgrades: {early.upgrades.map((hero) => hero.name).join(', ') || 'None'}.</p>
                  <p className="adv-note">Possible directions: {early.directions.map((build) => build.name).join(' / ') || 'Wait for more heroes'}</p>
                </details>}
                {targetBuild && <><BuildLevelPlan build={targetBuild} profiles={engine.ctx.profiles} currentLevel={engine.me?.level} />
                  <BuildPlanDetails build={targetBuild} engine={engine} /></>}
                <details className="ai-advisor-page__section ai-advisor-page__roll-level">
                <summary className="ai-advisor-page__section-title">
                  Best roll level (long-term){optimalRollLevel && rollLevels ? `: Lv${optimalRollLevel.level}` : ''}
                </summary>
                {targetBuild && buildRollPlan && <>
                  <p className="adv-note">{buildRollPlan.needed.length
                    ? `Needed for ${targetBuild.name}: ${buildRollPlan.needed.map(({ hero, copies, target }) => `${hero.name} ${copies}/${target}`).join(', ')}.`
                    : buildRollPlan.missingData.length ? 'Cannot determine all remaining build targets.' : `No more copies needed for ${targetBuild.name}.`}</p>
                  {engine.me && engine.me.level <= 7 && <p className="adv-note">Through Lv7, build heroes can be upgraded to 2★.</p>}
                  {!buildRollPlan.shopKnown && <p className="adv-note">Current shop unavailable; roll odds may be overstated.</p>}
                  {buildRollPlan.missingData.length > 0 && <p className="adv-note">Some build heroes have missing hero or pool data and are excluded.</p>}
                </>}
                {!optimalRollLevel || !rollLevels ? (
                  <p className="adv-muted">Waiting for valid player and build data.</p>
                ) : targetBuild && optimalRollLevel.teamRollScore === 0 ? (
                  <p className="adv-muted">{buildRollPlan?.needed.length ? 'No known needed build heroes are available at reachable levels.' : 'No roll target confirmed.'}</p>
                ) : <>
                <div className="ai-advisor-page__optimal-level">
                  <div className="ai-advisor-page__optimal-big">
                    <span className="ai-advisor-page__optimal-label">Best roll score at level</span>
                    <span className="ai-advisor-page__optimal-value">{optimalRollLevel.level}</span>
                  </div>
                  <div className="ai-advisor-page__optimal-score">
                    Roll Score: {optimalRollLevel.teamRollScore.toFixed(2)}
                  </div>
                </div>

                <details className="ai-advisor-page__section ai-advisor-page__advice-details">
                <summary>Odds by level</summary>
                {targetBuild && <p className="adv-note">Estimated sum of target appearance chances, not a recommendation to level. Excludes the current shop when available.</p>}
                <div>
                  <h3 className="ai-advisor-page__section-title">Tier Breakdown</h3>
                  {optimalRollLevel.tierBreakdown.map(tb => (
                    <div key={tb.tier} className="ai-advisor-page__tier-row">
                      <span style={{ color: tc[tb.tier], fontWeight: 700 }}>Tier {tb.tier}</span>
                      <span>{(tb.odds * 100).toFixed(0)}%</span>
                      <span>{tb.heroCount} hero{tb.heroCount > 1 ? 'es' : ''}</span>
                    </div>
                  ))}
                </div>

                <div>
                  <h3 className="ai-advisor-page__section-title">All Levels</h3>
                  <div className="ai-advisor-page__levels-chart">
                    {rollLevels.map(lv => {
                      const maxS = Math.max(...rollLevels.map(l => l.teamRollScore), 0.01);
                      const pct = (lv.teamRollScore / maxS) * 100;
                      const isOpt = lv.level === optimalRollLevel.level;
                      return (
                        <div key={lv.level} className={`ai-advisor-page__level-row ${isOpt ? 'ai-advisor-page__level-row--optimal' : ''}`}>
                          <span className="ai-advisor-page__level-num">Lv{lv.level}</span>
                          <div className="ai-advisor-page__level-bar-bg">
                            <div className="ai-advisor-page__level-bar"
                              style={{ width: `${pct}%`, background: isOpt ? '#4ec04e' : '#5b9bd5' }} />
                          </div>
                          <span className="ai-advisor-page__level-score">{lv.teamRollScore.toFixed(2)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                </details>
                </>}
                </details>
              </div>
            </div>
          )}
    </>
  );
};
