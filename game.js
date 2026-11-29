(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const wrap = document.getElementById("screenWrap");
  const muteBtn = document.getElementById("muteBtn");
  const musicBtn = document.getElementById("musicBtn");
  const hintBtn = document.getElementById("hintBtn");
  const restartBtn = document.getElementById("restartBtn");
  const endlessBtn = document.getElementById("endlessBtn");

  /* ---------- pixel rendering ---------- */
  let iw = 320, ih = 240, P = 4, S = 1;
  let stars = [];
  // the HUD buttons own a strip at the bottom-right: text must stay clear of it
  let hudBand = 34;
  function measureHud() {
    const hud = document.querySelector(".hud-buttons");
    if (!hud) return;
    const r = hud.getBoundingClientRect();
    if (r.height > 0) hudBand = Math.round(r.height) + 12;
  }

  function resize() {
    const oldIw = iw, oldIh = ih;
    const cw = wrap.clientWidth || window.innerWidth;
    const ch = wrap.clientHeight || window.innerHeight;
    P = Math.max(2, Math.round(Math.min(cw, ch) / 230));
    iw = Math.max(160, Math.round(cw / P));
    ih = Math.max(160, Math.round(ch / P));
    canvas.width = iw;
    canvas.height = ih;
    ctx.imageSmoothingEnabled = false;
// scale from height, capped at 1.05: a smaller player leaves air above the rim
// for the vertical swing
    S = Math.max(0.55, Math.min(1.05, ih / 260));
    measureHud();
    stars = [];
    const n = Math.round((iw * ih) / 700);
    const cols = ["#33334d", "#4d4d6e", "#6e3344", "#c9c9d2"];
    for (let i = 0; i < n; i++) {
      stars.push({
        x: (Math.random() * iw) | 0,
        y: (Math.random() * ih * 0.75) | 0,
        c: cols[(Math.random() * cols.length) | 0],
        s: Math.random() < 0.85 ? 1 : 2,
      });
    }
    // resize mid-flight: move the live ball into new coordinates (no cancel, no penalty)
    try {
      if (state.scene === "play" && state.ball) {
        const b = state.ball;
        if (b.scored) state.ball = null;
        else if (oldIw > 0 && oldIh > 0) {
          b.x = (b.x / oldIw) * iw;
          b.y = (b.y / oldIh) * ih;
        }
      }
    } catch (_) {}
  }
  resize();

  function toGame(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (iw / r.width),
      y: (e.clientY - r.top) * (ih / r.height),
    };
  }

  /* ---------- constants ---------- */
  const G = 1500;
  const STEP = 1 / 120;          // fixed physics step — deterministic on any frame rate
// a pointer that moved less than this (canvas px) is resting, not aiming:
// touchscreens jitter by a fraction of a pixel while the finger lies still
  const AIM_STILL = 1.5;
  const TAP_POWER = 0.06;        // slingshot pull below this is a tap, not a throw
  const coarse = window.matchMedia ? window.matchMedia("(pointer: coarse)").matches : false;
  const BEST_KEY = "bball-funny-best";
  const MUTE_KEY = "bball-funny-muted";
  const MUSIC_KEY = "bball-funny-music";
  const HINTS_KEY = "bball-funny-hints";
  const ENDLESS_KEY = "bball-funny-endless";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pad = (n, l = 6) => String(n).padStart(l, "0");
  const pad2 = (n) => String(n).padStart(2, "0");

  const STAGE_NAMES = [
    "BACKYARD HOOP", "SCHOOL GYM", "PARK COURT",
    "WOODEN RIM", "NIGHT CITY", "ROOFTOP",
    "STAR ARENA", "CUP FINAL",
  ];

  function needFor(stage) { return 2 + Math.floor((stage + 1) / 2); }

  const GROUND = 0.82; // floor line: below it lies the parquet with court markings

  const RIM_H = 132; // rim height above the floor in player-height units

  function rimYBase() {
// rim height follows the player's height, not the screen height:
// otherwise a portrait phone puts the rim so high that no shot is realistic
    return clamp(ih * GROUND - RIM_H * S, 58 * S, ih * 0.62);
  }

  function geom() {
    const m = Math.min(iw, ih);
    const rimR = clamp(m * 0.084, 13, 34);
    const boardW = Math.max(12, 26 * S);
    const hoopBaseX = Math.min(iw * 0.8, iw - rimR - boardW - 6);
    return {
      groundY: ih * GROUND,
      // the shooter steps back every stage: longer flight, tighter timing
      px: Math.max(iw * 0.17, 34 * S + 10) + Math.min((state.stage - 1) * 4 * S, iw * 0.12),
      hoopX: hoopBaseX + state.hoopOff.dx,
      hoopBaseX,                       // static basket line: the court never follows the swing
      rimY: rimYBase() + state.hoopOff.dy,
      rimR,
      ballR: clamp(m * 0.033, 6, 14),
      boardW,
    };
  }

  /* ---------- state ---------- */
  const state = {
    scene: "title", // title | intro | play | clear | over | continue
    sceneT: 0, t: 0,
    score: 0,
    hi: parseInt(localStorage.getItem(BEST_KEY) || "0", 10) || 0,
    stage: 1, lives: 3, baskets: 0,
    combo: 0, onFire: false, newHi: false, lastBonus: 0, lifeGained: false,
    continues: 3,
    ball: null,
    aim: { ang: -1.0, down: false, power: 0, pt: null, sling: false },
    lastAimMove: 0,
    popups: [], parts: [], netT: 0, shake: 0,
    clearT: -1, contShown: 9,
    hoopPhase: 0, hoopOff: { dx: 0, dy: 0 },
    muted: localStorage.getItem(MUTE_KEY) === "1",
    musicOn: localStorage.getItem(MUSIC_KEY) !== "0",
    hints: localStorage.getItem(HINTS_KEY) !== "0",   // trajectory preview + perfect power zone
    endless: localStorage.getItem(ENDLESS_KEY) === "1",// no game over: misses never cost a life
    anim: null,                                        // shot pose animation
  };
  // button state is drawn by pixel icons (CSS class .off), no emoji
  function syncIconButtons() {
    muteBtn.classList.toggle("off", state.muted);
    muteBtn.setAttribute("aria-pressed", String(!state.muted));
    musicBtn.classList.toggle("off", !state.musicOn);
    musicBtn.setAttribute("aria-pressed", String(state.musicOn));
    hintBtn.classList.toggle("off", !state.hints);
    hintBtn.setAttribute("aria-pressed", String(state.hints));
  }
  syncIconButtons();

  function hand() {
    const g = geom();
    const shX = g.px, shY = g.groundY - 82 * S;
    const a = state.aim.ang;
    return { x: shX + Math.cos(a) * 46 * S, y: shY + Math.sin(a) * 46 * S };
  }

// speed at which the arc passes through the rim centre.
// Screen coordinates: Y grows DOWN, hence dy - dx*tan(ang).
  function speedFor(ang, dx, dy) {
    const c = Math.cos(ang);
    const denom = 2 * c * c * (dy - dx * Math.tan(ang));
    if (denom <= 1) return 0; // unreachable: the aim points below the line of sight to the rim
    return Math.sqrt((G * dx * dx) / denom);
  }
  function perfectSpeed(ang) {
    const g = geom();
    const h = hand();
    const dx = g.hoopX - h.x;
    const dy = g.rimY - h.y;
    const v = speedFor(ang, dx, dy);
    if (v > 0) return v;
    // flat aim: an honest undershoot — flies along the chosen direction and drops short
    const los = Math.atan2(dy, dx);
    const rescue = speedFor(clamp(los - 25 * Math.PI / 180, -85 * Math.PI / 180, -25 * Math.PI / 180), dx, dy) || 600;
    return clamp(rescue * 0.85, 220, 900);
  }

  /* ---------- audio ---------- */
  let AC = null;
  function ensureAudio() {
    if (!AC) {
      try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {}
    }
    if (AC && AC.state === "suspended") AC.resume();
  }
  function tone(freq, dur, type = "square", vol = 0.1, delay = 0, slideTo = null) {
    if (state.muted || !AC) return;
    const t0 = AC.currentTime + delay;
    const o = AC.createOscillator();
    const gn = AC.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gn.gain.setValueAtTime(vol, t0);
    gn.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(gn).connect(AC.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  function blip(freq, when, dur, type, vol) {
    if (!AC) return;
    const o = AC.createOscillator();
    const gn = AC.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, when);
    gn.gain.setValueAtTime(vol, when);
    gn.gain.exponentialRampToValueAtTime(0.001, when + dur);
    o.connect(gn).connect(AC.destination);
    o.start(when);
    o.stop(when + dur + 0.02);
  }
  const sfx = {
    coin: () => { tone(988, 0.07, "square", 0.1); tone(1319, 0.22, "square", 0.1, 0.07); },
    shoot: () => tone(520, 0.13, "square", 0.09, 0, 140),
    bounce: () => tone(150 + Math.random() * 40, 0.05, "square", 0.045),
    rim: () => tone(620, 0.05, "square", 0.06, 0, 480),
    scoreRim: () => { tone(523, 0.08, "square", 0.1); tone(659, 0.12, "square", 0.1, 0.08); },
    scoreSwish: () => { [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.09, "square", 0.1, i * 0.06)); },
    fire: () => { [440, 554, 659, 880, 1109].forEach((f, i) => tone(f, 0.08, "square", 0.11, i * 0.05)); },
    clear: () => { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.11, "square", 0.11, i * 0.1)); },
    over: () => { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.22, "triangle", 0.13, i * 0.18)); },
    tick: () => tone(880, 0.05, "square", 0.09),
    oneUp: () => { [659, 784, 988].forEach((f, i) => tone(f, 0.1, "square", 0.1, i * 0.08)); },
  };

  // chiptune loop
  const N = { A2: 110, B2: 123.47, D3: 146.83, E3: 164.81, G3: 196, A3: 220, C4: 261.63, D4: 293.66, E4: 329.63, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99 };
  const LEAD = [
    N.A4, 0, N.C5, 0, N.E5, 0, N.C5, 0,
    N.D5, 0, N.E5, 0, N.C5, 0, N.A4, 0,
    N.G4, 0, N.A4, 0, N.C5, 0, N.E5, 0,
    N.D5, 0, N.C5, 0, N.B4, 0, N.A4, 0,
  ];
  const BASS = [
    N.A2, 0, 0, 0, N.E3, 0, 0, 0,
    N.A2, 0, 0, 0, N.E3, 0, 0, 0,
    N.D3, 0, 0, 0, N.A2, 0, 0, 0,
    N.E3, 0, 0, 0, N.E3, 0, N.E3, 0,
  ];
  const MSTEP = 0.15;
  let nextNote = 0, stepIdx = 0;
  function scheduleMusic() {
    if (!AC) return;
    if (state.muted || !state.musicOn) { nextNote = AC.currentTime + 0.12; return; }
    if (nextNote < AC.currentTime) nextNote = AC.currentTime;
    while (nextNote < AC.currentTime + 0.3) {
      const l = LEAD[stepIdx % 32], b = BASS[stepIdx % 32];
      if (l) blip(l, nextNote, MSTEP * 0.85, "square", 0.03);
      if (b) blip(b, nextNote, MSTEP * 0.95, "triangle", 0.05);
      nextNote += MSTEP;
      stepIdx++;
    }
  }

  /* ---------- popups and particles ---------- */
  const SCORE_SWISH = ["SWISH!", "NOTHING BUT NET!", "CLEAN!"];
  const SCORE_RIM = ["BANK IT!", "IN YOUR FACE!", "NICE!"];
  const MISS = ["AIR BALL!", "SO CLOSE!", "BRICK!", "OFF TARGET!"];
  const rnd = (arr) => arr[(Math.random() * arr.length) | 0];
  function popup(txt, x, y, color) {
    state.popups.push({ txt, x, y, t: 0, life: 1.15, color: color || "#fff" });
  }
  function burst(x, y, color, n, spd) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.3 + Math.random() * 0.7) * spd;
      state.parts.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - spd * 0.4,
        t: 0, life: 0.5 + Math.random() * 0.5,
        color, s: Math.random() < 0.5 ? 2 : 1,
      });
    }
  }

  /* ---------- scene changes ---------- */
  function bumpHi() {
    if (state.score > state.hi) {
      state.hi = state.score;
      state.newHi = true;
      localStorage.setItem(BEST_KEY, String(state.hi));
    }
  }
  function startRun() {
    state.score = 0;
    state.stage = 1;
    state.lives = 3;
    state.continues = 3;
    state.baskets = 0;
    state.combo = 0;
    state.onFire = false;
    state.newHi = false;
    state.ball = null;
    state.popups = [];
    state.parts = [];
    state.clearT = -1;
    state.hoopPhase = 0;
    state.hoopOff.dx = 0;
    state.hoopOff.dy = 0;
    state.aim.down = false;
    state.aim.power = 0;
    state.scene = "intro";
    state.sceneT = 0;
    sfx.coin();
  }
  function stageIntro() {
    state.scene = "intro";
    state.sceneT = 0;
    state.baskets = 0;
    state.ball = null;
    state.aim.down = false;
    state.aim.power = 0;
  }
  function stageClear() {
    state.lastBonus = 500 + state.lives * 100;
    state.score += state.lastBonus;
    state.lifeGained = state.lives < 3;
    if (state.lifeGained) {
      state.lives++;
      sfx.oneUp();
    }
    bumpHi();
    state.scene = "clear";
    state.sceneT = 0;
    state.ball = null;
    state.aim.down = false;
  }
  function nextStage() {
    state.stage++;
    state.baskets = 0;
    state.clearT = -1;
    stageIntro();
  }
  function gameOver() {
    state.scene = "over";
    state.sceneT = 0;
    state.contShown = 9;
    state.ball = null;
    state.aim.down = false;
    bumpHi();
    sfx.over();
  }
  function continueRun() {
    if (state.continues <= 0) { toTitle(); return; }
    state.continues--;
    state.lives = 3;
    state.ball = null;
    state.scene = "intro";
    state.sceneT = 0;
    sfx.coin();
  }
  function toTitle() {
    state.scene = "title";
    state.sceneT = 0;
    state.ball = null;
    state.aim.down = false;
  }

  /* ---------- shooting and physics ---------- */
  function shoot() {
    const g = geom();
    const h = hand();
    // plateau: even a panicky full charge gives a slight overshoot, not a guaranteed miss
    const v = perfectSpeed(state.aim.ang) * (0.82 + 0.24 * state.aim.power);
    state.anim = { t: 0, dur: 0.34 };          // arm follow-through + hop
    for (let i = 0; i < 7; i++) {              // release sparks
      state.parts.push({
        x: h.x, y: h.y,
        vx: Math.cos(state.aim.ang) * (90 + Math.random() * 110) + (Math.random() * 40 - 20),
        vy: Math.sin(state.aim.ang) * (90 + Math.random() * 110) + (Math.random() * 40 - 20),
        t: 0, life: 0.22 + Math.random() * 0.16,
        color: Math.random() < 0.5 ? "#ffd166" : "#f5842a", s: Math.max(2, Math.round(1.6 * S)),
      });
    }
    state.ball = {
      x: h.x, y: h.y,
      vx: Math.cos(state.aim.ang) * v,
      vy: Math.sin(state.aim.ang) * v,
      r: g.ballR, rot: 0, age: 0,
      scored: false, scoredAt: 0,
      rimTouched: false, boardTouched: false,
      restT: 0,
    };
    state.aim.down = false;
    state.aim.power = 0;
    sfx.shoot();
  }

  function onScore(swish) {
    state.baskets++;
    state.netT = 1;
    state.shake = 0.3;
    const g = geom();
    if (swish) {
      state.combo++;
      if (state.combo >= 3 && !state.onFire) {
        state.onFire = true;
        sfx.fire();
        popup("ON FIRE!!", g.px, g.groundY - 150 * S, "#ff5147");
        burst(g.px, g.groundY - 80 * S, "#ffd166", 22, 170 * S);
      }
    }
    // a rim hit does not break the combo — only a miss does
    const base = swish ? 300 : 100;
    const pts = state.onFire ? base * 2 : base;
    state.score += pts;
    popup(swish ? "SWISH! " + pts : "+" + pts, g.hoopX, g.rimY - 52 * S, swish ? "#ffd166" : "#7bf1a8");
    if (!swish) popup(rnd(SCORE_RIM), g.hoopX, g.rimY - 52 * S - 22 * S, "#fff");
    burst(g.hoopX, g.rimY, swish ? "#ffd166" : "#7bf1a8", swish ? 30 : 16, 190 * S);
    if (swish) burst(g.hoopX, g.rimY, "#7bf1ff", 14, 150 * S);
    swish ? sfx.scoreSwish() : sfx.scoreRim();
    bumpHi();
    if (state.baskets >= needFor(state.stage)) {
      state.clearT = 0.9;
      sfx.clear();
    }
  }

  function onMiss() {
    if (state.clearT >= 0) return; // the stage is already cleared
    const g = geom();
    if (state.stage === 1) {
      // warm-up: misses on stage 1 cost no lives
      state.combo = 0;
      popup("NO PENALTY", g.px, g.groundY - 150 * S, "#7bf1a8");
      return;
    }
    state.combo = 0;
    state.onFire = false;
    if (!state.endless) state.lives--;
    const why = state.ball && state.ball.rimTouched ? "RIM!" : rnd(MISS);
    popup(why, g.hoopX, g.rimY - 52 * S, "#8a8a99");
    if (state.lives <= 0) {
      gameOver();
    } else if (state.endless) {
      tone(160, 0.16, "square", 0.07, 0, 110);   // soft "still alive" blip
    } else {
      tone(200, 0.2, "triangle", 0.1, 0, 90);
    }
  }

  // one physics sub-step (half of STEP — anti-tunnelling)
  function subStep(b, h) {
    const g = geom();
    const prevY = b.y;
    b.age += h;
    b.vy += G * h;
    b.x += b.vx * h;
    b.y += b.vy * h;
    b.rot += (b.vx * h) / b.r;

    if (b.y + b.r > g.groundY) {
      b.y = g.groundY - b.r;
      if (Math.abs(b.vy) > 90) sfx.bounce();
      b.vy = -b.vy * 0.42;
      b.vx *= 0.68;
      if (Math.abs(b.vy) < 110) b.vy = 0;
    }
    if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.6; }
    if (b.x + b.r > iw) { b.x = iw - b.r; b.vx = -Math.abs(b.vx) * 0.6; }
    if (b.y - b.r < 0) { b.y = b.r; b.vy = Math.abs(b.vy) * 0.6; }

    // backboard (both sides)
    const boardX = g.hoopX + g.rimR + 2;
    const boardTop = g.rimY - 52 * S;
    const boardBot = g.rimY + 10 * S;
    if (b.vx > 0 && b.x + b.r > boardX && b.x - b.r < boardX + g.boardW && b.y > boardTop && b.y < boardBot) {
      b.x = boardX - b.r;
      b.vx = -Math.abs(b.vx) * 0.55;
      b.boardTouched = true;
      sfx.bounce();
    } else if (b.vx < 0 && b.x + b.r > boardX && b.x - b.r < boardX + g.boardW && b.y > boardTop && b.y < boardBot) {
      b.x = boardX + g.boardW + b.r;
      b.vx = Math.abs(b.vx) * 0.55;
      b.boardTouched = true;
      sfx.bounce();
    }

    // rim posts
    for (const sx of [-1, 1]) {
      const cx = g.hoopX + sx * g.rimR, cy = g.rimY, pr = Math.max(2, 2.5 * S);
      const dx = b.x - cx, dy = b.y - cy;
      const d = Math.hypot(dx, dy);
      if (d < b.r + pr && d > 0) {
        const nx = dx / d, ny = dy / d;
        b.x = cx + nx * (b.r + pr);
        b.y = cy + ny * (b.r + pr);
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) {
          b.vx -= 1.35 * vn * nx;
          b.vy -= 1.35 * vn * ny;
          b.rimTouched = true;
          sfx.rim();
        }
      }
    }

    // pass through the hoop from above
    if (!b.scored && prevY < g.rimY && b.y >= g.rimY && Math.abs(b.x - g.hoopX) < g.rimR - 4 && b.vy > 0) {
      b.scored = true;
      b.scoredAt = state.t;
      onScore(!b.rimTouched && !b.boardTouched);
    }
  }

  function stepBall(b, fdt) {
    const g = geom();
    // ON FIRE flames
    if (state.onFire && Math.random() < fdt * 30) {
      state.parts.push({
        x: b.x + (Math.random() * 8 - 4), y: b.y + (Math.random() * 8 - 4),
        vx: -b.vx * 0.05, vy: -40 * S - Math.random() * 30 * S,
        t: 0, life: 0.3 + Math.random() * 0.2,
        color: Math.random() < 0.5 ? "#ffd166" : "#ff5147", s: 1,
      });
    }
    subStep(b, fdt / 2);
    if (state.ball) subStep(b, fdt / 2);

    // score: clear the ball quickly, no rebounds
    if (b.scored && state.t - b.scoredAt > 0.6) { state.ball = null; return; }
    // miss: as soon as the ball rests (or takes too long)
    const onFloor = Math.abs(b.y + b.r - g.groundY) < 1 && b.vy === 0;
    if (!b.scored) {
      if (onFloor && Math.hypot(b.vx, b.vy) < 40) {
        b.restT += fdt;
        if (b.restT > 0.25) { onMiss(); state.ball = null; return; }
      } else {
        b.restT = 0;
      }
      if (b.age > 3.2) { onMiss(); state.ball = null; return; }
    }
  }

  /* ---------- input ---------- */
  const DEG = Math.PI / 180;
  function updateAim(e) {
    const p = toGame(e);
    const g = geom();
// angle from a FIXED shoulder: the arm rotates with the aim,
// so measuring from the hand creates a feedback loop (the aim jitters)
    const sx = g.px, sy = g.groundY - 82 * S;
// A touchscreen reports pointermove for a finger that merely rests on the glass,
// a pixel back and forth. Counting every event as "the player is still aiming"
// kept the charge timer from ever expiring on a phone, so the power bar never
// filled. Only a real move (more than AIM_STILL px) pauses the charge.
    const prev = state.aim.pt;
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > AIM_STILL) {
      state.lastAimMove = state.t;
      state.aim.pt = p;
    }
    state.aim.ang = clamp(Math.atan2(p.y - sy, p.x - sx), -85 * DEG, -25 * DEG);
  }

  // Where the slingshot gesture started, in canvas px.
  let sling = null;
  // A full-charge pull: a sixth of the screen width, so a thumb never has to
  // travel to the far edge of a phone.
  const dragFull = () => clamp(iw * 0.16, 26, 64);
  function slingAim(e) {
    const p = toGame(e);
    const dx = p.x - sling.x0, dy = p.y - sling.y0;
    const pull = Math.hypot(dx, dy);
    state.aim.power = clamp(pull / dragFull(), 0, 1);
    // a very short pull keeps the previous angle instead of snapping to noise
    if (pull > 4) state.aim.ang = clamp(Math.atan2(dy, dx), -85 * DEG, -25 * DEG);
  }
  canvas.addEventListener("pointerdown", (e) => {
    ensureAudio();
    if (state.scene === "title") { startRun(); return; }
    if (state.scene === "intro") { state.scene = "play"; state.sceneT = 0; return; }
    if (state.scene === "clear") { nextStage(); return; }
    if (state.scene === "continue") { continueRun(); return; }
    if (state.scene === "over") return;
    // play
    e.preventDefault();
    const canShoot = !state.ball || state.ball.scored;
    if (e.pointerType !== "mouse") {
      // Touch: a slingshot. The drag from where the finger landed gives both the
      // direction and the strength, so nothing has to be held perfectly still,
      // and the arm does not jump to the finger the moment it lands.
      if (canShoot && state.clearT < 0 && !state.aim.down) {
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        const p = toGame(e);
        sling = { x0: p.x, y0: p.y };
        state.aim.down = true;
        state.aim.sling = true;
        state.aim.power = 0;
      }
      return;
    }
    updateAim(e);
    if (canShoot && state.clearT < 0 && !state.aim.down) {
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      state.aim.down = true;
      state.aim.sling = false;
      state.aim.power = 0;
      state.aim.pt = null;         // a fresh press starts its own "resting" clock
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (state.scene !== "play") return;
    if (state.aim.down && state.aim.sling) { slingAim(e); return; }
    updateAim(e);
  });
  function release(e) {
// the pointer has not moved since the last event: keep the angle,
// otherwise the arm shifts and the shot leaves off the aimed arc
    if (state.scene === "play" && state.aim.down) {
      // a tap on a touchscreen is not a throw: without a real pull nothing flies
      if (state.aim.sling && state.aim.power < TAP_POWER) {
        state.aim.down = false;
        state.aim.power = 0;
        sling = null;
        return;
      }
      shoot();
    }
    state.aim.down = false;
    sling = null;
  }
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", () => { state.aim.down = false; sling = null; });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  let resetArmed = -10;
  restartBtn.addEventListener("click", () => {
    ensureAudio();
    if (state.scene === "play" && state.t - resetArmed > 2) {
      resetArmed = state.t;
      const g = geom();
      popup("RESET? TAP AGAIN", iw / 2, Math.max(30, g.rimY - 90 * S), "#ffd166");
      return;
    }
    bumpHi();
    toTitle();
  });
  muteBtn.addEventListener("click", () => {
    ensureAudio();
    state.muted = !state.muted;
    localStorage.setItem(MUTE_KEY, state.muted ? "1" : "0");
    syncIconButtons();
  });
  musicBtn.addEventListener("click", () => {
    ensureAudio();
    state.musicOn = !state.musicOn;
    localStorage.setItem(MUSIC_KEY, state.musicOn ? "1" : "0");
    syncIconButtons();
  });
  function toggleHints() {
    state.hints = !state.hints;
    localStorage.setItem(HINTS_KEY, state.hints ? "1" : "0");
    syncIconButtons();
  }
  hintBtn.addEventListener("click", toggleHints);
  function syncEndlessBtn() {
    endlessBtn.classList.toggle("on", state.endless);
    endlessBtn.setAttribute("aria-pressed", String(state.endless));
  }
  function toggleEndless() {
    state.endless = !state.endless;
    localStorage.setItem(ENDLESS_KEY, state.endless ? "1" : "0");
    syncEndlessBtn();
    tone(state.endless ? 880 : 440, 0.09, "square", 0.08);
  }
  endlessBtn.addEventListener("click", () => { ensureAudio(); toggleEndless(); });
  syncEndlessBtn();
  window.addEventListener("keydown", (e) => {
    if (e.key === "h" || e.key === "H") toggleHints();
    if (e.key === "e" || e.key === "E") toggleEndless();
  });

  /* ---------- drawing ---------- */
  function px(x, y, w, h, c) {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h));
  }
  // two fonts: chunky arcade display for titles, Silkscreen for everything else
  const FONT_UI = 'Silkscreen, "Press Start 2P", monospace';
  const FONT_DISPLAY = '"Press Start 2P", monospace';

  function text(str, x, y, size, color, opts = {}) {
    const { align = "center", shadow = "#000", font = FONT_UI } = opts;
    const limit = align === "left" ? iw - x - 4 : align === "right" ? x - 4 : iw - 8;
    let px0 = Math.max(5, Math.round(size));
    ctx.font = `${px0}px ${font}`;
    // auto-shrink: text must never overflow the screen (critical on a narrow phone)
    const w = ctx.measureText(str).width;
    if (w > limit && w > 0) {
      px0 = Math.max(5, Math.floor(px0 * limit / w));
      ctx.font = `${px0}px ${font}`;
    }
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    const off = Math.max(1, Math.round(px0 / 8));
    if (shadow) { ctx.fillStyle = shadow; ctx.fillText(str, x + off, y + off); }
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawBg() {
    const grad = ctx.createLinearGradient(0, 0, 0, ih);
    grad.addColorStop(0, "#181230");
    grad.addColorStop(0.55, "#0d0a12");
    grad.addColorStop(1, "#0a0708");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, iw, ih);
    for (const st of stars) px(st.x, st.y, st.s, st.s, st.c);
  }

  // Sideline camera: the court runs left -> right, the player is on the left and
  // the basket on the right. So the key grows to the LEFT of the basket and the
  // three-point arc is the left half of an ellipse around it, not a bowl
  // spreading into the depth of the screen.
  function drawCourt(g) {
    const top = g.groundY;
    const band = Math.max(12, ih - top);   // visible floor height
    const dep = (d) => top + band * d;     // 0 = horizon, 1 = front edge
    const vpx = iw * 0.5;                  // vanishing point of the depth lines
    const hx = g.hoopBaseX;                // static basket line: markings never swing

    // --- parquet
    const grad = ctx.createLinearGradient(0, top, 0, ih);
    grad.addColorStop(0, "#4e2e23");
    grad.addColorStop(0.45, "#3a2119");
    grad.addColorStop(1, "#241318");
    ctx.fillStyle = grad;
    ctx.fillRect(0, top, iw, band);

    // planks run along the court: horizontal seams, denser near the horizon
    for (let k = 1; k <= 7; k++) {
      const d = Math.pow(k / 7, 1.75);
      px(0, dep(d), iw, 1, "rgba(16,7,9,0.5)");
      px(0, dep(d) + 1, iw, 1, "rgba(255,232,214,0.10)");
    }
    // plank ends run across the court, so they converge to the vanishing point
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(16,7,9,0.32)";
    for (let i = -4; i <= 4; i++) {
      const xb = vpx + i * (iw / 4.2);
      ctx.beginPath();
      ctx.moveTo(vpx + (xb - vpx) * 0.06, dep(0.02));
      ctx.lineTo(xb, ih);
      ctx.stroke();
    }

    // horizon edge of the floor
    px(0, top - 1, iw, 2, "rgba(255,246,232,0.30)");
    px(0, top + 1, iw, 1, "rgba(0,0,0,0.5)");

    const lw = Math.max(1.3, 1.7 * S);
    const cy = dep(0.37);                  // basket's floor point in the visible depth
    const keyLen = Math.min(64 * S, hx * 0.62);  // baseline -> free-throw line
    const keyDepth = band * 0.24;          // how wide the key reads across the court
    const ftX = hx - keyLen;

    // --- the key (paint): a band running from the baseline towards mid-court
    ctx.beginPath();
    ctx.moveTo(hx, cy - keyDepth);
    ctx.lineTo(ftX, cy - keyDepth * 0.84);
    ctx.lineTo(ftX, cy + keyDepth * 0.84);
    ctx.lineTo(hx, cy + keyDepth);
    ctx.closePath();
    ctx.fillStyle = "rgba(216,31,26,0.26)";
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = "rgba(255,246,232,0.34)";
    ctx.stroke();

    // --- baseline under the board, running across the court
    px(hx + g.rimR * 0.7, cy - keyDepth * 1.25, Math.max(1, 1.6 * S), keyDepth * 2.5, "rgba(255,246,232,0.20)");

    // --- free-throw line and its circle
    ctx.lineWidth = lw;
    ctx.strokeStyle = "rgba(255,246,232,0.30)";
    ctx.beginPath();
    ctx.moveTo(ftX, cy - keyDepth * 0.84);
    ctx.lineTo(ftX, cy + keyDepth * 0.84);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(ftX, cy, keyDepth * 0.9, keyDepth * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    // --- three-point arc: left half of an ellipse around the basket
    const r3 = Math.max(30 * S, hx - g.px + 12 * S);
    ctx.lineWidth = Math.max(1.8, 2.2 * S);
    ctx.strokeStyle = "rgba(255,96,82,0.8)";
    ctx.beginPath();
    ctx.ellipse(hx, cy, r3, band * 0.30, 0, Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();

    // shadows on the parquet
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath(); ctx.ellipse(g.px, top + 3 * S, 13 * S, 4 * S, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 3; i++) {
      const t = i / 3;
      ctx.fillStyle = `rgba(216,31,26,${0.09 * (1 - t)})`;
      ctx.beginPath();
      ctx.ellipse(hx - 6 * S, cy, (0.10 - t * 0.025) * iw, (0.5 - t * 0.12) * keyDepth, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawHoop(g) {
    const boardX = g.hoopX + g.rimR + 2;
    const boardW = g.boardW;
    const boardH = 62 * S;
    const boardTop = g.rimY - 52 * S;
    // static pole with a cantilever arm: the rig swings, the pole never stretches
    const rimBase = rimYBase();
    const poleX = Math.min(iw - 5.5 * S, g.hoopBaseX + g.boardW + 9 * S);
    const poleTop = rimBase - 78 * S;
    px(poleX, poleTop, Math.max(2, 3.4 * S), g.groundY - poleTop, "#3f3f55");
    px(poleX - 4 * S, g.groundY - 4 * S, Math.max(5, 9 * S), 4 * S, "#2b2b3a");
    const armY = boardTop + boardH * 0.44;
    const armFrom = Math.min(boardX + boardW, poleX);
    px(armFrom, armY, Math.max(2, poleX - boardX - boardW + 2 * S), Math.max(2, 3 * S), "#50506a");
    px(boardX, boardTop, boardW, boardH, "#e8e8f0");
    ctx.strokeStyle = "#c9c9d2";
    ctx.lineWidth = 2;
    ctx.strokeRect(boardX, boardTop, boardW, boardH);
    ctx.strokeStyle = "#d81f1a";
    ctx.strokeRect(boardX + 2, boardTop + 2, boardW - 4, boardH - 4);
    const ts = Math.min(16 * S, boardW - 6);
    ctx.lineWidth = 2;
    ctx.strokeRect(boardX + boardW / 2 - ts / 2, g.rimY - ts - 4 * S, ts, ts);

    // net: about one rim diameter deep, tapering to the rim radius / 2
    const sag = state.netT * 12 * S;
    const topY = g.rimY + 3, botY = g.rimY + 30 * S + sag;
    const botHalf = g.rimR * 0.5;
    ctx.strokeStyle = "rgba(255,255,255,0.46)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const xTop = g.hoopX - g.rimR * 0.92 + t * g.rimR * 1.84;
      const xBot = g.hoopX - botHalf + t * botHalf * 2;
      ctx.beginPath();
      ctx.moveTo(xTop, topY);
      ctx.quadraticCurveTo((xTop + xBot) / 2, (topY + botY) / 2 + sag * 0.5, xBot, botY);
      ctx.stroke();
    }
    for (let j = 1; j <= 3; j++) {
      const t = j / 4;
      const y = topY + (botY - topY) * t;
      const half = g.rimR - (g.rimR - botHalf) * t;
      ctx.beginPath();
      ctx.moveTo(g.hoopX - half, y + sag * t);
      ctx.lineTo(g.hoopX + half, y + sag * t);
      ctx.stroke();
    }

    // rim: front edge plus a darker back edge, so it reads as a hoop, not a stick
    ctx.strokeStyle = "#c94f22";
    ctx.lineWidth = Math.max(2, 4 * S);
    ctx.beginPath();
    ctx.moveTo(g.hoopX - g.rimR, g.rimY + 3 * S);
    ctx.lineTo(g.hoopX + g.rimR, g.rimY + 3 * S);
    ctx.stroke();
    ctx.strokeStyle = "#ff7b45";
    ctx.lineWidth = Math.max(2.5, 4.6 * S);
    ctx.beginPath();
    ctx.moveTo(g.hoopX - g.rimR, g.rimY);
    ctx.lineTo(g.hoopX + g.rimR, g.rimY);
    ctx.stroke();
    // rim ends and the bracket that ties the rim to the board
    for (const sx of [-1, 1]) px(g.hoopX + sx * g.rimR - 1.5 * S, g.rimY - 2.5 * S, 3 * S, 3 * S, "#ff7b45");
    px(g.hoopX + g.rimR, g.rimY - 1.5 * S, g.boardW * 0.55, 3 * S, "#ff7b45");
  }

  // Pixel sprite: every shape is a whole number of cells, so the player keeps
  // the same blocky pixel size as the court instead of smooth arcs.
  function drawPlayer(g) {
    const x = g.px, y = g.groundY;
    const c = 2 * S;                                  // sprite cell
    const skin = "#f0c090", skinDark = "#cf9a6b";
    const jersey = "#d81f1a", jerseyDark = "#9e130f", trim = "#f7f7fb";
    const shorts = "#22305c", shortsDark = "#18223f";
    const shoe = "#f7f7fb", sole = "#a8aec6", sock = "#e8e8f2";
    const hair = "#2e1b12";

    // --- pose: squat while charging, hop + follow-through right after the release
    const charge = state.aim.down ? state.aim.power : 0;
    const anim = state.anim;
    const ap = anim ? clamp(anim.t / anim.dur, 0, 1) : 1;
    const hop = anim ? Math.sin(Math.PI * ap) * 7 * S : 0;
    const feetY = y - hop;                       // the feet leave the floor on the hop
    const squat = charge * 2.2 * S;              // body sinks while the shot charges
    const dCells = squat / c;

    // B = body part (follows hop + squat), L = anchored at the feet
    const B = (cx, cy, w, h, col) => px(x + cx * c, feetY + (cy + dCells) * c, w * c, h * c, col);
    const L = (cx, cy, w, h, col) => px(x + cx * c, feetY + cy * c, w * c, h * c, col);

    // --- shadow under the feet: shrinks as the player lifts off
    const shScale = 1 - (hop / (7 * S)) * 0.35;
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath(); ctx.ellipse(x, y + 1 * S, 11 * S * shScale, 3 * S * shScale, 0, 0, Math.PI * 2); ctx.fill();

    // --- shoes + soles
    L(-7, -4, 6, 3, shoe);  L(1, -4, 6, 3, shoe);
    L(-7, -1, 6, 1, sole);  L(1, -1, 6, 1, sole);
    // --- socks
    L(-5, -8, 4, 4, sock);  L(1, -8, 4, 4, sock);
    // --- shins: shorten as the player crouches
    const shinTop = -16 + dCells, shinH = Math.max(0.6, 8 - dCells);
    L(-5, shinTop, 4, shinH, skin); L(1, shinTop, 4, shinH, skin);
    L(-5, shinTop, 1, shinH, skinDark); L(4, shinTop, 1, shinH, skinDark);
    // --- shorts
    B(-6, -22, 12, 6, shorts);
    B(-1, -22, 2, 6, shortsDark);
    B(-6, -22, 1, 6, trim); B(5, -22, 1, 6, trim);
    B(-6, -16, 12, 1, shortsDark);                    // hem
    // --- jersey
    B(-6, -40, 12, 18, jersey);
    B(-6, -40, 1, 18, trim); B(5, -40, 1, 18, trim);
    B(-6, -23, 12, 1, jerseyDark);                    // waist shading
    B(-2, -40, 4, 1, jerseyDark);                     // collar
    // --- shoulders + neck
    B(-5, -41, 4, 1, skin); B(1, -41, 4, 1, skin);
    B(-1, -43, 2, 2, skin);
    // --- head
    B(-3, -52, 6, 1, skin);                           // crown
    B(-4, -51, 8, 1, skin);
    B(-4, -50, 8, 6, skin);                           // face block
    B(-3, -44, 6, 1, skin);                           // chin
    B(-4, -50, 1, 6, skinDark);                       // cheek shade
    // --- hair + headband
    B(-3, -52, 6, 1, hair);
    B(-4, -49, 8, 2, jersey);
    B(-4, -47, 1, 1, jersey); B(3, -47, 1, 1, jersey); // band tails
    // --- eye and brow, facing the basket
    B(2, -46, 1, 1, hair);
    B(1, -48, 3, 1, hair);
    // --- number on the chest
    text("23", x, feetY - 58 * S + squat, 8 * S, trim, { shadow: null });

    // --- arm: chunky pixel steps from the shoulder to the hand
    const h = hand();                              // physics anchor, keeps aiming exact
    const shX = x, shY = feetY - 82 * S + squat;    // shoulder follows hop + squat
    let handX = h.x, handY = h.y;
    if (anim) {                                     // follow-through: hand flicks up and out
      const flick = Math.sin(Math.PI * Math.min(1, ap * 1.35));
      const ang = state.aim.ang - 0.34 * flick;
      const len = 46 * S * (1 + 0.12 * flick);
      handX = shX + Math.cos(ang) * len;
      handY = shY + Math.sin(ang) * len;
    }
    const ax = shX + 5 * S, ay = shY + 4 * S;
    const steps = 22;
    const half = 1.5 * S;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const hx0 = ax + (handX - ax) * t, hy0 = ay + (handY - ay) * t;
      const w = half * (1.15 - 0.25 * t);          // taper towards the wrist
      px(hx0 - w, hy0 - w, w * 2, w * 2, t > 0.88 ? skinDark : skin);
    }
    // --- fist at the end of the arm keeps the limb from reading as a stick
    const fw = 2.4 * S;
    px(handX - fw, handY - fw, fw * 2, fw * 2, skin);
    px(handX - fw, handY + fw - 1 * S, fw * 2, 1.2 * S, skinDark);

    if (state.onFire) {
      px(x - 20 * S, feetY - 122 * S, 40 * S, 8 * S, "#ff5147");
      text("HOT", x, feetY - 115 * S, 7 * S, "#ffd166", { shadow: null });
    }
  }

  function drawBall(x, y, r, rot, fire) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = fire ? "#ff9d2e" : "#f5842a";
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#7a3c10";
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r, 0); ctx.lineTo(r, 0);
    ctx.moveTo(0, -r); ctx.lineTo(0, r);
    ctx.moveTo(-r * 0.72, -r * 0.72); ctx.quadraticCurveTo(0, -r * 0.25, r * 0.72, -r * 0.72);
    ctx.moveTo(-r * 0.72, r * 0.72); ctx.quadraticCurveTo(0, r * 0.25, r * 0.72, r * 0.72);
    ctx.stroke();
    ctx.restore();
    px(x - r * 0.45, y - r * 0.5, Math.max(1, r * 0.25), Math.max(1, r * 0.25), "rgba(255,255,255,0.7)");
  }

  // preview matches the physics: same fixed step
  function simulateArc(v, drawEvery, color, maxSteps) {
    const g = geom();
    const h = hand();
    let x = h.x, y = h.y, vx = Math.cos(state.aim.ang) * v, vy = Math.sin(state.aim.ang) * v;
    const d = Math.max(1, Math.round(1.6 * S));
    for (let i = 0; i < (maxSteps || 264); i++) {
      vy += G * STEP;
      x += vx * STEP;
      y += vy * STEP;
      if (y > g.groundY - g.ballR) break;
      if (i % drawEvery === 0) px(x, y, d, d, color);
    }
  }

  function drawTrajectory() {
    if (state.scene !== "play" || !state.aim.down || !state.hints) return;
    const tutorial = state.stage === 1 && state.baskets < 2;
    if (tutorial) {
      // green "perfect" arc — tutorial on the first shot
      simulateArc(perfectSpeed(state.aim.ang), 8, "rgba(123,241,168,0.6)");
    }
    simulateArc(perfectSpeed(state.aim.ang) * (0.82 + 0.24 * state.aim.power), 4, "rgba(255,255,255,0.4)");
  }

  function drawPowerBar(g) {
    if (state.scene !== "play" || !state.aim.down) return;
    const cells = 10;
    const cw = Math.max(3, 4.5 * S), ch = Math.max(4, 7 * S);
    const x0 = g.px - (cells * cw) / 2, y0 = g.groundY - 128 * S;
    text("POWER", g.px, y0 - 4, 6 * S, "#8a8a99", { shadow: null });
    const filled = Math.ceil(state.aim.power * cells);
    for (let i = 0; i < cells; i++) {
      const on = i < filled;
      px(x0 + i * cw, y0, cw - 1, ch, !on ? "#26263a" : i < 5 ? "#7bf1a8" : i < 8 ? "#ffd166" : "#ff5147");
    }
    // green "perfect power" zone — only while hints are on
    if (state.hints) {
      ctx.strokeStyle = "rgba(123,241,168,0.8)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 7 * cw - 1, y0 - 2, cw + 1, ch + 4);
    }
  }

  function drawHeart(x, y, filled, onColor) {
    const H = ["0110110", "1111111", "1111111", "0111110", "0011100", "0001000"];
    const c = 2 * S;
    for (let r = 0; r < H.length; r++) {
      for (let q = 0; q < 7; q++) {
        if (H[r][q] === "1") px(x + q * c, y + r * c, c, c, filled ? (onColor || "#ff5147") : "#3a3a4d");
      }
    }
  }

  function drawPlayHUD(g) {
    // The canvas is low-res and blown up by the browser (a phone halves the
    // resolution, ratio 2), so a glyph of N canvas pixels lands at N * ratio
    // screen pixels. Size the HUD from that ratio instead of a fixed 5 px: on a
    // narrow screen the top row used to come out 4 pixels tall. A narrow canvas
    // has no room for three labels in one row, so there they stack 2x2.
    const ratio = Math.max(1, canvas.clientWidth / Math.max(1, iw));
    const narrow = iw < 220;
    // At least 7 px: below that the Silkscreen glyph loses its cap to 3-4 pixel
    // rows and the HUD stops reading, whatever the screen it lands on.
    const f = clamp(Math.round(18 / ratio), 7, 9);
    const top = f + 3;
    const rowStep = f + 4;
    let hudBottom;
    if (narrow) {
      text("SCORE " + pad(state.score), 4, top, f, "#ffd166", { align: "left" });
      text("STAGE " + pad2(state.stage), iw - 4, top, f, "#fff", { align: "right" });
      text("HI " + pad(state.hi), 4, top + rowStep, f, "#7bf1ff", { align: "left" });
      text("BASKETS " + state.baskets + "/" + needFor(state.stage), iw - 4, top + rowStep, f, "#c9c9d2", { align: "right" });
      hudBottom = top + rowStep;
    } else {
      text("SCORE " + pad(state.score), 4, top, f, "#ffd166", { align: "left" });
      text("HI " + pad(state.hi), iw / 2, top, f, "#7bf1ff");
      text("STAGE " + pad2(state.stage), iw - 4, top, f, "#fff", { align: "right" });
      text("BASKETS " + state.baskets + "/" + needFor(state.stage), iw - 4, top + rowStep, f, "#c9c9d2", { align: "right" });
      hudBottom = top;
    }
    const heartCol = state.endless ? "#ffd166" : "#ff5147";
    const heartsY = narrow ? hudBottom + 8 : 16;
    for (let i = 0; i < 3; i++) drawHeart(4 + i * 18 * S, heartsY, i < state.lives, heartCol);
    const hy = heartsY + 12 * S + 10;
    let ty = hy;
    if (state.endless) {
      text("ENDLESS", 4, ty, f, "#7bf1a8", { align: "left" });
      ty += f + 5;
    }
    if (state.onFire) text("ON FIRE x2", 4, ty, f, "#ff5147", { align: "left" });
    else if (state.combo > 0) text("COMBO " + state.combo + "/3", 4, ty, f, "#ffd166", { align: "left" });
  }

  function drawPopups(dt) {
    for (const p of state.popups) {
      p.t += dt;
      ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
      const y = p.y - p.t * 34 * S;
      text(p.txt, p.x, y, 8 * S, p.color);
    }
    ctx.globalAlpha = 1;
    state.popups = state.popups.filter((p) => p.t < p.life);
  }

  function stepParts(dt) {
    for (const p of state.parts) {
      p.t += dt;
      p.vy += G * 0.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      px(p.x, p.y, p.s, p.s, p.color);
    }
    state.parts = state.parts.filter((p) => p.t < p.life);
  }

  /* ---------- scenes ---------- */
  const blink = (hz = 2) => Math.floor(state.t * hz) % 2 === 0;

  function drawTitle() {
    drawBg();
    const cx = iw / 2;
    text("HI-SCORE " + pad(state.hi), cx, 15, 7, "#7bf1ff");

    // --- help block: one thing per row, laid out from the bottom up, so the
    //     lines can never overlap whatever the shape of the screen is
    let lines = [
      [coarse ? "SWIPE FROM THE BALL TO SHOOT" : "MOUSE / FINGER TO AIM", "#e6e6f0"],
      [coarse ? "THE LONGER THE SWIPE, THE HARDER" : "HOLD TO CHARGE, RELEASE TO SHOOT", "#e6e6f0"],
      ["3 SWISHES IN A ROW = ON FIRE x2", "#ffb347"],
      [coarse ? "? ICON = HINTS   ENDLESS BELOW" : "H: HINTS   E: ENDLESS", state.endless ? "#7bf1a8" : "#b6b6c8"],
      ["© 1987 B-BALL COIN-OP", "#8f8fa2"],
    ];
    let hs = clamp(Math.round(iw / 34), 6, 8);
    const widest = () => {
      ctx.font = `${hs}px ${FONT_UI}`;
      return Math.max(...lines.map((l) => ctx.measureText(l[0]).width));
    };
    while (hs > 5 && widest() > iw - 12) hs--;
    const lineH = () => Math.round(hs * 1.7) + 3;
    const blockMax = Math.max(30, ih * 0.36);
    while (lines.length > 3 && lines.length * lineH() > blockMax) lines.pop();  // drop the copyright, then the keys
    while (lines.length * lineH() > blockMax && hs > 5) hs--;
    const hudCanvas = Math.round(hudBand * ih / Math.max(1, canvas.clientHeight || ih));
    let y = ih - hudCanvas - 4;
    for (let i = lines.length - 1; i >= 0; i--) {
      text(lines[i][0], cx, y, hs, lines[i][1]);
      y -= lineH();
    }
    const helpTop = y + lineH();       // nothing may be drawn below this line

    // --- marquee block, centred in the space the help block leaves free
    const top = 24, bot = Math.max(top + 30, helpTop - 8);   // 24 clears the HI-SCORE row
    const avail = bot - top;
    let big = clamp(Math.round(Math.min(iw * 0.095, avail * 0.23)), 8, 26);
    let ballR = clamp(Math.round(Math.min(iw, ih) * 0.055), 5, 14);
    const groupH = () => big * 2.85 + ballR * 2 + (ballR ? 18 : 15) + hs;
    if (groupH() > avail) ballR = Math.max(0, Math.round(ballR * 0.6));
    if (groupH() > avail) ballR = 0;                       // the ball goes before the title shrinks
    while (groupH() > avail && big > 8) big--;
    const t0 = top + Math.max(0, (avail - groupH()) * 0.45);
    const b1 = t0 + big, b2 = b1 + big * 1.35;
    text("B-BALL", cx, b1, big, "#ffd166", { shadow: "#d81f1a", font: FONT_DISPLAY });
    text("FUNNY", cx, b2, big, "#7bf1ff", { shadow: "#1d4ed8", font: FONT_DISPLAY });
    const by = b2 + big * 0.5 + ballR + (ballR ? 3 : 0);
    if (ballR) drawBall(cx, by, ballR, state.t * 1.5, false);
    const startY = by + ballR + Math.max(9, hs + 4);
    if (blink()) text("PUSH START BUTTON", cx, startY, Math.max(6, hs + 1), "#fff");
  }

  function drawIntro() {
    drawBg();
    const cx = iw / 2;
    text("STAGE " + pad2(state.stage), cx, ih * 0.4, Math.min(iw * 0.09, 20), "#ffd166", { shadow: "#d81f1a", font: FONT_DISPLAY });
    text(STAGE_NAMES[(state.stage - 1) % STAGE_NAMES.length], cx, ih * 0.52, 7, "#fff");
    text("BASKETS: " + needFor(state.stage), cx, ih * 0.62, 7, "#7bf1a8");
    if (state.stage >= 2) text("THE HOOP IS MOVING!", cx, ih * 0.7, 6, "#ff5147");
    if (state.stage >= 4) text("FASTER AND FARTHER!", cx, ih * 0.7 + 12 * S, 6, "#ff9d2e");
  }

  // the three lives at the bottom of the clear screen, centred as a block: a
  // heart is 7 cells of 2*S, and the row keeps the 18*S pitch of the HUD hearts
  function drawHeartRow(cx, y, lives, onColor) {
    const w = 14 * S, pitch = 18 * S;
    const left = cx - (w + 2 * pitch) / 2;
    for (let i = 0; i < 3; i++) drawHeart(left + i * pitch, y, i < lives, onColor);
  }

  function drawClear() {
    drawBg();
    const cx = iw / 2;
    text("STAGE CLEAR!", cx, ih * 0.36, Math.min(iw * 0.08, 16), "#7bf1a8", { shadow: "#0a3a20", font: FONT_DISPLAY });
    text("BONUS " + state.lastBonus, cx, ih * 0.5, 10, "#ffd166");
    drawHeartRow(cx, ih * 0.6, state.lives);
    if (state.lifeGained) text("+1 LIFE", cx, ih * 0.6 + 16 * S, 7, "#7bf1a8");
    text("SCORE " + pad(state.score), cx, ih * 0.72, 7, "#fff");
  }

  function drawOver() {
    drawBg();
    const cx = iw / 2;
    text("GAME OVER", cx, ih * 0.38, Math.min(iw * 0.1, 22), "#ff5147", { shadow: "#5f0806", font: FONT_DISPLAY });
    if (state.newHi && blink(3)) text("NEW HI-SCORE!", cx, ih * 0.52, 9, "#ffd166");
    text("SCORE " + pad(state.score), cx, ih * 0.64, 9, "#fff");
    text("HI " + pad(state.hi), cx, ih * 0.64 + 16 * S, 7, "#7bf1ff");
  }

  function drawContinue() {
    drawBg();
    const cx = iw / 2;
    const n = clamp(9 - Math.floor(state.sceneT), 0, 9);
    if (n !== state.contShown) {
      state.contShown = n;
      if (n > 0) sfx.tick();
    }
    text("CONTINUE?", cx, ih * 0.28, Math.min(iw * 0.09, 16), "#fff", { shadow: "#d81f1a", font: FONT_DISPLAY });
    text(String(n), cx, ih * 0.55, Math.min(iw * 0.2, 40), "#ffd166", { shadow: "#d81f1a" });
    if (blink()) text("TAP TO CONTINUE", cx, ih * 0.74, 7, "#7bf1a8");
    text("SCORE " + pad(state.score), cx, ih * 0.82, 7, "#fff");
    text("CONTINUE x " + state.continues, cx, ih * 0.9, 6, "#8a8a99");
  }

  function drawPlay(g, dt) {
    drawBg(); // clear the frame, otherwise the ball and popups leave a ghost trail
    drawCourt(g);
    drawHoop(g);
    drawPlayer(g);
    drawTrajectory();
    drawPowerBar(g);
    if (state.ball) drawBall(state.ball.x, state.ball.y, state.ball.r, state.ball.rot, state.onFire);
    else {
      const h = hand();
      drawBall(h.x, h.y, g.ballR, 0, state.onFire);
    }
    stepParts(dt);
    drawPopups(dt);
    drawPlayHUD(g);
  }

  /* ---------- deterministic game loop ---------- */
  function update(fdt) {
    if (state.scene === "play") {
      // hoop motion scales with the stage: speed and amplitude on both axes
      state.hoopPhase += fdt * (0.9 + 0.22 * state.stage);
      const ax = state.stage >= 2 ? Math.min((6 + 3 * state.stage) * S, 26 * S) : 0;
      const base = rimYBase();
      // the board caps upward travel, the floor caps the downward one
      const grow = (8 + 3 * state.stage) * S;
      const ampUp = state.stage >= 3 ? clamp(grow, 0, Math.min(34 * S, base - 52 * S - 6)) : 0;
      const ampDown = state.stage >= 3 ? clamp(grow, 0, Math.min(34 * S, ih * GROUND - base - 64 * S)) : 0;
      // dx only to the left (the board stays on screen), dy up/down with separate limits
      state.hoopOff.dx = -Math.abs(Math.sin(state.hoopPhase * 0.63)) * ax;
      const swing = Math.sin(state.hoopPhase);
      state.hoopOff.dy = swing >= 0 ? swing * ampDown : swing * ampUp;

      if (state.aim.down && !state.aim.sling && state.clearT < 0 && state.t - state.lastAimMove > 0.12) {
        // power grows only after the cursor settles: aiming does not eat the charge.
        // The touch slingshot needs none of this: its power is the length of the pull.
        state.aim.power = Math.min(1, state.aim.power + fdt / 0.75);
      }
      if (state.anim) {
        state.anim.t += fdt;
        if (state.anim.t >= state.anim.dur) state.anim = null;
      }
      if (state.ball) stepBall(state.ball, fdt);
      if (state.clearT >= 0) {
        state.clearT -= fdt;
        if (state.clearT < 0) stageClear();
      }
    } else if (state.scene === "intro") {
      state.sceneT += fdt;
      if (state.sceneT > 1.5) { state.scene = "play"; state.sceneT = 0; }
    } else if (state.scene === "clear") {
      state.sceneT += fdt;
      if (state.sceneT > 2.3) nextStage();
    } else if (state.scene === "over") {
      state.sceneT += fdt;
      if (state.sceneT > 2.4) {
        if (state.continues > 0) { state.scene = "continue"; state.sceneT = 0; state.contShown = 9; }
        else toTitle();
      }
    } else if (state.scene === "continue") {
      state.sceneT += fdt;
      if (state.sceneT > 9.8) toTitle();
    } else if (state.scene === "title") {
      state.sceneT += fdt;
    }
    if (state.netT > 0) state.netT = Math.max(0, state.netT - fdt * 2.2);
    if (state.shake > 0) state.shake = Math.max(0, state.shake - fdt);
  }

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    state.t += dt;
    acc = Math.min(acc + dt, 0.25);
    while (acc >= STEP) {
      update(STEP);
      acc -= STEP;
    }
    scheduleMusic();

    ctx.save();
    if (state.shake > 0) {
      ctx.translate((Math.random() * 2 - 1) * state.shake * 7 * S, (Math.random() * 2 - 1) * state.shake * 7 * S);
    }
    const g = geom();
    switch (state.scene) {
      case "title": drawTitle(); break;
      case "intro": drawIntro(); break;
      case "play": drawPlay(g, dt); break;
      case "clear": drawClear(); break;
      case "over": drawOver(); break;
      case "continue": drawContinue(); break;
    }
    ctx.restore();

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
