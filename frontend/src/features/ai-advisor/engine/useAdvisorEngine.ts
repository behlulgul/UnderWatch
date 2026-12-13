import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppSelector } from '@/hooks/redux';
import { useHeroesDataContext } from '@/contexts/HeroesDataContext';
import { useItemsData } from '@/hooks/useItemsData';
import { useBotNames } from '@/hooks/useBotNames';
import { useAbilitiesData } from '@/features/heroes/hooks/useAbilitiesData';
import { formatAbilityDescription, getAbilityDescription } from '@/components/ui/AbilityDisplay/utils';
import { loadBuilds } from '@/services/buildStorage';
import { apiService } from '@/services/api';
import { calculatePoolCounts } from '@/utils/poolCalculator';
import type { Build, PlayerState } from '@/types';
import { buildHeroProfiles } from './profiles';
import { getLegalItems } from './items';
import { buildAbilityFacts, loadItemWeights, saveItemWeights, type AbilitySet, type ItemWeights, type OwnedItem } from './itemAdvisor';
import { analyzeTeam, type TeamUnit } from './team';
import { isPositioningContraption, type BoardUnit } from './positioning';
import { loadWeights, saveWeights, type EnemyInfo, type GameContext, type ScoringWeights } from './scoring';
import { getUnderlords, underlordNameByUnitId, underlordUnitId, type UnderlordName } from './underlords';
import { createAdvisorContext, dataVersion } from './advisorContext';

/** "live" = the current match, otherwise the id of a saved build to analyse. */
export type TeamSource = 'live' | string;


export const useAdvisorEngine = (selectedBuildId = '', optimizerConfigVersion = 'default') => {
  const { players, privatePlayer, currentMatch, currentRound, snapshotRevision, snapshotWarnings } = useAppSelector((state) => state.match);
  const connected = useAppSelector((state) => state.connection.status === 'connected');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 2000);
    return () => window.clearInterval(timer);
  }, []);
  const { heroesData, loading: heroesDataLoading, error: heroesDataError, retry: retryHeroesData } = useHeroesDataContext();
  const { itemsData } = useItemsData();
  const { getBotName, loaded: botNamesLoaded } = useBotNames();
  const { abilitiesData, abilityDescriptions } = useAbilitiesData();
  const playerName = (p: PlayerState) =>
    p.persona_name || (p.bot_persona_name ? getBotName(p.bot_persona_name) : undefined) || p.bot_persona_name || `Player ${p.player_slot}`;

  const [weights, setWeightsState] = useState<ScoringWeights>(loadWeights);
  const setWeights = useCallback((w: ScoringWeights) => {
    setWeightsState(w);
    saveWeights(w);
  }, []);

  const [savedBuilds, setSavedBuilds] = useState<Build[]>([]);
  const buildRequestId = useRef(0);
  const refreshBuilds = useCallback(async (requireServer = false) => {
    const requestId = ++buildRequestId.current;
    const builds = requireServer ? await apiService.getBuilds() : await loadBuilds();
    if (!Array.isArray(builds)) throw new Error('Invalid build data received from the server.');
    if (requestId === buildRequestId.current) setSavedBuilds(builds);
    return builds;
  }, []);
  useEffect(() => {
    void refreshBuilds().catch((error: unknown) => console.error('Failed to load advisor builds:', error));
  }, [refreshBuilds]);

  const profiles = useMemo(() => buildHeroProfiles(heroesData), [heroesData]);
  const allProfiles = useMemo(() => [...profiles.values()].sort((a, b) => a.name.localeCompare(b.name)), [profiles]);
  const items = useMemo(() => getLegalItems(itemsData), [itemsData]);
  const allItems = useMemo(() => getLegalItems(itemsData, true), [itemsData]);
  const underlords = useMemo(() => {
    const data = abilitiesData as unknown as Parameters<typeof getUnderlords>[0];
    const set = data?.set_balance ?? data?.set_base;
    return getUnderlords(data, (key) => {
      const d = getAbilityDescription(key, abilityDescriptions);
      return { name: d.name, description: formatAbilityDescription(d.description, (set?.[key] ?? null) as never) };
    });
  }, [abilitiesData, abilityDescriptions]);

  const me = useMemo(
    () => (privatePlayer ? players?.find((p) => p.player_slot === privatePlayer.player_slot) : undefined),
    [players, privatePlayer]
  );
  // Live player states can carry units: null (e.g. right after a match starts) - never assume an array.
  const hasLiveTeam = !!currentMatch && !!me && (me.units ?? []).some((u) => profiles.has(u.unit_id));

  const [source, setSource] = useState<TeamSource>('live');
  const sourceBuild = source === 'live' ? null : (savedBuilds.find((b) => b.id === source) ?? null);
  const effectiveSource: TeamSource = source !== 'live' && !sourceBuild ? 'live' : source;

  const team = useMemo(() => {
    if (sourceBuild) {
      const units: TeamUnit[] = sourceBuild.units
        .filter((u) => profiles.has(u.unit_id))
        .map((u) => ({ unitId: u.unit_id, rank: u.rank }));
      const boardUnits: BoardUnit[] = sourceBuild.units
        .filter((u) => u.position.y >= 0 && (profiles.has(u.unit_id) || isPositioningContraption(u.unit_id)))
        .map((u, i) => ({ key: `b${i}`, unitId: u.unit_id, rank: u.rank, x: u.position.x, y: u.position.y }));
      const ul = sourceBuild.underlord as UnderlordName | undefined;
      const up = sourceBuild.underlordPosition;
      const underlordUnit: BoardUnit | null =
        ul && up ? { key: 'bu', unitId: underlordUnitId(ul), rank: 1, x: up.col - 1, y: 4 - up.row } : null;
      return { units, boardIds: units.map((u) => u.unitId), owned: new Map(units.map((u) => [u.unitId, u.rank])), boardUnits, underlordUnit, underlordName: ul ?? null };
    }
    const playerUnits = me?.units ?? [];
    const myUnits = playerUnits.filter((u) => profiles.has(u.unit_id));
    const owned = new Map<number, number>();
    for (const u of myUnits) owned.set(u.unit_id, Math.max(owned.get(u.unit_id) ?? 0, u.rank));
    const board = playerUnits.filter((u) =>
      u.position.y >= 0 && (profiles.has(u.unit_id) || isPositioningContraption(u.unit_id))
    );
    const boardHeroes = board.filter((u) => profiles.has(u.unit_id));
    const units = (boardHeroes.length ? boardHeroes : myUnits).map((u) => ({ unitId: u.unit_id, rank: u.rank }));
    const boardUnits: BoardUnit[] = board.map((u) => ({ key: `e${u.entindex}`, unitId: u.unit_id, rank: u.rank, x: u.position.x, y: u.position.y }));
    const ulUnit = (me?.units ?? []).find((u) => underlordNameByUnitId(u.unit_id) && u.position.y >= 0);
    const underlordUnit: BoardUnit | null = ulUnit
      ? { key: `e${ulUnit.entindex}`, unitId: ulUnit.unit_id, rank: ulUnit.rank, x: ulUnit.position.x, y: ulUnit.position.y }
      : null;
    const fromState = me?.underlord ? (underlordNameByUnitId(me.underlord) ?? underlordNameByUnitId(1000 + me.underlord)) : null;
    const underlordName = ulUnit ? underlordNameByUnitId(ulUnit.unit_id) : fromState;
    return { units, boardIds: boardHeroes.map((u) => u.unit_id), owned, boardUnits, underlordUnit, underlordName };
  }, [sourceBuild, me, profiles]);

  const enemies = useMemo<EnemyInfo[]>(() => {
    if (!currentMatch || !players) return [];
    return players
      .filter((p) => p.player_slot !== me?.player_slot && p.health > 0)
      .map((p) => ({
        name: playerName(p),
        playerSlot: p.player_slot,
        timestamp: p.timestamp,
        heldItems: (p.item_slots ?? []).flatMap((slot) => {
          const item = allItems.find((candidate) => candidate.id === slot.item_id);
          return item ? [item] : [];
        }),
        health: p.health,
        analysis: analyzeTeam(
          (p.units ?? []).filter((u) => u.position.y >= 0).map((u) => ({ unitId: u.unit_id, rank: u.rank })),
          profiles
        ),
      }))
      .filter((e) => e.analysis.units.length > 0)
      .sort((a, b) => b.health - a.health);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMatch, players, me, profiles, botNamesLoaded, allItems]);

  const ownedItems = useMemo(() => {
    if (sourceBuild || !me) return [];
    return (me.item_slots ?? [])
      .map((slot) => allItems.find((i) => i.id === slot.item_id))
      .filter((i): i is NonNullable<typeof i> => !!i);
  }, [sourceBuild, me, allItems]);

  const abilityFacts = useMemo(() => {
    const data = abilitiesData as unknown as { set_balance?: AbilitySet; set_base?: AbilitySet } | null;
    return buildAbilityFacts(profiles.values(), data?.set_balance ?? data?.set_base);
  }, [profiles, abilitiesData]);

  /** Owned items with the hero currently holding each one (live only). */
  const ownedWithHolders = useMemo<OwnedItem[]>(() => {
    if (sourceBuild || !me) return [];
    const byEnt = new Map((me.units ?? []).map((u) => [u.entindex, u.unit_id]));
    return (me.item_slots ?? [])
      .map((slot) => {
        const item = allItems.find((i) => i.id === slot.item_id);
        if (!item || item.kind === 'placeable') return null;
        const holder = slot.assigned_unit_entindex != null ? (byEnt.get(slot.assigned_unit_entindex) ?? null) : null;
        return { item, holderId: holder !== null && profiles.has(holder) ? holder : null };
      })
      .filter((x): x is OwnedItem => !!x);
  }, [sourceBuild, me, allItems, profiles]);

  /** Item choices the game is offering right now. */
  const liveItemChoices = useMemo(() => {
    if (!currentMatch) return [];
    const choices = privatePlayer?.oldest_unclaimed_reward?.choices ?? [];
    return choices
      .filter((c) => c.available !== false)
      .map((c) => allItems.find((i) => i.id === c.item_id))
      .filter((i): i is NonNullable<typeof i> => !!i);
  }, [currentMatch, privatePlayer, allItems]);

  const [itemWeights, setItemWeightsState] = useState<ItemWeights>(loadItemWeights);
  const setItemWeights = useCallback((w: ItemWeights) => {
    setItemWeightsState(w);
    saveItemWeights(w);
  }, []);

  /** The saved build being analysed, or the saved build closest to the live board (2+ shared heroes). */
  const matchedBuild = useMemo<Build | null>(() => {
    if (sourceBuild) return sourceBuild;
    const ids = new Set(team.units.map((u) => u.unitId));
    if (!ids.size) return null;
    let best: Build | null = null;
    let bestOverlap = 1;
    for (const b of savedBuilds) {
      const overlap = new Set(b.units.map((u) => u.unit_id).filter((id) => ids.has(id))).size;
      if (overlap > bestOverlap) {
        best = b;
        bestOverlap = overlap;
      }
    }
    return best;
  }, [sourceBuild, team, savedBuilds]);

  const poolCounts = useMemo(
    () => (players && heroesData && currentMatch ? calculatePoolCounts(players, heroesData) : new Map()),
    [players, heroesData, currentMatch]
  );

  const selectedBuild = savedBuilds.find((build) => build.id === selectedBuildId) ?? null;
  const gameDataVersion = useMemo(() => dataVersion([heroesData, itemsData, abilitiesData]), [heroesData, itemsData, abilitiesData]);
  const configVersion = useMemo(
    () => dataVersion([weights, itemWeights, selectedBuild, effectiveSource, sourceBuild, optimizerConfigVersion]),
    [weights, itemWeights, selectedBuild, effectiveSource, sourceBuild, optimizerConfigVersion]
  );
  const analysisWarnings = useMemo(() => [
    ...snapshotWarnings,
    ...(!itemsData ? ['Item data is unavailable; item estimates are incomplete.'] : []),
    ...(!abilitiesData ? ['Ability data is unavailable; ability estimates are incomplete.'] : []),
  ], [snapshotWarnings, itemsData, abilitiesData]);
  const live = useMemo(() => createAdvisorContext({
    match: currentMatch, players, privatePlayer, round: currentRound, revision: snapshotRevision,
    selectedBuild, selectedBuildId, gameDataVersion, configVersion, heroesReady: profiles.size > 0,
    connected, snapshotWarnings: analysisWarnings, now,
  }), [currentMatch, players, privatePlayer, currentRound, snapshotRevision, selectedBuild, selectedBuildId,
    gameDataVersion, configVersion, profiles, connected, analysisWarnings, now]);

  const ctx = useMemo<GameContext>(
    () => ({
      analysis: live.metadata,
      player: sourceBuild ? undefined : me,
      privatePlayer: sourceBuild ? null : privatePlayer,
      players,
      profiles,
      allProfiles,
      items,
      ownedItems,
      level: sourceBuild ? 0 : (me?.level ?? 0),
      poolCounts,
      shopUnitIds: new Set(sourceBuild ? [] : (privatePlayer?.shop_units ?? []).map((s) => s.unit_id)),
      enemies,
      weights,
    }),
    [profiles, allProfiles, items, ownedItems, sourceBuild, me, players, poolCounts, privatePlayer, enemies, weights,
      live.metadata.snapshotId, live.metadata.configVersion, live.metadata.gameDataVersion, live.metadata.selectedBuildId,
      live.metadata.blockingWarnings.join('|'), live.metadata.warnings.join('|')]
  );
  const liveCtx = useMemo<GameContext>(() => ({
    ...ctx, player: me, privatePlayer, level: me?.level ?? 0,
    ownedItems: (me?.item_slots ?? []).flatMap((slot) => {
      const item = allItems.find((candidate) => candidate.id === slot.item_id);
      return item ? [item] : [];
    }),
    shopUnitIds: new Set((privatePlayer?.shop_units ?? []).map((unit) => unit.unit_id)),
  }), [ctx, me, privatePlayer, allItems]);

  return {
    ctx,
    liveCtx,
    live,
    poolCounts,
    heroesData,
    heroesDataLoading,
    heroesDataError,
    retryHeroesData,
    itemsData,
    team,
    me,
    inMatch: !!currentMatch,
    roundPhase: currentRound?.round_phase ?? null,
    hasLiveTeam,
    source: effectiveSource,
    setSource,
    savedBuilds,
    refreshBuilds,
    weights,
    setWeights,
    underlords,
    allItems,
    abilityFacts,
    ownedWithHolders,
    liveItemChoices,
    itemWeights,
    setItemWeights,
    matchedBuild,
  };
};

export type AdvisorEngine = ReturnType<typeof useAdvisorEngine>;
