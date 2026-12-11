/* ==========================================================
   WallSpray - interactive spray paint simulator
   Interactive Digital Artefact Project (UFCFLL-30-2)

   Areas combined:
   1. JavaScript interaction (pointer, touch, keyboard, wheel, state)
   2. Creative / generative coding (procedural brick wall, particle
      spray with a soft mist layer, drips from paint build-up)
   3. Multimedia (synthesised spray + rattle sound with Web Audio)
   4. Animation (requestAnimationFrame loop, running drips, can lift)
   5. UX / accessibility (keyboard painting, ARIA, live announcements,
      reduced-motion support, visible focus, large targets)
   ========================================================== */
(() => {
  'use strict';

  // ---------- Setup ----------
  const TAU = Math.PI * 2;
  const $ = (id) => document.getElementById(id);

  const stage = $('stage');
  const wallC = $('wall');
  const paintC = $('paint');
  const texC = $('tex');
  const curC = $('cursor');
  const wallX = wallC.getContext('2d');
  const paintX = paintC.getContext('2d');
  const texX = texC.getContext('2d');
  const curX = curC.getContext('2d');

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Canvas size follows the window (in CSS pixels); DPR keeps it sharp
  let W = 0, H = 0, DPR = 1;

  const PALETTE = [
    { name: 'Red',     hex: '#e63946' },
    { name: 'Orange',  hex: '#ff8c1a' },
    { name: 'Yellow',  hex: '#ffd60a' },
    { name: 'Green',   hex: '#2dc653' },
    { name: 'Cyan',    hex: '#1fc8e3' },
    { name: 'Blue',    hex: '#2f5bea' },
    { name: 'Purple',  hex: '#8f3fd9' },
    { name: 'Pink',    hex: '#ff4fa3' },
    { name: 'Black',   hex: '#0d0d0f' },
    { name: 'White',   hex: '#fafafa' },
    { name: 'Rainbow', hex: '#ffffff', rainbow: true },
  ];

  // ---------- State ----------
  const state = {
    color: PALETTE[0].hex,
    rgb: [230, 57, 70],
    rainbow: false,
    hue: 0,
    size: 40,            // base nozzle radius
    distance: 0.35,      // 0 = close to wall, 1 = far
    level: 100,          // paint left in the can (%)
    drips: !reduceMotion,
    muted: false,
    spraying: false,
    pointerDown: false,
    pointerInside: false,
    focused: false,
    pos: { x: 200, y: 200 },
    last: null,
    announcedEmpty: false,
    selected: 0,
    wall: 0,             // index into WALLS
  };

  // ---------- Helpers ----------
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const gauss = () => ((Math.random() + Math.random() + Math.random()) / 3 - 0.5) * 2; // bell shaped, about -1..1

  function hexToRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  const live = $('live');
  function say(msg) {
    live.textContent = '';
    setTimeout(() => { live.textContent = msg; }, 30);
  }

  const radius = () => state.size * (0.6 + state.distance * 1.4);       // further away = wider spray
  const density = () => 1.25 - state.distance * 0.8;                     // further away = lighter
  const pressure = () => (state.level >= 20 ? 1 : state.level / 20);     // can sputters when nearly empty
  const currentColor = () => (state.rainbow ? `hsl(${state.hue | 0}, 90%, 55%)` : state.color);
  const rgba = (a) => (state.rainbow
    ? `hsla(${state.hue | 0}, 90%, 55%, ${a})`
    : `rgba(${state.rgb[0]}, ${state.rgb[1]}, ${state.rgb[2]}, ${a})`);

  // ==========================================================
  // 1. Procedural brick wall (generative coding)
  //    A seeded random generator means the wall looks identical
  //    every time the window is resized.
  // ==========================================================
  function seeded(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function speckle(ctx, rnd, n, maxAlpha) {
    for (let i = 0; i < n; i++) {
      const light = rnd() < 0.5;
      ctx.fillStyle = light
        ? `rgba(255,255,255,${rnd() * maxAlpha})`
        : `rgba(0,0,0,${rnd() * maxAlpha})`;
      const s = rnd() < 0.1 ? 2 : 1;
      ctx.fillRect(rnd() * W, rnd() * H, s, s);
    }
  }

  function stains(ctx, rnd, n, color) {
    for (let i = 0; i < n; i++) {
      const x = rnd() * W, y = rnd() * H, r = 80 + rnd() * 260;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${color}, ${0.05 + rnd() * 0.08})`);
      g.addColorStop(1, `rgba(${color}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }

  function drawBrick(ctx, rnd) {
    const k = clamp(W / 1500, 0.8, 1.5);          // bigger bricks on bigger screens
    const bw = 128 * k, bh = 52 * k, m = 6 * k;

    ctx.fillStyle = '#b8b0a2';                    // mortar
    ctx.fillRect(0, 0, W, H);

    for (let row = 0, y = 0; y < H; row++, y += bh) {
      const off = (row % 2) * (bw / 2);
      for (let x = -bw; x < W + bw; x += bw) {
        const h = 6 + rnd() * 10;
        const s = 35 + rnd() * 15;
        const l = 30 + rnd() * 13;
        ctx.fillStyle = `hsl(${h}, ${s}%, ${l}%)`;
        ctx.fillRect(x + off + m / 2, y + m / 2, bw - m, bh - m);
        ctx.fillStyle = 'rgba(255,255,255,0.07)';   // soft top highlight for depth
        ctx.fillRect(x + off + m / 2, y + m / 2, bw - m, 3 * k);
      }
    }

    stains(ctx, rnd, Math.round(10 + (W * H) / 150000), '30,20,15');
    speckle(ctx, rnd, Math.round(W * H * 0.031), 0.16);
  }

  function drawConcrete(ctx, rnd) {
    const k = clamp(W / 1500, 0.8, 1.5);
    const pw = 400 * k, ph = 450 * k;
    ctx.fillStyle = '#8b8d8f';
    ctx.fillRect(0, 0, W, H);
    stains(ctx, rnd, 28, '40,40,45');
    stains(ctx, rnd, 12, '255,255,255');
    // panel seams
    for (let x = 0; x <= W; x += pw) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x - 1, 0, 3, H);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + 2, 0, 1, H);
    }
    for (let y = 0; y <= H; y += ph) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, y - 1, W, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(0, y + 2, W, 1);
    }
    // tie holes
    for (let x = pw / 4; x < W; x += pw / 2) {
      for (let y = ph / 4; y < H; y += ph / 2) {
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath(); ctx.arc(x, y, 6 * k, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    speckle(ctx, rnd, Math.round(W * H * 0.05), 0.14);
  }

  function drawPlaster(ctx, rnd) {
    ctx.fillStyle = '#e8e4da';
    ctx.fillRect(0, 0, W, H);
    stains(ctx, rnd, 16, '120,110,90');
    speckle(ctx, rnd, Math.round(W * H * 0.02), 0.07);
  }

  function drawWood(ctx, rnd) {
    const k = clamp(W / 1500, 0.8, 1.5);
    const pw = 110 * k;
    ctx.fillStyle = '#1d140e';                     // gaps between planks
    ctx.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += pw) {
      const hue = 24 + rnd() * 10;
      const light = 34 + rnd() * 14;
      ctx.fillStyle = `hsl(${hue}, 38%, ${light}%)`;
      ctx.fillRect(x + 2, 0, pw - 4, H);

      // wood grain
      for (let i = 0; i < 26; i++) {
        const gx = x + 4 + rnd() * (pw - 8);
        const sway = (rnd() - 0.5) * 8;
        ctx.strokeStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 0.6 + rnd() * 1.2;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        for (let y = 0; y <= H; y += 60) ctx.lineTo(gx + Math.sin(y * 0.01 + i) * sway, y);
        ctx.stroke();
      }

      // knot
      if (rnd() < 0.6) {
        const kx = x + pw * (0.25 + rnd() * 0.5), ky = rnd() * H;
        ctx.fillStyle = 'rgba(30,16,8,0.55)';
        ctx.beginPath(); ctx.ellipse(kx, ky, 7 * k, 15 * k, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(30,16,8,0.25)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(kx, ky, 12 * k, 26 * k, 0, 0, TAU); ctx.stroke();
      }

      // nails
      ctx.fillStyle = 'rgba(20,20,22,0.7)';
      [H * 0.12, H * 0.88].forEach((ny) => {
        ctx.beginPath(); ctx.arc(x + pw / 2, ny, 3 * k, 0, TAU); ctx.fill();
      });
    }
    stains(ctx, rnd, 8, '20,12,6');
    speckle(ctx, rnd, Math.round(W * H * 0.012), 0.14);
  }

  function finishWall(ctx) {
    // grime at the bottom and a vignette
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.7, 'rgba(0,0,0,0.05)');
    g.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, Math.max(W, H) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.3)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);

    // texture overlay (blended over the paint in CSS so mortar/grain shows through)
    texX.setTransform(1, 0, 0, 1, 0, 0);
    texX.clearRect(0, 0, texC.width, texC.height);
    texX.drawImage(wallC, 0, 0);
    texX.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  const WALLS = [
    { id: 'brick', name: 'Brick' },
    { id: 'concrete', name: 'Concrete' },
    { id: 'plaster', name: 'Plaster' },
    { id: 'wood', name: 'Wood' },
  ];

  function drawWall() {
    const rnd = seeded(20261210);
    const type = WALLS[state.wall].id;
    if (type === 'concrete') drawConcrete(wallX, rnd);
    else if (type === 'plaster') drawPlaster(wallX, rnd);
    else if (type === 'wood') drawWood(wallX, rnd);
    else drawBrick(wallX, rnd);
    finishWall(wallX);
  }

  // ==========================================================
  // 2. Spray particles + drips (generative / animation)
  // ==========================================================
  const CELL = 8;
  let COLS = 0, ROWS = 0;
  let grid = new Float32Array(0);        // how much paint has landed in each cell
  const DRIP_AT = 240;
  const MAX_DRIPS = 60;
  const drips = [];

  function spawnDrip(x, y, color) {
    drips.push({
      x,
      y,
      w: 1.5 + Math.random() * 2.5,
      v: 1.4 + Math.random() * 0.8,
      left: 40 + Math.random() * 150 * (1.3 - state.distance),
      color,
    });
  }

  function dab(x, y) {
    const r = radius();
    const dens = density();
    const pr = pressure();

    // Lots of tiny dots. Far more than before, so the paint looks like mist
    // building up into solid colour instead of chalk.
    let n = Math.round((18 + r * 1.8) * dens * pr);
    // sputtering: an empty can still coughs out the odd dot
    if (state.level <= 0) n = Math.random() < 0.05 ? 3 : 0;

    // soft mist underneath the dots fills the gaps between them
    if (n > 0) {
      const a = 0.08 * dens * pr;
      const g = paintX.createRadialGradient(x, y, 0, x, y, r * 1.1);
      g.addColorStop(0, rgba(a * 1.6));
      g.addColorStop(0.6, rgba(a));
      g.addColorStop(1, rgba(0));
      paintX.fillStyle = g;
      paintX.beginPath();
      paintX.arc(x, y, r * 1.1, 0, TAU);
      paintX.fill();
    }

    const col = currentColor();
    paintX.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const stray = Math.random() < 0.012;
      const spread = stray ? r * 2.2 : r * 1.05;
      const ox = gauss() * spread;
      const oy = gauss() * spread;
      const px = x + ox, py = y + oy;
      const size = (0.4 + Math.random() * 0.9) * (1.25 - state.distance * 0.4) * (stray ? 2.2 : 1);

      paintX.globalAlpha = (0.6 + Math.random() * 0.4) * (0.8 + dens * 0.2);
      paintX.beginPath();
      paintX.arc(px, py, size, 0, TAU);
      paintX.fill();

      // track paint build-up so heavy spraying in one place drips
      if (!stray) {
        const gx = (px / CELL) | 0, gy = (py / CELL) | 0;
        if (gx >= 0 && gx < COLS && gy >= 0 && gy < ROWS) {
          const idx = gy * COLS + gx;
          grid[idx] += 1;
          if (state.drips && grid[idx] > DRIP_AT && drips.length < MAX_DRIPS && Math.random() < 0.06) {
            spawnDrip(px, py, col);
            grid[idx] *= 0.35;
          }
        }
      }
    }
    paintX.globalAlpha = 1;
  }

  function stepSpray() {
    const p = state.pos;
    if (!state.last) state.last = { x: p.x, y: p.y };
    const dx = p.x - state.last.x;
    const dy = p.y - state.last.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(3, radius() * 0.35);
    const n = Math.max(1, Math.ceil(dist / step));
    for (let i = 1; i <= n; i++) {
      dab(state.last.x + (dx * i) / n, state.last.y + (dy * i) / n);
    }
    state.last.x = p.x;
    state.last.y = p.y;

    if (state.rainbow) state.hue = (state.hue + 1.4) % 360;
    drainCan();
  }

  function updateDrips() {
    for (let i = drips.length - 1; i >= 0; i--) {
      const d = drips[i];
      const ny = d.y + d.v;
      paintX.globalAlpha = 0.95;
      paintX.strokeStyle = d.color;
      paintX.lineWidth = d.w;
      paintX.lineCap = 'round';
      paintX.beginPath();
      paintX.moveTo(d.x, d.y);
      paintX.lineTo(d.x, ny);
      paintX.stroke();
      paintX.globalAlpha = 1;

      d.y = ny;
      d.left -= d.v;
      d.v *= 0.992;
      if (d.v < 0.25) d.left = 0;

      if (d.left <= 0 || d.y >= H) {
        paintX.fillStyle = d.color;
        paintX.beginPath();
        paintX.arc(d.x, d.y, d.w * 0.85, 0, TAU);
        paintX.fill();
        drips.splice(i, 1);
      }
    }
  }

  // ==========================================================
  // 3. Can level (state / feedback)
  // ==========================================================
  const meter = $('meter');
  const levelFill = $('levelFill');
  let shownLevel = 100;

  function drainCan() {
    state.level = Math.max(0, state.level - 0.085);
    if (state.level <= 0 && !state.announcedEmpty) {
      state.announcedEmpty = true;
      say('The can is empty. Click the can you are holding to shake it and refill.');
    }
  }

  function updateLevelUI(force) {
    const v = Math.round(state.level);
    if (!force && v === shownLevel) return;
    shownLevel = v;
    levelFill.style.width = v + '%';
    levelFill.classList.toggle('low', v < 20);
    meter.setAttribute('aria-valuenow', String(v));
  }

  // ==========================================================
  // 4. Sound (Web Audio, fully synthesised, no audio files)
  // ==========================================================
  let audio = null;

  function initAudio() {
    if (audio) { if (audio.ctx.state === 'suspended') audio.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 5500;
    bp.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.start();
    const master = ctx.createDynamicsCompressor();   // keeps rattles from clipping
    const makeup = ctx.createGain();
    makeup.gain.value = 2.4;                         // brings the compressed rattle back up
    master.connect(makeup);
    makeup.connect(ctx.destination);
    audio = { ctx, bp, gain, buf, master };
  }

  function sprayAudio(on) {
    if (!audio) return;
    const t = audio.ctx.currentTime;
    audio.gain.gain.cancelScheduledValues(t);
    const vol = state.muted || !on ? 0 : 0.16 * Math.max(0.15, pressure());
    audio.gain.gain.setTargetAtTime(vol, t, 0.03);
    if (on) audio.bp.frequency.setTargetAtTime(4000 + state.distance * 3500, t, 0.05);
  }

  // One "clack" of the mixing ball hitting the inside of the tin can:
  // a short burst of filtered noise (the metallic click) plus a quick
  // low "tonk" from the can body ringing.
  function clack(t, vol) {
    const { ctx, buf, master } = audio;

    // noise burst through two sharp resonances gives the ringing, metallic "tink"
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    const len = 0.06 + Math.random() * 0.06;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    [2800 + Math.random() * 900, 5200 + Math.random() * 1600].forEach((f) => {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = 10 + Math.random() * 6;
      src.connect(bp);
      bp.connect(g);
    });
    g.connect(master);
    src.start(t, Math.random() * 1.5);
    src.stop(t + len + 0.02);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 700 + Math.random() * 500;
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.07 * vol, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    osc.connect(og);
    og.connect(master);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  // Short rattle used when the can is refilled by clicking it (no mouse shaking
  // to follow). Hits bunch up at the peak of each swing and die away at the end.
  function rattle(dur = 0.5) {
    initAudio();
    if (!audio || state.muted) return;
    const start = audio.ctx.currentTime;
    let t = 0;
    while (t < dur) {
      const swing = Math.abs(Math.sin(t * Math.PI * 6.5));      // shaking back and forth
      const fade = 1 - (t / dur) * 0.6;
      t += 0.006 + Math.random() * 0.022 * (1.3 - swing);       // denser hits at swing peaks
      clack(start + t, (0.8 + Math.random() * 1.2) * (0.35 + swing * 0.65) * fade);
    }
  }

  // Live rattle while you shake the mouse. Every fast movement plays a tiny burst
  // of clacks (louder on a change of direction), so the sound starts and stops
  // exactly with your hand and nothing is scheduled ahead of time.
  let lastClack = 0;
  function clackNow(speed, reversal) {
    initAudio();
    if (!audio || state.muted) return;
    const now = performance.now();
    if (!reversal && now - lastClack < 40) return;      // limit how often we trigger
    lastClack = now;
    const t0 = audio.ctx.currentTime;
    const loud = clamp(speed / 40, 0.4, 1.3);           // faster shake = louder
    const count = reversal ? 3 : 2;
    for (let i = 0; i < count; i++) {
      clack(t0 + i * (0.004 + Math.random() * 0.012), (0.8 + Math.random() * 0.8) * loud * (reversal ? 1.4 : 1));
    }
  }

  // ==========================================================
  // 5. Spraying control, undo, clear, save
  // ==========================================================
  const hint = $('hint');
  const undoBtn = $('undo');
  const undoStack = [];
  const MAX_UNDO = 10;

  function snapshot() {
    const c = document.createElement('canvas');
    c.width = paintC.width; c.height = paintC.height;
    c.getContext('2d').drawImage(paintC, 0, 0);     // 1:1 pixel copy
    undoStack.push(c);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    undoBtn.disabled = false;
  }

  function undo() {
    const c = undoStack.pop();
    if (!c) { say('Nothing to undo'); return; }
    paintX.save();
    paintX.setTransform(1, 0, 0, 1, 0, 0);
    paintX.clearRect(0, 0, paintC.width, paintC.height);
    paintX.drawImage(c, 0, 0, paintC.width, paintC.height);
    paintX.restore();
    drips.length = 0;
    grid.fill(0);
    undoBtn.disabled = undoStack.length === 0;
    say('Undone');
  }

  function clearWall() {
    snapshot();
    paintX.clearRect(0, 0, W, H);
    drips.length = 0;
    grid.fill(0);
    say('Wall cleaned. You can undo this.');
  }

  function save() {
    const out = document.createElement('canvas');
    out.width = paintC.width; out.height = paintC.height;
    const c = out.getContext('2d');
    c.drawImage(wallC, 0, 0);
    c.drawImage(paintC, 0, 0);
    c.globalAlpha = 0.3;
    c.globalCompositeOperation = 'multiply';
    c.drawImage(texC, 0, 0);
    out.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'my-wall.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      say('Image saved');
    }, 'image/png');
  }

  function startSpray() {
    if (state.spraying) return;
    initAudio();
    snapshot();
    state.spraying = true;
    state.last = null;
    hint.classList.add('hidden');
    sprayAudio(true);
  }

  function stopSpray() {
    if (!state.spraying) return;
    state.spraying = false;
    state.last = null;
    sprayAudio(false);
  }

  // ---------- Pointer input ----------
  function setPos(e) {
    state.pos.x = clamp(e.clientX, 0, W);
    state.pos.y = clamp(e.clientY, 0, H);
  }

  // Shake detection: moving the mouse quickly back and forth (without pressing)
  // counts as shaking the can and refills it.
  const shake = { x: 0, y: 0, dir: 0, hits: [], cooldown: 0 };

  function detectShake(e) {
    const now = performance.now();
    const dx = e.clientX - shake.x;
    const dy = e.clientY - shake.y;
    const d = Math.abs(dx) >= Math.abs(dy) ? dx : dy;   // dominant direction
    if (Math.abs(d) < 10) return;                       // ignore slow or small movement
    const dir = Math.sign(d);
    const reversal = shake.dir !== 0 && dir !== shake.dir;
    shake.dir = dir;
    if (reversal) shake.hits.push(now);
    shake.hits = shake.hits.filter((t) => now - t < 700);

    // The can rattles for as long as you keep shaking, full or not
    if (shake.hits.length >= 2) clackNow(Math.abs(d), reversal);

    // ...and is refilled after enough quick shakes
    if (shake.hits.length >= 5 && now >= shake.cooldown && state.level < 100) {
      shake.cooldown = now + 1500;
      shakeCan(false);                                  // no extra rattle, you just made one
    }
  }

  stage.addEventListener('pointerenter', (e) => {
    state.pointerInside = true;
    setPos(e);
    shake.x = e.clientX; shake.y = e.clientY; shake.dir = 0; shake.hits = [];
  });
  stage.addEventListener('pointermove', (e) => {
    state.pointerInside = true;
    setPos(e);
    if (!state.pointerDown && e.pointerType === 'mouse') detectShake(e);
    shake.x = e.clientX; shake.y = e.clientY;
  });
  stage.addEventListener('pointerleave', () => { if (!state.pointerDown) state.pointerInside = false; });

  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    stage.focus({ preventScroll: true });
    try { stage.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    state.pointerDown = true;
    state.pointerInside = true;
    setPos(e);
    startSpray();
  });

  function pointerEnd(e) {
    state.pointerDown = false;
    stopSpray();
    if (e.pointerType === 'touch') state.pointerInside = false;
  }
  stage.addEventListener('pointerup', pointerEnd);
  stage.addEventListener('pointercancel', pointerEnd);

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    setDistance(state.distance + (e.deltaY > 0 ? 0.05 : -0.05));
  }, { passive: false });

  stage.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- Keyboard input ----------
  const held = new Set();
  let shiftDown = false;

  stage.addEventListener('focus', () => { state.focused = true; });
  stage.addEventListener('blur', () => {
    state.focused = false;
    held.clear();
    if (!state.pointerDown) stopSpray();
  });

  stage.addEventListener('keydown', (e) => {
    const k = e.key;
    if (k.startsWith('Arrow')) {
      held.add(k);
      e.preventDefault();
    } else if (k === ' ' || k === 'Enter') {
      e.preventDefault();
      if (!e.repeat) startSpray();
    } else if (k === '[') {
      setDistance(state.distance - 0.05);
    } else if (k === ']') {
      setDistance(state.distance + 0.05);
    } else if (k === 'r' || k === 'R') {
      selectCan(PALETTE.length - 1);
    } else if ((k === 'w' || k === 'W') && !e.ctrlKey && !e.metaKey) {
      cycleWall();
    } else if (/^[0-9]$/.test(k)) {
      const idx = k === '0' ? 9 : Number(k) - 1;
      if (PALETTE[idx]) selectCan(idx);
    }
  });

  stage.addEventListener('keyup', (e) => {
    held.delete(e.key);
    if ((e.key === ' ' || e.key === 'Enter') && !state.pointerDown) stopSpray();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    }
    if (e.key === 'Escape') closeHelp();
  });

  window.addEventListener('keydown', (e) => { if (e.key === 'Shift') shiftDown = true; });
  window.addEventListener('keyup', (e) => { if (e.key === 'Shift') shiftDown = false; });

  function moveByKeys() {
    if (!held.size) return;
    const speed = shiftDown ? 22 : 9;
    if (held.has('ArrowLeft')) state.pos.x -= speed;
    if (held.has('ArrowRight')) state.pos.x += speed;
    if (held.has('ArrowUp')) state.pos.y -= speed;
    if (held.has('ArrowDown')) state.pos.y += speed;
    state.pos.x = clamp(state.pos.x, 0, W);
    state.pos.y = clamp(state.pos.y, 0, H);
  }

  // ==========================================================
  // 6. Spray cans (colour picker) + other UI
  // ==========================================================
  const cansEl = $('cans');
  const canBtns = [];
  const sliderBox = $('sliderBox');

  function canSVG(c, i) {
    const body = c.rainbow ? `url(#rb${i})` : c.hex;
    const defs = `<defs>
      <linearGradient id="sh${i}" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#fff" stop-opacity=".38"/>
        <stop offset=".28" stop-color="#fff" stop-opacity="0"/>
        <stop offset=".68" stop-color="#000" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity=".38"/>
      </linearGradient>
      ${c.rainbow ? `<linearGradient id="rb${i}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ff3b3b"/><stop offset=".2" stop-color="#ff9f1a"/>
        <stop offset=".4" stop-color="#ffe14a"/><stop offset=".6" stop-color="#34d058"/>
        <stop offset=".8" stop-color="#2f7bea"/><stop offset="1" stop-color="#a23fe0"/>
      </linearGradient>` : ''}
    </defs>`;
    return `<svg viewBox="0 0 60 150" aria-hidden="true" focusable="false">${defs}
      <rect x="25" y="2" width="10" height="11" rx="2" fill="#e8e8ea"/>
      <rect x="16" y="10" width="28" height="28" rx="5" fill="#1b1b1f"/>
      <rect x="16" y="10" width="28" height="5" rx="2" fill="#fff" opacity=".14"/>
      <path d="M9 46 Q9 36 20 36 L40 36 Q51 36 51 46 Z" fill="#c9ccd3"/>
      <rect x="9" y="42" width="42" height="102" rx="5" fill="${body}"/>
      <rect x="9" y="42" width="42" height="102" rx="5" fill="url(#sh${i})"/>
      <rect x="9" y="84" width="42" height="34" fill="#000" opacity=".22"/>
      <circle cx="30" cy="101" r="9" fill="none" stroke="#fff" stroke-width="2" opacity=".85"/>
      <circle cx="30" cy="101" r="3.5" fill="#fff" opacity=".85"/>
      <rect x="9" y="138" width="42" height="8" rx="3" fill="#aeb2ba"/>
    </svg>`;
  }

  function buildCans() {
    PALETTE.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'can';
      b.innerHTML = canSVG(c, i);
      const key = c.rainbow ? 'R' : (i === 9 ? '0' : String(i + 1));
      b.setAttribute('aria-label', `${c.name} spray can (key ${key})`);
      b.setAttribute('aria-pressed', 'false');
      b.title = c.name;
      b.addEventListener('click', () => {
        if (state.selected === i) shakeCan();     // clicking the can you hold shakes it
        else selectCan(i);
      });
      cansEl.appendChild(b);
      canBtns.push(b);
    });
  }

  function setPaintVar() {
    const c = state.rainbow ? `hsl(${state.hue | 0}, 90%, 55%)` : state.color;
    document.documentElement.style.setProperty('--paint', c);
  }

  function selectCan(i) {
    const c = PALETTE[i];
    state.selected = i;
    state.rainbow = !!c.rainbow;
    if (!c.rainbow) {
      state.color = c.hex;
      state.rgb = hexToRgb(c.hex);
    }
    canBtns.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
    setPaintVar();
    say(`${c.name} selected`);
  }

  function shakeCan(playRattle = true) {
    state.level = 100;
    state.announcedEmpty = false;
    updateLevelUI(true);
    if (playRattle) rattle();
    say('Can shaken, full of paint');
  }

  const distIn = $('distance');
  function distanceLabel() {
    return state.distance < 0.25 ? 'Close' : state.distance < 0.65 ? 'Medium' : 'Far';
  }
  function setDistance(v) {
    state.distance = clamp(v, 0, 1);
    distIn.value = String(Math.round(state.distance * 100));
    distIn.setAttribute('aria-valuetext', distanceLabel());
  }
  distIn.addEventListener('input', () => setDistance(Number(distIn.value) / 100));

  const soundBtn = $('sound');
  soundBtn.addEventListener('click', () => {
    state.muted = !state.muted;
    soundBtn.setAttribute('aria-pressed', String(!state.muted));
    soundBtn.textContent = state.muted ? 'Sound off' : 'Sound on';
    if (state.muted) sprayAudio(false);
  });

  // Wall type: cycles Brick > Concrete > Plaster > Wood (key W or the Wall button)
  const wallBtn = $('wallBtn');
  function cycleWall() {
    state.wall = (state.wall + 1) % WALLS.length;
    const w = WALLS[state.wall];
    snapshot();                                   // so Undo brings the painting back
    paintX.clearRect(0, 0, W, H);
    drips.length = 0;
    grid.fill(0);
    drawWall();
    wallBtn.textContent = 'Wall: ' + w.name;
    wallBtn.setAttribute('aria-label', `Change wall, currently ${w.name}`);
    say(`${w.name} wall. The wall was cleared, Undo brings your painting back.`);
  }
  wallBtn.addEventListener('click', cycleWall);

  undoBtn.addEventListener('click', undo);
  $('clear').addEventListener('click', clearWall);
  $('save').addEventListener('click', save);

  const helpBtn = $('helpBtn');
  const helpEl = $('help');
  function closeHelp() {
    helpEl.hidden = true;
    helpBtn.setAttribute('aria-expanded', 'false');
  }
  helpBtn.addEventListener('click', () => {
    const open = helpEl.hidden;
    helpEl.hidden = !open;
    helpBtn.setAttribute('aria-expanded', String(open));
  });

  // ==========================================================
  // 7. Cursor drawing, resizing + main animation loop
  // ==========================================================
  function drawCursor() {
    curX.clearRect(0, 0, W, H);
    if (!(state.pointerInside || state.focused)) return;
    const { x, y } = state.pos;
    const r = radius();

    curX.lineWidth = 2;
    curX.setLineDash([8, 8]);
    curX.strokeStyle = 'rgba(255,255,255,0.85)';
    curX.beginPath(); curX.arc(x, y, r, 0, TAU); curX.stroke();
    curX.lineDashOffset = 8;
    curX.strokeStyle = 'rgba(0,0,0,0.6)';
    curX.beginPath(); curX.arc(x, y, r, 0, TAU); curX.stroke();
    curX.setLineDash([]);
    curX.lineDashOffset = 0;

    // centre dot shows the current paint colour
    curX.fillStyle = currentColor();
    curX.strokeStyle = '#fff';
    curX.lineWidth = 2.5;
    curX.beginPath(); curX.arc(x, y, 6, 0, TAU); curX.fill(); curX.stroke();
    curX.strokeStyle = '#000';
    curX.lineWidth = 1;
    curX.beginPath(); curX.arc(x, y, 8.5, 0, TAU); curX.stroke();
  }

  function sizeCanvases() {
    // keep any paint already on the wall (anchored top left)
    let keep = null;
    if (paintC.width && paintC.height) {
      keep = document.createElement('canvas');
      keep.width = paintC.width; keep.height = paintC.height;
      keep.getContext('2d').drawImage(paintC, 0, 0);
    }

    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);

    [wallC, paintC, texC, curC].forEach((c) => {
      c.width = Math.round(W * DPR);
      c.height = Math.round(H * DPR);
    });
    [wallX, paintX, texX, curX].forEach((x) => x.setTransform(DPR, 0, 0, DPR, 0, 0));

    if (keep) {
      paintX.save();
      paintX.setTransform(1, 0, 0, 1, 0, 0);
      paintX.drawImage(keep, 0, 0);
      paintX.restore();
    }

    COLS = Math.ceil(W / CELL);
    ROWS = Math.ceil(H / CELL);
    grid = new Float32Array(COLS * ROWS);

    state.pos.x = clamp(state.pos.x, 0, W);
    state.pos.y = clamp(state.pos.y, 0, H);
    drawWall();
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(sizeCanvases, 150);
  });

  let frameCount = 0;
  function frame() {
    requestAnimationFrame(frame);
    frameCount++;

    moveByKeys();
    if (state.spraying) {
      stepSpray();
      if (audio) sprayAudio(true);   // keeps tone in step with distance / can level
    }
    updateDrips();

    // paint slowly dries so the drip heat map fades
    if (frameCount % 20 === 0) {
      for (let i = 0; i < grid.length; i++) grid[i] *= 0.97;
    }
    if (state.rainbow && frameCount % 6 === 0) setPaintVar();

    updateLevelUI(false);
    drawCursor();
  }

  // ---------- Init ----------
  buildCans();
  sizeCanvases();
  state.pos.x = W / 2;
  state.pos.y = H / 2;
  selectCan(0);
  updateLevelUI(true);
  setDistance(state.distance);
  requestAnimationFrame(frame);
})();