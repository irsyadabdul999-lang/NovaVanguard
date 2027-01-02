import { useEffect, useMemo, useReducer, type CSSProperties } from 'react';
import type { PassiveId, SkillId, WeaponType } from '../types';

/**
 * Schematics — prosedural 2D "telemetry blueprint" pictures for the Hangar's Spek tab (Tipe Tembakan, Skill
 * Aktif, Skill Pasif) and the HUD's skill module. Drawn once on a small square canvas and cached as a data URL.
 * Style follows the Katalog pictures: real shapes on the dark surface tile, one accent per element, no icon fonts.
 *
 * Every picture is composed inside a SQUARE. Coordinates work from the centre in "units" (1 u = 1/52 of the
 * side), so the whole square is x, y ∈ [-26, 26]; forward = up. Keep essential shapes inside ±24 so the
 * dot-grid border stays clean.
 *
 * HUD crop: the skill module shows the inscribed circle of the same picture (r ≤ 26 u) with the keycap pad
 * covering r < 12 u — so a skill picture keeps its reading content in the ring 12–25 u around its centre.
 */

export type SchematicKind = 'weapon' | 'skill' | 'passive';

const INK = '#E6EDF5', ACCENT = '#73B3CE', COIN = '#E0A93E', PERM = '#3BB28F', SIT = '#9B82CF', DANGER = '#D95864';
const HOT = '#F59E0B', ICE = '#A5F3FC', VOLT = '#FDE047', PINK = '#E879F9';
const SURFACE = '#0F1622';

type Ctx = CanvasRenderingContext2D;
interface Pen { c: Ctx; cx: number; cy: number; u: number; hw: number; hh: number }

// ── primitives ──────────────────────────────────────────────────────────────
function dotGrid(p: Pen): void {
  const { c, u } = p;
  c.fillStyle = 'rgba(148,169,194,0.13)';
  const step = 8 * u;
  for (let y = step / 2; y < p.hh * 2; y += step) for (let x = step / 2; x < p.hw * 2; x += step) c.fillRect(x - 0.5, y - 0.5, 1, 1);
}
function glow(p: Pen, x: number, y: number, r: number, color: string, alpha = 1): void {
  const { c, u } = p;
  const g = c.createRadialGradient(p.cx + x * u, p.cy + y * u, 0, p.cx + x * u, p.cy + y * u, r * u);
  g.addColorStop(0, color); g.addColorStop(0.45, hexA(color, 0.55 * alpha)); g.addColorStop(1, hexA(color, 0));
  c.fillStyle = g; c.beginPath(); c.arc(p.cx + x * u, p.cy + y * u, r * u, 0, Math.PI * 2); c.fill();
}
function line(p: Pen, x1: number, y1: number, x2: number, y2: number, color: string, w = 1, dash?: number[]): void {
  const { c, u } = p;
  c.strokeStyle = color; c.lineWidth = w * u; c.lineCap = 'round'; c.setLineDash(dash ? dash.map((d) => d * u) : []);
  c.beginPath(); c.moveTo(p.cx + x1 * u, p.cy + y1 * u); c.lineTo(p.cx + x2 * u, p.cy + y2 * u); c.stroke(); c.setLineDash([]);
}
function poly(p: Pen, pts: [number, number][], color: string, w = 1, close = false, fill?: string): void {
  const { c, u } = p;
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(p.cx + x * u, p.cy + y * u) : c.moveTo(p.cx + x * u, p.cy + y * u)));
  if (close) c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (w > 0) { c.strokeStyle = color; c.lineWidth = w * u; c.lineJoin = 'round'; c.stroke(); }
}
function ring(p: Pen, x: number, y: number, r: number, color: string, w = 1, dash?: number[], ry = r): void {
  const { c, u } = p;
  c.strokeStyle = color; c.lineWidth = w * u; c.setLineDash(dash ? dash.map((d) => d * u) : []);
  c.beginPath(); c.ellipse(p.cx + x * u, p.cy + y * u, r * u, ry * u, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
}
function arc(p: Pen, x: number, y: number, r: number, a0: number, a1: number, color: string, w = 1, dash?: number[], ry = r): void {
  const { c, u } = p;
  c.strokeStyle = color; c.lineWidth = w * u; c.lineCap = 'round'; c.setLineDash(dash ? dash.map((d) => d * u) : []);
  c.beginPath(); c.ellipse(p.cx + x * u, p.cy + y * u, r * u, ry * u, 0, a0, a1); c.stroke(); c.setLineDash([]);
}
/** dashed quadratic curve (a homing missile's flight path) */
function curve(p: Pen, x1: number, y1: number, cx: number, cy: number, x2: number, y2: number, color: string, w = 0.9): void {
  const { c, u } = p;
  c.strokeStyle = color; c.lineWidth = w * u; c.setLineDash([1.6 * u, 1.6 * u]);
  c.beginPath(); c.moveTo(p.cx + x1 * u, p.cy + y1 * u); c.quadraticCurveTo(p.cx + cx * u, p.cy + cy * u, p.cx + x2 * u, p.cy + y2 * u); c.stroke(); c.setLineDash([]);
}
/** a glowing capsule (a bolt / needle / plasma) from (x1,y1) to (x2,y2) */
function bolt(p: Pen, x1: number, y1: number, x2: number, y2: number, w: number, color: string, core = '#ffffff'): void {
  line(p, x1, y1, x2, y2, hexA(color, 0.16), w * 2.6);
  line(p, x1, y1, x2, y2, color, w);
  line(p, x1, y1, x2, y2, hexA(core, 0.9), Math.max(0.6, w * 0.4));
}
/** deterministic irregular rock silhouette */
function rock(p: Pen, x: number, y: number, r: number, color: string, seed = 1, fill = hexA(SURFACE, 0.9)): void {
  const pts: [number, number][] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const k = 0.78 + 0.22 * Math.abs(Math.sin(i * 12.9898 + seed * 78.233));
    pts.push([x + Math.cos(a) * r * k, y + Math.sin(a) * r * k]);
  }
  poly(p, pts, color, 1, true, fill);
}
/** small ship chevron (nose up), tinted fill */
function ship(p: Pen, x: number, y: number, s: number, color: string): void {
  poly(p, [[x, y - s], [x + s * 0.85, y + s * 0.55], [x + s * 0.35, y + s * 0.3], [x, y + s * 0.55], [x - s * 0.35, y + s * 0.3], [x - s * 0.85, y + s * 0.55]], color, 1, true, hexA(color, 0.14));
}
function shipDashed(p: Pen, x: number, y: number, s: number, color: string): void {
  const { c, u } = p;
  const pts: [number, number][] = [[x, y - s], [x + s * 0.85, y + s * 0.55], [x + s * 0.35, y + s * 0.3], [x, y + s * 0.55], [x - s * 0.35, y + s * 0.3], [x - s * 0.85, y + s * 0.55]];
  c.strokeStyle = color; c.lineWidth = 1 * u; c.setLineDash([2 * u, 2 * u]); c.beginPath();
  pts.forEach(([px, py], i) => (i ? c.lineTo(p.cx + px * u, p.cy + py * u) : c.moveTo(p.cx + px * u, p.cy + py * u)));
  c.closePath(); c.stroke(); c.setLineDash([]);
}
function zig(p: Pen, x1: number, y1: number, x2: number, y2: number, color: string, amp = 2.5, w = 1.2): void {
  const n = 5, pts: [number, number][] = [[x1, y1]];
  for (let i = 1; i < n; i++) {
    const t = i / n, k = (i % 2 ? 1 : -1) * amp;
    pts.push([x1 + (x2 - x1) * t + k, y1 + (y2 - y1) * t]);
  }
  pts.push([x2, y2]);
  line(p, x1, y1, x2, y2, hexA(color, 0.2), w * 3);
  poly(p, pts, color, w);
}
function tag(p: Pen, text: string, x: number, y: number, color: string, size = 6): void {
  const { c, u } = p;
  c.fillStyle = color; c.font = `600 ${size * u}px "IBM Plex Mono", ui-monospace, monospace`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, p.cx + x * u, p.cy + y * u);
}
function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function hexShard(p: Pen, x: number, y: number, len: number, wid: number, color: string): void {
  poly(p, [[x, y - len], [x + wid, y - len * 0.45], [x + wid, y + len * 0.5], [x, y + len], [x - wid, y + len * 0.5], [x - wid, y - len * 0.45]], color, 1, true, hexA(color, 0.22));
  line(p, x, y - len * 0.9, x, y + len * 0.9, hexA('#ffffff', 0.7), 0.6);
}
function missile(p: Pen, x: number, y: number, s: number, color: string): void {
  poly(p, [[x, y - s], [x + s * 0.38, y - s * 0.2], [x + s * 0.38, y + s * 0.7], [x, y + s * 0.4], [x - s * 0.38, y + s * 0.7], [x - s * 0.38, y - s * 0.2]], color, 0.9, true, hexA(color, 0.3));
  line(p, x, y + s * 0.8, x, y + s * 1.3, hexA(COIN, 0.8), 1);
}
/** the coin glyph used all over the UI: amber disc + darker inner ring */
function coin(p: Pen, x: number, y: number, r: number): void {
  cfill(p, x, y, r, COIN);
  ring(p, x, y, r * 0.58, 'rgba(11,19,29,0.55)', 0.9);
}
function cfill(p: Pen, x: number, y: number, r: number, color: string): void {
  const { c, u } = p;
  c.fillStyle = color; c.beginPath(); c.arc(p.cx + x * u, p.cy + y * u, r * u, 0, Math.PI * 2); c.fill();
}
/** small kite-shaped drone (Wingman / Omega escorts), tinted fill */
function drone(p: Pen, x: number, y: number, s: number, color: string): void {
  poly(p, [[x, y - s], [x + s * 0.8, y + s * 0.1], [x, y + s * 0.75], [x - s * 0.8, y + s * 0.1]], color, 1, true, hexA(color, 0.28));
  line(p, x, y - s * 0.5, x, y + s * 0.4, hexA('#ffffff', 0.55), 0.6);
}
/** short arrow from radius r0 to r1 at angle a (direction: inward when r1 < r0) */
function radial(p: Pen, a: number, r0: number, r1: number, color: string, w = 1.2): void {
  const x0 = Math.cos(a) * r0, y0 = Math.sin(a) * r0, x1 = Math.cos(a) * r1, y1 = Math.sin(a) * r1;
  line(p, x0, y0, x1, y1, color, w);
  const h = 2.6, ux = Math.cos(a), uy = Math.sin(a), k = (x1 - x0) * ux + (y1 - y0) * uy > 0 ? 1 : -1; // arrow head points toward r1
  poly(p, [[x1 + k * ux * h * 1.2, y1 + k * uy * h * 1.2], [x1 - k * uy * h * 0.75, y1 + k * ux * h * 0.75], [x1 + k * uy * h * 0.75, y1 - k * ux * h * 0.75]], color, 0, true, color);
}
/** three short ticks radiating from (x, y) — a hit / impact spark */
function spark(p: Pen, x: number, y: number, a: number, color: string, r = 2.2, len = 3): void {
  for (const da of [-0.6, 0, 0.6]) {
    const t = a + da;
    line(p, x + Math.cos(t) * r, y + Math.sin(t) * r, x + Math.cos(t) * (r + len), y + Math.sin(t) * (r + len), color, 0.9);
  }
}

// ── weapons (the volley shapes follow Volley.ts at Overclock L1: what the picture shows is what fires) ────
const WEAPON: Record<WeaponType, (p: Pen) => void> = {
  twinPulse(p) { // VX-01: both nose cannons fire (L1 = 2 bolts), nearly parallel lanes
    ship(p, 0, 17, 5, ACCENT);
    for (const x of [-4.5, 4.5]) { bolt(p, x * 0.35, 10.5, x, -22, 2.4, ACCENT); glow(p, x, -9, 4, ACCENT, 0.45); }
  },
  triNeedle(p) { // ST-04: three needles at L1 from the two alternating muzzles, in a narrow cone
    ship(p, 0, 17, 5, ACCENT);
    line(p, -5, 13, -5, 16, ACCENT, 1.4); line(p, 5, 13, 5, 16, ACCENT, 1.4);
    for (const [x0, x1] of [[-5, -8.5], [5, 5], [-5, -1.5]]) {
      bolt(p, x0, 12.5, x1, -21, 1.2, ACCENT);
      poly(p, [[x1, -24], [x1 + 2, -19], [x1 - 2, -19]], INK, 0, true, INK);
    }
  },
  flakSpread(p) { // BR-07: three plasma pellets at L1, fanned wide (two more per Overclock level)
    ship(p, 0, 17, 5, ACCENT);
    line(p, -3, 13, -1.5, 10, ACCENT, 1.4); line(p, 3, 13, 1.5, 10, ACCENT, 1.4);
    for (const [x, y] of [[-15, -16], [0, -21], [15, -16]]) {
      line(p, 0, 11, x, y, hexA(ACCENT, 0.3), 0.8, [2, 2]);
      glow(p, x, y, 6, ACCENT, 0.85); glow(p, x, y, 2.4, '#ffffff', 0.9);
    }
  },
  thermalBeam(p) { // SR-12: one continuous piercing column burning through a line of rocks
    ship(p, 0, 17, 5, HOT);
    line(p, 0, 12, 0, -25, hexA(HOT, 0.2), 10); line(p, 0, 12, 0, -25, HOT, 3.6); line(p, 0, 12, 0, -25, hexA('#ffffff', 0.85), 1.2);
    rock(p, 0, 5, 4, hexA(INK, 0.45), 7, hexA(SURFACE, 0.35));
    rock(p, 0, -7, 5.5, hexA(INK, 0.75), 3, hexA(SURFACE, 0.5));
    line(p, -2.5, -10, 1.5, -5, HOT, 0.9); line(p, 1.5, -9, -1, -4, HOT, 0.9);
    glow(p, 0, -7, 6.5, HOT, 0.55);
    for (const y of [-18, -15.5]) { line(p, -3, y, -1.5, y - 2, hexA(HOT, 0.5), 0.8); line(p, 3, y, 1.5, y - 2, hexA(HOT, 0.5), 0.8); }
  },
  cryoShards(p) { // CR-09: two crystals at L1; on impact each splits into two fragments flying sideways
    ship(p, 0, 17, 5, ICE);
    hexShard(p, -6, -5, 9, 2.6, ICE); hexShard(p, 6, -5, 9, 2.6, ICE);
    glow(p, 0, -5, 8, ICE, 0.3);
    line(p, -7, 4, -15, 12, hexA(ICE, 0.65), 0.9, [1.5, 1.5]); line(p, 7, 4, 15, 12, hexA(ICE, 0.65), 0.9, [1.5, 1.5]);
    hexShard(p, -17, 15, 3.5, 1.4, ICE); hexShard(p, 17, 15, 3.5, 1.4, ICE);
  },
  ricochetDisc(p) { // NV-15: one disc at L1, its throw lane then two real bounces between three rocks
    ship(p, 0, 17, 5, PINK);
    rock(p, -7, -4, 4, hexA(INK, 0.7), 5, hexA(SURFACE, 0.85)); rock(p, 12, 3, 4.2, hexA(INK, 0.7), 9, hexA(SURFACE, 0.85)); rock(p, -13, -15, 3.6, hexA(INK, 0.7), 2, hexA(SURFACE, 0.85));
    line(p, 0, 12, -6, -3, hexA(PINK, 0.85), 1, [2, 2]); line(p, -7, -4, 11, 3, hexA(PINK, 0.85), 1, [2, 2]); line(p, 12, 3, -12, -14, hexA(PINK, 0.6), 1, [2, 2]);
    ring(p, -3, 5, 5, PINK, 1.5, undefined, 1.8); glow(p, -3, 5, 6, PINK, 0.8);
    ring(p, -7, -4, 7.5, hexA(PINK, 0.5), 0.8); ring(p, 12, 3, 7.5, hexA(PINK, 0.5), 0.8);
  },
  homingMissiles(p) { // PH-20: two missiles at L1 from the wing rails, curving onto one locked target
    ship(p, 0, 17, 5, ACCENT);
    const T: [number, number] = [7, -11];
    poly(p, [[T[0] - 10, T[1] - 8], [T[0] + 10, T[1] - 8], [T[0] + 10, T[1] + 8], [T[0] - 10, T[1] + 8]], DANGER, 0.9, true, hexA(DANGER, 0.12));
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      line(p, T[0] + sx * 10, T[1] + sy * 8, T[0] + sx * 10, T[1] + sy * 3.5, DANGER, 1.2); line(p, T[0] + sx * 10, T[1] + sy * 8, T[0] + sx * 5, T[1] + sy * 8, DANGER, 1.2);
    }
    rock(p, T[0], T[1], 4.5, hexA(INK, 0.8), 11, hexA(SURFACE, 0.9)); glow(p, T[0], T[1], 4, DANGER, 0.6);
    curve(p, -4, 13, -10, 3, T[0], T[1] + 4, hexA(ACCENT, 0.7)); curve(p, 4, 13, 12, 5, T[0] + 3, T[1] + 3, hexA(ACCENT, 0.7));
    missile(p, -8, 7, 4, ACCENT); missile(p, 11, 8, 4, ACCENT);
  },
  chainLightning(p) { // VL-24: the first target, then one jump per hop at L1 (2 + level targets in all)
    ship(p, 0, 17, 5, VOLT);
    rock(p, -3, 2, 4, hexA(INK, 0.7), 4, hexA(SURFACE, 0.9)); rock(p, 13, -9, 3.6, hexA(INK, 0.7), 7, hexA(SURFACE, 0.9)); rock(p, -14, -13, 3.6, hexA(INK, 0.7), 1, hexA(SURFACE, 0.9));
    zig(p, 0, 13, -3, 2, VOLT, 2); zig(p, -3, 2, 13, -9, VOLT, 2.5); zig(p, -3, 2, -14, -13, VOLT, 2.5);
    glow(p, -3, 2, 4.5, VOLT, 0.9); glow(p, 13, -9, 3.5, VOLT, 0.6); glow(p, -14, -13, 3.5, VOLT, 0.6);
  },
  prismWave(p) { // AS-30: one wide wave crest at L1 clearing the corridor (+1 crest at L3 and L5)
    ship(p, 0, 19, 4.5, ACCENT);
    for (const [r, a] of [[26, 0.95], [31, 0.55]]) arc(p, 0, 24, r, Math.PI * 1.2, Math.PI * 1.8, hexA(ACCENT, a), 2);
    glow(p, 0, 4, 5, ACCENT, 0.9);
    line(p, -22, -2, 22, -2, hexA(ACCENT, 0.25), 0.8, [2, 3]);
  },
  omegaCannon(p) { // OM-99: piercing centre rail + two wing plasma at L1, plus the two escorts' synced shots
    ship(p, 0, 17, 5, ACCENT);
    bolt(p, 0, 12, 0, -24, 2.6, INK);
    bolt(p, -4, 12, -10, -10, 1.6, ACCENT); bolt(p, 4, 12, 10, -10, 1.6, ACCENT);
    for (const s of [-1, 1]) {
      drone(p, s * 20, 10, 5, PERM);
      line(p, s * 17, 12, s * 13, 13, hexA(PERM, 0.45), 0.8, [1.5, 2]);
      bolt(p, s * 20, 7, s * 21, -9, 1, PERM);
    }
  },
};

// ── active skills (reading content in the ring 12–25 u: the HUD shows the inscribed circle, pad covers r < 12) ──
const SKILL: Record<SkillId, (p: Pen) => void> = {
  overdriveBarrage(p) { // fire rate ×2 for 5 s: a denser fan of bolts
    ship(p, 0, 13, 5, ACCENT);
    for (const x of [-16, -9.6, -3.2, 3.2, 9.6, 16]) { bolt(p, x * 0.25, 9, x, -21, 2, ACCENT); glow(p, x, -11, 4, ACCENT, 0.55); }
    tag(p, '2×', -16, 20, INK, 7); tag(p, '5s', 16, 20, hexA(INK, 0.6), 6);
  },
  phaseDash(p) { // a lightning slide along the movement direction; whatever it passes through shatters
    const path: [number, number][] = [[-22, 6.5], [20, -7]];
    line(p, path[0][0], path[0][1], path[1][0], path[1][1], hexA(ACCENT, 0.45), 0.9, [2, 2]);
    shipDashed(p, -19, 5.5, 5, hexA(ACCENT, 0.35)); shipDashed(p, -13, 3.6, 5, hexA(ACCENT, 0.6));
    rock(p, -5, 1, 4.5, hexA(INK, 0.4), 6, 'transparent');
    for (const [x, y, s] of [[-1, -4.3, 1.6], [1.5, 5.7, 1.3], [3, 0.7, 1.1]]) poly(p, [[x, y - s * 1.6], [x + s, y + s]], hexA(ACCENT, 0.7), 0.8, true, hexA(ACCENT, 0.25));
    ship(p, 13, -3.5, 6, ACCENT);
  },
  aegisDome(p) { // hexagonal energy dome, 360°: three meteors bounce off its faces
    ship(p, 0, 5, 5, ACCENT);
    poly(p, [[0, -16], [18.2, -5.5], [18.2, 15.5], [0, 26], [-18.2, 15.5], [-18.2, -5.5]], ACCENT, 1.5, true);
    poly(p, [[0, -12.5], [15.2, -3.75], [15.2, 12.75], [0, 21.5], [-15.2, 12.75], [-15.2, -3.75]], hexA(ACCENT, 0.45), 0.9, true);
    for (const [x, y, sx, sy] of [[-16, -21, -11.3, -10.9], [14, -21, 9.3, -11], [23, 5, 18.2, 5]]) {
      rock(p, x, y, 2.6, DANGER, x, hexA(DANGER, 0.25));
      line(p, x, y, sx, sy, hexA(DANGER, 0.55), 0.8, [1, 1.5]);
      spark(p, sx, sy, Math.atan2(sy - y, sx - x), ACCENT, 1.5, 2.5);
    }
  },
  solarFlare(p) { // an expanding heat wave; what survives keeps burning (Solar Overheat follows)
    ship(p, 0, 6, 5, HOT);
    ring(p, 0, 6, 11, hexA(HOT, 0.45), 1); ring(p, 0, 6, 17, hexA(HOT, 0.9), 1.6); ring(p, 0, 6, 24, hexA(HOT, 0.35), 1.1);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; line(p, Math.cos(a) * 17, 6 + Math.sin(a) * 17, Math.cos(a) * 21, 6 + Math.sin(a) * 21, HOT, 1.1); }
    for (const [x, y, r, s] of [[-19, -9, 4, 8], [19, -3, 3.6, 3]]) {
      rock(p, x, y, r, hexA(HOT, 0.9), s, hexA(HOT, 0.25));
      for (let k = -1; k <= 1; k++) line(p, x + k * 1.8, y - r - 0.5, x + k * 2.6, y - r - 4, HOT, 1);
    }
    tag(p, 'OVERHEAT 5s', 0, -22.5, hexA(HOT, 0.8), 5.2); // above the outer ring, clear of every line
  },
  absoluteZero(p) { // a six-armed frost field: everything inside is slowed 70 %
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, x = Math.cos(a) * 16, y = Math.sin(a) * 16;
      line(p, 0, 0, x, y, ICE, 1.3);
      const bx = Math.cos(a) * 10, by = Math.sin(a) * 10;
      line(p, bx, by, bx + Math.cos(a + 0.65) * 4, by + Math.sin(a + 0.65) * 4, ICE, 1); line(p, bx, by, bx + Math.cos(a - 0.65) * 4, by + Math.sin(a - 0.65) * 4, ICE, 1);
    }
    glow(p, 0, 0, 6, ICE, 0.8);
    ring(p, 0, 0, 21, hexA(ICE, 0.35), 0.9, [2, 2.5]);
    for (const [x, y, s] of [[-19, 7, 4], [18, -9, 4], [-12, -19, 3]]) { rock(p, x, y, s, hexA(INK, 0.7), s, hexA(SURFACE, 0.9)); line(p, x + 5, y + 4, x + 2, y + 2, hexA(ICE, 0.6), 0.8, [1, 1.5]); }
    tag(p, '−70%', 0, 23.5, ICE, 5.5);
  },
  supernova(p) { // implosion: everything is pulled to one point, then the blast + Resonance
    // 8 inward arrows over 290°, leaving the bottom wedge free for the tag
    for (let i = 0; i < 8; i++) radial(p, (125 + i * (290 / 7)) * Math.PI / 180, 25, 19, hexA(PINK, 0.8), 1.2);
    ring(p, 0, 0, 15, hexA(PINK, 0.9), 1.4);
    glow(p, 0, 0, 11, PINK, 0.95); glow(p, 0, 0, 4.5, '#ffffff', 0.9);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + 0.3; line(p, Math.cos(a) * 7, Math.sin(a) * 7, Math.cos(a) * 12.5, Math.sin(a) * 12.5, INK, 1); }
    tag(p, 'RESONANCE', 0, 23.5, hexA(PINK, 0.9), 4.8);
  },
  ghostProtocol(p) { // phased ship: obstacles pass straight through it
    ring(p, 0, 0, 15, hexA(SIT, 0.45), 0.9, [2, 2]); ring(p, 0, 0, 22, hexA(SIT, 0.3), 0.8, [1.5, 2.5]);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.3; line(p, Math.cos(a) * 20, Math.sin(a) * 20, Math.cos(a) * 24, Math.sin(a) * 24, hexA(SIT, 0.9), 1); }
    shipDashed(p, 0, 0, 7, SIT);
    rock(p, -16, 9, 4, hexA(INK, 0.4), 11, 'transparent'); rock(p, 15, -10, 3.5, hexA(INK, 0.4), 12, 'transparent');
    tag(p, 'PHASE 4s', 0, 23, hexA(SIT, 0.95), 5.5);
  },
  empStorm(p) { // a radial storm: every struck target throws arcs at its neighbours (+2 jumps while Overloaded)
    glow(p, 0, 0, 7, VOLT, 0.9); ring(p, 0, 0, 13, hexA(VOLT, 0.5), 1); ring(p, 0, 0, 20, hexA(VOLT, 0.3), 0.9);
    const nodes: [number, number][] = [[-19, -6], [17, -11], [-16, 12], [18, 9], [0, -21]];
    for (const [x, y] of nodes) { zig(p, 0, 0, x, y, VOLT, 2, 1.1); ring(p, x, y, 4, hexA(VOLT, 0.9), 1.2); glow(p, x, y, 4, VOLT, 0.7); }
    tag(p, 'OVERLOAD +2', 0, 23.5, hexA(VOLT, 0.9), 5.2);
  },
  singularity(p) { // a vortex: matter spirals to the core, coins at the core count double
    for (let i = 0; i < 3; i++) arc(p, 0, 0, 11 + i * 6, i * 1.1, i * 1.1 + Math.PI * 1.35, hexA(PINK, 0.85 - i * 0.2), 1.3);
    glow(p, 0, 0, 8, PINK, 1); glow(p, 0, 0, 3.5, '#0A1019', 1); ring(p, 0, 0, 3.5, INK, 0.8);
    for (const [x, y] of [[-21, 9], [20, -11], [-14, 18], [17, 16]]) { rock(p, x, y, 3.4, hexA(INK, 0.7), x, hexA(SURFACE, 0.9)); line(p, x * 0.85, y * 0.85, x * 0.7, y * 0.7, hexA(PINK, 0.7), 0.9, [1.2, 1.4]); }
    coin(p, 7, -6, 3); tag(p, '2×', 15, -10, COIN, 6);
  },
  orbitalJudgement(p) { // three giant laser pillars sweep the field for 4 s
    for (const x of [-16, 0, 16]) { line(p, x, 26, x, -26, hexA(INK, 0.18), 9); line(p, x, 26, x, -26, ACCENT, 2.2); line(p, x, 26, x, -26, '#ffffff', 0.9); }
    ship(p, 0, 18, 5, INK);
    for (const [x, y, s] of [[-16, -6, 4], [16, 2, 3.5], [0, -17, 5]]) rock(p, x, y, s, hexA(DANGER, 0.8), x, hexA(DANGER, 0.2));
    tag(p, '4s', 22, 20, hexA(INK, 0.8), 6);
  },
};

// ── passives (full square) ───────────────────────────────────────────────────
const PASSIVE: Record<PassiveId, (p: Pen) => void> = {
  balancedHull(p) { // +15 % coins and a wider base magnet radius
    ship(p, 0, 2, 6, PERM); poly(p, [[-12, 14], [-9, -8], [0, -14], [9, -8], [12, 14]], PERM, 1.2);
    for (const [x, y] of [[-20, 8], [21, 6], [-22, -9], [23, -10]]) { coin(p, x, y, 3.4); line(p, x * 0.7, y * 0.7, x * 0.5, y * 0.5, hexA(COIN, 0.5), 0.8, [1.2, 1.4]); }
    tag(p, '+15%', 0, 22, COIN, 6);
  },
  adrenaline(p) { // slim hitbox: a near miss scores +150 and shortens the skill cooldown
    ship(p, 9, 2, 6, COIN);
    for (const y of [-6, 2, 10]) line(p, -24 + (y === 2 ? 0 : 6), y, -4, y, hexA(COIN, 0.5 - Math.abs(y - 2) * 0.02), 1);
    rock(p, 18, -8, 5, hexA(INK, 0.8), 4, hexA(SURFACE, 0.9));
    arc(p, 9, 2, 15, -1.05, 1.05, hexA(COIN, 0.9), 1.2, [2, 1.5]);
    tag(p, 'NEAR MISS', 0, 21, hexA(COIN, 0.9), 5.2);
  },
  bulkhead(p) { // +2 Max HP (armour plates) and a mini-shield charge regenerating every 25 s
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) poly(p, [[-24 + i * 16, -22 + j * 12], [-10 + i * 16, -22 + j * 12], [-10 + i * 16, -12 + j * 12], [-24 + i * 16, -12 + j * 12]], PERM, 1, true, hexA(PERM, 0.12 + (i === 1 && j === 0 ? 0.12 : 0)));
    poly(p, [[0, 7], [6, 10.5], [6, 17.5], [0, 21], [-6, 17.5], [-6, 10.5]], PERM, 1.2, true, hexA(PERM, 0.22));
    line(p, 0, 11.5, 0, 16.5, PERM, 1.2); line(p, -2.4, 14, 2.4, 14, PERM, 1.2);
    glow(p, 0, 14, 5, PERM, 0.7);
    tag(p, '+2 HP', 15, 14, PERM, 6);
  },
  coronaBurn(p) { // attacks set targets on fire; a burning target that dies spreads the fire and drops +1 coin
    rock(p, 0, -2, 8, hexA(HOT, 0.9), 3, hexA(SURFACE, 0.9));
    for (let i = 0; i < 7; i++) { const a = -Math.PI * 0.9 + (i / 6) * Math.PI * 0.8; const x = Math.cos(a) * 10, y = -2 + Math.sin(a) * 10; line(p, x, y, x + Math.cos(a) * 5, y + Math.sin(a) * 5 - 2.5, HOT, 1.3); }
    glow(p, 0, -8, 9, HOT, 0.6);
    rock(p, 18, 8, 4, hexA(INK, 0.8), 7, hexA(SURFACE, 0.9)); line(p, 12, 5, 16, 7, HOT, 1); line(p, 20, 3, 21, 0, HOT, 1);
    line(p, 8, 2, 13, 6, hexA(HOT, 0.6), 0.8, [1.5, 1.5]);
    coin(p, -19, 10, 3.6); tag(p, '+1', -19, 18, COIN, 6);
  },
  frostAura(p) { // obstacles near the ship are slowed 25 % automatically
    ship(p, 0, 6, 6, ICE); ring(p, 0, 6, 14, hexA(ICE, 0.45), 1, [2, 2]); ring(p, 0, 6, 21, hexA(ICE, 0.22), 0.8, [1.5, 2.5]);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.4; line(p, Math.cos(a) * 14, 6 + Math.sin(a) * 14, Math.cos(a) * 17, 6 + Math.sin(a) * 17, ICE, 1); }
    rock(p, 15, -9, 4.5, hexA(INK, 0.8), 9, hexA(SURFACE, 0.9)); line(p, 19, -5, 16, -7, hexA(ICE, 0.7), 0.8, [1, 1.5]);
    tag(p, '−25%', 0, 24, ICE, 5.5);
  },
  chainResonance(p) { // a meteor that dies sets off a small blast (25 % damage) on its neighbours
    glow(p, -12, 0, 9, PINK, 0.9);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; line(p, -12 + Math.cos(a) * 5, Math.sin(a) * 5, -12 + Math.cos(a) * 12, Math.sin(a) * 12, PINK, 1.2); }
    ring(p, -12, 0, 17, hexA(PINK, 0.8), 1.3); ring(p, -12, 0, 24, hexA(PINK, 0.3), 0.9);
    rock(p, 12, -10, 4.5, hexA(INK, 0.8), 5, hexA(SURFACE, 0.9)); rock(p, 14, 10, 4, hexA(INK, 0.8), 2, hexA(SURFACE, 0.9)); rock(p, 22, 0, 4, hexA(INK, 0.8), 8, hexA(SURFACE, 0.9));
    line(p, -3, -3, 8, -8, hexA(PINK, 0.6), 0.8, [1.5, 1.5]); line(p, -2, 8, 10, 10, hexA(PINK, 0.5), 0.8, [1.5, 1.5]); line(p, 3, 0, 17, 0, hexA(PINK, 0.5), 0.8, [1.5, 1.5]);
  },
  phantomMagnet(p) { // 2× magnet range: coins and buffs drift in from far away
    ship(p, 0, 4, 6, SIT);
    for (const r of [13, 20]) { arc(p, 0, 4, r, Math.PI * 1.15, Math.PI * 1.85, hexA(SIT, 0.7 - r * 0.01), 1.1, [2, 1.8]); arc(p, 0, 4, r, Math.PI * 0.15, Math.PI * 0.85, hexA(SIT, 0.7 - r * 0.01), 1.1, [2, 1.8]); }
    for (const [x, y] of [[-21, 8], [19, -9], [-17, -14], [22, 14]]) { coin(p, x, y, 3.4); line(p, x * 0.78, y * 0.78, x * 0.55, y * 0.55, hexA(COIN, 0.5), 0.8, [1.2, 1.4]); }
    tag(p, '2×', 0, -22.5, SIT, 7); // above the outer field arc, clear of every line
  },
  staticRecharge(p) { // every 10 targets destroyed: −1.5 s skill cooldown
    poly(p, [[-20, -8], [-5, -8], [-5, 8], [-20, 8]], VOLT, 1.3, true, hexA(VOLT, 0.08)); poly(p, [[-5, -3.5], [-2.5, -3.5], [-2.5, 3.5], [-5, 3.5]], VOLT, 1.3, true);
    poly(p, [[-14, -5], [-18, 1], [-13, 1], [-17, 6], [-9, -1], [-14, -1]], VOLT, 0.9, true, hexA(VOLT, 0.6));
    arc(p, 12, 0, 8, -Math.PI / 2, Math.PI * 0.9, hexA(VOLT, 0.35), 2); arc(p, 12, 0, 8, -Math.PI / 2, Math.PI * 0.35, VOLT, 2);
    tag(p, '−1.5s', 12, 16, VOLT, 6);
  },
  celestialLuck(p) { // +25 % buff drop rate, +2 s temporary buffs
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; line(p, -7, -2, -7 + Math.cos(a) * 11, -2 + Math.sin(a) * 11, COIN, 1.4); }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; line(p, -7, -2, -7 + Math.cos(a) * 6, -2 + Math.sin(a) * 6, hexA(COIN, 0.6), 1); }
    glow(p, -7, -2, 6, COIN, 0.8);
    tag(p, '+25%', -7, 17, hexA(COIN, 0.95), 5.5);
    ring(p, 15, -2, 5.5, hexA(ACCENT, 0.35), 1.2);
    arc(p, 15, -2, 5.5, -Math.PI / 2, Math.PI * 0.65, ACCENT, 1.6);
    tag(p, '+2s', 15, -14, hexA(ACCENT, 0.95), 5.5);
  },
  apexSovereign(p) { // two permanent escorts + one free Emergency Revive per run
    ship(p, 0, -1, 7, INK);
    for (const s of [-1, 1]) { drone(p, s * 20, -6, 5.5, PERM); line(p, s * 16, -5, s * 8, -3, hexA(PERM, 0.5), 0.8, [1.5, 2]); }
    poly(p, [[-13, 11], [-8, 14], [-8, 20], [-13, 23], [-18, 20], [-18, 14]], DANGER, 1.2, true, hexA(DANGER, 0.12));
    line(p, -13, 14.5, -13, 19.5, DANGER, 1.3); line(p, -15.4, 17, -10.6, 17, DANGER, 1.3);
    tag(p, 'REVIVE 1×', 8, 17, hexA(DANGER, 0.9), 5.5);
  },
};

// ── render + cache ──────────────────────────────────────────────────────────
const cache = new Map<string, string>();
let fontSynced = false;
let fontSyncPromise: Promise<void> | null = null;

function ensureFontSynced(): Promise<void> | null {
  if (fontSynced || typeof document === 'undefined' || !document.fonts) return null;
  if (document.fonts.check('600 12px "IBM Plex Mono"')) {
    fontSynced = true;
    return null;
  }
  if (!fontSyncPromise) {
    fontSyncPromise = Promise.race([
      document.fonts.ready.then(() => document.fonts.load('600 12px "IBM Plex Mono"')).then(() => undefined),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
    ])
      .catch(() => undefined)
      .then(() => {
        if (!fontSynced) {
          fontSynced = true;
          cache.clear();
        }
      });
  }
  return fontSyncPromise;
}

/** draws once per (kind, id, size, dpr); returns a PNG data URL ('' when canvas is unavailable, e.g. SSR) */
export function schematicUrl(kind: SchematicKind, id: string, size: number, dpr = 3): string {
  const key = `${kind}:${id}:${size}@${dpr}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.round(size * dpr);
  const c = canvas.getContext('2d');
  if (!c) return '';
  c.scale(dpr, dpr);
  const p: Pen = { c, cx: size / 2, cy: size / 2, u: size / 52, hw: size / 2, hh: size / 2 };
  c.fillStyle = SURFACE; c.fillRect(0, 0, size, size);
  dotGrid(p);
  const draw = kind === 'weapon' ? WEAPON[id as WeaponType] : kind === 'skill' ? SKILL[id as SkillId] : PASSIVE[id as PassiveId];
  c.save();
  if (draw) draw(p);
  c.restore();
  const url = canvas.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

/**
 * Picture tile (square). `size` = the CSS side it is drawn for (Spek tiles and the HUD skill module both use 96,
 * so a skill is drawn once and shared). Size it with the className (h-24 w-24 …); the drawing scales with it.
 */
export function Schematic({ kind, id, className = '', style, size = 96 }: { kind: SchematicKind; id: string; className?: string; style?: CSSProperties; size?: number }) {
  // `tick` changes only once when the web font finishes loading → the memo below recomputes with the new face
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const pending = ensureFontSynced();
    if (!pending) return;
    let live = true;
    void pending.then(() => { if (live) bump(); });
    return () => { live = false; };
  }, []);
  const url = useMemo(() => schematicUrl(kind, id, size), [kind, id, size, tick]);
  return <div aria-hidden="true" className={`pointer-events-none select-none ${className}`} style={{ backgroundImage: `url(${url})`, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat', ...style }} />;
}
