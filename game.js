// ── VULTURES 4 ─────────────────────────────────────────────────────────────
const canvas = document.getElementById('game');
const ctx    = canvas.getContext('2d');
const W      = (canvas.width  = 800);
const H      = (canvas.height = 600);

const titleImg = new Image();
titleImg.src   = 'Vultures 4 Title Screen.png';

// ── CANVAS SCALING ───────────────────────────────────────────────────────────
function scaleCanvas() {
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.transform = `scale(${s})`;
  canvas.style.left      = `${(window.innerWidth  - W * s) / 2}px`;
  canvas.style.top       = `${(window.innerHeight - H * s) / 2}px`;
}
window.addEventListener('resize', scaleCanvas);
scaleCanvas();

// ── TOUCH STATE ──────────────────────────────────────────────────────────────
const joy = {
  active: false, id: null,
  baseX: 0, baseY: 0,
  dx: 0, dy: 0,
  maxR: 52,
};

function clientToCanvas(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (clientX - r.left) * (W / r.width),
    y: (clientY - r.top)  * (H / r.height),
  };
}

// ── CONSTANTS ───────────────────────────────────────────────────────────────
const PLAYER_SPEED     = 2.8;
const PLAYER_R         = 13;
const VULTURE_R        = 16;
const VULTURE_SIGHT    = 265;
const VULTURE_DIVE_SPD = 5.5;
const VULTURE_RTN_SPD  = 2.8;
const GAME_DURATION    = 90;
const HIT_INVULN       = 1.8;

// ── GAME STATE ──────────────────────────────────────────────────────────────
let state         = 'menu';  // menu | select | playing | win | lose
let selectedAnimal = null;
let player        = null;
let vultures      = [];
let gameTime      = GAME_DURATION;
let lastTime      = 0;

// ── ANIMALS ─────────────────────────────────────────────────────────────────
const ANIMALS = [
  {
    id:       'rabbit',
    name:     'Rabbit',
    color:    '#e8d5b7',
    trim:     '#c8a87a',
    ability:  'Dash',
    desc:     'Burst of speed in movement direction',
    cooldown: 4,
  },
  {
    id:       'gazelle',
    name:     'Gazelle',
    color:    '#d4a843',
    trim:     '#9a7220',
    ability:  'Sprint',
    desc:     'Double speed for 3 seconds',
    cooldown: 7,
  },
  {
    id:       'meerkat',
    name:     'Meerkat',
    color:    '#c4874b',
    trim:     '#8a5520',
    ability:  'Camouflage',
    desc:     'Invisible to vultures for 2.5 seconds',
    cooldown: 9,
  },
  {
    id:       'warthog',
    name:     'Warthog',
    color:    '#8a7a6e',
    trim:     '#5e5248',
    ability:  'Charge',
    desc:     'Rush forward, stun vultures in path',
    cooldown: 6,
  },
];

// ── MAP ─────────────────────────────────────────────────────────────────────
const COVERS = [
  // Trees — full LOS blockers
  { x: 140, y: 100, r: 28, type: 'tree' },
  { x: 400, y: 75,  r: 26, type: 'tree' },
  { x: 660, y: 108, r: 27, type: 'tree' },
  { x: 85,  y: 218, r: 27, type: 'tree' },
  { x: 278, y: 188, r: 25, type: 'tree' },
  { x: 548, y: 198, r: 27, type: 'tree' },
  { x: 712, y: 242, r: 26, type: 'tree' },
  { x: 178, y: 338, r: 27, type: 'tree' },
  { x: 462, y: 318, r: 26, type: 'tree' },
  { x: 682, y: 378, r: 27, type: 'tree' },
  { x: 112, y: 458, r: 26, type: 'tree' },
  { x: 342, y: 432, r: 25, type: 'tree' },
  { x: 582, y: 458, r: 27, type: 'tree' },
  // Rocks — smaller blockers
  { x: 236, y: 132, r: 20, type: 'rock' },
  { x: 502, y: 148, r: 19, type: 'rock' },
  { x: 362, y: 258, r: 21, type: 'rock' },
  { x: 622, y: 292, r: 18, type: 'rock' },
  { x: 152, y: 382, r: 20, type: 'rock' },
  { x: 452, y: 402, r: 19, type: 'rock' },
];

const START = { x: 360, y: 535, w: 80, h: 45 };
const EXIT  = { x: 360, y: 20,  w: 80, h: 40 };

// ── INPUT ───────────────────────────────────────────────────────────────────
const keys = {};

window.addEventListener('keydown', e => {
  if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
  }
  if (e.key === ' ' && !e.repeat && state === 'playing' && player) {
    player.useAbility();
  }
  if (e.key === 'Enter') handleEnter();
  if (e.key === 'Escape') handleEscape();
  keys[e.key] = true;
});
window.addEventListener('keyup', e => { keys[e.key] = false; });
// Desktop mouse clicks
canvas.addEventListener('click', e => {
  const { x, y } = clientToCanvas(e.clientX, e.clientY);
  handleTapAt(x, y);
});

// ── TOUCH: non-playing states ─────────────────────────────────────────────
// Registered on window so taps in letterbox areas (outside canvas) still work.
window.addEventListener('touchstart', e => {
  if (state === 'playing') return; // gameplay touch handled by canvas listener below
  e.preventDefault();
  const t = e.changedTouches[0];
  if (state === 'menu' || state === 'win' || state === 'lose') {
    // Position irrelevant — any tap advances the screen
    handleEnter();
  } else if (state === 'select') {
    // Need canvas coords to hit-test the character cards
    const { x, y } = clientToCanvas(t.clientX, t.clientY);
    handleTapAt(x, y);
  }
}, { passive: false });

// ── TOUCH: gameplay (joystick + ability) ─────────────────────────────────
canvas.addEventListener('touchstart', onTouchStart, { passive: false });
canvas.addEventListener('touchmove',  onTouchMove,  { passive: false });
canvas.addEventListener('touchend',   onTouchEnd,   { passive: false });
canvas.addEventListener('touchcancel',onTouchEnd,   { passive: false });

function onTouchStart(e) {
  e.preventDefault();
  if (state !== 'playing') return; // window listener already handled it
  for (const t of e.changedTouches) {
    const { x, y } = clientToCanvas(t.clientX, t.clientY);
    if (x > 530) {
      if (player) player.useAbility();
    } else if (!joy.active) {
      joy.active = true;
      joy.id     = t.identifier;
      joy.baseX  = x;
      joy.baseY  = y;
      joy.dx     = 0;
      joy.dy     = 0;
    }
  }
}

function onTouchMove(e) {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier !== joy.id) continue;
    const { x, y } = clientToCanvas(t.clientX, t.clientY);
    let dx   = x - joy.baseX;
    let dy   = y - joy.baseY;
    const d  = Math.hypot(dx, dy);
    if (d > joy.maxR) { dx = dx / d * joy.maxR; dy = dy / d * joy.maxR; }
    joy.dx = dx / joy.maxR;
    joy.dy = dy / joy.maxR;
  }
}

function onTouchEnd(e) {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === joy.id) {
      joy.active = false;
      joy.id     = null;
      joy.dx     = 0;
      joy.dy     = 0;
    }
  }
}

function handleTapAt(x, y) {
  if (state === 'menu') {
    handleEnter();
  } else if (state === 'select') {
    let tappedIdx = -1;
    getCardLayout().forEach(({ x: cx, y: cy, w, h }, i) => {
      if (x >= cx && x <= cx + w && y >= cy && y <= cy + h) tappedIdx = i;
    });
    if (tappedIdx >= 0) {
      // First tap selects; tapping the same card again starts the game
      if (selectedAnimal === ANIMALS[tappedIdx]) {
        handleEnter();
      } else {
        selectedAnimal = ANIMALS[tappedIdx];
      }
    } else if (selectedAnimal) {
      // Tap anywhere outside cards (e.g. the "START" button) to begin
      handleEnter();
    }
  } else if (state === 'win' || state === 'lose') {
    handleEnter();
  }
}

function handleEnter() {
  if (state === 'menu') {
    state = 'select';
  } else if (state === 'select' && selectedAnimal) {
    startGame();
  } else if (state === 'win' || state === 'lose') {
    startGame();
  }
}

function handleEscape() {
  if (state === 'playing')              state = 'menu';
  else if (state === 'select')          state = 'menu';
  else if (state === 'win' || state === 'lose') { state = 'menu'; selectedAnimal = null; }
}

// ── COLLISION / LOS HELPERS ─────────────────────────────────────────────────
function circlesOverlap(ax, ay, ar, bx, by, br) {
  return Math.hypot(ax - bx, ay - by) < ar + br;
}

function lineSegCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1, dy = y2 - y1;
  const fx = x1 - cx, fy = y1 - cy;
  const a  = dx * dx + dy * dy;
  const b  = 2 * (fx * dx + fy * dy);
  const c  = fx * fx + fy * fy - r * r;
  let disc = b * b - 4 * a * c;
  if (disc < 0) return false;
  disc    = Math.sqrt(disc);
  const t1 = (-b - disc) / (2 * a);
  const t2 = (-b + disc) / (2 * a);
  return (t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1);
}

function solidAt(px, py) {
  if (px < PLAYER_R || px > W - PLAYER_R || py < PLAYER_R || py > H - PLAYER_R) return true;
  for (const c of COVERS) {
    if (Math.hypot(px - c.x, py - c.y) < PLAYER_R + c.r - 2) return true;
  }
  return false;
}

function hasLOS(vx, vy, px, py) {
  if (Math.hypot(vx - px, vy - py) > VULTURE_SIGHT) return false;
  for (const c of COVERS) {
    if (lineSegCircle(vx, vy, px, py, c.x, c.y, c.r + 2)) return false;
  }
  return true;
}

// ── PLAYER ──────────────────────────────────────────────────────────────────
class Player {
  constructor(animal) {
    this.animal         = animal;
    this.x              = START.x + START.w / 2;
    this.y              = START.y + START.h / 2;
    this.health         = 3;
    this.abilityCooldown = 0;
    this.abilityActive  = false;
    this.abilityTimer   = 0;
    this.abilityType    = null;
    this.invuln         = 0;
    this.lastDx         = 0;
    this.lastDy         = -1;
    this.hidden         = false;
    this.charging       = false;
    this.chargeDx       = 0;
    this.chargeDy       = 0;
    this.chargeDist     = 0;
  }

  get speed() {
    if (this.abilityType === 'dash'   && this.abilityActive) return PLAYER_SPEED * 5;
    if (this.abilityType === 'sprint' && this.abilityActive) return PLAYER_SPEED * 2;
    return PLAYER_SPEED;
  }

  move(dt) {
    if (this.charging) {
      const step = PLAYER_SPEED * 4.5 * dt * 60;
      const dist = Math.min(step, this.chargeDist);
      let nx = Math.max(PLAYER_R, Math.min(W - PLAYER_R, this.x + this.chargeDx * dist));
      let ny = Math.max(PLAYER_R, Math.min(H - PLAYER_R, this.y + this.chargeDy * dist));
      if (!solidAt(nx, ny)) { this.x = nx; this.y = ny; }
      this.chargeDist -= dist;
      if (this.chargeDist <= 0) this.charging = false;
      return;
    }

    let dx = 0, dy = 0;
    if (keys['ArrowLeft']  || keys['a'] || keys['A']) dx -= 1;
    if (keys['ArrowRight'] || keys['d'] || keys['D']) dx += 1;
    if (keys['ArrowUp']    || keys['w'] || keys['W']) dy -= 1;
    if (keys['ArrowDown']  || keys['s'] || keys['S']) dy += 1;

    if (joy.active) { dx += joy.dx; dy += joy.dy; }

    const inputLen = Math.hypot(dx, dy);
    if (inputLen > 1) { dx /= inputLen; dy /= inputLen; }
    else if (dx !== 0 && dy !== 0) { dx *= 0.707; dy *= 0.707; }
    if (dx !== 0 || dy !== 0) { this.lastDx = dx; this.lastDy = dy; }

    const spd = this.speed;
    const nx  = this.x + dx * spd;
    const ny  = this.y + dy * spd;

    if      (!solidAt(nx, ny))          { this.x = nx; this.y = ny; }
    else if (!solidAt(nx, this.y))      { this.x = nx; }
    else if (!solidAt(this.x, ny))      { this.y = ny; }
  }

  update(dt) {
    if (this.abilityCooldown > 0) this.abilityCooldown -= dt;
    if (this.invuln > 0)          this.invuln           -= dt;
    if (this.abilityActive) {
      this.abilityTimer -= dt;
      if (this.abilityTimer <= 0) {
        this.abilityActive = false;
        this.hidden        = false;
        this.abilityType   = null;
      }
    }
    this.move(dt);
  }

  useAbility() {
    if (this.abilityCooldown > 0) return;
    const id = this.animal.id;
    this.abilityCooldown = this.animal.cooldown;

    if (id === 'rabbit') {
      this.abilityActive = true;
      this.abilityTimer  = 0.35;
      this.abilityType   = 'dash';
    } else if (id === 'gazelle') {
      this.abilityActive = true;
      this.abilityTimer  = 3;
      this.abilityType   = 'sprint';
    } else if (id === 'meerkat') {
      this.abilityActive = true;
      this.abilityTimer  = 2.5;
      this.abilityType   = 'hide';
      this.hidden        = true;
    } else if (id === 'warthog') {
      this.abilityType  = 'charge';
      this.charging     = true;
      const len         = Math.hypot(this.lastDx, this.lastDy) || 1;
      this.chargeDx     = this.lastDx / len;
      this.chargeDy     = this.lastDy / len;
      this.chargeDist   = 145;
    }
  }

  hit() {
    if (this.invuln > 0 || this.hidden) return false;
    this.health -= 1;
    this.invuln  = HIT_INVULN;
    return true;
  }

  draw() {
    const { x, y, animal: a } = this;
    if (this.invuln > 0 && Math.floor(this.invuln * 8) % 2 === 0) return;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(x + 3, y + 5, PLAYER_R, PLAYER_R * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = this.hidden ? 0.28 : 1;

    ctx.fillStyle = a.color;
    ctx.beginPath();
    ctx.arc(x, y, PLAYER_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = a.trim;
    ctx.lineWidth   = 2.5;
    ctx.stroke();

    ctx.fillStyle       = '#222';
    ctx.font            = `bold ${PLAYER_R + 2}px Courier New`;
    ctx.textAlign       = 'center';
    ctx.textBaseline    = 'middle';
    ctx.fillText(a.name[0], x, y + 1);

    ctx.globalAlpha = 1;

    if (this.abilityActive || this.charging) {
      ctx.strokeStyle = this.hidden ? '#88ffcc' : '#ffffff';
      ctx.lineWidth   = 2;
      ctx.beginPath();
      ctx.arc(x, y, PLAYER_R + 5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

// ── VULTURE ─────────────────────────────────────────────────────────────────
class Vulture {
  constructor(cx, cy, radius, speed, angle) {
    this.cx     = cx;  this.cy    = cy;
    this.radius = radius;
    this.speed  = speed;       // rad/s
    this.angle  = angle;
    this.x      = cx + Math.cos(angle) * radius;
    this.y      = cy + Math.sin(angle) * radius;
    this.state  = 'patrol';    // patrol | alert | diving | returning
    this.alertTimer = 0;
    this.targetX    = 0;  this.targetY = 0;
    this.stunnedTimer = 0;
  }

  get stunned() { return this.stunnedTimer > 0; }

  stun(t) { this.stunnedTimer = t; this.state = 'patrol'; }

  update(dt, player) {
    if (this.stunned) { this.stunnedTimer -= dt; return; }

    const see = !player.hidden && hasLOS(this.x, this.y, player.x, player.y);

    if (this.state === 'patrol') {
      this.angle += this.speed * dt;
      this.x = this.cx + Math.cos(this.angle) * this.radius;
      this.y = this.cy + Math.sin(this.angle) * this.radius;
      if (see) { this.state = 'alert'; this.alertTimer = 0.55; }

    } else if (this.state === 'alert') {
      this.angle += this.speed * 2 * dt;
      this.x = this.cx + Math.cos(this.angle) * this.radius;
      this.y = this.cy + Math.sin(this.angle) * this.radius;
      this.alertTimer -= dt;
      if (!see) {
        this.state = 'patrol';
      } else if (this.alertTimer <= 0) {
        this.state   = 'diving';
        this.targetX = player.x;
        this.targetY = player.y;
      }

    } else if (this.state === 'diving') {
      const dx   = this.targetX - this.x;
      const dy   = this.targetY - this.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 8) {
        this.state = 'returning';
      } else {
        this.x += (dx / dist) * VULTURE_DIVE_SPD;
        this.y += (dy / dist) * VULTURE_DIVE_SPD;
        if (circlesOverlap(this.x, this.y, VULTURE_R, player.x, player.y, PLAYER_R)) {
          player.hit();
          this.state = 'returning';
        }
      }

    } else if (this.state === 'returning') {
      const tx   = this.cx + Math.cos(this.angle) * this.radius;
      const ty   = this.cy + Math.sin(this.angle) * this.radius;
      const dx   = tx - this.x;
      const dy   = ty - this.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 8) {
        this.state = 'patrol';
      } else {
        this.x += (dx / dist) * VULTURE_RTN_SPD;
        this.y += (dy / dist) * VULTURE_RTN_SPD;
      }
    }
  }

  draw() {
    const { x, y } = this;

    // Ground shadow showing position overhead
    ctx.fillStyle = 'rgba(0,0,0,0.13)';
    ctx.beginPath();
    ctx.ellipse(x, y, VULTURE_R * 1.3, VULTURE_R * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();

    const bodyColor = this.stunned              ? '#888888' :
                      this.state === 'diving'   ? '#cc2200' :
                      this.state === 'alert'    ? '#cc8800' : '#2a1a0a';

    ctx.fillStyle = bodyColor;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.ellipse(0, 0, VULTURE_R * 0.65, VULTURE_R * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-VULTURE_R * 0.95, -VULTURE_R * 0.1, VULTURE_R * 0.85, VULTURE_R * 0.28,  0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse( VULTURE_R * 0.95, -VULTURE_R * 0.1, VULTURE_R * 0.85, VULTURE_R * 0.28, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (this.state === 'alert' || this.state === 'diving') {
      ctx.strokeStyle = this.state === 'diving' ? 'rgba(255,60,0,0.75)' : 'rgba(255,180,0,0.75)';
      ctx.lineWidth   = 2;
      ctx.beginPath();
      ctx.arc(x, y, VULTURE_R + 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (this.stunned) {
      ctx.fillStyle    = '#aaffaa';
      ctx.font         = '12px Courier New';
      ctx.textAlign    = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', x, y - VULTURE_R - 6);
    }
  }
}

// ── DRAW: MAP ────────────────────────────────────────────────────────────────
function drawGround() {
  ctx.fillStyle = '#4a7c59';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#3f6b4d';
  for (let gx = 0; gx < W; gx += 48) {
    for (let gy = 0; gy < H; gy += 48) {
      ctx.fillRect(gx + 10, gy + 10, 3, 3);
      ctx.fillRect(gx + 30, gy + 28, 2, 2);
    }
  }
}

function drawZones() {
  ctx.fillStyle   = 'rgba(80,255,80,0.18)';
  ctx.fillRect(EXIT.x, EXIT.y, EXIT.w, EXIT.h);
  ctx.strokeStyle = '#60ff60';
  ctx.lineWidth   = 2;
  ctx.strokeRect(EXIT.x, EXIT.y, EXIT.w, EXIT.h);
  ctx.fillStyle      = '#60ff60';
  ctx.font           = 'bold 11px Courier New';
  ctx.textAlign      = 'center';
  ctx.textBaseline   = 'middle';
  ctx.fillText('EXIT', EXIT.x + EXIT.w / 2, EXIT.y + EXIT.h / 2);

  ctx.fillStyle   = 'rgba(80,80,255,0.18)';
  ctx.fillRect(START.x, START.y, START.w, START.h);
  ctx.strokeStyle = '#6060ff';
  ctx.lineWidth   = 2;
  ctx.strokeRect(START.x, START.y, START.w, START.h);
  ctx.fillStyle   = '#6060ff';
  ctx.fillText('START', START.x + START.w / 2, START.y + START.h / 2);
}

function drawCovers() {
  for (const c of COVERS) {
    if (c.type === 'tree') {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.ellipse(c.x + 5, c.y + 6, c.r, c.r * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d6e2d';
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a8f3a';
      ctx.beginPath();
      ctx.arc(c.x - c.r * 0.2, c.y - c.r * 0.2, c.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#5c5c5c';
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, c.r * 1.2, c.r * 0.8, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7a7a7a';
      ctx.beginPath();
      ctx.ellipse(c.x - c.r * 0.25, c.y - c.r * 0.25, c.r * 0.55, c.r * 0.4, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ── DRAW: HUD ────────────────────────────────────────────────────────────────
function drawHUD() {
  ctx.textBaseline = 'middle';

  // Health bar
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(6, 6, 108, 26);
  ctx.fillStyle    = '#bbb';
  ctx.font         = 'bold 12px Courier New';
  ctx.textAlign    = 'left';
  ctx.fillText('HP', 12, 19);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < player.health ? '#ff4444' : '#3a2222';
    ctx.fillRect(36 + i * 24, 9, 18, 16);
    if (i < player.health) {
      ctx.fillStyle = '#ff8888';
      ctx.fillRect(39 + i * 24, 11, 6, 6);
    }
  }

  // Timer
  const t        = Math.max(0, Math.ceil(gameTime));
  const critical = t <= 15;
  ctx.fillStyle  = critical ? 'rgba(80,0,0,0.6)' : 'rgba(0,0,0,0.45)';
  ctx.fillRect(W / 2 - 34, 6, 68, 26);
  ctx.fillStyle  = critical ? '#ff4444' : '#ffffff';
  ctx.font       = `bold ${critical ? 17 : 15}px Courier New`;
  ctx.textAlign  = 'center';
  ctx.fillText(`${t}s`, W / 2, 19);

  // Ability status
  const a     = player.animal;
  const ready = player.abilityCooldown <= 0;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(W - 232, 6, 226, 26);
  ctx.fillStyle = ready ? '#aaffaa' : '#888';
  ctx.font      = '11px Courier New';
  ctx.textAlign = 'left';
  const cdStr   = ready ? 'READY' : `${Math.ceil(player.abilityCooldown)}s`;
  ctx.fillText(`${a.name}: ${a.ability}  [SPC]  ${cdStr}`, W - 226, 19);

  if (!ready) {
    const prog = 1 - player.abilityCooldown / a.cooldown;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(W - 232, 32, 226, 4);
    ctx.fillStyle = '#6688ff';
    ctx.fillRect(W - 232, 32, 226 * prog, 4);
  }

  // Alert sight lines
  ctx.setLineDash([4, 4]);
  for (const v of vultures) {
    if (v.state === 'alert' || v.state === 'diving') {
      ctx.strokeStyle = 'rgba(255,80,0,0.22)';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.moveTo(v.x, v.y);
      ctx.lineTo(player.x, player.y);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
}

// ── DRAW: TOUCH CONTROLS ─────────────────────────────────────────────────────
function drawTouchControls() {
  // Joystick — only rendered while a finger is down
  if (joy.active) {
    const thumbX = joy.baseX + joy.dx * joy.maxR;
    const thumbY = joy.baseY + joy.dy * joy.maxR;

    ctx.globalAlpha = 0.22;
    ctx.fillStyle   = '#ffffff';
    ctx.beginPath();
    ctx.arc(joy.baseX, joy.baseY, joy.maxR + 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.45;
    ctx.fillStyle   = '#ffffff';
    ctx.beginPath();
    ctx.arc(thumbX, thumbY, 28, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hint ring (always visible so players know where the joystick zone is)
  ctx.globalAlpha  = 0.08;
  ctx.strokeStyle  = '#ffffff';
  ctx.lineWidth    = 2;
  ctx.beginPath();
  ctx.arc(130, 490, 55, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle   = '#ffffff';
  ctx.font        = '11px Courier New';
  ctx.textAlign   = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MOVE', 130, 490);

  // Ability button (right side)
  const a      = player.animal;
  const ready  = player.abilityCooldown <= 0;
  const btnX   = 695, btnY = 490, btnR = 48;

  ctx.globalAlpha = ready ? 0.38 : 0.22;
  ctx.fillStyle   = ready ? '#88ffaa' : '#556655';
  ctx.beginPath();
  ctx.arc(btnX, btnY, btnR, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = ready ? 0.75 : 0.4;
  ctx.strokeStyle = ready ? '#aaffcc' : '#778877';
  ctx.lineWidth   = 2.5;
  ctx.beginPath();
  ctx.arc(btnX, btnY, btnR, 0, Math.PI * 2);
  ctx.stroke();

  // Cooldown arc
  if (!ready) {
    const prog = 1 - player.abilityCooldown / a.cooldown;
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = '#aaffaa';
    ctx.lineWidth   = 3;
    ctx.beginPath();
    ctx.arc(btnX, btnY, btnR + 5, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
    ctx.stroke();
  }

  ctx.globalAlpha  = ready ? 0.9 : 0.5;
  ctx.fillStyle    = '#ffffff';
  ctx.font         = `bold 11px Courier New`;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(a.ability.toUpperCase(), btnX, btnY - 6);
  ctx.font = '10px Courier New';
  ctx.fillText(ready ? 'READY' : `${Math.ceil(player.abilityCooldown)}s`, btnX, btnY + 8);

  ctx.globalAlpha = 1;
}

// ── DRAW: SCREENS ────────────────────────────────────────────────────────────
function drawMenu() {
  const t = Date.now() / 1000;

  if (titleImg.complete && titleImg.naturalWidth > 0) {
    // Scale image to fill canvas, centred (cover fit)
    const scale = Math.max(W / titleImg.naturalWidth, H / titleImg.naturalHeight);
    const dw    = titleImg.naturalWidth  * scale;
    const dh    = titleImg.naturalHeight * scale;
    ctx.drawImage(titleImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, W, H);
  }

  // Blinking prompt near the bottom
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  const alpha = 0.55 + 0.45 * Math.sin(t * 2.8);
  ctx.globalAlpha  = alpha;
  ctx.fillStyle    = '#ffffff';
  ctx.font         = 'bold 18px Courier New';
  ctx.fillText('TAP  /  PRESS ENTER  TO  PLAY', W / 2, H - 48);
  ctx.globalAlpha  = 1;

  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, H - 28, W, 28);
  ctx.fillStyle    = '#555';
  ctx.font         = '11px Courier New';
  ctx.fillText('WASD / Arrow keys to move   SPACE to use ability   ESC to pause', W / 2, H - 14);
}

function getCardLayout() {
  const cardW = 170, cardH = 220, gap = 16;
  const total = ANIMALS.length * cardW + (ANIMALS.length - 1) * gap;
  const sx    = (W - total) / 2;
  return ANIMALS.map((_, i) => ({ x: sx + i * (cardW + gap), y: 130, w: cardW, h: cardH }));
}

function drawCharSelect() {
  ctx.fillStyle = '#0d1117';
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle    = '#cc3300';
  ctx.font         = 'bold 26px Courier New';
  ctx.fillText('CHOOSE YOUR ANIMAL', W / 2, 55);
  ctx.fillStyle    = '#444';
  ctx.font         = '12px Courier New';
  ctx.fillText('Tap a card to select  —  tap it again to play', W / 2, 82);

  const layout = getCardLayout();

  ANIMALS.forEach((a, i) => {
    const { x, y, w, h } = layout[i];
    const sel = selectedAnimal === a;

    ctx.fillStyle   = sel ? '#151f35' : '#12161e';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = sel ? '#4488ff' : '#252535';
    ctx.lineWidth   = sel ? 2.5 : 1.5;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = a.color;
    ctx.beginPath();
    ctx.arc(x + w / 2, y + 62, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = a.trim;
    ctx.lineWidth   = 2.5;
    ctx.stroke();

    ctx.fillStyle    = '#222';
    ctx.font         = 'bold 26px Courier New';
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(a.name[0], x + w / 2, y + 62);

    ctx.fillStyle = '#ddd';
    ctx.font      = 'bold 13px Courier New';
    ctx.fillText(a.name, x + w / 2, y + 110);

    ctx.fillStyle = '#88ffaa';
    ctx.font      = 'bold 11px Courier New';
    ctx.fillText(a.ability, x + w / 2, y + 130);

    ctx.fillStyle = '#666';
    ctx.font      = '10px Courier New';
    wrapText(ctx, a.desc, x + w / 2, y + 152, w - 18, 14);

    ctx.fillStyle = '#444';
    ctx.font      = '10px Courier New';
    ctx.fillText(`Cooldown: ${a.cooldown}s`, x + w / 2, y + 202);
  });

  if (selectedAnimal) {
    // Big tap-to-play button below the cards
    ctx.fillStyle = 'rgba(80,255,130,0.12)';
    ctx.fillRect(240, 362, 320, 42);
    ctx.strokeStyle = '#44cc77';
    ctx.lineWidth   = 1.5;
    ctx.strokeRect(240, 362, 320, 42);
    ctx.fillStyle    = '#88ffaa';
    ctx.font         = 'bold 17px Courier New';
    ctx.textBaseline = 'middle';
    ctx.fillText('▶  TAP HERE TO PLAY', W / 2, 383);
  }
}

function wrapText(ctx, text, cx, y, maxW, lineH) {
  const words = text.split(' ');
  let line = '', cy = y;
  for (const word of words) {
    const test = line + word + ' ';
    if (ctx.measureText(test).width > maxW && line !== '') {
      ctx.fillText(line.trim(), cx, cy);
      line = word + ' ';
      cy  += lineH;
    } else {
      line = test;
    }
  }
  if (line.trim()) ctx.fillText(line.trim(), cx, cy);
}

function drawEndScreen(won) {
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle    = won ? '#44ff88' : '#ff4444';
  ctx.font         = 'bold 54px Courier New';
  ctx.fillText(won ? 'ESCAPED!' : 'CAUGHT!', W / 2, H / 2 - 50);
  ctx.fillStyle    = '#aaa';
  ctx.font         = '17px Courier New';
  ctx.fillText(won ? 'You reached safety!' : 'The vultures got you.', W / 2, H / 2 + 10);
  ctx.fillStyle    = '#555';
  ctx.font         = '13px Courier New';
  ctx.fillText('ENTER — play again   ESC — main menu', W / 2, H / 2 + 65);
}

// ── GAME SETUP ───────────────────────────────────────────────────────────────
function startGame() {
  player = new Player(selectedAnimal);
  vultures = [
    new Vulture(295, 145,  85,  1.20,  0),
    new Vulture(558, 168,  90, -0.95,  Math.PI),
    new Vulture(195, 332,  78,  1.05,  Math.PI * 0.5),
    new Vulture(562, 342,  82, -1.10,  Math.PI * 1.4),
    new Vulture(382, 478,  72,  0.85,  Math.PI * 0.9),
  ];
  gameTime = GAME_DURATION;
  state    = 'playing';
}

function inZone(p, z) {
  return p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h;
}

function checkChargeStun() {
  if (!player.charging) return;
  for (const v of vultures) {
    if (!v.stunned && circlesOverlap(player.x, player.y, PLAYER_R + 10, v.x, v.y, VULTURE_R)) {
      v.stun(3.5);
    }
  }
}

// ── GAME LOOP ────────────────────────────────────────────────────────────────
function update(dt) {
  if (state !== 'playing') return;

  gameTime -= dt;
  if (gameTime <= 0) { state = 'lose'; return; }

  player.update(dt);
  checkChargeStun();
  for (const v of vultures) v.update(dt, player);

  if (inZone(player, EXIT))   { state = 'win';  return; }
  if (player.health <= 0)     { state = 'lose'; }
}

function draw() {
  ctx.clearRect(0, 0, W, H);

  if (state === 'menu') {
    drawMenu();
  } else if (state === 'select') {
    drawCharSelect();
  } else {
    drawGround();
    drawZones();
    drawCovers();
    for (const v of vultures) v.draw();
    player.draw();
    drawHUD();
    drawTouchControls();
    if (state === 'win')  drawEndScreen(true);
    if (state === 'lose') drawEndScreen(false);
  }
}

function loop(ts) {
  const dt = Math.min((ts - lastTime) / 1000, 0.05);
  lastTime = ts;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

requestAnimationFrame(ts => { lastTime = ts; requestAnimationFrame(loop); });
