# Development Setup Guide

## Quick Start

### Option 1: Run Both Servers Manually

**Terminal 1 - Backend:**
```bash
python -m backend.app
```

**Terminal 2 - Frontend:**
```bash
cd frontend
npm run dev
```

Then open http://localhost:5173 in your browser.

### Option 2: Production Mode

Build and run from a single server:

```bash
cd frontend
npm run build
cd ..
set PRODUCTION=true  # On Windows CMD
# OR
$env:PRODUCTION="true"  # On Windows PowerShell
# OR  
export PRODUCTION=true  # On Linux/Mac

python -m backend.app
```

Then open http://localhost:3000 in your browser.

### Option 3: One-Click Launcher / Exe

`python launcher.py` does the production run for you (installs the game's GSI config, opens the browser).
Double-click `build_exe.bat` to package it as `release\UnderWatch.exe`.

## First Time Setup

1. Install Python dependencies:
```bash
pip install -r requirements.txt
```

2. Install frontend dependencies:
```bash
cd frontend
npm install
```

## Troubleshooting

### CORS Errors in Development
Make sure the Flask server is running on port 3000 and the React dev server is running on port 5173. The Vite config includes a proxy that forwards requests to Flask.

### Build Errors
If you get TypeScript errors, make sure all dependencies are installed:
```bash
cd frontend
npm install
```

### WebSocket Connection Issues
- Check that Flask-SocketIO is installed: `pip install flask-socketio`
- Verify the backend is running on port 3000
- Check browser console for connection errors


---

## Technical Reference

### Tech Stack

#### Backend
- Python 3.x
- Flask 3.1.2 + Flask-SocketIO 5.5.1
- Flask-CORS 6.0.1
- SQLite database

#### Frontend
- React 19.2.0
- TypeScript 5.9.3
- Redux Toolkit 2.9.1 (state management)
- React Router DOM 7.9.4 (navigation)
- Socket.IO Client 4.8.1 (WebSocket)
- Vite 7.1.7 (build tool)
- Lucide icons, Inter / Rajdhani / JetBrains Mono fonts (bundled via Fontsource, works offline)
- Design tokens (colors, radii, shadows, fonts) in `frontend/src/styles/globals.css`

### Project Structure

```
UnderWatch/
├── backend/                    # Python backend
│   ├── __init__.py
│   ├── app.py                  # Main application entry point
│   ├── config.py               # Configuration and Flask setup
│   ├── database.py             # Database management and queries
│   ├── game_state.py           # Game state management, match lifecycle, combat tracking
│   ├── gsi_handler.py          # GSI data processing, validation, and DB writer thread
│   ├── change_detector.py      # Change detection system
│   ├── routes.py               # API routes, build endpoints, and WebSocket handlers
│   ├── gsi_setup.py            # Finds Underlords via Steam and installs the GSI config
│   ├── paths.py                # Resource/data paths (source vs packaged exe)
│   └── utils.py                # Utility functions
├── launcher.py                 # One-click launcher (exe entry point)
├── build_exe.ps1 / .bat        # Builds release\UnderWatch.exe
├── assets/                     # Logo (logo.svg, logo-banner.svg, logo.png, logo.ico for the exe)
├── frontend/                   # React frontend
│   ├── src/
│   │   ├── components/         # Shared React components
│   │   │   ├── ui/             # Reusable UI components (Button, Badge, Icon, HealthDisplay,
│   │   │   │                   #   HeroPortrait, AbilityDisplay, ItemDisplay, SynergyDisplay, etc.)
│   │   │   ├── shared/         # Shared app components (NavigationBar, ConnectionStatusBar, etc.)
│   │   │   ├── layout/         # Layout templates (AppLayout, MainContentTemplate, SidebarLayoutTemplate)
│   │   │   ├── charts/         # Chart components (SynergyPoolBarChart)
│   │   │   └── widgets/        # Widget base component (resize, drag, persistence)
│   │   ├── features/           # Feature-based modules (self-contained)
│   │   │   ├── scoreboard/     # Scoreboard feature (table, settings, synergy toolbar)
│   │   │   ├── player-board/   # Player board feature (roster grid, bench grid, unit positions)
│   │   │   ├── all-player-boards/ # All player boards overview
│   │   │   ├── unit-changes/   # Unit changes tracking and display
│   │   │   ├── match-management/ # Match history list, detail panel, replay
│   │   │   ├── shop/           # Shop display feature
│   │   │   ├── combat-results/ # Combat results tracking and display
│   │   │   ├── hero-pool-stats/ # Hero pool statistics by synergy
│   │   │   ├── build-creator/  # Build creator with board editor and synergy calculations
│   │   │   ├── heroes/         # Heroes browser (catalog, filters, detail pages, abilities)
│   │   │   ├── items/          # Items browser (catalog, filters, detail pages)
│   │   │   └── settings/       # Settings drawer and configuration
│   │   ├── pages/              # Page components (route wrappers)
│   │   │   ├── Dashboard.tsx
│   │   │   ├── MatchManagement.tsx
│   │   │   ├── ScoreboardPage.tsx
│   │   │   ├── ShopPage.tsx
│   │   │   ├── PlayerBoardsPage.tsx
│   │   │   ├── PlayerBoardPage.tsx
│   │   │   ├── CombatResultsPage.tsx
│   │   │   └── BuildCreatorPage.tsx
│   │   ├── store/              # Redux store
│   │   │   ├── store.ts        # Store configuration
│   │   │   ├── matchSlice.ts   # Active match state (players, round info, combat history)
│   │   │   ├── boardSlice.ts   # Board data state
│   │   │   ├── changesSlice.ts # Change tracking state
│   │   │   ├── connectionSlice.ts # WebSocket connection status
│   │   │   ├── matchesSlice.ts # Saved matches list
│   │   │   └── settingsSlice.ts   # Settings state (persisted to localStorage)
│   │   ├── services/           # API & WebSocket services
│   │   │   ├── api.ts          # REST API client
│   │   │   └── websocket.ts    # WebSocket client with Redux integration
│   │   ├── contexts/           # React contexts
│   │   │   └── HeroesDataContext.tsx  # Global hero data provider
│   │   ├── hooks/              # Custom hooks
│   │   │   ├── redux.ts        # Typed Redux hooks
│   │   │   ├── useSettings.ts
│   │   │   ├── usePlayerChanges.ts
│   │   │   └── ...
│   │   ├── types/              # TypeScript types
│   │   │   └── index.ts        # Type definitions
│   │   ├── styles/             # Global CSS files
│   │   ├── utils/              # Utility functions (heroHelpers, itemHelpers, buildHelpers, etc.)
│   │   ├── App.tsx             # Main App component with routing
│   │   └── main.tsx            # Entry point
│   ├── public/                 # Static assets and game data
│   │   ├── icons/              # Hero, item, and UI icons (hero_portraits/ from the Dota Underlords Fandom wiki)
│   │   ├── underlords_heroes.json    # Hero data
│   │   ├── items.json                # Item data
│   │   ├── synergy_keyword_mappings.json  # Synergy mappings
│   │   ├── dac_botnames.json         # Bot name data
│   │   └── localization/             # Localization files
│   │       ├── abilities.json
│   │       ├── dac_abilities_english.json
│   │       └── items_english.json
│   ├── dist/                   # Production build output
│   ├── package.json
│   ├── vite.config.ts          # Vite configuration with proxy settings
│   └── tsconfig.json           # TypeScript configuration
├── documentation/              # Project documentation
│   ├── markdowns/              # Documentation markdown files
│   └── dataflow/               # Data flow diagrams
├── dev_log_img/                # Development log screenshots
├── requirements.txt            # Python dependencies
├── README.md                   # This file
└── underwatch.db               # SQLite database (match history and builds)
```

### API Endpoints

#### GSI
- `POST /upload` - GSI data endpoint (receives game data from Dota Underlords)

#### System
- `GET /api/status` - System status and active match information
- `GET /api/health` - Health check with database and queue status

#### Setup
- `GET /api/setup/status` - Underlords install/GSI config detection and whether game data has been received
- `POST /api/setup/install-gsi` - Write the GSI config into the Underlords install folder

#### Matches
- `GET /api/matches` - List all matches
- `GET /api/matches/<match_id>/changes` - Get changes for a match (supports query params: `account_id`, `limit`, `round_number`, `round_phase`)
- `GET /api/matches/<match_id>/combats` - Get combat history for an active match
- `DELETE /api/matches/<match_id>` - Delete a match
- `POST /api/abandon_match` - Abandon current active match

#### Builds
- `GET /api/builds` - List all saved builds
- `GET /api/builds/<build_id>` - Get a specific build
- `POST /api/builds` - Create a new build
- `PUT /api/builds/<build_id>` - Update an existing build
- `DELETE /api/builds/<build_id>` - Delete a build

### WebSocket Events

#### Client → Server
- `test_connection` - Test WebSocket connection

#### Server → Client
- `connection_response` - Connection confirmation sent on connect (includes current game state if a match is active)
- `match_update` - Real-time match data updates (players, private state, round info, combat results)
- `match_abandoned` - Match abandonment notification
- `match_ended` - Match end notification
- `player_changes` - Real-time player change events (unit changes, item changes, stat changes, etc.)
- `test_response` - Test response for connection testing

### Development Notes

#### CORS Configuration
In development mode, Flask is configured to allow CORS from `http://localhost:5173` (Vite dev server). The backend runs on port 3000 and accepts GSI data from the game.

#### Proxy Configuration
The Vite dev server proxies API requests (`/api`), WebSocket connections (`/socket.io`), and the GSI endpoint (`/upload`) to Flask on port 3000. This allows the frontend dev server to communicate with the backend seamlessly.

#### Hot Module Replacement
In development mode, the React app supports HMR for instant feedback on code changes.

#### Change Detection System
The backend includes a change detection system (`change_detector.py`) that:
- Detects unit changes: purchases, sales, upgrades, repositions, deploys, and benchings
- Tracks player actions: rerolls, XP purchases, level-ups, HP changes
- Monitors item changes: additions, assignments, unassignments, and reassignments
- Tracks synergy changes: additions, removals, and level changes
- Maintains an in-memory buffer of changes for active matches
- Calculates changes from database snapshots for historical matches
- Emits real-time change events via WebSocket

#### Combat and Round Tracking
The backend tracks combat results per round, including win/loss/draw outcomes and opponent information. Round number and phase (prep/combat) are tracked via combat_type transitions in the GSI data.

#### Static Game Data
The frontend loads game data from static JSON files in `public/`:
- `underlords_heroes.json` - Hero definitions (served globally via `HeroesDataContext`)
- `items.json` - Item definitions (loaded via `useItemsData` hook with localStorage caching)
- Localization files for abilities and items
- Synergy keyword mappings and bot name data

#### Build Creator
The Build Creator feature allows users to create and manage board compositions. Builds are persisted to the SQLite database via dedicated REST endpoints and include synergy calculations computed on the frontend.

#### Feature-Based Architecture
The frontend follows a feature-based architecture:
- **Features**: Self-contained modules in `features/` with their own components, hooks, and logic
  - Each feature is independent and can be developed/maintained separately
  - 12 features: scoreboard, player-board, all-player-boards, unit-changes, match-management, shop, combat-results, hero-pool-stats, build-creator, heroes, items, settings
- **Shared Components**: Reusable UI components used across features
  - `components/ui/`: Reusable UI primitives (Button, Badge, Icon, HealthDisplay, HeroPortrait, AbilityDisplay, ItemDisplay, SynergyDisplay, etc.)
  - `components/shared/`: App-wide shared components (NavigationBar, ConnectionStatusBar, EmptyState, etc.)
  - `components/layout/`: Layout templates (AppLayout, MainContentTemplate, SidebarLayoutTemplate)
  - `components/charts/`: Data visualization components (SynergyPoolBarChart)
  - `components/widgets/`: Base widget component for draggable/resizable dashboard elements

#### Data Flow

```
Dota Underlords Game
    ↓ POST /upload (GSI payload)
GSI Handler (gsi_handler.py)
    ↓ extract & validate player states
    ├── No active match: buffer until 8 players detected → start match
    └── Active match:
         ├── Update in-memory state (game_state.py)
         ├── Detect changes (change_detector.py)
         ├── Queue async DB write (db_write_queue)
         ├── Emit WebSocket update → Redux store → React UI
         └── Check match end conditions
```

### Building for Production

```bash
cd frontend
npm run build
```

This creates an optimized production build in `frontend/dist/` that Flask can serve.

The build leaves out `public/` art that no screen loads (`icons/portraits`, `icons/synergyicons`, and full-size `icons/items` except the contraptions) to keep the packaged EXE small. If you start using one of these, update `pruneUnusedAssets` in `frontend/vite.config.ts`.

### Environment Variables

All environment variables can be set in a `.env` file in the project root (see `.env.example`).

- `DEBUG` - Enable Flask debug mode (default: `false`)
- `PRODUCTION` - Enable production mode to serve React build (default: `false`)
- `SECRET_KEY` - Flask secret key
- `LOG_LEVEL` - Logging level (default: `INFO`)
