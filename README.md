# B-BALL FUNNY — old-school arcade basketball

A pixel basketball arcade cabinet in the spirit of 80s consoles and coin-ops: CRT screen with scanlines, neon marquee, chiptune soundtrack and the full scene flow — TITLE → STAGE N → PLAY → STAGE CLEAR → GAME OVER → CONTINUE with a 9…0 countdown.

## How to play

- Aim with mouse or finger; hold to charge the POWER bar, release to shoot
- Shot hints (the predicted arc and the green perfect-power zone) can be switched off with the eye button or H — then you judge direction and charge yourself
- Miss = −1 life; out of lives → CONTINUE (score is kept)
- **ON FIRE**: 3 swishes in a row — the ball catches fire and scoring is x2
- Points: basket 100, swish 300 (ON FIRE x2), stage bonus 500 + 100 per life left
- Stages scale up: the hoop swings wider and faster (sideways from stage 2, vertically from stage 3), the shooter steps farther back and more baskets are required (3 → 3 → 4 → 4 → 5…)
- Hi-score is stored in localStorage; HUD buttons: sound, music, shot hints, reset (H on keyboard)

## Play

GitHub Pages: **https://aa-blinov.github.io/bball-funny-game/** — phone and desktop.

## Local

Open `index.html` in a browser — no build step.

## Files

- `index.html` — cabinet shell, screen, HUD buttons with pixel icons
- `style.css` — pixel UI, scanlines, neon, SVG icons on a 12×12 grid
- `game.js` — scenes, stages, lives, ON FIRE, ball physics, moving hoop, perspective parquet with court markings, chiptune sequencer (WebAudio)

## Tech notes

- Canvas is low-res and scaled up with `image-rendering: pixelated`, so every shape stays a fat pixel
- Physics runs on a fixed 1/120 s step, so the shot is identical on any refresh rate
- Two fonts: *Press Start 2P* for marquee and big titles, *Silkscreen* for in-game text with auto-shrink to the screen width
