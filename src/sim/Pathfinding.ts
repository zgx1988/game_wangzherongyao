import { MAP_SIZE, MAP_WALLS, pointInOrientedBox } from './constants';
import { Vec2 } from './types';

const CELL = 3; // 3x3 world units per cell -> 80x80 grid on 240x240 map (<0.5ms A*)
const COLS = Math.floor(MAP_SIZE / CELL);
const ROWS = Math.floor(MAP_SIZE / CELL);

let blockedGrid: Uint8Array | null = null;

function ensureGrid(): Uint8Array {
  if (blockedGrid) return blockedGrid;
  const grid = new Uint8Array(COLS * ROWS);
  const pad = 1.45;
  for (let gz = 0; gz < ROWS; gz++) {
    const wz = (gz + 0.5) * CELL;
    for (let gx = 0; gx < COLS; gx++) {
      const wx = (gx + 0.5) * CELL;
      if (wx < 3 || wx > MAP_SIZE - 3 || wz < 3 || wz > MAP_SIZE - 3) {
        grid[gz * COLS + gx] = 1;
        continue;
      }
      for (const wall of MAP_WALLS) {
        if (pointInOrientedBox(wx, wz, wall.x, wall.z, wall.w * 0.5 + pad, wall.d * 0.5 + pad, wall.rot)) {
          grid[gz * COLS + gx] = 1;
          break;
        }
      }
    }
  }
  blockedGrid = grid;
  return grid;
}

function clampCell(v: number): number {
  return Math.max(0, Math.min(COLS - 1, Math.floor(v / CELL)));
}

function nearestWalkable(grid: Uint8Array, gx: number, gz: number): [number, number] {
  if (grid[gz * COLS + gx] === 0) return [gx, gz];
  for (let r = 1; r <= 6; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx >= 0 && nx < COLS && nz >= 0 && nz < ROWS && grid[nz * COLS + nx] === 0) {
          return [nx, nz];
        }
      }
    }
  }
  return [gx, gz];
}

function hasLineOfSight(grid: Uint8Array, a: Vec2, b: Vec2): boolean {
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(2, Math.ceil(dist / 1.4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const wx = a.x + (b.x - a.x) * t;
    const wz = a.z + (b.z - a.z) * t;
    const gx = clampCell(wx);
    const gz = clampCell(wz);
    if (grid[gz * COLS + gx] === 1) return false;
  }
  return true;
}

export function findPath(startX: number, startZ: number, endX: number, endZ: number): Vec2[] {
  const grid = ensureGrid();
  const startPt: Vec2 = { x: startX, z: startZ };
  const endPt: Vec2 = { x: endX, z: endZ };

  // Fast path: straight unobstructed line!
  if (hasLineOfSight(grid, startPt, endPt)) {
    return [endPt];
  }

  const [sx, sz] = nearestWalkable(grid, clampCell(startX), clampCell(startZ));
  const [ex, ez] = nearestWalkable(grid, clampCell(endX), clampCell(endZ));
  const startIdx = sz * COLS + sx;
  const endIdx = ez * COLS + ex;
  if (startIdx === endIdx) return [endPt];

  const total = COLS * ROWS;
  const gScore = new Float32Array(total);
  gScore.fill(1e9);
  const fScore = new Float32Array(total);
  fScore.fill(1e9);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);

  const open: number[] = [startIdx];
  gScore[startIdx] = 0;
  fScore[startIdx] = Math.hypot(ex - sx, ez - sz);
  inOpen[startIdx] = 1;

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [1, -1, 1.414],
    [-1, 1, 1.414],
    [-1, -1, 1.414],
  ];

  let found = false;
  let guard = 0;

  while (open.length > 0 && guard++ < 3600) {
    // Pick lowest fScore
    let bestPos = 0;
    let bestVal = fScore[open[0]];
    for (let i = 1; i < open.length; i++) {
      const fv = fScore[open[i]];
      if (fv < bestVal) {
        bestVal = fv;
        bestPos = i;
      }
    }
    const cur = open[bestPos];
    open[bestPos] = open[open.length - 1];
    open.pop();
    inOpen[cur] = 0;

    if (cur === endIdx) {
      found = true;
      break;
    }
    closed[cur] = 1;

    const cx = cur % COLS;
    const cz = (cur - cx) / COLS;

    for (let d = 0; d < dirs.length; d++) {
      const nx = cx + dirs[d][0];
      const nz = cz + dirs[d][1];
      if (nx < 0 || nx >= COLS || nz < 0 || nz >= ROWS) continue;
      const nIdx = nz * COLS + nx;
      if (closed[nIdx] || grid[nIdx] === 1) continue;

      // Prevent diagonal corner clipping
      if (dirs[d][0] !== 0 && dirs[d][1] !== 0) {
        if (grid[cz * COLS + nx] === 1 || grid[nz * COLS + cx] === 1) continue;
      }

      const tentative = gScore[cur] + dirs[d][2];
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = cur;
        gScore[nIdx] = tentative;
        fScore[nIdx] = tentative + Math.hypot(ex - nx, ez - nz);
        if (!inOpen[nIdx]) {
          open.push(nIdx);
          inOpen[nIdx] = 1;
        }
      }
    }
  }

  if (!found) {
    return [endPt];
  }

  // Reconstruct raw points
  const raw: Vec2[] = [];
  let cur = endIdx;
  while (cur !== -1 && cur !== startIdx) {
    const cx = cur % COLS;
    const cz = (cur - cx) / COLS;
    raw.push({ x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL });
    cur = cameFrom[cur];
  }
  raw.reverse();
  if (raw.length > 0) {
    raw[raw.length - 1] = endPt;
  } else {
    raw.push(endPt);
  }

  // Smooth line-of-sight string-pulling!
  const smoothed: Vec2[] = [];
  let anchor: Vec2 = startPt;
  let i = 0;
  while (i < raw.length) {
    let furthest = i;
    for (let j = raw.length - 1; j > i; j--) {
      if (hasLineOfSight(grid, anchor, raw[j])) {
        furthest = j;
        break;
      }
    }
    smoothed.push(raw[furthest]);
    anchor = raw[furthest];
    i = furthest + 1;
  }
  return smoothed;
}

// Compute multi-segment route (e.g. Hero -> Via Landmark -> Final Target!)
export function buildPlannedRoute(startX: number, startZ: number, stops: Vec2[]): Vec2[] {
  const full: Vec2[] = [];
  let cx = startX;
  let cz = startZ;
  for (const s of stops) {
    if (Math.hypot(s.x - cx, s.z - cz) < 2) continue;
    const seg = findPath(cx, cz, s.x, s.z);
    for (const pt of seg) full.push(pt);
    cx = s.x;
    cz = s.z;
  }
  return full.length > 0 ? full : stops;
}
