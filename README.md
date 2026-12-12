[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/zik31795-bot/lantern-hollow-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/zik31795-bot/lantern-hollow-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

# Lantern Hollow

A moonlit maze game about a small lantern-bearer, three sun-keys, and a gate
that only opens at dawn.

Every hollow is a procedurally grown maze of hedges and old stone. Somewhere
in its dead ends hide **3 sun-keys**; somewhere far from where you entered
stands the **Dawn Gate**, sealed, beacon-lit, and marked on your map. Gather
all three keys to unseal it, then walk into the light. Along the way you can
collect **glow-moths** for points and dodge the violet **thorn-wisps** that
patrol the corridors — a sting adds 5 seconds to your clock. Your side map
inks itself in as you explore, so the hollow slowly becomes known.

There are three hollows — The First Hollow, Bramble Deep, and The Hollow
Heart — each bigger, loopier, and home to more wisps than the last. Finish
all three for a star rating based on your total time and stings.

## How to play

Open `game/index.html` in a desktop browser, or run `node serve.ts` and visit
the local address it prints. No build step, no network requests, no assets —
all art is drawn on canvas and all sound is synthesised with WebAudio.

- **WASD / arrow keys** — walk (smooth movement with wall sliding)
- **Shift** — sprint, while your stamina lasts
- **Mouse click** — click any corridor (or the minimap) and the lantern
  pathfinds there along a dotted route
- **P** — pause · **R** — restart the run · **M** — mute

The HUD always shows your run: elapsed time, steps taken, sun-keys held,
glow-moths gathered, score, and stings. A compass arrow at the edge of the
view points toward the nearest sun-key, and toward the Dawn Gate once it is
unsealed.

## Files

- `game/index.html` — the page (1280×800 canvas: maze view + map/HUD panel)
- `game/src/game.js` — maze generation, rules, rendering, sound, input
- `game/src/shots.js` — deterministic `?shot=` scenes used for screenshots
- `screenshots/` — four real renders of the game (cover first)
- `main.ts` — copies `game/` and `screenshots/` to the output directory and
  writes `dossier.json` with the vendored kit builder
- `vendor/makefun-game.ts` — the make.fun kit library, unchanged
- `serve.ts` — a tiny local static server for trying the game

## Bounty note

Built for the make.fun bounty **best-maze-game-20261212-1200** ("Make the
best maze game"): an original, complete maze game with a visible maze, a
marked way out, a map that fills as you go, and a timed, counted run.
