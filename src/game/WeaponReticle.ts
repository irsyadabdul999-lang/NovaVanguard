import * as THREE from 'three';
import type { Obstacle } from './ObstacleFactory';
import type { GameEngine } from './GameEngine';
import { damp, lerp } from './constants';
import { weaponVolley, type VolleyItem } from './Volley';

/**
 * Adaptive Weapon Reticle — one 2D canvas overlay on top of the WebGL viewport, redrawn by the engine loop.
 *
 * Every mark is one projectile of the volley fireProjectiles() really launches (the shared layout in Volley.ts:
 * muzzle world position, lateral offset, lateral speed, forward speed, collision radius) projected with the
 * live camera — so the mark count always equals the projectile count, at every Weapon Overclock level. A mark
 * floats at a reference depth while its lane is clear (cyan #7dd3fc) and glides onto the first shootable thing
 * in its lane, turning amber #fbbf24 (~100 ms ease). Laser gates and gravity anomalies cannot be shot, so lanes
 * ignore them. Shapes follow the weapon:
 *
 *   twinPulse      one dot per bolt (2 at L1, +1 per level)
 *   triNeedle      one small dot per needle (3 at L1, +1 per level)
 *   flakSpread     `(   )` fan bracket with one micro tick per pellet (3 at L1, +2 per level, 9 from L4)
 *   thermalBeam    one thin precision dot + "+N" pierce counter (width follows the level)
 *   cryoShards     one crystal per shard (2 at L1, +1 per level, 5 from L4); chevrons mark the split direction
 *   ricochetDisc   one ring per disc (1 at L1, 2 at L3, 3 at L5) + dashed lines to ≤2 real bounce candidates
 *   homingMissiles lock-on box on the target + one missile pip per missile (2 at L1, 3 at L2–3, 4 from L4)
 *   chainLightning main reticle + one zig-zag per real jump (1 + level, +2 while Overloaded)
 *   prismWave      wide ellipse framing the corridor + one wave glyph per wave (1 / 2 / 3)
 *   omegaCannon    centre dot (rail) + one pip per wing plasma (2, or 4 from L3)
 *
 * Wingman drones add nothing. Micro hit-marks (×) are pooled per target and rate-limited. React never
 * re-renders here.
 */

interface Pt { x: number; y: number }
/** one straight projectile path exactly as spawned (un-normalised velocity) */
interface Lane { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; r: number }
interface Trace { x: number; y: number; h: number; hit: Obstacle | null }
interface HitMark { x: number; y: number; z: number; life: number }

const CYAN: [number, number, number] = [125, 211, 252]; // #7dd3fc
const AMBER: [number, number, number] = [251, 191, 36]; // #fbbf24
/** idle elements float at this depth (z): close enough that neighbouring lanes read as separate elements */
const Z_REF = -34;
/** bullets are deactivated beyond this depth (ProjectileSystem.update) → lanes end here */
const Z_MAX = -120;
/** amber blend rate: ~90 % within 115 ms */
const HEAT_RATE = 20;
const MARK_LIFE = 0.11; // hit-marker lifetime (s), refreshed while hits keep landing on the same target
const MARKS_MAX = 12;

const V = new THREE.Vector3();
const MZ = new THREE.Vector3();

function shootable(o: Obstacle): boolean {
  return o.active && o.radius > 0 && o.kind !== 'gate' && o.kind !== 'anomaly';
}

/** first shootable obstacle the lane crosses (same test as updateBullets: nearest in z, lateral distance ≤ radii) */
function laneHit(e: GameEngine, L: Lane): Obstacle | null {
  let best: Obstacle | null = null;
  let bestT = (Z_MAX - L.oz) / L.dz;
  for (const o of e.obstacles.activeList) {
    if (!shootable(o)) continue;
    const t = (o.z - L.oz) / L.dz;
    if (t < 0 || t >= bestT) continue;
    const dx = L.ox + L.dx * t - o.x, dy = L.oy + L.dy * t - o.y;
    const rr = o.radius + L.r;
    if (dx * dx + dy * dy > rr * rr) continue;
    best = o; bestT = t;
  }
  return best;
}

export class WeaponReticle {
  private ctx: CanvasRenderingContext2D | null;
  private w = 1;
  private h = 1;
  /** UI scale: elements keep their apparent size on 1080p / 1440p screens (1 at 800 px tall, max 1.8) */
  private S = 1;
  private obs: ResizeObserver | null = null;
  private heat = new Map<string, number>(); // smoothed amber blend per element id
  private firePulse = 0;                    // thin "just fired" feedback
  private time = 0;
  private lastDt = 0;
  private marks = new Map<number, HitMark>(); // one alive marker per target (uid)
  private markLast = new Map<number, number>();
  private drawn = false;

  constructor(private e: GameEngine, private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d');
    this.obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.resize()) : null;
    this.obs?.observe(canvas);
    this.resize();
  }

  dispose(): void {
    this.obs?.disconnect();
    this.obs = null;
    this.ctx = null;
    this.heat.clear();
    this.marks.clear();
    this.markLast.clear();
  }

  private resize(): void {
    const c = this.canvas;
    this.w = Math.max(1, c.clientWidth);
    this.h = Math.max(1, c.clientHeight);
    this.S = Math.max(0.9, Math.min(1.8, this.h / 800));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(this.w * dpr);
    c.height = Math.round(this.h * dpr);
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** engine → UI: a shot went out */
  onFire(): void { this.firePulse = 1; }

  /** engine → UI: a projectile / beam / arc really hit something → micro hit-marker there. Pooled per
   *  target: an alive marker is refreshed (no flicker under sustained fire); a new one only after `gapMs`. */
  addHit(key: number, x: number, y: number, z: number, gapMs = 60): void {
    if (!this.visible()) return;
    const m = this.marks.get(key);
    if (m) { m.x = x; m.y = y; m.z = z; m.life = MARK_LIFE; return; }
    if (this.time - (this.markLast.get(key) ?? -1) < gapMs / 1000) return;
    if (this.marks.size >= MARKS_MAX) {
      const oldest = this.marks.keys().next().value as number | undefined;
      if (oldest !== undefined) this.marks.delete(oldest);
    }
    this.marks.set(key, { x, y, z, life: MARK_LIFE });
    this.markLast.set(key, this.time);
  }

  private visible(): boolean {
    const m = this.e.mode;
    return this.e.settings.crosshair && (m === 'playing' || m === 'launching');
  }

  // ── frame ──────────────────────────────────────────────────────────────────

  /** engine loop hook (real delta) */
  update(dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.time += dt;
    this.lastDt = dt;
    if (!this.visible()) {
      if (this.drawn) { ctx.clearRect(0, 0, this.w, this.h); this.drawn = false; this.marks.clear(); }
      return;
    }
    this.drawn = true;
    ctx.clearRect(0, 0, this.w, this.h);
    this.firePulse = damp(this.firePulse, 0, 9, dt);
    switch (this.e.shipDef.weapon.type) {
      case 'triNeedle': this.drawTri(dt); break;
      case 'flakSpread': this.drawFlak(dt); break;
      case 'thermalBeam': this.drawBeam(dt); break;
      case 'cryoShards': this.drawShards(dt); break;
      case 'ricochetDisc': this.drawDisc(dt); break;
      case 'homingMissiles': this.drawLock(dt); break;
      case 'chainLightning': this.drawChain(dt); break;
      case 'prismWave': this.drawPrism(dt); break;
      case 'omegaCannon': this.drawOmega(dt); break;
      default: this.drawTwin(dt); break;
    }
    this.drawMarks();
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  private proj(x: number, y: number, z: number): Pt {
    V.set(x, y, z).project(this.e.camera); // camera matrices were synced by the engine right before update()
    return { x: (V.x * 0.5 + 0.5) * this.w, y: (-V.y * 0.5 + 0.5) * this.h };
  }
  private clamp(p: Pt): Pt { const m = 8 * this.S; return { x: Math.min(this.w - m, Math.max(m, p.x)), y: Math.min(this.h - m, Math.max(m, p.y)) }; }
  private col(h: number, a: number): string {
    const r = Math.round(lerp(CYAN[0], AMBER[0], h)), g = Math.round(lerp(CYAN[1], AMBER[1], h)), b = Math.round(lerp(CYAN[2], AMBER[2], h));
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  }
  private heatOf(id: string, target: boolean, dt: number): number {
    const v = damp(this.heat.get(id) ?? 0, target ? 1 : 0, HEAT_RATE, dt);
    this.heat.set(id, v);
    return v;
  }
  private stroke(color: string, width = 1): void {
    const c = this.ctx!;
    c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.lineJoin = 'round';
  }
  /** muzzle `i` world position (the engine's own helper) */
  private muzzle(i: number): THREE.Vector3 { return this.e.muzzleWorld(i, MZ); }

  /** the lane's idle point (reference depth), gliding onto its first hit as the amber blend rises */
  private trace(id: string, L: Lane, dt: number): Trace {
    const t = (Z_REF - L.oz) / L.dz;
    const idle = this.proj(L.ox + L.dx * t, L.oy + L.dy * t, Z_REF);
    const hit = laneHit(this.e, L);
    const h = this.heatOf(id, !!hit, dt);
    if (hit) {
      // the lane's own crossing point on the target's plane — the spot this projectile lands, not the target's centre
      const th = (hit.z - L.oz) / L.dz;
      const p = this.proj(L.ox + L.dx * th, L.oy + L.dy * th, hit.z);
      idle.x = lerp(idle.x, p.x, h); idle.y = lerp(idle.y, p.y, h);
    }
    const q = this.clamp(idle);
    return { x: q.x, y: q.y, h, hit };
  }

  /** reticle "dot" (UI-scaled): a hollow ring with a solid centre and a soft halo — reads clearly at a glance,
   *  and is never mistaken for a bullet's filled glow */
  private dot(x: number, y: number, r: number, h: number, alpha = 0.95): void {
    const c = this.ctx!, pulse = this.firePulse, S = this.S;
    r *= S;
    c.fillStyle = this.col(h, 0.18 * alpha);
    c.beginPath(); c.arc(x, y, r + 4 * S + pulse * 1.5, 0, Math.PI * 2); c.fill();
    this.stroke(this.col(h, Math.min(1, alpha + 0.05 * pulse)), 1.5);
    c.beginPath(); c.arc(x, y, r + pulse * 0.5, 0, Math.PI * 2); c.stroke();
    c.fillStyle = this.col(h, alpha * (0.4 + 0.6 * h)); // centre: faint while clear (a ring, not a bullet), solid amber on a target
    c.beginPath(); c.arc(x, y, Math.max(1.7 * S, r * 0.5), 0, Math.PI * 2); c.fill();
  }

  /** short line through (x, y) along unit (ux, uy) */
  private tick(x: number, y: number, ux: number, uy: number, half: number, color: string): void {
    const c = this.ctx!;
    half *= this.S;
    this.stroke(color, 1.3);
    c.beginPath(); c.moveTo(x - ux * half, y - uy * half); c.lineTo(x + ux * half, y + uy * half); c.stroke();
  }

  /** short arc across a lane at its point, bulging forward along the lane angle — reads as ( or ) */
  private bracket(x: number, y: number, ang: number, color: string): void {
    const c = this.ctx!, r = 11 * this.S;
    this.stroke(color, 1.5);
    c.beginPath(); c.arc(x - Math.cos(ang) * r, y - Math.sin(ang) * r, r, ang - 0.85, ang + 0.85); c.stroke();
  }

  /** tiny chevron opening outward (the direction cryo shards split to) */
  private chevron(x: number, y: number, side: number, color: string): void {
    const c = this.ctx!, S = this.S;
    this.stroke(color, 1.3);
    c.beginPath(); c.moveTo(x + side * 2 * S, y - 5 * S); c.lineTo(x - side * 5 * S, y); c.lineTo(x + side * 2 * S, y + 5 * S); c.stroke();
  }

  /** four corner brackets of a square (lock-on box) */
  private corners(x: number, y: number, half: number, arm: number): void {
    const c = this.ctx!, S = this.S;
    half *= S; arm *= S;
    c.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      c.moveTo(x + sx * (half - arm), y + sy * half); c.lineTo(x + sx * half, y + sy * half); c.lineTo(x + sx * half, y + sy * (half - arm));
    }
    c.stroke();
  }

  /** thin zig-zag lightning between two screen points */
  private zig(a: Pt, b: Pt, color: string): void {
    const c = this.ctx!;
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len, k = Math.min(5 * this.S, len * 0.12);
    this.stroke(color, 1.2);
    c.beginPath(); c.moveTo(a.x, a.y);
    c.lineTo(a.x + dx * 0.33 + nx * k, a.y + dy * 0.33 + ny * k);
    c.lineTo(a.x + dx * 0.66 - nx * k, a.y + dy * 0.66 - ny * k);
    c.lineTo(b.x, b.y); c.stroke();
  }

  private polyline(pts: Pt[], color: string, width: number): void {
    const c = this.ctx!;
    this.stroke(color, width);
    c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.stroke();
  }

  private circle(x: number, y: number, r: number, color: string, width = 1): void {
    const c = this.ctx!;
    this.stroke(color, width);
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke();
  }

  // ── weapons (one mark per projectile of the shared volley layout — Volley.ts) ───────────────────

  /** the straight lane one volley item flies (origin = muzzle world position + the item's lateral offset) */
  private laneOf(it: VolleyItem, p: THREE.Vector3, r: number): Lane {
    const mz = this.muzzle(it.mz);
    return { ox: (it.base === 'ship' ? p.x : mz.x) + it.x, oy: mz.y, oz: mz.z, dx: it.vx, dy: 0, dz: it.vz, r };
  }

  /** smallest on-screen gap between neighbouring marks (px) — dense volleys shrink their marks instead of merging */
  private minGap(pts: Pt[]): number {
    let g = Infinity;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) g = Math.min(g, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
    return Number.isFinite(g) ? g : 40;
  }

  /** VX-01 Twin Pulse: one dot per bolt (2 at L1, +1 per Weapon Overclock level), each going amber independently */
  private drawTwin(dt: number): void {
    const r = this.e.r, p = this.e.shipGroup.position;
    const items = weaponVolley('twinPulse', r.weaponLevel, r.overdrive > 0);
    const t = items.map((it, i) => this.trace(`twin${i}`, this.laneOf(it, p, 0.34), dt));
    const rad = Math.min(4.6, Math.max(2, this.minGap(t) * 0.38));
    for (const q of t) this.dot(q.x, q.y, rad, q.h);
  }

  /** ST-04 Tri-Burst: one small dot per needle (3 at L1, +1 per level) */
  private drawTri(dt: number): void {
    const r = this.e.r, p = this.e.shipGroup.position;
    const items = weaponVolley('triNeedle', r.weaponLevel);
    const t = items.map((it, i) => this.trace(`tri${i}`, this.laneOf(it, p, 0.26), dt));
    const rad = Math.min(3.6, Math.max(1.8, this.minGap(t) * 0.38));
    for (const q of t) this.dot(q.x, q.y, rad, q.h);
  }

  /** BR-07 Flak: one micro tick per pellet (3 at L1, +2 per level) inside a `(   )` bracket on the outermost pellets */
  private drawFlak(dt: number): void {
    const e = this.e, r = e.r, p = e.shipGroup.position, mz = this.muzzle(0);
    const items = weaponVolley('flakSpread', r.weaponLevel, r.overdrive > 0);
    const from = this.proj(mz.x, mz.y, mz.z);
    let any = false;
    const pts: Pt[] = [];
    items.forEach((it, i) => {
      const t = this.trace(`flak${i}`, this.laneOf(it, p, 0.5), dt);
      if (t.h > 0.5) any = true;
      pts.push(t);
      const ang = Math.atan2(t.y - from.y, t.x - from.x);
      this.tick(t.x, t.y, Math.cos(ang), Math.sin(ang), Math.min(5.5, Math.max(3, this.minGap(pts.slice(0, i + 1)) * 0.4)), this.col(t.h, 0.7 + 0.3 * t.h));
    });
    this.polyline(pts, this.col(any ? 1 : 0, 0.4), 1.2); // faint front edge through the ticks
    for (const i of [0, pts.length - 1]) {
      const q = pts[i];
      const ang = Math.atan2(q.y - from.y, q.x - from.x);
      this.bracket(q.x, q.y, ang, this.col(any ? 1 : 0, 0.75 + 0.2 * (any ? 1 : 0)));
    }
  }

  /** SR-12 Thermal Beam: the whole column is the lane — dot on the nearest aligned target, "+N" lined up behind */
  private drawBeam(dt: number): void {
    const e = this.e, r = e.r, p = e.shipGroup.position;
    const bx = p.x, by = p.y + 0.05;
    const wide = r.weaponLevel * 0.12 + (r.buffs.has('hyperBeam') ? 0.3 : 0) + (r.overdrive > 0 ? 0.25 : 0) + (r.overheat > 0 ? 0.3 : 0); // Solar Overheat widens the real beam too
    const hitR = (0.35 + wide * 0.5) * (r.overheat > 0 ? 1.3 : 1);
    const aligned: Obstacle[] = [];
    for (const o of e.obstacles.activeList) {
      if (!shootable(o) || o.z > -1.2 || o.z < -160) continue;
      if (Math.hypot(o.x - bx, o.y - by) < o.radius + hitR) aligned.push(o);
    }
    aligned.sort((a, b) => b.z - a.z); // nearest to the ship first
    const idle = this.proj(bx, by, Z_REF);
    const h = this.heatOf('beam', aligned.length > 0, dt);
    if (aligned.length) { const q = this.proj(aligned[0].x, aligned[0].y, aligned[0].z); idle.x = lerp(idle.x, q.x, h); idle.y = lerp(idle.y, q.y, h); }
    const d = this.clamp(idle);
    this.dot(d.x, d.y, 3.2, h, 0.95);
    this.circle(d.x, d.y, 6.5 * this.S, this.col(h, 0.85), 1.2);
    const behind = aligned.length - 1;
    if (behind >= 1) {
      const c = this.ctx!;
      c.fillStyle = this.col(1, 0.95); c.font = `700 ${Math.round(11 * this.S)}px "JetBrains Mono", ui-monospace, monospace`;
      c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText(`+${behind}`, d.x + 10 * this.S, d.y);
    }
  }

  /** CR-09 Cryo Shards: one crystal per shard (2 at L1, +1 per level) on its real lane; the outermost keep
   *  the faint chevrons (the direction shards split to) and the centre one, when there is one, the core dot */
  private drawShards(dt: number): void {
    const r = this.e.r, p = this.e.shipGroup.position;
    const items = weaponVolley('cryoShards', r.weaponLevel);
    const t = items.map((it, i) => this.trace(`shard${i}`, this.laneOf(it, p, 0.34), dt));
    const half = Math.min(8, Math.max(3.2, this.minGap(t) * 0.38)) * this.S;
    const mid = (items.length - 1) / 2;
    const g = this.ctx!;
    t.forEach((q, i) => {
      const outer = i === 0 || i === t.length - 1;
      this.stroke(this.col(q.h, outer ? 0.95 : 0.8), i === mid ? 1.5 : 1.2);
      g.beginPath(); g.moveTo(q.x, q.y - half); g.lineTo(q.x + half * 0.68, q.y); g.lineTo(q.x, q.y + half); g.lineTo(q.x - half * 0.68, q.y); g.closePath(); g.stroke();
      if (i === mid) this.dot(q.x, q.y, Math.max(1.6, half * 0.28 / this.S), q.h, 0.9);
      else if (outer) this.chevron(q.x + (i === 0 ? -half * 1.3 : half * 1.3), q.y, i === 0 ? -1 : 1, this.col(q.h, 0.4 + 0.55 * q.h));
    });
  }

  /** NV-15 Ricochet Disc: one ring per disc (1 at L1, 2 at L3, 3 at L5) on its throw lane; dashed lines from the
   *  first ring that locks on to ≤2 real bounce candidates of its target */
  private drawDisc(dt: number): void {
    const e = this.e, p = e.shipGroup.position;
    const items = weaponVolley('ricochetDisc', this.e.r.weaponLevel);
    const t = items.map((it, i) => this.trace(`disc${i}`, this.laneOf(it, p, 0.6), dt));
    const rad = Math.min(10, Math.max(6, this.minGap(t) * 0.4)) * this.S;
    for (const q of t) {
      this.circle(q.x, q.y, rad, this.col(q.h, 0.9), 1.5);
      this.dot(q.x, q.y, Math.max(1.8, rad * 0.24), q.h, 0.9);
    }
    const locked = t.find((q) => q.hit);
    if (!locked || !locked.hit) return;
    // consumeBullet()'s metric: nearest within 26 (z weighted × 0.3), gate / anomaly never bounce targets
    const T = locked.hit, cands: { o: Obstacle; d: number }[] = [];
    for (const o of e.obstacles.activeList) {
      if (!shootable(o) || o === T) continue;
      const dx = o.x - T.x, dy = o.y - T.y, dz = o.z - T.z;
      const d = dx * dx + dy * dy + dz * dz * 0.3;
      if (d < 26 * 26) cands.push({ o, d });
    }
    cands.sort((a, b) => a.d - b.d);
    const a = this.proj(T.x, T.y, T.z), c = this.ctx!;
    c.setLineDash([4, 3]);
    for (const { o } of cands.slice(0, 2)) this.polyline([a, this.proj(o.x, o.y, o.z)], this.col(1, 0.35), 1);
    c.setLineDash([]);
  }

  /** PH-20 Homing Missiles: a compact lock box on the target the missiles steer to, with one missile pip per
   *  missile in the volley (2 at L1, 3 at L2, 4 at L4, 5 at L5) lined up under it */
  private drawLock(dt: number): void {
    const e = this.e, p = e.shipGroup.position;
    const n = weaponVolley('homingMissiles', e.r.weaponLevel).length;
    const T = e.findTarget(p.x, p.y, -6, 40); // same finder & range as the missiles' targetFinder
    const h = this.heatOf('lock', !!T, dt);
    if (!T) {
      const q = this.clamp(this.proj(p.x, p.y, Z_REF)); // nothing in reach: a barely visible frame
      this.stroke(`rgba(125,211,252,${(0.2 + 0.05 * this.firePulse).toFixed(3)})`, 1.2);
      this.corners(q.x, q.y, 7, 5);
      this.missiles(q.x, q.y + 14 * this.S, n, 0.25);
      return;
    }
    // the box sits where the missiles steer to: a boss's nearest live weak point, anything else its centre
    const aim = e.aimPoint(T, p.x, p.y);
    const q = this.proj(aim.x, aim.y, aim.z);
    const edge = this.proj(aim.x + T.radius, aim.y, aim.z);
    const size = Math.min(26, Math.max(14, Math.abs(edge.x - q.x) * 1.15));
    this.stroke(this.col(h, 0.95), 1.5);
    this.corners(q.x, q.y, size, Math.max(6, size * 0.42));
    this.dot(q.x, q.y, 2.2, h, 0.85);
    this.missiles(q.x, q.y + size + 9 * this.S, n, 0.55 + 0.45 * h);
  }

  /** `n` tiny missile glyphs (nose up, exhaust tick) centred on (x, y) */
  private missiles(x: number, y: number, n: number, alpha: number): void {
    const c = this.ctx!, S = this.S, gap = 9 * S, w = 2.6 * S, hh = 4.2 * S;
    const x0 = x - ((n - 1) * gap) / 2;
    c.fillStyle = this.col(1, alpha);
    c.strokeStyle = this.col(1, alpha * 0.8);
    c.lineWidth = 1;
    for (let i = 0; i < n; i++) {
      const mx = x0 + i * gap;
      c.beginPath(); c.moveTo(mx, y - hh); c.lineTo(mx + w, y - hh + 2.2 * S); c.lineTo(mx + w, y + hh - 2 * S); c.lineTo(mx, y + hh); c.lineTo(mx - w, y + hh - 2 * S); c.lineTo(mx - w, y - hh + 2.2 * S); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(mx, y + hh + 1 * S); c.lineTo(mx, y + hh + 3.5 * S); c.stroke();
    }
  }

  /** VL-24 Chain Lightning: main reticle on the arc's first target, one zig-zag per real jump the arc can make
   *  (1 + Weapon Overclock level) to the next targets inside the 8-unit jump range */
  private drawChain(dt: number): void {
    const e = this.e, p = e.shipGroup.position;
    const first = e.findTarget(p.x, p.y, -6, 26); // fireChainLightning's own acquisition
    const idle = this.proj(p.x, p.y, Z_REF);
    const h = this.heatOf('chain', !!first, dt);
    let a: Pt = this.clamp(idle);
    if (first) { const f = e.aimPoint(first, p.x, p.y); const q = this.proj(f.x, f.y, f.z); a = this.clamp({ x: lerp(idle.x, q.x, h), y: lerp(idle.y, q.y, h) }); }
    this.circle(a.x, a.y, 7.5 * this.S, this.col(h, 0.95), 1.4);
    this.dot(a.x, a.y, 3, h);
    if (!first) return;
    // fireChainLightning reaches 2 + level targets (+2 while Overloaded): the first one + this many jumps. Never
    // capped — the engine has no cap (L5 + Overload = 8 jumps), so the reticle shows every arc the real shot makes.
    const hops = 1 + e.r.weaponLevel + (e.r.overload > 0 ? 2 : 0);
    const visited = new Set<Obstacle>([first]);
    let prev = first, f = e.aimPoint(first, p.x, p.y), from = this.proj(f.x, f.y, f.z);
    for (let i = 0; i < hops; i++) {
      const next = e.nearestExcept(f.x, f.y, f.z, 8, visited);
      if (!next) break;
      visited.add(next);
      const g = e.aimPoint(next, f.x, f.y);
      const to = this.proj(g.x, g.y, g.z);
      prev = next; f = g;
      this.zig(from, to, this.col(1, 0.38));
      from = to;
    }
  }

  /** AS-30 Prism Wave: the wide ellipse frames the whole corridor the waves clear; inside it one wave glyph per
   *  wave in the volley (1 at L1, 2 at L3, 3 at L5) at its real lateral offset */
  private drawPrism(dt: number): void {
    const e = this.e, r = e.r, p = e.shipGroup.position, mz = this.muzzle(0);
    const items = weaponVolley('prismWave', r.weaponLevel);
    const offMax = ((items.length - 1) / 2) * 1.4; // wave offsets
    const rw = 0.9 + r.weaponLevel * 0.12; // wave collision radius
    let hot = false;
    for (const o of e.obstacles.activeList) {
      if (!shootable(o) || o.z > -1 || o.z < Z_MAX) continue;
      if (Math.abs(o.x - p.x) < offMax + rw + o.radius && Math.abs(o.y - mz.y) < rw + o.radius) { hot = true; break; }
    }
    const h = this.heatOf('prism', hot, dt);
    const c = this.clamp(this.proj(p.x, mz.y, Z_REF));
    const rx = Math.abs(this.proj(p.x + offMax + rw, mz.y, Z_REF).x - c.x);
    const ry = Math.abs(this.proj(p.x, mz.y + rw, Z_REF).y - c.y);
    const g = this.ctx!, S = this.S;
    this.stroke(this.col(h, 0.75 + 0.2 * h), 1.4);
    g.beginPath(); g.ellipse(c.x, c.y, Math.max(46 * S, rx), Math.max(10 * S, ry), 0, 0, Math.PI * 2); g.stroke(); // a wide ring, never narrower
    // one glyph per wave: a short sine crest at the wave's own lane
    const gw = Math.min(16, Math.max(7, (rx * 2) / Math.max(1, items.length) * 0.6)) * S;
    this.stroke(this.col(h, 0.95), 1.3);
    for (const it of items) {
      const cx = this.proj(p.x + it.x, mz.y, Z_REF).x;
      g.beginPath();
      for (let k = 0; k <= 12; k++) { const u = k / 12; const x = cx - gw / 2 + u * gw; const y = c.y - Math.sin(u * Math.PI * 2) * 2.2 * S; if (k === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke();
    }
    this.dot(c.x, c.y, 2.2, h, 0.8);
  }

  /** OM-99 Omega: firm centre dot (piercing rail) + one thin pip per wing plasma (2 at L1, 4 from L3, the fast
   *  outer pair drawn on their real wider lanes); the drones add nothing */
  private drawOmega(dt: number): void {
    const r = this.e.r, p = this.e.shipGroup.position;
    const [rail, ...wing] = weaponVolley('omegaCannon', r.weaponLevel);
    const rt = rail ? this.trace('rail', this.laneOf(rail, p, 0.38), dt) : null;
    const g = this.ctx!, S = this.S;
    if (rt) {
      this.dot(rt.x, rt.y, 4.4, rt.h, 1);
      this.stroke(this.col(rt.h, 0.9), 1.4);
      g.beginPath();
      for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { g.moveTo(rt.x + ux * 7 * S, rt.y + uy * 7 * S); g.lineTo(rt.x + ux * 12 * S, rt.y + uy * 12 * S); }
      g.stroke();
    }
    wing.forEach((it, i) => {
      const t = this.trace(`pip${i}`, this.laneOf(it, p, 0.34), dt);
      const fast = i >= 2; // the L3+ pair leaves at 22 u/s instead of 7
      this.tick(t.x, t.y, 0, 1, fast ? 3.8 : 5, this.col(t.h, (fast ? 0.55 : 0.7) + 0.25 * t.h));
    });
  }

  /** pooled micro hit-marks, drawn last so they sit above the reticle */
  private drawMarks(): void {
    const c = this.ctx!;
    for (const [key, m] of this.marks) {
      m.life -= this.lastDt;
      if (m.life <= 0) { this.marks.delete(key); continue; }
      const p = this.clamp(this.proj(m.x, m.y, m.z));
      const a = Math.min(0.95, (m.life / MARK_LIFE) * 1.6);
      const k = 4.5 * this.S;
      c.strokeStyle = `rgba(251,191,36,${a.toFixed(3)})`; c.lineWidth = 1.4; c.lineCap = 'round';
      c.beginPath();
      c.moveTo(p.x - k, p.y - k); c.lineTo(p.x + k, p.y + k);
      c.moveTo(p.x + k, p.y - k); c.lineTo(p.x - k, p.y + k);
      c.stroke();
    }
  }
}
