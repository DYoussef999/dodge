// * you cannot escape.
// No indicators. Distinct attacks.

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const W = 400, H = 560;
const ARENA = { x: 90, y: 110, w: 220, h: 300 };
const AX = ARENA.x, AY = ARENA.y, AW = ARENA.w, AH = ARENA.h;
const ACX = AX + AW / 2, ACY = AY + AH / 2;

function lerp(a, b, t) { return a + (b - a) * t; }
function rnd(a, b) { return a + Math.random() * (b - a); }
function rndInt(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function rectHit(px, py, pr, rx, ry, rw, rh) {
  return px + pr > rx && px - pr < rx + rw && py + pr > ry && py - pr < ry + rh;
}
function D() { return Math.min(1, surviveTime / 90); }

// Draw a sparse halftone dot grid over a rectangle.
// spacing: gap between dot centres. dots are 1×1 white pixels.
function halftone(x, y, w, h, spacing = 8) {
  ctx.fillStyle = '#fff';
  const x0 = Math.ceil(x / spacing) * spacing;
  const y0 = Math.ceil(y / spacing) * spacing;
  for (let px = x0; px < x + w; px += spacing)
    for (let py = y0; py < y + h; py += spacing)
      ctx.fillRect(px, py, 1, 1);
}

let state = 'menu', frame = 0, surviveTime = 0, hp = 3;
let attacks = [], particles = [], screenShake = 0, invincible = 0;
let attackTimer = 0, lastAttack = '', attackCount = 0;

// Battle text sequence: 3 lines shown one at a time, last one persists
const BATTLE_LINES = ['dodge everything.', 'protect your heart.', '[PROVERBS 4:23]'];
let btLine = 0;       // which line we're on
let btTimer = 0;      // frames remaining in current phase
let btPhase = 'in';   // 'in' | 'hold' | 'out'
const BT_IN   = 30;   // fade in frames
const BT_HOLD = 180;  // hold frames (~3s)
const BT_OUT  = 30;   // fade out frames
const BT_GAP  = 60;   // blank pause between lines (~1s)

function updateBattleText(dt) {
  if (btLine >= BATTLE_LINES.length) return;
  btTimer -= dt;
  const el = document.getElementById('msg');
  if (btPhase === 'in') {
    el.textContent = '* ' + BATTLE_LINES[btLine];
    el.style.opacity = String(clamp(1 - btTimer / BT_IN, 0, 1));
    if (btTimer <= 0) { btPhase = 'hold'; btTimer = BT_HOLD; }
  } else if (btPhase === 'hold') {
    el.style.opacity = '1';
    if (btTimer <= 0) {
      if (btLine === BATTLE_LINES.length - 1) {
        el.style.opacity = '1';
        btLine++;
      } else {
        btPhase = 'out'; btTimer = BT_OUT;
      }
    }
  } else if (btPhase === 'out') {
    el.style.opacity = String(clamp(btTimer / BT_OUT, 0, 1));
    if (btTimer <= 0) { btPhase = 'gap'; btTimer = BT_GAP; el.style.opacity = '0'; }
  } else { // gap
    el.style.opacity = '0';
    if (btTimer <= 0) {
      btLine++;
      btPhase = 'in'; btTimer = BT_IN;
    }
  }
}

const player = { x: ACX, y: ACY, r: 4, speed: 2.6 };
const keys = {};
document.addEventListener('keyup',   e => { keys[e.code] = false; });

function updateHUD() {
  document.getElementById('timeDisplay').textContent = Math.floor(surviveTime) + '';
  document.getElementById('hpDisplay').textContent = '❤ '.repeat(hp).trim() || '—';
}
function burst(x, y, n = 10, spd = 2) {
  for (let i = 0; i < n; i++) {
    const a = rnd(0, Math.PI * 2), s = rnd(0.4, spd);
    particles.push({ x, y, vx: Math.cos(a)*s, vy: Math.sin(a)*s,
                     life: 1, decay: rnd(0.025, 0.055), size: rnd(2, 4) });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ATTACKS
// ═══════════════════════════════════════════════════════════════════════════

// ── 1. Horizontal bar sweeps top→bottom, single gap ───────────────────────
function makeHBar() {
  const t = D();
  const barH = 14;
  const gapW = lerp(72, 40, t);
  const gapX = rnd(AX + 4, AX + AW - gapW - 4);
  let y = AY - barH;
  const spd = lerp(0.7, 2.2, t);
  return {
    update(dt=1) { y += spd * dt; return y - barH > AY + AH + 4; },
    draw() {
      ctx.fillStyle = '#fff';
      ctx.fillRect(AX, y, gapX - AX, barH);
      ctx.fillRect(gapX + gapW, y, AX + AW - gapX - gapW, barH);
    },
    collide() {
      if (invincible > 0) return false;
      if (player.x + player.r > gapX && player.x - player.r < gapX + gapW) return false;
      return rectHit(player.x, player.y, player.r, AX, y, AW, barH);
    }
  };
}


// ── 2. Diagonal squares — line formation sweeping across arena ────────────
function makeDiagonalSquares() {
  const t = D();
  const sz = 12;
  const spd = lerp(0.9, 2.0, t);
  const dir = rndInt(0, 3); // 0=down, 1=up, 2=right, 3=left
  const count = rndInt(3, 4 + Math.floor(t * 2));

  const dvx = dir === 2 ? 1 : dir === 3 ? -1 : 0;
  const dvy = dir === 0 ? 1 : dir === 1 ? -1 : 0;
  const perpX = dvy;
  const perpY = -dvx;

  const gap = 32;
  const step = sz + gap;

  const squares = [];
  for (let i = 0; i < count; i++) {
    const offset = (i - (count - 1) / 2) * step;
    let sx, sy;
    if (dir === 0) { sx = ACX + perpX * offset; sy = AY - sz/2 - i * step * 0.5; }
    if (dir === 1) { sx = ACX + perpX * offset; sy = AY + AH + sz/2 + i * step * 0.5; }
    if (dir === 2) { sx = AX - sz/2 - i * step * 0.5; sy = ACY + perpY * offset; }
    if (dir === 3) { sx = AX + AW + sz/2 + i * step * 0.5; sy = ACY + perpY * offset; }
    squares.push({ x: sx, y: sy });
  }

  return {
    update(dt=1) {
      squares.forEach(s => { s.x += dvx * spd * dt; s.y += dvy * spd * dt; });
      return squares.every(s =>
        s.x < AX - sz*3 || s.x > AX + AW + sz*3 ||
        s.y < AY - sz*3 || s.y > AY + AH + sz*3
      );
    },
    draw() {
      ctx.fillStyle = '#fff';
      squares.forEach(s => ctx.fillRect(s.x - sz/2, s.y - sz/2, sz, sz));
    },
    collide() {
      if (invincible > 0) return false;
      return squares.some(s => rectHit(player.x, player.y, player.r, s.x-sz/2, s.y-sz/2, sz, sz));
    }
  };
}

// ── 3. Reflecting beam — extends from a corner at 45°, bounces off walls ──
function makeReflectingBeam() {
  const t = D();
  const spd = lerp(1.2, 2.2, t) * 9; // 9x original (3x faster again)
  const thick = 4;
  const totalBounces = 5;

  // Start at a random corner
  const corner = rndInt(0, 3);
  const startX = corner === 0 || corner === 2 ? AX : AX + AW;
  const startY = corner === 0 || corner === 1 ? AY : AY + AH;
  let vx = startX === AX ? 1 : -1;
  let vy = startY === AY ? 1 : -1;

  // Build path by counting wall bounces, stop after totalBounces
  const waypoints = [{ x: startX, y: startY }];
  {
    let x = startX, y = startY, dx = vx, dy = vy, bounces = 0;
    while (bounces <= totalBounces) {
      const tx = dx > 0 ? (AX + AW - x) / dx : dx < 0 ? (AX - x) / dx : Infinity;
      const ty = dy > 0 ? (AY + AH - y) / dy : dy < 0 ? (AY - y) / dy : Infinity;
      const tHit = Math.min(tx, ty);
      x += dx * tHit; y += dy * tHit;
      if (tHit === tx) { x = dx > 0 ? AX + AW : AX; dx = -dx; }
      if (tHit === ty) { y = dy > 0 ? AY + AH : AY; dy = -dy; }
      waypoints.push({ x, y });
      bounces++;
    }
  }

  // Total path length for mapping a distance → position
  const segLens = [];
  let pathLen = 0;
  for (let i = 1; i < waypoints.length; i++) {
    const d = Math.hypot(waypoints[i].x - waypoints[i-1].x, waypoints[i].y - waypoints[i-1].y);
    segLens.push(d);
    pathLen += d;
  }

  // Given a distance along the path, return {x, y}
  function posAt(dist) {
    let d = clamp(dist, 0, pathLen);
    for (let i = 0; i < segLens.length; i++) {
      if (d <= segLens[i]) {
        const frac = segLens[i] > 0 ? d / segLens[i] : 0;
        return {
          x: waypoints[i].x + (waypoints[i+1].x - waypoints[i].x) * frac,
          y: waypoints[i].y + (waypoints[i+1].y - waypoints[i].y) * frac,
        };
      }
      d -= segLens[i];
    }
    return waypoints[waypoints.length - 1];
  }

  // Phase: 'extend' grows head, 'retract' tail chases head (head fixed at end)
  let headDist = 0;
  let tailDist = 0;
  let phase = 'extend';

  return {
    update(dt=1) {
      if (phase === 'extend') {
        headDist = Math.min(headDist + spd * dt, pathLen);
        if (headDist >= pathLen) phase = 'retract';
      } else {
        tailDist = Math.min(tailDist + spd * dt, pathLen);
        if (tailDist >= pathLen) return true;
      }
      return false;
    },

    draw() {
      ctx.save();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = thick;
      ctx.lineCap = 'square';
      ctx.lineJoin = 'miter';

      // Draw only the visible slice of the path: tailDist → headDist
      // Walk segments, clipping to [tailDist, headDist]
      let walked = 0;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < segLens.length; i++) {
        const segStart = walked;
        const segEnd = walked + segLens[i];
        const visStart = Math.max(tailDist, segStart);
        const visEnd = Math.min(headDist, segEnd);
        if (visStart < visEnd) {
          const fracA = (visStart - segStart) / segLens[i];
          const fracB = (visEnd   - segStart) / segLens[i];
          const ax = waypoints[i].x + (waypoints[i+1].x - waypoints[i].x) * fracA;
          const ay = waypoints[i].y + (waypoints[i+1].y - waypoints[i].y) * fracA;
          const bx = waypoints[i].x + (waypoints[i+1].x - waypoints[i].x) * fracB;
          const by = waypoints[i].y + (waypoints[i+1].y - waypoints[i].y) * fracB;
          if (!started) { ctx.moveTo(ax, ay); started = true; }
          else ctx.lineTo(ax, ay);
          ctx.lineTo(bx, by);
        }
        walked = segEnd;
      }
      ctx.stroke();
      ctx.restore();
    },

    collide() {
      if (invincible > 0) return false;
      // Check player against each visible segment
      const pr = player.r + thick / 2;
      let walked = 0;
      for (let i = 0; i < segLens.length; i++) {
        const segStart = walked;
        const segEnd = walked + segLens[i];
        const visStart = Math.max(tailDist, segStart);
        const visEnd = Math.min(headDist, segEnd);
        if (visStart < visEnd && segLens[i] > 0) {
          const fracA = (visStart - segStart) / segLens[i];
          const fracB = (visEnd   - segStart) / segLens[i];
          const ax = waypoints[i].x + (waypoints[i+1].x - waypoints[i].x) * fracA;
          const ay = waypoints[i].y + (waypoints[i+1].y - waypoints[i].y) * fracA;
          const bx = waypoints[i].x + (waypoints[i+1].x - waypoints[i].x) * fracB;
          const by = waypoints[i].y + (waypoints[i+1].y - waypoints[i].y) * fracB;
          const ex = bx - ax, ey = by - ay;
          const len2 = ex*ex + ey*ey;
          if (len2 > 0) {
            const f = clamp(((player.x-ax)*ex + (player.y-ay)*ey) / len2, 0, 1);
            const cx = ax + f*ex, cy = ay + f*ey;
            if (Math.hypot(player.x - cx, player.y - cy) < pr) return true;
          }
        }
        walked = segEnd;
      }
      return false;
    }
  };
}

// ── 4. Homing triangle — chases player at 75% player speed for 5 seconds ───
function makeHomingTriangle() {
  const t = D();
  const count = rndInt(1, 1 + Math.floor(t * 2));
  const spd = player.speed * 0.75;
  const life = 300; // 5 seconds at 60fps
  const sz = 10; // triangle "radius"
  const hunters = [];
  for (let i = 0; i < count; i++) {
    const side = rndInt(0, 3);
    let x, y;
    if (side === 0)      { x = rnd(AX+10, AX+AW-10); y = AY + 2; }
    else if (side === 1) { x = rnd(AX+10, AX+AW-10); y = AY+AH - 2; }
    else if (side === 2) { x = AX + 2; y = rnd(AY+10, AY+AH-10); }
    else                 { x = AX+AW - 2; y = rnd(AY+10, AY+AH-10); }
    hunters.push({ x, y, angle: 0 });
  }
  let timer = life;
  return {
    update(dt=1) {
      hunters.forEach(h => {
        const dx = player.x - h.x, dy = player.y - h.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.5) {
          h.x += (dx / dist) * spd * dt;
          h.y += (dy / dist) * spd * dt;
          h.angle = Math.atan2(dy, dx);
        }
        h.x = clamp(h.x, AX + 2, AX + AW - 2);
        h.y = clamp(h.y, AY + 2, AY + AH - 2);
      });
      timer -= dt;
      return timer <= 0;
    },
    draw() {
      ctx.fillStyle = '#fff';
      hunters.forEach(h => {
        ctx.save();
        ctx.translate(h.x, h.y);
        ctx.rotate(h.angle);
        ctx.beginPath();
        ctx.moveTo(sz, 0);
        ctx.lineTo(-sz * 0.7, -sz * 0.6);
        ctx.lineTo(-sz * 0.7,  sz * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });
    },
    collide() {
      if (invincible > 0) return false;
      return hunters.some(h => Math.hypot(player.x - h.x, player.y - h.y) < sz * 0.8 + player.r);
    }
  };
}


// ── 6. Rotating cross — + shape spins from center, safe zone at center ─────
// ── 7. Closing walls — two walls squeeze from both sides, gap in center ─────
function makeClosingWalls() {
  const t = D();
  const horizontal = Math.random() < 0.5;
  const minGap = lerp(68, 44, t);
  // Gap is always at the arena midpoint — walls close symmetrically so there's no snap
  const mid = horizontal ? ACY : ACX;
  const gapA = mid - minGap / 2;
  const gapB = mid + minGap / 2;
  const spd = lerp(0.3, 1.0, t);
  let a = horizontal ? AY : AX;
  let b = horizontal ? AY + AH : AX + AW;
  let phase = 'close', holdTimer = 90;
  return {
    update(dt=1) {
      if (phase === 'close') {
        a = Math.min(a + spd * dt, gapA);
        b = Math.max(b - spd * dt, gapB);
        if (a >= gapA && b <= gapB) phase = 'hold';
      } else if (phase === 'hold') {
        holdTimer -= dt;
        if (holdTimer <= 0) phase = 'open';
      } else {
        a -= spd * 1.6 * dt; b += spd * 1.6 * dt;
        if (horizontal ? a < AY - 10 : a < AX - 10) return true;
      }
      return false;
    },
    draw() {
      ctx.fillStyle = '#fff';
      if (horizontal) {
        if (a > AY)      ctx.fillRect(AX, AY, AW, a - AY);
        if (b < AY + AH) ctx.fillRect(AX, b, AW, AY + AH - b);
      } else {
        if (a > AX)      ctx.fillRect(AX, AY, a - AX, AH);
        if (b < AX + AW) ctx.fillRect(b, AY, AX + AW - b, AH);
      }
    },
    collide() {
      if (invincible > 0 || phase === 'open') return false;
      if (horizontal) {
        if (player.y - player.r < a && a > AY + 2) return true;
        if (player.y + player.r > b && b < AY + AH - 2) return true;
      } else {
        if (player.x - player.r < a && a > AX + 2) return true;
        if (player.x + player.r > b && b < AX + AW - 2) return true;
      }
      return false;
    }
  };
}

// ── 8. Grid sweep — 4×4 grid slides down, one safe column ─────────────────
function makeGridSweep() {
  const t = D();
  const cols = 4, rows = 4;
  const cellW = AW / cols, cellH = AH / rows;
  const safeCol = rndInt(0, cols - 1);
  const sz = lerp(0.55, 0.78, t);
  const spd = lerp(0.6, 1.8, t);
  let y = AY - AH;
  const cells = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      if (c !== safeCol)
        cells.push({ cx: AX + c * cellW + cellW/2, cy: AY + r * cellH + cellH/2, w: cellW*sz, h: cellH*sz });
  return {
    update(dt=1) { y += spd * dt; return y > AY + AH + 20; },
    draw() {
      const off = y - AY;
      ctx.fillStyle = '#fff';
      cells.forEach(c => ctx.fillRect(c.cx - c.w/2, c.cy - c.h/2 + off, c.w, c.h));
    },
    collide() {
      if (invincible > 0) return false;
      const off = y - AY;
      return cells.some(c => rectHit(player.x, player.y, player.r, c.cx-c.w/2, c.cy-c.h/2+off, c.w, c.h));
    }
  };
}

// ── 9. Corner beams — diagonal beams from 3 corners, one corner safe ───────
// ── 10. Checkerboard — alternating tiles fill arena, player must dodge ──────
// Two alternating sets of tiles; each set appears then disappears,
// forcing the player to hop between safe squares.
function makeCheckerboard() {
  const t = D();
  const cols = 4, rows = 4;
  const cellW = AW / cols, cellH = AH / rows;
  const solidDur = Math.floor(lerp(44, 20, t));
  const graceDur = 28;
  const totalPhases = rndInt(3, 6);
  let phaseCount = 0;
  let phase = 'grace'; // start with grace so player isn't insta-hit
  let timer = graceDur;
  let setA = true;
  const pad = 2;

  function isSetA(c, r) { return (c + r) % 2 === 0; }

  return {
    update(dt=1) {
      timer -= dt;
      if (timer <= 0) {
        if (phase === 'solid') {
          // Switch to grace period
          setA = !setA;
          phase = 'grace';
          timer = graceDur;
          if (++phaseCount >= totalPhases) return true;
        } else {
          phase = 'solid';
          timer = solidDur;
        }
      }
      return false;
    },
    draw() {
      if (phase === 'grace') {
        // Show upcoming solid set as halftone so player knows where to move
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < cols; c++)
            if (isSetA(c, r) === setA)
              halftone(AX + c*cellW + pad, AY + r*cellH + pad, cellW - pad*2, cellH - pad*2, 5);
        return;
      }
      ctx.fillStyle = '#fff';
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++)
          if (isSetA(c, r) === setA)
            ctx.fillRect(AX + c*cellW + pad, AY + r*cellH + pad, cellW - pad*2, cellH - pad*2);
    },
    collide() {
      if (invincible > 0 || phase === 'grace') return false;
      const col = Math.floor((player.x - AX) / cellW);
      const row = Math.floor((player.y - AY) / cellH);
      if (col < 0 || col >= cols || row < 0 || row >= rows) return false;
      return isSetA(col, row) === setA;
    }
  };
}

// ── 11. Shrinking squares — 7 successive square outlines each with a random missing edge ──
function makeOpenSquares() {
  const t = D();
  const thick = 6;
  const spd = lerp(0.6, 1.6, t);
  const totalSquares = 3;
  const spawnInterval = 120; // next square starts 2s after the previous one started

  const missingEdges = Array.from({ length: totalSquares }, () => rndInt(0, 3));

  // Each square tracks its own size independently
  const startSize = Math.max(AW, AH) + thick * 2;
  const squares = [{ size: startSize, active: true }];
  let spawnTimer = spawnInterval;
  let spawned = 1;
  let done = false;

  return {
    update(dt=1) {
      // Spawn next square after interval
      if (spawned < totalSquares) {
        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          squares.push({ size: startSize, active: true });
          spawned++;
          spawnTimer = spawnInterval;
        }
      }

      // Shrink all active squares
      squares.forEach(s => {
        if (!s.active) return;
        s.size -= spd * dt;
        if (s.size <= thick) { s.size = thick; s.active = false; }
      });

      // Done when all squares spawned and finished shrinking
      if (spawned >= totalSquares && squares.every(s => !s.active)) return true;
      return false;
    },
    draw() {
      squares.forEach((s, i) => {
        if (!s.active && s.size <= thick) return; // fully collapsed, skip
        const cx = ACX, cy = ACY;
        const half = s.size / 2;
        const missing = missingEdges[i];
        ctx.fillStyle = '#fff';
        if (missing !== 0) ctx.fillRect(cx - half, cy - half, s.size, thick);
        if (missing !== 2) ctx.fillRect(cx - half, cy + half - thick, s.size, thick);
        if (missing !== 3) ctx.fillRect(cx - half, cy - half + thick, thick, s.size - thick * 2);
        if (missing !== 1) ctx.fillRect(cx + half - thick, cy - half + thick, thick, s.size - thick * 2);
      });
    },
    collide() {
      if (invincible > 0) return false;
      return squares.some((s, i) => {
        if (!s.active) return false;
        const cx = ACX, cy = ACY, half = s.size / 2;
        const px = player.x, py = player.y, pr = player.r;
        const missing = missingEdges[i];
        if (missing !== 0 && rectHit(px, py, pr, cx - half, cy - half, s.size, thick)) return true;
        if (missing !== 2 && rectHit(px, py, pr, cx - half, cy + half - thick, s.size, thick)) return true;
        if (missing !== 3 && rectHit(px, py, pr, cx - half, cy - half + thick, thick, s.size - thick * 2)) return true;
        if (missing !== 1 && rectHit(px, py, pr, cx + half - thick, cy - half + thick, thick, s.size - thick * 2)) return true;
        return false;
      });
    }
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// SCHEDULER
// ═══════════════════════════════════════════════════════════════════════════
function getInterval() { return lerp(240, 80, D()); }

// Attacks that can run simultaneously with others
const STACKABLE = new Set([makeHBar, makeHomingTriangle, makeDiagonalSquares]);

function spawnAttack() {
  let pool;
  if (attackCount < 5) {
    // First 5 attacks: simple intro pool, always solo
    if (attacks.length !== 0) return;
    pool = [makeHBar, makeDiagonalSquares, makeHomingTriangle, makeClosingWalls];
  } else {
    // Full pool
    pool = [makeHBar, makeDiagonalSquares, makeReflectingBeam, makeHomingTriangle, makeClosingWalls];
    if (surviveTime > 15) pool.push(makeOpenSquares);
    if (surviveTime > 20) pool.push(makeCheckerboard);
  }

  // If there's already an exclusive attack running, don't spawn anything
  const hasExclusive = attacks.some(a => !a.stackable);
  if (hasExclusive) return;

  let factory, tries = 0;
  do {
    factory = pool[rndInt(0, pool.length - 1)];
    tries++;
  } while (factory.name === lastAttack && pool.length > 1 && tries < 6);

  // Exclusive attacks require a clear arena
  const isStackable = STACKABLE.has(factory);
  if (!isStackable && attacks.length !== 0) return;

  lastAttack = factory.name;
  attackCount++;

  const atk = factory();
  atk.stackable = isStackable;
  attacks.push(atk);
}

// ═══════════════════════════════════════════════════════════════════════════
// GAME CONTROL
// ═══════════════════════════════════════════════════════════════════════════
function startGame() {
  state = 'playing'; frame = 0; surviveTime = 0; hp = 3;
  attacks = []; particles = []; screenShake = 0; invincible = 0;
  attackTimer = 105; lastAttack = ''; attackCount = 0;
  btLine = 0; btPhase = 'in'; btTimer = BT_IN;
  player.x = ACX; player.y = ACY;
  document.getElementById('overlay').classList.add('hidden');
  document.getElementById('msg').style.opacity = '0';
  document.getElementById('msg').textContent = '';
  updateHUD();
}

function takeDamage() {
  hp--; invincible = 100; screenShake = 8;
  burst(player.x, player.y, 14, 2.5);
  document.getElementById('hpDisplay').style.opacity = '0.15';
  setTimeout(() => document.getElementById('hpDisplay').style.opacity = '1', 250);
  updateHUD();
  if (hp <= 0) endGame();
}

function endGame() {
  state = 'dead';
  burst(player.x, player.y, 30, 4);
  document.getElementById('overlay').classList.remove('hidden');
  document.getElementById('ovTitle').textContent = 'YOU DIED';
  document.getElementById('ovFlavor').textContent = '* but it refused.';
  document.getElementById('ovScore').style.display = 'block';
  document.getElementById('ovScore').textContent = Math.floor(surviveTime) + '';
  document.getElementById('ovScoreLabel').style.display = 'block';
  document.getElementById('startBtn').textContent = '* TRY AGAIN';
}

// ═══════════════════════════════════════════════════════════════════════════
// UPDATE
// ═══════════════════════════════════════════════════════════════════════════
function update(dt = 1) {
  if (state !== 'playing') return;
  frame += dt; surviveTime = frame / TARGET_FPS;
  if (screenShake > 0) screenShake *= Math.pow(0.78, dt);
  if (invincible > 0) invincible -= dt;

  updateBattleText(dt);

  if (keys['ArrowLeft']  || keys['KeyA']) player.x -= player.speed * dt;
  if (keys['ArrowRight'] || keys['KeyD']) player.x += player.speed * dt;
  if (keys['ArrowUp']    || keys['KeyW']) player.y -= player.speed * dt;
  if (keys['ArrowDown']  || keys['KeyS']) player.y += player.speed * dt;
  player.x = clamp(player.x, AX + player.r + 1, AX + AW - player.r - 1);
  player.y = clamp(player.y, AY + player.r + 1, AY + AH - player.r - 1);

  attackTimer -= dt;
  if (attackTimer <= 0) { spawnAttack(); attackTimer = getInterval(); }

  const prevCount = attacks.length;
  attacks = attacks.filter(a => {
    const done = a.update(dt);
    if (!done && a.collide()) takeDamage();
    return !done && state === 'playing';
  });
  // Breathing gap only after all attacks clear
  if (prevCount > 0 && attacks.length === 0) {
    attackTimer = Math.max(attackTimer, 90);
  }

  particles = particles.filter(p => {
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= Math.pow(0.9, dt); p.vy *= Math.pow(0.9, dt);
    p.life -= p.decay * dt; return p.life > 0;
  });

  updateHUD();
}

// ═══════════════════════════════════════════════════════════════════════════
// DRAW
// ═══════════════════════════════════════════════════════════════════════════
function drawHeart(x, y, r, color) {
  ctx.fillStyle = color || '#fff';
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r*1.3, y - r*0.3, x - r*2.1, y + r*0.5, x, y + r*2.1);
  ctx.bezierCurveTo(x + r*2.1, y + r*0.5, x + r*1.3, y - r*0.3, x, y + r*0.9);
  ctx.fill();
}

function draw() {
  ctx.save();
  if (screenShake > 0) ctx.translate(rnd(-screenShake, screenShake)*0.5, rnd(-screenShake, screenShake)*0.5);

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  if (state === 'playing' || state === 'dead') {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.strokeRect(AX, AY, AW, AH);

    ctx.save();
    ctx.beginPath();
    ctx.rect(AX + 2, AY + 2, AW - 4, AH - 4);
    ctx.clip();
    attacks.forEach(a => a.draw());
    ctx.restore();

    particles.forEach(p => {
      ctx.save();
      ctx.globalAlpha = p.life;
      ctx.fillStyle = '#fff';
      const s = p.size * p.life;
      ctx.fillRect(p.x - s/2, p.y - s/2, s, s);
      ctx.restore();
    });

    if (state === 'playing') {
      const vis = invincible <= 0 || Math.floor(invincible / 6) % 2 === 0;
      if (vis) drawHeart(player.x, player.y - player.r * 0.6, player.r);
    }
  }

  ctx.restore();
}

let lastTime = 0;
const TARGET_FPS = 60;

function loop(ts) {
  const dt = Math.min((ts - lastTime) / (1000 / TARGET_FPS), 3); // cap at 3 frames to handle tab switching
  lastTime = ts;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(ts => { lastTime = ts; requestAnimationFrame(loop); });

document.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code)) e.preventDefault();
  if (e.code === 'Space') {
    e.preventDefault();
    if (state === 'menu' || state === 'dead') startGame();
  }
});
document.addEventListener('keyup', e => { keys[e.code] = false; });
document.getElementById('startBtn').addEventListener('click', startGame);
loop();
