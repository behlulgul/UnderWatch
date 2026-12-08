# Underwatch

A live companion app for **Dota Underlords**. It shows the scoreboard, shop odds, build advice and your match history while you play.

> Based on [Johannes-T-E/dota-underlords_game-state-interface](https://github.com/Johannes-T-E/dota-underlords_game-state-interface).

![Underwatch](dev_log_img/2025-11-26.png)

## How to use

1. Download `Underwatch.exe` (or build it with `build_exe.bat`).
2. Double-click `Underwatch.exe`. It sets up the game connection and opens the dashboard in your browser at `http://localhost:3000`.
3. Start Dota Underlords and join a match. Your stats show up live.

Keep the Underwatch window open while you play. Close it to stop.

If the app can't find the game, the dashboard walks you through a short manual setup.

## Screenshots

### Scoreboard
Every player's health, gold, level, streak, units and synergies.

![Scoreboard](dev_log_img/scoreboard.png)

### Player Boards
See what every player has on their board.

![Player Boards](dev_log_img/player-boards.png)

### Shop
Your current shop, reroll cost and lock status.

![Shop](dev_log_img/shop.png)

### Combat Results
Who you fought each round and whether you won.

![Combat Results](dev_log_img/combat-results-loop.gif)

### Hero Pool Stats
How many copies of each hero are left in the pool.

![Hero Pool Stats](dev_log_img/hero-pool-stats.png)

### Build Creator
Plan and save your own team compositions.

![Build Creator](dev_log_img/build-creator.png)

### Heroes and Items
Browse all heroes and items with filters.

![Heroes](dev_log_img/heroes-browser.png)
![Items](dev_log_img/items-browser.png)

### Match History
Look back at and replay your past matches.

![Match History](dev_log_img/match-management.png)

### Settings

![Settings](dev_log_img/settings-loop.gif)

## For developers

Requirements: [Python](https://www.python.org/downloads/) and [Node.js](https://nodejs.org/).

```bash
uv pip install -r requirements.txt
cd frontend && npm install && cd ..

uv run python -m backend.app      # backend: http://localhost:3000
cd frontend && npm run dev        # frontend: http://localhost:5173
```

For the full guide (exe build, project structure, API and more), see [dev-setup.md](dev-setup.md).

## License

MIT
