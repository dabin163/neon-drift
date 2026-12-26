'use strict';
/* NEON DRIFT — arena survival shooter. Pure Canvas + WebAudio, no assets. */
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = W * DPR; cv.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize); resize();

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const dist2 = (a, b) => { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; };
const angTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);

/* ---------- audio: everything synthesized ---------- */
const AudioSys = {
  ctx: null, master: null, muted: false, beatTimer: 0, beatStep: 0,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  },
  tone(freq, dur, type, vol, slideTo) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'square'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol || 0.15, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur, vol, low) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime, n = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = low || 1200;
    const g = this.ctx.createGain(); g.gain.value = vol || 0.2;
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t);
  },
  shoot() { this.tone(rand(760, 920), 0.07, 'square', 0.045, 220); },
  boom(big) { this.noise(big ? 0.5 : 0.22, big ? 0.5 : 0.22, big ? 500 : 900); this.tone(big ? 90 : 140, big ? 0.45 : 0.2, 'sine', 0.3, 40); },
  hit() { this.tone(200, 0.08, 'sawtooth', 0.08, 90); },
  hurt() { this.noise(0.3, 0.4, 700); this.tone(160, 0.3, 'sawtooth', 0.25, 50); },
  dash() { this.noise(0.16, 0.12, 2600); this.tone(320, 0.16, 'sine', 0.08, 900); },
  pickup() { this.tone(880, 0.09, 'sine', 0.12); setTimeout(() => this.tone(1320, 0.12, 'sine', 0.12), 55); },
  levelup() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.16, 'triangle', 0.16), i * 70)); },
  wave() { this.tone(392, 0.18, 'triangle', 0.16); setTimeout(() => this.tone(587, 0.22, 'triangle', 0.16), 120); },
  boss() { [110, 110, 165, 110].forEach((f, i) => setTimeout(() => this.tone(f, 0.28, 'sawtooth', 0.2), i * 200)); },
  beat(dt, intensity) { // driving synth pulse while playing
    if (!this.ctx || this.muted) return;
    this.beatTimer -= dt;
    if (this.beatTimer <= 0) {
      this.beatTimer = 0.24;
      const s = this.beatStep++ % 16;
      if (s % 4 === 0) this.tone(55, 0.16, 'sine', 0.32, 38);            // kick
      if (s % 8 === 4) this.noise(0.06, 0.07, 5000);                     // hat-ish
      const bass = [110, 110, 130.8, 110, 98, 98, 146.8, 164.8][Math.floor(s / 2) % 8];
      if (s % 2 === 0) this.tone(bass, 0.2, 'triangle', 0.10 + intensity * 0.05);
    }
  }
};

/* ---------- input ---------- */
const keys = {};
const mouse = { x: W / 2, y: H / 2 - 100, down: false };
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'Enter' && state !== 'playing') startGame();
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
cv.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
cv.addEventListener('mousedown', e => { mouse.down = true; mouse.x = e.clientX; mouse.y = e.clientY; });
window.addEventListener('mouseup', () => { mouse.down = false; });

/* twin virtual sticks for touch */
const sticks = { move: null, aim: null };
let lastTapL = 0;
cv.addEventListener('touchstart', e => {
  e.preventDefault(); AudioSys.init();
  for (const t of e.changedTouches) {
    if (t.clientX < W / 2 && !sticks.move) {
      const now = performance.now();
      if (now - lastTapL < 300) tryDash();
      lastTapL = now;
      sticks.move = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY };
    } else if (!sticks.aim) {
      sticks.aim = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY };
    }
  }
}, { passive: false });
cv.addEventListener('touchmove', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    for (const s of [sticks.move, sticks.aim]) {
      if (s && s.id === t.identifier) { s.x = t.clientX; s.y = t.clientY; }
    }
  }
}, { passive: false });
const endTouch = e => {
  for (const t of e.changedTouches) {
    if (sticks.move && sticks.move.id === t.identifier) sticks.move = null;
    if (sticks.aim && sticks.aim.id === t.identifier) sticks.aim = null;
  }
};
cv.addEventListener('touchend', endTouch); cv.addEventListener('touchcancel', endTouch);

/* ---------- game state ---------- */
let state = 'menu'; // menu | playing | paused | over
let player, bullets, ebullets, enemies, particles, pickups, texts, stars;
let score, kills, wave, waveLeft, spawnQueue, spawnTimer, combo, comboTimer, shake, hitStop, flash, timeAlive, banner, bannerTimer;
let best = +(localStorage.getItem('neonDriftBest') || 0);

function makeStars() {
  stars = [];
  for (let i = 0; i < 160; i++) stars.push({ x: Math.random(), y: Math.random(), z: rand(0.2, 1), tw: rand(0, TAU) });
}
makeStars();

function resetGame() {
  player = {
    x: W / 2, y: H / 2, vx: 0, vy: 0, r: 13, angle: -Math.PI / 2,
    hp: 100, maxHp: 100, speed: 330, fireCd: 0, dashCd: 0, dashing: 0, invuln: 0,
    weapon: 1, energy: 0, energyNeed: 6, trail: []
  };
  bullets = []; ebullets = []; enemies = []; particles = []; pickups = []; texts = [];
  score = 0; kills = 0; wave = 0; waveLeft = 0; spawnQueue = []; spawnTimer = 0;
  combo = 0; comboTimer = 0; shake = 0; hitStop = 0; flash = 0; timeAlive = 0;
  banner = ''; bannerTimer = 0;
  nextWave();
}

function nextWave() {
  wave++;
  spawnQueue = [];
  const n = 7 + wave * 5;
  for (let i = 0; i < n; i++) {
    const roll = Math.random();
    let type = 'chaser';
    if (wave >= 2 && roll < 0.26) type = 'dart';
    else if (wave >= 3 && roll < 0.42) type = 'weaver';
    else if (wave >= 4 && roll < 0.54) type = 'tank';
    else if (wave >= 3 && roll < 0.66) type = 'shooter';
    spawnQueue.push(type);
  }
  if (wave % 5 === 0) { spawnQueue.push('boss'); banner = '⚠ BOSS INCOMING ⚠'; AudioSys.boss(); }
  else { banner = 'WAVE ' + wave; AudioSys.wave(); }
  bannerTimer = 1.8;
  spawnTimer = 0.4;
}

const ENEMY = {
  chaser:  { r: 15, hp: 3,  speed: 124, score: 100, color: '#ff2fb3', dmg: 13 },
  dart:    { r: 11, hp: 2,  speed: 225, score: 150, color: '#ffb300', dmg: 10 },
  weaver:  { r: 14, hp: 4,  speed: 148, score: 200, color: '#7b5cff', dmg: 13 },
  shooter: { r: 15, hp: 5,  speed: 97,  score: 250, color: '#ff5533', dmg: 13 },
  tank:    { r: 27, hp: 24, speed: 60,  score: 500, color: '#ff2255', dmg: 24 },
  boss:    { r: 52, hp: 300, speed: 66, score: 5000, color: '#ff0044', dmg: 32 }
};

function spawnEnemy(type) {
  const base = ENEMY[type];
  const side = Math.floor(rand(0, 4));
  let x, y;
  if (side === 0) { x = rand(0, W); y = -50; }
  else if (side === 1) { x = W + 50; y = rand(0, H); }
  else if (side === 2) { x = rand(0, W); y = H + 50; }
  else { x = -50; y = rand(0, H); }
  const hpScale = 1 + Math.max(0, wave - 2) * 0.24;
  enemies.push({
    type, x, y, vx: 0, vy: 0, r: base.r,
    hp: Math.round(base.hp * hpScale), maxHp: Math.round(base.hp * hpScale),
    speed: base.speed * rand(0.88, 1.12) * (1 + Math.max(0, wave - 2) * 0.025),
    score: base.score, color: base.color, dmg: base.dmg,
    t: rand(0, TAU), shootCd: rand(1.0, 2.0), flash: 0, spawnIn: 0.35, phase: 0
  });
  burst(x, y, base.color, 10, 160, 0.35, 2.5);
}

function burst(x, y, color, n, speed, life, size) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), s = rand(speed * 0.25, speed);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(life * 0.4, life), maxLife: life, color, size: rand(size * 0.5, size) });
  }
  if (particles.length > 900) particles.splice(0, particles.length - 900);
}
function addText(x, y, str, color, size) {
  texts.push({ x, y, str, color: color || '#fff', size: size || 16, life: 0.9 });
}

function tryDash() {
  if (state !== 'playing' || !player || player.dashCd > 0) return;
  let dx = player.vx, dy = player.vy;
  if (Math.hypot(dx, dy) < 10) { dx = Math.cos(player.angle); dy = Math.sin(player.angle); }
  const m = Math.hypot(dx, dy);
  player.vx = dx / m * 980; player.vy = dy / m * 980;
  player.dashing = 0.16; player.dashCd = 1.1; player.invuln = Math.max(player.invuln, 0.22);
  AudioSys.dash();
  burst(player.x, player.y, '#00f5ff', 14, 220, 0.3, 3);
}

/* ---------- update ---------- */
function update(dt) {
  timeAlive += dt;
  AudioSys.beat(dt, clamp(wave / 10, 0, 1));
  if (bannerTimer > 0) bannerTimer -= dt;
  if (comboTimer > 0) { comboTimer -= dt; if (comboTimer <= 0) combo = 0; }
  shake = Math.max(0, shake - dt * 46);
  flash = Math.max(0, flash - dt * 2.4);

  /* --- player movement --- */
  let mx = 0, my = 0;
  if (keys.KeyA || keys.ArrowLeft) mx -= 1;
  if (keys.KeyD || keys.ArrowRight) mx += 1;
  if (keys.KeyW || keys.ArrowUp) my -= 1;
  if (keys.KeyS || keys.ArrowDown) my += 1;
  if (sticks.move) {
    const dx = sticks.move.x - sticks.move.ox, dy = sticks.move.y - sticks.move.oy;
    const m = Math.hypot(dx, dy);
    if (m > 8) { mx = dx / m * clamp(m / 55, 0, 1); my = dy / m * clamp(m / 55, 0, 1); }
  }
  const mm = Math.hypot(mx, my);
  if (mm > 1) { mx /= mm; my /= mm; }
  const accel = player.dashing > 0 ? 0 : 2400;
  player.vx += mx * accel * dt; player.vy += my * accel * dt;
  const damp = Math.pow(player.dashing > 0 ? 0.12 : 0.0009, dt);
  player.vx *= damp; player.vy *= damp;
  const spd = Math.hypot(player.vx, player.vy), maxSpd = player.dashing > 0 ? 1100 : player.speed;
  if (spd > maxSpd) { player.vx *= maxSpd / spd; player.vy *= maxSpd / spd; }
  player.x = clamp(player.x + player.vx * dt, player.r, W - player.r);
  player.y = clamp(player.y + player.vy * dt, player.r, H - player.r);
  player.dashCd = Math.max(0, player.dashCd - dt);
  player.dashing = Math.max(0, player.dashing - dt);
  player.invuln = Math.max(0, player.invuln - dt);
  if (keys.ShiftLeft || keys.ShiftRight || keys.Space) tryDash();
  player.trail.push({ x: player.x, y: player.y, a: player.angle });
  if (player.trail.length > 16) player.trail.shift();
  if (Math.random() < 0.7 && spd > 60)
    particles.push({ x: player.x - Math.cos(player.angle) * 14, y: player.y - Math.sin(player.angle) * 14,
      vx: -player.vx * 0.25 + rand(-30, 30), vy: -player.vy * 0.25 + rand(-30, 30),
      life: 0.32, maxLife: 0.32, color: '#00c8ff', size: rand(1.5, 3.5) });

  /* --- aiming & firing --- */
  let firing = mouse.down;
  if (sticks.aim) {
    const dx = sticks.aim.x - sticks.aim.ox, dy = sticks.aim.y - sticks.aim.oy;
    if (Math.hypot(dx, dy) > 10) { player.angle = Math.atan2(dy, dx); firing = true; }
  } else {
    player.angle = Math.atan2(mouse.y - player.y, mouse.x - player.x);
  }
  player.fireCd -= dt;
  if (firing && player.fireCd <= 0) {
    const w = player.weapon;
    player.fireCd = Math.max(0.075, 0.16 - w * 0.011);
    const shots = w >= 5 ? 3 : w >= 3 ? 2 : 1;
    for (let i = 0; i < shots; i++) {
      const spread = (i - (shots - 1) / 2) * 0.09 + rand(-0.016, 0.016);
      const a = player.angle + spread, bs = 760;
      bullets.push({ x: player.x + Math.cos(a) * 18, y: player.y + Math.sin(a) * 18,
        vx: Math.cos(a) * bs + player.vx * 0.25, vy: Math.sin(a) * bs + player.vy * 0.25,
        r: w >= 4 ? 5 : 4, dmg: w >= 6 ? 2 : 1, life: 0.85 });
    }
    player.vx -= Math.cos(player.angle) * 14; player.vy -= Math.sin(player.angle) * 14; // recoil
    AudioSys.shoot();
  }

  /* --- spawning --- */
  if (spawnQueue.length) {
    spawnTimer -= dt;
    if (spawnTimer <= 0) { spawnEnemy(spawnQueue.shift()); spawnTimer = Math.max(0.14, 0.60 - wave * 0.05); }
  } else if (!enemies.length) {
    score += 250 * wave;
    addText(W / 2, H / 2 - 70, 'WAVE CLEAR  +' + (250 * wave), '#38ffb0', 26);
    player.hp = Math.min(player.maxHp, player.hp + 5);
    nextWave();
  }

  /* --- bullets --- */
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (b.life <= 0 || b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) { bullets.splice(i, 1); continue; }
    for (let j = enemies.length - 1; j >= 0; j--) {
      const e = enemies[j];
      if (e.spawnIn > 0) continue;
      const rr = b.r + e.r;
      if (dist2(b, e) < rr * rr) {
        bullets.splice(i, 1);
        e.hp -= b.dmg; e.flash = 0.09;
        e.vx += b.vx * 0.045; e.vy += b.vy * 0.045; // knockback
        burst(b.x, b.y, e.color, 4, 200, 0.25, 2.5);
        if (e.hp <= 0) killEnemy(j); else AudioSys.hit();
        break;
      }
    }
  }
  for (let i = ebullets.length - 1; i >= 0; i--) {
    const b = ebullets[i];
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (b.life <= 0 || b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) { ebullets.splice(i, 1); continue; }
    const rr = b.r + player.r - 3;
    if (dist2(b, player) < rr * rr) { ebullets.splice(i, 1); hurtPlayer(b.dmg); }
  }

  /* --- enemies --- */
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    e.t += dt; e.flash = Math.max(0, e.flash - dt);
    if (e.spawnIn > 0) { e.spawnIn -= dt; continue; }
    const a = angTo(e, player), d = Math.sqrt(dist2(e, player));
    let tx = Math.cos(a), ty = Math.sin(a);
    if (e.type === 'weaver') { const s = Math.sin(e.t * 4.2); tx += -ty * s * 0.9; ty += tx * s * 0.9; }
    if (e.type === 'shooter' && d < 300) { tx = -tx * 0.7; ty = -ty * 0.7; }
    if (e.type === 'dart') { const lunge = (Math.sin(e.t * 2.4) > 0.55) ? 1.9 : 0.55; tx *= lunge; ty *= lunge; }
    e.vx += tx * e.speed * 2.6 * dt; e.vy += ty * e.speed * 2.6 * dt;
    const ed = Math.pow(0.02, dt); e.vx *= ed; e.vy *= ed;
    const es = Math.hypot(e.vx, e.vy), eMax = e.speed * (e.type === 'dart' ? 2 : 1.15);
    if (es > eMax) { e.vx *= eMax / es; e.vy *= eMax / es; }
    e.x += e.vx * dt; e.y += e.vy * dt;

    if ((e.type === 'shooter' || e.type === 'boss') && d < 640) {
      e.shootCd -= dt;
      if (e.shootCd <= 0) {
        if (e.type === 'boss') {
          e.shootCd = e.hp < e.maxHp * 0.4 ? 0.95 : 1.45;
          const n = e.hp < e.maxHp * 0.4 ? 20 : 14, off = rand(0, TAU);
          for (let k = 0; k < n; k++) {
            const ba = off + k / n * TAU;
            ebullets.push({ x: e.x, y: e.y, vx: Math.cos(ba) * 235, vy: Math.sin(ba) * 235, r: 6, dmg: 14, life: 4 });
          }
          if (Math.random() < 0.75) spawnEnemy('dart');
          AudioSys.tone(180, 0.25, 'sawtooth', 0.14, 70);
        } else {
          e.shootCd = rand(1.4, 2.1);
          ebullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * 330, vy: Math.sin(a) * 330, r: 5, dmg: 12, life: 3.5 });
          AudioSys.tone(440, 0.12, 'sawtooth', 0.06, 180);
        }
      }
    }
    const rr = e.r + player.r - 2;
    if (dist2(e, player) < rr * rr) {
      if (player.dashing > 0) { e.hp -= 3; e.flash = 0.1; e.vx += player.vx * 0.5; e.vy += player.vy * 0.5; if (e.hp <= 0) killEnemy(i); }
      else { hurtPlayer(e.dmg); e.vx -= tx * 260; e.vy -= ty * 260; }
    }
  }

  /* --- pickups --- */
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.t += dt; p.life -= dt;
    const d2 = dist2(p, player);
    if (d2 < 170 * 170) { const a = angTo(p, player), pull = 560 * (1 - Math.sqrt(d2) / 170) + 120; p.vx += Math.cos(a) * pull * dt * 3; p.vy += Math.sin(a) * pull * dt * 3; }
    p.vx *= Math.pow(0.05, dt); p.vy *= Math.pow(0.05, dt);
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (d2 < 30 * 30) { pickups.splice(i, 1); collectPickup(p); continue; }
    if (p.life <= 0) pickups.splice(i, 1);
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.pow(0.08, dt); p.vy *= Math.pow(0.08, dt);
    p.life -= dt; if (p.life <= 0) particles.splice(i, 1);
  }
  for (let i = texts.length - 1; i >= 0; i--) {
    const t = texts[i]; t.y -= 44 * dt; t.life -= dt;
    if (t.life <= 0) texts.splice(i, 1);
  }
}

function killEnemy(idx) {
  const e = enemies[idx];
  enemies.splice(idx, 1);
  kills++;
  combo++; comboTimer = 2.6;
  const mult = 1 + Math.min(combo, 40) * 0.1;
  const pts = Math.round(e.score * mult);
  score += pts;
  addText(e.x, e.y - e.r, '+' + pts, combo >= 10 ? '#ffd76a' : '#cfe9ff', combo >= 20 ? 22 : 16);
  const big = e.type === 'tank' || e.type === 'boss';
  burst(e.x, e.y, e.color, big ? 70 : 22, big ? 420 : 300, big ? 0.9 : 0.55, big ? 5 : 3.5);
  burst(e.x, e.y, '#ffffff', big ? 24 : 8, 200, 0.3, 2.5);
  shake = Math.min(16, shake + (big ? 13 : 3.5));
  if (big) { hitStop = Math.max(hitStop, 0.07); flash = Math.max(flash, 0.35); }
  AudioSys.boom(big);
  const drops = e.type === 'boss' ? 10 : e.type === 'tank' ? 4 : (Math.random() < 0.48 ? 1 : 0);
  for (let i = 0; i < drops; i++)
    pickups.push({ x: e.x, y: e.y, vx: rand(-130, 130), vy: rand(-130, 130), t: rand(0, TAU), life: 9, kind: 'energy' });
  if (e.type === 'boss' || Math.random() < 0.03)
    pickups.push({ x: e.x, y: e.y, vx: rand(-60, 60), vy: rand(-60, 60), t: 0, life: 10, kind: 'heart' });
}

function collectPickup(p) {
  if (p.kind === 'heart') {
    player.hp = Math.min(player.maxHp, player.hp + 20);
    addText(player.x, player.y - 26, '+20 HULL', '#38ffb0', 18);
    AudioSys.pickup(); return;
  }
  player.energy++;
  burst(player.x, player.y, '#38ffb0', 6, 150, 0.3, 2.5);
  if (player.energy >= player.energyNeed) {
    player.energy = 0;
    player.energyNeed = Math.round(player.energyNeed * 1.55) + 2;
    if (player.weapon < 8) {
      player.weapon++;
      banner = 'CANNON LV.' + player.weapon; bannerTimer = 1.4;
      addText(player.x, player.y - 34, 'WEAPON UP!', '#38ffb0', 22);
    } else {
      player.hp = Math.min(player.maxHp, player.hp + 15);
      addText(player.x, player.y - 34, 'OVERCHARGE +15 HULL', '#38ffb0', 18);
    }
    flash = Math.max(flash, 0.22);
    AudioSys.levelup();
  } else AudioSys.pickup();
}

function hurtPlayer(dmg) {
  if (player.invuln > 0 || state !== 'playing') return;
  player.hp -= dmg;
  player.invuln = 0.55;
  combo = 0; comboTimer = 0;
  shake = Math.min(18, shake + 9);
  flash = Math.max(flash, 0.4);
  burst(player.x, player.y, '#ff3355', 20, 300, 0.5, 3.5);
  AudioSys.hurt();
  if (player.hp <= 0) gameOver();
}

/* ---------- drawing ---------- */
function drawShip(x, y, angle, scale, color, alpha) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;
  ctx.shadowColor = color; ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.moveTo(18, 0); ctx.lineTo(-11, 11); ctx.lineTo(-6, 0); ctx.lineTo(-11, -11); ctx.closePath();
  ctx.fillStyle = '#0a1a33'; ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.beginPath(); ctx.arc(3, 0, 4.2, 0, TAU); ctx.fillStyle = '#bffcff'; ctx.fill();
  ctx.restore();
}
function poly(x, y, r, sides, rot) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rot + i / sides * TAU;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.closePath();
}
function drawEnemy(e) {
  const scaleIn = e.spawnIn > 0 ? 1 - e.spawnIn / 0.35 : 1;
  ctx.save(); ctx.translate(e.x, e.y); ctx.scale(scaleIn, scaleIn);
  ctx.shadowColor = e.color; ctx.shadowBlur = 18;
  ctx.fillStyle = e.flash > 0 ? '#ffffff' : 'rgba(14,8,30,0.92)';
  ctx.strokeStyle = e.color; ctx.lineWidth = e.type === 'boss' ? 4 : 2.6;
  const rot = e.t * (e.type === 'tank' || e.type === 'boss' ? 0.7 : 1.6);
  if (e.type === 'chaser') poly(0, 0, e.r, 4, rot);
  else if (e.type === 'dart') { ctx.rotate(angTo(e, player)); poly(0, 0, e.r, 3, 0); }
  else if (e.type === 'weaver') poly(0, 0, e.r, 5, rot);
  else if (e.type === 'shooter') poly(0, 0, e.r, 6, rot);
  else if (e.type === 'tank') poly(0, 0, e.r, 6, rot);
  else { poly(0, 0, e.r, 8, rot); }
  ctx.fill(); ctx.stroke();
  if (e.type === 'boss') { poly(0, 0, e.r * 0.62, 8, -rot * 1.4); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(0, 0, e.r * 0.3, 0, TAU);
  ctx.fillStyle = e.flash > 0 ? '#fff' : e.color; ctx.fill();
  ctx.restore();
  if ((e.type === 'tank' || e.type === 'boss') && e.hp < e.maxHp) {
    const w = e.r * 2;
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(e.x - e.r, e.y - e.r - 14, w, 5);
    ctx.fillStyle = e.color; ctx.fillRect(e.x - e.r, e.y - e.r - 14, w * clamp(e.hp / e.maxHp, 0, 1), 5);
  }
}

function draw() {
  const grad = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, Math.max(W, H) * 0.75);
  grad.addColorStop(0, '#0b1030'); grad.addColorStop(0.55, '#070a22'); grad.addColorStop(1, '#03040f');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);

  ctx.save();
  if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake));

  /* starfield + grid */
  const px = player ? player.x / W : 0.5, py = player ? player.y / H : 0.5;
  for (const s of stars) {
    const tw = 0.45 + 0.55 * Math.abs(Math.sin(performance.now() / 900 + s.tw));
    ctx.globalAlpha = tw * s.z;
    ctx.fillStyle = s.z > 0.8 ? '#bffcff' : '#7fa8d8';
    ctx.fillRect(((s.x - px * 0.03 * s.z + 1) % 1) * W, ((s.y - py * 0.03 * s.z + 1) % 1) * H, s.z * 2.2, s.z * 2.2);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(64,110,255,0.10)'; ctx.lineWidth = 1;
  const gs = 72, ox = player ? -(player.x % gs) : 0, oy = player ? -(player.y % gs) : 0;
  ctx.beginPath();
  for (let x = ox; x < W; x += gs) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = oy; y < H; y += gs) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,245,255,0.35)'; ctx.lineWidth = 2;
  ctx.strokeRect(3, 3, W - 6, H - 6);

  if (state !== 'menu' && player) {
    /* pickups */
    for (const p of pickups) {
      const pulse = 1 + Math.sin(p.t * 6) * 0.25;
      ctx.save(); ctx.translate(p.x, p.y);
      ctx.shadowBlur = 14;
      if (p.kind === 'heart') {
        ctx.shadowColor = '#ff5c8a'; ctx.fillStyle = '#ff5c8a';
        ctx.scale(pulse, pulse);
        ctx.beginPath();
        ctx.moveTo(0, 7); ctx.bezierCurveTo(-11, -2, -6, -11, 0, -5);
        ctx.bezierCurveTo(6, -11, 11, -2, 0, 7); ctx.fill();
      } else {
        ctx.shadowColor = '#38ffb0'; ctx.rotate(p.t * 3);
        poly(0, 0, 7 * pulse, 4, 0);
        ctx.fillStyle = '#38ffb0'; ctx.fill();
        ctx.fillStyle = '#eafff3'; poly(0, 0, 3 * pulse, 4, 0); ctx.fill();
      }
      ctx.restore();
    }
    for (const e of enemies) drawEnemy(e);

    /* bullets */
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const b of bullets) {
      ctx.strokeStyle = '#8ffcff'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.shadowColor = '#00f5ff'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.moveTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    for (const b of ebullets) {
      ctx.fillStyle = '#ffdd55'; ctx.shadowColor = '#ff5533'; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.45, 0, TAU); ctx.fill();
    }
    for (const p of particles) {
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
    }
    ctx.restore(); ctx.globalAlpha = 1;

    /* player trail + ship */
    player.trail.forEach((t, i) => drawShip(t.x, t.y, t.a, 0.55 + i / player.trail.length * 0.4, '#00f5ff', i / player.trail.length * 0.16));
    const blink = player.invuln > 0 && player.dashing <= 0 && Math.floor(performance.now() / 70) % 2 === 0;
    if (!blink) drawShip(player.x, player.y, player.angle, 1, player.dashing > 0 ? '#ffffff' : '#00f5ff', 1);
    if (player.dashCd <= 0 && state === 'playing') {
      ctx.strokeStyle = 'rgba(0,245,255,.5)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(player.x, player.y, 24 + Math.sin(performance.now() / 220) * 2.5, 0, TAU); ctx.stroke();
    }

    for (const t of texts) {
      ctx.globalAlpha = clamp(t.life / 0.9, 0, 1);
      ctx.font = '900 ' + t.size + 'px "Segoe UI",system-ui,sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = t.color; ctx.shadowBlur = 10;
      ctx.fillStyle = t.color; ctx.fillText(t.str, t.x, t.y);
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  }
  ctx.restore();

  if (flash > 0) { ctx.fillStyle = 'rgba(255,240,250,' + (flash * 0.55) + ')'; ctx.fillRect(0, 0, W, H); }

  /* touch sticks */
  for (const s of [sticks.move, sticks.aim]) {
    if (!s) continue;
    ctx.strokeStyle = 'rgba(0,245,255,.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.ox, s.oy, 52, 0, TAU); ctx.stroke();
    const dx = s.x - s.ox, dy = s.y - s.oy, m = Math.hypot(dx, dy), cl = Math.min(m, 52);
    const nx = m ? s.ox + dx / m * cl : s.ox, ny = m ? s.oy + dy / m * cl : s.oy;
    ctx.fillStyle = 'rgba(0,245,255,.5)';
    ctx.beginPath(); ctx.arc(nx, ny, 22, 0, TAU); ctx.fill();
  }

  if (state === 'playing' || state === 'paused') drawHUD();
}

function drawHUD() {
  ctx.textAlign = 'left'; ctx.shadowBlur = 0;
  ctx.font = '900 30px "Segoe UI",system-ui,sans-serif';
  ctx.fillStyle = '#ffffff'; ctx.shadowColor = '#00f5ff'; ctx.shadowBlur = 12;
  ctx.fillText(score.toLocaleString('en-US'), 22, 44);
  ctx.shadowBlur = 0;
  ctx.font = '700 14px "Segoe UI",system-ui,sans-serif'; ctx.fillStyle = '#9fd8ff';
  ctx.fillText('WAVE ' + wave + '   ·   KILLS ' + kills + '   ·   BEST ' + Math.max(best, score).toLocaleString('en-US'), 22, 68);

  if (combo >= 3) {
    const mult = (1 + Math.min(combo, 40) * 0.1).toFixed(1);
    ctx.font = '900 ' + (24 + Math.min(combo, 30) * 0.5) + 'px "Segoe UI",system-ui,sans-serif';
    ctx.fillStyle = '#ffd76a'; ctx.shadowColor = '#ffb300'; ctx.shadowBlur = 14;
    ctx.fillText(combo + ' COMBO  ×' + mult, 22, 104);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,215,106,.3)'; ctx.fillRect(22, 112, 150, 5);
    ctx.fillStyle = '#ffd76a'; ctx.fillRect(22, 112, 150 * clamp(comboTimer / 2.6, 0, 1), 5);
  }

  /* hull + energy bars, bottom-left */
  const bw = Math.min(280, W * 0.42), bx = 22, by = H - 52;
  ctx.font = '800 12px "Segoe UI",system-ui,sans-serif'; ctx.fillStyle = '#9fd8ff';
  ctx.fillText('HULL', bx, by - 6);
  ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(bx, by, bw, 13);
  const hpFrac = clamp(player.hp / player.maxHp, 0, 1);
  ctx.fillStyle = hpFrac > 0.35 ? '#38ffb0' : '#ff3355';
  ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 10;
  ctx.fillRect(bx, by, bw * hpFrac, 13); ctx.shadowBlur = 0;
  ctx.fillStyle = '#9fd8ff';
  ctx.fillText('CANNON LV.' + player.weapon + (player.weapon >= 8 ? ' MAX' : ''), bx, by + 30);
  ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(bx + 96, by + 20, bw - 96, 9);
  ctx.fillStyle = '#38ffb0';
  ctx.fillRect(bx + 96, by + 20, (bw - 96) * clamp(player.energy / player.energyNeed, 0, 1), 9);

  /* dash cooldown, bottom-right */
  ctx.textAlign = 'right'; ctx.font = '800 12px "Segoe UI",system-ui,sans-serif'; ctx.fillStyle = '#9fd8ff';
  ctx.fillText(player.dashCd <= 0 ? 'DASH READY' : 'DASH…', W - 22, H - 34);
  ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(W - 142, H - 26, 120, 8);
  ctx.fillStyle = '#00f5ff'; ctx.fillRect(W - 142, H - 26, 120 * (1 - clamp(player.dashCd / 1.1, 0, 1)), 8);
  ctx.textAlign = 'left';

  if (bannerTimer > 0) {
    const a = clamp(bannerTimer / 0.5, 0, 1) * clamp((1.8 - bannerTimer) / 0.25, 0, 1);
    ctx.globalAlpha = a;
    ctx.font = '900 ' + clamp(W * 0.055, 30, 58) + 'px "Segoe UI",system-ui,sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = banner.includes('BOSS') ? '#ff3355' : '#ffffff';
    ctx.shadowColor = banner.includes('BOSS') ? '#ff0044' : '#00f5ff'; ctx.shadowBlur = 26;
    ctx.fillText(banner, W / 2, H * 0.3);
    ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.textAlign = 'left';
  }
  if (wave === 1 && timeAlive < 6) {
    ctx.font = '700 16px "Segoe UI",system-ui,sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(207,233,255,' + clamp(6 - timeAlive, 0, 1) + ')';
    ctx.fillText('WASD move · mouse aim · hold click to fire · SHIFT dash', W / 2, H - 84);
    ctx.textAlign = 'left';
  }
}

/* ---------- flow ---------- */
const $ = id => document.getElementById(id);
function show(id) { ['menu', 'over', 'paused'].forEach(x => $(x).classList.toggle('hidden', x !== id)); }
function refreshBest() {
  $('menuBest').textContent = best > 0 ? '★ BEST SCORE  ' + best.toLocaleString('en-US') : '';
}
function startGame() {
  AudioSys.init();
  resetGame();
  state = 'playing';
  show(null);
}
function gameOver() {
  state = 'over';
  burst(player.x, player.y, '#00f5ff', 90, 460, 1.1, 5);
  burst(player.x, player.y, '#ffffff', 40, 280, 0.7, 3);
  shake = 18; flash = 0.7;
  AudioSys.boom(true);
  const isBest = score > best;
  if (isBest) { best = score; localStorage.setItem('neonDriftBest', String(best)); }
  $('overStats').innerHTML =
    'Score <b>' + score.toLocaleString('en-US') + '</b>' + (isBest ? ' &nbsp;★ NEW BEST!' : '') + '<br>' +
    'Survived to <b>Wave ' + wave + '</b> · <b>' + kills + '</b> kills · <b>' + Math.floor(timeAlive) + 's</b>';
  $('overBest').textContent = '★ BEST SCORE  ' + best.toLocaleString('en-US');
  setTimeout(() => { if (state === 'over') show('over'); }, 900);
  refreshBest();
}
function togglePause() {
  if (state === 'playing') { state = 'paused'; show('paused'); }
  else if (state === 'paused') { state = 'playing'; show(null); }
}
function toggleMute() {
  AudioSys.muted = !AudioSys.muted;
  $('muteBtn').textContent = AudioSys.muted ? 'SOUND OFF' : 'SOUND ON';
}
$('playBtn').addEventListener('click', startGame);
$('againBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', togglePause);
$('pauseBtn').addEventListener('click', () => { AudioSys.init(); togglePause(); });
$('muteBtn').addEventListener('click', () => { AudioSys.init(); toggleMute(); });
refreshBest();

/* menu attract mode: drifting particles behind the title */
player = { x: W / 2, y: H / 2, angle: -Math.PI / 2, trail: [] };
particles = []; enemies = []; bullets = []; ebullets = []; pickups = []; texts = [];
shake = 0; flash = 0; banner = ''; bannerTimer = 0;

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (state === 'playing') {
    if (hitStop > 0) { hitStop -= dt; dt *= 0.12; } // impact freeze
    update(dt);
  } else if (state === 'menu' || state === 'over') {
    if (Math.random() < 0.25)
      particles.push({ x: rand(0, W), y: H + 10, vx: rand(-24, 24), vy: rand(-130, -50),
        life: rand(1.5, 3), maxLife: 3, color: ['#00f5ff', '#ff2fb3', '#7b5cff', '#38ffb0'][Math.floor(rand(0, 4))], size: rand(1.5, 3.5) });
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    shake = Math.max(0, shake - dt * 46);
    flash = Math.max(0, flash - dt * 2.4);
  }
  draw();
}
requestAnimationFrame(frame);

/* hooks for automated screenshot / demo capture: ?demo=1 auto-plays */
if (new URLSearchParams(location.search).has('demo')) {
  startGame();
  setInterval(() => { // simple autopilot: kite away, aim at nearest, fire
    if (state !== 'playing') return;
    let near = null, nd = 1e18;
    for (const e of enemies) { const d = dist2(e, player); if (d < nd) { nd = d; near = e; } }
    mouse.down = !!near;
    if (near) { mouse.x = near.x; mouse.y = near.y; }
    keys.KeyA = near && near.x > player.x && nd < 260 * 260;
    keys.KeyD = near && near.x < player.x && nd < 260 * 260;
    keys.KeyW = near && near.y > player.y && nd < 260 * 260;
    keys.KeyS = near && near.y < player.y && nd < 260 * 260;
    if (player.dashCd <= 0 && nd < 130 * 130) tryDash();
  }, 90);
}
