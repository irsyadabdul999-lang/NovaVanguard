// ─────────────────────────────────────────────────────────────────────────────
//  NOVA VANGUARD — Procedural Texture Generator (Canvas 2D, no assets)
//
//  Everything is synthesized at runtime from deterministic noise and cached in
//  a module-level Map, so repeated calls hand back the same THREE.Texture.
//  No DOM access happens at import time; canvases are created lazily on demand.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

type RGB = readonly [number, number, number];

const ANISOTROPY = 4;
const cache = new Map<string, THREE.Texture>();

// ── Deterministic randomness & periodic value noise ─────────────────────────

/** mulberry32 PRNG — tiny, fast, seedable. Returns floats in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** State-free lattice hash → [0, 1). */
function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Tileable value noise: lattice wraps every `period` cells. */
function valueNoise(x: number, y: number, period: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const wrap = (i: number): number => ((i % period) + period) % period;
  const xa = wrap(x0);
  const xb = wrap(x0 + 1);
  const ya = wrap(y0);
  const yb = wrap(y0 + 1);
  const a = hash2(xa, ya, seed);
  const b = hash2(xb, ya, seed);
  const c = hash2(xa, yb, seed);
  const d = hash2(xb, yb, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Tileable fBm. `u`/`v` in 0..1 across the texture; `cells` = lattice cells per octave-1 edge. Returns 0..1. */
function fbm(u: number, v: number, cells: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let period = cells;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(u * period, v * period, period, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function toByte(v: number): number {
  return Math.round(clamp01(v) * 255);
}

/** h in 0..360, s/v in 0..1 → RGB 0..255. */
function hsvToRgb(h: number, s: number, v: number): RGB {
  const hp = (((h % 360) + 360) % 360) / 60;
  const i = Math.floor(hp);
  const f = hp - i;
  const p = v * (1 - s);
  const q = v * (1 - s * f);
  const t = v * (1 - s * (1 - f));
  let r = v;
  let g = v;
  let b = v;
  switch (i % 6) {
    case 0: g = t; b = p; break;
    case 1: r = q; b = p; break;
    case 2: r = p; b = t; break;
    case 3: r = p; g = q; break;
    case 4: r = t; g = p; break;
    default: g = p; b = q; break;
  }
  return [r * 255, g * 255, b * 255];
}

// ── Canvas helpers ───────────────────────────────────────────────────────────

interface CanvasPair {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

function createCanvas(size: number): CanvasPair | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function toTexture(canvas: HTMLCanvasElement | null, srgb: boolean, repeat: boolean): THREE.Texture {
  if (!canvas) return new THREE.Texture();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = ANISOTROPY;
  tex.needsUpdate = true;
  return tex;
}

/** Only real canvas textures are cached; blank fallbacks (no canvas available) are never stored. */
function cacheIfReal(key: string, tex: THREE.Texture): THREE.Texture {
  if (tex instanceof THREE.CanvasTexture) cache.set(key, tex);
  return tex;
}

function cached(key: string, build: () => THREE.Texture): THREE.Texture {
  const existing = cache.get(key);
  if (existing) return existing;
  return cacheIfReal(key, build());
}

function normalizedSize(size: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(size)) return fallback;
  return Math.min(max, Math.max(min, Math.round(size)));
}

/**
 * Draw into a fresh `size`×`size` canvas and wrap it as a THREE.CanvasTexture.
 * Color maps (srgb=true) get SRGBColorSpace; data maps keep NoColorSpace. Uses RepeatWrapping.
 * Not cached — callers manage lifetime (or go through the cached builders below).
 */
export function canvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  srgb = true,
): THREE.Texture {
  const pair = createCanvas(size);
  if (pair) draw(pair.ctx, size);
  return toTexture(pair ? pair.canvas : null, srgb, true);
}

// ── LRU cache for dynamic ship color maps + full teardown ────────────────────

const SHIP_LRU_MAX = 24;
const shipColorLru = new Map<string, { bodyMap: THREE.Texture; accentMap: THREE.Texture }>();

/** Dispose every cached texture (call on engine teardown). The next call regenerates lazily. */
export function disposeTextureCache(): void {
  for (const tex of cache.values()) tex.dispose();
  cache.clear();
  for (const entry of shipColorLru.values()) {
    entry.bodyMap.dispose();
    entry.accentMap.dispose();
  }
  shipColorLru.clear();
}

/** Synthesize a tileable tangent-space normal map from a scalar height field in Float32Array. */
export function heightToNormalTexture(height: Float32Array, size: number, strength = 2.6): THREE.Texture {
  const pair = createCanvas(size);
  if (!pair) return new THREE.Texture();
  const img = pair.ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const yu = (y - 1 + size) % size;
    const yd = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xl = (x - 1 + size) % size;
      const xr = (x + 1) % size;
      const hL = height[y * size + xl];
      const hR = height[y * size + xr];
      const hU = height[yu * size + x];
      const hD = height[yd * size + x];
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const p = (y * size + x) * 4;
      d[p] = toByte((dx * invLen) * 0.5 + 0.5);
      d[p + 1] = toByte((dy * invLen) * 0.5 + 0.5);
      d[p + 2] = toByte(invLen * 0.5 + 0.5);
      d[p + 3] = 255;
    }
  }
  pair.ctx.putImageData(img, 0, 0);
  return toTexture(pair.canvas, false, true);
}

// ── Rock ────────────────────────────────────────────────────────────────────

interface Crater { x: number; y: number; r: number; depth: number; }

/**
 * Grey-brown cratered rock. All maps derive from one height field:
 *  map (sRGB)      – grey-brown stone, darker crater bowls
 *  bumpMap (data)  – grey-scale height
 *  normalMap       – tangent-space surface normals
 *  roughnessMap    – rough stone, slightly smoother crater floors
 *  aoMap           – baked crater & crevice occlusion
 */
export function makeRockTextures(size = 256): {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
} {
  const s = normalizedSize(size, 32, 1024, 256);
  const keys = [`rock:${s}:map`, `rock:${s}:bump`, `rock:${s}:normal`, `rock:${s}:rough`, `rock:${s}:ao`] as const;
  if (!keys.every((k) => cache.has(k))) {
    const built = buildRock(s);
    cacheIfReal(keys[0], built.map);
    cacheIfReal(keys[1], built.bumpMap);
    cacheIfReal(keys[2], built.normalMap);
    cacheIfReal(keys[3], built.roughnessMap);
    cacheIfReal(keys[4], built.aoMap);
    if (!cache.has(keys[0])) return built;
  }
  return {
    map: cache.get(keys[0])!,
    bumpMap: cache.get(keys[1])!,
    normalMap: cache.get(keys[2])!,
    roughnessMap: cache.get(keys[3])!,
    aoMap: cache.get(keys[4])!,
  };
}

function buildRock(size: number): {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
} {
  const rng = mulberry32(90210);
  const craters: Crater[] = [];
  const count = Math.round(18 * Math.max(0.5, size / 256));
  for (let i = 0; i < count; i++) {
    craters.push({ x: rng() * size, y: rng() * size, r: size * (0.035 + rng() * 0.12), depth: 0.25 + rng() * 0.55 });
  }
  const n = size * size;
  const height = new Float32Array(n);
  const bowl = new Float32Array(n);
  let hMin = Infinity;
  let hMax = -Infinity;
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const u = x / size;
      const v = y / size;
      const base = fbm(u, v, 4, 5, 11);
      const detail = fbm(u, v, 24, 2, 23);
      let h = base * 0.72 + detail * 0.28;
      let bowlAcc = 0;
      for (let c = 0; c < craters.length; c++) {
        const cr = craters[c];
        let dx = Math.abs(x - cr.x);
        if (dx > half) dx = size - dx;
        let dy = Math.abs(y - cr.y);
        if (dy > half) dy = size - dy;
        const d = Math.sqrt(dx * dx + dy * dy) / cr.r;
        if (d < 1) {
          const t = 1 - d;
          h -= cr.depth * t * t * 0.55;
          if (t > bowlAcc) bowlAcc = t;
        } else if (d < 1.3) {
          const t = (d - 1) / 0.3;
          h += cr.depth * 0.35 * (1 - t) * Math.exp(-3 * t); // raised rim
        }
      }
      height[i] = h;
      bowl[i] = bowlAcc;
      if (h < hMin) hMin = h;
      if (h > hMax) hMax = h;
    }
  }

  const mapC = createCanvas(size);
  const bumpC = createCanvas(size);
  const roughC = createCanvas(size);
  const aoC = createCanvas(size);
  if (!mapC || !bumpC || !roughC || !aoC) {
    return {
      map: new THREE.Texture(),
      bumpMap: new THREE.Texture(),
      normalMap: new THREE.Texture(),
      roughnessMap: new THREE.Texture(),
      aoMap: new THREE.Texture(),
    };
  }
  const mapImg = mapC.ctx.createImageData(size, size);
  const bumpImg = bumpC.ctx.createImageData(size, size);
  const roughImg = roughC.ctx.createImageData(size, size);
  const aoImg = aoC.ctx.createImageData(size, size);
  const md = mapImg.data;
  const bd = bumpImg.data;
  const rd = roughImg.data;
  const ad = aoImg.data;
  const normH = new Float32Array(n);
  const rockA: RGB = [70, 60, 52];
  const rockB: RGB = [172, 160, 146];
  const rockDark: RGB = [42, 35, 31];
  const span = Math.max(1e-6, hMax - hMin);

  for (let i = 0; i < n; i++) {
    const hn = (height[i] - hMin) / span;
    normH[i] = hn;
    const b = bowl[i] * 0.45;
    const p = i * 4;
    md[p] = toByte(mix(mix(rockA[0], rockB[0], hn), rockDark[0], b) / 255);
    md[p + 1] = toByte(mix(mix(rockA[1], rockB[1], hn), rockDark[1], b) / 255);
    md[p + 2] = toByte(mix(mix(rockA[2], rockB[2], hn), rockDark[2], b) / 255);
    md[p + 3] = 255;
    const g = toByte(hn);
    bd[p] = g;
    bd[p + 1] = g;
    bd[p + 2] = g;
    bd[p + 3] = 255;
    const r = toByte(0.8 + (1 - hn) * 0.18 - bowl[i] * 0.12);
    rd[p] = r;
    rd[p + 1] = r;
    rd[p + 2] = r;
    rd[p + 3] = 255;
    const ao = toByte(clamp01(0.54 + hn * 0.46 - bowl[i] * 0.28));
    ad[p] = ao;
    ad[p + 1] = ao;
    ad[p + 2] = ao;
    ad[p + 3] = 255;
  }
  mapC.ctx.putImageData(mapImg, 0, 0);
  bumpC.ctx.putImageData(bumpImg, 0, 0);
  roughC.ctx.putImageData(roughImg, 0, 0);
  aoC.ctx.putImageData(aoImg, 0, 0);
  return {
    map: toTexture(mapC.canvas, true, true),
    bumpMap: toTexture(bumpC.canvas, false, true),
    normalMap: heightToNormalTexture(normH, size, 3.8),
    roughnessMap: toTexture(roughC.canvas, false, true),
    aoMap: toTexture(aoC.canvas, false, true),
  };
}

// ── Crystal ──────────────────────────────────────────────────────────────────

/** Golden faceted crystal maps (`map`, `normalMap`, `roughnessMap`). */
export function makeCrystalTextures(): { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture } {
  const keys = ['crystal:map', 'crystal:normal', 'crystal:rough'] as const;
  if (!keys.every((k) => cache.has(k))) {
    const built = buildCrystal();
    cacheIfReal(keys[0], built.map);
    cacheIfReal(keys[1], built.normalMap);
    cacheIfReal(keys[2], built.roughnessMap);
    if (!cache.has(keys[0])) return built;
  }
  return {
    map: cache.get(keys[0])!,
    normalMap: cache.get(keys[1])!,
    roughnessMap: cache.get(keys[2])!,
  };
}

/** Golden faceted crystal albedo (kept for backwards compatibility). */
export function makeCrystalTexture(): THREE.Texture {
  return makeCrystalTextures().map;
}

function buildCrystal(): { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture } {
  const size = 256;
  const pair = createCanvas(size);
  const hPair = createCanvas(size);
  const rPair = createCanvas(size);
  if (!pair || !hPair || !rPair) {
    return { map: new THREE.Texture(), normalMap: new THREE.Texture(), roughnessMap: new THREE.Texture() };
  }
  const { canvas, ctx } = pair;
  const hCtx = hPair.ctx;
  const rCtx = rPair.ctx;

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#ffe9a3');
  grad.addColorStop(0.45, '#e9b62e');
  grad.addColorStop(1, '#a0670c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#363636';
  rCtx.fillRect(0, 0, size, size);

  const rng = mulberry32(4242);
  for (let i = 0; i < 30; i++) {
    const pts: Array<[number, number]> = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < 3; k++) {
      const p: [number, number] = [rng() * size, rng() * size];
      pts.push(p);
      minX = Math.min(minX, p[0]);
      maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]);
      maxY = Math.max(maxY, p[1]);
    }
    const light = rng() > 0.45;
    const alpha = 0.06 + rng() * 0.2;
    const facetLevel = Math.round(90 + rng() * 140);
    const roughLevel = Math.round(32 + rng() * 56);
    ctx.fillStyle = light ? `rgba(255,255,235,${alpha.toFixed(3)})` : `rgba(70,38,0,${alpha.toFixed(3)})`;
    ctx.strokeStyle = light ? 'rgba(255,255,240,0.28)' : 'rgba(60,30,0,0.25)';
    ctx.lineWidth = 1;
    hCtx.fillStyle = `rgb(${facetLevel},${facetLevel},${facetLevel})`;
    hCtx.strokeStyle = '#303030';
    hCtx.lineWidth = 1.5;
    rCtx.fillStyle = `rgb(${roughLevel},${roughLevel},${roughLevel})`;
    rCtx.strokeStyle = '#5a5a5a';
    rCtx.lineWidth = 1.5;

    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        if (maxX + ox * size < 0 || minX + ox * size > size || maxY + oy * size < 0 || minY + oy * size > size) continue;
        for (const c of [ctx, hCtx, rCtx]) {
          c.beginPath();
          c.moveTo(pts[0][0] + ox * size, pts[0][1] + oy * size);
          c.lineTo(pts[1][0] + ox * size, pts[1][1] + oy * size);
          c.lineTo(pts[2][0] + ox * size, pts[2][1] + oy * size);
          c.closePath();
          c.fill();
          c.stroke();
        }
      }
    }
  }
  const glow = ctx.createRadialGradient(size * 0.5, size * 0.45, 0, size * 0.5, size * 0.5, size * 0.6);
  glow.addColorStop(0, 'rgba(255,252,225,0.42)');
  glow.addColorStop(0.5, 'rgba(255,220,120,0.12)');
  glow.addColorStop(1, 'rgba(255,200,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  const hData = hCtx.getImageData(0, 0, size, size).data;
  const hField = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) hField[i] = hData[i * 4] / 255;

  return {
    map: toTexture(canvas, true, true),
    normalMap: heightToNormalTexture(hField, size, 3.0),
    roughnessMap: toTexture(rPair.canvas, false, true),
  };
}

// ── Magma ────────────────────────────────────────────────────────────────────

/**
 * Dark basalt crust with glowing lava cracks (Voronoi cell edges, tileable).
 *  map          – crust + orange lava in the cracks
 *  emissiveMap  – cracks bright on black
 *  normalMap    – recessed molten fissures
 *  roughnessMap – matte basalt crust vs glassy lava
 */
export function makeMagmaTextures(): {
  map: THREE.Texture;
  emissiveMap: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
} {
  const keys = ['magma:map', 'magma:emissive', 'magma:normal', 'magma:rough'] as const;
  if (!keys.every((k) => cache.has(k))) {
    const built = buildMagma();
    cacheIfReal(keys[0], built.map);
    cacheIfReal(keys[1], built.emissiveMap);
    cacheIfReal(keys[2], built.normalMap);
    cacheIfReal(keys[3], built.roughnessMap);
    if (!cache.has(keys[0])) return built;
  }
  return {
    map: cache.get(keys[0])!,
    emissiveMap: cache.get(keys[1])!,
    normalMap: cache.get(keys[2])!,
    roughnessMap: cache.get(keys[3])!,
  };
}

function buildMagma(): {
  map: THREE.Texture;
  emissiveMap: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
} {
  const size = 256;
  const rng = mulberry32(777);
  const seeds: Array<[number, number]> = [];
  for (let i = 0; i < 34; i++) seeds.push([rng() * size, rng() * size]);
  const half = size / 2;
  const n = size * size;
  const crack = new Float32Array(n);
  const crust = new Float32Array(n);
  const height = new Float32Array(n);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      let d1 = Infinity;
      let d2 = Infinity;
      for (let k = 0; k < seeds.length; k++) {
        let dx = Math.abs(x - seeds[k][0]);
        if (dx > half) dx = size - dx;
        let dy = Math.abs(y - seeds[k][1]);
        if (dy > half) dy = size - dy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) { d2 = d1; d1 = d; }
        else if (d < d2) d2 = d;
      }
      const u = x / size;
      const v = y / size;
      const wobble = (fbm(u, v, 8, 3, 301) - 0.5) * 6;
      const width = 2.2 + fbm(u, v, 6, 2, 303) * 2.6;
      const crk = 1 - smoothstep(0, width, d2 - d1 + wobble);
      const crs = fbm(u, v, 5, 5, 305);
      crack[i] = crk;
      crust[i] = crs;
      height[i] = 0.35 + crs * 0.65 - crk * 0.85;
    }
  }

  const mapC = createCanvas(size);
  const emC = createCanvas(size);
  const roughC = createCanvas(size);
  if (!mapC || !emC || !roughC) {
    return {
      map: new THREE.Texture(),
      emissiveMap: new THREE.Texture(),
      normalMap: new THREE.Texture(),
      roughnessMap: new THREE.Texture(),
    };
  }
  const mapImg = mapC.ctx.createImageData(size, size);
  const emImg = emC.ctx.createImageData(size, size);
  const rImg = roughC.ctx.createImageData(size, size);
  const md = mapImg.data;
  const ed = emImg.data;
  const rd = rImg.data;
  const crustA: RGB = [36, 31, 28];
  const crustB: RGB = [94, 78, 64];
  const lavaEdge: RGB = [176, 48, 8];
  const lavaCore: RGB = [255, 196, 70];

  for (let i = 0; i < n; i++) {
    const c = crack[i];
    const p = i * 4;
    const cr = crust[i];
    const lavaMix = smoothstep(0.05, 0.5, c);
    md[p] = toByte(mix(mix(crustA[0], crustB[0], cr), mix(lavaEdge[0], lavaCore[0], c), lavaMix) / 255);
    md[p + 1] = toByte(mix(mix(crustA[1], crustB[1], cr), mix(lavaEdge[1], lavaCore[1], c), lavaMix) / 255);
    md[p + 2] = toByte(mix(mix(crustA[2], crustB[2], cr), mix(lavaEdge[2], lavaCore[2], c), lavaMix) / 255);
    md[p + 3] = 255;
    const e = Math.pow(c, 1.6);
    ed[p] = toByte(e);
    ed[p + 1] = toByte(e * (0.35 + 0.55 * c));
    ed[p + 2] = toByte(e * 0.12 * c);
    ed[p + 3] = 255;
    const r = toByte(mix(0.84 + (1 - cr) * 0.12, 0.24, lavaMix));
    rd[p] = r;
    rd[p + 1] = r;
    rd[p + 2] = r;
    rd[p + 3] = 255;
  }
  mapC.ctx.putImageData(mapImg, 0, 0);
  emC.ctx.putImageData(emImg, 0, 0);
  roughC.ctx.putImageData(rImg, 0, 0);
  return {
    map: toTexture(mapC.canvas, true, true),
    emissiveMap: toTexture(emC.canvas, true, true),
    normalMap: heightToNormalTexture(height, size, 3.6),
    roughnessMap: toTexture(roughC.canvas, false, true),
  };
}

// ── Metal ────────────────────────────────────────────────────────────────────

/** Full PBR dark industrial brushed-steel texture bundle. */
export function makeMetalMaps(): {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  metalnessMap: THREE.Texture;
  aoMap: THREE.Texture;
} {
  const keys = ['metal:map', 'metal:normal', 'metal:rough', 'metal:metal', 'metal:ao'] as const;
  if (!keys.every((k) => cache.has(k))) {
    const built = buildMetalMaps();
    cacheIfReal(keys[0], built.map);
    cacheIfReal(keys[1], built.normalMap);
    cacheIfReal(keys[2], built.roughnessMap);
    cacheIfReal(keys[3], built.metalnessMap);
    cacheIfReal(keys[4], built.aoMap);
    if (!cache.has(keys[0])) return built;
  }
  return {
    map: cache.get(keys[0])!,
    normalMap: cache.get(keys[1])!,
    roughnessMap: cache.get(keys[2])!,
    metalnessMap: cache.get(keys[3])!,
    aoMap: cache.get(keys[4])!,
  };
}

/** Plated brushed dark metal with panel seams and rivets (albedo). */
export function makeMetalTexture(): THREE.Texture {
  return makeMetalMaps().map;
}

function buildMetalMaps(): {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  metalnessMap: THREE.Texture;
  aoMap: THREE.Texture;
} {
  const size = 256;
  const pair = createCanvas(size);
  const rPair = createCanvas(size);
  const mPair = createCanvas(size);
  const aPair = createCanvas(size);
  if (!pair || !rPair || !mPair || !aPair) {
    return {
      map: new THREE.Texture(),
      normalMap: new THREE.Texture(),
      roughnessMap: new THREE.Texture(),
      metalnessMap: new THREE.Texture(),
      aoMap: new THREE.Texture(),
    };
  }
  const { canvas, ctx } = pair;
  const rCtx = rPair.ctx;
  const mCtx = mPair.ctx;
  const aCtx = aPair.ctx;

  const rng = mulberry32(31337);
  ctx.fillStyle = '#4a515b';
  ctx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#5c5c5c'; // ~0.36 base brushed roughness
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = '#dcdcdc'; // ~0.86 base metalness
  mCtx.fillRect(0, 0, size, size);
  aCtx.fillStyle = '#ffffff';
  aCtx.fillRect(0, 0, size, size);

  const height = new Float32Array(size * size);
  height.fill(0.7);

  // Brushed streaks across albedo + roughness + subtle height micro-grain
  for (let i = 0; i < 420; i++) {
    const y = Math.floor(rng() * size);
    const a = 0.02 + rng() * 0.07;
    const bright = rng() > 0.5;
    ctx.fillStyle = bright ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(0,0,0,${a.toFixed(3)})`;
    ctx.fillRect(0, y, size, 1);
    rCtx.fillStyle = bright ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
    rCtx.fillRect(0, y, size, 1);
    const dh = bright ? 0.025 : -0.025;
    for (let x = 0; x < size; x++) height[y * size + x] += dh;
  }

  const xs = [0, 95, 182, size];
  const ys = [0, 115, 200, size];
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      const x0 = xs[i];
      const x1 = xs[i + 1];
      const y0 = ys[j];
      const y1 = ys[j + 1];
      const tone = (rng() - 0.5) * 0.08;
      ctx.fillStyle = tone >= 0 ? `rgba(255,255,255,${tone.toFixed(3)})` : `rgba(0,0,0,${(-tone).toFixed(3)})`;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);

      const inset = 9;
      const corners: Array<[number, number]> = [
        [x0 + inset, y0 + inset], [x1 - inset, y0 + inset], [x0 + inset, y1 - inset], [x1 - inset, y1 - inset],
      ];
      for (const [px, py] of corners) {
        ctx.beginPath();
        ctx.arc(px, py, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = '#191d22';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px, py, 2.1, 0, Math.PI * 2);
        ctx.fillStyle = '#b4bcc6';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px - 0.6, py - 0.6, 0.9, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fill();

        aCtx.beginPath();
        aCtx.arc(px, py, 4.2, 0, Math.PI * 2);
        aCtx.fillStyle = 'rgba(110,110,110,0.65)';
        aCtx.fill();

        rCtx.beginPath();
        rCtx.arc(px, py, 2.2, 0, Math.PI * 2);
        rCtx.fillStyle = '#383838'; // shiny polished rivet cap
        rCtx.fill();

        mCtx.beginPath();
        mCtx.arc(px, py, 2.2, 0, Math.PI * 2);
        mCtx.fillStyle = '#f0f0f0';
        mCtx.fill();

        for (let dy = -4; dy <= 4; dy++) {
          for (let dx = -4; dx <= 4; dx++) {
            const dist = Math.hypot(dx, dy);
            if (dist > 3.6) continue;
            const hx = ((Math.round(px) + dx) % size + size) % size;
            const hy = ((Math.round(py) + dy) % size + size) % size;
            height[hy * size + hx] += dist < 2.2 ? 0.24 : -0.18;
          }
        }
      }
    }
  }

  // Seams: recessed groove + highlight bevel + AO darkening
  for (let i = 1; i < 3; i++) {
    const sx = xs[i];
    const sy = ys[i];
    ctx.fillStyle = '#181c21';
    ctx.fillRect(sx - 1, 0, 2, size);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(sx + 1, 0, 1, size);
    ctx.fillStyle = '#181c21';
    ctx.fillRect(0, sy - 1, size, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(0, sy + 1, size, 1);

    aCtx.fillStyle = '#787878';
    aCtx.fillRect(sx - 2, 0, 4, size);
    aCtx.fillRect(0, sy - 2, size, 4);

    for (let k = 0; k < size; k++) {
      for (let d = -1; d <= 1; d++) {
        height[k * size + ((sx + d + size) % size)] -= d === 0 ? 0.36 : 0.16;
        height[((sy + d + size) % size) * size + k] -= d === 0 ? 0.36 : 0.16;
      }
    }
  }

  // Grime blotches (higher roughness, softer albedo & AO)
  for (let i = 0; i < 48; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 10 + rng() * 30;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,0.10)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);

    const rg = rCtx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(215,215,215,0.22)');
    rg.addColorStop(1, 'rgba(215,215,215,0)');
    rCtx.fillStyle = rg;
    rCtx.fillRect(x - r, y - r, r * 2, r * 2);

    const mg = mCtx.createRadialGradient(x, y, 0, x, y, r);
    mg.addColorStop(0, 'rgba(90,90,90,0.22)');
    mg.addColorStop(1, 'rgba(90,90,90,0)');
    mCtx.fillStyle = mg;
    mCtx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  return {
    map: toTexture(canvas, true, true),
    normalMap: heightToNormalTexture(height, size, 3.2),
    roughnessMap: toTexture(rPair.canvas, false, true),
    metalnessMap: toTexture(mPair.canvas, false, true),
    aoMap: toTexture(aPair.canvas, false, true),
  };
}

// ── Ship Hull Procedural PBR Panel & Armor Texture System ───────────────────

interface ShipHullTemplate {
  size: number;
  tone: Float32Array;
  seam: Float32Array;
  bevel: Float32Array;
  rivet: Float32Array;
  wear: Float32Array;
  stripe: Float32Array;
  vent: Float32Array;
  ao: Float32Array;
  height: Float32Array;
}

let hullTemplateCache: ShipHullTemplate | null = null;

function getShipHullTemplate(): ShipHullTemplate {
  if (hullTemplateCache) return hullTemplateCache;
  const size = 256;
  const n = size * size;
  const tone = new Float32Array(n);
  const seam = new Float32Array(n);
  const bevel = new Float32Array(n);
  const rivet = new Float32Array(n);
  const wear = new Float32Array(n);
  const stripe = new Float32Array(n);
  const vent = new Float32Array(n);
  const ao = new Float32Array(n);
  const height = new Float32Array(n);

  const xs = [0, 64, 148, 212, size];
  const ys = [0, 56, 134, 196, size];
  const panelTone = [
    [0.03, -0.04, 0.05, -0.02],
    [-0.03, 0.04, -0.02, 0.02],
    [0.02, -0.05, 0.03, -0.03],
    [-0.02, 0.03, -0.04, 0.04],
  ];

  // Collect rivet coordinates inside panel margins
  const rivets: Array<[number, number]> = [];
  for (let py = 0; py < 4; py++) {
    for (let px = 0; px < 4; px++) {
      const x0 = xs[px], x1 = xs[px + 1];
      const y0 = ys[py], y1 = ys[py + 1];
      const pad = 7;
      rivets.push([x0 + pad, y0 + pad], [x1 - pad, y0 + pad], [x0 + pad, y1 - pad], [x1 - pad, y1 - pad]);
      if (x1 - x0 > 60) rivets.push([(x0 + x1) * 0.5, y0 + pad], [(x0 + x1) * 0.5, y1 - pad]);
    }
  }

  for (let y = 0; y < size; y++) {
    let py = 0;
    while (py < 3 && y >= ys[py + 1]) py++;
    const y0 = ys[py], y1 = ys[py + 1];
    const dySeam = Math.min(Math.abs(y - y0), Math.abs(y - y1), Math.abs(y - size));

    for (let x = 0; x < size; x++) {
      let px = 0;
      while (px < 3 && x >= xs[px + 1]) px++;
      const x0 = xs[px], x1 = xs[px + 1];
      const dxSeam = Math.min(Math.abs(x - x0), Math.abs(x - x1), Math.abs(x - size));

      const i = y * size + x;
      const u = x / size;
      const v = y / size;

      // Subtle anisotropic brushed aerospace finish + plate tone offset
      const brush = (fbm(u * 0.7, v * 4.5, 8, 2, 701) - 0.5) * 0.07;
      const micro = (fbm(u, v, 14, 3, 709) - 0.5) * 0.05;
      tone[i] = panelTone[py][px] + brush + micro;

      // Diagonal access hatch seam inside panel (1,1)
      const inHatch = x > 76 && x < 136 && y > 68 && y < 122;
      const dHatchEdge = inHatch
        ? Math.min(x - 76, 136 - x, y - 68, 122 - y)
        : 99;

      const dEdge = Math.min(dxSeam, dySeam, dHatchEdge);
      const isSeam = dEdge < 1.35 ? 1 - dEdge / 1.35 : 0;
      const isBevel = (dEdge >= 1.35 && dEdge < 2.8) ? 1 - Math.abs(dEdge - 2.0) / 0.85 : 0;

      seam[i] = clamp01(isSeam);
      bevel[i] = clamp01(isBevel);

      // Edge-wear scratches concentrated near plate edges + deterministic fbm breaks
      const edgeBand = dEdge >= 1.2 && dEdge < 7.5 ? 1 - (dEdge - 1.2) / 6.3 : 0;
      const scratchNoise = fbm(u, v, 20, 3, 811);
      wear[i] = edgeBand > 0 && scratchNoise > 0.56 ? clamp01(edgeBand * (scratchNoise - 0.52) * 3.4) : 0;

      // Thin industrial warning stripe band along panel seam edge (y in 199..208)
      if (y >= 199 && y <= 207 && ((x + y) % 16) < 7) {
        stripe[i] = 0.82;
      }

      // Cooling louver slots in panel (2,0)
      if (x >= 162 && x <= 198 && y >= 16 && y <= 42) {
        const slotY = (y - 16) % 6;
        if (slotY >= 1 && slotY <= 3) vent[i] = 1;
      }

      // Ambient occlusion: crevices near seams, hatch, cooling louvers
      const seamAo = dEdge < 5.5 ? smoothstep(0, 5.5, dEdge) * 0.45 + 0.55 : 1.0;
      const ventAo = vent[i] > 0 ? 0.52 : 1.0;
      ao[i] = clamp01(Math.min(seamAo, ventAo));

      // Height field for normal map
      height[i] =
        0.65 +
        tone[i] * 0.25 -
        seam[i] * 0.44 +
        bevel[i] * 0.09 -
        vent[i] * 0.28;
    }
  }

  // Paint circular rivets onto template arrays
  for (const [rx, ry] of rivets) {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const dist = Math.hypot(dx, dy);
        if (dist > 3.1) continue;
        const xx = ((Math.round(rx) + dx) % size + size) % size;
        const yy = ((Math.round(ry) + dy) % size + size) % size;
        const idx = yy * size + xx;
        if (dist <= 1.7) {
          rivet[idx] = Math.max(rivet[idx], 1 - dist / 2.2);
          height[idx] += 0.2;
        } else {
          seam[idx] = Math.max(seam[idx], 0.5);
          ao[idx] = Math.min(ao[idx], 0.7);
          height[idx] -= 0.12;
        }
      }
    }
  }

  hullTemplateCache = { size, tone, seam, bevel, rivet, wear, stripe, vent, ao, height };
  return hullTemplateCache;
}

function parseHexRgb(hex: string): RGB {
  const c = new THREE.Color(hex || '#1e6fb8');
  return [c.r * 255, c.g * 255, c.b * 255];
}

/**
 * Shared PBR data maps (`normalMap`, `roughnessMap`, `metalnessMap`, `aoMap`) for all player ship hulls.
 * Separates matte-satin painted armor (`roughness ~0.58-0.68, metalness ~0.28-0.38`) from bare machined metal
 * seams/rivets/scratches (`roughness ~0.20-0.30, metalness ~0.84-0.92`) and bakes crevice AO (`0.42-1.0`).
 */
export function makeShipHullDataMaps(): {
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  metalnessMap: THREE.Texture;
  aoMap: THREE.Texture;
} {
  const keys = ['shipHull:normal', 'shipHull:rough', 'shipHull:metal', 'shipHull:ao'] as const;
  if (!keys.every((k) => cache.has(k))) {
    const tpl = getShipHullTemplate();
    const s = tpl.size;
    const n = s * s;
    const rC = createCanvas(s);
    const mC = createCanvas(s);
    const aC = createCanvas(s);
    if (!rC || !mC || !aC) {
      return {
        normalMap: new THREE.Texture(),
        roughnessMap: new THREE.Texture(),
        metalnessMap: new THREE.Texture(),
        aoMap: new THREE.Texture(),
      };
    }
    const rImg = rC.ctx.createImageData(s, s);
    const mImg = mC.ctx.createImageData(s, s);
    const aImg = aC.ctx.createImageData(s, s);
    const rd = rImg.data;
    const md = mImg.data;
    const ad = aImg.data;

    for (let i = 0; i < n; i++) {
      const bareMetal = clamp01(Math.max(tpl.wear[i], tpl.rivet[i], tpl.bevel[i] * 0.7));
      const roughPaint = clamp01(0.62 - tpl.tone[i] * 0.55 + tpl.seam[i] * 0.22 + tpl.vent[i] * 0.18);
      const roughMetal = clamp01(0.24 + (1 - tpl.rivet[i]) * 0.05);
      const rVal = toByte(mix(roughPaint, roughMetal, bareMetal));

      const metalPaint = clamp01(0.32 + tpl.tone[i] * 0.35);
      const metalBare = 0.88;
      const mVal = toByte(mix(metalPaint, metalBare, bareMetal) * (1 - tpl.seam[i] * 0.45));

      const aoVal = toByte(Math.max(0.42, tpl.ao[i] - tpl.seam[i] * 0.15));

      const p = i * 4;
      rd[p] = rd[p + 1] = rd[p + 2] = rVal; rd[p + 3] = 255;
      md[p] = md[p + 1] = md[p + 2] = mVal; md[p + 3] = 255;
      ad[p] = ad[p + 1] = ad[p + 2] = aoVal; ad[p + 3] = 255;
    }

    rC.ctx.putImageData(rImg, 0, 0);
    mC.ctx.putImageData(mImg, 0, 0);
    aC.ctx.putImageData(aImg, 0, 0);

    cacheIfReal(keys[0], heightToNormalTexture(tpl.height, s, 3.1));
    cacheIfReal(keys[1], toTexture(rC.canvas, false, true));
    cacheIfReal(keys[2], toTexture(mC.canvas, false, true));
    cacheIfReal(keys[3], toTexture(aC.canvas, false, true));
    if (!cache.has(keys[0])) {
      return {
        normalMap: new THREE.Texture(),
        roughnessMap: new THREE.Texture(),
        metalnessMap: new THREE.Texture(),
        aoMap: new THREE.Texture(),
      };
    }
  }
  return {
    normalMap: cache.get(keys[0])!,
    roughnessMap: cache.get(keys[1])!,
    metalnessMap: cache.get(keys[2])!,
    aoMap: cache.get(keys[3])!,
  };
}

/**
 * Paint panel-lined hull albedo directly onto an existing 256×256 canvas in-place (~0.3 ms).
 * Used by ShipFactory so dragging color sliders in Hangar `Cat` tab updates the live CanvasTexture
 * with zero texture allocations or GPU memory leaks.
 */
export function paintShipHullCanvas(
  canvas: HTMLCanvasElement,
  mainHex: string,
  trimHex: string,
  glowHex: string,
  variant: 'body' | 'accent',
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const tpl = getShipHullTemplate();
  const s = tpl.size;
  if (canvas.width !== s || canvas.height !== s) {
    canvas.width = s;
    canvas.height = s;
  }
  const img = ctx.createImageData(s, s);
  const d = img.data;
  const [mr, mg, mb] = parseHexRgb(mainHex);
  const [tr, tg, tb] = parseHexRgb(trimHex);
  const [gr, gg, gb] = parseHexRgb(glowHex);
  const bare: RGB = [196, 206, 220];
  const groove: RGB = [14, 18, 26];
  const warn: RGB = variant === 'accent' ? [tr, tg, tb] : [mix(tr, 245, 0.35), mix(tg, 185, 0.35), mix(tb, 55, 0.35)];

  const n = s * s;
  for (let i = 0; i < n; i++) {
    const shade = 1 + tpl.tone[i];
    let r = mr * shade;
    let g = mg * shade;
    let b = mb * shade;

    // Accent trim band or warning stripe
    const st = tpl.stripe[i];
    if (st > 0) {
      r = mix(r, warn[0], st * 0.85);
      g = mix(g, warn[1], st * 0.85);
      b = mix(b, warn[2], st * 0.85);
    }

    // Recessed cooling vent dark louvers with subtle glow hint at inner rim
    const vt = tpl.vent[i];
    if (vt > 0) {
      r = mix(r, mix(groove[0], gr, 0.14), vt);
      g = mix(g, mix(groove[1], gg, 0.14), vt);
      b = mix(b, mix(groove[2], gb, 0.14), vt);
    }

    // Bare machined metal on rivets, bevel lips, and edge-wear scratches
    const bareMix = clamp01(Math.max(tpl.wear[i] * 0.85, tpl.rivet[i] * 0.72, tpl.bevel[i] * 0.3));
    if (bareMix > 0) {
      r = mix(r, bare[0], bareMix);
      g = mix(g, bare[1], bareMix);
      b = mix(b, bare[2], bareMix);
    }

    // Recessed panel seams & baked crevice darkening
    const sm = tpl.seam[i];
    if (sm > 0) {
      r = mix(r, groove[0], sm * 0.86);
      g = mix(g, groove[1], sm * 0.86);
      b = mix(b, groove[2], sm * 0.86);
    }

    const ao = 0.72 + 0.28 * tpl.ao[i];
    const p = i * 4;
    d[p] = clamp01((r * ao) / 255) * 255;
    d[p + 1] = clamp01((g * ao) / 255) * 255;
    d[p + 2] = clamp01((b * ao) / 255) * 255;
    d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** LRU-cached procedural PBR ship hull textures keyed by color triple (disposes oldest evicted textures). */
export function makeShipHullMaps(
  bodyHex: string,
  accentHex: string,
  glowHex: string,
): {
  bodyMap: THREE.Texture;
  accentMap: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  metalnessMap: THREE.Texture;
  aoMap: THREE.Texture;
} {
  const key = `${bodyHex.toLowerCase()}|${accentHex.toLowerCase()}|${glowHex.toLowerCase()}`;
  const data = makeShipHullDataMaps();
  const hit = shipColorLru.get(key);
  if (hit) {
    shipColorLru.delete(key);
    shipColorLru.set(key, hit);
    return { bodyMap: hit.bodyMap, accentMap: hit.accentMap, ...data };
  }

  const size = 256;
  const pBody = createCanvas(size);
  const pAcc = createCanvas(size);
  if (!pBody || !pAcc) {
    return { bodyMap: new THREE.Texture(), accentMap: new THREE.Texture(), ...data };
  }
  paintShipHullCanvas(pBody.canvas, bodyHex, accentHex, glowHex, 'body');
  paintShipHullCanvas(pAcc.canvas, accentHex, bodyHex, glowHex, 'accent');
  const entry = {
    bodyMap: toTexture(pBody.canvas, true, true),
    accentMap: toTexture(pAcc.canvas, true, true),
  };
  shipColorLru.set(key, entry);
  if (shipColorLru.size > SHIP_LRU_MAX) {
    const oldestKey = shipColorLru.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = shipColorLru.get(oldestKey);
      oldest?.bodyMap.dispose();
      oldest?.accentMap.dispose();
      shipColorLru.delete(oldestKey);
    }
  }
  return { ...entry, ...data };
}

/**
 * Selective emissive mask for reactor grilles, nav LEDs, and core vents (pure black elsewhere so
 * armor hulls never bloom as a solid block).
 */
export function makeShipGlowEmissiveMap(): THREE.Texture {
  return cached('shipGlowEmissive', () => {
    const size = 256;
    const tex = canvasTexture(size, (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, size, size);
      // Glowing vent slits (matches cooling grid pattern + thruster ribs)
      ctx.fillStyle = '#ffffff';
      for (let y = 24; y < size; y += 64) {
        for (let x = 20; x < 236; x += 28) {
          ctx.fillRect(x, y, 16, 4);
        }
      }
      // Fine navigation indicator dashes along seam edge
      ctx.fillStyle = '#b0b0b0';
      for (let x = 16; x < size; x += 48) {
        ctx.fillRect(x, 126, 20, 2);
      }
    }, true);
    return tex;
  });
}

/**
 * Perforated aerospace radiator grating (`map` + `alphaMap`) for `alphaTest: 0.45` cutouts.
 */
export function makeGratingMaps(): { map: THREE.Texture; alphaMap: THREE.Texture } {
  const keys = ['grating:map', 'grating:alpha'] as const;
  if (!keys.every((k) => cache.has(k))) {
    const size = 128;
    const mapC = createCanvas(size);
    const alphaC = createCanvas(size);
    if (!mapC || !alphaC) return { map: new THREE.Texture(), alphaMap: new THREE.Texture() };
    const ctx = mapC.ctx;
    const aCtx = alphaC.ctx;

    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, size, size);
    aCtx.fillStyle = '#ffffff';
    aCtx.fillRect(0, 0, size, size);

    // Cutout diamond/slat vents
    aCtx.fillStyle = '#000000';
    ctx.fillStyle = '#0f172a';
    const step = 16;
    for (let y = 4; y < size; y += step) {
      const shift = ((y / step) | 0) % 2 === 0 ? 0 : step * 0.5;
      for (let x = 2; x < size; x += step) {
        const px = (x + shift) % size;
        aCtx.fillRect(px, y, 9, 9);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1;
        ctx.strokeRect(px - 0.5, y - 0.5, 10, 10);
      }
    }

    cacheIfReal(keys[0], toTexture(mapC.canvas, true, true));
    cacheIfReal(keys[1], toTexture(alphaC.canvas, false, true));
    if (!cache.has(keys[0])) return { map: new THREE.Texture(), alphaMap: new THREE.Texture() };
  }
  return { map: cache.get(keys[0])!, alphaMap: cache.get(keys[1])! };
}

/** Soft dark elliptical shadow blob baked for Hangar & Codex showcase floors. */
export function makeContactShadowTexture(): THREE.Texture {
  return cached('contactShadow', () => {
    const size = 256;
    const c = size / 2;
    const tex = canvasTexture(size, (ctx) => {
      ctx.clearRect(0, 0, size, size);
      const g = ctx.createRadialGradient(c, c, size * 0.04, c, c, c);
      g.addColorStop(0, 'rgba(2, 6, 14, 0.85)');
      g.addColorStop(0.38, 'rgba(2, 6, 14, 0.52)');
      g.addColorStop(0.72, 'rgba(2, 6, 14, 0.14)');
      g.addColorStop(1, 'rgba(2, 6, 14, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }, true);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}

/** Procedural Mach-diamond plasma cone pattern for ship afterburners. */
export function makeAfterburnerTexture(): THREE.Texture {
  return cached('afterburner', () => {
    const size = 128;
    const tex = canvasTexture(size, (ctx) => {
      ctx.clearRect(0, 0, size, size);
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
      grad.addColorStop(0.75, 'rgba(255,255,255,0.22)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      // Shock diamonds
      for (let i = 0; i < 4; i++) {
        const y = 18 + i * 24;
        const dg = ctx.createRadialGradient(size / 2, y, 0, size / 2, y, 22 - i * 3);
        dg.addColorStop(0, 'rgba(255,255,255,0.9)');
        dg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = dg;
        ctx.fillRect(0, y - 24, size, 48);
      }
    }, true);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}

/** Soft radial ring gradient used to soften shockwave edges. */
export function makeRingGradientTexture(): THREE.Texture {
  return cached('ringGradient', () => {
    const size = 128;
    const c = size / 2;
    const tex = canvasTexture(size, (ctx) => {
      ctx.clearRect(0, 0, size, size);
      const g = ctx.createRadialGradient(c, c, c * 0.55, c, c, c);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.72)');
      g.addColorStop(0.78, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }, true);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}

// ── Nebula ───────────────────────────────────────────────────────────────────

interface NebulaField {
  size: number;
  /** normalized cloud density 0..1 (hue-independent) */
  density: Float32Array;
  /** soft border vignette 0..1 */
  mask: Float32Array;
}

let nebulaFieldCache: NebulaField | null = null;

/** The fBm field is hue-independent, so it is computed once and shared by every hue variant. */
function nebulaField(size: number): NebulaField {
  if (nebulaFieldCache && nebulaFieldCache.size === size) return nebulaFieldCache;
  const n = size * size;
  const raw = new Float32Array(n);
  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = fbm(x / size, y / size, 3, 5, 501);
      raw[y * size + x] = c;
      if (c < rawMin) rawMin = c;
      if (c > rawMax) rawMax = c;
    }
  }
  const span = Math.max(1e-6, rawMax - rawMin);
  const density = new Float32Array(n);
  const mask = new Float32Array(n);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // Normalize, then bias so thin regions fade out (wispy edges)
      density[i] = clamp01(((raw[i] - rawMin) / span - 0.15) / 0.85);
      // Soft vignette: alpha reaches 0 before every border (Chebyshev distance)
      const edge = Math.max(Math.abs((x + 0.5) / size - 0.5), Math.abs((y + 0.5) / size - 0.5));
      mask[i] = 1 - smoothstep(0.3, 0.5, edge);
    }
  }
  nebulaFieldCache = { size, density, mask };
  return nebulaFieldCache;
}

/**
 * Soft fBm cloud (RGBA, 256px, periodic noise → "seamless-ish"). Colour is a
 * mostly NEUTRAL grey/white luminance cloud with a fixed ≈15% saturation tint
 * of `hue`, so it can be re-tinted freely with material.color.
 * Alpha falls off to zero toward the borders, so it has no hard edges on a plane
 * or sprite. `hue` (0..360) is part of the cache key.
 */
export function makeNebulaTexture(hue = 200): THREE.Texture {
  const h = Number.isFinite(hue) ? hue : 200;
  return cached(`nebula:${h}`, () => {
    const size = 256;
    const { density, mask } = nebulaField(size);
    const n = size * size;
    const pair = createCanvas(size);
    if (!pair) return new THREE.Texture();
    const img = pair.ctx.createImageData(size, size);
    const d = img.data;
    for (let i = 0; i < n; i++) {
      const c = density[i];
      // Luminance follows cloud density; tint is a fixed 15% HSV saturation
      const rgb = hsvToRgb(h, 0.15, 0.55 + 0.45 * c);
      const p = i * 4;
      d[p] = toByte(rgb[0] / 255);
      d[p + 1] = toByte(rgb[1] / 255);
      d[p + 2] = toByte(rgb[2] / 255);
      d[p + 3] = toByte(Math.pow(c, 1.35) * mask[i] * 0.9);
    }
    pair.ctx.putImageData(img, 0, 0);
    return toTexture(pair.canvas, true, true);
  });
}

// ── Sprites & Animated VFX Sprite Sheet ──────────────────────────────────────

/**
 * 512×512 (4×4 cells of 128×128) procedural animated particle sprite sheet:
 *  row 0: explosion fireball (ignition flash → turbulent plasma → breaking embers)
 *  row 1: sharp impact sparks (radial starburst → jagged shards)
 *  row 2: turbulent smoke / thruster plume puffs
 *  row 3: muzzle / energy flare
 */
export function makeVfxSpriteSheet(): THREE.Texture {
  return cached('vfxSheet', () => {
    const size = 512;
    const cell = 128;
    const rng = mulberry32(9901);
    const tex = canvasTexture(size, (ctx) => {
      ctx.clearRect(0, 0, size, size);
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          const ox = col * cell;
          const oy = row * cell;
          const cx = ox + cell * 0.5;
          const cy = oy + cell * 0.5;
          const phase = col / 3; // 0..1

          ctx.save();
          ctx.beginPath();
          ctx.rect(ox, oy, cell, cell);
          ctx.clip();

          if (row === 0) {
            // Explosion fireball: expanding turbulent lobes + hot core that breaks into wisps
            const rOuter = cell * (0.28 + phase * 0.19);
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rOuter);
            g.addColorStop(0, `rgba(255,255,255,${(1 - phase * 0.45).toFixed(2)})`);
            g.addColorStop(0.32, `rgba(255,255,255,${(0.75 - phase * 0.35).toFixed(2)})`);
            g.addColorStop(0.7, `rgba(255,255,255,${(0.28 - phase * 0.16).toFixed(2)})`);
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(ox, oy, cell, cell);
            const puffs = 5 + col * 2;
            for (let k = 0; k < puffs; k++) {
              const ang = (k / puffs) * Math.PI * 2 + col * 0.4 + rng() * 0.3;
              const dist = cell * (0.08 + phase * 0.22) * (0.6 + rng() * 0.5);
              const px = cx + Math.cos(ang) * dist;
              const py = cy + Math.sin(ang) * dist;
              const pr = cell * (0.14 - phase * 0.04) * (0.7 + rng() * 0.6);
              const pg = ctx.createRadialGradient(px, py, 0, px, py, pr);
              pg.addColorStop(0, `rgba(255,255,255,${(0.45 - phase * 0.22).toFixed(2)})`);
              pg.addColorStop(1, 'rgba(255,255,255,0)');
              ctx.fillStyle = pg;
              ctx.beginPath();
              ctx.arc(px, py, pr, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (row === 1) {
            // Sharp hit sparks: crisp radial spikes & flying hot fragments
            const coreR = cell * (0.18 - phase * 0.08);
            const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 1.8);
            cg.addColorStop(0, `rgba(255,255,255,${(1 - phase * 0.3).toFixed(2)})`);
            cg.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = cg;
            ctx.fillRect(ox, oy, cell, cell);

            const rays = 6 + col;
            ctx.strokeStyle = `rgba(255,255,255,${(0.9 - phase * 0.35).toFixed(2)})`;
            ctx.lineCap = 'round';
            for (let k = 0; k < rays; k++) {
              const ang = (k / rays) * Math.PI * 2 + col * 0.35 + (rng() - 0.5) * 0.2;
              const r0 = cell * (0.04 + phase * 0.14);
              const r1 = cell * (0.28 + phase * 0.16);
              ctx.lineWidth = Math.max(1.2, 3.2 - phase * 1.8);
              ctx.beginPath();
              ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
              ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
              ctx.stroke();
            }
          } else if (row === 2) {
            // Soft smoke / thruster plume puffs
            const blobs = 4 + col;
            for (let k = 0; k < blobs; k++) {
              const ang = (k / blobs) * Math.PI * 2 + col * 0.5;
              const dist = cell * (0.06 + phase * 0.14);
              const px = cx + Math.cos(ang) * dist;
              const py = cy + Math.sin(ang) * dist;
              const pr = cell * (0.24 + phase * 0.1);
              const sg = ctx.createRadialGradient(px, py, 0, px, py, pr);
              sg.addColorStop(0, `rgba(255,255,255,${(0.42 - phase * 0.18).toFixed(2)})`);
              sg.addColorStop(0.5, `rgba(255,255,255,${(0.18 - phase * 0.08).toFixed(2)})`);
              sg.addColorStop(1, 'rgba(255,255,255,0)');
              ctx.fillStyle = sg;
              ctx.beginPath();
              ctx.arc(px, py, pr, 0, Math.PI * 2);
              ctx.fill();
            }
          } else {
            // Row 3: Plasma / muzzle flare
            const r = cell * (0.36 - phase * 0.08);
            const fg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
            fg.addColorStop(0, 'rgba(255,255,255,1)');
            fg.addColorStop(0.2, `rgba(255,255,255,${(0.85 - phase * 0.25).toFixed(2)})`);
            fg.addColorStop(0.55, `rgba(255,255,255,${(0.24 - phase * 0.1).toFixed(2)})`);
            fg.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = fg;
            ctx.fillRect(ox, oy, cell, cell);
            // Cross lens bars
            const barW = Math.max(1.5, 4 - phase * 2);
            const barL = cell * (0.42 - phase * 0.1);
            ctx.fillStyle = `rgba(255,255,255,${(0.75 - phase * 0.35).toFixed(2)})`;
            ctx.fillRect(cx - barL, cy - barW * 0.5, barL * 2, barW);
            ctx.fillRect(cx - barW * 0.5, cy - barL, barW, barL * 2);
          }
          ctx.restore();
        }
      }
    }, true);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    return tex;
  });
}

/** Soft radial dot (white, alpha falloff), 64px. */
export function makeParticleSprite(): THREE.Texture {
  return cached('particle', () => {
    const size = 64;
    const c = size / 2;
    const tex = canvasTexture(size, (ctx) => {
      const g = ctx.createRadialGradient(c, c, 0, c, c, c);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.2, 'rgba(255,255,255,0.62)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.17)');
      g.addColorStop(0.8, 'rgba(255,255,255,0.03)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    });
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}

/** Sharper core glow, 64px. */
export function makeGlowSprite(): THREE.Texture {
  return cached('glow', () => {
    const size = 64;
    const c = size / 2;
    const tex = canvasTexture(size, (ctx) => {
      const g = ctx.createRadialGradient(c, c, 0, c, c, c);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.1, 'rgba(255,255,255,0.96)');
      g.addColorStop(0.22, 'rgba(255,255,255,0.5)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.12)');
      g.addColorStop(0.75, 'rgba(255,255,255,0.02)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    });
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}

/** Tiny star with a 4-point flare, 32px. */
export function makeStarSprite(): THREE.Texture {
  return cached('star', () => {
    const size = 32;
    const c = size / 2;
    const tex = canvasTexture(size, (ctx) => {
      ctx.globalCompositeOperation = 'lighter';
      // Flares: layered thin gradient bars (horizontal + vertical)
      const layers: Array<[number, number]> = [[6, 0.12], [3, 0.28], [1.2, 0.9]];
      for (const [h, a] of layers) {
        const hg = ctx.createLinearGradient(0, 0, size, 0);
        hg.addColorStop(0, 'rgba(255,255,255,0)');
        hg.addColorStop(0.5, `rgba(255,255,255,${a})`);
        hg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = hg;
        ctx.fillRect(0, c - h / 2, size, h);
        const vg = ctx.createLinearGradient(0, 0, 0, size);
        vg.addColorStop(0, 'rgba(255,255,255,0)');
        vg.addColorStop(0.5, `rgba(255,255,255,${a})`);
        vg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = vg;
        ctx.fillRect(c - h / 2, 0, h, size);
      }
      const core = ctx.createRadialGradient(c, c, 0, c, c, 5);
      core.addColorStop(0, 'rgba(255,255,255,1)');
      core.addColorStop(0.4, 'rgba(255,255,255,0.8)');
      core.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = core;
      ctx.fillRect(c - 5, c - 5, 10, 10);
      ctx.globalCompositeOperation = 'source-over';
    });
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}

// ── Hex shield grid ──────────────────────────────────────────────────────────

/** Transparent hexagonal energy grid, lines in `color`. 256px, RepeatWrapping, tiles seamlessly. */
export function makeHexGridTexture(color = '#38bdf8'): THREE.Texture {
  const col = typeof color === 'string' && color.length > 0 ? color : '#38bdf8';
  return cached(`hex:${col}`, () => {
    const size = 256;
    const cols = 8; // even → the alternating column pattern repeats every 2 columns
    const rows = 6;
    const rx = size / (cols * 1.5); // horizontal circumradius
    const rowH = size / rows; // vertical row spacing (tile period)
    const ry = rowH / Math.sqrt(3); // vertical circumradius → near-regular hexes
    return canvasTexture(size, (ctx) => {
      ctx.clearRect(0, 0, size, size);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = col;
      // Soft glow pass then crisp pass; a single path strokes shared edges once.
      for (const [width, alpha] of [[6, 0.22], [1.6, 1]] as Array<[number, number]>) {
        ctx.globalAlpha = alpha;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let c = -1; c <= cols; c++) {
          const cx = rx * (1 + 1.5 * c);
          for (let r = -1; r <= rows; r++) {
            const cy = (r + 0.5 * (c & 1)) * rowH;
            for (let k = 0; k < 6; k++) {
              const a = (k * Math.PI) / 3;
              const px = cx + rx * Math.cos(a);
              const py = cy + ry * Math.sin(a);
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          }
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });
  });
}

// ── Solar panel ──────────────────────────────────────────────────────────────

/** Blue photovoltaic cell grid with silver busbars and frame. Tileable. */
export function makeSolarPanelTexture(): THREE.Texture {
  return cached('solar', () => {
    const size = 256;
    const cols = 6;
    const rows = 4;
    const cw = size / cols;
    const ch = size / rows;
    const rng = mulberry32(2048);
    return canvasTexture(size, (ctx) => {
      ctx.fillStyle = '#8a95a1';
      ctx.fillRect(0, 0, size, size);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const x = i * cw + 2;
          const y = j * ch + 2;
          const w = cw - 4;
          const h = ch - 4;
          const tone = (rng() - 0.5) * 10;
          const g = ctx.createLinearGradient(0, y, 0, y + h);
          g.addColorStop(0, `rgb(${Math.round(29 + tone)},${Math.round(63 + tone)},${Math.round(143 + tone)})`);
          g.addColorStop(1, `rgb(${Math.round(18 + tone)},${Math.round(42 + tone)},${Math.round(99 + tone)})`);
          ctx.fillStyle = g;
          ctx.fillRect(x, y, w, h);
          // Fine horizontal fingers
          ctx.fillStyle = 'rgba(255,255,255,0.07)';
          for (let k = 1; k < 8; k++) ctx.fillRect(x, y + (h / 8) * k, w, 1);
          // Two vertical busbars
          ctx.fillStyle = 'rgba(205,220,235,0.55)';
          ctx.fillRect(Math.round(x + w / 3), y, 1, h);
          ctx.fillRect(Math.round(x + (2 * w) / 3), y, 1, h);
        }
      }
      // Diagonal sheen
      const sheen = ctx.createLinearGradient(0, 0, size, size);
      sheen.addColorStop(0, 'rgba(255,255,255,0.2)');
      sheen.addColorStop(0.45, 'rgba(255,255,255,0.04)');
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, size, size);
    });
  });
}

// ── Coin ─────────────────────────────────────────────────────────────────────

/** Gold metallic disc with subtle radial shine, ridges and grain. */
export function makeCoinTexture(): THREE.Texture {
  return cached('coin', () => {
    const size = 256;
    const c = size / 2;
    const rng = mulberry32(1234);
    const tex = canvasTexture(size, (ctx) => {
      const base = ctx.createRadialGradient(c, c, 0, c, c, c);
      base.addColorStop(0, '#fff6c8');
      base.addColorStop(0.35, '#f4cf4c');
      base.addColorStop(0.78, '#d49a16');
      base.addColorStop(1, '#8a5c08');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, size, size);
      // Concentric ridges
      const ridges: Array<[number, number, string]> = [
        [122, 3, 'rgba(110,70,5,0.55)'], [117, 1, 'rgba(255,240,170,0.5)'],
        [104, 2, 'rgba(120,75,8,0.35)'], [58, 2, 'rgba(120,75,8,0.4)'],
        [52, 1, 'rgba(255,240,170,0.45)'],
      ];
      for (const [r, w, st] of ridges) {
        ctx.beginPath();
        ctx.arc(c, c, r, 0, Math.PI * 2);
        ctx.lineWidth = w;
        ctx.strokeStyle = st;
        ctx.stroke();
      }
      // Off-center highlight (radial shine)
      const hi = ctx.createRadialGradient(c - 34, c - 40, 0, c - 34, c - 40, 120);
      hi.addColorStop(0, 'rgba(255,255,255,0.38)');
      hi.addColorStop(0.5, 'rgba(255,255,255,0.1)');
      hi.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hi;
      ctx.fillRect(0, 0, size, size);
      // Lower-right shade for depth
      const lo = ctx.createRadialGradient(c + 40, c + 44, 0, c + 40, c + 44, 130);
      lo.addColorStop(0, 'rgba(90,50,0,0.22)');
      lo.addColorStop(1, 'rgba(90,50,0,0)');
      ctx.fillStyle = lo;
      ctx.fillRect(0, 0, size, size);
      // Grain
      for (let i = 0; i < 5000; i++) {
        const x = rng() * size;
        const y = rng() * size;
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(60,30,0,0.05)';
        ctx.fillRect(x, y, 1, 1);
      }
      // Outside the disc: transparent
      ctx.globalCompositeOperation = 'destination-in';
      ctx.beginPath();
      ctx.arc(c, c, 126, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    });
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}

// ── Generic noise ────────────────────────────────────────────────────────────

/** Generic tileable grey value-noise (data map: NoColorSpace, RepeatWrapping). */
export function makeNoiseTexture(size = 128): THREE.Texture {
  const s = normalizedSize(size, 16, 512, 128);
  return cached(`noise:${s}`, () => {
    const pair = createCanvas(s);
    if (!pair) return new THREE.Texture();
    const img = pair.ctx.createImageData(s, s);
    const d = img.data;
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const g = toByte(fbm(x / s, y / s, 4, 4, 77));
        const p = (y * s + x) * 4;
        d[p] = g;
        d[p + 1] = g;
        d[p + 2] = g;
        d[p + 3] = 255;
      }
    }
    pair.ctx.putImageData(img, 0, 0);
    return toTexture(pair.canvas, false, true);
  });
}
