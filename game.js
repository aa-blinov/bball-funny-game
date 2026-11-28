(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const hudScore = document.getElementById("hudScore");
  const hudTime = document.getElementById("hudTime");
  const hudBest = document.getElementById("hudBest");
  const overlay = document.getElementById("overlay");
  const overlayText = document.getElementById("overlayText");
  const startBtn = document.getElementById("startBtn");
  const muteBtn = document.getElementById("muteBtn");
  const restartBtn = document.getElementById("restartBtn");

  /* ---------- размеры ---------- */
  let W = 0, H = 0, S = 1;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    S = Math.max(0.6, Math.min(1.25, Math.min(W, H) / 700));
  }
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", () => setTimeout(resize, 60));
  resize();

  /* ---------- константы/геометрия ---------- */
  const G = 1500;               // гравитация, px/s^2
  const GAME_TIME = 60;
  const BEST_KEY = "bball-funny-best";
  const MUTE_KEY = "bball-funny-muted";

  function geom() {
    const groundY = H * 0.87;
    return {
      groundY,
      px: Math.max(W * 0.17, 56 * S + 20),   // игрок
      hoopX: W * 0.8,                          // кольцо
      rimY: H * 0.27,
      rimR: Math.max(17, Math.min(40, Math.min(W, H) * 0.062)),
      ballR: Math.max(9, Math.min(20, Math.min(W, H) * 0.03)),
    };
  }

  /* ---------- состояние ---------- */
  const state = {
    mode: "ready",            // ready | playing | over
    score: 0,
    best: parseInt(localStorage.getItem(BEST_KEY) || "0", 10) || 0,
    timeLeft: GAME_TIME,
    ball: null,               // летящий мяч или null
    aim: { ang: -1.0, down: false, power: 0, px: 0, py: 0 },
    popups: [],
    netT: 0,
    muted: localStorage.getItem(MUTE_KEY) === "1",
  };
  hudBest.textContent = state.best;
  muteBtn.textContent = state.muted ? "🔇" : "🔊";

  function hand() {
    const g = geom();
    const shX = g.px, shY = g.groundY - 82 * S;      // плечо
    const a = state.aim.ang;
    return {
      x: shX + Math.cos(a) * 50 * S,
      y: shY + Math.sin(a) * 50 * S,
    };
  }

  // идеальная скорость, чтобы при данном угле мяч прошёл через центр кольца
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

  /* ---------- звук (WebAudio) ---------- */
  let AC = null;
  function ensureAudio() {
    if (!AC) {
      try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {}
    }
    if (AC && AC.state === "suspended") AC.resume();
  }
  function tone(freq, dur, type = "sine", vol = 0.12, delay = 0) {
    if (state.muted || !AC) return;
    const t0 = AC.currentTime + delay;
    const o = AC.createOscillator();
    const gn = AC.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    gn.gain.setValueAtTime(vol, t0);
    gn.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(gn).connect(AC.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  const sfx = {
    shoot: () => tone(280, 0.09, "triangle", 0.12),
    bounce: (v) => { if (v > 120) tone(150 + Math.random() * 50, 0.06, "square", 0.06); },
    rim: () => tone(520, 0.07, "square", 0.08),
    score: (swish) => {
      if (swish) { tone(880, 0.1, "sine", 0.14); tone(1174, 0.16, "sine", 0.14, 0.08); }
      else { tone(660, 0.09, "sine", 0.13); tone(880, 0.13, "sine", 0.13, 0.07); }
    },
    buzzer: () => { tone(110, 0.7, "sawtooth", 0.18); tone(116, 0.7, "sawtooth", 0.12, 0.02); },
  };

  /* ---------- попапы ---------- */
  const SCORE_SWISH = ["SWISH! 🔥", "ЧИСТО! ✨", "НЕВЕРОЯТНО! 🤯", "ДА! 💥"];
  const SCORE_RIM = ["+1", "ЕСТЬ! 💪", "В ТОЧКУ! 🎯", "КРАСАВЧИК! 😎"];
  const MISS = ["Мимо 😅", "Куда метишь? 🤨", "Мимо! Ещё разок!", "Рим обиделся 🥲", "Не туда 😂"];
  const rnd = (arr) => arr[(Math.random() * arr.length) | 0];
  function popup(txt, color) {
    const g = geom();
    state.popups.push({ txt, x: g.hoopX, y: g.rimY - 60 * S, t: 0, life: 1.1, color: color || "#fff" });
  }

  /* ---------- игровая логика ---------- */
  function startGame() {
    ensureAudio();
    state.mode = "playing";
    state.score = 0;
    state.timeLeft = GAME_TIME;
    state.ball = null;
    state.popups = [];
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
      `Твой счёт: <b class="red">${state.score}</b> · Рекорд: <b>${state.best}</b><br/><br/>` +
      (state.score >= 15 ? "Легенда площадки! 🏆" :
       state.score >= 8 ? "Очень достойно! 👏" :
       state.score >= 3 ? "Неплохо, но можно лучше! 💪" :
                         "Разминка удалась 😄");
    startBtn.textContent = "🔁 Ещё раз";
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

    // пол
    if (b.y + b.r > g.groundY) {
      b.y = g.groundY - b.r;
      if (Math.abs(b.vy) > 90) sfx.bounce(Math.abs(b.vy));
      b.vy = -b.vy * 0.55;
      b.vx *= 0.78;
      if (Math.abs(b.vy) < 60) b.vy = 0;
    }
    // стены и потолок
    if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.6; }
    if (b.x + b.r > W) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.6; }
    if (b.y - b.r < 0) { b.y = b.r; b.vy = Math.abs(b.vy) * 0.6; }

    // щит (справа от кольца)
    const boardX = g.hoopX + g.rimR + 2;
    const boardW = 9 * S + 4;
    const boardTop = g.rimY - 115 * S;
    const boardBot = g.rimY + 6;
    if (b.vx > 0 && b.x + b.r > boardX && b.x - b.r < boardX + boardW && b.y > boardTop && b.y < boardBot) {
      b.x = boardX - b.r;
      b.vx = -Math.abs(b.vx) * 0.55;
      sfx.bounce(200);
    }

    // обод (две точки)
    for (const sx of [-1, 1]) {
      const cx = g.hoopX + sx * g.rimR, cy = g.rimY, pr = 4 * S + 2;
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

    // попадание: мяч пересекает плоскость кольца сверху вниз между стойками
    if (!b.scored && prevY < g.rimY && b.y >= g.rimY && Math.abs(b.x - g.hoopX) < g.rimR - 5 && b.vy > 0) {
      b.scored = true;
      state.netT = 1;
      const swish = !b.rimTouched;
      state.score += swish ? 2 : 1;
      popup(swish ? rnd(SCORE_SWISH) : rnd(SCORE_RIM), swish ? "#ffd166" : "#7bf1a8");
      sfx.score(swish);
      updateHud();
    }

    // мяч успокоился -> новый бросок
    const onFloor = Math.abs(b.y + b.r - g.groundY) < 1 && b.vy === 0;
    if (onFloor && Math.hypot(b.vx, b.vy) < 40) {
      b.restT += dt;
      if (b.restT > 0.45) {
        if (!b.scored) popup(rnd(MISS), "#9a9aa6");
        state.ball = null;
      }
    } else {
      b.restT = 0;
    }
    if (b.age > 6) { // страховка
      if (!b.scored && b.age > 5.5) popup(rnd(MISS), "#9a9aa6");
      state.ball = null;
    }
  }

  /* ---------- ввод ---------- */
  const DEG = Math.PI / 180;
  function updateAim(e) {
    const h = hand();
    let ang = Math.atan2(e.clientY - h.y, e.clientX - h.x);
    ang = Math.max(-85 * DEG, Math.min(-25 * DEG, ang)); // только вверх-вправо
    state.aim.ang = ang;
    state.aim.px = e.clientX;
    state.aim.py = e.clientY;
  }

  canvas.addEventListener("pointerdown", (e) => {
    ensureAudio();
    if (state.mode !== "playing") return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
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

  /* ---------- отрисовка ---------- */
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawBackground(g) {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#141019");
    grad.addColorStop(0.6, "#0b0b10");
    grad.addColorStop(1, "#120c0a");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // прожектор за кольцом
    const spot = ctx.createRadialGradient(g.hoopX, g.rimY - 40 * S, 10, g.hoopX, g.rimY - 40 * S, Math.min(W, H) * 0.55);
    spot.addColorStop(0, "rgba(216,31,26,0.20)");
    spot.addColorStop(1, "rgba(216,31,26,0)");
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, W, H);

    // разметка площадки
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, g.groundY); ctx.lineTo(W, g.groundY); ctx.stroke();
    ctx.beginPath(); ctx.arc(W / 2, g.groundY, Math.min(W, H) * 0.16, Math.PI, 0); ctx.stroke();
    ctx.strokeStyle = "rgba(216,31,26,0.35)";
    ctx.beginPath(); ctx.arc(g.hoopX, g.groundY, Math.min(W, H) * 0.3, Math.PI, 0); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.beginPath(); ctx.arc(g.hoopX, g.groundY, Math.min(W, H) * 0.3, -0.5, 0.5); ctx.stroke();
  }

  function drawHoop(g) {
    // щит
    const boardX = g.hoopX + g.rimR + 2;
    const boardW = 9 * S + 4;
    const boardTop = g.rimY - 115 * S;
    const boardH = 115 * S;
    ctx.fillStyle = "rgba(240,240,245,0.92)";
    roundRect(boardX, boardTop, boardW, boardH, 3);
    ctx.fill();
    ctx.strokeStyle = "rgba(216,31,26,0.8)";
    ctx.lineWidth = 3 * S;
    ctx.strokeRect(boardX + boardW * 0.15, g.rimY - 34 * S, boardW * 0.7, 26 * S);
    // стойка
    ctx.strokeStyle = "rgba(255,255,255,0.25)";
    ctx.lineWidth = 6 * S;
    ctx.beginPath();
    ctx.moveTo(boardX + boardW / 2, boardTop + boardH);
    ctx.lineTo(boardX + boardW / 2, g.groundY);
    ctx.stroke();

    // сетка
    const sag = state.netT * 16 * S;
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1.6 * S;
    const topY = g.rimY + 3, botY = g.rimY + 52 * S + sag;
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
    ctx.lineWidth = 5 * S;
    ctx.beginPath();
    ctx.moveTo(g.hoopX - g.rimR, g.rimY);
    ctx.lineTo(g.hoopX + g.rimR, g.rimY);
    ctx.stroke();
    ctx.fillStyle = "#ff6b3d";
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(g.hoopX + sx * g.rimR, g.rimY, 4 * S + 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlayer(g) {
    const x = g.px, y = g.groundY;
    const skin = "#e8b98a";
    // ноги
    ctx.strokeStyle = "#1d2b53";
    ctx.lineWidth = 11 * S;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x - 7 * S, y - 36 * S); ctx.lineTo(x - 10 * S, y - 2 * S);
    ctx.moveTo(x + 7 * S, y - 36 * S); ctx.lineTo(x + 11 * S, y - 2 * S);
    ctx.stroke();
    // кроссовки
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.ellipse(x - 12 * S, y - 2 * S, 9 * S, 4.5 * S, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + 13 * S, y - 2 * S, 9 * S, 4.5 * S, 0, 0, Math.PI * 2); ctx.fill();
    // майка (красная, №23)
    ctx.fillStyle = "#d81f1a";
    roundRect(x - 21 * S, y - 80 * S, 42 * S, 48 * S, 10 * S);
    ctx.fill();
    ctx.strokeStyle = "#f5f5f5";
    ctx.lineWidth = 2.5 * S;
    roundRect(x - 21 * S, y - 80 * S, 42 * S, 48 * S, 10 * S);
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.font = `${Math.round(20 * S)}px Anton, "Arial Black", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("23", x, y - 56 * S);
    // голова
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(x, y - 94 * S, 13 * S, 0, Math.PI * 2); ctx.fill();
    // повязка
    ctx.fillStyle = "#d81f1a";
    ctx.fillRect(x - 13 * S, y - 102 * S, 26 * S, 5 * S);
    // рука по направлению прицела
    const h = hand();
    ctx.strokeStyle = skin;
    ctx.lineWidth = 8 * S;
    ctx.beginPath();
    ctx.moveTo(x + 12 * S, y - 74 * S);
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
    ctx.lineWidth = Math.max(1.5, r * 0.12);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r, 0); ctx.lineTo(r, 0);
    ctx.moveTo(0, -r); ctx.lineTo(0, r);
    ctx.moveTo(-r * 0.72, -r * 0.72); ctx.quadraticCurveTo(0, -r * 0.25, r * 0.72, -r * 0.72);
    ctx.moveTo(-r * 0.72, r * 0.72); ctx.quadraticCurveTo(0, r * 0.25, r * 0.72, r * 0.72);
    ctx.stroke();
    ctx.restore();
  }

  function drawTrajectory() {
    if (state.mode !== "playing" || !state.aim.down || state.ball) return;
    const g = geom();
    const h = hand();
    const v = perfectSpeed(state.aim.ang) * (0.72 + 0.38 * state.aim.power);
    let x = h.x, y = h.y, vx = Math.cos(state.aim.ang) * v, vy = Math.sin(state.aim.ang) * v;
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    for (let i = 0; i < 34; i++) {
      const dt = 0.045;
      vy += G * dt;
      x += vx * dt;
      y += vy * dt;
      if (y > g.groundY - g.ballR) break;
      if (i % 3 === 0) {
        ctx.beginPath();
        ctx.arc(x, y, 3.2 * S, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawCharge(g) {
    if (state.mode !== "playing" || !state.aim.down || state.ball) return;
    const h = hand();
    const p = state.aim.power;
    ctx.strokeStyle = `hsl(${120 - 120 * p}, 85%, 55%)`;
    ctx.lineWidth = 5 * S;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(h.x, h.y, g.ballR + 9 * S, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
    ctx.stroke();
  }

  function drawPopups(dt) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const p of state.popups) {
      p.t += dt;
      const a = Math.max(0, 1 - p.t / p.life);
      ctx.globalAlpha = a;
      ctx.font = `${Math.round(30 * S)}px Anton, "Arial Black", sans-serif`;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = "rgba(0,0,0,0.6)";
      ctx.lineWidth = 5;
      const y = p.y - p.t * 46 * S;
      ctx.strokeText(p.txt, p.x, y);
      ctx.fillText(p.txt, p.x, y);
    }
    ctx.globalAlpha = 1;
    state.popups = state.popups.filter((p) => p.t < p.life);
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

    drawBackground(g);
    drawHoop(g);
    drawPlayer(g);
    drawTrajectory();
    drawCharge(g);
    if (state.ball) {
      drawBall(state.ball.x, state.ball.y, state.ball.r, state.ball.rot);
    } else if (state.mode === "playing") {
      const h = hand();
      drawBall(h.x, h.y, g.ballR, 0);
    }
    drawPopups(dt);

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
