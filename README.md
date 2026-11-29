# B-BALL FUNNY — old-school arcade basketball

A pixel basketball arcade cabinet in the spirit of 80s consoles and coin-ops: CRT screen with scanlines, neon marquee, chiptune soundtrack and the full scene flow — TITLE → STAGE N → PLAY → STAGE CLEAR → GAME OVER → CONTINUE with a 9…0 countdown.

## How to play

- Desktop: aim with the mouse, hold to charge the POWER bar, release to shoot
- Phone/tablet: press and hold anywhere in the lower half of the screen — the height of your thumb sets the angle and sliding up/down tunes it while the POWER bar charges; release to shoot
- Shot hints (the predicted arc and the green perfect-power zone) can be switched off with the eye button or H — then you judge direction and charge yourself
- Miss = −1 life; out of lives → CONTINUE (score is kept)
- **ENDLESS MODE**: switch it on with the ENDLESS button under the screen or with E — misses never take a life and the game never ends, the hoop keeps getting faster and further away, so it turns into a score chase
- **ON FIRE**: 3 swishes in a row — the ball catches fire and scoring is x2
- Points: basket 100, swish 300 (ON FIRE x2), stage bonus 500 + 100 per life left
- Stages scale up: the hoop swings wider and faster (sideways from stage 2, vertically from stage 3), the shooter steps farther back and more baskets are required (3 → 3 → 4 → 4 → 5…)
- Shot animation: the shooter squats while the POWER bar charges, hops on release with a flick of the wrist, a puff of sparks and a slowing shadow
- Hi-score, hint and endless settings are stored in localStorage; HUD buttons: sound, music, shot hints, reset (H on keyboard)

## Play

GitHub Pages: **https://aa-blinov.github.io/bball-funny-game/** — phone and desktop.

## Local

Open `index.html` in a browser — no build step.

## Files

- `index.html` — cabinet shell, screen, HUD buttons with pixel icons
- `style.css` — pixel UI, scanlines, neon, SVG icons on a 12×12 grid
- `game.js` — scenes, stages, lives, endless mode, ON FIRE, shot animation, ball physics, moving hoop, perspective parquet with court markings, chiptune sequencer (WebAudio)

## Tech notes

- Canvas is low-res and scaled up with `image-rendering: pixelated`, so every shape stays a fat pixel
- Physics runs on a fixed 1/120 s step, so the shot is identical on any refresh rate
- Two fonts: *Press Start 2P* for marquee and big titles, *Silkscreen* for in-game text with auto-shrink to the screen width
- The animation is pose-only: `hand()` stays the single physics anchor, so the drawn arm starts exactly on the ball and the aim never drifts
