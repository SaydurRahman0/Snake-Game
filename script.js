'use strict';

/* ============================================================
   SNAKE — ARROW BUTTON EDITION
   Pure HTML5 Canvas + Vanilla JavaScript (no libraries).

   The game runs on a fixed 24 × 24 grid. Movement, collisions,
   food placement and scoring are all grid-based; rendering
   interpolates between cells so motion looks smooth.
   ============================================================ */

/* ------------------------------------------------------------
   1. CANVAS INITIALISATION
   The board is 600 × 600 logical pixels (24 cells × 25 px).
   The backing buffer is scaled by devicePixelRatio for crisp
   lines, then we draw in logical pixels everywhere else.
   ------------------------------------------------------------ */

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const COLS = 24;
const ROWS = 24;
const CELL = 25;
const BOARD_W = COLS * CELL;
const BOARD_H = ROWS * CELL;

const DPR = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = Math.round(BOARD_W * DPR);
canvas.height = Math.round(BOARD_H * DPR);
ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

/* ---------- DOM references ---------- */
const scoreEl = document.getElementById('score');
const bestEl = document.getElementById('best');
const pauseBtn = document.getElementById('pauseBtn');
const startOverlay = document.getElementById('startOverlay');
const pauseOverlay = document.getElementById('pauseOverlay');
const gameOverOverlay = document.getElementById('gameOverOverlay');
const gameOverTitle = document.getElementById('gameOverTitle');
const finalScoreEl = document.getElementById('finalScore');
const startBtn = document.getElementById('startBtn');
const restartBtn = document.getElementById('restartBtn');
const resumeBtn = document.getElementById('resumeBtn');
const restartFromPauseBtn = document.getElementById('restartFromPauseBtn');

/* ---------- Tunable gameplay values ---------- */
const BASE_STEP_MS = 130;       // ms per cell at the start
const MIN_STEP_MS = 70;         // fastest allowed speed
const SPEEDUP_PER_FOOD_MS = 3;  // ms shaved off per fruit eaten
const POINTS_PER_FOOD = 10;
const BEST_KEY = 'snake-arrow-best';

/* ------------------------------------------------------------
   2. GAME STATE
   ------------------------------------------------------------ */

const DIRECTIONS = {
  up:    { x: 0, y: -1 },
  down:  { x: 0, y: 1 },
  left:  { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

let snake = [];           // head first: [{x, y}, ... tail]
let prevSnake = [];       // positions before the latest step (for interpolation)
let direction = DIRECTIONS.right;
let directionQueue = [];  // buffered turns so fast key presses are not lost
let food = { x: 6, y: 6 };
let score = 0;
let best = 0;
let state = 'idle';       // 'idle' | 'running' | 'paused' | 'over'
let accumulator = 0;      // leftover milliseconds between frames
let stepInterval = BASE_STEP_MS;
let lastTimestamp = performance.now();

/* ------------------------------------------------------------
   3. SMALL HELPERS
   ------------------------------------------------------------ */

function copyCells(cells) {
  return cells.map((cell) => ({ x: cell.x, y: cell.y }));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(from, to, t) {
  const r = Math.round(lerp(from[0], to[0], t));
  const g = Math.round(lerp(from[1], to[1], t));
  const b = Math.round(lerp(from[2], to[2], t));
  return 'rgb(' + r + ', ' + g + ', ' + b + ')';
}

/* Draw a rounded rectangle into the current path (portable). */
function roundedRectPath(x, y, width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function updateScoreUI() {
  scoreEl.textContent = String(score);
  bestEl.textContent = String(best);
}

function bumpScore() {
  scoreEl.classList.remove('bump');
  void scoreEl.offsetWidth; // force reflow so the animation restarts
  scoreEl.classList.add('bump');
}

/* Show one overlay (or none) and sync the header pause button. */
function setState(next) {
  state = next;
  startOverlay.classList.toggle('hidden', next !== 'idle');
  pauseOverlay.classList.toggle('hidden', next !== 'paused');
  gameOverOverlay.classList.toggle('hidden', next !== 'over');
  pauseBtn.disabled = next === 'idle' || next === 'over';
  pauseBtn.textContent = next === 'paused' ? 'Resume' : 'Pause';
}

/* ------------------------------------------------------------
   4. GAME FLOW — start, restart, pause, game over
   ------------------------------------------------------------ */

/* Place the snake in the middle, heading right. */
function resetSnake() {
  const cx = Math.floor(COLS / 2);
  const cy = Math.floor(ROWS / 2);
  snake = [
    { x: cx, y: cy },
    { x: cx - 1, y: cy },
    { x: cx - 2, y: cy },
  ];
  prevSnake = copyCells(snake);
  direction = DIRECTIONS.right;
  directionQueue = [];
}

/* Pick a random free cell for the food. Returns false on a full board. */
function spawnFood() {
  const occupied = new Set(snake.map((segment) => segment.x + ',' + segment.y));
  const free = [];

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (!occupied.has(x + ',' + y)) free.push({ x, y });
    }
  }

  if (free.length === 0) return false;

  food = free[Math.floor(Math.random() * free.length)];
  return true;
}

function startGame() {
  resetSnake();
  score = 0;
  stepInterval = BASE_STEP_MS;
  accumulator = 0;

  spawnFood();
  updateScoreUI();
  setState('running');
}

function endGame(win) {
  if (state !== 'running') return;

  if (score > best) {
    best = score;
    try {
      localStorage.setItem(BEST_KEY, String(best));
    } catch (error) {
      /* localStorage can be unavailable (private mode) — ignore */
    }
  }

  finalScoreEl.textContent = String(score);
  gameOverTitle.textContent = win ? 'You Win!' : 'Game Over';
  updateScoreUI();
  accumulator = 0;
  setState('over');
}

function togglePause() {
  if (state === 'running') {
    setState('paused');
  } else if (state === 'paused') {
    accumulator = 0; // resume from a clean timing slate
    setState('running');
  }
}

/* ------------------------------------------------------------
   5. SNAKE MOVEMENT + COLLISION DETECTION (one grid step)
   ------------------------------------------------------------ */

function stepSnake() {
  // 5.1 Apply the next buffered turn, if there is one.
  if (directionQueue.length > 0) {
    direction = directionQueue.shift();
  }

  // 5.2 The cell the head is about to enter.
  const head = snake[0];
  const next = { x: head.x + direction.x, y: head.y + direction.y };

  // 5.3 Wall collision — leaving the grid ends the game.
  if (next.x < 0 || next.x >= COLS || next.y < 0 || next.y >= ROWS) {
    endGame(false);
    return;
  }

  // 5.4 Will the head land on the food this step?
  const willEat = next.x === food.x && next.y === food.y;

  // 5.5 Self collision. Moving into the current tail cell is legal
  //     when the tail moves away this step (i.e. we are not growing).
  const bodyLength = willEat ? snake.length : snake.length - 1;
  for (let i = 0; i < bodyLength; i++) {
    if (snake[i].x === next.x && snake[i].y === next.y) {
      endGame(false);
      return;
    }
  }

  // 5.6 Remember the old layout so the renderer can interpolate.
  prevSnake = copyCells(snake);

  // 5.7 Move: grow a new head, drop the tail unless we just ate.
  snake.unshift(next);

  if (willEat) {
    score += POINTS_PER_FOOD;
    stepInterval = Math.max(
      MIN_STEP_MS,
      BASE_STEP_MS - (score / POINTS_PER_FOOD) * SPEEDUP_PER_FOOD_MS
    );
    updateScoreUI();
    bumpScore();

    // 5.8 No free cell left means the board is full — a win.
    if (!spawnFood()) endGame(true);
  } else {
    snake.pop();
  }
}

/* ------------------------------------------------------------
   6. INPUT HANDLING
   ------------------------------------------------------------ */

/* Accept a turn only if it is a legal 90° change.
   Turning back into the neck is rejected, as is repeating
   the same direction. Turns are buffered (max 3) so quick
   key sequences inside one tick are all applied in order. */
function queueDirection(next) {
  if (state !== 'running') return;

  const last = directionQueue.length > 0
    ? directionQueue[directionQueue.length - 1]
    : direction;

  const isReverse = next.x === -last.x && next.y === -last.y;
  const isSame = next.x === last.x && next.y === last.y;
  if (isReverse || isSame) return;

  if (directionQueue.length < 3) directionQueue.push(next);
}

/* 6.1 Keyboard: arrows and WASD. */
const KEY_TO_DIRECTION = {
  arrowup: DIRECTIONS.up,
  arrowdown: DIRECTIONS.down,
  arrowleft: DIRECTIONS.left,
  arrowright: DIRECTIONS.right,
  w: DIRECTIONS.up,
  s: DIRECTIONS.down,
  a: DIRECTIONS.left,
  d: DIRECTIONS.right,
};

document.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  const dir = KEY_TO_DIRECTION[key];

  if (dir) {
    event.preventDefault(); // stop the page from scrolling
    queueDirection(dir);
    return;
  }

  if (event.code === 'Space') {
    event.preventDefault();
    if (state === 'running' || state === 'paused') togglePause();
    return;
  }

  if (key === 'enter' && (state === 'idle' || state === 'over')) {
    event.preventDefault();
    startGame();
  }
});

/* 6.2 On-screen D-pad: same queue as the keyboard. */
document.querySelectorAll('.dpad-btn').forEach((button) => {
  const dir = DIRECTIONS[button.dataset.dir];

  button.addEventListener('pointerdown', (event) => {
    event.preventDefault(); // keep focus off the button (arrows keep working)
    button.classList.add('is-pressed');
    queueDirection(dir);
  });

  ['pointerup', 'pointerleave', 'pointercancel'].forEach((type) => {
    button.addEventListener(type, () => button.classList.remove('is-pressed'));
  });
});

document.querySelector('.dpad').addEventListener('contextmenu', (event) => {
  event.preventDefault();
});

/* 6.3 Buttons in the HUD and overlays. */
startBtn.addEventListener('click', () => startGame());
restartBtn.addEventListener('click', () => startGame());
restartFromPauseBtn.addEventListener('click', () => startGame());
resumeBtn.addEventListener('click', () => togglePause());
pauseBtn.addEventListener('click', () => togglePause());

/* Pause automatically when the tab loses visibility. */
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'running') togglePause();
});

/* ------------------------------------------------------------
   7. RENDERING
   ------------------------------------------------------------ */

/* 7.1 Pre-render the checkerboard grid once into an offscreen
   canvas; every frame just blits it. */
const bgCanvas = document.createElement('canvas');
bgCanvas.width = canvas.width;
bgCanvas.height = canvas.height;
const bgCtx = bgCanvas.getContext('2d');
bgCtx.setTransform(DPR, 0, 0, DPR, 0, 0);

(function paintBackground() {
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      bgCtx.fillStyle = (x + y) % 2 === 0 ? '#0a1828' : '#0c1c30';
      bgCtx.fillRect(x * CELL, y * CELL, CELL, CELL);
    }
  }

  // Thin grid lines reinforce the coordinate system.
  bgCtx.strokeStyle = 'rgba(120, 200, 255, 0.07)';
  bgCtx.lineWidth = 1;
  bgCtx.beginPath();
  for (let x = 1; x < COLS; x++) {
    bgCtx.moveTo(x * CELL + 0.5, 0);
    bgCtx.lineTo(x * CELL + 0.5, BOARD_H);
  }
  for (let y = 1; y < ROWS; y++) {
    bgCtx.moveTo(0, y * CELL + 0.5);
    bgCtx.lineTo(BOARD_W, y * CELL + 0.5);
  }
  bgCtx.stroke();

  // Soft vignette to focus attention on the middle of the board.
  const vignette = bgCtx.createRadialGradient(
    BOARD_W / 2, BOARD_H / 2, BOARD_W * 0.25,
    BOARD_W / 2, BOARD_H / 2, BOARD_W * 0.75
  );
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
  bgCtx.fillStyle = vignette;
  bgCtx.fillRect(0, 0, BOARD_W, BOARD_H);
})();

/* 7.2 Smooth movement: find where segment `index` sits between the
   previous step and the current step for a given alpha (0..1). */
function segmentPosition(index, alpha) {
  const current = snake[index];
  const previous = prevSnake[index] || current;
  return {
    x: lerp(previous.x, current.x, alpha) * CELL,
    y: lerp(previous.y, current.y, alpha) * CELL,
  };
}

/* 7.3 Food: pulsing glossy circle with a leaf. */
function drawFood(time) {
  if (!food) return;

  const cx = food.x * CELL + CELL / 2;
  const cy = food.y * CELL + CELL / 2;
  const pulse = 1 + Math.sin(time / 240) * 0.06;
  const radius = CELL * 0.33 * pulse;

  ctx.save();
  ctx.shadowColor = 'rgba(255, 93, 115, 0.9)';
  ctx.shadowBlur = 16;

  const skin = ctx.createRadialGradient(
    cx - radius * 0.35, cy - radius * 0.4, radius * 0.15,
    cx, cy, radius
  );
  skin.addColorStop(0, '#ffc9a8');
  skin.addColorStop(0.45, '#ff5d73');
  skin.addColorStop(1, '#c01f3f');

  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Leaf so the fruit reads as "food", not just a dot.
  ctx.fillStyle = '#7dff9a';
  ctx.beginPath();
  ctx.ellipse(
    cx + radius * 0.42, cy - radius * 0.92,
    radius * 0.38, radius * 0.17,
    -0.7, 0, Math.PI * 2
  );
  ctx.fill();

  // Glossy highlight.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.beginPath();
  ctx.arc(cx - radius * 0.32, cy - radius * 0.36, radius * 0.18, 0, Math.PI * 2);
  ctx.fill();
}

/* 7.4 Snake: rounded rectangles, tail → head so the head is on top. */
const HEAD_INSET = 0.5;
const BODY_INSET = 1.25;
const BODY_NEAR = [63, 231, 131];  // bright green next to the head
const BODY_FAR = [16, 110, 74];    // darker teal at the tail

function drawSnake(alpha) {
  const count = snake.length;

  // Soft rounded joints underneath the tiles keep the body continuous.
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = CELL - 8;
  for (let i = count - 1; i > 0; i--) {
    const from = segmentPosition(i, alpha);
    const to = segmentPosition(i - 1, alpha);
    const t = i / (count - 1);

    ctx.strokeStyle = lerpColor(BODY_NEAR, BODY_FAR, t);
    ctx.beginPath();
    ctx.moveTo(from.x + CELL / 2, from.y + CELL / 2);
    ctx.lineTo(to.x + CELL / 2, to.y + CELL / 2);
    ctx.stroke();
  }
  ctx.restore();

  for (let i = count - 1; i >= 0; i--) {
    const position = segmentPosition(i, alpha);
    const isHead = i === 0;
    const inset = isHead ? HEAD_INSET : BODY_INSET;
    const size = CELL - inset * 2;

    if (isHead) {
      ctx.save();
      ctx.shadowColor = 'rgba(93, 255, 155, 0.8)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#8cffa1';
      roundedRectPath(position.x + inset, position.y + inset, size, size, 8);
      ctx.fill();
      ctx.restore();
      drawEyes(position.x, position.y);
    } else {
      const t = count > 1 ? i / (count - 1) : 0;
      ctx.fillStyle = lerpColor(BODY_NEAR, BODY_FAR, t);
      roundedRectPath(position.x + inset, position.y + inset, size, size, 7);
      ctx.fill();
    }
  }
}

/* Eyes point in the current direction of travel. */
function drawEyes(cellX, cellY) {
  const cx = cellX + CELL / 2;
  const cy = cellY + CELL / 2;
  const fx = direction.x;
  const fy = direction.y;
  const px = -fy; // perpendicular axis
  const py = fx;

  for (const side of [-1, 1]) {
    const ex = cx + fx * CELL * 0.16 + px * CELL * 0.2 * side;
    const ey = cy + fy * CELL * 0.16 + py * CELL * 0.2 * side;

    ctx.fillStyle = '#06231a';
    ctx.beginPath();
    ctx.arc(ex, ey, CELL * 0.105, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath();
    ctx.arc(ex + fx * 1.1 - 0.4, ey + fy * 1.1 - 0.4, CELL * 0.045, 0, Math.PI * 2);
    ctx.fill();
  }
}

function render(time, alpha) {
  ctx.clearRect(0, 0, BOARD_W, BOARD_H);
  ctx.drawImage(bgCanvas, 0, 0, BOARD_W, BOARD_H);
  drawFood(time);
  drawSnake(alpha);
}

/* ------------------------------------------------------------
   8. GAME LOOP
   requestAnimationFrame gives us a timestamp each frame.
   A step accumulator advances the snake on a fixed rhythm
   (independent of monitor refresh rate), while `alpha` blends
   between the previous and current grid cells every frame.
   ------------------------------------------------------------ */

function frame(timestamp) {
  requestAnimationFrame(frame);

  const delta = Math.min(timestamp - lastTimestamp, 200);
  lastTimestamp = timestamp;

  if (state === 'running') {
    accumulator += delta;

    while (accumulator >= stepInterval && state === 'running') {
      accumulator -= stepInterval;
      stepSnake();
    }

    if (state !== 'running') accumulator = 0;
  }

  const alpha = state === 'running'
    ? Math.min(accumulator / stepInterval, 1)
    : 1;

  render(timestamp, alpha);
}

/* ------------------------------------------------------------
   BOOT
   ------------------------------------------------------------ */

try {
  best = Number(localStorage.getItem(BEST_KEY)) || 0;
} catch (error) {
  best = 0;
}

// Lay out a static board behind the start overlay.
resetSnake();
spawnFood();
updateScoreUI();

requestAnimationFrame(frame);
