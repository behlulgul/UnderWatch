import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ClipboardCopy, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { useHeroesDataContext } from '@/contexts/HeroesDataContext';
import { generateBuildId, saveBuild } from '@/services/buildStorage';
import { getHeroNameById } from '@/utils/heroHelpers';
import type { Build } from '@/types';
import { buildChatGptPrompt, parseBuildImport, planBuildImport, type ImportOptions } from '../../utils/buildImport';
import { useAbilitiesData } from '@/features/heroes/hooks/useAbilitiesData';
import { getAbilityDescription } from '@/components/ui/AbilityDisplay/utils';
import { enabledAbilities, getUnderlords, underlordAbilitySummary } from '@/features/ai-advisor/engine/underlords';
import { buildHeroProfiles } from '@/features/ai-advisor/engine/profiles';
import { allianceStatuses } from '@/features/ai-advisor/engine/alliances';
import './BuildImportDialog.css';

export interface BuildImportDialogProps {
  isOpen: boolean;
  /** Saved builds; imported builds with the same name update these instead of creating duplicates. */
  existingBuilds: Build[];
  onClose: () => void;
  /** Called with the saved builds after a successful import. */
  onImported: (builds: Build[]) => void;
}

export const BuildImportDialog = ({ isOpen, existingBuilds, onClose, onImported }: BuildImportDialogProps) => {
  const { heroesData } = useHeroesDataContext();
  const { abilitiesData, abilityDescriptions } = useAbilitiesData();
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const underlords = useMemo(
    () => getUnderlords(abilitiesData as unknown as Parameters<typeof getUnderlords>[0], (key) => getAbilityDescription(key, abilityDescriptions)),
    [abilitiesData, abilityDescriptions]
  );
  const importOptions = useMemo<ImportOptions>(
    () => ({
      underlordAbilities: underlords.map((u) => ({
        name: u.name,
        enabled: enabledAbilities(u).filter((a) => !a.key.endsWith('_passive')).map((a) => a.name),
        disabled: u.abilities.filter((a) => a.disabled).map((a) => a.name),
      })),
    }),
    [underlords]
  );
  const profiles = useMemo(() => buildHeroProfiles(heroesData), [heroesData]);
  const result = useMemo(
    () => (text.trim() ? parseBuildImport(text, heroesData, generateBuildId, importOptions) : null),
    [text, heroesData, importOptions]
  );
  const plan = useMemo(
    () => (result ? planBuildImport(result.builds, existingBuilds) : []),
    [result, existingBuilds]
  );

  if (!isOpen) return null;

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(buildChatGptPrompt(heroesData, underlords.length ? underlordAbilitySummary(underlords) : undefined));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleImport = async () => {
    if (plan.length === 0) return;
    setImporting(true);
    setImportError(null);
    const saved: Build[] = [];
    try {
      for (const { build } of plan) {
        await saveBuild(build);
        saved.push(build);
      }
      setText('');
      onImported(saved);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Import failed');
      if (saved.length > 0) onImported(saved);
    } finally {
      setImporting(false);
    }
  };

  const buildCount = plan.length;
  const updateCount = plan.filter((p) => p.replaces).length;
  const importLabel =
    updateCount === buildCount
      ? `Update ${buildCount} build${buildCount > 1 ? 's' : ''}`
      : `Import ${buildCount} build${buildCount > 1 ? 's' : ''}${updateCount ? ` (${updateCount} updated)` : ''}`;

  return createPortal(
    <div className="build-import__overlay" onClick={onClose}>
      <div
        className="build-import"
        role="dialog"
        aria-modal="true"
        aria-labelledby="build-import-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="build-import__header">
          <h2 id="build-import-title" className="build-import__title">Import builds</h2>
          <Button variant="ghost" size="small" onClick={onClose} aria-label="Close">
            <X size={16} />
          </Button>
        </header>

        <ol className="build-import__steps">
          <li>
            Copy the prompt and paste it into ChatGPT (it includes the current hero list and the format).
            <Button variant="secondary" size="small" onClick={handleCopyPrompt} className="build-import__copy">
              {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
              {copied ? 'Copied!' : 'Copy ChatGPT prompt'}
            </Button>
          </li>
          <li>Paste ChatGPT's whole answer or select an exported JSON file below.</li>
        </ol>

        <label className="build-import__file">
          Import JSON file:{' '}
          <input type="file" accept=".json,application/json" onChange={async (event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file) return;
            try {
              setText(await file.text());
              setImportError(null);
            } catch (error) {
              console.error('Failed to read build file:', error);
              setImportError('Could not read the selected JSON file.');
            }
          }} />
        </label>

        <textarea
          className="build-import__textarea"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'{\n  "builds": [\n    { "name": "...", "heroes": [ { "hero": "Tusk", "stars": 2, "row": 1, "col": 4 } ] }\n  ]\n}'}
          spellCheck={false}
          autoFocus
        />

        {result && (
          <div className="build-import__preview">
            {result.errors.map((err) => (
              <div key={err} className="build-import__error">{err}</div>
            ))}
            {plan.map(({ build, warnings, replaces }) => (
              <div key={build.id} className="build-import__build">
                <div className="build-import__build-header">
                  <strong>
                    {build.name}
                    {replaces && <span className="build-import__badge">Updates existing</span>}
                  </strong>
                  <span>{build.units.length} heroes</span>
                </div>
                <div className="build-import__heroes">
                  {build.units
                    .map((u) => `${getHeroNameById(u.unit_id, heroesData)} ${'★'.repeat(u.rank)}${u.core ? ' (core)' : ''}`)
                    .join(' · ')}
                </div>
                {(build.tier || build.difficulty || build.playstyle || build.underlord) && (
                  <div className="build-import__meta">
                    {[build.tier && `Tier ${build.tier}`, build.difficulty, build.playstyle, build.underlord && `Underlord: ${build.underlord}${build.underlordPosition ? ` (row ${build.underlordPosition.row}, col ${build.underlordPosition.col})` : ''}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
                {build.items?.length ? <div className="build-import__meta">Items: {build.items.join(', ')}</div> : null}
                {build.flexibleHeroes?.length ? (
                  <div className="build-import__meta">
                    Flexible: {build.flexibleHeroes.map((id) => getHeroNameById(id, heroesData)).join(', ')}
                  </div>
                ) : null}
                <div className="build-import__meta">
                  Alliances (from game data):{' '}
                  {allianceStatuses(build.units.map((u) => u.unit_id), profiles)
                    .filter((a) => a.level > 0)
                    .map((a) => `${a.name} ${a.count}/${a.thresholds.join('/')}`)
                    .join(', ') || 'none active'}
                </div>
                {(build.underlordStyle || build.underlordAlternatives?.length) && (
                  <div className="build-import__meta">
                    Underlord advice (stored as unverified - re-scored live by the AI Advisor):{' '}
                    {[
                      build.underlordStyle && `${build.underlord}: ${build.underlordStyle}`,
                      ...(build.underlordAlternatives ?? []).map((a) => `alt ${a.name}${a.style ? `: ${a.style}` : ''}`),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
                {warnings.map((w) => (
                  <div key={w} className="build-import__warning">{w}</div>
                ))}
              </div>
            ))}
          </div>
        )}

        {importError && <div className="build-import__error" role="alert">{importError}</div>}

        <footer className="build-import__footer">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="accent" onClick={handleImport} disabled={buildCount === 0 || importing}>
            <Upload size={16} />
            {importing ? 'Importing…' : buildCount > 0 ? importLabel : 'Import'}
          </Button>
        </footer>
      </div>
    </div>,
    document.body
  );
};
