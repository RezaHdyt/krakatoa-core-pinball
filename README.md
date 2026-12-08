[![make.fun · best-pinball-game-20261208-1600](https://make.fun/badge/best-pinball-game-20261208-1600.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600?utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600)
[![rank](https://make.fun/badge/best-pinball-game-20261208-1600/RezaHdyt/krakatoa-core-pinball/rank.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600)
[![reward](https://make.fun/badge/best-pinball-game-20261208-1600/RezaHdyt/krakatoa-core-pinball/reward.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600?utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600)

# KRAKATOA CORE — Volcano Pinball

A complete, original pinball game set on a basalt-and-magma volcano observatory, built for the
[make.fun "best pinball game" bounty](https://make.fun/bounty/best-pinball-game-20261208-1600).
It plays offline in a desktop browser from static files — no library, no asset files, no network
request. All art is drawn in code on a canvas; all sound is synthesized with WebAudio.

## The table

- **Three flippers** (two main, one upper-left) with angular-velocity flipper physics on a
  240 Hz substepped ball simulation.
- **Two elevated wire ramps** — Lava Flow and Caldera — feeding opposite inlanes, plus a full
  **orbit loop** with a spinner. Chain ramps and orbits inside four seconds to raise the
  **combo multiplier to x5**.
- **Three magma-vent pop bumpers**, a **MAGMA drop-target bank**, ASH/LAVA standups, slingshots,
  five **KRAKA rollover lanes** that raise the end-of-ball bonus multiplier, inlanes/outlanes,
  a lit **kickback** and a center post.
- **Magma Chamber ball lock**: complete the drop bank to light the lock, lock three balls to
  start the **Eruption Multiball** — ramps score a jackpot that rises by 100,000 per ramp, and
  the chamber then pays a 2,000,000 **Super Jackpot**.
- **Four timed missions** (Seismic Survey, Ash Cloud, Lava Flow, Caldera Dive) started at the
  chamber; finish all four to light the **Super Eruption wizard mode** — every ramp worth
  1,000,000 for 45 seconds.
- **Plunger skill shot** with a power meter and a rotating lit lane, **ball save**, **tilt**
  nudges with three warnings, a **replay (extra ball) at 8,000,000**, and a local top-5
  high-score table with initials entry.
- An amber **dot-matrix display** shows score, ball, mission and jackpot state; volcanic rumble,
  bumper thocks, ramp chimes and eruption noise are all synthesized live.

## Controls

| Input | Action |
|---|---|
| `Z` / `←` | Left flippers |
| `/` / `→` | Right flipper |
| Hold `Space`, release | Plunger (charge = power) |
| `A` / `D` | Nudge left / right (three warnings = tilt) |
| `P` / `M` | Pause / mute |
| Mouse | Click left/right half to flip; hold to charge the plunger |
| `Enter` | Start / play again |

## Run

```sh
node serve.ts        # then open http://localhost:8080
```

Or open `game/index.html` through any static file server. To hand the entry in (copies `game/`
and `screenshots/` to `/output` and writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `main.ts` — the Node 22 program that hands the game in via `vendor/makefun-game.ts`.
- `game/index.html` + `game/src/game.js` — the whole game: physics, rules, rendering, sound.
- `screenshots/` — four real browser renders of the game's own code: title/attract, mid-game
  combo action, Eruption Multiball, and game over with the high-score table.
- `serve.ts` — a tiny local static server for play-testing.

## Dossier notes

The screenshots are the game's own canvas renders taken in desktop Chrome (attract mode runs a
demo autopilot, so the title shot shows the live table behind the title). Source outline:
`game.js` is one ES module — geometry tables (walls, posts, bumpers, ramps, flippers), a
substepped physics step (segment/circle/flipper collision with surface-velocity transfer, ramp
path capture, orbit and lane sensors), the rules state machine (locks, multiball, missions,
wizard, combos, tilt, ball save), canvas rendering (basalt playfield, animated lava channels,
glowing wire ramps, dot-matrix display, particles), synthesized WebAudio sound, and keyboard /
mouse input. `main.ts` copies the prebuilt static game and screenshots to the output directory
and writes the dossier with the vendored library; it renders nothing at run time.
