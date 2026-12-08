import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Gem, Hammer, History, Users, Wand2 } from 'lucide-react';
import { Button, Spinner } from '@/components/ui';
import { apiService } from '@/services/api';
import { useSetupStatus } from '@/hooks/useSetupStatus';
import './SetupGuide.css';

type StepState = 'done' | 'todo' | 'active';

const StepMarker = ({ state, index }: { state: StepState; index: number }) => (
  <span className={`setup-guide__marker setup-guide__marker--${state}`} aria-hidden>
    {state === 'done' ? <Check size={16} strokeWidth={3} /> : index}
  </span>
);

export interface SetupGuideProps {
  className?: string;
}

/** First-run checklist shown while no match is active: helps the user get the game sending data. */
export const SetupGuide = ({ className = '' }: SetupGuideProps) => {
  const { status, error, setStatus, gameLink } = useSetupStatus();
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [justInstalled, setJustInstalled] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleInstall = async () => {
    setInstalling(true);
    setInstallError(null);
    try {
      setStatus(await apiService.installGsiConfig());
      setJustInstalled(true);
    } catch (e) {
      setInstallError(e instanceof Error ? e.message : 'Install failed');
    } finally {
      setInstalling(false);
    }
  };

  const handleCopy = async () => {
    if (!status) return;
    try {
      await navigator.clipboard.writeText(status.config_content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const serverOk = !!status && !error;
  const configOk = !!status?.config_installed;
  const receiving = gameLink === 'receiving';
  const showManual = !!status && !configOk && (!status.underlords_found || !!installError);

  return (
    <section className={`setup-guide ${className}`} aria-labelledby="setup-guide-title">
      <header className="setup-guide__header">
        <h2 id="setup-guide-title" className="setup-guide__title">
          {receiving ? 'Connected to Dota Underlords' : 'Get started in 3 steps'}
        </h2>
        <p className="setup-guide__subtitle">
          {receiving
            ? 'The game is sending data. Your live dashboard will appear as soon as a match begins.'
            : 'Live stats appear here automatically once you are in a match.'}
        </p>
      </header>

      <ol className="setup-guide__steps">
        <li className="setup-guide__step">
          <StepMarker state={serverOk ? 'done' : 'active'} index={1} />
          <div className="setup-guide__step-body">
            <div className="setup-guide__step-title">UnderWatch is running</div>
            {error ? (
              <div className="setup-guide__error">{error}</div>
            ) : (
              <div className="setup-guide__hint">
                {status ? 'Keep the UnderWatch window open while you play.' : 'Checking…'}
              </div>
            )}
          </div>
        </li>

        <li className="setup-guide__step">
          <StepMarker state={configOk ? 'done' : serverOk ? 'active' : 'todo'} index={2} />
          <div className="setup-guide__step-body">
            <div className="setup-guide__step-title">Connect the game to UnderWatch</div>
            {configOk && (
              <div className="setup-guide__hint">
                Game integration file installed.
                {justInstalled && <strong> If Underlords is already open, restart it once.</strong>}
              </div>
            )}
            {configOk && status?.underlords_found && !status.config_up_to_date && (
              <>
                <div className="setup-guide__hint">
                  An older game integration file was found. Update it to the latest version.
                </div>
                <Button variant="secondary" size="small" onClick={handleInstall} disabled={installing} className="setup-guide__action">
                  {installing ? <Spinner size="small" /> : <Wand2 size={14} />}
                  {installing ? 'Updating…' : 'Update game integration'}
                </Button>
              </>
            )}
            {!configOk && status?.underlords_found && (
              <>
                <div className="setup-guide__hint">
                  Found Dota Underlords at <code>{status.underlords_path}</code>
                </div>
                <Button variant="accent" onClick={handleInstall} disabled={installing} className="setup-guide__action">
                  {installing ? <Spinner size="small" /> : <Wand2 size={16} />}
                  {installing ? 'Setting up…' : 'Set up automatically'}
                </Button>
              </>
            )}
            {installError && <div className="setup-guide__error">{installError}</div>}
            {showManual && status && (
              <div className="setup-guide__manual">
                {!status.underlords_found && (
                  <div className="setup-guide__hint">
                    We couldn't find Dota Underlords automatically. Set it up manually:
                  </div>
                )}
                <ol className="setup-guide__manual-steps">
                  <li>
                    In Steam, right-click <b>Dota Underlords</b> → <b>Manage</b> → <b>Browse local files</b>.
                  </li>
                  <li>
                    Open <code>game\dac\cfg</code> and create a folder named <code>gamestate_integration</code>{' '}
                    (if it doesn't exist).
                  </li>
                  <li>
                    Inside it, create <code>{status.config_filename}</code> with this content:
                  </li>
                </ol>
                <pre className="setup-guide__code">{status.config_content}</pre>
                <Button variant="secondary" size="small" onClick={handleCopy}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Copied!' : 'Copy config'}
                </Button>
              </div>
            )}
          </div>
        </li>

        <li className="setup-guide__step">
          <StepMarker state={receiving ? 'done' : configOk ? 'active' : 'todo'} index={3} />
          <div className="setup-guide__step-body">
            <div className="setup-guide__step-title">Launch Dota Underlords and start a match</div>
            <div className="setup-guide__hint">
              {receiving ? (
                'Game detected - waiting for the match to start…'
              ) : configOk ? (
                <span className="setup-guide__waiting">
                  <Spinner size="small" /> Waiting for the game…
                </span>
              ) : (
                'Complete step 2 first.'
              )}
            </div>
            {configOk && !receiving && (
              <ul className="setup-guide__tips">
                <li>The game only reads the integration file at startup - fully close and reopen Underlords.</li>
                <li>Start a <b>new</b> match. A resumed (continued) bot match may not send any data.</li>
                <li>Run only one copy of UnderWatch, and make sure no other program uses port 3000.</li>
              </ul>
            )}
          </div>
        </li>
      </ol>

      <footer className="setup-guide__footer">
        <span className="setup-guide__footer-label">While you wait:</span>
        <Link to="/build-creator" className="setup-guide__link"><Hammer size={15} /> Plan a build</Link>
        <Link to="/heroes" className="setup-guide__link"><Users size={15} /> Browse heroes</Link>
        <Link to="/items" className="setup-guide__link"><Gem size={15} /> Browse items</Link>
        <Link to="/match-management" className="setup-guide__link"><History size={15} /> Past matches</Link>
      </footer>
    </section>
  );
};
