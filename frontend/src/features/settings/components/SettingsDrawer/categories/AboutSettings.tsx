import { SettingsSection } from '../../SettingsSection/SettingsSection';
import { SettingsGroup } from '../../SettingsGroup/SettingsGroup';
import { BookOpen, Bug, ExternalLink, FolderGit2 } from 'lucide-react';
import { BrandLogo } from '@/components/shared/BrandLogo/BrandLogo';
import { useEffect, useState } from 'react';

const REPO_URL = 'https://github.com/behlulgul/UnderWatch';

type UpdateStatus = {
  state: 'checking' | 'unavailable' | 'current' | 'available' | 'declined' | 'downloading' | 'installer_started' | 'error';
  current_version: string;
  latest_version?: string;
  message?: string;
};

export const AboutSettings = () => {
  const [update, setUpdate] = useState<UpdateStatus | null>(null);
  const [updateError, setUpdateError] = useState(false);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const response = await fetch('/api/update');
        if (!response.ok) throw new Error('Update status unavailable');
        const status: UpdateStatus = await response.json();
        if (active) {
          setUpdate(status);
          setUpdateError(false);
        }
      } catch {
        if (active) setUpdateError(true);
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const updateMessage = updateError ? 'Could not load update status.' : ({
    checking: 'Checking for updates...',
    unavailable: 'Automatic updates are available in the packaged Windows app.',
    current: 'You are up to date.',
    available: `Version ${update?.latest_version} is available. Use the update confirmation in the UnderWatch window to install it.`,
    declined: `Version ${update?.latest_version} is available. Restart UnderWatch to see the update confirmation again.`,
    downloading: `Downloading ${update?.latest_version}...`,
    installer_started: 'The installer has started. Follow its instructions to finish updating.',
    error: `Update check failed: ${update?.message ?? 'Unknown error'}`,
  }[update?.state ?? 'checking']);

  return (
    <div className="settings-category">
      <div className="settings-category__header">
        <h2 className="settings-category__title">About</h2>
        <p className="settings-category__description">
          Information about the application
        </p>
      </div>

      {/* App Information */}
      <SettingsSection 
        title="Application" 
        defaultOpen={true}
        collapsible={false}
      >
        <SettingsGroup variant="card">
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            padding: '8px'
          }}>
            <div style={{ textAlign: 'center', padding: '20px 0', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <BrandLogo size={64} />
              <h3 style={{
                color: 'var(--text-color)',
                fontSize: '28px',
                fontWeight: 700,
                margin: '12px 0 4px 0'
              }}>
                UnderWatch
              </h3>
              <p style={{
                color: 'var(--text-secondary, #b9bbbe)',
                fontSize: '16px',
                margin: 0
              }}>
                Version {update?.current_version ?? '...'}
              </p>
              <p role="status" style={{ color: 'var(--text-secondary, #b9bbbe)', fontSize: '14px' }}>
                {updateMessage}{' '}
                <a href={`${REPO_URL}/releases/latest`} target="_blank" rel="noopener noreferrer">Releases</a>
              </p>
            </div>

            <div style={{
              padding: '16px',
              background: 'var(--primary-color)',
              borderRadius: '6px',
              border: '1px solid var(--border-color)'
            }}>
              <p style={{
                color: 'var(--text-color)',
                fontSize: '14px',
                lineHeight: '1.6',
                margin: 0
              }}>
                UnderWatch is a real-time companion for Dota Underlords. It reads the game's Game State Integration (GSI) feed to show a live scoreboard, shop odds, AI build advice and your match history.
              </p>
            </div>

            {/* Features */}
            <div>
              <h4 style={{
                color: 'var(--text-color)',
                fontSize: '16px',
                fontWeight: 600,
                margin: '0 0 12px 0'
              }}>
                Features:
              </h4>
              <ul style={{
                color: 'var(--text-secondary, #b9bbbe)',
                fontSize: '14px',
                lineHeight: '1.8',
                margin: 0,
                paddingLeft: '20px'
              }}>
                <li>One-click setup: finds the game and connects it automatically</li>
                <li>Real-time match tracking via GSI</li>
                <li>AI Advisor for what to buy and build next</li>
                <li>Interactive scoreboard with customizable columns</li>
                <li>Match history and detailed statistics</li>
                <li>Highly customizable appearance settings</li>
                <li>Modern, responsive UI with atomic design principles</li>
              </ul>
            </div>
          </div>
        </SettingsGroup>
      </SettingsSection>

      {/* Links & Resources */}
      <SettingsSection 
        title="Links & Resources" 
        defaultOpen={true}
        collapsible={false}
      >
        <SettingsGroup variant="card">
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px 16px',
                background: 'var(--primary-color)',
                border: '2px solid var(--border-color)',
                borderRadius: '6px',
                color: 'var(--text-color)',
                textDecoration: 'none',
                fontSize: '14px',
                fontWeight: 500,
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--brand)';
                e.currentTarget.style.background = 'rgba(242, 181, 68, 0.1)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-color)';
                e.currentTarget.style.background = 'var(--primary-color)';
              }}
            >
              <FolderGit2 size={20} color="var(--brand)" />
              <span style={{ flex: 1 }}>GitHub Repository</span>
              <ExternalLink size={16} color="var(--text-muted)" />
            </a>

            <a
              href={`${REPO_URL}/issues`}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px 16px',
                background: 'var(--primary-color)',
                border: '2px solid var(--border-color)',
                borderRadius: '6px',
                color: 'var(--text-color)',
                textDecoration: 'none',
                fontSize: '14px',
                fontWeight: 500,
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--brand)';
                e.currentTarget.style.background = 'rgba(242, 181, 68, 0.1)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-color)';
                e.currentTarget.style.background = 'var(--primary-color)';
              }}
            >
              <Bug size={20} color="var(--brand)" />
              <span style={{ flex: 1 }}>Report an Issue</span>
              <ExternalLink size={16} color="var(--text-muted)" />
            </a>

            <a
              href={`${REPO_URL}#readme`}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px 16px',
                background: 'var(--primary-color)',
                border: '2px solid var(--border-color)',
                borderRadius: '6px',
                color: 'var(--text-color)',
                textDecoration: 'none',
                fontSize: '14px',
                fontWeight: 500,
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--brand)';
                e.currentTarget.style.background = 'rgba(242, 181, 68, 0.1)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-color)';
                e.currentTarget.style.background = 'var(--primary-color)';
              }}
            >
              <BookOpen size={20} color="var(--brand)" />
              <span style={{ flex: 1 }}>Documentation</span>
              <ExternalLink size={16} color="var(--text-muted)" />
            </a>
          </div>
        </SettingsGroup>
      </SettingsSection>

      {/* Technical Info */}
      <SettingsSection 
        title="Technical Information" 
        defaultOpen={false}
      >
        <SettingsGroup variant="card">
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            fontSize: '13px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary, #b9bbbe)' }}>Frontend:</span>
              <span style={{ color: 'var(--text-color)', fontWeight: 500 }}>React + TypeScript</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary, #b9bbbe)' }}>Backend:</span>
              <span style={{ color: 'var(--text-color)', fontWeight: 500 }}>Python (Flask)</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary, #b9bbbe)' }}>Database:</span>
              <span style={{ color: 'var(--text-color)', fontWeight: 500 }}>SQLite</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary, #b9bbbe)' }}>Real-time:</span>
              <span style={{ color: 'var(--text-color)', fontWeight: 500 }}>WebSocket</span>
            </div>
            <div style={{ 
              marginTop: '8px', 
              paddingTop: '12px', 
              borderTop: '1px solid var(--border-color)' 
            }}>
              <span style={{ color: 'var(--text-secondary, #b9bbbe)' }}>Settings Location:</span>
              <code style={{
                display: 'block',
                marginTop: '4px',
                padding: '8px',
                background: 'var(--primary-color)',
                borderRadius: '4px',
                color: 'var(--text-color)',
                fontSize: '12px',
                fontFamily: 'var(--font-mono)',
                wordBreak: 'break-all'
              }}>
                localStorage.getItem('appSettings')
              </code>
            </div>
          </div>
        </SettingsGroup>
      </SettingsSection>
    </div>
  );
};

