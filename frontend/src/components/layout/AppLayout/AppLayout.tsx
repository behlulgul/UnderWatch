import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { NavigationBar } from '@/components/shared/NavigationBar/NavigationBar';
import { ErrorBoundary } from '@/components/shared/ErrorBoundary/ErrorBoundary';
import './AppLayout.css';

const loadSettingsDrawer = () => import('@/features/settings');
const SettingsDrawer = lazy(() => loadSettingsDrawer().then(({ SettingsDrawer }) => ({ default: SettingsDrawer })));

/** Persistent shell: the navigation stays mounted while pages swap inside it. */
export const AppLayout = () => {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsRequested, setSettingsRequested] = useState(false);
  const { pathname } = useLocation();
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    contentRef.current?.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadSettingsDrawer().catch(() => undefined), 1500);
    return () => window.clearTimeout(timer);
  }, []);

  const handleSettingsClick = () => {
    setSettingsRequested(true);
    setIsSettingsOpen(true);
  };
  const closeSettings = useCallback(() => setIsSettingsOpen(false), []);

  return (
    <div className="app-layout">
      <NavigationBar onSettingsClick={handleSettingsClick} />
      <div className="app-layout__main">
        <div className="app-layout__content" ref={contentRef}>
          {/* Keyed by path so the error state resets on navigation. */}
          <ErrorBoundary key={pathname}>
            <Suspense fallback={<div className="app-layout__loading" role="status">Loading page…</div>}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </div>
      </div>
      {settingsRequested && (
        <Suspense fallback={null}>
          <SettingsDrawer isOpen={isSettingsOpen} onClose={closeSettings} />
        </Suspense>
      )}
    </div>
  );
};

