import { useState, useEffect, useMemo } from 'react';
import { Download, ListChecks, Pin, Trash2, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { loadBuilds, deleteBuild, saveBuild, generateBuildId } from '@/services/buildStorage';
import { calculateBuildSynergies } from '@/utils/buildHelpers';
import { getHeroName, getHeroNameById } from '@/utils/heroHelpers';
import { isSynergyActive } from '@/components/ui/SynergyDisplay/utils';
import { getSynergyNameByKeyword } from '@/components/ui/SynergyDisplay/utils';
import { SynergyIcon } from '@/components/ui/SynergyDisplay/components';
import { useHeroesDataContext } from '@/contexts/HeroesDataContext';
import synergyStyles from '@/components/ui/SynergyDisplay/data/synergy-styles.json';
import synergyIconMap from '@/components/ui/SynergyDisplay/data/synergy-icon-map.json';
import {
  BUILD_DIFFICULTIES,
  BUILD_PLAYSTYLES,
  BUILD_TIERS,
  UNDERLORDS,
  type Build,
  type BuildDifficulty,
  type BuildPlaystyle,
  type BuildTier,
  type BuildUnit,
} from '@/types';
import { BuildImportDialog } from '../BuildImportDialog';
import { getBuildableHeroes } from '../../utils/buildImport';
import { exportBuildsJson } from '../../utils/buildExport';
import './BuildManager.css';

interface BuildGuideForm {
  tier: BuildTier | '';
  difficulty: BuildDifficulty | '';
  playstyle: BuildPlaystyle | '';
  underlord: string;
  items: string; // comma-separated in the form
  flexibleHeroes: number[];
  featured: boolean;
}

const EMPTY_GUIDE: BuildGuideForm = {
  tier: '',
  difficulty: '',
  playstyle: '',
  underlord: '',
  items: '',
  flexibleHeroes: [],
  featured: false,
};

const guideFromBuild = (build: Build): BuildGuideForm => ({
  tier: build.tier ?? '',
  difficulty: build.difficulty ?? '',
  playstyle: build.playstyle ?? '',
  underlord: build.underlord ?? '',
  items: (build.items ?? []).join(', '),
  flexibleHeroes: build.flexibleHeroes ?? [],
  featured: !!build.featured,
});

const guideToBuildFields = (guide: BuildGuideForm): Partial<Build> => {
  const items = guide.items.split(',').map((s) => s.trim()).filter(Boolean);
  return {
    tier: guide.tier || undefined,
    difficulty: guide.difficulty || undefined,
    playstyle: guide.playstyle || undefined,
    underlord: guide.underlord || undefined,
    items: items.length ? items : undefined,
    flexibleHeroes: guide.flexibleHeroes.length ? guide.flexibleHeroes : undefined,
    featured: guide.featured || undefined,
  };
};

/** Featured (pinned) builds first, then the backend order (most recently updated first). */
export const sortBuilds = (builds: Build[]): Build[] =>
  [...builds].sort((a, b) => Number(!!b.featured) - Number(!!a.featured));
import '@/components/ui/SynergyDisplay/synergy-colors.css';

export interface BuildManagerProps {
  currentBuild: Build | null;
  currentBoardUnits: BuildUnit[]; // Current board state (may be unsaved)
  onBuildSelect: (build: Build | null) => void;
  onBuildSave: (build: Build) => void;
  className?: string;
}

// Helper: Get visual data for a synergy
function getSynergyVisualData(synergyName: string) {
  const styleNumber = (synergyStyles as Record<string, number>)[synergyName] || 1;
  const iconFile = (synergyIconMap as Record<string, string>)[synergyName] || 'beast_psd.png';
  
  const getColorVar = (name: string, bright: boolean = false): string => {
    const cssVar = name.toLowerCase();
    const suffix = bright ? '-bright' : '';
    return `--synergy-${cssVar}-color${suffix}`;
  };
  
  const getComputedColor = (varName: string, fallback: string = '#888888'): string => {
    if (typeof window === 'undefined') return fallback;
    const value = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    return value || fallback;
  };
  
  const colorVar = getColorVar(synergyName);
  const brightColorVar = getColorVar(synergyName, true);
  
  return {
    styleNumber,
    iconFile,
    synergyColor: getComputedColor(colorVar),
    brightColor: getComputedColor(brightColorVar) || getComputedColor(colorVar),
  };
}

// Build list item component
interface BuildListItemProps {
  build: Build;
  isActive: boolean;
  heroesData: any;
  onLoad: (build: Build) => void;
  onTogglePin: (build: Build) => void;
  /** Selection mode for bulk actions: clicking the item toggles selection instead of loading it. */
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (build: Build) => void;
}

const BuildListItem = ({
  build,
  isActive,
  heroesData,
  onLoad,
  onTogglePin,
  selectable = false,
  selected = false,
  onToggleSelect,
}: BuildListItemProps) => {
  // Calculate active synergies for this build
  const buildSynergies = useMemo(() => {
    if (!heroesData || build.units.length === 0) return [];
    const allSynergies = calculateBuildSynergies(build, heroesData);
    return allSynergies.filter(synergy => isSynergyActive(synergy));
  }, [build, heroesData]);

  const tags = [build.difficulty, build.playstyle, build.underlord].filter(Boolean);

  return (
    <div
      className={`build-manager__list-item ${
        isActive ? 'build-manager__list-item--active' : ''
      } ${build.featured ? 'build-manager__list-item--featured' : ''} ${
        selected ? 'build-manager__list-item--selected' : ''
      }`}
      onClick={() => (selectable ? onToggleSelect?.(build) : onLoad(build))}
    >
      <div className="build-manager__list-item-content">
        <div className="build-manager__list-item-header">
          {selectable && (
            <input
              type="checkbox"
              className="build-manager__select-box"
              checked={selected}
              onChange={() => onToggleSelect?.(build)}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Select ${build.name}`}
            />
          )}
          <div className="build-manager__list-item-name">
            {build.tier && (
              <span className={`build-manager__tier build-manager__tier--${build.tier.toLowerCase()}`}>{build.tier}</span>
            )}
            {build.name}
          </div>
          <div className="build-manager__list-item-units">{build.units.length} units</div>
          <button
            type="button"
            className={`build-manager__pin ${build.featured ? 'build-manager__pin--active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(build);
            }}
            title={build.featured ? 'Unpin (stop featuring this build)' : 'Pin: list first and open by default'}
            aria-label={build.featured ? 'Unpin build' : 'Pin build'}
            aria-pressed={!!build.featured}
          >
            <Pin size={14} />
          </button>
        </div>
        {tags.length > 0 && <div className="build-manager__list-item-tags">{tags.join(' · ')}</div>}
        {buildSynergies.length > 0 && (
          <div className="build-manager__list-item-synergies">
            {buildSynergies.map((synergy) => {
              const synergyName = getSynergyNameByKeyword(synergy.keyword);
              if (!synergyName) return null;
              const visual = getSynergyVisualData(synergyName);
              return (
                <div
                  key={synergy.keyword}
                  className="build-manager__synergy-icon"
                  title={synergyName}
                >
                  <SynergyIcon
                    styleNumber={visual.styleNumber}
                    iconFile={visual.iconFile}
                    synergyName={synergyName}
                    synergyColor={visual.synergyColor}
                    brightColor={visual.brightColor}
                  />
                </div>
              );
            })}
          </div>
        )}
        {build.description && (
          <div className="build-manager__list-item-description">{build.description}</div>
        )}
      </div>
    </div>
  );
};

export const BuildManager = ({
  currentBuild,
  currentBoardUnits,
  onBuildSelect,
  onBuildSave,
  className = '',
}: BuildManagerProps) => {
  const { heroesData } = useHeroesDataContext();
  const [builds, setBuilds] = useState<Build[]>([]);
  const [buildName, setBuildName] = useState('');
  const [buildDescription, setBuildDescription] = useState('');
  const [, setEditingBuildId] = useState<string | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [guide, setGuide] = useState<BuildGuideForm>(EMPTY_GUIDE);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const heroOptions = useMemo(
    () =>
      getBuildableHeroes(heroesData)
        .map((h) => ({ id: h.id, name: getHeroName(h) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [heroesData]
  );
  const sortedBuilds = useMemo(() => sortBuilds(builds), [builds]);

  // Load builds on mount
  useEffect(() => {
    refreshBuilds();
  }, []);

  // Reset the guide fields only when a different build is opened, so board edits don't wipe them.
  useEffect(() => {
    setGuide(currentBuild ? guideFromBuild(currentBuild) : EMPTY_GUIDE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBuild?.id]);

  // Update form when current build changes
  useEffect(() => {
    if (currentBuild) {
      setBuildName(currentBuild.name);
      setBuildDescription(currentBuild.description || '');
      setEditingBuildId(currentBuild.id);
    } else {
      // When no build is selected, clear name but keep description if user was typing
      // Only clear if we're not in the middle of creating a new build
      if (currentBoardUnits.length === 0) {
        setBuildName('');
        setBuildDescription('');
      }
      setEditingBuildId(null);
    }
  }, [currentBuild, currentBoardUnits.length]);

  const refreshBuilds = async () => {
    try {
      const loadedBuilds = await loadBuilds();
      setBuilds(loadedBuilds);
    } catch (error) {
      console.error('Failed to refresh builds:', error);
    }
  };


  const handleSaveBuild = async () => {
    // Check if there are units on the board
    if (currentBoardUnits.length === 0) {
      alert('Please place units on the board before saving.');
      return;
    }

    // Get build name
    let finalName = buildName.trim();
    
    if (!finalName) {
      const nameInput = prompt('Enter a name for this build:');
      if (!nameInput || !nameInput.trim()) {
        return; // User cancelled or entered empty name
      }
      finalName = nameInput.trim();
      setBuildName(finalName);
    }

    // Check for duplicate names (excluding current build if updating)
    const existingBuildWithName = builds.find(b => 
      b.name.toLowerCase() === finalName.toLowerCase() && 
      b.id !== currentBuild?.id
    );
    
    if (existingBuildWithName) {
      alert(`A build with the name "${finalName}" already exists. Please choose a different name.`);
      return;
    }

    // Determine if we're creating new or updating existing
    const isNewBuild = !currentBuild;

    // Create build from current board state
    const buildToSave: Build = {
      ...(isNewBuild ? {} : currentBuild || {}),
      ...guideToBuildFields(guide),
      id: isNewBuild ? generateBuildId() : (currentBuild?.id || generateBuildId()),
      name: finalName,
      description: buildDescription.trim() || undefined,
      units: currentBoardUnits, // Always use current board state
      createdAt: isNewBuild ? new Date().toISOString() : (currentBuild?.createdAt || new Date().toISOString()),
      updatedAt: new Date().toISOString(),
    };

    try {
      await saveBuild(buildToSave);
      onBuildSave(buildToSave);
      await refreshBuilds();
      console.log('Build saved successfully:', buildToSave.name);
    } catch (error) {
      console.error('Failed to save build:', error);
      alert(`Failed to save build: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  };

  const handleLoadBuild = (build: Build) => {
    onBuildSelect(build);
  };

  const handleTogglePin = async (build: Build) => {
    const updated: Build = { ...build, featured: !build.featured || undefined, updatedAt: new Date().toISOString() };
    try {
      await saveBuild(updated);
      if (currentBuild?.id === build.id) {
        setGuide((g) => ({ ...g, featured: !!updated.featured }));
        onBuildSave({ ...currentBuild, featured: updated.featured });
      }
      await refreshBuilds();
    } catch (error) {
      alert(`Failed to update build: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  };

  const updateGuide = <K extends keyof BuildGuideForm>(key: K, value: BuildGuideForm[K]) =>
    setGuide((g) => ({ ...g, [key]: value }));

  const handleImported = async (imported: Build[]) => {
    setIsImportOpen(false);
    await refreshBuilds();
    if (imported[0]) {
      // Re-importing the open build keeps its id, so refresh the guide form explicitly.
      if (imported[0].id === currentBuild?.id) setGuide(guideFromBuild(imported[0]));
      onBuildSelect(imported[0]);
    }
  };

  const handleExport = (selected: Build[]) => {
    try {
      const json = exportBuildsJson(selected, heroesData);
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = `underwatch-builds-${new Date().toISOString().slice(0, 10)}.json`;
        link.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      console.error('Failed to export builds:', error);
      alert(`Failed to export builds: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  };

  const handleDeleteBuild = async (buildId: string) => {
    if (confirm('Are you sure you want to delete this build?')) {
      try {
        await deleteBuild(buildId);
        if (currentBuild?.id === buildId) {
          onBuildSelect(null);
        }
        await refreshBuilds();
      } catch (error) {
        console.error('Failed to delete build:', error);
        alert(`Failed to delete build: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const toggleSelected = (build: Build) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(build.id)) next.delete(build.id);
      else next.add(build.id);
      return next;
    });

  const allSelected = builds.length > 0 && selectedIds.size === builds.length;

  const handleBulkDelete = async () => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    if (!confirm(`Delete ${ids.length} build${ids.length > 1 ? 's' : ''}? This cannot be undone.`)) return;

    setBulkDeleting(true);
    const failed: string[] = [];
    for (const id of ids) {
      try {
        await deleteBuild(id);
      } catch {
        failed.push(builds.find((b) => b.id === id)?.name ?? id);
      }
    }
    setBulkDeleting(false);
    if (currentBuild && ids.includes(currentBuild.id) && !failed.includes(currentBuild.name)) {
      onBuildSelect(null);
    }
    await refreshBuilds();
    exitSelectMode();
    if (failed.length) alert(`Could not delete: ${failed.join(', ')}`);
  };

  return (
    <div className={`build-manager ${className}`}>
      <div className="build-manager__header">
        <h3 className="build-manager__title">Builds</h3>
        <div className="build-manager__header-actions">
          <Button variant="secondary" size="small" onClick={() => handleExport(sortedBuilds)} disabled={!builds.length}>
            <Download size={14} /> Export all
          </Button>
          <Button variant="secondary" size="small" onClick={() => setIsImportOpen(true)} title="Import builds (e.g. from ChatGPT)">
            <Upload size={14} /> Import
          </Button>
        </div>
      </div>

      <BuildImportDialog
        isOpen={isImportOpen}
        existingBuilds={builds}
        onClose={() => setIsImportOpen(false)}
        onImported={handleImported}
      />

      {/* Build form */}
      <div className="build-manager__form">
        {currentBuild && (
          <div className="build-manager__status">
            {currentBuild.name ? `Editing: ${currentBuild.name}` : 'Unsaved build'}
          </div>
        )}
        {!currentBuild && currentBoardUnits.length > 0 && (
          <div className="build-manager__status build-manager__status--unsaved">
            Unsaved configuration ({currentBoardUnits.length} units)
          </div>
        )}
        <div className="build-manager__form-group">
          <label htmlFor="build-name">Name:</label>
          <input
            id="build-name"
            type="text"
            value={buildName}
            onChange={(e) => setBuildName(e.target.value)}
            placeholder={currentBuild ? "Enter build name..." : "Enter name for new build..."}
            className="build-manager__input"
          />
        </div>

        <div className="build-manager__form-group">
          <label htmlFor="build-description">Description:</label>
          <textarea
            id="build-description"
            value={buildDescription}
            onChange={(e) => setBuildDescription(e.target.value)}
            placeholder="Optional description..."
            className="build-manager__textarea"
            rows={2}
          />
        </div>

        <details className="build-manager__guide" open={Object.values(guideToBuildFields(guide)).some(Boolean)}>
          <summary>Build guide</summary>
          <div className="build-manager__guide-grid">
            <label>
              Tier
              <select value={guide.tier} onChange={(e) => updateGuide('tier', e.target.value as BuildTier | '')} className="build-manager__input">
                <option value="">-</option>
                {BUILD_TIERS.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label>
              Difficulty
              <select value={guide.difficulty} onChange={(e) => updateGuide('difficulty', e.target.value as BuildDifficulty | '')} className="build-manager__input">
                <option value="">-</option>
                {BUILD_DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label>
              Playstyle
              <select value={guide.playstyle} onChange={(e) => updateGuide('playstyle', e.target.value as BuildPlaystyle | '')} className="build-manager__input">
                <option value="">-</option>
                {BUILD_PLAYSTYLES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label>
              Underlord
              <select value={guide.underlord} onChange={(e) => updateGuide('underlord', e.target.value)} className="build-manager__input">
                <option value="">-</option>
                {UNDERLORDS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </label>
          </div>

          <div className="build-manager__form-group">
            <label htmlFor="build-items">Items (comma separated):</label>
            <input
              id="build-items"
              type="text"
              value={guide.items}
              onChange={(e) => updateGuide('items', e.target.value)}
              placeholder="Blink Dagger, Mekansm..."
              className="build-manager__input"
            />
          </div>

          <div className="build-manager__form-group">
            <label htmlFor="build-flexible">Flexible heroes (alternatives):</label>
            {guide.flexibleHeroes.length > 0 && (
              <div className="build-manager__chips">
                {guide.flexibleHeroes.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="build-manager__chip"
                    onClick={() => updateGuide('flexibleHeroes', guide.flexibleHeroes.filter((h) => h !== id))}
                    title="Remove"
                  >
                    {getHeroNameById(id, heroesData)} <X size={12} />
                  </button>
                ))}
              </div>
            )}
            <select
              id="build-flexible"
              value=""
              onChange={(e) => {
                const id = parseInt(e.target.value, 10);
                if (!Number.isNaN(id)) updateGuide('flexibleHeroes', [...guide.flexibleHeroes, id]);
              }}
              className="build-manager__input"
            >
              <option value="">Add alternative hero…</option>
              {heroOptions
                .filter((h) => !guide.flexibleHeroes.includes(h.id) && !currentBoardUnits.some((u) => u.unit_id === h.id))
                .map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </div>

          <label className="build-manager__radio-label">
            <input
              type="checkbox"
              checked={guide.featured}
              onChange={(e) => updateGuide('featured', e.target.checked)}
              className="build-manager__radio"
            />
            Pin: list first and open by default
          </label>
          <div className="build-manager__hint">Mark core heroes by clicking a hero on the board. Stars are the target star level.</div>
        </details>

        <div className="build-manager__actions">
          <button
            onClick={handleSaveBuild}
            className="build-manager__button build-manager__button--primary"
            disabled={currentBoardUnits.length === 0}
          >
            {currentBuild ? 'Save Changes' : 'Save Build'}
          </button>
          {currentBuild && (
            <button
              onClick={() => handleDeleteBuild(currentBuild.id)}
              className="build-manager__button build-manager__button--delete"
            >
              Delete Build
            </button>
          )}
        </div>
      </div>

      {/* Build list */}
      <div className="build-manager__list">
        <div className="build-manager__list-header">
          {selectMode ? (
            <>
              <label className="build-manager__select-all">
                <input
                  type="checkbox"
                  className="build-manager__select-box"
                  checked={allSelected}
                  onChange={() => setSelectedIds(allSelected ? new Set() : new Set(builds.map((b) => b.id)))}
                />
                {selectedIds.size} selected
              </label>
              <div className="build-manager__list-header-actions">
                <button type="button" className="build-manager__list-action"
                  onClick={() => handleExport(sortedBuilds.filter((build) => selectedIds.has(build.id)))}
                  disabled={selectedIds.size === 0 || bulkDeleting}>
                  <Download size={13} /> Export
                </button>
                <button
                  type="button"
                  className="build-manager__list-action build-manager__list-action--delete"
                  onClick={handleBulkDelete}
                  disabled={selectedIds.size === 0 || bulkDeleting}
                >
                  <Trash2 size={13} /> {bulkDeleting ? 'Deleting…' : 'Delete'}
                </button>
                <button type="button" className="build-manager__list-action" onClick={exitSelectMode} disabled={bulkDeleting}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <span>Saved Builds ({builds.length})</span>
              {builds.length > 0 && (
                <button
                  type="button"
                  className="build-manager__list-action"
                  onClick={() => setSelectMode(true)}
                  title="Select builds to export or delete"
                >
                  <ListChecks size={13} /> Select
                </button>
              )}
            </>
          )}
        </div>
        <div className="build-manager__list-content">
          {builds.length === 0 ? (
            <div className="build-manager__empty">
              No saved builds
            </div>
          ) : (
            sortedBuilds.map((build) => (
              <BuildListItem
                key={build.id}
                build={build}
                isActive={currentBuild?.id === build.id}
                heroesData={heroesData}
                onLoad={handleLoadBuild}
                onTogglePin={handleTogglePin}
                selectable={selectMode}
                selected={selectedIds.has(build.id)}
                onToggleSelect={toggleSelected}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
};

