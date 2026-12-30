import { useState, useEffect, useRef, type ComponentType } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Sparkles,
  Trophy,
  ShoppingBag,
  LayoutGrid,
  Swords,
  ChartColumn,
  Hammer,
  History,
  Users,
  Gem,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Server,
  Gamepad2,
  type LucideProps,
} from 'lucide-react';
// Direct imports: the barrel would pull the whole UI kit into the startup bundle.
import { StatusIndicator } from '@/components/ui/StatusIndicator/StatusIndicator';
import { PhaseIcon } from '@/components/ui/PhaseIcon/PhaseIcon';
import { RoundStatus } from '@/components/ui/RoundStatus/RoundStatus';
import { useAppSelector } from '@/hooks/redux';
import { useSetupStatus, type GameLinkState } from '@/hooks/useSetupStatus';
import type { ConnectionStatus } from '@/types';
import { BrandLogo } from '../BrandLogo/BrandLogo';
import './NavigationBar.css';

interface NavLink {
  to: string;
  label: string;
  icon: ComponentType<LucideProps>;
  description?: string;
}

const NAV_SECTIONS: { title: string; links: NavLink[] }[] = [
  {
    title: 'Live match',
    links: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, description: 'Everything at a glance' },
      { to: '/ai-advisor', label: 'AI Advisor', icon: Sparkles, description: 'What to buy and build next' },
      { to: '/scoreboard', label: 'Scoreboard', icon: Trophy },
      { to: '/shop', label: 'Shop', icon: ShoppingBag },
      { to: '/player-boards', label: 'Player Boards', icon: LayoutGrid },
      { to: '/combat-results', label: 'Combat Results', icon: Swords },
      { to: '/hero-pool-stats', label: 'Hero Pool', icon: ChartColumn, description: 'Remaining heroes per synergy' },
    ],
  },
  {
    title: 'Tools',
    links: [
      { to: '/build-creator', label: 'Build Creator', icon: Hammer },
      { to: '/match-management', label: 'Match History', icon: History },
    ],
  },
  {
    title: 'Library',
    links: [
      { to: '/heroes', label: 'Heroes', icon: Users },
      { to: '/items', label: 'Items', icon: Gem },
    ],
  },
];

const SERVER_TEXT: Record<ConnectionStatus, string> = {
  connected: 'Online',
  connecting: 'Connecting…',
  disconnected: 'Offline',
  error: 'Error',
};

const GAME_LINK_TEXT: Record<GameLinkState, { label: string; hint: string; indicator: ConnectionStatus }> = {
  unknown: { label: 'Checking…', hint: 'Checking game connection', indicator: 'connecting' },
  'not-configured': {
    label: 'Setup needed',
    hint: 'The game is not configured yet - open the Dashboard for setup steps',
    indicator: 'error',
  },
  waiting: { label: 'Waiting', hint: 'Start Dota Underlords to see live data', indicator: 'connecting' },
  receiving: { label: 'Connected', hint: 'Receiving live data from Dota Underlords', indicator: 'connected' },
};

export interface NavigationBarProps {
  className?: string;
  onSettingsClick?: () => void;
}

export const NavigationBar = ({ className = '', onSettingsClick }: NavigationBarProps) => {
  const location = useLocation();
  const { status } = useAppSelector((state) => state.connection);
  const currentRound = useAppSelector((state) => state.match.currentRound);
  const currentMatch = useAppSelector((state) => state.match.currentMatch);
  const { gameLink } = useSetupStatus();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('navCollapsed') === 'true');

  const linksRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    localStorage.setItem('navCollapsed', collapsed.toString());
  }, [collapsed]);

  // On phones the links scroll horizontally; keep the current page visible.
  useEffect(() => {
    const links = linksRef.current;
    if (!links || links.scrollWidth <= links.clientWidth) return;
    links.querySelector('[aria-current="page"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [location.pathname]);

  const isActive = (path: string) =>
    location.pathname === path ||
    location.pathname.startsWith(path + '/') ||
    (path === '/player-boards' && location.pathname.startsWith('/player-board/'));

  const game = GAME_LINK_TEXT[gameLink];
  const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <nav
      className={`navigation-bar ${collapsed ? 'navigation-bar--collapsed' : ''} ${className}`}
      aria-label="Main navigation"
    >
      <div className="navigation-bar__header">
        <Link to="/dashboard" className="navigation-bar__brand" title="UnderWatch">
          <BrandLogo size={30} />
          {!collapsed && (
            <span className="navigation-bar__brand-text">
              <span className="navigation-bar__brand-name">UnderWatch</span>
              <span className="navigation-bar__brand-tag">Underlords</span>
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="navigation-bar__toggle"
          aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          title={collapsed ? 'Expand' : 'Collapse'}
        >
          <CollapseIcon size={18} />
        </button>
      </div>

      <div className="navigation-bar__links" ref={linksRef}>
        {NAV_SECTIONS.map((section) => (
          <div key={section.title} className="navigation-bar__section">
            {!collapsed && <div className="navigation-bar__section-title">{section.title}</div>}
            {section.links.map((link) => {
              const Icon = link.icon;
              const active = isActive(link.to);
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`navigation-bar__link ${active ? 'navigation-bar__link--active' : ''}`}
                  title={link.description ? `${link.label} - ${link.description}` : link.label}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon className="navigation-bar__link-icon" size={18} strokeWidth={active ? 2.25 : 1.75} />
                  {!collapsed && <span className="navigation-bar__link-label">{link.label}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </div>

      <div className="navigation-bar__footer">
        {currentRound && currentMatch && (
          <div className="navigation-bar__round-info">
            {collapsed ? (
              <div className="navigation-bar__round-condensed" aria-label={`Round ${currentRound.round_number}`}>
                <strong>{currentRound.round_number}</strong>
                <PhaseIcon phase={currentRound.round_phase} size="small" />
              </div>
            ) : (
              <RoundStatus roundNumber={currentRound.round_number} roundPhase={currentRound.round_phase} />
            )}
          </div>
        )}

        <div className="navigation-bar__status-group">
          <div className="navigation-bar__status" title={`UnderWatch server: ${SERVER_TEXT[status] ?? status}`}>
            <Server size={15} className="navigation-bar__status-icon" />
            {!collapsed && <span className="navigation-bar__status-label">Server</span>}
            {!collapsed && <span className="navigation-bar__status-value">{SERVER_TEXT[status] ?? status}</span>}
            <StatusIndicator status={status} />
          </div>
          <div className="navigation-bar__status" title={game.hint}>
            <Gamepad2 size={15} className="navigation-bar__status-icon" />
            {!collapsed && <span className="navigation-bar__status-label">Game</span>}
            {!collapsed && <span className="navigation-bar__status-value">{game.label}</span>}
            <StatusIndicator status={game.indicator} />
          </div>
        </div>

        <button
          type="button"
          onClick={onSettingsClick}
          className="navigation-bar__link navigation-bar__settings-btn"
          aria-label="Open settings"
          title="Settings"
        >
          <Settings className="navigation-bar__link-icon" size={18} strokeWidth={1.75} />
          {!collapsed && <span className="navigation-bar__link-label">Settings</span>}
        </button>
      </div>
    </nav>
  );
};
