import { lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Provider } from 'react-redux';
import { store } from './store/store';
import { websocketService } from './services/websocket';
import { HeroesDataProvider } from './contexts/HeroesDataContext';
import { AppLayout } from './components/layout/AppLayout/AppLayout';

const loaders = {
  dashboard: () => import('./pages/Dashboard'),
  matchManagement: () => import('./pages/MatchManagement'),
  scoreboard: () => import('./pages/ScoreboardPage'),
  shop: () => import('./pages/ShopPage'),
  playerBoards: () => import('./pages/PlayerBoardsPage'),
  playerBoard: () => import('./pages/PlayerBoardPage'),
  combatResults: () => import('./pages/CombatResultsPage'),
  heroPool: () => import('./features/hero-pool-stats'),
  buildCreator: () => import('./pages/BuildCreatorPage'),
  heroes: () => import('./features/heroes'),
  items: () => import('./features/items'),
  itemDetail: () => import('./features/items/components/ItemDetail'),
  aiAdvisor: () => import('./features/ai-advisor'),
};

const Dashboard = lazy(() => loaders.dashboard().then(({ Dashboard }) => ({ default: Dashboard })));
const MatchManagement = lazy(() => loaders.matchManagement().then(({ MatchManagement }) => ({ default: MatchManagement })));
const ScoreboardPage = lazy(() => loaders.scoreboard().then(({ ScoreboardPage }) => ({ default: ScoreboardPage })));
const ShopPage = lazy(() => loaders.shop().then(({ ShopPage }) => ({ default: ShopPage })));
const PlayerBoardsPage = lazy(() => loaders.playerBoards().then(({ PlayerBoardsPage }) => ({ default: PlayerBoardsPage })));
const PlayerBoardPage = lazy(() => loaders.playerBoard().then(({ PlayerBoardPage }) => ({ default: PlayerBoardPage })));
const CombatResultsPage = lazy(() => loaders.combatResults().then(({ CombatResultsPage }) => ({ default: CombatResultsPage })));
const HeroPoolStatsPage = lazy(() => loaders.heroPool().then(({ HeroPoolStatsPage }) => ({ default: HeroPoolStatsPage })));
const BuildCreatorPage = lazy(() => loaders.buildCreator().then(({ BuildCreatorPage }) => ({ default: BuildCreatorPage })));
const HeroesPage = lazy(() => loaders.heroes().then(({ HeroesPage }) => ({ default: HeroesPage })));
const HeroDetailPage = lazy(() => loaders.heroes().then(({ HeroDetailPage }) => ({ default: HeroDetailPage })));
const ItemsPage = lazy(() => loaders.items().then(({ ItemsPage }) => ({ default: ItemsPage })));
const ItemDetailPage = lazy(() => loaders.itemDetail().then(({ ItemDetailPage }) => ({ default: ItemDetailPage })));
const AiAdvisorPage = lazy(() => loaders.aiAdvisor().then(({ AiAdvisorPage }) => ({ default: AiAdvisorPage })));

/** Fetch the other pages' code once the first one is up, so navigating is instant. */
function usePreloadPages() {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const load of Object.values(loaders)) void load().catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);
}

function AppContent() {
  usePreloadPages();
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
      <Routes>
        <Route element={<AppLayout />}>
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
        </Route>
      </Routes>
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

