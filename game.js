(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const wrap = document.getElementById("screenWrap");
  const hudScore = document.getElementById("hudScore");
  const hudTime = document.getElementById("hudTime");
  const hudBest = document.getElementById("hudBest");
  const overlay = document.getElementById("overlay");
  const overlayText = document.getElementById("overlayText");
  const startBtn = document.getElementById("startBtn");
  const muteBtn = document.getElementById("muteBtn");
  const restartBtn = document.getElementById("restartBtn");

  /* ---------- пиксельный рендер: низкое внутреннее разрешение, апскейл CSS ---------- */
  let iw = 320, ih = 240, P = 4, S = 1;
  let stars = [];
  function resize() {
    const cw = wrap.clientWidth || window.innerWidth;
    const ch = wrap.clientHeight || window.innerHeight;
    P = Math.max(2, Math.round(Math.min(cw, ch) / 230));
    iw = Math.max(160, Math.round(cw / P));
    ih = Math.max(160, Math.round(ch / P));
    canvas.width = iw;
    canvas.height = ih;
    ctx.imageSmoothingEnabled = false;
    S = Math.max(0.55, Math.min(1.3, Math.min(iw, ih) / 230));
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
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(wrap);
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", () => setTimeout(resize, 80));
  resize();

  // перевод экранных координат (CSS px) во внутренние пиксели канваса
  function toGame(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (iw / r.width),
      y: (e.clientY - r.top) * (ih / r.height),
    };
  }

  /* ---------- константы/геометрия (во внутренних пикселях) ---------- */
  const G = 1500;
  const GAME_TIME = 60;
  const BEST_KEY = "bball-funny-best";
  const MUTE_KEY = "bball-funny-muted";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function geom() {
    const m = Math.min(iw, ih);
    const rimR = clamp(m * 0.062, 11, 30);
    const boardW = Math.max(12, 26 * S);
    const hoopX = Math.min(iw * 0.8, iw - rimR - boardW - 6);
    return {
      groundY: ih * 0.87,
      px: Math.max(iw * 0.17, 34 * S + 10),
      hoopX,
      rimY: ih * 0.27,
      rimR,
      ballR: clamp(m * 0.033, 6, 14),
      boardW,
    };
  }

  /* ---------- состояние ---------- */
  const state = {
    mode: "ready", // ready | playing | over
    score: 0,
    best: parseInt(localStorage.getItem(BEST_KEY) || "0", 10) || 0,
    timeLeft: GAME_TIME,
    ball: null,
    aim: { ang: -1.0, down: false, power: 0 },
    popups: [],
    parts: [],
    netT: 0,
    shake: 0,
    muted: localStorage.getItem(MUTE_KEY) === "1",
  };
  hudBest.textContent = state.best;
  muteBtn.textContent = state.muted ? "🔇" : "🔊";

  function hand() {
    const g = geom();
    const shX = g.px, shY = g.groundY - 82 * S;
    const a = state.aim.ang;
    return { x: shX + Math.cos(a) * 50 * S, y: shY + Math.sin(a) * 50 * S };
  }

  function perfectSpeed(ang) {
    const g = geom();
    const h = hand();
    const dx = g.hoopX - h.x;
    const dy = g.rimY - h.y;
    const c = Math.cos(ang);
    const denom = 2 * c * c * (dx * Math.tan(ang) - dy);
    if (denom <= 1) return 2200;
    return Math.sqrt((G * dx * dx) / denom);
  }

  /* ---------- 8-битный звук ---------- */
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
  const sfx = {
    coin: () => { tone(988, 0.07, "square", 0.12); tone(1319, 0.22, "square", 0.12, 0.07); },
    shoot: () => tone(520, 0.13, "square", 0.1, 0, 140),
    bounce: () => tone(150 + Math.random() * 40, 0.05, "square", 0.05),
    rim: () => tone(620, 0.05, "square", 0.07, 0, 480),
    scoreRim: () => { tone(523, 0.08, "square", 0.11); tone(659, 0.12, "square", 0.11, 0.08); },
    scoreSwish: () => { [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.09, "square", 0.11, i * 0.06)); },
    buzzer: () => { tone(98, 0.8, "square", 0.16); tone(92, 0.8, "square", 0.12, 0.02); },
  };

  /* ---------- попапы и частицы ---------- */
  const SCORE_SWISH = ["SWISH!", "ЧИСТО!", "НЕВЕРОЯТНО!", "ДА!"];
  const SCORE_RIM = ["+1", "ЕСТЬ!", "В ТОЧКУ!", "КРАСАВЧИК!"];
  const MISS = ["МИМО...", "КУДА?", "ЕЩЁ РАЗОК!", "НЕ ТУДА!"];
  const rnd = (arr) => arr[(Math.random() * arr.length) | 0];
  function popup(txt, color) {
    const g = geom();
    state.popups.push({ txt, x: g.hoopX, y: g.rimY - 52 * S, t: 0, life: 1.15, color: color || "#fff" });
  }
  function burst(x, y, color, n, spd) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.3 + Math.random() * 0.7) * spd;
      state.parts.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - spd * 0.4,
        t: 0, life: 0.5 + Math.random() * 0.5,
        color, s: Math.random() < 0.5 ? 2 : 1,
      });
    }
  }

  /* ---------- логика ---------- */
  function startGame() {
    ensureAudio();
    sfx.coin();
    state.mode = "playing";
    state.score = 0;
    state.timeLeft = GAME_TIME;
    state.ball = null;
    state.popups = [];
    state.parts = [];
    state.aim.down = false;
    state.aim.power = 0;
    overlay.classList.add("hidden");
    updateHud();
  }

  function endGame() {
    state.mode = "over";
    sfx.buzzer();
    if (state.score > state.best) {
      state.best = state.score;
      localStorage.setItem(BEST_KEY, String(state.best));
    }
    hudBest.textContent = state.best;
    overlayText.innerHTML =
      `ТВОЙ СЧЁТ: <span style="color:#ffd166">${state.score}</span> · РЕКОРД: <span style="color:#7bf1a8">${state.best}</span><br/><br/>` +
      (state.score >= 15 ? "ЛЕГЕНДА ПЛОЩАДКИ!" :
       state.score >= 8 ? "ОЧЕНЬ ДОСТОЙНО!" :
       state.score >= 3 ? "НЕПЛОХО!" : "РАЗМИНКА УДАЛАСЬ!");
    startBtn.textContent = "▶ ЕЩЁ РАЗ";
    overlay.classList.remove("hidden");
  }

  function updateHud() {
    hudScore.textContent = state.score;
    hudTime.textContent = Math.ceil(state.timeLeft);
    hudTime.classList.toggle("low", state.timeLeft <= 10 && state.mode === "playing");
  }

  function shoot() {
    const g = geom();
    const h = hand();
    const v = perfectSpeed(state.aim.ang) * (0.72 + 0.38 * state.aim.power);
    state.ball = {
      x: h.x, y: h.y,
      vx: Math.cos(state.aim.ang) * v,
      vy: Math.sin(state.aim.ang) * v,
      r: g.ballR, rot: 0,
      scored: false, rimTouched: false, restT: 0, age: 0,
    };
    state.aim.down = false;
    state.aim.power = 0;
    sfx.shoot();
  }

  function stepBall(b, dt) {
    const g = geom();
    const prevY = b.y;
    b.age += dt;
    b.vy += G * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += (b.vx * dt) / b.r;

    if (b.y + b.r > g.groundY) {
      b.y = g.groundY - b.r;
      if (Math.abs(b.vy) > 90) sfx.bounce();
      b.vy = -b.vy * 0.55;
      b.vx *= 0.78;
      if (Math.abs(b.vy) < 60) b.vy = 0;
    }
    if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.6; }
    if (b.x + b.r > iw) { b.x = iw - b.r; b.vx = -Math.abs(b.vx) * 0.6; }
    if (b.y - b.r < 0) { b.y = b.r; b.vy = Math.abs(b.vy) * 0.6; }

    // щит
    const boardX = g.hoopX + g.rimR + 2;
    const boardW = g.boardW;
    const boardTop = g.rimY - 52 * S;
    const boardBot = g.rimY + 10 * S;
    if (b.vx > 0 && b.x + b.r > boardX && b.x - b.r < boardX + boardW && b.y > boardTop && b.y < boardBot) {
      b.x = boardX - b.r;
      b.vx = -Math.abs(b.vx) * 0.55;
      sfx.bounce();
    }

    // обод
    for (const sx of [-1, 1]) {
      const cx = g.hoopX + sx * g.rimR, cy = g.rimY, pr = Math.max(2, 3.5 * S);
      const dx = b.x - cx, dy = b.y - cy;
      const d = Math.hypot(dx, dy);
      if (d < b.r + pr && d > 0) {
        const nx = dx / d, ny = dy / d;
        b.x = cx + nx * (b.r + pr);
        b.y = cy + ny * (b.r + pr);
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) {
          b.vx -= 1.7 * vn * nx;
          b.vy -= 1.7 * vn * ny;
          b.rimTouched = true;
          sfx.rim();
        }
      }
    }

    // попадание
    if (!b.scored && prevY < g.rimY && b.y >= g.rimY && Math.abs(b.x - g.hoopX) < g.rimR - 4 && b.vy > 0) {
      b.scored = true;
      state.netT = 1;
      state.shake = 0.3;
      const swish = !b.rimTouched;
      state.score += swish ? 2 : 1;
      popup(swish ? rnd(SCORE_SWISH) : rnd(SCORE_RIM), swish ? "#ffd166" : "#7bf1a8");
      burst(g.hoopX, g.rimY, swish ? "#ffd166" : "#7bf1a8", swish ? 30 : 16, 190 * S);
      if (swish) burst(g.hoopX, g.rimY, "#7bf1ff", 14, 150 * S);
      swish ? sfx.scoreSwish() : sfx.scoreRim();
      updateHud();
    }

    const onFloor = Math.abs(b.y + b.r - g.groundY) < 1 && b.vy === 0;
    if (onFloor && Math.hypot(b.vx, b.vy) < 40) {
      b.restT += dt;
      if (b.restT > 0.45) {
        if (!b.scored) popup(rnd(MISS), "#8a8a99");
        state.ball = null;
      }
    } else {
      b.restT = 0;
    }
    if (b.age > 6) {
      if (!b.scored && b.age > 5.5) popup(rnd(MISS), "#8a8a99");
      state.ball = null;
    }
  }

  /* ---------- ввод ---------- */
  const DEG = Math.PI / 180;
  function updateAim(e) {
    const p = toGame(e);
    const h = hand();
    let ang = Math.atan2(p.y - h.y, p.x - h.x);
    ang = clamp(ang, -85 * DEG, -25 * DEG);
    state.aim.ang = ang;
  }

  canvas.addEventListener("pointerdown", (e) => {
    ensureAudio();
    if (state.mode !== "playing") return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    updateAim(e);
    if (!state.ball) {
      state.aim.down = true;
      state.aim.power = 0;
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (state.mode === "playing") updateAim(e);
  });
  function release(e) {
    if (state.mode === "playing" && state.aim.down && !state.ball) {
      updateAim(e);
      shoot();
    }
    state.aim.down = false;
  }
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", () => { state.aim.down = false; });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  startBtn.addEventListener("click", startGame);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay && state.mode !== "playing") startGame();
  });
  restartBtn.addEventListener("click", startGame);
  muteBtn.addEventListener("click", () => {
    state.muted = !state.muted;
    localStorage.setItem(MUTE_KEY, state.muted ? "1" : "0");
    muteBtn.textContent = state.muted ? "🔇" : "🔊";
  });

  /* ---------- отрисовка (во внутренних пикселях канваса) ---------- */
  function px(x, y, w, h, c) {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h));
  }
  function font(pxSize) {
    ctx.font = `${Math.max(5, Math.round(pxSize))}px "Press Start 2P", monospace`;
  }

  function drawBackground(g) {
    const grad = ctx.createLinearGradient(0, 0, 0, ih);
    grad.addColorStop(0, "#181230");
    grad.addColorStop(0.55, "#0d0a12");
    grad.addColorStop(1, "#0a0708");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, iw, ih);
    // прожектор за кольцом
    for (let i = 0; i < 4; i++) {
      const t = i / 4;
      ctx.fillStyle = `rgba(216,31,26,${0.10 * (1 - t)})`;
      ctx.beginPath();
      ctx.arc(g.hoopX, g.rimY - 20 * S, (0.30 - t * 0.07) * Math.min(iw, ih), 0, Math.PI * 2);
      ctx.fill();
    }
    for (const st of stars) px(st.x, st.y, st.s, st.s, st.c);

    // пол: линия + дизеринг
    px(0, g.groundY, iw, 3, "rgba(255,255,255,0.14)");
    for (let x = 0; x < iw; x += 4) px(x, g.groundY + 4, 2, 1, "rgba(255,255,255,0.06)");
    // разметка площадки
    const m = Math.min(iw, ih);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.beginPath(); ctx.arc(iw / 2, g.groundY, m * 0.16, Math.PI, 0); ctx.stroke(); // центральный круг
    ctx.strokeStyle = "rgba(216,31,26,0.45)";
    ctx.beginPath(); ctx.arc(g.hoopX, g.groundY, m * 0.26, Math.PI, 0); ctx.stroke(); // трёхочковая дуга
    const kw = 24 * S; // "краска" под кольцом
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.beginPath();
    ctx.moveTo(g.hoopX - kw, g.groundY); ctx.lineTo(g.hoopX - kw, g.rimY + 34 * S);
    ctx.moveTo(g.hoopX + kw, g.groundY); ctx.lineTo(g.hoopX + kw, g.rimY + 34 * S);
    ctx.arc(g.hoopX, g.rimY + 34 * S, kw, Math.PI, 0);
    ctx.stroke();
  }

  function drawHoop(g) {
    // стойка
    const boardX = g.hoopX + g.rimR + 2;
    const boardW = g.boardW;
    const boardH = 62 * S;
    const boardTop = g.rimY - 52 * S;
    px(boardX + boardW / 2 - 2 * S, boardTop + boardH, 4 * S, g.groundY - (boardTop + boardH), "#3a3a4d");
    // щит
    px(boardX, boardTop, boardW, boardH, "#e8e8f0");
    ctx.strokeStyle = "#c9c9d2";
    ctx.lineWidth = 2;
    ctx.strokeRect(boardX, boardTop, boardW, boardH);
    ctx.strokeStyle = "#d81f1a";
    ctx.strokeRect(boardX + 2, boardTop + 2, boardW - 4, boardH - 4);
    // квадрат-мишень на щите
    const ts = Math.min(16 * S, boardW - 6);
    ctx.lineWidth = 2;
    ctx.strokeRect(boardX + boardW / 2 - ts / 2, g.rimY - ts - 4 * S, ts, ts);

    // сетка
    const sag = state.netT * 12 * S;
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 1;
    const topY = g.rimY + 3, botY = g.rimY + 46 * S + sag;
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const xTop = g.hoopX - g.rimR + t * g.rimR * 2;
      const xBot = g.hoopX - g.rimR * 0.45 + t * g.rimR * 0.9;
      ctx.beginPath();
      ctx.moveTo(xTop, topY);
      ctx.quadraticCurveTo((xTop + xBot) / 2, (topY + botY) / 2 + sag * 0.6, xBot, botY);
      ctx.stroke();
    }
    for (let j = 1; j <= 3; j++) {
      const t = j / 4;
      const y = topY + (botY - topY) * t;
      const half = g.rimR * (1 - t * 0.55);
      ctx.beginPath();
      ctx.moveTo(g.hoopX - half, y + sag * t);
      ctx.lineTo(g.hoopX + half, y + sag * t);
      ctx.stroke();
    }

    // обод
    ctx.strokeStyle = "#ff6b3d";
    ctx.lineWidth = Math.max(2, 4 * S);
    ctx.beginPath();
    ctx.moveTo(g.hoopX - g.rimR, g.rimY);
    ctx.lineTo(g.hoopX + g.rimR, g.rimY);
    ctx.stroke();
    for (const sx of [-1, 1]) px(g.hoopX + sx * g.rimR - 2, g.rimY - 2, 4, 4, "#ff6b3d");
  }

  function drawPlayer(g) {
    const x = g.px, y = g.groundY;
    const skin = "#e8b98a";
    // ноги
    ctx.strokeStyle = "#1d2b53";
    ctx.lineWidth = Math.max(3, 9 * S);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x - 6 * S, y - 34 * S); ctx.lineTo(x - 9 * S, y - 2 * S);
    ctx.moveTo(x + 6 * S, y - 34 * S); ctx.lineTo(x + 10 * S, y - 2 * S);
    ctx.stroke();
    // кроссовки
    px(x - 18 * S, y - 5 * S, 15 * S, 5 * S, "#f5f5f5");
    px(x + 5 * S, y - 5 * S, 15 * S, 5 * S, "#f5f5f5");
    // красная майка №23
    const jw = 40 * S, jh = 46 * S, jx = x - jw / 2, jy = y - 78 * S;
    px(jx, jy, jw, jh, "#d81f1a");
    ctx.strokeStyle = "#f5f5f5";
    ctx.lineWidth = 2;
    ctx.strokeRect(jx, jy, jw, jh);
    px(jx, jy + jh - 4 * S, jw, 2 * S, "#f5f5f5"); // полоса по низу
    ctx.fillStyle = "#fff";
    font(9 * S);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("23", x, y - 55 * S);
    // голова + повязка
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(x, y - 92 * S, 12 * S, 0, Math.PI * 2); ctx.fill();
    px(x - 12 * S, y - 100 * S, 24 * S, 4 * S, "#d81f1a");
    // рука по прицелу
    const h = hand();
    ctx.strokeStyle = skin;
    ctx.lineWidth = Math.max(3, 7 * S);
    ctx.beginPath();
    ctx.moveTo(x + 10 * S, y - 72 * S);
    ctx.lineTo(h.x, h.y);
    ctx.stroke();
  }

  function drawBall(x, y, r, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = "#f5842a";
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
    // блик-пиксель
    px(x - r * 0.45, y - r * 0.5, Math.max(1, r * 0.25), Math.max(1, r * 0.25), "rgba(255,255,255,0.7)");
  }

  function drawTrajectory() {
    if (state.mode !== "playing" || !state.aim.down || state.ball) return;
    const g = geom();
    const h = hand();
    const v = perfectSpeed(state.aim.ang) * (0.72 + 0.38 * state.aim.power);
    let x = h.x, y = h.y, vx = Math.cos(state.aim.ang) * v, vy = Math.sin(state.aim.ang) * v;
    const d = Math.max(1, Math.round(1.6 * S));
    for (let i = 0; i < 34; i++) {
      const dt = 0.045;
      vy += G * dt;
      x += vx * dt;
      y += vy * dt;
      if (y > g.groundY - g.ballR) break;
      if (i % 3 === 0) px(x, y, d, d, "rgba(255,255,255,0.4)");
    }
  }

  function drawPowerBar(g) {
    if (state.mode !== "playing" || !state.aim.down || state.ball) return;
    const cells = 10;
    const cw = Math.max(3, 4.5 * S), ch = Math.max(4, 7 * S);
    const x0 = g.px - (cells * cw) / 2, y0 = g.groundY - 128 * S;
    font(6 * S);
    ctx.fillStyle = "#8a8a99";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("POWER", g.px, y0 - 4);
    const filled = Math.ceil(state.aim.power * cells);
    for (let i = 0; i < cells; i++) {
      const on = i < filled;
      const c = !on ? "#26263a" : i < 5 ? "#7bf1a8" : i < 8 ? "#ffd166" : "#ff5147";
      px(x0 + i * cw, y0, cw - 1, ch, c);
    }
  }

  function drawPopups(dt) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    font(9 * S);
    for (const p of state.popups) {
      p.t += dt;
      ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
      const y = p.y - p.t * 34 * S;
      ctx.fillStyle = "#000";
      ctx.fillText(p.txt, p.x + 2, y + 2);
      ctx.fillStyle = p.color;
      ctx.fillText(p.txt, p.x, y);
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

  /* ---------- главный цикл ---------- */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    const g = geom();

    if (state.mode === "playing") {
      state.timeLeft -= dt;
      if (state.timeLeft <= 0) {
        state.timeLeft = 0;
        updateHud();
        endGame();
      }
      if (state.aim.down && !state.ball) {
        state.aim.power = Math.min(1, state.aim.power + dt / 0.75);
      }
      if (state.ball) stepBall(state.ball, dt);
      updateHud();
    }
    if (state.netT > 0) state.netT = Math.max(0, state.netT - dt * 2.2);
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);

    ctx.save();
    if (state.shake > 0) {
      ctx.translate((Math.random() * 2 - 1) * state.shake * 7 * S, (Math.random() * 2 - 1) * state.shake * 7 * S);
    }
    drawBackground(g);
    drawHoop(g);
    drawPlayer(g);
    drawTrajectory();
    drawPowerBar(g);
    if (state.ball) drawBall(state.ball.x, state.ball.y, state.ball.r, state.ball.rot);
    else if (state.mode === "playing") {
      const h = hand();
      drawBall(h.x, h.y, g.ballR, 0);
    }
    stepParts(dt);
    drawPopups(dt);
    ctx.restore();

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
