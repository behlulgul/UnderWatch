<p align="center"><img src="assets/logo-banner.svg" alt="UnderWatch" width="480"></p>

# UnderWatch

**UnderWatch** is a companion app for tracking matches and planning teams in Dota Underlords. It displays the game data in your browser, bringing player boards, the shop, the hero pool, and match history together in one place.

AI Advisor uses your current team, saved builds, and visible game data to suggest teams, economy decisions, items, and formations.

![AI Advisor showing an example build](dev_log_img/build-advisor-current.png)

> **Important:** UnderWatch reads game data; it does not control the game. Move heroes and items, buy units, and apply other decisions yourself. Recommendations are estimates, not guarantees of victory or optimal results.

## Contents

- [Quick start](#quick-start)
- [Game connection and troubleshooting](#game-connection-and-troubleshooting)
- [App screens](#app-screens)
- [Using AI Advisor](#using-ai-advisor)
- [Creating, importing, and exporting builds](#creating-importing-and-exporting-builds)
- [Data and privacy](#data-and-privacy)
- [Running from source](#running-from-source)
- [Screenshots](#screenshots)
- [License and credits](#license-and-credits)

## Quick start

To use the packaged app on Windows:

1. Close Dota Underlords completely if it is running.
2. Download `UnderWatch-Setup.exe` from the [latest GitHub release](https://github.com/behlulgul/UnderWatch/releases/latest), run it, and launch UnderWatch from the Start menu. Windows may show a SmartScreen warning because the installer is not code-signed.
3. If UnderWatch finds the game folder, it installs the integration file and opens [localhost:3000](http://localhost:3000) in your browser. Open the address yourself if the browser does not open.
4. **Start Dota Underlords and begin a new match.** The game connection indicator in the sidebar updates when data arrives.
5. Keep the UnderWatch console window open while playing. Close it to stop the app.

Restart the game if the integration file was installed or updated while it was already running. If the game folder is not found automatically, follow the setup instructions on the Dashboard.

The Windows app checks GitHub for updates at startup. When a new release is available, a Windows confirmation asks before downloading and launching its installer. Follow the installer prompts and close UnderWatch if requested. Check **Settings → About** for the current version and update status, or visit the releases page to install manually. An internet connection is required. Match history and builds in `%LOCALAPPDATA%\UnderWatch` are preserved when upgrading or uninstalling.

## Game connection and troubleshooting

UnderWatch receives Dota Underlords **Game State Integration (GSI)** data. Screens update as the game reports your board, shop, and visible opponents. Missing or outdated information cannot be reliably inferred; in particular, opponent boards and the next opponent may not always be known.

If the connection does not work:

1. Check that UnderWatch is running and [localhost:3000](http://localhost:3000) opens.
2. Close Dota Underlords completely, start it after UnderWatch, and try a new match. A resumed bot match may not send data.
3. If **Set up automatically** appears on the Dashboard, use it and restart the game.
4. If automatic setup fails, open Dota Underlords in Steam and choose **Manage → Browse local files**. Create `game\dac\cfg\gamestate_integration` if needed, then save the configuration shown on the Dashboard there as `gamestate_integration_underwatch.cfg`.
5. If another application uses port `3000`, close it or free the port. Do not run multiple copies of UnderWatch.

If you see **Advice paused** or **WAIT FOR FRESH DATA**, open **Analysis data** in AI Advisor. A disconnected session, missing board or shop data, or source data older than 90 seconds can pause live action recommendations.

## App screens

### Live match

| Screen | What it does |
| --- | --- |
| **Dashboard** | Shows a match overview, players, shop, boards, and connection setup. |
| **Scoreboard** | Compares players' health, gold, level, streak, heroes, and alliances. Columns and sorting are configurable. |
| **Shop** | Shows the current shop, refresh information, hero availability odds, and match shop history. |
| **Player Boards** | Displays players' boards and benches; individual boards can also be opened separately. |
| **Combat Results** | Shows round matchups and results when reported by the game. |
| **Hero Pool** | Estimates remaining copies from visible heroes and shows the availability of saved builds. |
| **AI Advisor** | Provides team, build, economy, item, opponent, and positioning advice. |

### Tools and library

- **Build Creator:** Place heroes, inspect alliances, save builds, and import or export JSON.
- **Match History:** Review saved matches and their final states, delete a match, or abandon the active match.
- **Heroes / Items:** Search, filter, and inspect heroes and items.
- **Settings:** Adjust appearance, animations, scoreboard, and other settings. The Advanced section also supports settings import and export.

## Using AI Advisor

AI Advisor is a **strategy assistant** based on game data and rules; it is not a self-learning model or a combat simulator. Scores compare options and are not win probabilities.

| Tab | What it shows |
| --- | --- |
| **Team Optimizer** | Current and end-game teams, target builds, buy/sell, economy, item, and positioning advice. |
| **Build Advisor** | Saved-build comparisons, hero-name search, and build candidates based on live data. |
| **My Build** | Current alliances, hero values, and suggested additions or replacements. |
| **Enemies** | Visible opponents' threats, weaknesses, and possible counters. |
| **Items** | Ranked item choices and suggested holders for owned items. |
| **Positioning** | Suggested positions for deployed units and moves to apply manually. |
| **Hero Synergy** | Heroes to consider alongside a selected hero. |
| **History & Replay** | Optional local decision history and replay of recorded analyses. |

### Compare your board with a target build

1. During a match, open **AI Advisor → Team Optimizer**. The **Recommended action** card at the top shows what to do now, your health/gold/level, and the current shop with the card to buy highlighted.
2. Select a saved build under **Target build**, or leave **Automatic optimizer** selected.
3. **Board/shop alternatives** lists a team usable in the current situation; **Long-term team** (or **Target build roster**) shows the target roster. When a build is selected, that roster follows it.
4. **Current board · optimized formation** recommends positions for units currently deployed and lists the moves to make. It does not add heroes from the bench or shop.
5. The selected build's saved formation appears separately on the right, or below on narrow screens. `BOARD`, `BENCH`, and `NEED` indicate ownership.
6. Open **Tune search** to pin heroes or alliances and adjust stat priorities. **Sync** reloads saved builds and restarts the optimizer.

The card shows a suggested main step among options such as buying, selling, deploying, rolling, leveling, or saving. Reasons and alternatives are in the side panel. Stars saved in a target build are end-game targets, not a requirement for your current team.

### Find builds by hero

1. Open **AI Advisor → Build Advisor** and choose **Saved builds** or **Live discovery**.
2. Under **Find builds by heroes**, type a hero name and select it from the list. You can select multiple heroes.
3. Builds matching more selected heroes appear first; partial matches are also shown. Flexible alternatives are identified separately.
4. Select a build to inspect its alliances, heroes, items, Underlord, and plan. Choose **Use this plan in Team Optimizer** to set it as your target.

**Live discovery** requires fresh live data and produces app-generated candidates, not verified meta builds. Without a match, you can compare saved compositions, but current fit and accessibility are unknown.

### Items and positioning

- **Items:** Reported item choices appear automatically; you can also add choices manually. Item selection and the recommended holder are evaluated separately.
- **Positioning:** Review a formation against all visible opponents or select one from the list. Move units in the game during preparation; completed moves are marked as live data arrives.
- **Copy coach prompt:** Copies the advisor's analysis and an optional question to the clipboard. It does not automatically send a request to an external language model; sharing the text is your choice.

### Limitations

- The search is heuristic and does not guarantee a global optimum or a combat outcome.
- Opponent data, remaining pool copies, and the next matchup may be missing or stale. Check the warnings in the app.
- The engine targets September 2020 Standard game data; the game mode and version are not verified through GSI. Compatibility with other modes, including Freestyle, is not guaranteed.
- Abilities missing from the game data or disabled in that version may not be considered. Compare recommendations with your actual game.
- **History & Replay** recording is opt-in on each visit and stores the last 80 meaningful records in the browser. Player names and account IDs are removed from those records. Use **Clear local history** to delete them.

For implementation details and limitations, see the [AI Advisor technical overview](readme_ai.md) (in Turkish).

## Creating, importing, and exporting builds

### Create a build

1. Open **Build Creator**.
2. Select heroes and place them on the board or bench; adjust stars and build information.
3. Name and save the build. Optionally add tier, playstyle, Underlord, items, and notes under **Build guide**.
4. Use the pin icon in the list to keep a build at the top.

### Import JSON or ChatGPT output

1. Click **Import**.
2. Choose a JSON file or paste JSON text into the dialog.
3. Review the heroes, alliances, and warnings in the preview, then confirm the import.

You can use **Copy ChatGPT prompt** to copy the app's prepared request and send it to an external chat tool yourself. After pasting its answer back, check the preview; generated builds are not guaranteed to be correct.

Example JSON:

```json
{
  "builds": [
    {
      "name": "Savage Hunters",
      "description": "Example team plan",
      "tier": "S",
      "difficulty": "Easy",
      "playstyle": "Aggressive",
      "underlord": "Hobgen",
      "items": ["Blink Dagger", "Mekansm"],
      "heroes": [
        { "hero": "Tusk", "stars": 2, "row": 1, "col": 4, "core": true },
        { "hero": "Drow Ranger", "stars": 3, "row": 4, "col": 5 },
        "Lich"
      ],
      "flexible": ["Slardar", "Windrunner"]
    }
  ]
}
```

- `name` and `heroes` are required; a build contains at most 10 heroes.
- `row`: 1 is the front row, 4 is the back. `col`: 1–8 from left to right. Heroes without positions are placed automatically; `benchCol` specifies a bench position from 1–8.
- `stars` is the target star level from 1–3. `core: true` marks a core hero; `flexible` lists alternatives.
- `tier` (`S`, `A`, `B`), `difficulty`, `playstyle`, `underlord`, and `items` are optional. Level plans and per-hero buy/upgrade priorities can also be included as guide information.
- Importing a build with an existing name updates that build and preserves its existing pin. New builds receive new IDs and timestamps.
- Imported verification claims are not trusted; the build is marked unverified. Read preview warnings for unknown heroes and invalid fields.

### Export JSON

- Use **Export all** to download all saved builds.
- For specific builds, click **Select** above the list, tick the builds, and choose **Export**.
- Save changes to the open build first. The downloaded JSON can later be opened from the **Import** dialog.

## Data and privacy

- By default, the packaged Windows app stores match history and server-saved builds in `%LOCALAPPDATA%\UnderWatch\underwatch.db`. When running from source, the default is the repository root. Set `UNDERWATCH_DATA_DIR` to change the location.
- Builds may also have a browser `localStorage` copy, which is used if the server is unavailable. Clearing browser storage can delete data found only there. JSON export can be used to back up builds.
- Settings and optional AI decision history are browser-specific; different browsers or addresses may not share the same local storage.
- Close the app before backing up the database. Build JSON exports do not contain match history or browser settings; settings have a separate export.
- The server listens on network interfaces on port `3000`. Restrict access with a firewall on untrusted networks and do not expose the app to the public internet.

## Running from source

This section is for development or creating a new EXE. The packaged EXE does not require Python or Node.js to run.

**Requirements:** Python 3.10+, Node.js 20.19 or later in the 20.x series, or Node.js 22.12+, and npm.

In PowerShell from the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Set-Location frontend
npm ci
```

Use two separate terminals for development:

```powershell
# Terminal 1 — repository root: backend and GSI on port 3000
.\.venv\Scripts\python.exe -m backend.app
```

```powershell
# Terminal 2 — repository root: frontend on port 5173
Set-Location frontend
npm run dev
```

Open [localhost:5173](http://localhost:5173). Vite proxies API and Socket.IO requests to the backend on port `3000`. If the game integration has not been installed, use the Dashboard setup steps.

To build the production frontend and run from source with one server:

```powershell
Set-Location frontend
npm run build
Set-Location ..
.\.venv\Scripts\python.exe launcher.py
```

`launcher.py --no-browser` starts without automatically opening a browser. For project structure, API, and Socket.IO details, see the [development guide](dev-setup.md).

### Build the EXE

Run `build_exe.bat` from the repository root, or:

```powershell
powershell -ExecutionPolicy Bypass -File .\build_exe.ps1
```

The script prepares dependencies, builds the frontend, and produces `release\UnderWatch.exe`. Rebuild the EXE to include source changes.

To publish a Windows installer, update `backend/version.py`, commit the change, and push a matching `vMAJOR.MINOR.PATCH` tag. The GitHub Actions release workflow builds the executable and Inno Setup installer, then publishes `UnderWatch-Setup.exe` and its SHA-256 checksum. Automatic updates use GitHub's published installer digest to detect corrupted downloads; this is not a code signature.

## Screenshots

The current Build Advisor and Build Creator screenshots use an example build without a live match. The live-match screenshots below show an earlier version of the interface.

### Build Creator

![Build Creator with an example team](dev_log_img/build-creator-current.png)

### Scoreboard

![Scoreboard showing players and their teams](dev_log_img/scoreboard.png)

### Player Boards

![Player boards and benches](dev_log_img/player-boards.png)

More: [Shop](dev_log_img/shop.png) · [Hero Pool](dev_log_img/hero-pool-stats.png) · [Match History](dev_log_img/match-management.png) · [Settings](dev_log_img/settings-loop.gif)

## License and credits

The project README states the MIT license; the repository does not currently contain a separate license file.

The game-state integration is based on [dota-underlords_game-state-interface](https://github.com/Johannes-T-E/dota-underlords_game-state-interface).
