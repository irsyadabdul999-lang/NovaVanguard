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

/** Dispose every cached texture (call on engine teardown). The next call regenerates lazily. */
export function disposeTextureCache(): void {
  for (const tex of cache.values()) tex.dispose();
  cache.clear();
}

// ── Rock ────────────────────────────────────────────────────────────────────

interface Crater { x: number; y: number; r: number; depth: number; }

/**
 * Grey-brown cratered rock. All three maps derive from one height field:
 *  map (sRGB)      – grey-brown stone, darker crater bowls
 *  bumpMap (data)  – grey-scale height
 *  roughnessMap    – rough stone, slightly smoother crater floors
 */
export function makeRockTextures(size = 256): { map: THREE.Texture; bumpMap: THREE.Texture; roughnessMap: THREE.Texture } {
  const s = normalizedSize(size, 32, 1024, 256);
  const buildAll = (): THREE.Texture => {
    const { map, bumpMap, roughnessMap } = buildRock(s);
    cacheIfReal(`rock:${s}:bump`, bumpMap);
    cacheIfReal(`rock:${s}:rough`, roughnessMap);
    return map;
  };
  return {
    map: cached(`rock:${s}:map`, buildAll),
    bumpMap: cached(`rock:${s}:bump`, () => buildRock(s).bumpMap),
    roughnessMap: cached(`rock:${s}:rough`, () => buildRock(s).roughnessMap),
  };
}

function buildRock(size: number): { map: THREE.Texture; bumpMap: THREE.Texture; roughnessMap: THREE.Texture } {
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
  if (!mapC || !bumpC || !roughC) {
    return { map: new THREE.Texture(), bumpMap: new THREE.Texture(), roughnessMap: new THREE.Texture() };
  }
  const mapImg = mapC.ctx.createImageData(size, size);
  const bumpImg = bumpC.ctx.createImageData(size, size);
  const roughImg = roughC.ctx.createImageData(size, size);
  const md = mapImg.data;
  const bd = bumpImg.data;
  const rd = roughImg.data;
  const rockA: RGB = [70, 60, 52];
  const rockB: RGB = [172, 160, 146];
  const rockDark: RGB = [42, 35, 31];
  const span = Math.max(1e-6, hMax - hMin);

  for (let i = 0; i < n; i++) {
    const hn = (height[i] - hMin) / span;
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
  }
  mapC.ctx.putImageData(mapImg, 0, 0);
  bumpC.ctx.putImageData(bumpImg, 0, 0);
  roughC.ctx.putImageData(roughImg, 0, 0);
  return {
    map: toTexture(mapC.canvas, true, true),
    bumpMap: toTexture(bumpC.canvas, false, true),
    roughnessMap: toTexture(roughC.canvas, false, true),
  };
}

// ── Crystal ──────────────────────────────────────────────────────────────────

/** Golden faceted crystal: layered translucent facets over a gold gradient, tileable. */
export function makeCrystalTexture(): THREE.Texture {
  return cached('crystal', () => {
    const size = 256;
    const pair = createCanvas(size);
    if (!pair) return new THREE.Texture();
    const { canvas, ctx } = pair;
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, '#ffe9a3');
    grad.addColorStop(0.45, '#e9b62e');
    grad.addColorStop(1, '#a0670c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const rng = mulberry32(4242);
    // Facets as translucent triangles, replicated across edges so the pattern tiles.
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
      ctx.fillStyle = light ? `rgba(255,255,235,${alpha.toFixed(3)})` : `rgba(70,38,0,${alpha.toFixed(3)})`;
      ctx.strokeStyle = light ? 'rgba(255,255,240,0.28)' : 'rgba(60,30,0,0.25)';
      ctx.lineWidth = 1;
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          if (maxX + ox * size < 0 || minX + ox * size > size || maxY + oy * size < 0 || minY + oy * size > size) continue;
          ctx.beginPath();
          ctx.moveTo(pts[0][0] + ox * size, pts[0][1] + oy * size);
          ctx.lineTo(pts[1][0] + ox * size, pts[1][1] + oy * size);
          ctx.lineTo(pts[2][0] + ox * size, pts[2][1] + oy * size);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    // Inner glow
    const glow = ctx.createRadialGradient(size * 0.5, size * 0.45, 0, size * 0.5, size * 0.5, size * 0.6);
    glow.addColorStop(0, 'rgba(255,252,225,0.42)');
    glow.addColorStop(0.5, 'rgba(255,220,120,0.12)');
    glow.addColorStop(1, 'rgba(255,200,80,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    return toTexture(canvas, true, true);
  });
}

// ── Magma ────────────────────────────────────────────────────────────────────

/**
 * Dark basalt crust with glowing lava cracks (Voronoi cell edges, tileable).
 *  map        – crust + orange lava in the cracks
 *  emissiveMap – cracks bright on black
 */
export function makeMagmaTextures(): { map: THREE.Texture; emissiveMap: THREE.Texture } {
  const buildAll = (): THREE.Texture => {
    const { map, emissiveMap } = buildMagma();
    cacheIfReal('magma:emissive', emissiveMap);
    return map;
  };
  return {
    map: cached('magma:map', buildAll),
    emissiveMap: cached('magma:emissive', () => buildMagma().emissiveMap),
  };
}

function buildMagma(): { map: THREE.Texture; emissiveMap: THREE.Texture } {
  const size = 256;
  const rng = mulberry32(777);
  const seeds: Array<[number, number]> = [];
  for (let i = 0; i < 34; i++) seeds.push([rng() * size, rng() * size]);
  const half = size / 2;
  const n = size * size;
  const crack = new Float32Array(n);
  const crust = new Float32Array(n);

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
      crack[i] = 1 - smoothstep(0, width, d2 - d1 + wobble);
      crust[i] = fbm(u, v, 5, 5, 305);
    }
  }

  const mapC = createCanvas(size);
  const emC = createCanvas(size);
  if (!mapC || !emC) return { map: new THREE.Texture(), emissiveMap: new THREE.Texture() };
  const mapImg = mapC.ctx.createImageData(size, size);
  const emImg = emC.ctx.createImageData(size, size);
  const md = mapImg.data;
  const ed = emImg.data;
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
  }
  mapC.ctx.putImageData(mapImg, 0, 0);
  emC.ctx.putImageData(emImg, 0, 0);
  return { map: toTexture(mapC.canvas, true, true), emissiveMap: toTexture(emC.canvas, true, true) };
}

// ── Metal ────────────────────────────────────────────────────────────────────

/** Plated brushed dark metal with panel seams and rivets. Tileable. */
export function makeMetalTexture(): THREE.Texture {
  return cached('metal', () => {
    const size = 256;
    const pair = createCanvas(size);
    if (!pair) return new THREE.Texture();
    const { canvas, ctx } = pair;
    const rng = mulberry32(31337);
    ctx.fillStyle = '#3b4048';
    ctx.fillRect(0, 0, size, size);

    // Brushed streaks
    for (let i = 0; i < 420; i++) {
      const y = Math.floor(rng() * size);
      const a = 0.02 + rng() * 0.07;
      ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(0,0,0,${a.toFixed(3)})`;
      ctx.fillRect(0, y, size, 1);
    }

    // Panels (irregular grid); each plate has a slightly different tone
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
        // Rivets inset from each corner
        const inset = 9;
        const corners: Array<[number, number]> = [
          [x0 + inset, y0 + inset], [x1 - inset, y0 + inset], [x0 + inset, y1 - inset], [x1 - inset, y1 - inset],
        ];
        for (const [px, py] of corners) {
          ctx.beginPath();
          ctx.arc(px, py, 3.4, 0, Math.PI * 2);
          ctx.fillStyle = '#15181c';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(px, py, 2.1, 0, Math.PI * 2);
          ctx.fillStyle = '#9aa2ab';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(px - 0.6, py - 0.6, 0.9, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.5)';
          ctx.fill();
        }
      }
    }
    // Seams: dark groove + a highlight on one side
    for (let i = 1; i < 3; i++) {
      ctx.fillStyle = '#16191d';
      ctx.fillRect(xs[i] - 1, 0, 2, size);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(xs[i] + 1, 0, 1, size);
      ctx.fillStyle = '#16191d';
      ctx.fillRect(0, ys[i] - 1, size, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, ys[i] + 1, size, 1);
    }
    // Grime blotches
    for (let i = 0; i < 50; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 10 + rng() * 30;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,0.10)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    return toTexture(canvas, true, true);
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

// ── Sprites ──────────────────────────────────────────────────────────────────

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
