import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppSelector } from '@/hooks/redux';
import { useHeroesDataContext } from '@/contexts/HeroesDataContext';
import { useItemsData } from '@/hooks/useItemsData';
import { useBotNames } from '@/hooks/useBotNames';
import { useAbilitiesData } from '@/features/heroes/hooks/useAbilitiesData';
import { formatAbilityDescription, getAbilityDescription } from '@/components/ui/AbilityDisplay/utils';
import { loadBuilds } from '@/services/buildStorage';
import { calculatePoolCounts } from '@/utils/poolCalculator';
import type { Build, PlayerState } from '@/types';
import { buildHeroProfiles } from './profiles';
import { getLegalItems } from './items';
import { analyzeTeam, type TeamUnit } from './team';
import type { BoardUnit } from './positioning';
import { loadWeights, saveWeights, type EnemyInfo, type GameContext, type ScoringWeights } from './scoring';
import { getUnderlords, underlordNameByUnitId, underlordUnitId, type UnderlordName } from './underlords';

/** "live" = the current match, otherwise the id of a saved build to analyse. */
export type TeamSource = 'live' | string;


export const useAdvisorEngine = () => {
  const { players, privatePlayer, currentMatch, currentRound } = useAppSelector((state) => state.match);
  const { heroesData } = useHeroesDataContext();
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
  const refreshBuilds = useCallback(() => {
    loadBuilds().then(setSavedBuilds).catch(() => setSavedBuilds([]));
  }, []);
  useEffect(refreshBuilds, [refreshBuilds]);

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
      const units: TeamUnit[] = sourceBuild.units.map((u) => ({ unitId: u.unit_id, rank: u.rank }));
      const boardUnits: BoardUnit[] = sourceBuild.units
        .filter((u) => u.position.y >= 0)
        .map((u, i) => ({ key: `b${i}`, unitId: u.unit_id, rank: u.rank, x: u.position.x, y: u.position.y }));
      const ul = sourceBuild.underlord as UnderlordName | undefined;
      const up = sourceBuild.underlordPosition;
      const underlordUnit: BoardUnit | null =
        ul && up ? { key: 'bu', unitId: underlordUnitId(ul), rank: 1, x: up.col - 1, y: 4 - up.row } : null;
      return { units, boardIds: units.map((u) => u.unitId), owned: new Map(units.map((u) => [u.unitId, u.rank])), boardUnits, underlordUnit, underlordName: ul ?? null };
    }
    const myUnits = (me?.units ?? []).filter((u) => profiles.has(u.unit_id));
    const owned = new Map<number, number>();
    for (const u of myUnits) owned.set(u.unit_id, Math.max(owned.get(u.unit_id) ?? 0, u.rank));
    const board = myUnits.filter((u) => u.position.y >= 0);
    const units = (board.length ? board : myUnits).map((u) => ({ unitId: u.unit_id, rank: u.rank }));
    const boardUnits: BoardUnit[] = board.map((u) => ({ key: `e${u.entindex}`, unitId: u.unit_id, rank: u.rank, x: u.position.x, y: u.position.y }));
    const ulUnit = (me?.units ?? []).find((u) => underlordNameByUnitId(u.unit_id) && u.position.y >= 0);
    const underlordUnit: BoardUnit | null = ulUnit
      ? { key: `e${ulUnit.entindex}`, unitId: ulUnit.unit_id, rank: ulUnit.rank, x: ulUnit.position.x, y: ulUnit.position.y }
      : null;
    const fromState = me?.underlord ? (underlordNameByUnitId(me.underlord) ?? underlordNameByUnitId(1000 + me.underlord)) : null;
    const underlordName = ulUnit ? underlordNameByUnitId(ulUnit.unit_id) : fromState;
    return { units, boardIds: board.map((u) => u.unit_id), owned, boardUnits, underlordUnit, underlordName };
  }, [sourceBuild, me, profiles]);

  const enemies = useMemo<EnemyInfo[]>(() => {
    if (!currentMatch || !players) return [];
    return players
      .filter((p) => p.player_slot !== me?.player_slot && p.health > 0)
      .map((p) => ({
        name: playerName(p),
        health: p.health,
        analysis: analyzeTeam(
          (p.units ?? []).filter((u) => u.position.y >= 0).map((u) => ({ unitId: u.unit_id, rank: u.rank })),
          profiles
        ),
      }))
      .filter((e) => e.analysis.units.length > 0)
      .sort((a, b) => b.health - a.health);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMatch, players, me, profiles, botNamesLoaded]);

  const ownedItems = useMemo(() => {
    if (sourceBuild || !me) return [];
    return (me.item_slots ?? [])
      .map((slot) => allItems.find((i) => i.id === slot.item_id))
      .filter((i): i is NonNullable<typeof i> => !!i);
  }, [sourceBuild, me, allItems]);

  const poolCounts = useMemo(
    () => (players && heroesData && currentMatch ? calculatePoolCounts(players, heroesData) : new Map()),
    [players, heroesData, currentMatch]
  );

  const ctx = useMemo<GameContext>(
    () => ({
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
    [profiles, allProfiles, items, ownedItems, sourceBuild, me, poolCounts, privatePlayer, enemies, weights]
  );

  return {
    ctx,
    heroesData,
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
  };
};

export type AdvisorEngine = ReturnType<typeof useAdvisorEngine>;
