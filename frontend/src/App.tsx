import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Provider } from 'react-redux';
import { store } from './store/store';
import { websocketService } from './services/websocket';
import { HeroesDataProvider } from './contexts/HeroesDataContext';
import { ErrorBoundary } from './components/shared/ErrorBoundary/ErrorBoundary';
const Dashboard = lazy(() => import('./pages/Dashboard').then(({ Dashboard }) => ({ default: Dashboard })));
const MatchManagement = lazy(() => import('./pages/MatchManagement').then(({ MatchManagement }) => ({ default: MatchManagement })));
const ScoreboardPage = lazy(() => import('./pages/ScoreboardPage').then(({ ScoreboardPage }) => ({ default: ScoreboardPage })));
const ShopPage = lazy(() => import('./pages/ShopPage').then(({ ShopPage }) => ({ default: ShopPage })));
const PlayerBoardsPage = lazy(() => import('./pages/PlayerBoardsPage').then(({ PlayerBoardsPage }) => ({ default: PlayerBoardsPage })));
const PlayerBoardPage = lazy(() => import('./pages/PlayerBoardPage').then(({ PlayerBoardPage }) => ({ default: PlayerBoardPage })));
const CombatResultsPage = lazy(() => import('./pages/CombatResultsPage').then(({ CombatResultsPage }) => ({ default: CombatResultsPage })));
const HeroPoolStatsPage = lazy(() => import('./features/hero-pool-stats').then(({ HeroPoolStatsPage }) => ({ default: HeroPoolStatsPage })));
const BuildCreatorPage = lazy(() => import('./pages/BuildCreatorPage').then(({ BuildCreatorPage }) => ({ default: BuildCreatorPage })));
const HeroesPage = lazy(() => import('./features/heroes').then(({ HeroesPage }) => ({ default: HeroesPage })));
const HeroDetailPage = lazy(() => import('./features/heroes').then(({ HeroDetailPage }) => ({ default: HeroDetailPage })));
const ItemsPage = lazy(() => import('./features/items').then(({ ItemsPage }) => ({ default: ItemsPage })));
const ItemDetailPage = lazy(() => import('./features/items/components/ItemDetail').then(({ ItemDetailPage }) => ({ default: ItemDetailPage })));
const AiAdvisorPage = lazy(() => import('./features/ai-advisor').then(({ AiAdvisorPage }) => ({ default: AiAdvisorPage })));

/** Resets the error boundary whenever the user navigates to another page. */
function AppRoutes() {
  const location = useLocation();
  return (
    <ErrorBoundary key={location.pathname}>
      <Suspense fallback={<div role="status">Loading page…</div>}>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/match-management" element={<MatchManagement />} />
        <Route path="/scoreboard" element={<ScoreboardPage />} />
        <Route path="/shop" element={<ShopPage />} />
        <Route path="/player-boards" element={<PlayerBoardsPage />} />
        <Route path="/player-board/:accountId" element={<PlayerBoardPage />} />
        <Route path="/combat-results" element={<CombatResultsPage />} />
        <Route path="/hero-pool-stats" element={<HeroPoolStatsPage />} />
        <Route path="/build-creator" element={<BuildCreatorPage />} />
        <Route path="/heroes" element={<HeroesPage />} />
        <Route path="/heroes/:heroId" element={<HeroDetailPage />} />
        <Route path="/items" element={<ItemsPage />} />
        <Route path="/items/:itemId" element={<ItemDetailPage />} />
        <Route path="/ai-advisor" element={<AiAdvisorPage />} />
      </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

function AppContent() {
  useEffect(() => {
    // Let StrictMode's development-only mount cleanup run before opening a socket.
    const timer = window.setTimeout(() => websocketService.initialize(store), 0);
    return () => {
      window.clearTimeout(timer);
      websocketService.disconnect();
    };
  }, []);

  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

function App() {
  return (
    <Provider store={store}>
      <HeroesDataProvider>
        <AppContent />
      </HeroesDataProvider>
    </Provider>
  );
}

export default App;

