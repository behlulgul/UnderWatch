import { configureStore } from '@reduxjs/toolkit';
import matchReducer from './matchSlice';
import connectionReducer from './connectionSlice';
import matchesReducer from './matchesSlice';
import boardReducer from './boardSlice';
import settingsReducer from './settingsSlice';
import changesReducer from './changesSlice';

export const store = configureStore({
  reducer: {
    match: matchReducer,
    connection: connectionReducer,
    matches: matchesReducer,
    board: boardReducer,
    settings: settingsReducer,
    changes: changesReducer,
  },
});

// Persist settings to localStorage, only when they change (match updates arrive several times a second)
let persistedSettings = store.getState().settings;
store.subscribe(() => {
  const { settings } = store.getState();
  if (settings === persistedSettings) return;
  persistedSettings = settings;
  try {
    localStorage.setItem('appSettings', JSON.stringify(settings));
  } catch (error) {
    console.error('Failed to persist settings:', error);
  }
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

