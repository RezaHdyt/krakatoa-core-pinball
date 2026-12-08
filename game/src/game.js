// KRAKATOA CORE — volcano pinball.
// A complete original pinball game in one ES module: canvas rendering, custom substepped
// ball/flipper physics, two wire ramps and a full orbit loop, three magma-vent bumpers, a
// drop-target bank, a Magma Chamber ball lock feeding a 3-ball Eruption Multiball with a
// rising jackpot, four timed missions plus the Super Eruption wizard mode, a plunger skill
// shot, ramp combos to x5, tilt nudges, ball save, synthesized WebAudio sound and a local
// high-score table. No library, no asset files, no network request.
//
// Controls: Z / Left = left flipper, / / Right = right flipper (upper-left flipper rides the
// left button), hold Space = plunger (release to launch), A / D = nudge, P = pause, M = mute.
// Mouse: click the left or right half to flip, hold to charge the plunger. Enter starts.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const W = 640;          // logical width
const DMD_H = 118;      // dot-matrix display band at the top
const TH = 962;         // table height below the DMD
const H = DMD_H + TH;   // 1080

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');           // title | action | multi | over (screenshot staging)
const SEED = Number(params.get('seed') || 7);

// Deterministic RNG for staged screenshots; live play reseeds from the clock.
let rngState = (SEED * 2654435761) >>> 0;
function rnd() {
  rngState ^= rngState << 13; rngState >>>= 0;
  rngState ^= rngState >> 17;
  rngState ^= rngState << 5; rngState >>>= 0;
  return rngState / 4294967296;
}
if (!SHOT) rngState = (Date.now() % 4294967296) >>> 0;

// ---------------------------------------------------------------- audio (synthesized)
let AC = null, masterGain = null, muted = false;
function audio() {
  if (AC) return AC;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = AC.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(AC.destination);
    startRumble();
  } catch { AC = null; }
  return AC;
}
function tone(freq, dur, type = 'square', vol = 0.2, slideTo = null, delay = 0) {
  if (!audio() || muted) return;
  const t = AC.currentTime + delay;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(masterGain);
  o.start(t); o.stop(t + dur + 0.02);
}
function noiseBurst(dur, vol = 0.25, freq = 800, delay = 0) {
  if (!audio() || muted) return;
  const t = AC.currentTime + delay;
  const len = Math.max(1, (AC.sampleRate * dur) | 0);
  const buf = AC.createBuffer(1, len, AC.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = AC.createBufferSource(); src.buffer = buf;
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = AC.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(masterGain);
  src.start(t);
}
function startRumble() {
  // A slow volcanic rumble under everything: filtered noise with a breathing LFO.
  const len = AC.sampleRate * 2;
  const buf = AC.createBuffer(1, len, AC.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
  const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 120;
  const g = AC.createGain(); g.gain.value = 0.05;
  const lfo = AC.createOscillator(); lfo.frequency.value = 0.13;
  const lg = AC.createGain(); lg.gain.value = 0.02;
  lfo.connect(lg); lg.connect(g.gain);
  src.connect(f); f.connect(g); g.connect(masterGain);
  src.start(); lfo.start();
}
const sfx = {
  flipper() { tone(180, 0.05, 'square', 0.12, 90); },
  bumper() { tone(140, 0.09, 'triangle', 0.3, 60); noiseBurst(0.05, 0.15, 2000); },
  sling() { tone(220, 0.06, 'square', 0.18, 110); },
  target() { tone(660, 0.07, 'square', 0.2, 440); },
  drop() { tone(520, 0.08, 'square', 0.22, 260); },
  rollover() { tone(880, 0.06, 'sine', 0.2); },
  ramp(n = 0) { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.09, 'triangle', 0.2, null, i * 0.045 + n * 0.01)); },
  orbit() { tone(392, 0.12, 'sawtooth', 0.1, 784); },
  scoop() { tone(300, 0.15, 'sine', 0.25, 120); },
  lock() { tone(196, 0.3, 'triangle', 0.3, 98); noiseBurst(0.2, 0.2, 500); },
  jackpot() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.14, 'square', 0.22, null, i * 0.07)); },
  eruption() { noiseBurst(1.2, 0.5, 300); tone(55, 1.1, 'sine', 0.4, 30); [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.2, 'triangle', 0.2, null, 0.1 + i * 0.09)); },
  drain() { tone(400, 0.5, 'sawtooth', 0.15, 60); },
  launch() { noiseBurst(0.15, 0.2, 1200); tone(150, 0.2, 'square', 0.15, 600); },
  skill() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.1, 'square', 0.2, null, i * 0.06)); },
  mission() { [440, 554, 659].forEach((f, i) => tone(f, 0.12, 'triangle', 0.22, null, i * 0.08)); },
  tilt() { tone(110, 0.3, 'sawtooth', 0.25, 55); },
  extra() { [659, 784, 988, 1319, 1568].forEach((f, i) => tone(f, 0.12, 'square', 0.2, null, i * 0.07)); },
  gameover() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.25, 'triangle', 0.22, null, i * 0.18)); },
};

// ---------------------------------------------------------------- table geometry
// Table-local coordinates: x 0..640, y 0..962 (drawn offset by DMD_H).
const BALL_R = 11;
const GRAV = 1500;

const segs = [];   // {x1,y1,x2,y2,rest,kind}
function seg(x1, y1, x2, y2, rest = 0.35, kind = 'wall') { segs.push({ x1, y1, x2, y2, rest, kind }); }

// Outer boundary: left wall, top arc (center 320,320 so the arc top stays on the table at
// y=24 and its ends meet the side walls at y=320), right wall, plunger divider.
seg(24, 320, 24, 760);
for (let i = 0; i < 32; i++) {
  const a1 = Math.PI + (i / 32) * Math.PI, a2 = Math.PI + ((i + 1) / 32) * Math.PI;
  seg(320 + Math.cos(a1) * 296, 320 + Math.sin(a1) * 296, 320 + Math.cos(a2) * 296, 320 + Math.sin(a2) * 296, 0.5);
}
seg(616, 320, 616, 962);
seg(576, 340, 576, 900);                    // plunger lane divider
seg(576, 900, 616, 900, 0.2, 'plungerFloor');
// One-way gate at plunger exit: short angled seg the launched ball slides past.
seg(576, 340, 544, 292, 0.2, 'gate');

// Inner orbit guide: arc the ball follows on a full orbit; gaps at lane entries. The guide
// ends high (y≈186) so an orbiting ball drops back toward the bumpers instead of hugging
// the walls all the way down to the flippers.
for (let i = 0; i < 12; i++) {
  const a1 = Math.PI * 1.18 + (i / 12) * Math.PI * 0.64, a2 = Math.PI * 1.18 + ((i + 1) / 12) * Math.PI * 0.64;
  if (i >= 4 && i <= 7) continue;           // open section above the KRAKA lanes
  seg(320 + Math.cos(a1) * 252, 320 + Math.sin(a1) * 252, 320 + Math.cos(a2) * 252, 320 + Math.sin(a2) * 252, 0.35, 'orbit');
}
// Orbit exit rails (one-way wire gates): a ball rising into the orbit passes through, a
// ball descending after the orbit slides down the rail onto the flipper feed instead of
// hugging the wall into the outlane or plunger lane.
seg(40, 318, 72, 432, 0.25, 'gateDown');
seg(72, 432, 104, 502, 0.25, 'gateDown');
seg(104, 502, 134, 538, 0.25, 'gateDown');   // drops the ball onto the upper-left flipper
seg(600, 320, 562, 440, 0.25, 'gateDown');
seg(562, 440, 530, 560, 0.25, 'gateDown');   // drops the ball into the right inlane

// Lane dividers for the five KRAKA rollover lanes.
const laneX = [196, 256, 316, 376, 436];
for (const x of laneX) { seg(x - 26, 96, x - 26, 150, 0.3, 'lane'); }
seg(436 + 26, 96, 436 + 26, 150, 0.3, 'lane');

// Lower playfield: outlane/inlane guides and flipper feeds.
seg(24, 760, 70, 830);                       // left outlane outer guide
seg(108, 742, 108, 812, 0.3, 'guide');       // left inlane divider post wall
seg(108, 812, 222, 872, 0.25, 'guide');      // left inlane feed to flipper
seg(532, 742, 532, 812, 0.3, 'guide');       // right inlane divider
seg(532, 812, 418, 872, 0.25, 'guide');      // right inlane feed
seg(570, 830, 570, 900, 0.3, 'guide');       // right outlane inner wall (plunger divider is its outer wall)
seg(70, 830, 70, 900, 0.3, 'guide');
// Slingshot faces (kickers): closed triangles so a ball can never wedge inside one.
seg(128, 668, 196, 726, 0.5, 'slingL');
seg(196, 726, 128, 730, 0.5, 'slingL');
seg(128, 730, 128, 668, 0.4, 'wall');
seg(512, 668, 444, 726, 0.5, 'slingR');
seg(444, 726, 512, 730, 0.5, 'slingR');
seg(512, 730, 512, 668, 0.4, 'wall');
// Upper-left flipper feed guide: ends short of the ramp cheek so the ball drops through
// the gap onto the upper flipper instead of wedging in the corner.
seg(24, 470, 58, 532, 0.3, 'guide');
// Ramp entrance cheeks.
seg(96, 556, 96, 500, 0.3, 'rampCheek');
seg(150, 556, 150, 500, 0.3, 'rampCheek');
seg(490, 556, 490, 500, 0.3, 'rampCheek');
seg(544, 556, 544, 500, 0.3, 'rampCheek');

const posts = [ // {x,y,r,rest,kind}
  { x: 108, y: 742, r: 7, rest: 0.6, kind: 'post' },
  { x: 532, y: 742, r: 7, rest: 0.6, kind: 'post' },
  { x: 70, y: 830, r: 7, rest: 0.6, kind: 'post' },
  { x: 570, y: 830, r: 7, rest: 0.6, kind: 'post' },
  { x: 320, y: 640, r: 8, rest: 0.7, kind: 'centerPost' },
  { x: 96, y: 500, r: 6, rest: 0.6, kind: 'post' },
  { x: 150, y: 500, r: 6, rest: 0.6, kind: 'post' },
  { x: 490, y: 500, r: 6, rest: 0.6, kind: 'post' },
  { x: 544, y: 500, r: 6, rest: 0.6, kind: 'post' },
  { x: 58, y: 532, r: 6, rest: 0.6, kind: 'post' },
  { x: 106, y: 186, r: 6, rest: 0.6, kind: 'post' },
  { x: 534, y: 186, r: 6, rest: 0.6, kind: 'post' },
  { x: 104, y: 566, r: 8, rest: 0.5, kind: 'pivot' },
  { x: 238, y: 884, r: 8, rest: 0.5, kind: 'pivot' },
  { x: 402, y: 884, r: 8, rest: 0.5, kind: 'pivot' },
];

const bumpers = [
  { x: 246, y: 300, r: 27, flash: 0, name: 'VENT A' },
  { x: 394, y: 300, r: 27, flash: 0, name: 'VENT B' },
  { x: 320, y: 386, r: 27, flash: 0, name: 'VENT C' },
];

const dropTargets = [
  { x: 462, y: 376, up: true, flash: 0 },
  { x: 462, y: 416, up: true, flash: 0 },
  { x: 462, y: 456, up: true, flash: 0 },
];
const standups = [
  { x: 168, y: 416, flash: 0, name: 'ASH' },
  { x: 168, y: 456, flash: 0, name: 'LAVA' },
];
const scoop = { x: 320, y: 548, r: 17 };
const spinner = { x: 66, y: 330, spin: 0, angle: 0 };

// Ramps: entrance zone + quadratic bezier path to the opposite inlane.
const ramps = [
  { id: 'left', name: 'LAVA FLOW', ex: 123, ey: 520, p0: [123, 520], p1: [70, 210], p2: [524, 742], exitVx: -60, exitVy: 260, flash: 0 },
  { id: 'right', name: 'CALDERA', ex: 517, ey: 520, p0: [517, 520], p1: [570, 210], p2: [116, 742], exitVx: 60, exitVy: 260, flash: 0 },
];
function rampPoint(r, t) {
  const u = 1 - t;
  return [
    u * u * r.p0[0] + 2 * u * t * r.p1[0] + t * t * r.p2[0],
    u * u * r.p0[1] + 2 * u * t * r.p1[1] + t * t * r.p2[1],
  ];
}

// Flippers: pivot, length, rest/up angles. Left flippers sweep up counterclockwise-negative.
const flippers = [
  { px: 238, py: 884, len: 64, rest: 0.52, up: -0.52, angle: 0.52, omega: 0, side: 'L', main: true },
  { px: 402, py: 884, len: 64, rest: Math.PI - 0.52, up: Math.PI + 0.52, angle: Math.PI - 0.52, omega: 0, side: 'R', main: true },
  { px: 104, py: 566, len: 54, rest: 0.52, up: -0.52, angle: 0.52, omega: 0, side: 'L', main: false },
];
function flipperTip(f) { return [f.px + Math.cos(f.angle) * f.len, f.py + Math.sin(f.angle) * f.len]; }

// ---------------------------------------------------------------- game state
const LETTERS = 'KRAKA';
const MISSIONS = [
  { name: 'SEISMIC SURVEY', shots: ['bumper', 'bumper', 'bumper', 'bumper', 'bumper', 'bumper'], need: 6, award: 300000 },
  { name: 'ASH CLOUD', shots: ['orbit', 'orbit', 'orbit'], need: 3, award: 400000 },
  { name: 'LAVA FLOW', shots: ['ramp', 'ramp', 'ramp'], need: 3, award: 500000 },
  { name: 'CALDERA DIVE', shots: ['drop', 'drop', 'standup', 'standup'], need: 4, award: 600000 },
];

const G = {
  mode: 'title',           // title | play | over | enterInitials
  balls: [],
  score: 0, ballNum: 1, ballsPerGame: 3, extraBalls: 0,
  letters: [false, false, false, false, false],
  bonusMult: 1, rampsMade: 0, orbitsMade: 0,
  combo: 0, comboTimer: 0, comboMult: 1,
  locks: 0, lockLit: false, multiball: false, jackpot: 500000, superLit: false,
  missionIdx: 0, missionActive: false, missionProgress: 0, missionTimer: 0, missionsDone: 0,
  wizard: false, wizardTimer: 0,
  ballSaveTimer: 0, kickbackLit: false,
  skillLitLane: 2, skillArmed: false, plungerCharge: 0, charging: false,
  tiltWarnings: 0, tilted: false,
  message: '', messageTimer: 0, banner: '', bannerTimer: 0,
  shake: 0, time: 0, paused: false,
  initials: 'AAA', initialsPos: 0, newHigh: false,
  demo: false,
};
let particles = [];
let floaters = [];   // floating score texts {x,y,vy,text,t,color}

function say(msg, dur = 2.2) { G.message = msg; G.messageTimer = dur; statusEl.textContent = msg; }
function banner(text, dur = 2.4) { G.banner = text; G.bannerTimer = dur; }
function addScore(n, x, y, label) {
  if (G.tilted) return;
  const pts = n * G.comboMult;
  G.score += pts;
  if (x !== undefined) floaters.push({ x, y, vy: -46, text: (label ? label + ' ' : '') + pts.toLocaleString('en-US'), t: 1.1, color: '#ffd76a' });
  if (G.score >= 8000000 && !G._replayGiven) { G._replayGiven = true; G.extraBalls++; banner('REPLAY! EXTRA BALL', 3); sfx.extra(); }
}
function burst(x, y, n, color, speed = 260, life = 0.7, size = 3) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, s = speed * (0.3 + rnd() * 0.9);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, t: life * (0.5 + rnd()), max: life, color, size: size * (0.5 + rnd()) });
  }
}

// ---------------------------------------------------------------- physics
function newBall(x, y, vx = 0, vy = 0) {
  return { x, y, vx, vy, state: 'play', ramp: null, rampT: 0, rampSpeed: 0, trail: [], laneCooldown: 0, orbitSide: 0, spin: 0 };
}
function serveBall() {
  const b = newBall(596, 884);
  b.state = 'plunger';
  G.balls.push(b);
  G.skillArmed = true;
  G.skillLitLane = (rnd() * 5) | 0;
  G.ballSaveTimer = 8;
  say('BALL ' + G.ballNum + ' — HOLD SPACE, RELEASE TO LAUNCH');
}
function launchBall(b) {
  const power = 1250 + G.plungerCharge * 1450;
  b.vy = -power; b.vx = 0; b.state = 'play';
  G.charging = false; G.plungerCharge = 0;
  sfx.launch();
}
function closestOnSeg(px, py, s) {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - s.x1) * dx + (py - s.y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return [s.x1 + dx * t, s.y1 + dy * t, t];
}
function collideSeg(b, s) {
  if (s.kind === 'gateDown' && b.vy <= 0) return false; // one-way wire gate: rising balls pass
  const [cx, cy] = closestOnSeg(b.x, b.y, s);
  let dx = b.x - cx, dy = b.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= BALL_R * BALL_R || d2 === 0) return false;
  const d = Math.sqrt(d2);
  dx /= d; dy /= d;
  b.x = cx + dx * BALL_R; b.y = cy + dy * BALL_R;
  const vn = b.vx * dx + b.vy * dy;
  if (vn < 0) {
    b.vx -= (1 + s.rest) * vn * dx;
    b.vy -= (1 + s.rest) * vn * dy;
    if ((s.kind === 'slingL' || s.kind === 'slingR') && vn < -70 && (b.slingCd || 0) <= 0) {
      b.slingCd = 0.3;
      const dirx = s.kind === 'slingL' ? 0.75 : -0.75;
      b.vx += dirx * 340; b.vy -= 300;
      addScore(5000, b.x, b.y - 14);
      sfx.sling(); burst(b.x, b.y, 6, '#ffb347', 200, 0.4, 2.5);
    }
  }
  return true;
}
function collideCircle(b, c, rest, onHit) {
  let dx = b.x - c.x, dy = b.y - c.y;
  const rr = BALL_R + c.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr || d2 === 0) return false;
  const d = Math.sqrt(d2);
  dx /= d; dy /= d;
  b.x = c.x + dx * rr; b.y = c.y + dy * rr;
  const vn = b.vx * dx + b.vy * dy;
  if (vn < 0) { b.vx -= (1 + rest) * vn * dx; b.vy -= (1 + rest) * vn * dy; }
  if (onHit) onHit(dx, dy);
  return true;
}
function collideFlipper(b, f) {
  const [tx, ty] = flipperTip(f);
  const s = { x1: f.px, y1: f.py, x2: tx, y2: ty };
  const [cx, cy, t] = closestOnSeg(b.x, b.y, s);
  let dx = b.x - cx, dy = b.y - cy;
  const d2 = dx * dx + dy * dy;
  const rr = BALL_R + 7; // flipper bat radius
  if (d2 >= rr * rr || d2 === 0) return;
  const d = Math.sqrt(d2);
  dx /= d; dy /= d;
  b.x = cx + dx * rr; b.y = cy + dy * rr;
  // Surface velocity at the contact point from the flipper's angular velocity.
  const rx = cx - f.px, ry = cy - f.py;
  const svx = -f.omega * ry, svy = f.omega * rx;
  const rvx = b.vx - svx, rvy = b.vy - svy;
  const vn = rvx * dx + rvy * dy;
  if (vn < 0 || Math.abs(f.omega) > 1) {
    const rest = 0.25;
    b.vx = svx + rvx - (1 + rest) * vn * dx;
    b.vy = svy + rvy - (1 + rest) * vn * dy;
    // A fast upward sweep launches the ball: add the bat's energy along the normal.
    if (Math.abs(f.omega) > 8) { b.vx += dx * 60; b.vy += dy * 60; }
  }
}
function stepBall(b, dt) {
  if (b.state === 'ramp') {
    b.rampT += dt * b.rampSpeed;
    const [x, y] = rampPoint(b.ramp, Math.min(1, b.rampT));
    b.x = x; b.y = y;
    if (b.rampT >= 1) {
      b.state = 'play'; b.vx = b.ramp.exitVx; b.vy = b.ramp.exitVy;
      onRampMade(b.ramp, b);
      b.ramp = null;
    }
    return;
  }
  if (b.state !== 'play') return;
  b.vy += GRAV * dt;
  b.slingCd = Math.max(0, (b.slingCd || 0) - dt);
  const sp = Math.hypot(b.vx, b.vy), MAX = 2400;
  if (sp > MAX) { b.vx *= MAX / sp; b.vy *= MAX / sp; }
  b.x += b.vx * dt; b.y += b.vy * dt;
  b.laneCooldown -= dt;

  for (const s of segs) collideSeg(b, s);
  for (const p of posts) collideCircle(b, p, p.rest);
  for (const f of flippers) if (!G.tilted) collideFlipper(b, f); else collideFlipper(b, f);

  for (const bp of bumpers) {
    collideCircle(b, bp, 0.4, (dx, dy) => {
      b.vx += dx * 430; b.vy += dy * 430;
      bp.flash = 1;
      addScore(10000, bp.x, bp.y - 34);
      missionShot('bumper');
      sfx.bumper(); burst(bp.x, bp.y, 10, '#ff9a3c', 300, 0.5, 3);
    });
  }
  // Drop targets: small circles that fall when hit.
  for (const d of dropTargets) {
    if (!d.up) continue;
    collideCircle(b, { x: d.x, y: d.y, r: 12 }, 0.5, () => {
      d.up = false; d.flash = 1;
      addScore(25000, d.x - 30, d.y);
      missionShot('drop');
      sfx.drop(); burst(d.x, d.y, 8, '#ffd76a', 240, 0.5, 2.5);
      if (dropTargets.every(t => !t.up)) {
        G.lockLit = true;
        banner('MAGMA CHAMBER LOCK LIT!', 2.6);
        say('SHOOT THE MAGMA CHAMBER TO LOCK A BALL');
        dropTargets.forEach(t => { t.up = true; });
        addScore(100000, 320, 470, 'BANK');
      }
    });
  }
  for (const st of standups) {
    collideCircle(b, { x: st.x, y: st.y, r: 11 }, 0.6, () => {
      st.flash = 1;
      addScore(15000, st.x + 26, st.y);
      missionShot('standup');
      sfx.target(); burst(st.x, st.y, 6, '#ffe9a8', 200, 0.4, 2);
    });
  }
  // Scoop: Magma Chamber.
  if (Math.hypot(b.x - scoop.x, b.y - scoop.y) < scoop.r + 4 && Math.hypot(b.vx, b.vy) < 1500) {
    onScoop(b);
    return;
  }
  // Ramp entrances.
  for (const r of ramps) {
    if (Math.abs(b.x - r.ex) < 26 && Math.abs(b.y - r.ey) < 28 && b.vy < -150) {
      b.state = 'ramp'; b.ramp = r; b.rampT = 0;
      b.rampSpeed = Math.max(0.55, Math.min(1.15, Math.abs(b.vy) / 1100));
      r.flash = 1;
      sfx.ramp(G.combo);
      return;
    }
  }
  // KRAKA rollover lanes.
  if (b.y > 104 && b.y < 160 && b.laneCooldown <= 0) {
    for (let i = 0; i < 5; i++) {
      if (Math.abs(b.x - laneX[i]) < 24) {
        b.laneCooldown = 0.8;
        if (!G.letters[i]) {
          G.letters[i] = true;
          addScore(20000, laneX[i], 84, LETTERS[i]);
          if (G.letters.every(Boolean)) {
            G.bonusMult = Math.min(5, G.bonusMult + 1);
            G.letters.fill(false);
            banner('KRAKA COMPLETE — BONUS X' + G.bonusMult, 2.4);
            sfx.skill();
          } else sfx.rollover();
        } else { addScore(5000, laneX[i], 84); sfx.rollover(); }
        if (G.skillArmed) {
          G.skillArmed = false;
          if (i === G.skillLitLane) { addScore(250000, laneX[i], 60, 'SKILL SHOT'); banner('SKILL SHOT!', 2.2); sfx.skill(); }
        }
      }
    }
  }
  // Orbit detection: ball crossing the top arc with speed, tracked by side.
  if (b.y < 120 && Math.abs(b.vx) > 300) {
    const side = b.vx > 0 ? 1 : -1;
    if (b.orbitSide !== 0 && b.orbitSide !== side) { /* direction flip inside arc: ignore */ }
    if (b.orbitSide === 0) b.orbitSide = side;
  }
  if (b.orbitSide !== 0 && b.y > 340) {
    // Completed a trip around the top and came down the far side.
    if ((b.orbitSide > 0 && b.x > 480) || (b.orbitSide < 0 && b.x < 160)) {
      G.orbitsMade++;
      addScore(75000, b.x, b.y - 20, 'ORBIT');
      missionShot('orbit');
      sfx.orbit();
      chainCombo(b);
    }
    b.orbitSide = 0;
  }
  // Spinner.
  if (Math.hypot(b.x - spinner.x, b.y - spinner.y) < 26) {
    spinner.spin = Math.min(30, spinner.spin + Math.abs(b.vy) * 0.02);
    addScore(1000, spinner.x + 30, spinner.y);
  }
  // Kickback: left outlane rescue when lit.
  if (G.kickbackLit && b.x < 66 && b.y > 800 && b.y < 880) {
    G.kickbackLit = false;
    b.vx = 420; b.vy = -700;
    banner('KICKBACK!', 1.6); sfx.scoop();
  }
  // A ball that settles back into the plunger lane returns to the plunger.
  if (b.x > 578 && b.y > 820 && Math.hypot(b.vx, b.vy) < 60) {
    b.state = 'plunger'; b.x = 596; b.y = 884; b.vx = 0; b.vy = 0;
    if (G.mode === 'title') { b.state = 'play'; b.vy = -2100; }
    return;
  }
  // Drain.
  if (b.y > 950) onDrain(b);
}
function chainCombo(b) {
  G.combo = Math.min(4, G.combo + 1);
  G.comboMult = 1 + G.combo;
  G.comboTimer = 4;
  if (G.combo >= 1) banner('COMBO X' + G.comboMult + '!', 1.6);
}
function onRampMade(r, b) {
  G.rampsMade++;
  chainCombo(b);
  addScore(100000, b.x, b.y - 24, r.name);
  missionShot('ramp');
  if (G.multiball) {
    addScore(G.jackpot, 320, 300, 'JACKPOT');
    banner('JACKPOT ' + G.jackpot.toLocaleString('en-US') + '!', 2.4);
    G.jackpot += 100000;
    G.superLit = true;
    G.shake = Math.max(G.shake, 6);
    sfx.jackpot(); burst(b.x, b.y, 26, '#ffd76a', 380, 0.9, 3.5);
  }
  if (G.wizard) { addScore(1000000, 320, 300, 'ERUPTION'); sfx.jackpot(); }
}
function onScoop(b) {
  sfx.scoop(); burst(scoop.x, scoop.y, 12, '#ff9a3c', 260, 0.6, 3);
  if (G.multiball && G.superLit) {
    addScore(2000000, scoop.x, scoop.y - 40, 'SUPER JACKPOT');
    banner('SUPER JACKPOT!', 3);
    G.superLit = false; G.jackpot = 500000;
    G.shake = 10; sfx.eruption(); burst(scoop.x, scoop.y, 60, '#ff6a2a', 520, 1.2, 4);
    ejectBall(b);
    return;
  }
  if (G.lockLit && !G.multiball) {
    G.lockLit = false;
    G.locks++;
    if (G.locks >= 3) { startMultiball(b); return; }
    banner('BALL ' + G.locks + ' LOCKED IN THE MAGMA CHAMBER', 2.6);
    sfx.lock();
    b.state = 'locked'; b.x = scoop.x; b.y = scoop.y; b.vx = 0; b.vy = 0;
    G.balls = G.balls.filter(x => x !== b);
    serveBall();
    return;
  }
  if (!G.missionActive && !G.wizard && G.missionsDone < 4) { startMission(); ejectBall(b); return; }
  if (G.missionsDone >= 4 && !G.wizard) { startWizard(); ejectBall(b); return; }
  addScore(50000, scoop.x, scoop.y - 40, 'CHAMBER');
  ejectBall(b);
}
function ejectBall(b) {
  b.x = scoop.x; b.y = scoop.y + 30; b.vx = (rnd() - 0.5) * 160; b.vy = 420; b.state = 'play';
}
function startMultiball(thirdBall) {
  G.multiball = true; G.locks = 0; G.jackpot = 500000; G.superLit = false;
  G.ballSaveTimer = 10;
  banner('ERUPTION MULTIBALL!', 3.4);
  say('RAMPS SCORE JACKPOTS — CHAMBER FOR SUPER JACKPOT');
  G.shake = 12;
  sfx.eruption();
  burst(scoop.x, scoop.y, 80, '#ff6a2a', 560, 1.4, 4);
  burst(320, 200, 60, '#ffb347', 480, 1.2, 3.5);
  ejectBall(thirdBall);
  const b2 = newBall(scoop.x - 40, scoop.y + 60, -260, 300); G.balls.push(b2);
  const b3 = newBall(596, 884); b3.state = 'plunger'; G.balls.push(b3);
  setTimeout(() => { if (b3.state === 'plunger') { b3.vy = -1900; b3.state = 'play'; } }, 600);
}
function startMission() {
  const m = MISSIONS[G.missionIdx];
  G.missionActive = true; G.missionProgress = 0; G.missionTimer = 30;
  banner('MISSION: ' + m.name, 2.8);
  say('HIT THE LIT SHOTS — ' + m.need + ' TO COMPLETE');
  sfx.mission();
}
function missionShot(kind) {
  if (!G.missionActive) return;
  const m = MISSIONS[G.missionIdx];
  const idx = m.shots.indexOf(kind);
  if (idx === -1) return;
  G.missionProgress++;
  addScore(50000, 320, 430, 'MISSION');
  if (G.missionProgress >= m.need) {
    G.missionActive = false;
    G.missionsDone++;
    addScore(m.award, 320, 380, m.name);
    banner(m.name + ' COMPLETE!', 3);
    sfx.jackpot();
    G.missionIdx = Math.min(3, G.missionIdx + 1);
    if (G.missionsDone >= 4) say('ALL MISSIONS DONE — SHOOT THE CHAMBER: SUPER ERUPTION!');
    else say('NEXT MISSION LIT AT THE MAGMA CHAMBER');
  }
}
function startWizard() {
  G.wizard = true; G.wizardTimer = 45;
  banner('SUPER ERUPTION!', 3.6);
  say('EVERY RAMP IS WORTH 1,000,000 — 45 SECONDS');
  G.shake = 14; sfx.eruption();
  burst(320, 240, 120, '#ff6a2a', 620, 1.6, 4.5);
}
function onDrain(b) {
  G.balls = G.balls.filter(x => x !== b);
  if (G.ballSaveTimer > 0 && G.mode === 'play') {
    banner('BALL SAVED!', 1.8); sfx.skill();
    const nb = newBall(596, 884); nb.state = 'plunger'; G.balls.push(nb);
    setTimeout(() => { if (nb.state === 'plunger' && G.mode === 'play') { nb.vy = -1950; nb.state = 'play'; } }, 500);
    return;
  }
  sfx.drain();
  if (G.multiball) {
    if (G.balls.filter(x => x.state === 'play' || x.state === 'ramp').length <= 1) {
      G.multiball = false;
      banner('MULTIBALL OVER', 2);
    }
    return;
  }
  if (G.balls.length > 0) return;
  endBall();
}
function endBall() {
  const bonus = (G.letters.filter(Boolean).length * 10000 + G.rampsMade * 5000 + G.missionsDone * 25000) * G.bonusMult;
  if (bonus > 0) { G.score += bonus; banner('BONUS ' + bonus.toLocaleString('en-US'), 2.2); }
  G.combo = 0; G.comboMult = 1; G.tiltWarnings = 0; G.tilted = false;
  G.missionActive = false; G.wizard = false;
  if (G.extraBalls > 0) { G.extraBalls--; banner('EXTRA BALL!', 2.4); serveBall(); return; }
  G.ballNum++;
  if (G.ballNum > G.ballsPerGame) { gameOver(); return; }
  serveBall();
}
function gameOver() {
  G.mode = 'over';
  sfx.gameover();
  const hs = loadScores();
  G.newHigh = hs.length < 5 || G.score > hs[hs.length - 1].score;
  if (G.newHigh && G.score > 0) { G.mode = 'enterInitials'; G.initials = 'AAA'; G.initialsPos = 0; }
}
function loadScores() {
  try { return JSON.parse(localStorage.getItem('krakatoa_scores') || '[]'); } catch { return []; }
}
function saveScore() {
  const hs = loadScores();
  hs.push({ name: G.initials, score: G.score });
  hs.sort((a, b) => b.score - a.score);
  try { localStorage.setItem('krakatoa_scores', JSON.stringify(hs.slice(0, 5))); } catch { /* private mode */ }
  G.mode = 'over';
}
function startGame() {
  G.score = 0; G.ballNum = 1; G.extraBalls = 0; G._replayGiven = false;
  G.letters.fill(false); G.bonusMult = 1; G.rampsMade = 0; G.orbitsMade = 0;
  G.combo = 0; G.comboMult = 1; G.locks = 0; G.lockLit = false; G.multiball = false;
  G.missionIdx = 0; G.missionActive = false; G.missionsDone = 0; G.wizard = false;
  G.tiltWarnings = 0; G.tilted = false; G.kickbackLit = true;
  G.balls = [];
  dropTargets.forEach(t => { t.up = true; });
  G.mode = 'play';
  serveBall();
  banner('KRAKATOA CORE', 2);
}

// ---------------------------------------------------------------- update
const keys = { left: false, right: false };
function updateFlippers(dt) {
  for (const f of flippers) {
    const pressed = !G.tilted && (f.side === 'L' ? keys.left : keys.right);
    const target = pressed ? f.up : f.rest;
    const speed = pressed ? 33 : 18;
    const prev = f.angle;
    if (f.angle < target) f.angle = Math.min(target, f.angle + speed * dt);
    else if (f.angle > target) f.angle = Math.max(target, f.angle - speed * dt);
    f.omega = dt > 0 ? (f.angle - prev) / dt : 0;
  }
}
function aiFlippers() {
  // Attract/demo autopilot: flip when a ball falls toward a flipper.
  keys.left = keys.right = false;
  for (const b of G.balls) {
    if (b.state !== 'play') continue;
    const falling = b.vy > 60, slow = Math.hypot(b.vx, b.vy) < 160;
    // Flip as the ball reaches the bat's tip third: full-power cross shots at the ramps,
    // bumpers and chamber. A cradled ball (slow, low) also gets flipped loose.
    if (falling && b.y > 825 && b.y < 920) {
      if (b.x > 258 && b.x < 305) keys.left = true;
      if (b.x > 335 && b.x < 382) keys.right = true;
    }
    if (slow && b.y > 855 && b.y < 920) {
      if (b.x < 320) keys.left = true; else keys.right = true;
    }
    if ((falling || slow) && b.y > 515 && b.y < 590 && b.x > 112 && b.x < 175) keys.left = true; // upper-left flipper
  }
}
function update(dt) {
  G.time += dt;
  if (G.messageTimer > 0) G.messageTimer -= dt;
  if (G.bannerTimer > 0) G.bannerTimer -= dt;
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 22);
  if (G.ballSaveTimer > 0) G.ballSaveTimer -= dt;
  if (G.comboTimer > 0) { G.comboTimer -= dt; if (G.comboTimer <= 0) { G.combo = 0; G.comboMult = 1; } }
  if (G.missionActive) {
    G.missionTimer -= dt;
    if (G.missionTimer <= 0) { G.missionActive = false; say('MISSION FAILED — CHAMBER LIT AGAIN'); }
  }
  if (G.wizard) { G.wizardTimer -= dt; if (G.wizardTimer <= 0) { G.wizard = false; G.missionsDone = 0; G.missionIdx = 0; banner('ERUPTION SUBSIDES', 2.4); } }
  if (G.charging) G.plungerCharge = Math.min(1, G.plungerCharge + dt * 0.9);
  spinner.spin = Math.max(0, spinner.spin - dt * 6);
  spinner.angle += spinner.spin * dt;
  for (const bp of bumpers) bp.flash = Math.max(0, bp.flash - dt * 3);
  for (const r of ramps) r.flash = Math.max(0, r.flash - dt * 2);
  for (const d of dropTargets) d.flash = Math.max(0, d.flash - dt * 3);
  for (const s of standups) s.flash = Math.max(0, s.flash - dt * 3);

  if (G.demo || G.mode === 'title') aiFlippers();
  updateFlippers(dt);

  const sub = 4, sdt = dt / sub;
  for (let i = 0; i < sub; i++) {
    for (const b of [...G.balls]) stepBall(b, sdt);
  }
  for (const b of G.balls) {
    b.trail.push([b.x, b.y]);
    if (b.trail.length > 10) b.trail.shift();
    // Ball search: a ball that barely moves for a while above the flippers gets a gentle
    // hop back into play (real tables run a ball search for exactly this). Displacement,
    // not speed: a wedged ball can jitter with high stored velocity yet go nowhere.
    if (b.state === 'play' && b.y < 830) {
      b.stillTime = (b.stillTime || 0) + dt;
      if (b.stillTime > 1.6) {
        const moved = Math.hypot(b.x - (b.stillX ?? b.x), b.y - (b.stillY ?? b.y));
        if (moved < 7) {
          b.vx += b.x < 320 ? 160 : -160;
          b.vy -= 440;
          say('BALL SEARCH', 1.2);
        }
        b.stillTime = 0; b.stillX = b.x; b.stillY = b.y;
      }
    } else { b.stillTime = 0; b.stillX = b.x; b.stillY = b.y; }
  }
  // Ambient embers drift up from the caldera.
  if (rnd() < 0.35) particles.push({ x: 240 + rnd() * 160, y: 430, vx: (rnd() - 0.5) * 24, vy: -30 - rnd() * 50, t: 2.4, max: 2.4, color: '#ff9a3c', size: 1.6 + rnd() * 1.8 });
  if (G.wizard && rnd() < 0.7) particles.push({ x: 200 + rnd() * 240, y: 460, vx: (rnd() - 0.5) * 90, vy: -120 - rnd() * 160, t: 1.2, max: 1.2, color: '#ff6a2a', size: 2.5 + rnd() * 2.5 });
  particles = particles.filter(p => (p.t -= dt) > 0);
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 130 * dt; }
  floaters = floaters.filter(f => (f.t -= dt) > 0);
  for (const f of floaters) f.y += f.vy * dt;

  if (G.mode === 'title' && G.balls.length === 0) {
    const b = newBall(596, 884); b.state = 'play'; b.vy = -2150; G.balls.push(b);
  }
  if (G.mode === 'title') {
    for (const b of G.balls) if (b.y > 950) { b.x = 596; b.y = 884; b.vx = 0; b.vy = -2150; }
  }
}

// ---------------------------------------------------------------- render
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function dmdText(text, x, y, size, color = '#ffb347', align = 'center') {
  ctx.save();
  ctx.font = 'bold ' + size + 'px "Courier New", monospace';
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.shadowColor = color; ctx.shadowBlur = size * 0.35;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}
function drawDMD() {
  ctx.fillStyle = '#120a04';
  ctx.fillRect(0, 0, W, DMD_H);
  ctx.strokeStyle = '#5a3a1a'; ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, W - 8, DMD_H - 8);
  // Dot grid texture.
  ctx.fillStyle = 'rgba(255,150,50,0.07)';
  for (let x = 10; x < W - 8; x += 7) for (let y = 10; y < DMD_H - 8; y += 7) ctx.fillRect(x, y, 2, 2);
  dmdText('KRAKATOA CORE', 16, 22, 17, '#ff8c2a', 'left');
  dmdText('BALL ' + Math.min(G.ballNum, G.ballsPerGame) + (G.extraBalls ? ' +' + G.extraBalls : ''), W - 16, 22, 17, '#ff8c2a', 'right');
  dmdText(G.score.toLocaleString('en-US'), W / 2, 56, 44, '#ffc46a');
  let line = '';
  if (G.wizard) line = 'SUPER ERUPTION ' + Math.ceil(G.wizardTimer) + 's';
  else if (G.multiball) line = 'JACKPOT ' + G.jackpot.toLocaleString('en-US') + (G.superLit ? ' — SUPER LIT!' : '');
  else if (G.missionActive) line = MISSIONS[G.missionIdx].name + ' ' + G.missionProgress + '/' + MISSIONS[G.missionIdx].need + ' · ' + Math.ceil(G.missionTimer) + 's';
  else if (G.lockLit) line = 'LOCK LIT — SHOOT THE CHAMBER';
  else if (G.locks > 0) line = 'LOCKED ' + G.locks + '/3 — COMPLETE THE BANK';
  else if (G.messageTimer > 0) line = G.message;
  else line = 'BONUS X' + G.bonusMult + (G.comboMult > 1 ? ' · COMBO X' + G.comboMult : '') + (G.ballSaveTimer > 0 ? ' · BALL SAVE' : '');
  dmdText(line.slice(0, 46), W / 2, 96, 16, '#ff9a3c');
  if (G.tiltWarnings > 0) dmdText('⚠'.repeat(G.tiltWarnings), W - 60, 96, 16, '#ff5340');
}
function lamp(x, y, r, lit, color, label) {
  ctx.save();
  if (lit) { ctx.shadowColor = color; ctx.shadowBlur = 18; }
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = lit ? color : '#2a1c10';
  ctx.fill();
  ctx.strokeStyle = lit ? '#ffe9a8' : '#4a3220'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
  if (label) {
    ctx.font = 'bold ' + Math.max(9, r * 0.95) + 'px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = lit ? '#1a0d02' : '#8a6a44';
    ctx.fillText(label, x, y + 0.5);
  }
}
function drawTable() {
  // Basalt playfield with a radial caldera glow.
  const g = ctx.createRadialGradient(320, 430, 60, 320, 480, 620);
  g.addColorStop(0, '#3d2113'); g.addColorStop(0.45, '#241209'); g.addColorStop(1, '#120805');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, TH);
  // Volcano silhouette behind the bumpers.
  ctx.save();
  ctx.fillStyle = '#1c0f07';
  ctx.beginPath();
  ctx.moveTo(150, 470); ctx.lineTo(270, 240); ctx.lineTo(300, 262); ctx.lineTo(340, 262); ctx.lineTo(370, 240); ctx.lineTo(490, 470); ctx.closePath(); ctx.fill();
  const lavaGlow = 0.55 + 0.25 * Math.sin(G.time * 2.2);
  ctx.fillStyle = 'rgba(255,106,42,' + (0.5 * lavaGlow) + ')';
  ctx.beginPath(); ctx.ellipse(320, 258, 26, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // Animated lava channels.
  ctx.save();
  ctx.lineCap = 'round';
  const channels = [
    [[320, 262], [300, 330], [268, 420], [240, 520]],
    [[320, 262], [348, 340], [376, 430], [404, 520]],
    [[320, 262], [320, 350], [320, 470], [320, 540]],
  ];
  for (const ch of channels) {
    ctx.beginPath();
    ctx.moveTo(ch[0][0], ch[0][1]);
    ctx.bezierCurveTo(ch[1][0], ch[1][1], ch[2][0], ch[2][1], ch[3][0], ch[3][1]);
    ctx.strokeStyle = 'rgba(255,80,20,0.30)'; ctx.lineWidth = 9; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,170,60,0.75)'; ctx.lineWidth = 3.5;
    ctx.setLineDash([14, 10]); ctx.lineDashOffset = -G.time * 60; ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
  // Caldera ring around the scoop.
  ctx.save();
  ctx.beginPath(); ctx.arc(scoop.x, scoop.y, 44, 0, Math.PI * 2);
  ctx.strokeStyle = G.lockLit || G.superLit ? '#ffd76a' : 'rgba(255,140,50,0.5)';
  ctx.lineWidth = 3; ctx.shadowColor = '#ff8c2a'; ctx.shadowBlur = G.lockLit ? 16 : 6; ctx.stroke();
  ctx.restore();

  // Walls and guides.
  ctx.save();
  ctx.lineCap = 'round';
  for (const s of segs) {
    ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2);
    if (s.kind === 'slingL' || s.kind === 'slingR') { ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 5; }
    else if (s.kind === 'gateDown') { ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 2.5; }
    else if (s.kind === 'orbit') { ctx.strokeStyle = 'rgba(255,190,110,0.55)'; ctx.lineWidth = 3; }
    else { ctx.strokeStyle = '#6e4525'; ctx.lineWidth = 4; }
    ctx.stroke();
  }
  for (const p of posts) {
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = p.kind === 'centerPost' ? '#ffd76a' : '#c8ccd4'; ctx.fill();
    ctx.strokeStyle = '#3a3f47'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  ctx.restore();

  // KRAKA lanes (attract mode cycles them).
  for (let i = 0; i < 5; i++) {
    const attractLit = G.mode === 'title' && ((G.time * 2 + i) % 5) < 2.5;
    const lit = G.letters[i] || attractLit || (G.skillArmed && G.skillLitLane === i && Math.sin(G.time * 10) > 0);
    lamp(laneX[i], 128, 13, lit, G.skillArmed && G.skillLitLane === i ? '#7df0ff' : '#ffb347', LETTERS[i]);
    ctx.font = 'bold 10px Arial'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,210,140,0.75)';
    if (i === 2) ctx.fillText('SKILL SHOT LANE', laneX[i], 156);
  }
  // Bumpers (magma vents).
  for (const bp of bumpers) {
    ctx.save();
    const pulse = 1 + bp.flash * 0.18 + 0.03 * Math.sin(G.time * 3 + bp.x);
    ctx.translate(bp.x, bp.y); ctx.scale(pulse, pulse);
    ctx.beginPath(); ctx.arc(0, 0, bp.r + 7, 0, Math.PI * 2);
    ctx.fillStyle = '#241209'; ctx.fill();
    ctx.shadowColor = '#ff6a2a'; ctx.shadowBlur = 12 + bp.flash * 30;
    const bg = ctx.createRadialGradient(-8, -8, 4, 0, 0, bp.r);
    bg.addColorStop(0, bp.flash > 0.3 ? '#fff3c4' : '#ffb347');
    bg.addColorStop(0.6, '#ff7a2a'); bg.addColorStop(1, '#a83c08');
    ctx.beginPath(); ctx.arc(0, 0, bp.r, 0, Math.PI * 2); ctx.fillStyle = bg; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.arc(0, 0, bp.r * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,240,200,0.9)'; ctx.fill();
    ctx.restore();
  }
  // Drop targets + standups.
  for (const d of dropTargets) {
    ctx.save();
    ctx.translate(d.x, d.y);
    rr(-7, -15, 14, 30, 3);
    ctx.fillStyle = d.up ? (d.flash > 0.3 ? '#fff3c4' : '#ffd76a') : '#33200f'; ctx.fill();
    ctx.strokeStyle = '#7a521f'; ctx.lineWidth = 1.5; ctx.stroke();
    if (d.up) { ctx.fillStyle = '#5a3005'; ctx.font = 'bold 12px Arial'; ctx.textAlign = 'center'; ctx.fillText('▼', 0, 4); }
    ctx.restore();
  }
  ctx.font = 'bold 11px Arial'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,210,140,0.85)';
  ctx.fillText('MAGMA BANK', 462, 346);
  for (const st of standups) {
    ctx.save();
    ctx.translate(st.x, st.y);
    rr(-8, -15, 16, 30, 4);
    ctx.fillStyle = st.flash > 0.3 ? '#fff3c4' : '#ff9a3c'; ctx.fill();
    ctx.strokeStyle = '#7a3c0a'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }
  ctx.fillText('ASH · LAVA', 168, 486);
  // Scoop (Magma Chamber).
  ctx.save();
  ctx.beginPath(); ctx.arc(scoop.x, scoop.y, scoop.r + 4, 0, Math.PI * 2);
  ctx.fillStyle = '#0d0502'; ctx.fill();
  ctx.strokeStyle = G.lockLit || G.superLit ? '#ffd76a' : '#a85a20'; ctx.lineWidth = 3;
  ctx.shadowColor = '#ff8c2a'; ctx.shadowBlur = G.lockLit || G.superLit ? 20 : 6; ctx.stroke();
  ctx.restore();
  ctx.font = 'bold 12px Arial'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd9a0';
  ctx.fillText(G.superLit ? 'SUPER JACKPOT' : G.lockLit ? 'LOCK BALL' : 'MAGMA CHAMBER', scoop.x, scoop.y + 62);
  // Lock lamps.
  for (let i = 0; i < 3; i++) lamp(292 + i * 28, scoop.y + 82, 9, G.locks > i, '#ff6a2a', '');
  // Spinner.
  ctx.save();
  ctx.translate(spinner.x, spinner.y); ctx.rotate(spinner.angle);
  ctx.fillStyle = '#ffd76a'; rr(-16, -4, 32, 8, 3); ctx.fill();
  ctx.restore();
  ctx.font = 'bold 10px Arial'; ctx.fillStyle = 'rgba(255,210,140,0.8)';
  ctx.fillText('ORBIT', 66, 306);
  // Mission lamps row.
  ctx.font = 'bold 11px Arial'; ctx.fillStyle = 'rgba(255,210,140,0.85)';
  ctx.fillText('MISSIONS', 320, 656);
  for (let i = 0; i < 4; i++) {
    const done = i < G.missionsDone, active = G.missionActive && G.missionIdx === i;
    lamp(248 + i * 48, 678, 12, done || active || (G.wizard && Math.sin(G.time * 8) > 0), done ? '#8dff6a' : '#ffb347', String(i + 1));
  }
  ctx.font = 'bold 9px Arial'; ctx.fillStyle = 'rgba(255,210,140,0.65)';
  ctx.fillText('SEISMIC  ASH  LAVA  CALDERA', 320, 702);
  // Kickback + ball save lamps.
  lamp(48, 806, 10, G.kickbackLit, '#7df0ff', 'K');
  ctx.font = 'bold 9px Arial'; ctx.fillStyle = 'rgba(180,240,255,0.8)';
  ctx.fillText('KICKBACK', 48, 792);
  lamp(320, 742, 10, G.ballSaveTimer > 0, '#8dff6a', 'S');
  ctx.font = 'bold 9px Arial'; ctx.fillStyle = 'rgba(190,255,180,0.8)';
  ctx.fillText('BALL SAVE', 320, 728);

  drawRamps();
  drawFlippers();
  // Plunger + power meter.
  ctx.save();
  ctx.fillStyle = '#3a2412'; ctx.fillRect(582, 896, 28, 60);
  ctx.fillStyle = '#c8ccd4'; ctx.fillRect(590, 896 + (1 - G.plungerCharge) * 18, 12, 34);
  ctx.restore();
  if (G.balls.some(b => b.state === 'plunger')) {
    ctx.save();
    rr(552, 700, 16, 190, 4); ctx.fillStyle = '#1c0f07'; ctx.fill();
    ctx.strokeStyle = '#7a521f'; ctx.stroke();
    const ph = 184 * G.plungerCharge;
    ctx.fillStyle = G.plungerCharge > 0.85 ? '#ff5340' : G.plungerCharge > 0.5 ? '#ffb347' : '#8dff6a';
    ctx.fillRect(555, 703 + 184 - ph, 10, ph);
    ctx.font = 'bold 10px Arial'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd9a0';
    ctx.fillText('POWER', 560, 690);
    ctx.restore();
  }
  // Drain label.
  ctx.font = 'bold 12px Arial'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,150,90,0.55)';
  ctx.fillText('▼ DRAIN ▼', 320, 936);
}
function drawRamps() {
  for (const r of ramps) {
    ctx.save();
    ctx.lineCap = 'round';
    // Shadow pass, then glowing rails, then ties.
    for (const [off, style, w] of [[7, 'rgba(0,0,0,0.45)', 26], [0, 'rgba(255,122,42,0.28)', 24]]) {
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) { const [x, y] = rampPoint(r, i / 24); i === 0 ? ctx.moveTo(x, y + off) : ctx.lineTo(x, y + off); }
      ctx.strokeStyle = style; ctx.lineWidth = w; ctx.stroke();
    }
    for (const side of [-9, 9]) {
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const [x, y] = rampPoint(r, i / 24);
        const [x2, y2] = rampPoint(r, Math.min(1, i / 24 + 0.02));
        const dx = x2 - x, dy = y2 - y, len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len * side, ny = dx / len * side;
        i === 0 ? ctx.moveTo(x + nx, y + ny) : ctx.lineTo(x + nx, y + ny);
      }
      ctx.strokeStyle = r.flash > 0.3 ? '#ffe9a8' : '#ffb347'; ctx.lineWidth = 3;
      ctx.shadowColor = '#ff8c2a'; ctx.shadowBlur = r.flash * 16;
      ctx.stroke();
    }
    ctx.restore();
    ctx.font = 'bold 12px Arial'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd9a0';
    ctx.fillText(r.name + ' RAMP', r.ex, r.ey + 52);
    // Entrance arrow.
    ctx.save();
    ctx.translate(r.ex, r.ey - 34);
    ctx.fillStyle = Math.sin(G.time * 5) > 0 ? '#ffd76a' : '#a85a20';
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(9, 6); ctx.lineTo(-9, 6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
function drawFlippers() {
  for (const f of flippers) {
    const [tx, ty] = flipperTip(f);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(f.px, f.py + 4); ctx.lineTo(tx, ty + 4);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 15; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(tx, ty);
    const fg = ctx.createLinearGradient(f.px, f.py, tx, ty);
    fg.addColorStop(0, '#fff3c4'); fg.addColorStop(1, '#ff9a3c');
    ctx.strokeStyle = fg; ctx.lineWidth = 14; ctx.stroke();
    ctx.beginPath(); ctx.arc(f.px, f.py, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#3a3f47'; ctx.fill();
    ctx.restore();
  }
}
function drawBalls() {
  for (const b of G.balls) {
    if (b.state === 'locked') continue;
    // Trail.
    ctx.save();
    for (let i = 0; i < b.trail.length; i++) {
      const [x, y] = b.trail[i];
      ctx.beginPath(); ctx.arc(x, y, BALL_R * (i / b.trail.length) * 0.8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,180,90,' + (0.05 + 0.1 * (i / b.trail.length)) + ')'; ctx.fill();
    }
    ctx.restore();
    const elevated = b.state === 'ramp';
    const r = elevated ? BALL_R * 1.22 : BALL_R;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(b.x + (elevated ? 8 : 3), b.y + (elevated ? 14 : 5), r * 0.9, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
    const bg = ctx.createRadialGradient(b.x - r * 0.35, b.y - r * 0.4, r * 0.15, b.x, b.y, r);
    bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.45, '#dfe6ee'); bg.addColorStop(0.8, '#8a95a5'); bg.addColorStop(1, '#4a5566');
    ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.fillStyle = bg; ctx.fill();
    ctx.beginPath(); ctx.arc(b.x - r * 0.35, b.y - r * 0.4, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.fill();
    ctx.restore();
  }
}
function drawFx() {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of particles) {
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (p.t / p.max), 0, Math.PI * 2);
    ctx.globalAlpha = Math.max(0, p.t / p.max);
    ctx.fillStyle = p.color; ctx.fill();
  }
  ctx.restore();
  ctx.save();
  ctx.font = 'bold 17px Arial'; ctx.textAlign = 'center';
  for (const f of floaters) {
    ctx.globalAlpha = Math.min(1, f.t);
    ctx.fillStyle = f.color;
    ctx.shadowColor = '#000'; ctx.shadowBlur = 4;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.restore();
}
function centerText(text, y, size, color = '#ffd9a0', font = 'Arial') {
  ctx.save();
  ctx.font = 'bold ' + size + 'px ' + font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
  ctx.fillStyle = color; ctx.fillText(text, W / 2, y);
  ctx.restore();
}
function drawOverlays() {
  if (G.bannerTimer > 0 && G.mode === 'play') {
    ctx.save();
    ctx.globalAlpha = Math.min(1, G.bannerTimer);
    rr(60, 176, W - 120, 58, 10);
    ctx.fillStyle = 'rgba(20,8,2,0.85)'; ctx.fill();
    ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2; ctx.stroke();
    centerText(G.banner, 206, G.banner.length > 26 ? 23 : 29, '#ffd76a');
    ctx.restore();
  }
  if (G.paused) {
    ctx.fillStyle = 'rgba(5,2,1,0.7)'; ctx.fillRect(0, 0, W, TH);
    centerText('PAUSED', 440, 44, '#ffd76a');
    centerText('P to resume · M mute', 486, 17);
  }
  if (G.tilted && G.mode === 'play') centerText('TILT!', 300, 52, '#ff5340');
  if (G.mode === 'title') {
    ctx.fillStyle = 'rgba(8,3,1,0.55)'; ctx.fillRect(0, 0, W, TH);
    ctx.save();
    const tg = ctx.createLinearGradient(0, 150, 0, 250);
    tg.addColorStop(0, '#fff3c4'); tg.addColorStop(0.55, '#ffb347'); tg.addColorStop(1, '#ff6a2a');
    ctx.font = 'bold 58px Arial'; ctx.textAlign = 'center';
    ctx.shadowColor = '#ff6a2a'; ctx.shadowBlur = 26;
    ctx.fillStyle = tg; ctx.fillText('KRAKATOA', W / 2, 200);
    ctx.fillText('CORE', W / 2, 258);
    ctx.restore();
    centerText('V O L C A N O   P I N B A L L', 292, 17, '#ffd9a0');
    centerText('Lock 3 balls in the Magma Chamber → ERUPTION MULTIBALL', 348, 16, '#ffe9c4');
    centerText('Complete 4 missions → SUPER ERUPTION wizard mode', 374, 16, '#ffe9c4');
    centerText('Chain ramps & orbits for COMBO x5 · Replay at 8,000,000', 400, 16, '#ffe9c4');
    if (SHOT || Math.sin(G.time * 4) > -0.3) centerText('PRESS ENTER OR CLICK TO PLAY', 470, 24, '#8dff6a');
    centerText('Z / ← left flipper · / / → right flipper · hold SPACE plunger', 528, 15, '#d8c8b0');
    centerText('A / D nudge (careful: tilt!) · P pause · M mute', 552, 15, '#d8c8b0');
    const hs = loadScores();
    if (hs.length) {
      centerText('— HIGH SCORES —', 612, 17, '#ffb347');
      hs.forEach((s, i) => centerText((i + 1) + '. ' + s.name + '  ' + s.score.toLocaleString('en-US'), 644 + i * 26, 16, '#ffe9c4'));
    }
  }
  if (G.mode === 'over' || G.mode === 'enterInitials') {
    ctx.fillStyle = 'rgba(8,3,1,0.72)'; ctx.fillRect(0, 0, W, TH);
    centerText('GAME OVER', 250, 52, '#ff8c2a');
    centerText('FINAL SCORE', 312, 17, '#ffb347');
    centerText(G.score.toLocaleString('en-US'), 352, 44, '#ffd76a');
    if (G.mode === 'enterInitials') {
      centerText('NEW HIGH SCORE! ENTER YOUR INITIALS', 420, 18, '#8dff6a');
      ctx.save();
      ctx.font = 'bold 54px "Courier New", monospace'; ctx.textAlign = 'center';
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i === G.initialsPos ? '#8dff6a' : '#ffd76a';
        ctx.fillText(G.initials[i], W / 2 - 56 + i * 56, 482);
        if (i === G.initialsPos) ctx.fillRect(W / 2 - 76 + i * 56, 496, 40, 4);
      }
      ctx.restore();
      centerText('↑↓ or type letters · ENTER to save', 536, 15, '#d8c8b0');
    } else {
      const hs = loadScores();
      centerText('— HIGH SCORES —', 430, 17, '#ffb347');
      hs.forEach((s, i) => centerText((i + 1) + '. ' + s.name + '  ' + s.score.toLocaleString('en-US'), 462 + i * 26, 16, s.score === G.score ? '#8dff6a' : '#ffe9c4'));
      if (Math.sin(G.time * 4) > -0.3) centerText('PRESS ENTER TO PLAY AGAIN', 640, 22, '#8dff6a');
    }
  }
}
function render() {
  ctx.setTransform(viewScale, 0, 0, viewScale, viewOx, viewOy);
  ctx.fillStyle = '#0b0605';
  ctx.fillRect(-viewOx / viewScale, -viewOy / viewScale, canvas.width / viewScale, canvas.height / viewScale);
  drawDMD();
  ctx.save();
  ctx.translate(0, DMD_H);
  ctx.beginPath(); ctx.rect(0, 0, W, TH); ctx.clip();
  if (G.shake > 0) ctx.translate((rnd() - 0.5) * G.shake, (rnd() - 0.5) * G.shake);
  drawTable();
  drawBalls();
  drawFx();
  drawOverlays();
  ctx.restore();
  // Cabinet frame.
  ctx.strokeStyle = '#5a3a1a'; ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
}

// ---------------------------------------------------------------- input
function nudge(dir) {
  if (G.mode !== 'play' || G.tilted) return;
  G.tiltWarnings++;
  for (const b of G.balls) if (b.state === 'play') b.vx += dir * 190;
  G.shake = Math.max(G.shake, 3);
  if (G.tiltWarnings >= 3) {
    G.tilted = true;
    banner('TILT!', 2.4); sfx.tilt();
    say('TILTED — FLIPPERS DEAD UNTIL THE BALL DRAINS');
  } else { say('WARNING ' + G.tiltWarnings + '/3'); sfx.sling(); }
}
addEventListener('keydown', (e) => {
  audio();
  const k = e.key;
  if (G.mode === 'enterInitials') {
    if (/^[a-zA-Z0-9]$/.test(k)) {
      G.initials = G.initials.slice(0, G.initialsPos) + k.toUpperCase() + G.initials.slice(G.initialsPos + 1);
      G.initialsPos = Math.min(2, G.initialsPos + 1);
    } else if (k === 'ArrowUp' || k === 'ArrowDown') {
      const cur = G.initials.charCodeAt(G.initialsPos);
      let n = cur + (k === 'ArrowUp' ? 1 : -1);
      if (n > 90) n = 65; if (n < 65) n = 90;
      G.initials = G.initials.slice(0, G.initialsPos) + String.fromCharCode(n) + G.initials.slice(G.initialsPos + 1);
    } else if (k === 'ArrowLeft') G.initialsPos = Math.max(0, G.initialsPos - 1);
    else if (k === 'ArrowRight') G.initialsPos = Math.min(2, G.initialsPos + 1);
    else if (k === 'Enter') saveScore();
    e.preventDefault();
    return;
  }
  if (k === 'z' || k === 'Z' || k === 'ArrowLeft') { if (!keys.left) sfx.flipper(); keys.left = true; e.preventDefault(); }
  else if (k === '/' || k === 'ArrowRight') { if (!keys.right) sfx.flipper(); keys.right = true; e.preventDefault(); }
  else if (k === ' ' || k === 'ArrowDown') {
    if (G.mode === 'play' && G.balls.some(b => b.state === 'plunger')) G.charging = true;
    e.preventDefault();
  }
  else if (k === 'a' || k === 'A') nudge(-1);
  else if (k === 'd' || k === 'D') nudge(1);
  else if (k === 'p' || k === 'P') G.paused = !G.paused;
  else if (k === 'm' || k === 'M') { muted = !muted; say(muted ? 'SOUND OFF' : 'SOUND ON', 1.2); }
  else if (k === 'Enter') { if (G.mode === 'title' || G.mode === 'over') startGame(); }
});
addEventListener('keyup', (e) => {
  const k = e.key;
  if (k === 'z' || k === 'Z' || k === 'ArrowLeft') keys.left = false;
  else if (k === '/' || k === 'ArrowRight') keys.right = false;
  else if (k === ' ' || k === 'ArrowDown') {
    const b = G.balls.find(x => x.state === 'plunger');
    if (b && G.charging) launchBall(b);
    G.charging = false;
  }
});
canvas.addEventListener('pointerdown', (e) => {
  audio();
  if (G.mode === 'title' || G.mode === 'over') { startGame(); return; }
  if (G.balls.some(b => b.state === 'plunger')) { G.charging = true; return; }
  const x = (e.clientX - viewOx) / viewScale;
  if (x < W / 2) { keys.left = true; sfx.flipper(); } else { keys.right = true; sfx.flipper(); }
});
addEventListener('pointerup', () => {
  const b = G.balls.find(x => x.state === 'plunger');
  if (b && G.charging) launchBall(b);
  G.charging = false;
  keys.left = keys.right = false;
});

// ---------------------------------------------------------------- viewport + loop
let viewScale = 1, viewOx = 0, viewOy = 0;
function resize() {
  canvas.width = innerWidth; canvas.height = innerHeight;
  viewScale = Math.min(canvas.width / W, canvas.height / H);
  viewOx = (canvas.width - W * viewScale) / 2;
  viewOy = (canvas.height - H * viewScale) / 2;
}
addEventListener('resize', resize);
resize();

let last = performance.now(), acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!G.paused) {
    acc += dt;
    const step = 1 / 60;
    while (acc >= step) { update(step); acc -= step; }
  }
  render();
}
requestAnimationFrame(frame);
// Exposed for automated play-testing (headless drivers read score/ball state).
window.__krakatoa = G;

// ---------------------------------------------------------------- screenshot staging
// ?shot=title|action|multi|over stages a deterministic scene from the game's own code
// (attract autopilot + seeded RNG) and flags window.__shotReady when the frame is ripe.
if (SHOT) {
  G.demo = true;
  const stage = () => {
    if (SHOT === 'title') {
      try { localStorage.setItem('krakatoa_scores', JSON.stringify([{ name: 'VOL', score: 12480530 }, { name: 'ASH', score: 9320110 }, { name: 'MAG', score: 6105400 }])); } catch { /* ignore */ }
      G.mode = 'title';
    } else if (SHOT === 'action') {
      startGame();
      G.score = 2847530; G.ballNum = 2; G.bonusMult = 3;
      G.letters = [true, true, false, true, false];
      G.missionActive = true; G.missionIdx = 2; G.missionProgress = 1; G.missionTimer = 21;
      G.combo = 3; G.comboMult = 4; G.comboTimer = 3.4;
      G.kickbackLit = true; G.locks = 1;
      G.balls = [newBall(470, 470, -140, -620), newBall(300, 640, 220, 180)];
      G.balls[0].state = 'play';
      banner('COMBO X4!', 9);
      say('MISSION: LAVA FLOW 1/3');
      burst(394, 300, 16, '#ff9a3c', 320, 1.2, 3);
      floaters.push({ x: 394, y: 262, vy: -30, text: '40,000', t: 1.6, color: '#ffd76a' });
    } else if (SHOT === 'multi') {
      startGame();
      G.score = 6720410; G.ballNum = 3; G.bonusMult = 4;
      G.letters = [true, true, true, true, false];
      G.multiball = true; G.jackpot = 1250000; G.superLit = true; G.ballSaveTimer = 6;
      G.missionsDone = 2; G.missionIdx = 2;
      G.balls = [newBall(180, 420, 300, -200), newBall(430, 560, -260, 240), newBall(320, 720, 120, -480)];
      banner('ERUPTION MULTIBALL!', 9);
      burst(scoop.x, scoop.y, 70, '#ff6a2a', 520, 1.6, 4);
      burst(320, 220, 50, '#ffb347', 460, 1.4, 3.5);
      floaters.push({ x: 320, y: 300, vy: -26, text: 'JACKPOT 1,250,000', t: 1.8, color: '#ffd76a' });
      G.shake = 5;
    } else if (SHOT === 'over') {
      try { localStorage.setItem('krakatoa_scores', JSON.stringify([{ name: 'YOU', score: 9845310 }, { name: 'VOL', score: 12480530 }, { name: 'ASH', score: 9320110 }, { name: 'MAG', score: 6105400 }, { name: 'RIM', score: 4207750 }].sort((a, b) => b.score - a.score))); } catch { /* ignore */ }
      startGame();
      G.score = 9845310; G.mode = 'over'; G.balls = []; G.ballNum = 3;
      G.message = 'GAME OVER'; G.messageTimer = 9; G.bonusMult = 4;
    }
    // Let the staged scene breathe for a few frames, then flag readiness.
    let frames = 0;
    const tick = () => { if (++frames >= 26) window.__shotReady = true; else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  setTimeout(stage, 60);
}
