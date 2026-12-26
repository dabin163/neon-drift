# NEON DRIFT — Arena Survival

A fast, juicy neon arena survival shooter that runs entirely in the browser.
Built with AI for the Chroma Awards Season 2 game track. No assets, no
libraries, no network requests — every visual is drawn on Canvas and every
sound is synthesized with WebAudio.

## How to play

Open `index.html` in any modern browser (or serve the folder with any static
host, e.g. GitHub Pages).

- **WASD / arrow keys** — move
- **Mouse** — aim, **hold click** to fire
- **Shift / Space** — dash (briefly invincible, damages enemies you pass through)
- **P / Esc** — pause · **M** — mute
- **Touch:** left thumb moves, right thumb aims & fires, double-tap left side to dash

## The game

- Endless escalating waves of five enemy types: chasers, lunging darts,
  weaving spinners, strafing shooters, and armored tanks.
- A **boss** every 5 waves with radial bullet patterns and minion spawns.
- Kills drop **energy**; collect it to upgrade your cannon through 8 levels
  (faster fire, double/triple shot, heavier rounds). Hearts repair your hull.
- Chain kills to build a **combo multiplier** (up to ×5) — getting hit resets it.
- Screen shake, hit-stop, knockback, particles, ship trails, and a synthesized
  driving beat that intensifies as waves climb.
- Best score persists in `localStorage`.

## Files

- `index.html` — page, menus, HUD shell
- `src/game.js` — the whole game (engine, audio synth, input, rendering)
- `screenshots/` — menu and gameplay captures

Tip: append `?demo=1` to the URL for an autopilot demo mode (handy for
recording gameplay video).
