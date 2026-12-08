<p align="center"><img src="assets/logo-banner.svg" alt="UnderWatch" width="480"></p>

A live companion app for **Dota Underlords**. While you play, it shows every player's board and stats, your shop odds, the remaining hero pool and AI-powered build advice, and it saves your matches so you can look back at them later.

> Based on [Johannes-T-E/dota-underlords_game-state-interface](https://github.com/Johannes-T-E/dota-underlords_game-state-interface).

![UnderWatch](dev_log_img/2025-11-26.png)

## How to use

1. Download `UnderWatch.exe` (or build it yourself with `build_exe.bat`).
2. Double-click `UnderWatch.exe`. It finds Dota Underlords through Steam, installs the game connection (GSI config) and opens the app in your browser at `http://localhost:3000`.
3. Start Dota Underlords and join a match. Your stats show up live.

Keep the UnderWatch console window open while you play. Close it to stop.

- **First run:** until a match starts, the Dashboard shows a 3-step setup checklist. If the game can't be found automatically, it offers a **Set up automatically** button or manual steps with a copyable config. If Underlords was already open during setup, restart it once.
- **Connection status:** the sidebar footer shows the **Server** status (UnderWatch backend) and the **Game** status (`Setup needed`, `Waiting`, `Connected`).
- **Port 3000:** Underlords only sends data to port 3000. If another program uses it, close that program first.
- **Your data:** matches and builds are stored in `%LOCALAPPDATA%\UnderWatch`.

## Features

The sidebar is split into three sections and can be collapsed to icons only.

### Live match

| Page | What it does |
| --- | --- |
| **Dashboard** | Everything at a glance: scoreboard, shop, all player boards, combat results and a link to the hero pool. Clicking a unit or synergy highlights it across the scoreboard and shop. |
| **AI Advisor** | What to buy and build next (see below). |
| **Scoreboard** | Every player's health, gold, level, record, streak, net worth, units and synergies. Sortable, with configurable columns. |
| **Shop** | Your current shop, reroll cost and lock status, **shop odds** for the heroes you own (current level and per level for the next reroll) and the **shop history** of the match. |
| **Player Boards** | Every player's board and bench, with optional movement animations. Each board can also be opened on its own page. |
| **Combat Results** | Who you fought each round and whether you won, lost or drew. |
| **Hero Pool** | How many copies of each hero are left in the pool, per synergy, plus **build suggestions** that rank your saved builds by how available their heroes still are. |

### AI Advisor

A live team optimizer that searches for the strongest team for your current game.

- **End-Game Team (10):** the best final team, with expected star level, copy progress (e.g. `2/3 → 2★`), hero power and pool availability.
- **Now Team:** what to change on your board right now (`DEPLOY`, `BUY`, `ADD`, `REMOVE`), or *Board optimal*.
- **Current Shop / Sell:** shop units are tagged `NOW`, `END` or `BOTH`; units you no longer need are listed under **Sell**. Bench-full situations are handled as swaps.
- **Optimal Roll Level:** the level at which to reroll, with a tier odds breakdown and a score for every level.
- **Team Stats & Synergies:** health, armor, magic resist, damage, attack speed and range bars, plus active synergy levels.
- **Your preferences:** adjust stat priorities (−2 to +2), pin synergies and pin heroes to steer the recommendation.

### Tools

- **Build Creator:** plan team compositions on an editable board, see the resulting synergies and save your builds.
- **Match History:** browse past matches, see final placements and boards, delete matches or abandon the current one.

### Library

- **Heroes** and **Items:** browse every hero and item with search, filters, grid/table views and detail pages (abilities, stats, descriptions).

### Settings

Open from the bottom of the sidebar:

- **Appearance:** health display (icons, color gradients, typography, animations), hero portrait tier glows, unit movement animations and trails.
- **Gameplay:** scoreboard layout presets, column visibility and sorting.
- **Advanced:** developer tools and import/export/reset of settings.
- **About:** version, links and technical information.

## Screenshots

### Scoreboard
![Scoreboard](dev_log_img/scoreboard.png)

### Player Boards
![Player Boards](dev_log_img/player-boards.png)

### Shop
![Shop](dev_log_img/shop.png)

### Combat Results
![Combat Results](dev_log_img/combat-results-loop.gif)

### Hero Pool
![Hero Pool Stats](dev_log_img/hero-pool-stats.png)

### Build Creator
![Build Creator](dev_log_img/build-creator.png)

### Heroes and Items
![Heroes](dev_log_img/heroes-browser.png)
![Items](dev_log_img/items-browser.png)

### Match History
![Match History](dev_log_img/match-management.png)

### Settings
![Settings](dev_log_img/settings-loop.gif)

## For developers

Requirements: [Python](https://www.python.org/downloads/) (with [uv](https://docs.astral.sh/uv/) or pip) and [Node.js](https://nodejs.org/).

```bash
uv pip install -r requirements.txt
cd frontend && npm install && cd ..

uv run python -m backend.app      # backend: http://localhost:3000
cd frontend && npm run dev        # frontend: http://localhost:5173
```

- `python launcher.py` runs the production build like the exe does (`--no-browser` to skip opening the browser).
- `build_exe.bat` builds the frontend and packages everything into `release\UnderWatch.exe`.

For the full guide (project structure, API, WebSocket events and more), see [dev-setup.md](dev-setup.md).

## License

MIT
