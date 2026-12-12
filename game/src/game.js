'use strict';
/* Lantern Hollow — an original moonlit maze game.
   You are the lantern-bearer. Each hollow hides three sun-keys; gather them
   to unseal the Dawn Gate and walk out before the thorn-wisps sting your
   clock. The map at your side inks itself in as you wander. */

const VIEW_W = 880;
const VIEW_H = 800;
const PANEL_X = 880;
const PANEL_W = 400;
const CELL = 46;

const LEVELS = [
  { name: 'The First Hollow', cols: 21, rows: 15, wisps: 2, moths: 10, loops: 7 },
  { name: 'Bramble Deep', cols: 25, rows: 17, wisps: 3, moths: 13, loops: 10 },
  { name: 'The Hollow Heart', cols: 29, rows: 19, wisps: 4, moths: 16, loops: 14 },
];

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function next() {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x, y) {
  let h = Math.imul(x + 1, 374761393) + Math.imul(y + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function fmtTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ':' + String(s).padStart(2, '0');
}

/* ---------------- maze generation ---------------- */

function generateMaze(cols, rows, rng, loopCount) {
  const walls = [];
  for (let y = 0; y < rows; y += 1) {
    const row = [];
    for (let x = 0; x < cols; x += 1) row.push(true);
    walls.push(row);
  }
  const stack = [[1, 1]];
  walls[1][1] = false;
  const dirs = [[2, 0], [-2, 0], [0, 2], [0, -2]];
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    const cx = top[0];
    const cy = top[1];
    const options = [];
    for (const d of dirs) {
      const nx = cx + d[0];
      const ny = cy + d[1];
      if (nx > 0 && ny > 0 && nx < cols - 1 && ny < rows - 1 && walls[ny][nx]) {
        options.push([nx, ny]);
      }
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const pick = options[Math.floor(rng() * options.length)];
    walls[(cy + pick[1]) / 2][(cx + pick[0]) / 2] = false;
    walls[pick[1]][pick[0]] = false;
    stack.push(pick);
  }
  // Knock a few extra holes so the hollow has loops to escape through.
  let knocked = 0;
  let guard = 0;
  while (knocked < loopCount && guard < 600) {
    guard += 1;
    const x = 1 + Math.floor(rng() * (cols - 2));
    const y = 1 + Math.floor(rng() * (rows - 2));
    if (!walls[y][x]) continue;
    const horizontal = !walls[y][x - 1] && !walls[y][x + 1] && walls[y - 1][x] && walls[y + 1][x];
    const vertical = !walls[y - 1][x] && !walls[y + 1][x] && walls[y][x - 1] && walls[y][x + 1];
    if (horizontal || vertical) {
      walls[y][x] = false;
      knocked += 1;
    }
  }
  return walls;
}

function floorNeighbours(walls, cols, rows, x, y) {
  const out = [];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const d of dirs) {
    const nx = x + d[0];
    const ny = y + d[1];
    if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !walls[ny][nx]) out.push([nx, ny]);
  }
  return out;
}

function bfsField(walls, cols, rows, sx, sy) {
  const dist = new Map();
  const queue = [[sx, sy]];
  dist.set(sx + ',' + sy, 0);
  let head = 0;
  while (head < queue.length) {
    const cell = queue[head];
    head += 1;
    const d = dist.get(cell[0] + ',' + cell[1]);
    for (const n of floorNeighbours(walls, cols, rows, cell[0], cell[1])) {
      const key = n[0] + ',' + n[1];
      if (!dist.has(key)) {
        dist.set(key, d + 1);
        queue.push(n);
      }
    }
  }
  return dist;
}

function bfsPath(walls, cols, rows, sx, sy, tx, ty) {
  if (walls[ty] && walls[ty][tx]) return null;
  const prev = new Map();
  const queue = [[sx, sy]];
  prev.set(sx + ',' + sy, null);
  let head = 0;
  while (head < queue.length) {
    const cell = queue[head];
    head += 1;
    if (cell[0] === tx && cell[1] === ty) break;
    for (const n of floorNeighbours(walls, cols, rows, cell[0], cell[1])) {
      const key = n[0] + ',' + n[1];
      if (!prev.has(key)) {
        prev.set(key, cell);
        queue.push(n);
      }
    }
  }
  if (!prev.has(tx + ',' + ty)) return null;
  const path = [];
  let cur = [tx, ty];
  while (cur) {
    path.push(cur);
    cur = prev.get(cur[0] + ',' + cur[1]);
  }
  path.reverse();
  return path;
}

/* ---------------- game state ---------------- */

const G = {
  mode: 'title',
  seed: 1,
  levelIndex: 0,
  walls: null,
  cols: 0,
  rows: 0,
  player: { x: 0, y: 0, vx: 0, vy: 0, face: 1, bob: 0, invuln: 0, flash: 0 },
  camera: { x: 0, y: 0 },
  keys: [],
  moths: [],
  wisps: [],
  gate: { x: 0, y: 0, open: false },
  startCell: [1, 1],
  explored: new Set(),
  trail: [],
  particles: [],
  fireflies: [],
  path: null,
  pathTarget: null,
  stamina: 1,
  time: 0,
  levelTime: 0,
  steps: 0,
  distance: 0,
  mothsCaught: 0,
  mothsTotal: 0,
  keysHeld: 0,
  score: 0,
  stings: 0,
  banner: '',
  bannerSub: '',
  bannerT: 0,
  muted: false,
  finishedAt: null,
  levelStats: [],
  shake: 0,
  now: 0,
};

const held = new Set();
let audioCtx = null;

function cellCenter(cx, cy) {
  return { x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL };
}

function playerCell() {
  return [Math.floor(G.player.x / CELL), Math.floor(G.player.y / CELL)];
}

function isWallAtPx(px, py) {
  const cx = Math.floor(px / CELL);
  const cy = Math.floor(py / CELL);
  if (cx < 0 || cy < 0 || cx >= G.cols || cy >= G.rows) return true;
  return G.walls[cy][cx];
}

function setupLevel(index, seed) {
  const spec = LEVELS[index];
  const rng = makeRng(seed * 7919 + index * 104729 + 13);
  G.levelIndex = index;
  G.cols = spec.cols;
  G.rows = spec.rows;
  G.walls = generateMaze(spec.cols, spec.rows, rng, spec.loops);
  G.startCell = [1, 1];
  const dist = bfsField(G.walls, G.cols, G.rows, 1, 1);

  // The Dawn Gate sits in the reachable cell farthest from where you enter.
  let gateCell = [G.cols - 2, G.rows - 2];
  let gateDist = -1;
  for (const entry of dist.entries()) {
    if (entry[1] > gateDist) {
      const parts = entry[0].split(',');
      gateCell = [Number(parts[0]), Number(parts[1])];
      gateDist = entry[1];
    }
  }
  G.gate = { x: gateCell[0], y: gateCell[1], open: false };

  // Sun-keys hide in dead ends, far from the entrance and far from each other.
  const deadEnds = [];
  for (let y = 1; y < G.rows - 1; y += 1) {
    for (let x = 1; x < G.cols - 1; x += 1) {
      if (G.walls[y][x]) continue;
      if (x === gateCell[0] && y === gateCell[1]) continue;
      const n = floorNeighbours(G.walls, G.cols, G.rows, x, y).length;
      const d = dist.get(x + ',' + y) || 0;
      if (n === 1 && d >= 8) deadEnds.push({ x, y, d });
    }
  }
  deadEnds.sort((a, b) => b.d - a.d);
  const chosen = [];
  for (const cand of deadEnds) {
    if (chosen.length >= 3) break;
    let farEnough = true;
    for (const other of chosen) {
      if (Math.abs(other.x - cand.x) + Math.abs(other.y - cand.y) < 7) farEnough = false;
    }
    if (farEnough) chosen.push(cand);
  }
  let fillGuard = 0;
  while (chosen.length < 3 && fillGuard < deadEnds.length) {
    const cand = deadEnds[fillGuard];
    fillGuard += 1;
    if (!chosen.includes(cand)) chosen.push(cand);
  }
  G.keys = chosen.map((c) => ({ x: c.x, y: c.y, taken: false, spin: rng() * 6.28 }));
  G.keysHeld = 0;

  // Glow-moths drift in open corridors away from the start.
  const mothSpots = [];
  for (let y = 1; y < G.rows - 1; y += 1) {
    for (let x = 1; x < G.cols - 1; x += 1) {
      if (G.walls[y][x]) continue;
      const d = dist.get(x + ',' + y) || 0;
      if (d >= 5 && !(x === gateCell[0] && y === gateCell[1])) mothSpots.push([x, y]);
    }
  }
  G.moths = [];
  for (let i = 0; i < spec.moths && mothSpots.length > 0; i += 1) {
    const idx = Math.floor(rng() * mothSpots.length);
    const spot = mothSpots.splice(idx, 1)[0];
    G.moths.push({
      x: spot[0], y: spot[1], taken: false,
      phase: rng() * 6.28, drift: 0.6 + rng() * 0.9,
    });
  }
  G.mothsTotal += G.moths.length;

  // Thorn-wisps patrol the deeper corridors.
  G.wisps = [];
  const wispSpots = mothSpots.filter((s) => (dist.get(s[0] + ',' + s[1]) || 0) >= 12);
  for (let i = 0; i < spec.wisps && wispSpots.length > 0; i += 1) {
    const idx = Math.floor(rng() * wispSpots.length);
    const spot = wispSpots.splice(idx, 1)[0];
    const c = cellCenter(spot[0], spot[1]);
    G.wisps.push({
      x: c.x, y: c.y, cellX: spot[0], cellY: spot[1],
      target: null, speed: 52 + index * 10 + rng() * 14, phase: rng() * 6.28,
    });
  }

  const start = cellCenter(1, 1);
  G.player.x = start.x;
  G.player.y = start.y;
  G.player.vx = 0;
  G.player.vy = 0;
  G.player.invuln = 0;
  G.player.flash = 0;
  G.explored = new Set();
  G.trail = [];
  G.particles = [];
  G.path = null;
  G.pathTarget = null;
  G.stamina = 1;
  G.levelTime = 0;
  G.banner = '';
  G.bannerT = 0;
  G.fireflies = [];
  for (let i = 0; i < 46; i += 1) {
    G.fireflies.push({
      x: rng() * G.cols * CELL,
      y: rng() * G.rows * CELL,
      phase: rng() * 6.28,
      speed: 0.25 + rng() * 0.6,
    });
  }
  markExplored();
  snapCamera();
}

function newRun(seed) {
  G.seed = seed;
  G.time = 0;
  G.steps = 0;
  G.distance = 0;
  G.mothsCaught = 0;
  G.mothsTotal = 0;
  G.score = 0;
  G.stings = 0;
  G.finishedAt = null;
  G.levelStats = [];
  setupLevel(0, seed);
}

function markExplored() {
  const pc = playerCell();
  const radius = 2.7;
  for (let y = pc[1] - 3; y <= pc[1] + 3; y += 1) {
    for (let x = pc[0] - 3; x <= pc[0] + 3; x += 1) {
      if (x < 0 || y < 0 || x >= G.cols || y >= G.rows) continue;
      const dx = x - pc[0];
      const dy = y - pc[1];
      if (dx * dx + dy * dy <= radius * radius) G.explored.add(x + ',' + y);
    }
  }
}

function exploredFraction() {
  let floor = 0;
  let seen = 0;
  for (let y = 0; y < G.rows; y += 1) {
    for (let x = 0; x < G.cols; x += 1) {
      if (!G.walls[y][x]) {
        floor += 1;
        if (G.explored.has(x + ',' + y)) seen += 1;
      }
    }
  }
  return floor === 0 ? 0 : seen / floor;
}

function cameraAxis(playerPos, worldSize, viewSize) {
  // When a hollow is smaller than the viewport, centre it instead of
  // leaving a dark band along one edge.
  if (worldSize <= viewSize) return (worldSize - viewSize) / 2;
  return clamp(playerPos - viewSize / 2, 0, worldSize - viewSize);
}

function snapCamera() {
  G.camera.x = cameraAxis(G.player.x, G.cols * CELL, VIEW_W);
  G.camera.y = cameraAxis(G.player.y, G.rows * CELL, VIEW_H);
}

/* ---------------- sound (synthesised, no assets) ---------------- */

function ensureAudio() {
  if (audioCtx || G.muted) return;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  } catch (err) {
    audioCtx = null;
  }
}

function tone(freq, dur, type, gain, slideTo, delay) {
  if (!audioCtx || G.muted) return;
  const t0 = audioCtx.currentTime + (delay || 0);
  const osc = audioCtx.createOscillator();
  const amp = audioCtx.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  amp.gain.setValueAtTime(gain || 0.08, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp);
  amp.connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const Sfx = {
  step() { tone(140 + Math.random() * 40, 0.05, 'triangle', 0.012); },
  moth() {
    tone(1320, 0.16, 'sine', 0.05, 1980);
    tone(1980, 0.22, 'sine', 0.035, 2640, 0.07);
  },
  key() {
    tone(880, 0.18, 'triangle', 0.09);
    tone(1174, 0.22, 'triangle', 0.09, null, 0.09);
    tone(1568, 0.34, 'triangle', 0.1, null, 0.18);
  },
  gate() {
    tone(392, 0.7, 'sawtooth', 0.035, 784);
    tone(587, 0.7, 'triangle', 0.07, 1174, 0.12);
    tone(880, 0.9, 'sine', 0.08, 1760, 0.24);
  },
  sting() { tone(720, 0.28, 'square', 0.05, 180); },
  locked() { tone(196, 0.2, 'triangle', 0.07); tone(185, 0.26, 'triangle', 0.07, null, 0.14); },
  win() {
    const notes = [523, 659, 784, 1046, 784, 1046, 1318];
    notes.forEach((n, i) => tone(n, 0.42, 'triangle', 0.09, null, i * 0.14));
  },
  level() {
    const notes = [659, 880, 1046];
    notes.forEach((n, i) => tone(n, 0.34, 'triangle', 0.08, null, i * 0.12));
  },
};

/* ---------------- effects ---------------- */

function burst(px, py, colour, count, speed) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const v = (0.3 + Math.random() * 0.7) * (speed || 90);
    G.particles.push({
      x: px, y: py,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v - 26,
      life: 0.55 + Math.random() * 0.6,
      age: 0,
      colour,
      size: 1.6 + Math.random() * 2.6,
    });
  }
}

function showBanner(text, sub, seconds) {
  G.banner = text;
  G.bannerSub = sub || '';
  G.bannerT = seconds || 2.6;
}

/* ---------------- movement & rules ---------------- */

const PLAYER_R = 13;

function collides(px, py) {
  const corners = [
    [px - PLAYER_R, py - PLAYER_R],
    [px + PLAYER_R, py - PLAYER_R],
    [px - PLAYER_R, py + PLAYER_R],
    [px + PLAYER_R, py + PLAYER_R],
    [px, py - PLAYER_R],
    [px, py + PLAYER_R],
    [px - PLAYER_R, py],
    [px + PLAYER_R, py],
  ];
  for (const c of corners) {
    if (isWallAtPx(c[0], c[1])) return true;
  }
  return false;
}

function movePlayer(dx, dy, dt) {
  const beforeX = G.player.x;
  const beforeY = G.player.y;
  const nx = G.player.x + dx * dt;
  if (!collides(nx, G.player.y)) G.player.x = nx;
  const ny = G.player.y + dy * dt;
  if (!collides(G.player.x, ny)) G.player.y = ny;
  const moved = Math.hypot(G.player.x - beforeX, G.player.y - beforeY);
  if (moved > 0) {
    G.distance += moved;
    const newSteps = Math.floor(G.distance / (CELL * 0.62));
    if (newSteps > G.steps) {
      G.steps = newSteps;
      if (G.steps % 2 === 0) Sfx.step();
    }
    G.player.bob += moved * 0.09;
    if (dx !== 0) G.player.face = dx > 0 ? 1 : -1;
    const last = G.trail[G.trail.length - 1];
    if (!last || Math.hypot(G.player.x - last.x, G.player.y - last.y) > 26) {
      G.trail.push({ x: G.player.x, y: G.player.y });
      if (G.trail.length > 220) G.trail.shift();
    }
  }
  return moved;
}

function setClickPath(tx, ty) {
  const pc = playerCell();
  let goal = [tx, ty];
  if (G.walls[ty][tx]) {
    // Clicking a hedge: walk to the nearest open cell beside it instead.
    let best = null;
    let bestD = 1e9;
    for (let y = ty - 1; y <= ty + 1; y += 1) {
      for (let x = tx - 1; x <= tx + 1; x += 1) {
        if (x < 0 || y < 0 || x >= G.cols || y >= G.rows || G.walls[y][x]) continue;
        const d = Math.abs(x - pc[0]) + Math.abs(y - pc[1]);
        if (d < bestD) {
          bestD = d;
          best = [x, y];
        }
      }
    }
    if (!best) return false;
    goal = best;
  }
  const path = bfsPath(G.walls, G.cols, G.rows, pc[0], pc[1], goal[0], goal[1]);
  if (!path || path.length < 2) return false;
  G.path = path.slice(1).map((c) => cellCenter(c[0], c[1]));
  G.pathTarget = goal;
  return true;
}

function collectKey(key) {
  key.taken = true;
  G.keysHeld += 1;
  G.score += 300;
  const c = cellCenter(key.x, key.y);
  burst(c.x, c.y, '#ffd166', 30, 130);
  Sfx.key();
  if (G.keysHeld >= 3) {
    G.gate.open = true;
    const g = cellCenter(G.gate.x, G.gate.y);
    burst(g.x, g.y, '#ff9de2', 46, 160);
    showBanner('The Dawn Gate is unsealed!', 'Follow the beacon and walk into the light.', 3.4);
    Sfx.gate();
  } else {
    showBanner('Sun-key ' + G.keysHeld + ' of 3', 'The gate seal weakens. ' + (3 - G.keysHeld) + ' to go.', 2.4);
  }
}

function finishLevel() {
  G.levelStats.push({
    level: G.levelIndex + 1,
    time: G.levelTime,
    steps: G.steps,
    moths: G.mothsCaught,
  });
  G.score += 500 + Math.max(0, 600 - Math.floor(G.levelTime) * 2);
  if (G.levelIndex >= LEVELS.length - 1) {
    G.mode = 'victory';
    G.finishedAt = G.time;
    Sfx.win();
    burst(G.player.x, G.player.y, '#ffd166', 70, 200);
    burst(G.player.x, G.player.y, '#8ef6e4', 50, 150);
  } else {
    G.mode = 'levelclear';
    Sfx.level();
  }
}

function updateWisps(dt) {
  for (const wisp of G.wisps) {
    if (!wisp.target) {
      const options = floorNeighbours(G.walls, G.cols, G.rows, wisp.cellX, wisp.cellY);
      if (options.length === 0) continue;
      const pick = options[Math.floor(Math.random() * options.length)];
      wisp.target = cellCenter(pick[0], pick[1]);
      wisp.nextCell = pick;
    }
    const dx = wisp.target.x - wisp.x;
    const dy = wisp.target.y - wisp.y;
    const d = Math.hypot(dx, dy);
    const step = wisp.speed * dt;
    if (d <= step) {
      wisp.x = wisp.target.x;
      wisp.y = wisp.target.y;
      wisp.cellX = wisp.nextCell[0];
      wisp.cellY = wisp.nextCell[1];
      wisp.target = null;
    } else {
      wisp.x += (dx / d) * step;
      wisp.y += (dy / d) * step;
    }
    if (G.mode === 'playing' && G.player.invuln <= 0) {
      const pd = Math.hypot(G.player.x - wisp.x, G.player.y - wisp.y);
      if (pd < PLAYER_R + 13) {
        G.time += 5;
        G.levelTime += 5;
        G.stings += 1;
        G.score = Math.max(0, G.score - 75);
        G.player.invuln = 1.6;
        G.player.flash = 0.45;
        G.shake = 7;
        const push = 54;
        const ux = pd > 0 ? (G.player.x - wisp.x) / pd : 1;
        const uy = pd > 0 ? (G.player.y - wisp.y) / pd : 0;
        if (!collides(G.player.x + ux * push, G.player.y)) G.player.x += ux * push;
        if (!collides(G.player.x, G.player.y + uy * push)) G.player.y += uy * push;
        burst(G.player.x, G.player.y, '#c77dff', 22, 120);
        showBanner('Thorn-wisp sting!  +5s', 'Shake it off — the lantern still burns.', 1.8);
        Sfx.sting();
      }
    }
  }
}

let lockedHintCooldown = 0;

function update(dt) {
  G.now += dt;
  if (G.bannerT > 0) G.bannerT -= dt;
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 22);
  if (G.player.invuln > 0) G.player.invuln -= dt;
  if (G.player.flash > 0) G.player.flash -= dt;
  if (lockedHintCooldown > 0) lockedHintCooldown -= dt;

  for (const p of G.particles) {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 60 * dt;
    p.vx *= 0.96;
  }
  G.particles = G.particles.filter((p) => p.age < p.life);

  if (G.mode !== 'playing' || G.staged) {
    // Staged screenshot scenes hold the run still (no timer, no walking
    // the click-path) while particles and wisps keep the frame alive.
    updateWisps(dt * 0.4);
    return;
  }

  G.time += dt;
  G.levelTime += dt;

  let dx = 0;
  let dy = 0;
  if (held.has('left')) dx -= 1;
  if (held.has('right')) dx += 1;
  if (held.has('up')) dy -= 1;
  if (held.has('down')) dy += 1;

  const sprinting = (held.has('sprint')) && G.stamina > 0.02 && (dx !== 0 || dy !== 0 || G.path);
  if (sprinting) {
    G.stamina = Math.max(0, G.stamina - dt * 0.34);
  } else {
    G.stamina = Math.min(1, G.stamina + dt * 0.2);
  }
  const speed = sprinting ? 252 : 168;

  if (dx !== 0 || dy !== 0) {
    G.path = null;
    G.pathTarget = null;
    const len = Math.hypot(dx, dy);
    movePlayer((dx / len) * speed, (dy / len) * speed, dt);
  } else if (G.path && G.path.length > 0) {
    const target = G.path[0];
    const tx = target.x - G.player.x;
    const ty = target.y - G.player.y;
    const d = Math.hypot(tx, ty);
    if (d < 5) {
      G.path.shift();
      if (G.path.length === 0) G.pathTarget = null;
    } else {
      movePlayer((tx / d) * speed, (ty / d) * speed, dt);
    }
  }

  markExplored();

  for (const key of G.keys) {
    if (key.taken) continue;
    const c = cellCenter(key.x, key.y);
    if (Math.hypot(G.player.x - c.x, G.player.y - c.y) < 30) collectKey(key);
  }
  for (const moth of G.moths) {
    if (moth.taken) continue;
    const c = mothPos(moth);
    if (Math.hypot(G.player.x - c.x, G.player.y - c.y) < 28) {
      moth.taken = true;
      G.mothsCaught += 1;
      G.score += 60;
      burst(c.x, c.y, '#8ef6e4', 16, 80);
      Sfx.moth();
    }
  }

  const gateC = cellCenter(G.gate.x, G.gate.y);
  const gateD = Math.hypot(G.player.x - gateC.x, G.player.y - gateC.y);
  if (gateD < 30) {
    if (G.gate.open) {
      finishLevel();
    } else if (lockedHintCooldown <= 0) {
      lockedHintCooldown = 3;
      showBanner('Sealed by moonlight', 'Bring all 3 sun-keys to open the Dawn Gate.', 2.2);
      Sfx.locked();
    }
  }

  updateWisps(dt);

  // Camera glides after the lantern.
  const tx = cameraAxis(G.player.x, G.cols * CELL, VIEW_W);
  const ty = cameraAxis(G.player.y, G.rows * CELL, VIEW_H);
  G.camera.x += (tx - G.camera.x) * Math.min(1, dt * 6);
  G.camera.y += (ty - G.camera.y) * Math.min(1, dt * 6);
}

function mothPos(moth) {
  const c = cellCenter(moth.x, moth.y);
  return {
    x: c.x + Math.sin(G.now * moth.drift + moth.phase) * 11,
    y: c.y + Math.cos(G.now * moth.drift * 1.3 + moth.phase) * 8,
  };
}

/* ---------------- drawing the hollow ---------------- */

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawFloorCell(cx, cy, sx, sy) {
  const checker = (cx + cy) % 2 === 0;
  ctx.fillStyle = checker ? '#123c46' : '#0e323d';
  ctx.fillRect(sx, sy, CELL, CELL);
  const h = hash2(cx * 3, cy * 5);
  ctx.fillStyle = 'rgba(142, 246, 228, 0.07)';
  ctx.beginPath();
  ctx.arc(sx + 8 + h * 30, sy + 9 + hash2(cy, cx) * 28, 2.1, 0, 6.29);
  ctx.fill();
  if (h > 0.72) {
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.10)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(sx + CELL / 2, sy + CELL / 2, 9 + h * 7, 0, 6.29);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(4, 20, 28, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(sx + 0.5, sy + 0.5, CELL - 1, CELL - 1);
}

function drawWallCell(cx, cy, sx, sy) {
  const h = hash2(cx, cy);
  const grad = ctx.createLinearGradient(sx, sy, sx, sy + CELL);
  if (h > 0.55) {
    grad.addColorStop(0, '#2c6e57');
    grad.addColorStop(0.55, '#1d5240');
    grad.addColorStop(1, '#123a2d');
  } else {
    grad.addColorStop(0, '#3d5a6b');
    grad.addColorStop(0.55, '#2b4353');
    grad.addColorStop(1, '#1a2e3c');
  }
  ctx.fillStyle = grad;
  roundRect(sx + 1, sy + 1, CELL - 2, CELL - 2, 9);
  ctx.fill();
  // Moonlit top edge.
  ctx.fillStyle = h > 0.55 ? 'rgba(168, 255, 206, 0.35)' : 'rgba(190, 230, 255, 0.32)';
  roundRect(sx + 4, sy + 2, CELL - 8, 5, 3);
  ctx.fill();
  // Speckles: leaves on hedges, chips on stone.
  for (let i = 0; i < 4; i += 1) {
    const px = sx + 6 + hash2(cx * 7 + i, cy * 3) * (CELL - 12);
    const py = sy + 9 + hash2(cx * 3, cy * 7 + i) * (CELL - 16);
    ctx.fillStyle = h > 0.55 ? 'rgba(120, 230, 160, 0.28)' : 'rgba(210, 235, 255, 0.16)';
    ctx.beginPath();
    ctx.arc(px, py, 2 + hash2(i, cx + cy) * 2.4, 0, 6.29);
    ctx.fill();
  }
  if (h > 0.86) {
    // A tiny night flower on some hedges.
    const fx = sx + 12 + h * 20;
    const fy = sy + 14 + hash2(cy, cx * 9) * 16;
    ctx.fillStyle = '#ff9de2';
    for (let p = 0; p < 5; p += 1) {
      const a = (p / 5) * 6.29;
      ctx.beginPath();
      ctx.arc(fx + Math.cos(a) * 3.4, fy + Math.sin(a) * 3.4, 2.4, 0, 6.29);
      ctx.fill();
    }
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(fx, fy, 1.9, 0, 6.29);
    ctx.fill();
  }
}

function drawKeyIcon(x, y, scale, spin) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.rotate(Math.sin(spin) * 0.35);
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
  glow.addColorStop(0, 'rgba(255, 209, 102, 0.55)');
  glow.addColorStop(1, 'rgba(255, 209, 102, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 4.4;
  ctx.beginPath();
  ctx.arc(-6, -6, 8, 0, 6.29);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-1, -1);
  ctx.lineTo(13, 13);
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(8, 8);
  ctx.lineTo(14, 3);
  ctx.moveTo(12, 12);
  ctx.lineTo(18, 7);
  ctx.stroke();
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.arc(-9, -9, 2.4, 0, 6.29);
  ctx.fill();
  ctx.restore();
}

function drawMoth(x, y, phase) {
  const flap = Math.sin(G.now * 14 + phase) * 0.55;
  const glow = ctx.createRadialGradient(x, y, 1, x, y, 22);
  glow.addColorStop(0, 'rgba(142, 246, 228, 0.5)');
  glow.addColorStop(1, 'rgba(142, 246, 228, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, 22, 0, 6.29);
  ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(190, 255, 240, 0.9)';
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.rotate(side * (0.5 + flap * 0.5));
    ctx.beginPath();
    ctx.ellipse(side * 7, -2, 8, 4.4, side * 0.5, 0, 6.29);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#eafff8';
  ctx.beginPath();
  ctx.ellipse(0, 0, 3, 6, 0, 0, 6.29);
  ctx.fill();
  ctx.restore();
}

function drawWisp(wisp, sx, sy) {
  const pulse = 1 + Math.sin(G.now * 5 + wisp.phase) * 0.1;
  const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, 34);
  glow.addColorStop(0, 'rgba(199, 125, 255, 0.55)');
  glow.addColorStop(1, 'rgba(199, 125, 255, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sx, sy, 34, 0, 6.29);
  ctx.fill();
  ctx.save();
  ctx.translate(sx, sy + Math.sin(G.now * 3.4 + wisp.phase) * 3);
  ctx.scale(pulse, pulse);
  // Thorn spikes.
  ctx.strokeStyle = '#9d4edd';
  ctx.lineWidth = 3;
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * 6.29 + G.now * 0.9;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9);
    ctx.lineTo(Math.cos(a) * 17, Math.sin(a) * 17);
    ctx.stroke();
  }
  const body = ctx.createRadialGradient(-4, -5, 2, 0, 0, 15);
  body.addColorStop(0, '#e0aaff');
  body.addColorStop(1, '#7b2cbf');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, 13, 0, 6.29);
  ctx.fill();
  // Grumpy eyes.
  ctx.fillStyle = '#2a0a45';
  ctx.beginPath();
  ctx.arc(-4.4, -2, 2.1, 0, 6.29);
  ctx.arc(4.4, -2, 2.1, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = '#2a0a45';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 7.5, 4, 3.5, 5.9);
  ctx.stroke();
  ctx.restore();
}

function drawGate(sx, sy) {
  const cx = sx + CELL / 2;
  const cy = sy + CELL / 2;
  const open = G.gate.open;
  // Beacon pillar so the exit reads from down the corridor.
  const beam = ctx.createLinearGradient(cx, cy - 190, cx, cy);
  beam.addColorStop(0, 'rgba(255, 157, 226, 0)');
  beam.addColorStop(1, open ? 'rgba(255, 209, 102, 0.4)' : 'rgba(255, 157, 226, 0.32)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(cx - 15, cy);
  ctx.lineTo(cx - 5, cy - 190);
  ctx.lineTo(cx + 5, cy - 190);
  ctx.lineTo(cx + 15, cy);
  ctx.closePath();
  ctx.fill();

  const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 62);
  glow.addColorStop(0, open ? 'rgba(255, 209, 102, 0.65)' : 'rgba(255, 157, 226, 0.5)');
  glow.addColorStop(1, 'rgba(255, 157, 226, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, 6.29);
  ctx.fill();

  // Stone arch.
  ctx.strokeStyle = '#8fa8b8';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx, cy + 8, 21, Math.PI, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 21, cy + 8);
  ctx.lineTo(cx - 21, cy + 22);
  ctx.moveTo(cx + 21, cy + 8);
  ctx.lineTo(cx + 21, cy + 22);
  ctx.stroke();

  // Portal swirl.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy + 4, 17, 0, 6.29);
  ctx.clip();
  const portal = ctx.createRadialGradient(cx, cy, 1, cx, cy, 19);
  if (open) {
    portal.addColorStop(0, '#fff7d6');
    portal.addColorStop(0.55, '#ffd166');
    portal.addColorStop(1, '#ff8fab');
  } else {
    portal.addColorStop(0, '#5a189a');
    portal.addColorStop(0.6, '#3c096c');
    portal.addColorStop(1, '#10002b');
  }
  ctx.fillStyle = portal;
  ctx.fillRect(cx - 19, cy - 15, 38, 40);
  ctx.strokeStyle = open ? 'rgba(255,255,255,0.75)' : 'rgba(224,170,255,0.6)';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(cx, cy + 4, 5 + i * 5, G.now * 2.2 + i * 2.1, G.now * 2.2 + i * 2.1 + 3.6);
    ctx.stroke();
  }
  ctx.restore();

  if (!open) {
    // Three seal pips showing key progress on the gate itself.
    for (let i = 0; i < 3; i += 1) {
      const px = cx - 14 + i * 14;
      ctx.fillStyle = i < G.keysHeld ? '#ffd166' : 'rgba(20, 10, 40, 0.85)';
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, cy - 24, 5, 0, 6.29);
      ctx.fill();
      ctx.stroke();
    }
    // Chain across the portal.
    ctx.strokeStyle = 'rgba(200, 215, 230, 0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 19, cy - 4);
    ctx.quadraticCurveTo(cx, cy + 8, cx + 19, cy - 4);
    ctx.stroke();
  }

  ctx.font = 'bold 13px Georgia, serif';
  ctx.textAlign = 'center';
  const label = open ? 'DAWN GATE — OPEN' : 'DAWN GATE · ' + G.keysHeld + '/3 KEYS';
  const w = ctx.measureText(label).width + 16;
  ctx.fillStyle = 'rgba(4, 18, 26, 0.82)';
  roundRect(cx - w / 2, cy - 52, w, 20, 9);
  ctx.fill();
  ctx.strokeStyle = open ? '#ffd166' : '#ff9de2';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = open ? '#ffe9a8' : '#ffd6f2';
  ctx.fillText(label, cx, cy - 38);
}

function drawPlayer(sx, sy) {
  const p = G.player;
  const bobY = Math.sin(p.bob) * 2.2;
  const blink = p.invuln > 0 && Math.floor(G.now * 12) % 2 === 0;
  ctx.save();
  ctx.translate(sx, sy + bobY);
  if (blink) ctx.globalAlpha = 0.45;
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, 17 - bobY, 13, 4.5, 0, 0, 6.29);
  ctx.fill();
  // Cloak.
  const cloak = ctx.createLinearGradient(0, -16, 0, 18);
  cloak.addColorStop(0, '#e4572e');
  cloak.addColorStop(1, '#9c2b12');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.quadraticCurveTo(14, -8, 12, 15);
  ctx.quadraticCurveTo(6, 19, 0, 16);
  ctx.quadraticCurveTo(-6, 19, -12, 15);
  ctx.quadraticCurveTo(-14, -8, 0, -17);
  ctx.fill();
  // Hood opening and face.
  ctx.fillStyle = '#5c1a08';
  ctx.beginPath();
  ctx.arc(0, -8, 8.6, 0, 6.29);
  ctx.fill();
  ctx.fillStyle = '#ffd9b3';
  ctx.beginPath();
  ctx.arc(p.face * 1.6, -7, 6.4, 0, 6.29);
  ctx.fill();
  ctx.fillStyle = '#33231a';
  ctx.beginPath();
  ctx.arc(p.face * 3.4 - 2.4, -8, 1.25, 0, 6.29);
  ctx.arc(p.face * 3.4 + 2.4, -8, 1.25, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = '#a85b3a';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(p.face * 3.4, -4.6, 2.2, 0.3, 2.8);
  ctx.stroke();
  // Scarf.
  ctx.fillStyle = '#ffd166';
  roundRect(-7, -1.5, 14, 4.6, 2.3);
  ctx.fill();
  // Lantern on a stick, held toward facing.
  const lx = p.face * 17;
  const ly = 4 + Math.sin(p.bob * 0.8) * 1.6;
  ctx.strokeStyle = '#6b4423';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(p.face * 6, 2);
  ctx.lineTo(lx, ly - 8);
  ctx.stroke();
  const lampGlow = ctx.createRadialGradient(lx, ly, 1, lx, ly, 26);
  lampGlow.addColorStop(0, 'rgba(255, 214, 120, 0.85)');
  lampGlow.addColorStop(1, 'rgba(255, 180, 80, 0)');
  ctx.fillStyle = lampGlow;
  ctx.beginPath();
  ctx.arc(lx, ly, 26, 0, 6.29);
  ctx.fill();
  ctx.fillStyle = '#3a2a18';
  roundRect(lx - 5, ly - 8, 10, 15, 2.5);
  ctx.fill();
  ctx.fillStyle = '#ffdf8e';
  roundRect(lx - 3.2, ly - 5.5, 6.4, 10, 2);
  ctx.fill();
  ctx.fillStyle = '#fff6d8';
  ctx.beginPath();
  ctx.ellipse(lx, ly - 0.5, 2, 3.6, 0, 0, 6.29);
  ctx.fill();
  if (p.flash > 0) {
    ctx.globalAlpha = Math.min(0.55, p.flash);
    ctx.fillStyle = '#c77dff';
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, 6.29);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawWorld() {
  const shakeX = G.shake > 0 ? (Math.random() - 0.5) * G.shake : 0;
  const shakeY = G.shake > 0 ? (Math.random() - 0.5) * G.shake : 0;
  const camX = G.camera.x + shakeX;
  const camY = G.camera.y + shakeY;

  const bg = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  bg.addColorStop(0, '#0a2e3a');
  bg.addColorStop(1, '#061e29');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, VIEW_W, VIEW_H);
  ctx.clip();

  const x0 = Math.max(0, Math.floor(camX / CELL));
  const y0 = Math.max(0, Math.floor(camY / CELL));
  const x1 = Math.min(G.cols - 1, Math.floor((camX + VIEW_W) / CELL));
  const y1 = Math.min(G.rows - 1, Math.floor((camY + VIEW_H) / CELL));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const sx = x * CELL - camX;
      const sy = y * CELL - camY;
      if (G.walls[y][x]) drawWallCell(x, y, sx, sy);
      else drawFloorCell(x, y, sx, sy);
    }
  }

  // Breadcrumb trail of lantern sparks where you have walked.
  for (let i = 0; i < G.trail.length; i += 1) {
    const t = G.trail[i];
    const age = i / Math.max(1, G.trail.length);
    ctx.fillStyle = 'rgba(255, 209, 102,' + (0.08 + age * 0.3).toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(t.x - camX, t.y - camY, 2.2, 0, 6.29);
    ctx.fill();
  }

  // Click-to-move dotted path.
  if (G.path && G.path.length > 0) {
    ctx.fillStyle = 'rgba(142, 246, 228, 0.85)';
    let px = G.player.x;
    let py = G.player.y;
    for (const node of G.path) {
      const d = Math.hypot(node.x - px, node.y - py);
      const dots = Math.max(1, Math.floor(d / 15));
      for (let i = 1; i <= dots; i += 1) {
        const t = i / (dots + 0.5);
        ctx.beginPath();
        ctx.arc(px + (node.x - px) * t - camX, py + (node.y - py) * t - camY, 2.6, 0, 6.29);
        ctx.fill();
      }
      px = node.x;
      py = node.y;
    }
    if (G.pathTarget) {
      const tc = cellCenter(G.pathTarget[0], G.pathTarget[1]);
      ctx.strokeStyle = '#8ef6e4';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(tc.x - camX, tc.y - camY, 11 + Math.sin(G.now * 6) * 2, 0, 6.29);
      ctx.stroke();
    }
  }

  drawGate(G.gate.x * CELL - camX, G.gate.y * CELL - camY);

  for (const key of G.keys) {
    if (key.taken) continue;
    const c = cellCenter(key.x, key.y);
    drawKeyIcon(c.x - camX, c.y - camY + Math.sin(G.now * 2.6 + key.spin) * 3.5, 1, G.now * 1.8 + key.spin);
  }
  for (const moth of G.moths) {
    if (moth.taken) continue;
    const c = mothPos(moth);
    drawMoth(c.x - camX, c.y - camY, moth.phase);
  }
  for (const wisp of G.wisps) drawWisp(wisp, wisp.x - camX, wisp.y - camY);

  // Fireflies.
  for (const f of G.fireflies) {
    const fx = f.x + Math.sin(G.now * f.speed + f.phase) * 22 - camX;
    const fy = f.y + Math.cos(G.now * f.speed * 1.4 + f.phase) * 16 - camY;
    if (fx < -10 || fy < -10 || fx > VIEW_W + 10 || fy > VIEW_H + 10) continue;
    const tw = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(G.now * 2.4 + f.phase * 3));
    ctx.fillStyle = 'rgba(255, 240, 170,' + tw.toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(fx, fy, 1.9, 0, 6.29);
    ctx.fill();
  }

  drawPlayer(G.player.x - camX, G.player.y - camY);

  for (const p of G.particles) {
    const a = 1 - p.age / p.life;
    ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = p.colour;
    ctx.beginPath();
    ctx.arc(p.x - camX, p.y - camY, p.size, 0, 6.29);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Lantern light: warm pool around the bearer, edges fall to moonlight.
  const lx = G.player.x - camX;
  const ly = G.player.y - camY;
  const light = ctx.createRadialGradient(lx, ly, 60, lx, ly, 460);
  light.addColorStop(0, 'rgba(255, 196, 96, 0.16)');
  light.addColorStop(0.45, 'rgba(255, 196, 96, 0.04)');
  light.addColorStop(1, 'rgba(2, 10, 24, 0.42)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  drawCompass(camX, camY);
  ctx.restore();

  if (G.bannerT > 0 && G.banner) {
    const a = clamp(G.bannerT / 0.5, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = 'bold 30px Georgia, serif';
    ctx.textAlign = 'center';
    const w = Math.max(ctx.measureText(G.banner).width, 320) + 56;
    ctx.fillStyle = 'rgba(5, 24, 34, 0.88)';
    roundRect(VIEW_W / 2 - w / 2, 34, w, G.bannerSub ? 78 : 56, 14);
    ctx.fill();
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(G.banner, VIEW_W / 2, 72);
    if (G.bannerSub) {
      ctx.font = '16px Georgia, serif';
      ctx.fillStyle = '#bfe9e2';
      ctx.fillText(G.bannerSub, VIEW_W / 2, 97);
    }
    ctx.restore();
  }
}

function compassTarget() {
  if (G.gate.open) return { cell: [G.gate.x, G.gate.y], label: 'DAWN GATE', colour: '#ffd166' };
  let best = null;
  let bestD = 1e18;
  for (const key of G.keys) {
    if (key.taken) continue;
    const c = cellCenter(key.x, key.y);
    const d = Math.hypot(c.x - G.player.x, c.y - G.player.y);
    if (d < bestD) {
      bestD = d;
      best = key;
    }
  }
  if (best) return { cell: [best.x, best.y], label: 'SUN-KEY', colour: '#ffd166' };
  return { cell: [G.gate.x, G.gate.y], label: 'DAWN GATE', colour: '#ff9de2' };
}

function drawCompass(camX, camY) {
  if (G.mode !== 'playing') return;
  const target = compassTarget();
  const c = cellCenter(target.cell[0], target.cell[1]);
  const sx = c.x - camX;
  const sy = c.y - camY;
  if (sx > 40 && sx < VIEW_W - 40 && sy > 40 && sy < VIEW_H - 40) return;
  const angle = Math.atan2(sy - VIEW_H / 2, sx - VIEW_W / 2);
  const ex = clamp(sx, 56, VIEW_W - 56);
  const ey = clamp(sy, 56, VIEW_H - 56);
  ctx.save();
  ctx.translate(ex, ey);
  ctx.fillStyle = 'rgba(5, 24, 34, 0.85)';
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = target.colour;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.rotate(angle);
  ctx.fillStyle = target.colour;
  ctx.beginPath();
  ctx.moveTo(17, 0);
  ctx.lineTo(-6, -8);
  ctx.lineTo(-2, 0);
  ctx.lineTo(-6, 8);
  ctx.closePath();
  ctx.fill();
  ctx.rotate(-angle);
  ctx.font = 'bold 10px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9a8';
  ctx.fillText(target.label, 0, 44);
  ctx.restore();
}

/* ---------------- side panel: map + HUD ---------------- */

function drawPanel() {
  const grad = ctx.createLinearGradient(PANEL_X, 0, PANEL_X + PANEL_W, VIEW_H);
  grad.addColorStop(0, '#0d2f3d');
  grad.addColorStop(1, '#071e2a');
  ctx.fillStyle = grad;
  ctx.fillRect(PANEL_X, 0, PANEL_W, VIEW_H);
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(PANEL_X, 0, 3, VIEW_H);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffe9a8';
  ctx.font = 'bold 31px Georgia, serif';
  ctx.fillText('Lantern Hollow', PANEL_X + 24, 44);
  ctx.font = 'italic 15px Georgia, serif';
  ctx.fillStyle = '#9fd8cf';
  ctx.fillText(LEVELS[G.levelIndex].name + '  ·  Hollow ' + (G.levelIndex + 1) + ' of 3', PANEL_X + 25, 68);

  drawMinimap(PANEL_X + 24, 84, PANEL_W - 48, 252);

  const exploredPct = Math.round(exploredFraction() * 100);
  ctx.font = 'bold 14px Georgia, serif';
  ctx.fillStyle = '#bfe9e2';
  ctx.fillText('MAP INKED IN AS YOU WANDER', PANEL_X + 24, 358);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(exploredPct + '% explored', PANEL_X + PANEL_W - 24, 358);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(PANEL_X + 24, 366, PANEL_W - 48, 8, 4);
  ctx.fill();
  ctx.fillStyle = '#2ec4b6';
  if (exploredPct > 0) {
    roundRect(PANEL_X + 24, 366, Math.max(8, (PANEL_W - 48) * exploredPct / 100), 8, 4);
    ctx.fill();
  }

  // Objective line.
  ctx.font = 'bold 17px Georgia, serif';
  ctx.fillStyle = '#fff3c4';
  const objective = G.gate.open
    ? 'Gate open — walk into the Dawn Gate!'
    : 'Find ' + (3 - G.keysHeld) + ' more sun-key' + (3 - G.keysHeld === 1 ? '' : 's') + ' to unseal the gate';
  ctx.fillText(objective, PANEL_X + 24, 404);

  // HUD stat cards.
  const cards = [
    ['TIME', fmtTime(G.time), '#ffe9a8'],
    ['STEPS', String(G.steps), '#bfe9e2'],
    ['SUN-KEYS', G.keysHeld + ' / 3', '#ffd166'],
    ['GLOW-MOTHS', G.mothsCaught + ' / ' + G.mothsTotal, '#8ef6e4'],
    ['SCORE', String(G.score), '#ffb3d9'],
    ['STINGS', String(G.stings) + '  (+5s each)', '#e0aaff'],
  ];
  const cardW = (PANEL_W - 48 - 12) / 2;
  cards.forEach((card, i) => {
    const cx = PANEL_X + 24 + (i % 2) * (cardW + 12);
    const cy = 420 + Math.floor(i / 2) * 66;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    roundRect(cx, cy, cardW, 56, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(142, 246, 228, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = 'bold 11px Georgia, serif';
    ctx.fillStyle = '#8fb8b0';
    ctx.fillText(card[0], cx + 13, cy + 19);
    ctx.font = 'bold 25px Georgia, serif';
    ctx.fillStyle = card[2];
    ctx.fillText(card[1], cx + 13, cy + 48);
  });

  // Key pips + stamina.
  const pipY = 632;
  ctx.font = 'bold 12px Georgia, serif';
  ctx.fillStyle = '#8fb8b0';
  ctx.fillText('KEYS', PANEL_X + 24, pipY + 4);
  for (let i = 0; i < 3; i += 1) {
    if (i < G.keysHeld) drawKeyIcon(PANEL_X + 86 + i * 42, pipY, 0.72, 0.4);
    else {
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(PANEL_X + 86 + i * 42, pipY, 10, 0, 6.29);
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#8fb8b0';
  ctx.fillText('SPRINT', PANEL_X + 228, pipY + 4);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(PANEL_X + 292, pipY - 6, 84, 10, 5);
  ctx.fill();
  ctx.fillStyle = G.stamina > 0.25 ? '#ffd166' : '#ff8fab';
  if (G.stamina > 0.02) {
    roundRect(PANEL_X + 292, pipY - 6, Math.max(6, 84 * G.stamina), 10, 5);
    ctx.fill();
  }

  ctx.font = '14.5px Georgia, serif';
  ctx.fillStyle = '#cfe8e2';
  const lines = [
    'WASD / arrows — walk      Shift — sprint',
    'Click a corridor — pathfind there',
    'P pause · R restart · M mute',
    'Avoid violet thorn-wisps: +5s a sting',
  ];
  lines.forEach((line, i) => {
    ctx.fillText(line, PANEL_X + 24, 676 + i * 24);
  });
  ctx.font = 'italic 13px Georgia, serif';
  ctx.fillStyle = '#7fa8a0';
  ctx.fillText('Gold key = sun-key · pink arch = Dawn Gate', PANEL_X + 24, 782);
}

function drawMinimap(x, y, w, h) {
  ctx.fillStyle = '#04141d';
  roundRect(x - 4, y - 4, w + 8, h + 8, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  const cw = w / G.cols;
  const ch = h / G.rows;
  for (let cy = 0; cy < G.rows; cy += 1) {
    for (let cx = 0; cx < G.cols; cx += 1) {
      const seen = G.explored.has(cx + ',' + cy);
      if (!seen) continue;
      ctx.fillStyle = G.walls[cy][cx] ? '#1d5240' : '#c9e8dd';
      ctx.fillRect(x + cx * cw + 0.4, y + cy * ch + 0.4, cw - 0.8, ch - 0.8);
    }
  }
  // The gate is always marked: it is the way out you are hunting.
  const gx = x + (G.gate.x + 0.5) * cw;
  const gy = y + (G.gate.y + 0.5) * ch;
  const pulse = 6 + Math.sin(G.now * 4) * 1.6;
  ctx.fillStyle = G.gate.open ? '#ffd166' : '#ff5d8f';
  ctx.beginPath();
  ctx.arc(gx, gy, pulse, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.font = 'bold 11px Georgia, serif';
  ctx.textAlign = 'center';
  const labelX = clamp(gx, x + 40, x + w - 40);
  const labelY = gy - 24 < y + 6 ? gy + 22 : gy - 13;
  ctx.fillStyle = 'rgba(4, 18, 26, 0.85)';
  roundRect(labelX - 38, labelY - 11, 76, 15, 7);
  ctx.fill();
  ctx.fillStyle = '#ffd6f2';
  ctx.fillText('DAWN GATE', labelX, labelY);
  ctx.textAlign = 'left';
  for (const key of G.keys) {
    if (key.taken) continue;
    if (!G.explored.has(key.x + ',' + key.y)) continue;
    ctx.fillStyle = '#ffb703';
    ctx.beginPath();
    ctx.arc(x + (key.x + 0.5) * cw, y + (key.y + 0.5) * ch, 4.4, 0, 6.29);
    ctx.fill();
    ctx.strokeStyle = '#7a4d00';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  for (const wisp of G.wisps) {
    ctx.fillStyle = '#c77dff';
    ctx.beginPath();
    ctx.arc(x + (wisp.x / CELL) * cw, y + (wisp.y / CELL) * ch, 3.6, 0, 6.29);
    ctx.fill();
  }
  // Player marker with a soft halo.
  const px = x + (G.player.x / CELL) * cw;
  const py = y + (G.player.y / CELL) * ch;
  ctx.fillStyle = 'rgba(255, 209, 102, 0.35)';
  ctx.beginPath();
  ctx.arc(px, py, 9, 0, 6.29);
  ctx.fill();
  ctx.fillStyle = '#e4572e';
  ctx.beginPath();
  ctx.arc(px, py, 5, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.8;
  ctx.stroke();
}

/* ---------------- overlays ---------------- */

function overlayCard(title, titleColour) {
  ctx.fillStyle = 'rgba(3, 14, 22, 0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = 'rgba(7, 32, 44, 0.94)';
  roundRect(150, 128, VIEW_W - 300, 544, 22);
  ctx.fill();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = 'bold 52px Georgia, serif';
  ctx.fillStyle = titleColour || '#ffe9a8';
  ctx.fillText(title, VIEW_W / 2, 216);
}

function overlayLine(text, y, size, colour, bold) {
  ctx.font = (bold ? 'bold ' : '') + (size || 19) + 'px Georgia, serif';
  ctx.fillStyle = colour || '#d8efe9';
  ctx.textAlign = 'center';
  ctx.fillText(text, VIEW_W / 2, y);
}

function drawTitle() {
  overlayCard('Lantern Hollow');
  overlayLine('A moonlit maze of hedges, stone and one small lantern.', 256, 19, '#9fd8cf');
  drawKeyIcon(VIEW_W / 2 - 120, 316, 1.15, 0.5);
  drawMoth(VIEW_W / 2, 316, 1.2);
  drawWisp({ phase: 0 }, VIEW_W / 2 + 120, 316);
  ctx.font = 'bold 12px Georgia, serif';
  ctx.fillStyle = '#ffd166';
  ctx.textAlign = 'center';
  ctx.fillText('sun-key', VIEW_W / 2 - 120, 352);
  ctx.fillText('glow-moth', VIEW_W / 2, 352);
  ctx.fillText('thorn-wisp', VIEW_W / 2 + 120, 352);
  const lines = [
    'Each hollow hides 3 sun-keys. Gather them all',
    'to unseal the Dawn Gate, then walk into the light.',
    'Your map inks itself in as you explore.',
    'Glow-moths are worth points. Thorn-wisps sting: +5 seconds.',
    '',
    'WASD / arrows to walk · Shift to sprint',
    'Click any corridor and the lantern finds the way.',
  ];
  lines.forEach((line, i) => overlayLine(line, 398 + i * 30, 19));
  const pulse = 0.75 + 0.25 * Math.sin(G.now * 3.4);
  ctx.globalAlpha = pulse;
  overlayLine('Press Enter or click to begin', 636, 24, '#ffd166', true);
  ctx.globalAlpha = 1;
}

function drawPause() {
  overlayCard('Paused', '#bfe9e2');
  overlayLine('The lantern waits. The hollow holds its breath.', 300, 20, '#9fd8cf');
  overlayLine('Time so far  ' + fmtTime(G.time) + '   ·   Steps  ' + G.steps, 380, 24, '#ffe9a8', true);
  overlayLine('Sun-keys  ' + G.keysHeld + ' / 3   ·   Glow-moths  ' + G.mothsCaught, 424, 22);
  overlayLine('Press P to keep wandering', 540, 22, '#ffd166', true);
  overlayLine('R restarts the whole run', 580, 17, '#8fb8b0');
}

function starRating() {
  const t = G.finishedAt || G.time;
  if (t <= 420 && G.stings <= 2) return 3;
  if (t <= 660 && G.stings <= 6) return 2;
  return 1;
}

function drawVictory() {
  overlayCard('Dawn, at last!', '#ffd166');
  const stars = starRating();
  for (let i = 0; i < 3; i += 1) {
    const sx = VIEW_W / 2 - 74 + i * 74;
    ctx.font = '58px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = i < stars ? '#ffd166' : 'rgba(255,255,255,0.18)';
    ctx.fillText('★', sx, 300);
  }
  const grade = stars === 3 ? 'Lantern-keeper of legend' : stars === 2 ? 'Sure-footed wanderer' : 'Out by lantern-light';
  overlayLine(grade, 344, 22, '#ff9de2', true);
  const rows = [
    ['Total time', fmtTime(G.finishedAt || G.time)],
    ['Steps taken', String(G.steps)],
    ['Glow-moths gathered', G.mothsCaught + ' / ' + G.mothsTotal],
    ['Sun-keys found', '9 / 9'],
    ['Wisp stings', String(G.stings)],
    ['Final score', String(G.score)],
  ];
  rows.forEach((row, i) => {
    const y = 398 + i * 36;
    ctx.font = '19px Georgia, serif';
    ctx.fillStyle = '#9fd8cf';
    ctx.textAlign = 'right';
    ctx.fillText(row[0], VIEW_W / 2 - 18, y);
    ctx.font = 'bold 21px Georgia, serif';
    ctx.fillStyle = '#ffe9a8';
    ctx.textAlign = 'left';
    ctx.fillText(row[1], VIEW_W / 2 + 18, y);
  });
  ctx.textAlign = 'center';
  overlayLine('Press Enter or click to wander again', 640, 22, '#ffd166', true);
}

function drawLevelClear() {
  overlayCard('Hollow cleared!', '#8ef6e4');
  const next = LEVELS[G.levelIndex + 1];
  overlayLine(LEVELS[G.levelIndex].name + ' is behind you.', 300, 21, '#9fd8cf');
  overlayLine('Time  ' + fmtTime(G.time) + '    Steps  ' + G.steps + '    Moths  ' + G.mothsCaught, 380, 25, '#ffe9a8', true);
  overlayLine('Score  ' + G.score, 428, 22);
  overlayLine('Next: ' + next.name + ' — bigger, darker, more wisps.', 510, 20, '#ffb3d9');
  overlayLine('Press Enter or click to go deeper', 596, 23, '#ffd166', true);
}

function draw() {
  drawWorld();
  drawPanel();
  if (G.mode === 'title') drawTitle();
  else if (G.mode === 'paused') drawPause();
  else if (G.mode === 'victory') drawVictory();
  else if (G.mode === 'levelclear') drawLevelClear();
}

/* ---------------- input ---------------- */

const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ShiftLeft: 'sprint', ShiftRight: 'sprint',
};

function startFromOverlay() {
  ensureAudio();
  if (G.mode === 'title') {
    G.mode = 'playing';
    showBanner(LEVELS[0].name, 'Find 3 sun-keys to unseal the Dawn Gate.', 3);
  } else if (G.mode === 'levelclear') {
    setupLevel(G.levelIndex + 1, G.seed);
    G.mode = 'playing';
    showBanner(LEVELS[G.levelIndex].name, 'Find 3 sun-keys to unseal the Dawn Gate.', 3);
  } else if (G.mode === 'victory') {
    newRun((Math.random() * 1e9) | 0);
    G.mode = 'playing';
    showBanner(LEVELS[0].name, 'Find 3 sun-keys to unseal the Dawn Gate.', 3);
  }
}

window.addEventListener('keydown', (event) => {
  const mapped = KEYMAP[event.code];
  if (mapped) {
    held.add(mapped);
    ensureAudio();
    event.preventDefault();
    return;
  }
  if (event.code === 'Enter' || event.code === 'Space') {
    if (G.mode !== 'playing' && G.mode !== 'paused') startFromOverlay();
    event.preventDefault();
  } else if (event.code === 'KeyP' || event.code === 'Escape') {
    if (G.mode === 'playing') G.mode = 'paused';
    else if (G.mode === 'paused') G.mode = 'playing';
  } else if (event.code === 'KeyR') {
    newRun(G.seed);
    G.mode = 'playing';
    showBanner(LEVELS[0].name, 'A fresh lantern, a fresh hollow.', 2.4);
  } else if (event.code === 'KeyM') {
    G.muted = !G.muted;
    if (G.muted && audioCtx) audioCtx.close().then(() => { audioCtx = null; });
    showBanner(G.muted ? 'Sound off' : 'Sound on', '', 1.2);
  }
});

window.addEventListener('keyup', (event) => {
  const mapped = KEYMAP[event.code];
  if (mapped) held.delete(mapped);
});

canvas.addEventListener('pointerdown', (event) => {
  ensureAudio();
  const rect = canvas.getBoundingClientRect();
  const mx = (event.clientX - rect.left) * (1280 / rect.width);
  const my = (event.clientY - rect.top) * (800 / rect.height);
  if (G.mode !== 'playing') {
    if (G.mode !== 'paused') startFromOverlay();
    return;
  }
  if (mx >= VIEW_W) {
    // Clicking the minimap pathfinds to that part of the hollow.
    const mapX = PANEL_X + 24;
    const mapY = 84;
    const mapW = PANEL_W - 48;
    const mapH = 252;
    if (mx >= mapX && mx <= mapX + mapW && my >= mapY && my <= mapY + mapH) {
      const cx = clamp(Math.floor((mx - mapX) / mapW * G.cols), 0, G.cols - 1);
      const cy = clamp(Math.floor((my - mapY) / mapH * G.rows), 0, G.rows - 1);
      setClickPath(cx, cy);
    }
    return;
  }
  const wx = mx + G.camera.x;
  const wy = my + G.camera.y;
  const cx = clamp(Math.floor(wx / CELL), 0, G.cols - 1);
  const cy = clamp(Math.floor(wy / CELL), 0, G.rows - 1);
  setClickPath(cx, cy);
});

/* ---------------- main loop + debug hook ---------------- */

const params = new URLSearchParams(location.search);
const seedParam = Number(params.get('seed'));
newRun(Number.isFinite(seedParam) && seedParam > 0 ? seedParam : ((Math.random() * 1e9) | 0));

let lastStamp = performance.now();
function frame(stamp) {
  const dt = Math.min(0.05, (stamp - lastStamp) / 1000);
  lastStamp = stamp;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.__game = {
  state() {
    return {
      mode: G.mode,
      level: G.levelIndex + 1,
      time: G.time,
      steps: G.steps,
      keysHeld: G.keysHeld,
      mothsCaught: G.mothsCaught,
      score: G.score,
      gateOpen: G.gate.open,
      gate: { x: G.gate.x, y: G.gate.y },
      player: { x: G.player.x, y: G.player.y, cell: playerCell() },
      explored: exploredFraction(),
      pathLength: G.path ? G.path.length : 0,
      keys: G.keys.map((k) => ({ x: k.x, y: k.y, taken: k.taken })),
      walls: G.walls,
      cols: G.cols,
      rows: G.rows,
    };
  },
  start() {
    if (G.mode === 'paused') G.mode = 'playing';
    else if (G.mode !== 'playing') startFromOverlay();
  },
  teleportToCell(cx, cy) {
    const c = cellCenter(cx, cy);
    G.player.x = c.x;
    G.player.y = c.y;
    G.path = null;
    markExplored();
    snapCamera();
  },
  clickCell(cx, cy) {
    return setClickPath(cx, cy);
  },
  collectAllKeys() {
    for (const key of G.keys) {
      if (!key.taken) collectKey(key);
    }
  },
  restart() {
    newRun(G.seed);
    G.mode = 'playing';
  },
  internals: G,
  helpers: { bfsPath, cellCenter, markExplored, snapCamera, collectKey, exploredFraction },
};
