import * as THREE from 'three';
import type { GameEngine } from './GameEngine';
import type { Obstacle, WeakPoint } from './ObstacleFactory';
import { BOSS_DEFS, BOSS_ATTACKS, WEAK_PER_TIER, maxTierOf, nodeHpFor, overdriveTimerFor, projSpeedFor, scoreFor, coinsFor } from '../data/bosses';
import { damagePlayer, destroyObstacle, shipRadius } from './Combat';
import { clamp, damp } from './constants';

/** XY point where a 3D beam from (ax,ay,az) to (bx,by,bz) crosses the ship's flight plane (z = 0). */
function pointAtZ0(ax: number, ay: number, az: number, bx: number, by: number, bz: number): { x: number; y: number } {
  const dz = bz - az;
  const t = Math.abs(dz) > 1e-4 ? clamp(-az / dz, 0, 1) : 1;
  return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t };
}

/**
 * Sector bosses — four variants (Bastion / Tempest / Helios / Leviathan), each with its own MK range
 * (BOSS_DEFS.maxTier). Every attack is telegraphed (warning line / glow) before it fires.
 *
 *  Weak points: every live orb carries its own HP (o.nodeHp). Only orbs take damage — the hull is armour
 *  and absorbs shots for nothing — and the orb that is shot is the orb that breaks. The boss HP bar is the
 *  sum of its orbs' HP, so it stays a single bar (see hitBoss / syncBossHp).
 *
 *  state: 0 enter · 1 hold (pick attacks) · 2 aimed warn · 3 aimed beam · 4 column warn · 5 column beams
 *         6 sweep (warn → moving beam) · 7 cross warn · 8 cross beams · 9 gravity pull · 10 spiral · 11 dash
 *
 *  HP < 50% → ENRAGE (colour change, faster attacks). The visible timer counts down to OVERDRIVE:
 *  the boss never leaves — it only gets meaner until it is destroyed.
 */
const HOLD_Z = -31;
export const BOSS_SCALE = 1.55; // o.group scale set in spawnBoss
const ENRAGE_AT = 0.5;
const wpX = (o: Obstacle, ox: number): number => o.x + ox * BOSS_SCALE;
const wpY = (o: Obstacle, oy: number): number => o.y + oy * BOSS_SCALE;

// ── weak points: world positions, hit boxes, aiming ───────────────────────────
export interface NodePoint { x: number; y: number; z: number }
/** world position of a weak point (the group is scaled BOSS_SCALE, see spawnBoss) */
export const nodeWorld = (o: Obstacle, w: WeakPoint): NodePoint => ({ x: o.x + w.ox * BOSS_SCALE, y: o.y + w.oy * BOSS_SCALE, z: o.z + w.oz * BOSS_SCALE });
/** picture radius of an orb, world units */
export const nodeRadius = (w: WeakPoint): number => 0.55 * w.baseScale * BOSS_SCALE;
/** hit radius: a little larger than the picture so every weapon's shot lands */
export const nodeHitRadius = (w: WeakPoint): number => nodeRadius(w) + 0.15;
/** per-orb id for a bullet's hit list (a disc may strike every orb once, never the same orb twice) */
export const nodeId = (o: Obstacle, index: number): number => o.uid * 8 + index;
/** a bullet registers on an orb between this far in front of its centre and this far behind it */
const NODE_FRONT = 0.5;
const NODE_BACK = 1.5;
/** bullets this far in front of the boss centre count as absorbed by the hull */
const HULL_FRONT = 5.5;
/** the deepest (back-most) plane of the boss hit volume */
const HULL_BACK = -6;
/** damage that is not aimed at anything (skills) reaches the boss at 25 %, shared over its live orbs */
const SPREAD = 0.25;

export function aliveNodes(o: Obstacle): WeakPoint[] {
  return o.weak.filter((w) => w.alive);
}

/** the live orb nearest to a world point (no range limit) — homing missiles, chain lightning and discs aim here */
export function closestLiveNode(o: Obstacle, x: number, y: number, skip?: (index: number) => boolean): { w: WeakPoint; index: number } | null {
  let best: { w: WeakPoint; index: number } | null = null, bd = Infinity;
  o.weak.forEach((w, i) => {
    if (!w.alive || (skip && skip(i))) return;
    const d = Math.hypot(x - wpX(o, w.ox), y - wpY(o, w.oy));
    if (d < bd) { bd = d; best = { w, index: i }; }
  });
  return best;
}

/** the live orb a projectile of radius `r` at (x, y, z) is touching, or null — the orb is only struck while the
 *  projectile is inside its own depth window, so a shot that is over an orb in the picture is never swallowed by the hull */
export function bossNodeAt(o: Obstacle, x: number, y: number, r: number, z: number): { w: WeakPoint; index: number } | null {
  let best: { w: WeakPoint; index: number } | null = null, bd = Infinity;
  o.weak.forEach((w, i) => {
    if (!w.alive) return;
    const p = nodeWorld(o, w);
    const dz = z - p.z;
    if (dz > nodeRadius(w) + NODE_FRONT || dz < -nodeRadius(w) - NODE_BACK) return;
    const d = Math.hypot(x - p.x, y - p.y);
    if (d < nodeHitRadius(w) + r && d < bd) { bd = d; best = { w, index: i }; }
  });
  return best;
}

/** the projectile is over the boss but not over a live orb: armour. Nothing is damaged, the shot is absorbed.
 *  `overNode` = it is lined up with a live orb (one whose depth window it has not reached yet) → never armour */
export function bossArmourAt(o: Obstacle, x: number, y: number, r: number, z: number): boolean {
  const dz = z - o.z;
  if (dz > HULL_FRONT || dz < HULL_BACK) return false;
  if (Math.hypot(x - o.x, y - o.y) > o.radius + r) return false;
  for (const w of o.weak) {
    if (!w.alive) continue;
    if (Math.hypot(x - wpX(o, w.ox), y - wpY(o, w.oy)) < nodeHitRadius(w) + r) return false;
  }
  return true;
}

/** broad phase for player projectiles against the boss (the depth range covers every orb's front) */
export function bossVolume(o: Obstacle, x: number, y: number, z: number): boolean {
  return Math.abs(z - o.z) < 9 && Math.abs(x - o.x) < o.radius + 2 && Math.abs(y - o.y) < o.radius + 2;
}

// Sway of the hold phase. baseY / ay are kept low on purpose: a straight shot only reaches as high as the ship can
// fly (± boundY) plus an orb's hit radius, so the top orbs (Bastion's bridge, Helios' crown — live from MK-IV on)
// must never rise above that band. updateBoss trims the amplitudes on top of this, per screen shape, so every orb
// of every tier stays hittable by every weapon.
const MOVE: { ax: number; ay: number; fx: number; fy: number; baseY: number }[] = [
  { ax: 6, ay: 1.0, fx: 0.45, fy: 0.3, baseY: 1.6 },   // bastion: heavy sway
  { ax: 7.5, ay: 1.6, fx: 0.7, fy: 0.45, baseY: 2.0 }, // tempest: quick weave
  { ax: 5, ay: 1.0, fx: 0.35, fy: 0.5, baseY: 1.6 },   // helios: slow orbit
  { ax: 8, ay: 1.2, fx: 0.55, fy: 0.8, baseY: 1.8 },   // leviathan: wide slither
];
/** how far beyond the play-area edge a straight shot still lands: the muzzle offset plus the narrowest projectile */
const REACH_X = 0.75;
const REACH_Y = 0.35;

export const bossName = (o: Obstacle): string => BOSS_DEFS[o.variant]?.name ?? 'Sector Boss';

export function spawnBoss(e: GameEngine, o: Obstacle, tier: number): void {
  const def = BOSS_DEFS[o.variant];
  // the tier is clamped to the variant's own range (every boss climbs MK-I–VI); every number below scales with the
  //  ladder rung of this (variant, tier) pair — see data/bosses.ts
  o.tier = Math.max(1, Math.min(maxTierOf(o.variant), tier));
  const nodes = WEAK_PER_TIER(o.tier);
  o.nodeHp = nodeHpFor(o.variant, o.tier);
  o.maxHp = o.nodeHp * nodes;
  o.hp = o.maxHp;
  o.score = scoreFor(o.variant, o.tier);
  { const [lo, hi] = coinsFor(o.variant, o.tier); o.coins = Math.round((lo + hi) / 2); }
  o.timerMax = overdriveTimerFor(o.variant, o.tier);
  o.timer = o.timerMax;
  o.state = 0; o.age = 0; o.moveT = 0; o.shootTimer = 2.6; o.data = 0;
  o.overdrive = false; o.bossDamageTaken = false;
  o.vx = 0; o.vy = 0; o.vz = 0;
  o.weak.forEach((w, i) => {
    const live = i < nodes;
    w.alive = live; w.flash = 0; w.hp = w.maxHp = o.nodeHp;
    w.mesh.visible = live;
    w.mesh.scale.setScalar(w.baseScale * BOSS_SCALE);
  });
  o.group.rotation.set(0, 0, 0);
  o.group.scale.setScalar(BOSS_SCALE);
  o.radius = 7.5;
  o.setEnrage(false);
}

/** speed multiplier for enemy projectiles: run time × the boss's ladder rung × overdrive */
const projSpeed = (e: GameEngine, o: Obstacle): number => e.enemySpeedMult() * projSpeedFor(o.variant, o.tier) * (o.overdrive ? 1.2 : 1);

function pickAttack(e: GameEngine, o: Obstacle): void {
  const p = e.shipGroup.position;
  const tier = o.tier;
  const fast = o.overdrive ? 0.7 : o.enraged ? 0.85 : 1; // telegraph shortens when the boss is angry
  const v = o.variant;
  const pool: string[] = [];
  const add = (...ids: string[]): void => { pool.push(...ids); };
  // the pool widens with the tier — BOSS_ATTACKS is the single source (the Codex lists the same names)
  const [always, fromT2, fromT3] = BOSS_ATTACKS[v] ?? BOSS_ATTACKS[0];
  add(...always); if (tier >= 2) add(...fromT2); if (tier >= 3) add(...fromT3);
  const last = o.bx; // previous attack (numeric code) — avoid immediate repeats when possible
  let id = pool[Math.floor(Math.random() * pool.length)];
  if (pool.length > 1 && attackCode(id) === last) id = pool[(pool.indexOf(id) + 1) % pool.length];
  o.bx = attackCode(id);
  const nodes = aliveNodes(o);
  const node = () => nodes[Math.floor(Math.random() * nodes.length)] ?? o.weak[0];
  switch (id) {
    case 'laser': {
      const w = node();
      o.vx = w.ox * BOSS_SCALE; o.vy = w.oy * BOSS_SCALE;
      o.data = 0;
      o.ax = p.x + (o.x - p.x) * 0.05; o.ay = p.y;
      o.state = 2; o.phase = o.age2 = 1.2 * fast;
      e.audio.playWarning();
      break;
    }
    case 'dual': {
      const w = node();
      o.vx = w.ox * BOSS_SCALE; o.vy = w.oy * BOSS_SCALE;
      o.ax = p.x; o.ay = p.y;
      o.state = 2; o.phase = o.age2 = 1.1 * fast;
      o.data = 1; // marks "dual": two parallel lines
      e.audio.playWarning();
      break;
    }
    case 'fan': {
      const sp = 26 * projSpeed(e, o);
      const n = o.enraged ? 7 : 5;
      for (let i = 0; i < n; i++) {
        const k = i - (n - 1) / 2;
        e.projectiles.spawnEnemy(o.x + k * 0.9, o.y - 1.2, o.z + 3, (p.x - o.x) / 1.5 + k * 3.2, (p.y - o.y) / 1.5 + k * 1.4, sp, 0.42);
      }
      e.audio.playEnemyShoot();
      o.shootTimer = 2.4 * (o.overdrive ? 0.65 : 1);
      break;
    }
    case 'ring': {
      const n = o.enraged ? 12 : 8;
      const sp = 14 * projSpeed(e, o);
      for (const w of nodes) for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + o.age;
        e.projectiles.spawnEnemy(wpX(o, w.ox), wpY(o, w.oy), o.z + 1, Math.cos(a) * sp, Math.sin(a) * sp, 14, 0.36);
      }
      e.audio.playEnemyShoot();
      o.shootTimer = 2.8 * (o.overdrive ? 0.65 : 1);
      break;
    }
    case 'mortar': {
      const sp = projSpeed(e, o);
      for (let i = 0; i < 6; i++) {
        const tx = p.x + (i - 2.5) * 2.2, ty = p.y + (i % 2 ? 1.2 : -1.2);
        e.projectiles.spawnEnemy(o.x + (i - 2.5) * 1.2, o.y + 1.2, o.z + 2, (tx - o.x) / 2.4, (ty - o.y) / 2.4, (16 + (i % 3) * 4) * sp, 0.62);
      }
      e.audio.playEnemyShoot();
      o.shootTimer = 2.6 * (o.overdrive ? 0.65 : 1);
      break;
    }
    case 'sweep': {
      o.ay = p.y;                      // sweep lane = the ship's row
      o.bx2 = Math.random() < 0.5 ? 1 : -1; // direction
      o.state = 6; o.phase = 0;        // phase counts up: warn 0.8 s → beam 1.4 s
      e.audio.playWarning();
      break;
    }
    case 'burst': {
      const sp = 30 * projSpeed(e, o);
      for (let i = 0; i < 3; i++) {
        const k = (i - 1) * 1.1;
        e.projectiles.spawnEnemy(o.x + k * 1.4, o.y, o.z + 3, (p.x - o.x) / 1.2 + k * 1.8, (p.y - o.y) / 1.2 + (i % 2 ? 0.9 : -0.9), sp + i * 4, 0.4);
      }
      e.audio.playEnemyShoot();
      o.shootTimer = 2.0 * (o.overdrive ? 0.65 : 1);
      break;
    }
    case 'cross': {
      o.ax = p.x; o.ay = p.y;
      o.state = 7; o.phase = o.age2 = 1.0 * fast;
      e.audio.playWarning();
      break;
    }
    case 'spiral': {
      o.state = 10; o.phase = 0; o.age2 = 0;
      o.data = 0;
      break;
    }
    case 'columns': {
      o.cols.length = 0;
      o.cols.push(p.x + 1.2, randAvoiding(e.boundX * 0.7, p.x));
      o.state = 4; o.phase = o.age2 = 1.1 * fast;
      e.audio.playWarning();
      break;
    }
    case 'columnsWide': {
      o.cols.length = 0;
      const gap = Math.floor(Math.random() * 4);
      for (let i = 0; i < 4; i++) if (i !== gap) o.cols.push(-e.boundX * 0.75 + i * (e.boundX * 0.5));
      o.state = 4; o.phase = o.age2 = 1.2 * fast;
      e.audio.playWarning();
      break;
    }
    case 'dash': {
      o.ax = p.x; o.ay = p.y;
      o.state = 11; o.phase = 0;
      e.audio.playWarning();
      break;
    }
    case 'escort': {
      if (e.obstacles.countKind('drone') < 4) {
        e.spawnDrone(o.x - 5, o.y - 1, o.z + 2, -1);
        e.spawnDrone(o.x + 5, o.y - 1, o.z + 2, 1);
        e.callbacks?.onToast('Eclipse Leviathan memanggil drone pendamping!', 'warn');
      }
      o.shootTimer = 2.6 * (o.overdrive ? 0.65 : 1);
      break;
    }
    case 'pull': {
      o.state = 9; o.phase = 2.2;
      e.audio.playWarning();
      e.callbacks?.onToast('Gravitasi Leviathan menarikmu — lawan!', 'warn');
      break;
    }
    default: o.shootTimer = 2.2; break;
  }
}

const attackCode = (id: string): number => ({ laser: 1, dual: 2, fan: 3, ring: 4, mortar: 5, sweep: 6, burst: 7, cross: 8, spiral: 9, columns: 10, columnsWide: 11, dash: 12, escort: 13, pull: 14 })[id] ?? 0;

/** random x within ±range, at least 2.5 units away from `avoid` (keeps a lane open next to the aimed column) */
function randAvoiding(range: number, avoid: number): number {
  for (let i = 0; i < 6; i++) {
    const v = -range + Math.random() * 2 * range;
    if (Math.abs(v - avoid) > 2.5) return v;
  }
  return -range;
}

export function updateBoss(e: GameEngine, o: Obstacle, ts: number): void {
  const p = e.shipGroup.position;
  const live = e.mode === 'playing';
  const bx = e.boundX, by = e.boundY;
  o.age += ts;
  for (const w of o.weak) {
    if (!w.alive) continue;
    if (w.flash > 0) w.flash -= ts;
    // an orb shrinks a little as its own HP drains (its hit box stays the same size) and bulges while flashing
    const worn = 0.82 + 0.18 * Math.max(0, w.hp / Math.max(1e-6, w.maxHp));
    w.mesh.scale.setScalar(w.baseScale * BOSS_SCALE * worn * (1 + Math.max(0, w.flash) * 1.5));
    (w.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.6 + Math.max(0, w.flash) * 8;
  }
  if (o.state !== 0 && !o.overdrive) {
    o.timer -= ts;
    if (o.timer <= 0) {
      o.timer = 0;
      o.overdrive = true;
      o.setEnrage(true);
      e.audio.playEnrageSting();
      e.callbacks?.onFlash('boss');
      e.shake(0.5);
      e.callbacks?.onToast(`OVERDRIVE! ${bossName(o)} menembakkan segalanya — habisi sekarang!`, 'warn');
      e.float('OVERDRIVE', o.x, o.y + 5, o.z, '#F43F5E', 'lg');
    }
  }
  const speed = o.enraged || o.overdrive ? 1.3 : 1;
  switch (o.state) {
    case 0: {
      o.z += 44 * ts;
      if (o.z >= HOLD_Z) { o.z = HOLD_Z; o.state = 1; o.age = 0; }
      break;
    }
    case 1: {
      // The sway phase advances only while holding. x/y are frozen during an attack, so an absolute
      // sin(age) would make the boss snap to wherever the curve is "now" the moment the attack ends
      // (and again when ENRAGE / OVERDRIVE change `speed`) — the "blink" after a skill. With its own
      // phase the boss resumes exactly where it was, and after a dash it glides back instead of jumping.
      const mv = MOVE[o.variant] ?? MOVE[0];
      o.moveT += ts * speed;
      // every live orb must stay inside the band a straight shot reaches from the ship's edge of the play area
      // (boundX / boundY change with the screen's aspect). The sway is trimmed — never widened — to that band, so
      // no orb ever drifts out of reach on a narrow screen; on a wide one the table's own amplitudes apply.
      let topLimit = Infinity, bottomLimit = -Infinity, outerX = 0;
      for (const w of o.weak) {
        if (!w.alive) continue;
        const hr = nodeHitRadius(w), ly = w.oy * BOSS_SCALE;
        topLimit = Math.min(topLimit, by + REACH_Y + hr - ly);
        bottomLimit = Math.max(bottomLimit, -by - REACH_Y - hr - ly);
        outerX = Math.max(outerX, Math.abs(w.ox) * BOSS_SCALE - hr);
      }
      const ampX = Math.min(mv.ax, Math.max(1, bx + REACH_X - outerX));
      const baseY = clamp(mv.baseY, bottomLimit, topLimit);
      const ampY = Math.max(0, Math.min(mv.ay, topLimit - baseY, baseY - bottomLimit));
      const tx = Math.sin(o.moveT * mv.fx) * ampX;
      const ty = baseY + Math.sin(o.moveT * mv.fy) * ampY;
      o.x = damp(o.x, tx, 5, ts);
      o.y = damp(o.y, ty, 5, ts);
      o.group.rotation.z = -Math.cos(o.moveT * mv.fx) * 0.12;
      o.shootTimer -= ts;
      if (o.shootTimer <= 0 && live && o.weak.some((w) => w.alive)) pickAttack(e, o);
      else if (o.shootTimer <= 0 && !live) o.shootTimer = 1;
      break;
    }
    case 2: { // aimed warning line (dual: two parallel lines)
      o.phase -= ts;
      const ex = o.x + o.vx, ey = o.y + o.vy;
      if (o.phase > 0.45 * (o.overdrive ? 0.85 : 1)) { o.ax += (p.x - o.ax) * Math.min(1, ts * 2.5); o.ay += (p.y - o.ay) * Math.min(1, ts * 2.5); } // tracks, then locks
      const prog = clamp(1 - o.phase / Math.max(0.1, o.age2 || 1.2), 0, 1);
      const half = o.data === 1 ? 1.2 : 0;
      for (const s of o.data === 1 ? [-1, 1] : [0]) {
        const hit = pointAtZ0(ex + s * half, ey, o.z + 1, o.ax + s * half, o.ay, 0.5);
        e.fx.warn(ex + s * half, ey, o.z + 1, o.ax + s * half, o.ay, 0.5, '#f43f5e', prog, 0.26);
        e.fx.shockwaveFacing(hit.x, hit.y, 0, '#f43f5e', 0.42, 0.55 + prog * 0.2, 0.06);
      }
      if (o.phase <= 0) { o.state = 3; o.phase = 0.65 * (o.overdrive ? 1.25 : 1); e.audio.playEnemyShoot(); }
      break;
    }
    case 3: { // aimed beam
      o.phase -= ts;
      const ex = o.x + o.vx, ey = o.y + o.vy;
      const flick = 0.85 + Math.sin(o.age * 60) * 0.15;
      const half = o.data === 1 ? 1.2 : 0;
      const sr = shipRadius(e) * 0.85;
      for (const s of o.data === 1 ? [-1, 1] : [0]) {
        const hit = pointAtZ0(ex + s * half, ey, o.z + 1, o.ax + s * half, o.ay, 0.5);
        e.fx.beamGlow(ex + s * half, ey, o.z + 1, o.ax + s * half, o.ay, 0.5, '#f43f5e', 0.42 * flick, 0.95);
        e.fx.shockwaveFacing(hit.x, hit.y, 0, '#f43f5e', 0.42, 0.62, 0.06);
        if (live && Math.hypot(p.x - hit.x, p.y - hit.y) < 0.42 + sr) damagePlayer(e, 1, 'boss');
        if (Math.random() < 0.5) e.particles.emit({ x: hit.x, y: hit.y, z: 0.2, count: 2, color: '#f43f5e', color2: '#ffffff', speed: [2, 7], size: [0.1, 0.3], life: [0.15, 0.35], drift: 0 });
      }
      if (o.phase <= 0) { o.state = 1; o.data = 0; o.shootTimer = 2.4 * (o.overdrive ? 0.55 : 1); }
      break;
    }
    case 4: { // vertical column warnings (drawn on the ship's z = 0 plane)
      o.phase -= ts;
      const prog = clamp(1 - o.phase / Math.max(0.1, o.age2 || 1.1), 0, 1);
      for (const cx of o.cols) e.fx.warn(cx, -by - 3, 0, cx, by + 3, 0, '#fb923c', prog, 0.28);
      if (o.phase <= 0) { o.state = 5; o.phase = 0.7 * (o.overdrive ? 1.2 : 1); e.audio.playEnemyShoot(); }
      break;
    }
    case 5: { // thermal columns (z = 0 plane matches hitbox)
      o.phase -= ts;
      const flick = 0.85 + Math.sin(o.age * 50) * 0.15;
      const sr = shipRadius(e) * 0.85;
      for (const cx of o.cols) {
        e.fx.beamGlow(cx, -by - 3, 0, cx, by + 3, 0, '#fb923c', 0.44 * flick, 0.95);
        if (live && Math.abs(p.x - cx) < 0.44 + sr) damagePlayer(e, 1, 'boss');
      }
      if (o.phase <= 0) { o.state = 1; o.shootTimer = 2.6 * (o.overdrive ? 0.55 : 1); }
      break;
    }
    case 6: { // sweep: warn across the lane on z = 0, then a beam travels along it
      o.phase += ts;
      const warnDur = 0.8 * (o.overdrive ? 0.7 : 1);
      const y = o.ay;
      if (o.phase < warnDur) {
        e.fx.warn(-bx - 3, y, 0, bx + 3, y, 0, '#2dd4bf', o.phase / warnDur, 0.22);
      } else {
        const t = (o.phase - warnDur) / 1.4;
        if (t >= 1) { o.state = 1; o.shootTimer = 2.4 * (o.overdrive ? 0.55 : 1); break; }
        const dir = o.bx2;
        const sx = -dir * (bx + 3) + dir * 2 * (bx + 3) * t;
        const flick = 0.85 + Math.sin(o.age * 60) * 0.15;
        const sr = shipRadius(e) * 0.85;
        const hit = pointAtZ0(sx, y, o.z + 2, sx, y, 0.5);
        e.fx.beamGlow(sx, y, o.z + 2, sx, y, 0.5, '#2dd4bf', 0.42 * flick, 0.95);
        e.fx.shockwaveFacing(hit.x, hit.y, 0, '#2dd4bf', 0.42, 0.62, 0.06);
        if (live && Math.hypot(p.x - hit.x, p.y - hit.y) < 0.42 + sr) damagePlayer(e, 1, 'boss');
        if (Math.random() < 0.5) e.particles.emit({ x: hit.x, y: hit.y, z: 0.2, count: 2, color: '#2dd4bf', color2: '#ffffff', speed: [2, 7], size: [0.1, 0.3], life: [0.15, 0.35], drift: 0 });
      }
      break;
    }
    case 7: { // cross warning at the ship's last position (z = 0 plane)
      o.phase -= ts;
      const prog = clamp(1 - o.phase / Math.max(0.1, o.age2 || 1.0), 0, 1);
      e.fx.warn(o.ax, -by - 3, 0, o.ax, by + 3, 0, '#2dd4bf', prog, 0.24);
      e.fx.warn(-bx - 3, o.ay, 0, bx + 3, o.ay, 0, '#2dd4bf', prog, 0.24);
      if (o.phase <= 0) { o.state = 8; o.phase = 0.6 * (o.overdrive ? 1.2 : 1); e.audio.playEnemyShoot(); }
      break;
    }
    case 8: { // cross beams (z = 0 plane matches hitbox)
      o.phase -= ts;
      const flick = 0.85 + Math.sin(o.age * 60) * 0.15;
      const sr = shipRadius(e) * 0.85;
      e.fx.beamGlow(o.ax, -by - 3, 0, o.ax, by + 3, 0, '#2dd4bf', 0.38 * flick, 0.95);
      e.fx.beamGlow(-bx - 3, o.ay, 0, bx + 3, o.ay, 0, '#2dd4bf', 0.38 * flick, 0.95);
      if (live && (Math.abs(p.x - o.ax) < 0.38 + sr || Math.abs(p.y - o.ay) < 0.38 + sr)) damagePlayer(e, 1, 'boss');
      if (o.phase <= 0) { o.state = 1; o.shootTimer = 2.6 * (o.overdrive ? 0.55 : 1); }
      break;
    }
    case 9: { // gravity pull toward the boss
      o.phase -= ts;
      const f = Math.min(1, (2.2 - o.phase) * 3) * 7.5;
      e.bossPull = { x: o.x, y: o.y, f };
      e.fx.beamGlow(o.x, o.y, o.z + 2, p.x, p.y, 0, '#a78bfa', 0.25, 0.5);
      if (o.phase <= 0) { o.state = 1; o.shootTimer = 2.2 * (o.overdrive ? 0.55 : 1); }
      if (o.state !== 9) e.bossPull = null; // the pull is over — release the ship (it used to keep dragging it for the rest of the run)
      break;
    }
    case 10: { // spiral: pairs of bullets on a rotating axis
      o.phase -= ts;
      o.age2 -= ts;
      if (o.age2 <= 0) {
        o.age2 = 0.09;
        o.data = (o.data + 1) % 1000;
        const a = o.data * 0.42;
        const sp = 15 * projSpeed(e, o);
        for (const s of [0, Math.PI]) e.projectiles.spawnEnemy(o.x, o.y, o.z + 1, Math.cos(a + s) * sp, Math.sin(a + s) * sp, 14, 0.34);
      }
      if (o.phase <= 0 || !live) { o.state = 1; o.shootTimer = 2.6 * (o.overdrive ? 0.55 : 1); }
      break;
    }
    case 11: { // dash: warn 0.6 s → lunge to the ship's row → radial burst
      o.phase += ts;
      if (o.phase < 0.6) {
        e.fx.warn(o.x, o.y, o.z + 1, o.ax, o.ay, o.z + 1, '#fb923c', o.phase / 0.6, 0.2);
      } else if (o.phase < 0.85) {
        const t = (o.phase - 0.6) / 0.25;
        o.x += (o.ax - o.x) * Math.min(1, t * 0.5);
        o.y += (o.ay - o.y) * Math.min(1, t * 0.5);
      } else {
        const n = o.enraged ? 12 : 8;
        const sp = 14 * projSpeed(e, o);
        for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; e.projectiles.spawnEnemy(o.x, o.y, o.z + 2, Math.cos(a) * sp, Math.sin(a) * sp, 14, 0.36); }
        e.audio.playEnemyShoot();
        e.shake(0.3);
        o.state = 1; o.shootTimer = 2.4 * (o.overdrive ? 0.55 : 1);
      }
      break;
    }
  }
  // variant idle mechanical articulation
  const enragedScale = o.enraged ? 1.6 : 0.8;
  const radar = o.parts.radar; if (radar) radar.rotation.y += ts * (o.enraged ? 2.8 : 1.4);
  const shieldL = o.parts.shieldL; if (shieldL) shieldL.rotation.z = Math.sin(o.age * 1.8) * 0.16;
  const shieldR = o.parts.shieldR; if (shieldR) shieldR.rotation.z = -Math.sin(o.age * 1.8) * 0.16;
  const halo = o.parts.halo; if (halo) halo.rotation.z += ts * enragedScale;
  const innerRing = o.parts.innerRing; if (innerRing) innerRing.rotation.z -= ts * enragedScale * 1.3;
  const corona0 = o.parts.corona0; if (corona0) corona0.rotation.z += ts * 0.5;
  const corona1 = o.parts.corona1; if (corona1) corona1.rotation.z -= ts * 0.35;
  for (let i = 0; i < 4; i++) {
    const petal = o.parts[`petal${i}`];
    if (petal) petal.rotation.x = Math.sin(o.age * 1.6 + i * 0.8) * 0.14;
  }
  const jawL = o.parts.jawL; if (jawL) jawL.rotation.y = -Math.abs(Math.sin(o.age * 2.2)) * 0.18;
  const jawR = o.parts.jawR; if (jawR) jawR.rotation.y = Math.abs(Math.sin(o.age * 2.2)) * 0.18;
  const spineA = o.parts.spineA; if (spineA) spineA.position.x = Math.sin(o.age * 1.4) * 0.5;
  const spineB = o.parts.spineB; if (spineB) spineB.position.x = Math.sin(o.age * 1.4 + 0.8) * 1.0;
  const tailRing = o.parts.tailRing; if (tailRing) {
    tailRing.position.x = spineB ? spineB.position.x : 0;
    tailRing.rotation.z += ts * 1.2;
  }
  o.group.position.set(o.x, o.y, o.z);
}

/** live orbs' HP summed — the one boss bar */
export function bossTotalHp(o: Obstacle): number {
  let hp = 0;
  for (const w of o.weak) if (w.alive) hp += Math.max(0, w.hp);
  return hp;
}

/** one orb breaks — exactly the one that was shot */
function destroyNode(e: GameEngine, o: Obstacle, w: WeakPoint): void {
  w.alive = false;
  w.hp = 0;
  w.mesh.visible = false;
  const x = wpX(o, w.ox), y = wpY(o, w.oy);
  e.particles.emit({ x, y, z: o.z, count: 30, color: '#fbbf24', color2: '#f43f5e', speed: [5, 18], size: [0.2, 0.5], life: [0.4, 1], drift: 0.3 });
  e.audio.playExplosion('medium');
  e.setHitstop(0.05);
  e.shake(0.4);
  e.float('WEAK POINT HANCUR', x, y + 1.5, o.z, '#FBBF24', 'lg');
}

/** after any orb damage: refresh the bar, ENRAGE below half, and destroy the boss once its last orb is gone */
function syncBossHp(e: GameEngine, o: Obstacle): void {
  o.hp = bossTotalHp(o);
  if (!o.enraged && o.hp > 0 && o.hp < o.maxHp * ENRAGE_AT) {
    o.setEnrage(true);
    e.audio.playEnrageSting();
    e.shake(0.4);
    e.callbacks?.onToast(`ENRAGE! ${bossName(o)} mengamuk — serangannya makin cepat.`, 'warn');
    e.float('ENRAGE', o.x, o.y + 5, o.z, '#F43F5E', 'lg');
  }
  if (o.hp <= 0) destroyObstacle(e, o, 'bullet');
}

function damageNode(e: GameEngine, o: Obstacle, w: WeakPoint, d: number): void {
  w.hp -= d;
  w.flash = 0.12;
  o.hitFlash = 0.06;
  if (w.hp <= 0) destroyNode(e, o, w);
  syncBossHp(e, o);
}

/** skill damage that is not aimed at a point: 25 % of it, shared out over the live orbs (the old hull rule,
 *  so EMP Storm / Supernova / Frost Nova / Orbital Judgement matter as much on a boss as they always did) */
function spreadBossDamage(e: GameEngine, o: Obstacle, dmg: number): WeakPoint | null {
  const live = aliveNodes(o);
  if (live.length === 0) return null;
  const share = (dmg * SPREAD) / live.length;
  for (const w of live) {
    if (!o.active) break;
    damageNode(e, o, w, share);
  }
  return live[0];
}

/** route damage to a boss. Only a live weak point within `reach` of (bx, by) takes it — armour absorbs the rest
 *  for nothing (null = nothing damaged). Beams burn ×3 (their dmg is a per-second rate). bx/by null = skill
 *  damage with no point of impact → spreadBossDamage. Returns the orb that was struck. */
export function hitBoss(e: GameEngine, o: Obstacle, dmg: number, bx: number | null, by: number | null, beam: boolean, reach = 0): WeakPoint | null {
  if (!o.active || o.state === 0) return null;
  if (bx === null || by === null) return spreadBossDamage(e, o, dmg);
  let best: WeakPoint | null = null, bd = Infinity;
  for (const w of o.weak) {
    if (!w.alive) continue;
    const d = Math.hypot(bx - wpX(o, w.ox), by - wpY(o, w.oy));
    if (d < nodeHitRadius(w) + reach && d < bd) { best = w; bd = d; }
  }
  if (!best) return null;
  damageNode(e, o, best, beam ? dmg * 3 : dmg);
  return best;
}

/** strike a specific orb (a projectile that was resolved to it by bossNodeAt) */
export function strikeNode(e: GameEngine, o: Obstacle, w: WeakPoint, dmg: number): void {
  if (!o.active || o.state === 0 || !w.alive) return;
  damageNode(e, o, w, dmg);
}
