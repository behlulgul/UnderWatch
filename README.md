<p align="center"><img src="assets/logo-banner.svg" alt="UnderWatch" width="480"></p>

A live companion app for **Dota Underlords**. While you play, it shows every player's board and stats, your shop odds, the remaining hero pool and AI-powered build advice, and it saves your matches so you can look back at them later.

> Based on [Johannes-T-E/dota-underlords_game-state-interface](https://github.com/Johannes-T-E/dota-underlords_game-state-interface).

![UnderWatch](dev_log_img/2025-11-26.png)

## How to use

1. **Close Dota Underlords** if it is open.
2. **Double-click `UnderWatch.exe`** (found in the `release` folder; build it with `build_exe.bat` if it's missing). The app opens in your browser at `http://localhost:3000`. On first run it connects itself to the game automatically, so there is nothing to configure.
3. **Start Dota Underlords and begin a new match.** Your stats appear live, and the sidebar shows **Game: Connected**.

Keep the black UnderWatch window open while you play. Close it to stop.

> **Order matters:** the game only picks up the UnderWatch connection when it starts. Open UnderWatch first, *then* the game.

### Not working?

If the sidebar still says **Game: Waiting** after you joined a match:

1. **Restart the game.** Close Dota Underlords completely and open it again.
2. **Start a new match.** A continued (saved) bot match may not send data.
3. **Run only one UnderWatch.** Close any older copy. Nothing else may use port 3000, because the game only sends data there.
4. **Game not found?** The Dashboard shows a short manual setup with a config you can copy.

Your matches and builds are saved in `%LOCALAPPDATA%\UnderWatch`.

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

A strategy coach built on the game data (hero hint tags, alliances, stats, abilities and the items available in this game version). Every recommendation comes with a score and the reasons behind it. Scores are estimated strategic rankings, not measured win rates.

For a Turkish explanation of the current algorithms, limitations and improvement priorities, see [AI Advisor technical overview](readme_ai.md).

| Tab | What it does |
| --- | --- |
| **Team Optimizer** | The original live optimizer (see below). |
| **Build Advisor** | Ranks your saved builds (e.g. S/A tier builds imported from ChatGPT) against your game: how much you already own, copies left in the pool, alliances, counters to your current opponents and item fit. Search and select heroes to find builds containing them; builds with more matches appear first, with flexible alternatives marked separately. The build list shows hero portraits for quick identification. Shows core / flexible / missing heroes, alliance targets, item priorities, strengths, weaknesses and a step-by-step plan to get there from your board, plus alternative builds. Filter or compare S vs A tier. For every build it also shows the **best Underlord**, two **alternatives** (and when they are better), a **situational pick** against your current opponents, the Underlord's **board cell** (row/column, frontline/middle/backline) with alternative positions against area damage or divers, the hero positioning board, the best items per hero and what the build is strong or weak into. |
| **My Build** | Active and almost-complete alliances, the value of each of your heroes, replace candidates, the best heroes to add and what to do next. |
| **Enemies** | For each opponent: main damage source, core heroes, active alliances, threats, weaknesses, counter heroes (with confidence), item adjustments and positioning tips. |
| **Items** | **Item Advisor.** When the game offers item choices they appear automatically (you can also add the choices you see by hand). It answers two separate questions: **Best item to pick** and **Best hero to equip**. You get the best overall choice, a ranking of all choices (score 0-100 and High/Medium/Low priority), the best hero for each item (and what that hero holds now), why each item fits, alternatives with when they are better and what you give up, build-specific fit and whether the enemy boards change the pick. It also shows where to move the items you own, item priorities per saved build (offensive / defensive / utility, core and flexible heroes, situational picks against spell, attack, assassin, healing, tanky or summon teams) and the best items for any hero. Item effects come only from the game's item data, and hero fit uses the hero's real abilities: spell damage only goes to heroes whose abilities deal damage, and attack speed weighs damage per attack. Each hero holds one item, so a new item is scored by how much it adds after your items are re-placed. Rotated-out items and items a hero can't use are never suggested. Item score weights (hero compatibility 30%, build synergy 25%, item effectiveness 20%, enemy counter value 15%, game phase 10%) can be changed with **Item weights**. |
| **Positioning** | A recommended formation for your board, adjusted for opponents that dive your back line or deal heavy area/spell damage. **Position Optimizer** shows your board next to the target formation with a step-by-step move list (including swaps) and ticks moves off live as you make them in the game. UnderWatch can't move units itself - the game's data feed is read-only. |
| **Hero Synergy** | Best partners for any hero, with its ability, stats and traits. Works without a match. |

- **No match?** My Build, Items and Positioning can analyse a saved build instead of your live board. Build Advisor and Hero Synergy work offline too.
- **Coach rules:** every recommendation explains why, with advantages (+), disadvantages (−) and alternatives. My Build ranks your **top 3 strategies** (saved builds, or alliance plans when you have none), says which one is best and why, and splits **short-term** actions from the **long-term** goal. The **Limited information** box lists what the advisor can't see (no match, unknown opponent boards, no items…).
- **Copy coach prompt:** copies a ChatGPT prompt with these coaching rules plus the engine's full analysis (board, alliances, hero values, strategies, opponents, data gaps). The engine's data is the source of truth; ChatGPT only explains and reasons about it. Add an optional question before copying.
- **Scoring weights:** the ranking uses hero synergy 25%, alliance value 20%, counter effectiveness 20%, item compatibility 15%, survivability 10% and game phase suitability 10%. Change them with **Scoring weights**.
- **Underlords:** evaluated from the abilities that are enabled in this game version's data (`abilities.json`). In the shipped data every ultimate (e.g. Enthrall, Let's Go Crazy, Happy Hour) is disabled, so they are never used. Talent effects are not in the game data and are not considered. The Position Optimizer includes your Underlord's cell during a match.

#### Team Optimizer

A live team optimizer that searches for the strongest team for your current game.

- **Target build:** select a saved build to use its heroes as the end-game team; the current team favors those heroes and its flexible alternatives. Target stars come from the saved build. Select **Automatic optimizer** to restore the unrestricted search.
- **Sync:** reload saved builds from the server and restart optimizer calculations without clearing your selection or pins. The optimizer uses the latest received game data; an offline connection or a failed build refresh is reported.
- **Target formation:** the selected build's saved roster and positions are shown separately from the live board. BOARD and BENCH indicate owned heroes and their current stars; NEED indicates a missing hero and shows its saved target stars. Heroes not placed on the saved board are listed below it.
- **Buy / sell priorities:** with a target build selected, every shop and owned hero gets a separate 0–100 priority and an explanation. The shop scores account for target copies and immediate upgrades; sell scores protect build heroes and flag temporary board units. Check gold and bench space before buying.
- **Early-game transitions:** until all target heroes are owned, temporary tier 1–3 alternatives are ranked using the current board, frontline needs, alliance thresholds, target alliances, upgrade progress and the available pool. Already useful board heroes are protected from early sale; replace them when a stronger target hero is ready. Through level 7, buying copies for a 2-star upgrade is considered even when the saved target is 1-star. Scores are heuristic priorities, not win rates. The general principles are informed by [Eurogamer's upgrade and early-game guide](https://www.eurogamer.net/dota-underlords-guide-how-to-play-strategies-6037) and [PCGamesN's strategy guide](https://www.pcgamesn.com/dota-underlords/strategy-best-tactics); these are older guides, so hero availability, alliances and odds come from the app's game data rather than their patch-specific lists.
- **Live items:** offered items are ranked by estimated fit and improvement after reassigning owned items, with a recommended current-board holder. Existing items also show suggested placements. Enter offers manually in the Items tab if the game does not report them.
- **Faster updates:** the selected end-game team is built directly without a second search; current-team search is bounded and runs in a worker. Recommendations appear from a greedy seed while refinement runs.
- **End-Game Team (10):** the best final team, with expected star level, copy progress (e.g. `2/3 → 2★`), hero power and pool availability.
- **Now Team:** what to change on your board right now (`DEPLOY`, `BUY`, `ADD`, `REMOVE`), or *Board optimal*.
- **Current board · optimized formation:** recommends positions for the heroes currently on the board, including a deployed Underlord, Target Dummy and Barricade; it does not add bench or shop heroes. When a target build is selected, its saved formation appears separately to the right (or below on narrow screens). Expand the current board and details for the moves and suggested equipment holders. Recommendations are estimates and must be applied manually.
- **Current Shop / Sell:** shop units are tagged `NOW`, `END` or `BOTH`; units you no longer need are listed under **Sell**. Bench-full situations are handled as swaps.
- **Optimal Roll Level:** a shop-odds score for each reachable level, not a level-up recommendation. For a selected build it lists only its remaining target heroes, excluding the current shop when known; through level 7 it also considers 2★ upgrades for saved 1★ targets.
- **Roll or Level?:** a heuristic live recommendation to deploy a reserve, buy a visible target, roll, level, save or wait. With a selected build, purchases and rolls target its heroes and star goals; through level 7, 1★ targets may be upgraded to 2★. It also considers health versus living opponents, estimated visible board strength, streak, gold, XP, owned copies, pool availability and reroll cost. Expand **Details** for context and missing data; the recommendation is not a guaranteed outcome.
- **3★ Investment Priorities:** owned heroes receive dynamic focus, situational or avoid-chasing recommendations based on cost, copies, team role, economy and estimated pool. With a selected build, only owned build heroes are shown and saved star targets are respected. Expand a hero for its reasons. Estimated next-roll odds use the app's shop data and exclude the current shop; the best reachable level is not itself a level-up recommendation. Opponent data may be incomplete and role/stat estimates exclude abilities. Saved build star targets remain unchanged; in automatic mode the roll/level advice uses these priorities rather than chasing every 3★.
- **Build level plan:** expand the plan in Build Advisor or the selected-build optimizer for level 4–10 search and upgrade targets. Plans are generated estimates unless supplied by the build; imported `levelingStrategy`, `buyAtLevel`, `upgradeAtLevel` and `rollPriority` are retained as unverified guide data. Buy useful heroes earlier if offered and use live economy advice before spending. Existing saved builds are not rewritten.
- **Team Stats & Synergies:** health, armor, magic resist, damage, attack speed and range bars, plus active synergy levels.
- **Your preferences:** adjust stat priorities (−2 to +2), pin synergies and pin heroes to steer the recommendation.

### Tools

- **Build Creator:** plan team compositions on an editable board, see the resulting synergies and save your builds. Use **Import** to add builds suggested by ChatGPT (see below).
- **Match History:** browse past matches, see final placements and boards, delete matches or abandon the current one.

### Import builds from ChatGPT

1. In **Build Creator**, click **Import**, then **Copy ChatGPT prompt**. The prompt contains the current hero list and the format.
2. Paste it into ChatGPT and send it.
3. Paste ChatGPT's whole answer back into the Import window, check the preview and click **Import**.

The format is plain JSON with hero names. You can also write it yourself:

```json
{
  "builds": [
    {
      "name": "Savage Hunters",
      "description": "Short game plan",
      "tier": "S",
      "difficulty": "Easy",
      "playstyle": "Aggressive",
      "underlord": "Hobgen",
      "items": ["Blink Dagger", "Mekansm"],
      "heroes": [
        { "hero": "Tusk", "stars": 2, "row": 1, "col": 4, "core": true },
        { "hero": "Drow Ranger", "stars": 3, "row": 4, "col": 5, "core": true },
        "Lich"
      ],
      "flexible": ["Slardar", "Windranger"]
    }
  ]
}
```

- `row`: 1 = front line (closest to the enemy) … 4 = back line. `col`: 1–8, left to right.
- `stars` (1–3) is the **target** star level for the end game, not what you have early on.
- `core: true` marks the heroes the build can't work without. `flexible` lists alternative heroes.
- `tier` (S / A / B), `difficulty` (Easy / Medium / Hard), `playstyle` (Aggressive / Defensive / Balanced), `underlord` (Anessix / Enno / Hobgen / Jull) and `items` are optional build-guide info.
- Only `name` and `heroes` are required. Heroes without a position are placed automatically, front rows first.
- Up to 10 heroes per build. Common nicknames (`KotL`, `NP`, `Treant`, `WK`…) are recognised, and unknown heroes are skipped with a warning.
- Importing a build whose name already exists (case-insensitive) **updates** that build instead of creating a duplicate. Its pin is kept.
- `underlord` can also be an object: `{ "recommended": "Hobgen", "fightingStyle": "...", "position": { "row": 2, "col": 4 }, "reason": "...", "alternatives": [{ "hero": "Jull", "fightingStyle": "...", "position": {...}, "reason": "..." }] }`. This advice is stored as **unverified**. The game data has no fighting-style ids, so style names are checked against the underlord's abilities: styles that rely on an ability disabled in this version (e.g. Enthrall) get a warning. The AI Advisor re-scores the stored picks for every build and against your live opponents.
- The import preview shows the alliances each build actually activates according to the game data, so you can check ChatGPT's claims before saving.

**Pin a build** with the pin icon in the build list. Pinned builds are listed first, and the first one opens automatically when you open the Build Creator. All build-guide fields can also be edited in the **Build guide** section, and core heroes can be set by clicking a hero on the board.

**Delete several builds at once:** click **Select** above the build list, tick the builds (or the select-all box) and click **Delete**.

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

Requirements for building: [Python](https://www.python.org/downloads/) (with [uv](https://docs.astral.sh/uv/) or pip) and [Node.js](https://nodejs.org/) 20.19+ or 22.12+ (a current LTS release is recommended). The packaged exe does not require either.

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
