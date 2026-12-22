'use strict';
/* SUNSET APEX GP — an original pseudo-3D kart racer.
   Race 7 rival karts over 3 laps of a sunset coastal canyon circuit.
   Steer, drift for boost, grab item boxes (turbo / shield / banana / star),
   and cross the finish line first. Keyboard + touch, WebAudio synth SFX. */
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';
let seed = parseInt(params.get('seed') || '7', 10) || 7;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function rr(a, b) { return a + rnd() * (b - a); }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function overlap(x1, w1, x2, w2, pct) {
  const h1 = w1 * (pct || 1) / 2, h2 = w2 * (pct || 1) / 2;
  return !(x1 + h1 < x2 - h2 || x1 - h1 > x2 + h2);
}

/* ---------- track ---------- */
const SEG_LEN = 200, RUMBLE = 3, ROAD_W = 2100, LANES = 3;
const CAM_H = 1150, CAM_DEPTH = 0.84, DRAW_DIST = 110, FOG_D = 4.2;
const MAX_SPEED = SEG_LEN * 62, CENTRIFUGAL = 0.31;
const segments = [];
let trackLength = 0;
function lastY() { return segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y; }
function addSegment(curve, y) {
  const n = segments.length;
  segments.push({
    index: n, curve: curve,
    p1: { world: { y: lastY(), z: n * SEG_LEN }, camera: {}, screen: {} },
    p2: { world: { y: y, z: (n + 1) * SEG_LEN }, camera: {}, screen: {} },
    sprites: [], karts: [], items: [], fog: 0, clip: 0, looped: false,
    color: Math.floor(n / RUMBLE) % 2
  });
}
function addRoad(enter, hold, leave, curve, dy) {
  const startY = lastY(), endY = startY + dy * SEG_LEN, total = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSegment(curve * n / enter, lerp(startY, endY, n / total));
  for (let n = 0; n < hold; n++) addSegment(curve, lerp(startY, endY, (enter + n) / total));
  for (let n = 0; n < leave; n++) addSegment(curve * (1 - n / leave), lerp(startY, endY, (enter + hold + n) / total));
}
function addStraight(n) { addRoad(n, n, n, 0, 0); }
function addHill(n, dy) { addRoad(n, n, n, 0, dy); }
function addCurve(n, curve, dy) { addRoad(n, n, n, curve, dy); }
function buildTrack() {
  segments.length = 0;
  addStraight(14);            /* start grid straight */
  addCurve(18, 2, 6);         /* sunset sweep right, climbing */
  addHill(14, 10);
  addCurve(20, -3, -4);       /* canyon esses */
  addCurve(16, 3, 0);
  addStraight(10);            /* item straight */
  addHill(16, -14);           /* coastal drop */
  addCurve(22, -2, 4);
  addCurve(18, 4, 8);         /* apex hairpin climb */
  addHill(12, -8);
  addCurve(20, -4, 0);
  addStraight(12);            /* grandstand run to the line */
  /* close the loop smoothly back to y=0 */
  const dy = -lastY() / SEG_LEN;
  addRoad(16, 16, 16, 1, dy);
  trackLength = segments.length * SEG_LEN;
  decorate();
}
const SCENERY = ['palm', 'palm', 'rock', 'banner', 'cone', 'cactus', 'lamp', 'grandstand'];
function decorate() {
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (i > 8 && i % 4 === 0) {
      const side = (i / 4) % 2 === 0 ? -1 : 1;
      s.sprites.push({ kind: SCENERY[Math.floor(rnd() * SCENERY.length)], offset: side * rr(1.7, 3.4), scale: rr(0.85, 1.5) });
    }
    if (i > 8 && i % 9 === 0) s.sprites.push({ kind: 'palm', offset: (rnd() < 0.5 ? -1 : 1) * rr(2.2, 4.2), scale: rr(1.1, 1.8) });
    if (i % 46 === 30) { /* item box row */
      for (const off of [-0.55, 0, 0.55]) s.items.push({ offset: off, taken: false, spin: rnd() * 6 });
    }
  }
}
function findSegment(z) { return segments[Math.floor(z / SEG_LEN) % segments.length]; }

/* ---------- racers ---------- */
const RIVALS = [
  { name: 'VESPER', body: '#7b2ff7', suit: '#ffd23f', skill: 0.965 },
  { name: 'MARCO', body: '#ff5964', suit: '#173f8a', skill: 0.945 },
  { name: 'JUNIPER', body: '#12c98a', suit: '#fff3d6', skill: 0.93 },
  { name: 'ORION', body: '#1e90ff', suit: '#ff8c42', skill: 0.915 },
  { name: 'SAFFRON', body: '#ffb703', suit: '#8a173f', skill: 0.90 },
  { name: 'PEPPER', body: '#ef476f', suit: '#06d6a0', skill: 0.885 },
  { name: 'COBALT', body: '#4361ee', suit: '#f1fa8c', skill: 0.87 }
];
const PLAYER = { name: 'YOU', body: '#ff3d00', suit: '#ffffff' };
let racers = [];
function makeRacers() {
  racers = [];
  /* grid: player starts 4th, rivals staggered ahead and behind */
  const grid = [26, 20, 14, 8, 2, -4, -10];
  RIVALS.forEach(function (r, i) {
    racers.push({
      name: r.name, body: r.body, suit: r.suit, skill: r.skill, isPlayer: false,
      z: grid[i] * SEG_LEN + trackLength - 40 * SEG_LEN, offset: (i % 2 === 0 ? -0.45 : 0.45),
      speed: 0, lap: 1, finished: false, finishTime: 0, wobble: rnd() * 9, spin: 0, shield: 0
    });
  });
  racers.push({
    name: PLAYER.name, body: PLAYER.body, suit: PLAYER.suit, skill: 1, isPlayer: true,
    z: trackLength - 40 * SEG_LEN + 8 * SEG_LEN, offset: 0, speed: 0, lap: 1,
    finished: false, finishTime: 0, wobble: 0, spin: 0, shield: 0
  });
}
function player() { return racers[racers.length - 1]; }
function progress(r) { return (r.lap - 1) * trackLength + ((r.z % trackLength) + trackLength) % trackLength; }
function standings() { return racers.slice().sort(function (a, b) { return progress(b) - progress(a); }); }
function playerPlace() { return standings().indexOf(player()) + 1; }

/* ---------- game state ---------- */
const TOTAL_LAPS = 3;
let mode = 'cover';           /* cover | countdown | race | finish */
let modeT = 0, raceTime = 0, lapStart = 0, bestLap = 0, lastLap = 0;
let position = 0, playerX = 0, speed = 0, skyOff = 0, hillOff = 0;
let drift = 0, driftDir = 0, boostT = 0, boostTier = 0, shake = 0;
let item = '', itemT = 0, rouletteT = 0, starT = 0, shieldT = 0, bananas = [];
let message = '', messageT = 0, confetti = [], muted = false, paused = false;
const keys = {};
addEventListener('keydown', function (e) {
  keys[e.key.toLowerCase()] = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
  if (e.key.toLowerCase() === 'm') muted = !muted;
  if (e.key.toLowerCase() === 'p') paused = !paused;
  if (e.key.toLowerCase() === 'r' && mode !== 'cover') startRace();
  if ((e.key === 'Enter' || e.key === ' ') && mode === 'cover') startRace();
  if ((e.key === 'Enter' || e.key === ' ') && mode === 'finish') startRace();
  if (e.key.toLowerCase() === 'x' || e.key.toLowerCase() === 'e') useItem();
});
addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
let touchSteer = 0, touchGas = false;
cv.addEventListener('pointerdown', function (e) {
  const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
  if (mode === 'cover' || mode === 'finish') { startRace(); return; }
  if (x < 0.35) touchSteer = -1; else if (x > 0.65) touchSteer = 1; else { touchGas = true; useItem(); }
});
addEventListener('pointerup', function () { touchSteer = 0; touchGas = false; });

/* ---------- audio (synth, no assets) ---------- */
let AC = null;
function beep(freq, dur, type, vol, slide) {
  if (muted) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type || 'square'; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, AC.currentTime + dur);
    g.gain.setValueAtTime(vol || 0.05, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
    o.connect(g); g.connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
  } catch (err) { /* audio is optional */ }
}
function say(text, t) { message = text; messageT = t || 2.2; }

/* ---------- race logic ---------- */
function startRace() {
  buildTrack(); makeRacers();
  const p = player();
  position = p.z - CAM_H * CAM_DEPTH; playerX = 0; speed = 0;
  mode = 'countdown'; modeT = 0; raceTime = 0; lapStart = 0; bestLap = 0; lastLap = 0;
  drift = 0; boostT = 0; item = ''; starT = 0; shieldT = 0; bananas = []; confetti = [];
  say('READY?', 1.2);
}
function useItem() {
  if (mode !== 'race' || !item || rouletteT > 0) return;
  if (item === 'TURBO') { boostT = Math.max(boostT, 1.6); boostTier = 2; beep(300, 0.5, 'sawtooth', 0.06, 1200); say('TURBO!', 1.2); }
  if (item === 'STAR') { starT = 6; beep(880, 0.4, 'triangle', 0.07, 1760); say('STAR POWER!', 1.4); }
  if (item === 'SHIELD') { shieldT = 8; beep(520, 0.3, 'sine', 0.07, 780); say('SHIELD UP!', 1.2); }
  if (item === 'BANANA') {
    bananas.push({ z: player().z - SEG_LEN * 2, offset: playerX });
    beep(400, 0.25, 'square', 0.05, 200); say('BANANA DROPPED!', 1.2);
  }
  item = '';
}
function grantItem() {
  const place = playerPlace();
  const pool = place <= 2 ? ['BANANA', 'SHIELD', 'TURBO'] : ['TURBO', 'STAR', 'TURBO', 'SHIELD'];
  item = pool[Math.floor(rnd() * pool.length)];
  rouletteT = 0.9; beep(660, 0.15, 'square', 0.05, 990);
}
function updateRival(r, dt) {
  const seg = findSegment(r.z);
  const curveSlow = 1 - Math.min(0.34, Math.abs(seg.curve) * 0.055);
  let target = MAX_SPEED * r.skill * curveSlow;
  const gap = progress(player()) - progress(r);
  target *= clamp(1 + gap / (trackLength * 2.2), 0.93, 1.07);   /* rubber-band, gentle */
  if (r.spin > 0) { r.spin -= dt; target *= 0.25; }
  r.speed += clamp(target - r.speed, -MAX_SPEED * dt * 0.7, MAX_SPEED * dt * 0.42);
  r.wobble += dt;
  const want = Math.sin(r.wobble * 0.55) * 0.5 - seg.curve * 0.05;
  r.offset += clamp(want - r.offset, -dt * 0.55, dt * 0.55);
  r.offset = clamp(r.offset, -0.85, 0.85);
  advance(r, dt);
  for (const b of bananas) {
    if (Math.abs(((r.z - b.z) % trackLength + trackLength) % trackLength) < SEG_LEN &&
        overlap(r.offset, 0.5, b.offset, 0.35, 1) && r.spin <= 0) {
      if (r.shield > 0) r.shield = 0; else { r.spin = 1.6; if (mode === 'race') say(r.name + ' SLIPPED!', 1.4); }
      b.z = -999999;
    }
  }
}
function advance(r, dt) {
  const before = ((r.z % trackLength) + trackLength) % trackLength;
  r.z += r.speed * dt;
  const after = ((r.z % trackLength) + trackLength) % trackLength;
  if (after < before && r.speed > 0) {
    r.lap++;
    if (r.lap > TOTAL_LAPS && !r.finished) { r.finished = true; r.finishTime = raceTime; }
  }
}
function update(dt) {
  modeT += dt;
  if (messageT > 0) messageT -= dt;
  if (shake > 0) shake = Math.max(0, shake - dt * 2.4);
  if (mode === 'countdown') {
    const step = Math.floor(modeT);
    if (step !== update._cd) { update._cd = step; beep(step >= 3 ? 880 : 440, 0.22, 'square', 0.07); }
    if (modeT >= 3.4) { mode = 'race'; modeT = 0; lapStart = 0; say('GO!', 1.1); }
    return;
  }
  if (mode !== 'race') return;
  raceTime += dt;
  const p = player();
  const seg = findSegment(position + CAM_H * CAM_DEPTH);
  const speedPct = speed / MAX_SPEED;
  const dx = dt * 2.1 * speedPct;
  const steer = (keys['arrowleft'] || keys['a'] ? -1 : 0) + (keys['arrowright'] || keys['d'] ? 1 : 0) + touchSteer;
  const gas = keys['arrowup'] || keys['w'] || touchGas;
  const brake = keys['arrowdown'] || keys['s'];
  const wantDrift = (keys['shift'] || keys['z']) && steer !== 0 && speedPct > 0.45;
  if (wantDrift) {
    if (driftDir === 0) driftDir = steer;
    drift = Math.min(2.4, drift + dt);
    playerX += steer * dx * 1.55;
    if (drift > 1.5 && boostTier < 2) { boostTier = 2; beep(990, 0.2, 'sawtooth', 0.05, 1500); }
    else if (drift > 0.7 && boostTier < 1) { boostTier = 1; beep(740, 0.18, 'sawtooth', 0.05, 1100); }
  } else {
    if (drift > 0.7) { boostT = Math.max(boostT, drift > 1.5 ? 1.5 : 0.85); say(drift > 1.5 ? 'APEX BOOST!' : 'DRIFT BOOST!', 1.1); beep(320, 0.45, 'sawtooth', 0.06, 1300); }
    drift = 0; driftDir = 0; boostTier = 0;
    playerX += steer * dx;
  }
  playerX -= dx * speedPct * seg.curve * CENTRIFUGAL;
  const offRoad = Math.abs(playerX) > 1;
  let top = MAX_SPEED * (boostT > 0 || starT > 0 ? 1.22 : 1);
  if (offRoad && starT <= 0) top = MAX_SPEED * 0.42;
  if (gas) speed += MAX_SPEED * dt * (boostT > 0 ? 0.75 : 0.46);
  else speed -= MAX_SPEED * dt * 0.30;
  if (brake) speed -= MAX_SPEED * dt * 0.95;
  if (offRoad && speed > top) speed -= MAX_SPEED * dt * 1.1;
  speed = clamp(speed, 0, top);
  if (boostT > 0) boostT -= dt;
  if (starT > 0) starT -= dt;
  if (shieldT > 0) shieldT -= dt;
  if (rouletteT > 0) rouletteT -= dt;
  position += speed * dt;
  while (position >= trackLength) position -= trackLength;
  skyOff += seg.curve * speedPct * dt * 14;
  hillOff += seg.curve * speedPct * dt * 30;
  p.z = position + CAM_H * CAM_DEPTH; p.offset = playerX; p.speed = speed;
  const lapBefore = p.lap;
  advance(p, 0); /* lap crossing handled below via wrap check */
  /* player lap tracking via position wrap */
  if (update._prevPos !== undefined && position < update._prevPos - trackLength / 2 && speed > 0) {
    p.lap++;
    lastLap = raceTime - lapStart; lapStart = raceTime;
    if (!bestLap || lastLap < bestLap) bestLap = lastLap;
    if (p.lap > TOTAL_LAPS) { finishRace(); }
    else if (p.lap === TOTAL_LAPS) say('FINAL LAP!', 2.2);
    else say('LAP ' + p.lap + ' / ' + TOTAL_LAPS, 1.8);
    beep(784, 0.25, 'triangle', 0.07, 1175);
  }
  update._prevPos = position;
  if (p.lap !== lapBefore) { /* keep p.z consistent for progress() */ }
  /* item boxes */
  const here = findSegment(p.z);
  for (const s of [here, segments[(here.index + 1) % segments.length]]) {
    for (const it of s.items) {
      if (!it.taken && overlap(playerX, 0.55, it.offset, 0.4, 1) && !item) {
        it.taken = true; grantItem(); say('ITEM BOX!', 1.0);
      }
    }
  }
  /* rival contact */
  for (const r of racers) {
    if (r.isPlayer) continue;
    updateRival(r, dt);
    const dz = ((r.z - p.z) % trackLength + trackLength) % trackLength;
    if (dz < SEG_LEN * 1.1 && overlap(playerX, 0.6, r.offset, 0.6, 0.8)) {
      if (starT > 0 && r.spin <= 0) { r.spin = 1.8; say(r.name + ' SPUN OUT!', 1.4); beep(200, 0.4, 'square', 0.07, 60); }
      else if (speed > r.speed) { speed = r.speed * 0.92; shake = Math.max(shake, 0.45); beep(140, 0.2, 'square', 0.06, 70); }
    }
  }
  /* keep rivals in segment buckets for rendering */
  for (const s of segments) s.karts.length = 0;
  for (const r of racers) if (!r.isPlayer) findSegment(r.z).karts.push(r);
}
function finishRace() {
  mode = 'finish'; modeT = 0;
  const place = playerPlace();
  for (let i = 0; i < 160; i++) confetti.push({
    x: rr(0, W), y: rr(-H, 0), vx: rr(-30, 30), vy: rr(90, 260),
    c: ['#ffd23f', '#ff5964', '#12c98a', '#1e90ff', '#ffffff'][i % 5], s: rr(5, 12), rot: rr(0, 6)
  });
  beep(659, 0.3, 'triangle', 0.08); setTimeout(function () { beep(880, 0.45, 'triangle', 0.08); }, 180);
  say(place === 1 ? 'YOU WIN!' : 'FINISHED ' + place + ordinal(place), 4);
}
function ordinal(n) { return n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'; }
function fmtTime(t) {
  if (!t) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}

/* ---------- drawing helpers ---------- */
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
function rrect(x, y, w, h, r, color, stroke, lw) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  if (color) { ctx.fillStyle = color; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 4; ctx.stroke(); }
}
function circle(x, y, r, color, stroke, lw) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  if (color) { ctx.fillStyle = color; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 4; ctx.stroke(); }
}
function text(str, x, y, size, color, align, strokeW) {
  ctx.font = '900 ' + size + 'px "Arial Black", Arial, sans-serif';
  ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
  if (strokeW) { ctx.lineWidth = strokeW; ctx.strokeStyle = '#1b0b38'; ctx.lineJoin = 'round'; ctx.strokeText(str, x, y); }
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
const INK = '#1b0b38';
function drawSky(t) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, '#6a3fd4'); g.addColorStop(0.38, '#e04a9a');
  g.addColorStop(0.66, '#ff8a4a'); g.addColorStop(0.88, '#ffc233'); g.addColorStop(1, '#ffecb0');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  /* giant sun with rings */
  const sunX = W * 0.5 - (skyOff % 40), sunY = H * 0.40;
  circle(sunX, sunY, 150, 'rgba(255,214,90,0.35)');
  circle(sunX, sunY, 118, '#ffd23f');
  circle(sunX, sunY, 118, null, 'rgba(255,255,255,0.55)', 6);
  ctx.fillStyle = 'rgba(255,107,53,0.85)';
  for (let i = 0; i < 4; i++) ctx.fillRect(sunX - 118, sunY + 26 + i * 24, 236, 7 + i * 3);
  /* clouds */
  ctx.fillStyle = 'rgba(255,190,170,0.8)';
  for (let i = 0; i < 7; i++) {
    const cx = ((i * 263 - skyOff * 2.2) % (W + 320) + W + 320) % (W + 320) - 160;
    const cy = 52 + (i % 3) * 58, s = 0.8 + (i % 4) * 0.22;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 92 * s, 20 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 52 * s, cy + 8, 64 * s, 16 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  /* far mesas */
  drawRidge(H * 0.52, 120, '#9b57d9', hillOff * 0.35, 0.9);
  drawRidge(H * 0.565, 92, '#7c3cb8', hillOff * 0.7, 1.7);
  /* sea glint band */
  ctx.fillStyle = '#2ec4b6'; ctx.fillRect(0, H * 0.575, W, 10);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 26; i++) ctx.fillRect((i * 97 + t * 40) % W, H * 0.578, 34, 3);
}
function drawRidge(baseY, amp, color, off, freq) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, baseY + amp);
  for (let x = 0; x <= W; x += 32) {
    const y = baseY - Math.abs(Math.sin((x + off) * 0.004 * freq)) * amp - Math.sin((x + off) * 0.011 * freq) * amp * 0.3;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, baseY + amp); ctx.closePath(); ctx.fill();
}
/* A kart seen from behind-three-quarter. w = full width in px. */
function drawKart(x, y, w, body, suit, opts) {
  opts = opts || {};
  const h = w * 0.62, lean = opts.lean || 0;
  ctx.save(); ctx.translate(x, y); ctx.rotate(lean);
  /* shadow */
  ctx.fillStyle = 'rgba(20,5,40,0.4)';
  ctx.beginPath(); ctx.ellipse(0, 0, w * 0.52, h * 0.10, 0, 0, Math.PI * 2); ctx.fill();
  const lw = Math.max(2, w * 0.022);
  /* rear wheels */
  for (const s of [-1, 1]) {
    rrect(s * w * 0.50 - w * 0.13, -h * 0.34, w * 0.26, h * 0.34, w * 0.07, '#14101f', INK, lw);
    circle(s * w * 0.50, -h * 0.17, w * 0.075, '#e8e8f0', INK, lw * 0.8);
    circle(s * w * 0.50, -h * 0.17, w * 0.032, '#ffd23f');
  }
  /* body shell */
  ctx.beginPath();
  ctx.moveTo(-w * 0.44, -h * 0.10); ctx.lineTo(-w * 0.38, -h * 0.52);
  ctx.quadraticCurveTo(0, -h * 0.72, w * 0.38, -h * 0.52);
  ctx.lineTo(w * 0.44, -h * 0.10); ctx.quadraticCurveTo(0, h * 0.04, -w * 0.44, -h * 0.10);
  ctx.closePath(); ctx.fillStyle = body; ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke();
  /* racing stripe + number roundel */
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillRect(-w * 0.07, -h * 0.60, w * 0.14, h * 0.52);
  circle(0, -h * 0.30, w * 0.115, '#ffffff', INK, lw * 0.9);
  text(opts.num || '1', 0, -h * 0.30 + 1, w * 0.17, INK, 'center');
  /* exhausts */
  for (const s of [-1, 1]) {
    circle(s * w * 0.30, -h * 0.16, w * 0.055, '#9aa3b2', INK, lw * 0.8);
    circle(s * w * 0.30, -h * 0.16, w * 0.030, '#22222e');
  }
  if (opts.flame) {
    for (const s of [-1, 1]) {
      const fl = w * (0.30 + 0.14 * Math.sin(opts.t * 40 + s));
      ctx.beginPath();
      ctx.moveTo(s * w * 0.30 - w * 0.05, -h * 0.13);
      ctx.lineTo(s * w * 0.30, -h * 0.13 + fl);
      ctx.lineTo(s * w * 0.30 + w * 0.05, -h * 0.13);
      ctx.closePath(); ctx.fillStyle = '#35c4ff'; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(s * w * 0.30 - w * 0.028, -h * 0.13);
      ctx.lineTo(s * w * 0.30, -h * 0.13 + fl * 0.62);
      ctx.lineTo(s * w * 0.30 + w * 0.028, -h * 0.13);
      ctx.closePath(); ctx.fillStyle = '#eaf9ff'; ctx.fill();
    }
  }
  /* spoiler */
  rrect(-w * 0.46, -h * 0.86, w * 0.92, h * 0.13, w * 0.04, body, INK, lw);
  ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(-w * 0.46, -h * 0.86, w * 0.92, h * 0.045);
  for (const s of [-1, 1]) ctx.fillStyle = INK, ctx.fillRect(s * w * 0.30 - w * 0.025, -h * 0.74, w * 0.05, h * 0.20);
  /* driver: suit torso, arms to wheel, helmet */
  rrect(-w * 0.20, -h * 0.78, w * 0.40, h * 0.34, w * 0.10, suit, INK, lw);
  ctx.strokeStyle = suit; ctx.lineWidth = w * 0.085; ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(s * w * 0.17, -h * 0.66);
    ctx.quadraticCurveTo(s * w * 0.34, -h * 0.60, s * w * 0.27, -h * 0.46); ctx.stroke();
  }
  circle(0, -h * 0.92, w * 0.185, suit === '#ffffff' ? '#ff3d00' : suit, INK, lw);
  ctx.beginPath(); ctx.arc(0, -h * 0.92, w * 0.185, Math.PI * 1.05, Math.PI * 1.95);
  ctx.lineTo(w * 0.185, -h * 0.92); ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.fill();
  rrect(-w * 0.16, -h * 1.00, w * 0.32, h * 0.11, w * 0.05, '#16213e', INK, lw * 0.7);
  ctx.fillStyle = 'rgba(140,220,255,0.9)'; ctx.fillRect(-w * 0.13, -h * 0.985, w * 0.10, h * 0.045);
  ctx.restore();
}

function drawScenery(kind, x, y, s, segIdx) {
  const lw = Math.max(1.5, s * 0.03);
  if (kind === 'palm') {
    ctx.strokeStyle = '#7a4a21'; ctx.lineWidth = s * 0.09; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + s * 0.18, y - s * 0.7, x + s * 0.34, y - s * 1.25); ctx.stroke();
    ctx.strokeStyle = '#0e9f6e'; ctx.lineWidth = s * 0.075;
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * (0.08 + i * 0.17);
      ctx.beginPath(); ctx.moveTo(x + s * 0.34, y - s * 1.25);
      ctx.quadraticCurveTo(x + s * 0.34 + Math.cos(a) * s * 0.55, y - s * 1.25 - Math.sin(a) * s * 0.42,
        x + s * 0.34 + Math.cos(a) * s * 0.85, y - s * 1.25 - Math.sin(a) * s * 0.42 + s * 0.34);
      ctx.stroke();
    }
    circle(x + s * 0.30, y - s * 1.18, s * 0.07, '#8a5a2b', INK, lw * 0.6);
    circle(x + s * 0.42, y - s * 1.14, s * 0.06, '#8a5a2b', INK, lw * 0.6);
  } else if (kind === 'rock') {
    ctx.beginPath();
    ctx.moveTo(x - s * 0.55, y); ctx.lineTo(x - s * 0.30, y - s * 0.62); ctx.lineTo(x + s * 0.12, y - s * 0.85);
    ctx.lineTo(x + s * 0.52, y - s * 0.40); ctx.lineTo(x + s * 0.58, y); ctx.closePath();
    ctx.fillStyle = '#c65d3b'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke();
    ctx.fillStyle = 'rgba(255,190,130,0.8)';
    ctx.beginPath(); ctx.moveTo(x - s * 0.30, y - s * 0.62); ctx.lineTo(x + s * 0.12, y - s * 0.85);
    ctx.lineTo(x + s * 0.20, y - s * 0.45); ctx.lineTo(x - s * 0.08, y - s * 0.40); ctx.closePath(); ctx.fill();
  } else if (kind === 'cactus') {
    ctx.fillStyle = '#12805c'; ctx.strokeStyle = INK; ctx.lineWidth = lw;
    rrect(x - s * 0.11, y - s * 0.95, s * 0.22, s * 0.95, s * 0.10, '#12805c', INK, lw);
    rrect(x - s * 0.38, y - s * 0.72, s * 0.16, s * 0.42, s * 0.08, '#12805c', INK, lw);
    rrect(x + s * 0.22, y - s * 0.60, s * 0.16, s * 0.34, s * 0.08, '#12805c', INK, lw);
    circle(x, y - s * 1.0, s * 0.07, '#ff5964', INK, lw * 0.6);
  } else if (kind === 'cone') {
    ctx.beginPath(); ctx.moveTo(x - s * 0.22, y); ctx.lineTo(x, y - s * 0.55); ctx.lineTo(x + s * 0.22, y);
    ctx.closePath(); ctx.fillStyle = '#ff6b35'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x - s * 0.125, y - s * 0.32, s * 0.25, s * 0.11);
  } else if (kind === 'lamp') {
    ctx.strokeStyle = '#2b2b3d'; ctx.lineWidth = s * 0.06;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - s * 1.5); ctx.stroke();
    circle(x, y - s * 1.55, s * 0.13, '#fff3b0', INK, lw * 0.7);
    circle(x, y - s * 1.55, s * 0.22, 'rgba(255,240,170,0.35)');
  } else if (kind === 'banner') {
    ctx.strokeStyle = '#2b2b3d'; ctx.lineWidth = s * 0.055;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - s * 1.7); ctx.stroke();
    const cols = ['#ff5964', '#ffd23f', '#12c98a', '#1e90ff'];
    ctx.beginPath(); ctx.moveTo(x, y - s * 1.7); ctx.lineTo(x + s * 0.78, y - s * 1.52); ctx.lineTo(x, y - s * 1.28);
    ctx.closePath(); ctx.fillStyle = cols[segIdx % 4]; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw * 0.8; ctx.stroke();
  } else if (kind === 'grandstand') {
    rrect(x - s * 0.95, y - s * 0.95, s * 1.9, s * 0.95, s * 0.05, '#f4f1de', INK, lw);
    ctx.fillStyle = '#e63946'; ctx.fillRect(x - s * 0.95, y - s * 1.12, s * 1.9, s * 0.18);
    const cols = ['#ff5964', '#ffd23f', '#12c98a', '#1e90ff', '#ff8c42', '#ffffff'];
    for (let rI = 0; rI < 4; rI++) for (let cI = 0; cI < 12; cI++) {
      ctx.fillStyle = cols[(rI * 3 + cI + segIdx) % 6];
      ctx.fillRect(x - s * 0.86 + cI * s * 0.148, y - s * 0.86 + rI * s * 0.20, s * 0.11, s * 0.15);
    }
  }
}
function drawItemBox(x, y, s, t, spin) {
  const bob = Math.sin(t * 3 + spin) * s * 0.08;
  ctx.save(); ctx.translate(x, y - s * 0.55 + bob); ctx.rotate(Math.sin(t * 2 + spin) * 0.16);
  circle(0, 0, s * 0.62, 'rgba(120,230,255,0.30)');
  rrect(-s * 0.42, -s * 0.42, s * 0.84, s * 0.84, s * 0.14, 'rgba(64,196,255,0.92)', '#ffffff', Math.max(2, s * 0.07));
  rrect(-s * 0.42, -s * 0.42, s * 0.84, s * 0.30, s * 0.14, 'rgba(255,255,255,0.55)');
  text('?', 0, s * 0.03, s * 0.62, '#ffffff', 'center', Math.max(2, s * 0.08));
  ctx.restore();
}
function project(p, camX, camY, camZ) {
  p.camera.x = (p.world.x || 0) - camX;
  p.camera.y = p.world.y - camY;
  p.camera.z = p.world.z - camZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
function renderRoad(t) {
  const base = findSegment(position);
  const basePct = (position % SEG_LEN) / SEG_LEN;
  const playerSeg = findSegment(position + CAM_H * CAM_DEPTH);
  const playerPct = ((position + CAM_H * CAM_DEPTH) % SEG_LEN) / SEG_LEN;
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);
  let maxY = H, x = 0, dx = -(base.curve * basePct);
  const drawList = [];
  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = segments[(base.index + n) % segments.length];
    seg.looped = seg.index < base.index;
    seg.fog = Math.pow(n / DRAW_DIST, 2) * 0.55;
    seg.clip = maxY;
    const camZ = position - (seg.looped ? trackLength : 0);
    project(seg.p1, playerX * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, playerX * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    drawList.push(seg);
    maxY = seg.p1.screen.y;
  }
  for (let i = drawList.length - 1; i >= 0; i--) {
    const seg = drawList[i];
    const c = seg.color;
    const grass = c ? '#ffc078' : '#ffb066';           /* warm sunset verge */
    const rumble = c ? '#ffffff' : '#e63946';
    const road = c ? '#646a8f' : '#5b6084';
    const lane = c ? '#ffe29a' : null;
    ctx.fillStyle = grass; ctx.fillRect(0, seg.p2.screen.y, W, seg.p1.screen.y - seg.p2.screen.y);
    const w1 = seg.p1.screen.w, w2 = seg.p2.screen.w;
    poly(seg.p1.screen.x - w1 * 1.18, seg.p1.screen.y, seg.p1.screen.x + w1 * 1.18, seg.p1.screen.y,
         seg.p2.screen.x + w2 * 1.18, seg.p2.screen.y, seg.p2.screen.x - w2 * 1.18, seg.p2.screen.y, rumble);
    poly(seg.p1.screen.x - w1, seg.p1.screen.y, seg.p1.screen.x + w1, seg.p1.screen.y,
         seg.p2.screen.x + w2, seg.p2.screen.y, seg.p2.screen.x - w2, seg.p2.screen.y, road);
    if (lane) {
      for (const lx of [-0.34, 0.34]) {
        poly(seg.p1.screen.x + w1 * lx - w1 * 0.018, seg.p1.screen.y, seg.p1.screen.x + w1 * lx + w1 * 0.018, seg.p1.screen.y,
             seg.p2.screen.x + w2 * lx + w2 * 0.018, seg.p2.screen.y, seg.p2.screen.x + w2 * lx - w2 * 0.018, seg.p2.screen.y, lane);
      }
    }
    /* start/finish checkers */
    if (seg.index < 2) {
      const rows = 2, cols = 8;
      for (let rI = 0; rI < rows; rI++) for (let cI = 0; cI < cols; cI++) {
        const fx1 = seg.p1.screen.x - w1 + (2 * w1) * cI / cols, fx2 = seg.p1.screen.x - w1 + (2 * w1) * (cI + 1) / cols;
        const fy1 = seg.p1.screen.y, fy2 = seg.p1.screen.y + (seg.p2.screen.y - seg.p1.screen.y) * (rI + 1) / rows;
        const fy0 = seg.p1.screen.y + (seg.p2.screen.y - seg.p1.screen.y) * rI / rows;
        ctx.fillStyle = (rI + cI) % 2 ? '#14101f' : '#ffffff';
        ctx.fillRect(fx1, fy0, fx2 - fx1, fy2 - fy0);
      }
    }
    if (seg.fog > 0.02) {
      ctx.fillStyle = 'rgba(255,150,90,' + seg.fog.toFixed(3) + ')';
      ctx.fillRect(0, seg.p2.screen.y, W, seg.p1.screen.y - seg.p2.screen.y);
    }
  }
  /* sprites + karts + items, far to near */
  for (let i = drawList.length - 1; i >= 0; i--) {
    const seg = drawList[i];
    const scale = seg.p1.screen.scale;
    for (const sp of seg.sprites) {
      const sx = seg.p1.screen.x + scale * sp.offset * ROAD_W * W / 2;
      const size = scale * W * 330 * sp.scale;
      if (size > 4) drawScenery(sp.kind, sx, seg.p1.screen.y, size, seg.index);
    }
    for (const it of seg.items) {
      if (it.taken) continue;
      const sx = seg.p1.screen.x + scale * it.offset * ROAD_W * W / 2;
      const size = scale * W * 150;
      if (size > 5) drawItemBox(sx, seg.p1.screen.y, size, t, it.spin);
    }
    for (const b of bananas) {
      const bSeg = findSegment(b.z);
      if (bSeg === seg) {
        const sx = seg.p1.screen.x + scale * b.offset * ROAD_W * W / 2;
        const size = scale * W * 80;
        if (size > 4) {
          ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = INK; ctx.lineWidth = Math.max(1.5, size * 0.08);
          ctx.beginPath(); ctx.arc(sx, seg.p1.screen.y - size * 0.3, size * 0.5, 0.15 * Math.PI, 0.95 * Math.PI); ctx.stroke();
        }
      }
    }
    for (const r of seg.karts) {
      const pct = ((r.z % SEG_LEN) + SEG_LEN) % SEG_LEN / SEG_LEN;
      const kx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) +
        lerp(scale, seg.p2.screen.scale, pct) * r.offset * ROAD_W * W / 2;
      const ky = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      const kw = lerp(scale, seg.p2.screen.scale, pct) * W * 400;
      if (kw > 6) {
        drawKart(kx, ky, kw, r.body, r.suit, { num: String(RIVALS.findIndex(function (q) { return q.name === r.name; }) + 2), t: t });
        if (kw > 90) text(r.name, kx, ky - kw * 0.78, Math.min(30, kw * 0.16), '#ffffff', 'center', 5);
      }
    }
  }
}

function drawPlayerKart(t) {
  const speedPct = speed / MAX_SPEED;
  const bounce = Math.sin(t * 26) * speedPct * 4;
  const lean = driftDir * 0.16 + (keys['arrowleft'] || keys['a'] ? -0.05 : keys['arrowright'] || keys['d'] ? 0.05 : 0);
  const kx = W / 2 + (shake ? (rnd() - 0.5) * shake * 26 : 0);
  const ky = H - 26 + bounce;
  if (drift > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 9; i++) {
      const px = kx + driftDir * -190 + (rnd() - 0.5) * 130;
      circle(px, ky - 14 - rnd() * 44, 16 + rnd() * 30, 'rgba(255,255,255,' + (0.35 + rnd() * 0.4).toFixed(2) + ')');
    }
    const sparkCol = drift > 1.5 ? '#35c4ff' : drift > 0.7 ? '#ff8c42' : '#ffe29a';
    for (let i = 0; i < 12; i++) {
      circle(kx - driftDir * 205 + (rnd() - 0.5) * 90, ky - 10 - rnd() * 36, 4 + rnd() * 6, sparkCol);
    }
  }
  if (starT > 0) circle(kx, ky - 150, 235, 'rgba(255,210,63,0.30)', 'rgba(255,210,63,0.9)', 7);
  if (shieldT > 0) circle(kx, ky - 150, 225, 'rgba(64,196,255,0.20)', 'rgba(140,230,255,0.95)', 7);
  drawKart(kx, ky, 430, PLAYER.body, PLAYER.suit,
    { num: '1', lean: lean, flame: boostT > 0 || starT > 0, t: t });
  if (boostT > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 14; i++) {
      const ly = rnd() * H, lx = rnd() < 0.5 ? rnd() * 190 : W - rnd() * 190;
      ctx.fillRect(lx, ly, 70 + rnd() * 90, 5);
    }
  }
}
function drawHUD(t) {
  const p = player(), place = playerPlace();
  /* position + lap, top-left */
  rrect(24, 22, 252, 118, 18, 'rgba(27,11,56,0.82)', '#ffd23f', 4);
  text(place + ordinal(place), 92, 66, 58, place === 1 ? '#ffd23f' : '#ffffff', 'center', 7);
  text('of 8', 168, 78, 26, '#ffe29a', 'left', 4);
  text('LAP ' + Math.min(p.lap, TOTAL_LAPS) + '/' + TOTAL_LAPS, 150, 116, 34, '#ffffff', 'center', 6);
  /* time, top-right */
  rrect(W - 286, 22, 262, 118, 18, 'rgba(27,11,56,0.82)', '#35c4ff', 4);
  text(fmtTime(raceTime), W - 155, 58, 44, '#ffffff', 'center', 6);
  text('BEST ' + fmtTime(bestLap), W - 155, 102, 26, '#8ce6ff', 'center', 4);
  /* speed, bottom-right */
  const kmh = Math.round(speed / MAX_SPEED * 212);
  rrect(W - 250, H - 128, 226, 104, 18, 'rgba(27,11,56,0.82)', '#ff5964', 4);
  text(String(kmh), W - 128, H - 84, 56, '#ffffff', 'right', 7);
  text('km/h', W - 44, H - 66, 24, '#ffb3ba', 'right', 4);
  /* item slot, bottom-left */
  rrect(24, H - 150, 128, 128, 20, 'rgba(27,11,56,0.85)', item ? '#ffd23f' : 'rgba(255,255,255,0.45)', 5);
  if (item) {
    const shown = rouletteT > 0 ? ['TURBO', 'STAR', 'SHIELD', 'BANANA'][Math.floor(t * 11) % 4] : item;
    const icons = { TURBO: '🚀', STAR: '★', SHIELD: '🛡', BANANA: '🍌' };
    text(icons[shown] || '?', 88, H - 98, 58, '#ffd23f', 'center', 5);
    text(shown, 88, H - 44, 22, '#ffffff', 'center', 4);
    if (rouletteT <= 0) text('X', 136, H - 138, 24, '#ffd23f', 'center', 4);
  } else {
    text('?', 88, H - 92, 52, 'rgba(255,255,255,0.5)', 'center', 5);
    text('ITEM', 88, H - 44, 20, 'rgba(255,255,255,0.65)', 'center', 4);
  }
  /* standings tower, right edge */
  const st = standings();
  rrect(W - 196, 168, 172, 8 * 34 + 16, 14, 'rgba(27,11,56,0.66)');
  st.forEach(function (r, i) {
    const y = 196 + i * 34;
    circle(W - 168, y, 11, r.body, '#ffffff', 2.5);
    text((i + 1) + ' ' + r.name, W - 148, y + 1, 21, r.isPlayer ? '#ffd23f' : '#ffffff', 'left', 4);
  });
  /* minimap progress bar, top-center */
  rrect(W / 2 - 240, 26, 480, 30, 15, 'rgba(27,11,56,0.75)', 'rgba(255,255,255,0.6)', 3);
  for (const r of racers) {
    const frac = clamp(progress(r) / (TOTAL_LAPS * trackLength), 0, 1);
    circle(W / 2 - 224 + frac * 448, 41, r.isPlayer ? 11 : 8, r.body, '#ffffff', 2.5);
  }
  text('🏁', W / 2 + 252, 42, 26, '#ffffff', 'center');
  if (messageT > 0 && message) text(message, W / 2, 148, 64, '#ffd23f', 'center', 10);
  if (mode === 'countdown') {
    const n = 3 - Math.floor(modeT);
    for (let i = 0; i < 3; i++) circle(W / 2 - 70 + i * 70, 240, 30, modeT > i ? '#ff3d00' : 'rgba(27,11,56,0.7)', '#ffffff', 5);
    text(n > 0 ? String(n) : 'GO!', W / 2, 340, 130, '#ffffff', 'center', 14);
  }
  if (paused) text('PAUSED — P to resume', W / 2, H / 2, 54, '#ffffff', 'center', 9);
}
function drawCover(t) {
  /* title */
  text('SUNSET APEX', W / 2, 108, 118, '#ffffff', 'center', 16);
  text('KART GP', W / 2, 208, 118, '#ffd23f', 'center', 16);
  rrect(W / 2 - 330, 252, 660, 52, 26, 'rgba(27,11,56,0.85)', '#ff5964', 4);
  text('3 LAPS · 8 KARTS · DRIFT · ITEMS · ONE WINNER', W / 2, 279, 29, '#ffffff', 'center', 4);
  /* start gantry */
  ctx.fillStyle = '#2b2b3d';
  ctx.fillRect(120, 330, 26, 300); ctx.fillRect(W - 146, 330, 26, 300);
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
    ctx.fillStyle = (i + j) % 2 ? '#14101f' : '#ffffff';
    ctx.fillRect(120 + i * (W - 240) / 16, 316 + j * 26, (W - 240) / 16, 26);
  }
  text('★ START ★', W / 2, 342, 34, '#ffd23f', 'center', 6);
  /* blinking prompt + controls */
  if (Math.sin(t * 4) > -0.25) text('PRESS ENTER TO RACE', W / 2, 648, 46, '#ffffff', 'center', 9);
  text('←→ steer · ↑ gas · SHIFT drift · X item · M mute', W / 2, 692, 25, '#ffe29a', 'center', 5);
}
function drawFinish(t) {
  const st = standings();
  const place = playerPlace();
  ctx.fillStyle = 'rgba(27,11,56,0.22)'; ctx.fillRect(0, 0, W, H);
  text(place === 1 ? '🏆 YOU WIN! 🏆' : 'FINISHED ' + place + ordinal(place), W / 2, 92, 92,
    place === 1 ? '#ffd23f' : '#ffffff', 'center', 14);
  /* podium: 2nd, 1st, 3rd with giant karts */
  const podium = [
    { r: st[1], x: W / 2 - 330, h: 120, label: '2' },
    { r: st[0], x: W / 2, h: 190, label: '1' },
    { r: st[2], x: W / 2 + 330, h: 84, label: '3' }
  ];
  for (const p of podium) {
    if (!p.r) continue;
    const baseY = H - 96;
    rrect(p.x - 150, baseY - p.h, 300, p.h, 10, p.label === '1' ? '#ffd23f' : '#e8e8f0', INK, 6);
    text(p.label, p.x, baseY - p.h / 2, 84, INK, 'center');
    const bob = Math.abs(Math.sin(t * 5 + p.x)) * 16;
    drawKart(p.x, baseY - p.h - bob, p.label === '1' ? 360 : 300, p.r.body, p.r.suit, { num: p.label, t: t });
    text(p.r.name, p.x, baseY - p.h - (p.label === '1' ? 268 : 228) - bob, 36,
      p.r.isPlayer ? '#ffd23f' : '#ffffff', 'center', 7);
  }
  /* trophy over winner */
  const tx = W / 2 - 452, ty = 210 + Math.sin(t * 3) * 8;
  ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = INK; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(tx - 44, ty - 52); ctx.lineTo(tx + 44, ty - 52);
  ctx.quadraticCurveTo(tx + 40, ty + 18, tx, ty + 26);
  ctx.quadraticCurveTo(tx - 40, ty + 18, tx - 44, ty - 52); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(tx - 52, ty - 34, 20, Math.PI * 0.5, Math.PI * 1.6); ctx.stroke();
  ctx.beginPath(); ctx.arc(tx + 52, ty - 34, 20, Math.PI * 1.4, Math.PI * 0.5); ctx.stroke();
  ctx.fillRect(tx - 10, ty + 26, 20, 26); rrect(tx - 36, ty + 50, 72, 16, 5, '#ffd23f', INK, 4);
  text('★', tx, ty - 22, 44, '#ff8c42', 'center');
  /* full results strip */
  rrect(W / 2 - 470, H - 82, 940, 56, 16, 'rgba(27,11,56,0.88)', '#ffd23f', 3);
  st.forEach(function (r, i) {
    circle(W / 2 - 448 + i * 122, H - 54, 11, r.body, '#ffffff', 2.5);
    text((i + 1) + ' ' + r.name.slice(0, 6), W / 2 - 432 + i * 122, H - 53, 19, r.isPlayer ? '#ffd23f' : '#ffffff', 'left', 4);
  });
  for (const c of confetti) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = c.c; ctx.fillRect(-c.s / 2, -c.s / 4, c.s, c.s / 2); ctx.restore();
  }
  text('ENTER — race again', W / 2, 150, 26, '#ffffff', 'center', 5);
}
function render(t) {
  ctx.save();
  if (shake > 0) ctx.translate((rnd() - 0.5) * shake * 18, (rnd() - 0.5) * shake * 12);
  drawSky(t);
  renderRoad(t);
  if (mode === 'cover') {
    /* grid of giant karts under the title */
    const gridPos = [[300, 640, 300], [980, 640, 300], [640, 700, 430]];
    drawKart(gridPos[0][0], gridPos[0][1], gridPos[0][2], RIVALS[0].body, RIVALS[0].suit, { num: '2', t: t });
    drawKart(gridPos[1][0], gridPos[1][1], gridPos[1][2], RIVALS[1].body, RIVALS[1].suit, { num: '3', t: t });
    drawKart(gridPos[2][0], gridPos[2][1], gridPos[2][2], PLAYER.body, PLAYER.suit, { num: '1', t: t });
    drawCover(t);
  } else if (mode === 'finish') {
    drawFinish(t);
  } else {
    drawPlayerKart(t);
    drawHUD(t);
  }
  ctx.restore();
}
/* ---------- deterministic screenshot presets ---------- */
function setupShot(name) {
  buildTrack(); makeRacers();
  const p = player();
  if (name === 'cover') {
    mode = 'cover'; position = p.z - CAM_H * CAM_DEPTH - SEG_LEN * 6; playerX = 0; speed = 0;
    for (const r of racers) if (!r.isPlayer) findSegment(r.z).karts.push(r);
  } else if (name === 'play') {
    mode = 'race'; raceTime = 74.3; bestLap = 61.2; p.lap = 2;
    position = trackLength * 0.30; playerX = -0.18; speed = MAX_SPEED * 0.86;
    p.z = position + CAM_H * CAM_DEPTH; p.offset = playerX;
    const offs = [-0.5, 0.42, -0.1, 0.62, -0.68, 0.15, 0.8];
    const gaps = [6, 13, 21, -4, -9, -15, -22];   /* 2nd place: three rivals in sight ahead */
    racers.forEach(function (r, i) {
      if (r.isPlayer) return;
      r.z = p.z + SEG_LEN * gaps[i]; r.offset = offs[i]; r.lap = 2; r.speed = MAX_SPEED * 0.8;
      if (gaps[i] > 0) r.lap = 2; else r.z = p.z + SEG_LEN * gaps[i];
      findSegment(r.z).karts.push(r);
    });
    /* three ahead means 4th; nudge two of them a lap down in progress terms */
    racers[1].lap = 1; racers[2].lap = 1;
    item = 'TURBO'; say('LAP 2 / 3', 9);
  } else if (name === 'mech') {
    mode = 'race'; raceTime = 132.8; bestLap = 58.4; p.lap = 3;
    position = trackLength * 0.58; playerX = 0.34; speed = MAX_SPEED * 0.94;
    p.z = position + CAM_H * CAM_DEPTH; p.offset = playerX;
    drift = 1.9; driftDir = 1; boostT = 0.9; item = 'STAR'; shieldT = 5;
    const offs = [0.5, -0.45, 0.05, -0.7, 0.72, -0.2, 0.3];
    racers.forEach(function (r, i) {
      if (r.isPlayer) return;
      /* leading the final lap, lapped traffic ahead to weave through */
      r.z = p.z + SEG_LEN * (6 + i * 6); r.offset = offs[i]; r.lap = 2; r.speed = MAX_SPEED * 0.85;
      findSegment(r.z).karts.push(r);
    });
    say('APEX BOOST!', 9);
  } else if (name === 'victory') {
    mode = 'finish'; raceTime = 186.4; p.lap = 4;
    position = trackLength * 0.02; playerX = 0; speed = MAX_SPEED * 0.5;
    p.z = position + CAM_H * CAM_DEPTH;
    racers.forEach(function (r, i) {
      if (r.isPlayer) { r.z = trackLength * 0.03; return; }
      r.lap = 3; r.z = trackLength * (0.80 - i * 0.045); r.offset = (i % 2 ? 0.45 : -0.45);
      findSegment(r.z).karts.push(r);
    });
    for (let i = 0; i < 170; i++) confetti.push({
      x: rr(0, W), y: rr(0, H * 0.75), vx: 0, vy: 0,
      c: ['#ffd23f', '#ff5964', '#12c98a', '#1e90ff', '#ffffff'][i % 5], s: rr(6, 14), rot: rr(0, 6)
    });
  }
  render(2.35);
}
if (SHOT) {
  setupShot(SHOT);
} else {
  buildTrack(); makeRacers();
  const p = player();
  position = p.z - CAM_H * CAM_DEPTH - SEG_LEN * 6;
  for (const r of racers) if (!r.isPlayer) findSegment(r.z).karts.push(r);
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!paused) {
      if (mode === 'finish') {
        for (const c of confetti) { c.x += c.vx * dt; c.y += c.vy * dt; c.rot += dt * 4; if (c.y > H + 20) c.y = -20; }
      }
      update(dt);
    }
    render(now / 1000);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
