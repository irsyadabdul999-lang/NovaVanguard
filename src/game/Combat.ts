import * as THREE from 'three';
import type { BuffId, ObstacleKind } from '../types';
import { BUFFS, getBuff } from '../data/buffs';
import { BOSS_DEFS, romanTier, coinsFor } from '../data/bosses';
import { clamp, DESPAWN_Z, dist2, pick, rand, randInt } from './constants';
import type { GameEngine } from './GameEngine';
import type { Obstacle } from './ObstacleFactory';
import { updateBoss, bossArmourAt, bossNodeAt, bossVolume, closestLiveNode, nodeId, nodeWorld, strikeNode } from './Boss';
import { saveStore } from './Save';

type Cause = 'bullet' | 'ram' | 'skill' | 'collision' | 'chain';

const SOLID: ObstacleKind[] = ['rockL', 'rockM', 'rockS', 'crystal', 'magma', 'iron', 'mine', 'satellite', 'comet', 'drone', 'boss'];
const FRAGILE: ObstacleKind[] = ['rockS', 'rockM', 'crystal', 'mine', 'comet', 'drone'];

export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function shipRadius(e: GameEngine): number {
  return e.shipDef.hitRadius * (e.shipDef.passive.id === 'adrenaline' ? 0.85 : 1);
}

function isInvulnerable(e: GameEngine): boolean {
  const r = e.r;
  return r.invuln > 0 || r.phaseTime > 0 || r.buffs.has('ramShield');
}

// ─────────────────────────────────────────────────────────────────────────────
//  Damage to the player
// ─────────────────────────────────────────────────────────────────────────────
export function damagePlayer(e: GameEngine, amount: number, source: string): void {
  const r = e.r;
  if (e.mode !== 'playing' || isInvulnerable(e)) return;
  const p = e.shipGroup.position;
  if (r.buffs.has('aegisBubble')) {
    r.buffs.delete('aegisBubble');
    e.audio.playShieldCrack();
    e.particles.emit({ x: p.x, y: p.y, z: 0, count: 30, color: '#a855f7', color2: '#ffffff', speed: [4, 14], size: [0.15, 0.45], life: [0.3, 0.8], drift: 0.3 });
    e.fx.shockwave(p.x, p.y, 0, '#a855f7', 1.2, 3.5, 0.4);
    r.invuln = 0.8;
    e.float('AEGIS PECAH', p.x, p.y + 2, 0, '#A855F7');
    e.callbacks?.onFlash('near');
    return;
  }
  if (r.shieldCharges > 0) {
    r.shieldCharges--;
    e.audio.playShieldCrack();
    e.fx.shockwave(p.x, p.y, 0, '#7dd3fc', 0.8, 3, 0.35);
    e.particles.emit({ x: p.x, y: p.y, z: 0, count: 16, color: '#38bdf8', color2: '#ffffff', speed: [3, 10], size: [0.12, 0.3], life: [0.2, 0.5], drift: 0.3 });
    r.invuln = 1.0;
    r.shieldRegen = 25;
    e.float('PERISAI MENYERAP', p.x, p.y + 2, 0, '#38BDF8');
    return;
  }
  r.hp -= amount;
  r.invuln = 1.5;
  r.shieldRegen = 25;
  // streak bookkeeping (achievements / contracts)
  r.noHitCur = 0; r.nearMissCur = 0;
  if (source === 'mine') r.mineDamage++;
  e.setHitstop(0.07);
  e.shake(0.6);
  e.audio.playHurt();
  e.callbacks?.onFlash('hit');
  e.particles.emit({ x: p.x, y: p.y, z: 0, count: 24, color: '#f43f5e', color2: '#fbbf24', speed: [5, 16], size: [0.15, 0.4], life: [0.3, 0.8], drift: 0.2 });
  if (r.buffs.delete('goldenAura')) e.callbacks?.onToast('Golden Aura hilang — kamu terkena damage.', 'warn');
  if (r.hp <= 0) e.killShip();
}

// ─────────────────────────────────────────────────────────────────────────────
//  Obstacle updates, AI and collisions
// ─────────────────────────────────────────────────────────────────────────────
export function updateObstacles(e: GameEngine, dt: number): void {
  const r = e.r;
  const ws = r.worldSpeed;
  const p = e.shipGroup.position;
  const sr = shipRadius(e);
  const frost = e.shipDef.passive.id === 'frostAura';
  const live = e.mode === 'playing';
  for (const o of [...e.obstacles.activeList]) {
    if (!o.active) continue;
    o.age += dt;
    // first-ever encounter of this hazard type → Codex discovery / Tactical Scan (bosses are flagged on spawn)
    if (!o.encountered && o.kind !== 'boss' && o.z > -150) { o.encountered = true; e.noteEncounter(o); }
    let slow = r.slowFactor;
    if (frost && slow === 1 && o.kind !== 'gate' && o.kind !== 'anomaly' && o.kind !== 'boss' && dist2(o.x, o.y, p.x, p.y) < 7 && Math.abs(o.z) < 14) slow = 0.75;
    o.slow = slow;
    const ts = dt * slow;

    switch (o.kind) {
      case 'boss': updateBoss(e, o, ts); continue;
      case 'gate': {
        o.z += ws * ts;
        o.phase += ts;
        const ax = o.x + o.ax, ay = o.y + o.ay, bx = o.x + o.bx, by = o.y + o.by;
        if (o.state === 0) {
          e.fx.warn(ax, ay, o.z, bx, by, o.z, '#f43f5e', o.phase / 1.2, 0.22);
          if (o.phase >= 1.2) { o.state = 1; o.phase = 0; e.audio.playWarning(); }
        } else if (o.state === 1) {
          e.fx.beamGlow(ax, ay, o.z, bx, by, o.z, '#f43f5e', 0.32, 0.95);
          if (live && Math.abs(o.z) < 1.6 && distToSegment(p.x, p.y, ax, ay, bx, by) < 0.32 + sr) damagePlayer(e, 1, 'gate');
          if (o.phase >= 1.5) { o.state = 2; o.phase = 0; }
        } else {
          if (o.phase >= 0.9) { o.state = 0; o.phase = 0; }
        }
        o.group.position.set(o.x, o.y, o.z);
        if (o.z > DESPAWN_Z) e.obstacles.release(o);
        continue;
      }
      case 'comet': {
        if (o.state === 0) {
          o.phase -= ts;
          e.fx.warn(o.x, o.y, o.z, o.x, o.y, 6, '#38bdf8', 1 - o.phase / 1.2, 0.08);
          e.fx.shockwaveFacing(o.x, o.y, 0, '#38bdf8', 1.4, 1.6, 0.05);
          if (o.phase <= 0) { o.state = 1; o.vz = 115 + ws * 0.4; e.audio.playWarning(); }
        } else {
          o.z += (o.vz + ws) * ts;
          if (o.z > -120) e.particles.emit({ x: o.x + rand(-0.3, 0.3), y: o.y + rand(-0.3, 0.3), z: o.z - 0.5, count: 2, color: '#7dd3fc', color2: '#ffffff', speed: [1, 3], dir: { x: 0, y: 0, z: 1 }, spread: 0.5, size: [0.15, 0.35], life: [0.2, 0.45], drift: 0 });
        }
        o.group.position.set(o.x, o.y, o.z);
        // spin only the rock (the tail must keep pointing along its path, never swing sideways)
        (o.parts.body as THREE.Mesh).rotation.y += ts * 4;
        (o.parts.crust as THREE.Mesh).rotation.y -= ts * 2;
        break;
      }
      case 'drone': {
        if (o.state === 0) { o.z += o.vz * ts; if (o.z > -40) { o.state = 1; o.age = 0; } }
        else if (o.state === 1) {
          o.z += ws * 0.1 * ts;
          o.x += Math.sin(o.age * 1.6 + o.data * 1.3) * 4.5 * ts;
          o.y += Math.cos(o.age * 1.1 + o.data) * 1.6 * ts;
          o.x = clamp(o.x, -e.boundX - 1, e.boundX + 1);
          o.y = clamp(o.y, -e.boundY, e.boundY);
          if (o.age > 10) { o.state = 2; o.vz = -45; e.float('DRONE MENYINGKIR', o.x, o.y, o.z, '#94a3b8', 'sm'); }
        } else { o.z += o.vz * ts; o.x += o.data * 6 * ts; if (o.z < -220) { e.obstacles.release(o); continue; } }
        if (o.state === 1 && live) {
          o.shootTimer -= ts;
          const eye = o.parts.eye as THREE.Mesh | undefined;
          if (eye && o.shootTimer < 0.5) {
            e.fx.warn(o.x, o.y, o.z + 0.4, p.x, p.y, 0, '#f43f5e', 1 - o.shootTimer / 0.5, 0.05);
            (eye.material as THREE.MeshStandardMaterial).emissiveIntensity = 3.2;
          } else if (eye) (eye.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.4;
          if (o.shootTimer <= 0) {
            o.shootTimer = rand(2.1, 3.0) - Math.min(1, r.time / 120) * 0.8;
            const t = 1.1;
            const sp = e.enemySpeedMult();
            e.projectiles.spawnEnemy(o.x, o.y, o.z + 0.6, ((p.x - o.x) / t) * sp, ((p.y - o.y) / t) * sp, 36 * sp, 0.38);
            e.audio.playEnemyShoot();
          }
        }
        o.group.position.set(o.x, o.y, o.z);
        o.group.lookAt(p.x, p.y, 0);
        break;
      }
      case 'anomaly': {
        o.z += o.vz * ts;
        o.group.position.set(o.x, o.y, o.z);
        o.group.children.forEach((c, i) => { c.rotation.x += ts * (0.8 + i * 0.4); c.rotation.y += ts * 0.6; });
        o.group.scale.setScalar(1 + Math.sin(o.age * 2) * 0.08);
        if (o.z > DESPAWN_Z) { e.obstacles.release(o); continue; }
        break;
      }
      case 'mine': {
        o.z += (ws + o.vz) * ts;
        o.group.rotation.z += ts * 0.6;
        const d = dist2(o.x, o.y, p.x, p.y);
        if (!o.armed && live && d < 6 && Math.abs(o.z) < 12) { o.armed = true; o.phase = 0.55; e.audio.playWarning(); }
        if (o.armed) {
          o.phase -= ts;
          if (o.phase <= 0) { explodeMine(e, o); continue; }
        }
        const light = o.parts.light as THREE.Mesh | undefined;
        if (light) {
          const m = light.material as THREE.MeshStandardMaterial;
          m.emissiveIntensity = Math.sin(o.age * (o.armed ? 36 : 7)) > 0 ? 3.5 : 0.2;
        }
        o.group.position.set(o.x, o.y, o.z);
        break;
      }
      case 'satellite': {
        o.z += (ws * 0.85 + o.vz) * ts;
        o.group.rotation.y += ts * 0.9;
        o.group.rotation.z += ts * 0.35;
        o.group.position.set(o.x, o.y, o.z);
        break;
      }
      default: {
        o.z += (ws + o.vz) * ts;
        o.x += o.vx * ts; o.y += o.vy * ts;
        o.group.rotation.x += o.spinX * ts;
        o.group.rotation.y += o.spinY * ts;
        o.group.position.set(o.x, o.y, o.z);
        if (o.kind === 'magma' && o.parts.body) {
          const m = (o.parts.body as THREE.Mesh).material as THREE.MeshStandardMaterial;
          m.emissiveIntensity = 1.4 + Math.sin(o.age * 5) * 0.5 + (o.armed ? 1.5 : 0);
        }
      }
    }

    // hit flash
    if (o.hitFlash > 0) { o.hitFlash -= dt; o.group.scale.setScalar(1 + o.hitFlash * 1.2); }
    else if (o.group.scale.x !== 1) o.group.scale.setScalar(1);

    // burn DoT (a boss never gets here — it `continue`s at updateBoss above; its HP is its orbs' HP and is
    // only ever touched through hitBoss)
    if (o.burning > 0) {
      o.burning -= ts;
      o.hp -= 0.9 * ts;
      if (Math.random() < 0.25) e.particles.emit({ x: o.x + rand(-0.5, 0.5) * o.radius, y: o.y + rand(-0.5, 0.5) * o.radius, z: o.z + o.radius * 0.5, count: 1, color: '#f59e0b', color2: '#f43f5e', speed: [0.5, 2], dir: { x: 0, y: 1, z: 0 }, spread: 0.6, size: [0.15, 0.35], life: [0.3, 0.6], drift: 0.8 });
      if (o.hp <= 0) { destroyObstacle(e, o, 'bullet'); continue; }
    }

    if (o.z > DESPAWN_Z || Math.abs(o.x) > 70 || Math.abs(o.y) > 45) { e.obstacles.release(o); continue; }
    if (!SOLID.includes(o.kind)) continue;

    // ── collision with the ship ──
    if (live && Math.abs(o.z) < o.radius + 0.9 && dist2(o.x, o.y, p.x, p.y) < o.radius + sr) {
      if (r.buffs.has('ramShield')) {
        destroyObstacle(e, o, 'ram');
        e.audio.playExplosion('small');
        e.shake(0.12);
        continue;
      }
      if ((o.kind as ObstacleKind) === 'boss') { damagePlayer(e, 2, 'boss'); continue; }
      if (isInvulnerable(e)) continue;
      if (r.dome > 0) continue;
      damagePlayer(e, o.kind === 'satellite' ? 2 : 1, o.kind);
      if (o.radius < 1.3) { destroyObstacle(e, o, 'collision', true); }
      else { e.particles.emit({ x: p.x, y: p.y, z: 0, count: 14, color: '#94a3b8', color2: '#f43f5e', speed: [4, 12], size: [0.15, 0.4], life: [0.3, 0.7], drift: 0.5 }); o.vz -= 8; }
      continue;
    }

    // ── near miss: crossing the ship plane close to the hull ──
    if (!o.passed && o.z >= -o.radius - 0.2 && o.z < o.radius + 1.5 && o.kind !== 'satellite') {
      o.passed = true;
      const d = dist2(o.x, o.y, p.x, p.y);
      const gap = d - (o.radius + sr);
      if (gap < 2.6 && live && e.mode === 'playing') {
        r.nearMisses++;
        r.nearMissCur++;
        if (r.nearMissCur > r.nearMissStreak) r.nearMissStreak = r.nearMissCur;
        const bonus = e.shipDef.passive.id === 'adrenaline' ? 300 : 150;
        e.addScore(bonus);
        e.addCombo();
        e.addBonusCoins(1);
        if (e.shipDef.passive.id === 'adrenaline') r.skillCd = Math.max(0, r.skillCd - 1);
        e.audio.playNearMiss();
        e.callbacks?.onFlash('near');
        e.float(`NEAR MISS +${bonus}`, o.x, o.y, o.z, '#FBBF24', 'lg');
        e.particles.emit({ x: p.x, y: p.y, z: 0.5, count: 6, color: '#fbbf24', speed: [4, 10], size: [0.1, 0.25], life: [0.15, 0.35], drift: 0 });
      }
    }
  }
}

function explodeMine(e: GameEngine, o: Obstacle): void {
  const p = e.shipGroup.position;
  const x = o.x, y = o.y, z = o.z;
  e.obstacles.release(o);
  e.audio.playExplosion('medium');
  e.fx.shockwave(x, y, z, '#f43f5e', 0.3, 3.6, 0.35);
  e.fx.shockwave(x, y, z, '#fbbf24', 0.2, 2.4, 0.25);
  e.particles.emit({ x, y, z, count: 40, color: '#f43f5e', color2: '#fbbf24', speed: [5, 18], size: [0.15, 0.5], life: [0.3, 0.9], drift: 0.5 });
  e.shake(0.25);
  if (e.mode === 'playing' && Math.abs(z) < 3.5 && dist2(x, y, p.x, p.y) < 3.5 + shipRadius(e)) damagePlayer(e, 1, 'mine');
  for (const o2 of [...e.obstacles.activeList]) {
    if (o2.kind === 'gate' || o2.kind === 'anomaly' || o2.kind === 'boss') continue;
    if (dist2(o2.x, o2.y, x, y) < 3.6 && Math.abs(o2.z - z) < 3.6) { e.hitObstacle(o2, 1.5, o2.x, o2.y); }
  }
}

/** Area damage used by magma chain reactions / skills. `dmg` is raw HP. */
export function areaDamage(e: GameEngine, x: number, y: number, z: number, radius: number, dmg: number, cause: Cause): void {
  for (const o of [...e.obstacles.activeList]) {
    if (o.kind === 'gate' || o.kind === 'anomaly') continue;
    if (dist2(o.x, o.y, x, y) < radius + o.radius * 0.5 && Math.abs(o.z - z) < radius + o.radius) {
      if (o.kind === 'boss') { e.hitObstacle(o, dmg, x, y, false, radius); continue; } // the nearest orb inside the blast
      if (cause === 'skill') destroyObstacle(e, o, 'skill'); else e.hitObstacle(o, dmg, o.x, o.y);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Player bullets vs obstacles
// ─────────────────────────────────────────────────────────────────────────────
export function updateBullets(e: GameEngine, dt: number): void {
  const r = e.r;
  for (const b of e.projectiles.bullets) {
    if (!b.active) continue;
    if (b.kind === 'missile' && Math.random() < 0.6) e.particles.emit({ x: b.x, y: b.y, z: b.z, count: 1, color: '#94a3b8', speed: [0.2, 1], size: [0.12, 0.28], life: [0.2, 0.4], drift: 1 });
    // gravity wells bend bullets
    for (const o of e.obstacles.activeList) {
      if (o.kind !== 'anomaly') continue;
      const d = dist2(b.x, b.y, o.x, o.y);
      if (d < 8 && Math.abs(b.z - o.z) < 16 && d > 0.01) { b.vx += ((o.x - b.x) / d) * 60 * dt; b.vy += ((o.y - b.y) / d) * 60 * dt; }
    }
    const boss = e.boss;
    if (boss && boss.active && bossVolume(boss, b.x, b.y, b.z)) {
      // a live weak point under the shot: that orb — and only that orb — takes the damage (each orb once per projectile)
      const node = boss.state === 0 ? null : bossNodeAt(boss, b.x, b.y, b.radius, b.z);
      if (node) {
        if (!b.hitIds.includes(nodeId(boss, node.index))) {
          b.hitIds.push(nodeId(boss, node.index));
          strikeNode(e, boss, node.w, b.dmg);
          e.hitMarker(boss, b.x, b.y, b.z);
          e.sparkAt(b.x, b.y, b.z, r.colors[2]);
        }
        // a blasting shell goes off once per pass over the boss, not every frame it spends inside its depth
        if (b.aoe > 0 && !bossShotDone(b, boss)) explodeBullet(e, b);
        consumeBullet(e, b, boss);
        continue;
      }
      // over the hull but not over an orb: armour. The shot is absorbed for no damage — a clank and a grey spark
      if (boss.state !== 0 && bossArmourAt(boss, b.x, b.y, b.radius, b.z)) {
        e.audio.playMetalHit();
        e.particles.emit({ x: b.x, y: b.y, z: b.z, count: 3, color: '#94a3b8', color2: '#ffffff', speed: [2, 6], size: [0.06, 0.16], life: [0.08, 0.2], drift: 0 });
        if (b.aoe > 0 && !bossShotDone(b, boss)) explodeBullet(e, b);
        consumeBullet(e, b, boss);
        continue;
      }
    }
    for (const o of e.obstacles.activeList) {
      if (!o.active || o.kind === 'boss' || o.kind === 'gate' || o.kind === 'anomaly' || o.radius <= 0) continue;
      if (Math.abs(b.z - o.z) > o.radius + b.sz) continue;
      if (dist2(b.x, b.y, o.x, o.y) > o.radius + b.radius) continue;
      if (b.hitIds.includes(o.uid)) continue;
      e.hitObstacle(o, b.dmg, b.x, b.y);
      e.hitMarker(o, b.x, b.y, b.z);
      e.hitSpark(o, `#${b.color.getHexString()}`);
      if (b.split) {
        const s = r.colors[2];
        for (const side of [-1, 1]) e.projectiles.add({ x: o.x + side * 0.4, y: b.y, z: b.z, vx: side * 16, dmg: b.dmg * 0.5, vz: -60, kind: 'shard', color: s, size: [0.2, 0.2, 0.7], radius: 0.25, life: 1.2 });
        e.audio.playMetalHit();
      }
      if (b.aoe > 0) explodeBullet(e, b);
      b.hitIds.push(o.uid);
      if (b.hitIds.length > 8) {
        const bMin = e.boss ? e.boss.uid * 8 : -1;
        const drop = b.hitIds.findIndex((id) => bMin < 0 || id < bMin || id > bMin + 7);
        if (drop >= 0) b.hitIds.splice(drop, 1);
      }
      if (!consumeBullet(e, b, o)) break;
    }
  }
}

/** has this projectile already gone off over this boss once? (its blast marker rides in the hit list) */
function bossShotDone(b: { hitIds: number[] }, boss: Obstacle): boolean {
  const marker = nodeId(boss, 7); // slot 7 = "blast spent on this boss" — slots 0–4 are the orbs
  if (b.hitIds.includes(marker)) return true;
  b.hitIds.push(marker);
  return false;
}

/** returns false when the bullet should stop being processed this frame (deactivated) */
function consumeBullet(e: GameEngine, b: { active: boolean; pierce: number; ricochet: number; homing: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; hitIds: number[]; color: THREE.Color }, _hit: Obstacle): boolean {
  if (b.pierce === -1) return true;
  if (b.pierce > 0) { b.pierce--; return true; }
  if (b.ricochet > 0) {
    b.ricochet--;
    let best: Obstacle | null = null, bd = 26 * 26;
    for (const o of e.obstacles.activeList) {
      if (o.radius <= 0 || b.hitIds.includes(o.uid) || o.kind === 'gate' || o.kind === 'anomaly') continue;
      const d = (o.x - b.x) ** 2 + (o.y - b.y) ** 2 + (o.z - b.z) ** 2 * 0.3;
      if (d < bd) { bd = d; best = o; }
    }
    let tx = best?.x ?? 0, ty = best?.y ?? 0, tz = best?.z ?? 0, has = !!best;
    // a boss's live weak point the disc has not struck yet beats any plain obstacle: discs ping between the orbs
    const boss = e.boss;
    if (boss && boss.active && boss.state !== 0) {
      const n = closestLiveNode(boss, b.x, b.y, (i) => b.hitIds.includes(nodeId(boss, i)));
      if (n) {
        const p = nodeWorld(boss, n.w);
        const d = (p.x - b.x) ** 2 + (p.y - b.y) ** 2 + (p.z - b.z) ** 2 * 0.3;
        if (d < bd) { bd = d; tx = p.x; ty = p.y; tz = p.z; has = true; }
      }
    }
    if (has) {
      const dx = tx - b.x, dy = ty - b.y, dz = tz - b.z;
      const l = Math.hypot(dx, dy, dz) || 1;
      const sp = Math.hypot(b.vx, b.vy, b.vz) || 48;
      b.vx = (dx / l) * sp; b.vy = (dy / l) * sp; b.vz = (dz / l) * sp;
      b.homing = 6;
      e.fx.lightning(b.x, b.y, b.z, tx, ty, tz, `#${b.color.getHexString()}`, 0.2, 0.1);
      return true;
    }
  }
  b.active = false;
  return false;
}

function explodeBullet(e: GameEngine, b: { x: number; y: number; z: number; aoe: number; dmg: number; color: THREE.Color }): void {
  e.audio.playExplosion('medium');
  e.fx.shockwaveFacing(b.x, b.y, b.z, `#${b.color.getHexString()}`, 0.3, b.aoe, 0.35);
  e.particles.emit({ x: b.x, y: b.y, z: b.z, count: 30, color: b.color, color2: '#ffffff', speed: [6, 20], size: [0.2, 0.6], life: [0.3, 0.8], drift: 0.3 });
  e.shake(0.2);
  for (const o of [...e.obstacles.activeList]) {
    if (o.kind === 'gate' || o.kind === 'anomaly') continue;
    if (dist2(o.x, o.y, b.x, b.y) < b.aoe + o.radius * 0.5 && Math.abs(o.z - b.z) < b.aoe + 2) {
      // a boss: the blast reaches whichever live orb lies within its radius of the impact
      if (o.kind === 'boss') e.hitObstacle(o, b.dmg * 0.6, b.x, b.y, false, b.aoe); else e.hitObstacle(o, b.dmg * 0.6, o.x, o.y);
    }
  }
  for (const eb of e.projectiles.enemy) {
    if (eb.active && dist2(eb.x, eb.y, b.x, b.y) < b.aoe && Math.abs(eb.z - b.z) < b.aoe + 2) eb.active = false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Enemy projectiles
// ─────────────────────────────────────────────────────────────────────────────
export function updateEnemyBullets(e: GameEngine, _dt: number): void {
  const r = e.r;
  const p = e.shipGroup.position;
  const sr = shipRadius(e);
  const live = e.mode === 'playing';
  for (const eb of e.projectiles.enemy) {
    if (!eb.active) continue;
    // dome / chrono visuals (3D sphere matches the visual dome radius 5)
    if (r.dome > 0 && Math.hypot(eb.x - p.x, eb.y - p.y, eb.z) < 5) { eb.active = false; e.particles.emit({ x: eb.x, y: eb.y, z: eb.z, count: 6, color: '#38bdf8', speed: [2, 6], size: [0.1, 0.3], life: [0.2, 0.4], drift: 0 }); continue; }
    // can be shot down
    for (const b of e.projectiles.bullets) {
      if (!b.active) continue;
      if (Math.abs(b.z - eb.z) < 1.2 && dist2(b.x, b.y, eb.x, eb.y) < b.radius + eb.radius) {
        b.active = false; eb.active = false;
        e.particles.emit({ x: eb.x, y: eb.y, z: eb.z, count: 10, color: '#f43f5e', color2: '#ffffff', speed: [3, 9], size: [0.12, 0.3], life: [0.2, 0.5], drift: 0.3 });
        e.audio.playExplosion('small');
        break;
      }
    }
    if (!eb.active || !live) continue;
    if (Math.abs(eb.z) > 1.2) continue;
    if (dist2(eb.x, eb.y, p.x, p.y) < eb.radius + sr) {
      if (isInvulnerable(e)) continue;
      eb.active = false;
      if (r.buffs.has('reflective')) {
        r.buffs.delete('reflective');
        const dmg = 6 * e.damageMult();
        e.projectiles.add({ x: p.x, y: p.y, z: -0.5, dmg, vz: -100, kind: 'rail', color: '#a855f7', size: [0.3, 0.3, 2.6], radius: 0.5, pierce: 1 });
        e.audio.playShieldCrack();
        e.fx.shockwave(p.x, p.y, 0, '#a855f7', 0.6, 3, 0.35);
        e.float('REFLECT!', p.x, p.y + 2, 0, '#A855F7');
        continue;
      }
      e.particles.emit({ x: eb.x, y: eb.y, z: eb.z, count: 10, color: '#fb923c', color2: '#f43f5e', speed: [3, 9], size: [0.12, 0.3], life: [0.2, 0.5], drift: 0.3 });
      damagePlayer(e, eb.dmg, 'plasma');
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Pickups (coins & buffs)
// ─────────────────────────────────────────────────────────────────────────────
export function magnetRadius(e: GameEngine): number {
  const r = e.r;
  let m = 5.0 * (1 + 0.35 * (r.buffs.get('magnet')?.stacks ?? 0));
  if (e.shipDef.passive.id === 'balancedHull') m *= 1.2;
  if (e.shipDef.passive.id === 'phantomMagnet') m *= 2;
  return m;
}

export function updatePickups(e: GameEngine, dt: number): void {
  const r = e.r;
  const p = e.shipGroup.position;
  const live = e.mode === 'playing';
  const rad = magnetRadius(e);
  const mega = r.buffs.has('megaMagnet');
  for (const c of e.pickups.coins) {
    if (!c.active) continue;
    if (!live) continue;
    const d = dist2(c.x, c.y, p.x, p.y);
    if (!c.magnet && (mega || (d < rad && Math.abs(c.z) < 30))) c.magnet = true;
    if (c.magnet) {
      const dz = p.z - c.z;
      const l = Math.hypot(p.x - c.x, p.y - c.y, dz) || 1;
      const sp = 16 + (mega ? 14 : 0);
      c.vx = ((p.x - c.x) / l) * sp; c.vy = ((p.y - c.y) / l) * sp; c.vz = (dz / l) * sp;
      if (l < 1.1) { c.active = false; e.collectCoin(c.value, c.category); e.particles.emit({ x: p.x, y: p.y, z: 0.3, count: 3, color: '#fbbf24', color2: '#ffffff', speed: [2, 6], size: [0.1, 0.22], life: [0.15, 0.3], drift: 0 }); }
    }
  }
  for (const k of e.pickups.pickups) {
    if (!k.active || !live) continue;
    const d = dist2(k.x, k.y, p.x, p.y);
    if (!k.magnet && d < rad && Math.abs(k.z) < 30) k.magnet = true;
    if (k.magnet) {
      const dz = p.z - k.z;
      const l = Math.hypot(p.x - k.x, p.y - k.y, dz) || 1;
      k.vx = ((p.x - k.x) / l) * 14; k.vy = ((p.y - k.y) / l) * 14; k.vz = (dz / l) * 14;
      if (l < 1.3) { e.pickups.releasePickup(k); applyBuff(e, k.id, k.x, k.y, k.z); }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Buffs
// ─────────────────────────────────────────────────────────────────────────────
export function dropBuff(e: GameEngine, x: number, y: number, z: number, forced?: BuffId): void {
  const id = forced ?? chooseBuff(e);
  if (!id) return;
  e.pickups.spawnBuff(id, x, y, z);
}

function chooseBuff(e: GameEngine): BuffId | null {
  const r = e.r;
  const phantom = e.shipDef.passive.id === 'phantomMagnet';
  const catRoll = Math.random();
  const cat = catRoll < (phantom ? 0.45 : 0.5) ? 'permanent' : catRoll < (phantom ? 0.7 : 0.85) ? 'temporary' : 'situational';
  // maxed permanents stay in the pool on purpose: picking one converts it (coins / HP) with a "MAX →" float
  const pool = BUFFS.filter((b) => b.category === cat && !(b.id === 'lastStand') && !(b.id === 'repair'));
  if (pool.length === 0) return null;
  const total = pool.reduce((a, b) => a + b.weight, 0);
  let roll = Math.random() * total;
  for (const b of pool) { roll -= b.weight; if (roll <= 0) return b.id; }
  return pool[pool.length - 1].id;
}

export function chooseRareBuff(e: GameEngine): BuffId {
  const r = e.r;
  const pool = BUFFS.filter((b) => (b.category === 'temporary' || b.category === 'situational' || b.id === 'repair') && (b.maxStack === undefined || (r.buffs.get(b.id)?.stacks ?? 0) < b.maxStack) && b.id !== 'lastStand');
  return pick(pool).id;
}

export function applyBuff(e: GameEngine, id: BuffId, x: number, y: number, z: number): void {
  const r = e.r;
  const def = getBuff(id);
  r.buffsPicked++;
  const cur = r.buffs.get(id);
  switch (def.category) {
    case 'permanent': {
      const cap = def.maxStack ?? 1;
      const curStacks = cur?.stacks ?? 0;
      // hard caps: Wingman total drones (incl. the ship's own) never exceed 3
      if (id === 'wingman' ? e.drones.length >= 3 : curStacks >= cap) { e.convertMaxed(id, x, y, z); break; }
      const stacks = Math.min(cap, curStacks + 1);
      r.buffs.set(id, { stacks, remaining: 0, total: 0 });
      if (id === 'weaponLevel') r.weaponLevel = stacks;
      if (id === 'hullUp') { r.maxHp++; r.hp = Math.min(r.maxHp, r.hp + 1); }
      if (id === 'wingman') e.addWingmanDrone();
      if (id === 'wingman' ? e.drones.length >= 3 : stacks >= cap) r.maxedIds.add(id);
      e.float(`${def.name} ×${stacks}`, x, y, z, def.color, 'md');
      break;
    }
    case 'temporary': {
      const total = (def.duration ?? 5) + (e.shipDef.passive.id === 'celestialLuck' ? 2 : 0);
      r.buffs.set(id, { stacks: 1, remaining: total, total });
      e.float(def.name.toUpperCase(), x, y, z, def.color, 'lg');
      break;
    }
    case 'situational': {
      r.situationalPicked++;
      r.buffs.set(id, { stacks: 1, remaining: 0, total: 0 });
      if (id === 'overcharge') r.aoeCharge = true;
      e.float(def.name.toUpperCase(), x, y, z, def.color, 'lg');
      break;
    }
    default: {
      if (id === 'repair') {
        if (r.hp < r.maxHp) { r.hp = Math.min(r.maxHp, r.hp + 1); e.float('+1 HP', x, y, z, def.color, 'md'); }
        else { e.addBonusCoins(5); e.float('+5 KOIN', x, y, z, '#FBBF24', 'md'); }
      } else {
        const n = randInt(10, 30);
        e.spawnCoins(x, y, z, n, 'bonus');
        e.float(`COIN CLUSTER +${n}`, x, y, z, '#FBBF24', 'lg');
      }
    }
  }
  e.audio.playPickup(def.category);
  e.callbacks?.onFlash(def.category === 'instant' ? 'heal' : 'near');
  e.particles.emit({ x, y, z, count: 24, color: def.color, color2: '#ffffff', speed: [3, 10], size: [0.15, 0.4], life: [0.3, 0.7], drift: 0.2 });
}

export function updateBuffs(e: GameEngine, s: number): void {
  const r = e.r;
  for (const [id, b] of [...r.buffs]) {
    if (b.remaining > 0) {
      b.remaining -= s;
      if (b.remaining <= 0) { r.buffs.delete(id); e.callbacks?.onToast(`${getBuff(id).name} berakhir.`, 'info'); }
    }
  }
  const zero = e.shipDef.skill.id === 'absoluteZero' && r.skillActive > 0;
  const chrono = r.buffs.has('chronoSlow');
  r.slowFactor = zero ? 0.3 : chrono ? 0.4 : 1;
  // Last Stand: dormant until critical, removed when healed
  if (r.buffs.has('lastStand')) {
    const crit = r.hp / r.maxHp < 0.3;
    r.lastStand = crit;
    if (!crit && r.hp > 0) { r.buffs.delete('lastStand'); e.callbacks?.onToast('Last Stand Protocol dinonaktifkan — HP pulih.', 'info'); }
  } else r.lastStand = false;
  // combo decay
  if (r.comboKills > 0) {
    r.comboTimer -= s;
    if (r.comboTimer <= 0) e.resetCombo();
  }
  if (r.coinComboTimer > 0) r.coinComboTimer -= s; else r.coinCombo = 0;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Active skills
// ─────────────────────────────────────────────────────────────────────────────
export function useSkill(e: GameEngine): void {
  const r = e.r;
  if (r.skillCd > 0 || e.mode !== 'playing') return;
  const id = e.shipDef.skill.id;
  r.skillsUsed++;
  r.skillCd = e.skillCdMax();
  r.skillWasReady = false;
  e.audio.playSkill(r.shipId);
  e.callbacks?.onFlash('skill');
  const p = e.shipGroup.position;
  const name = e.shipDef.skill.name.toUpperCase();
  switch (id) {
    case 'overdriveBarrage': r.overdrive = 5; e.float(name, p.x, p.y + 2, 0, '#38BDF8', 'lg'); break;
    case 'phaseDash': {
      const ax = e.input.getAxis();
      const len = Math.hypot(ax.x, ax.y);
      r.dashDir = len > 0 ? { x: ax.x / len * 0.7, y: ax.y / len * 0.7 } : { x: 0, y: 0.7 };
      r.dashTime = 0.45;
      r.invuln = Math.max(r.invuln, 0.9);
      e.fx.shockwave(p.x, p.y, 0, r.colors[2], 0.4, 3, 0.3);
      e.float(name, p.x, p.y + 2, 0, r.colors[2], 'lg');
      break;
    }
    case 'aegisDome': r.dome = 5; e.float(name, p.x, p.y + 2, 0, '#38BDF8', 'lg'); break;
    case 'solarFlare':
      r.flare = { r: 0.6, prev: 0, max: 30 };
      r.overheat = 5; // Solar Overheat: the beam burns wider & hotter for 5 s after the wave
      e.fx.shockwave(p.x, p.y, 0, '#fbbf24', 0.4, 4, 0.4);
      e.float(name, p.x, p.y + 2, 0, '#FBBF24', 'lg');
      break;
    case 'absoluteZero':
      r.skillActive = 5.5; r.frostTimer = 0; r.frostBudget = 24; // the frost field may shatter into at most 24 shards per activation
      e.fx.shockwave(p.x, p.y, 0, '#22d3ee', 0.4, 8, 0.6); e.fx.shockwave(p.x, p.y, 0, '#a5f3fc', 0.2, 6, 0.5); e.float(name, p.x, p.y + 2, 0, '#22D3EE', 'lg');
      break;
    case 'supernova': r.supernovaCharge = 0.6; e.float('CHARGING…', p.x, p.y + 2, 0, '#d946ef', 'md'); break;
    case 'ghostProtocol': r.phaseTime = 4; e.fx.shockwave(p.x, p.y, 0, '#a855f7', 0.4, 3, 0.3); e.float(name, p.x, p.y + 2, 0, '#A855F7', 'lg'); break;
    case 'empStorm': {
      // every struck node throws arcs at up to 2 further targets within 9 units (5 damage each) — so the
      // storm reaches the rocks around the mines and drones it shuts down, not only those themselves
      let hits = 0;
      const nodes: { x: number; y: number; z: number }[] = [];
      const struck = new Set<Obstacle>();
      for (const o of [...e.obstacles.activeList]) {
        const d3 = Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z);
        const inRange = o.kind === 'boss'
          ? (o.z > -45 && dist2(o.x, o.y, p.x, p.y) <= 30)
          : d3 <= 30;
        if (!inRange || o.kind === 'gate' || o.kind === 'anomaly') continue;
        if (o.kind === 'boss') {
          // stunned: its OVERDRIVE countdown is pushed back 3 s and its weak points take a jolt
          if (!o.overdrive) o.timer = Math.min(o.timerMax, o.timer + 3);
          e.fx.lightning(p.x, p.y, 0, o.x, o.y, o.z, '#fde047', 1.2, 0.25);
          e.hitObstacle(o, 12, null, null); // unaimed: shared over the live orbs
          nodes.push({ x: o.x, y: o.y, z: o.z });
          hits++;
          continue;
        }
        if (o.kind === 'mine' || o.kind === 'drone' || o.kind === 'satellite') { e.fx.lightning(p.x, p.y, 0, o.x, o.y, o.z, '#fde047', 1.2, 0.25); nodes.push({ x: o.x, y: o.y, z: o.z }); struck.add(o); destroyObstacle(e, o, 'skill'); hits++; }
        else if (o.kind === 'iron') { e.fx.lightning(p.x, p.y, 0, o.x, o.y, o.z, '#fde047', 1.2, 0.25); o.hp = 1; if (o.parts.plates) o.parts.plates.visible = false; o.maxHp = 1; nodes.push({ x: o.x, y: o.y, z: o.z }); struck.add(o); hits++; }
      }
      for (const n of nodes) {
        let arcs = 0;
        for (const o of [...e.obstacles.activeList]) {
          if (arcs >= 2 || !o.active || struck.has(o) || o.kind === 'gate' || o.kind === 'anomaly') continue;
          if (Math.hypot(o.x - n.x, o.y - n.y, o.z - n.z) > 9) continue;
          e.fx.lightning(n.x, n.y, n.z, o.x, o.y, o.z, '#4ade80', 0.9, 0.2);
          struck.add(o);
          if (o.kind === 'boss') e.hitObstacle(o, 5, null, null); else e.hitObstacle(o, 5, n.x, n.y);
          arcs++;
        }
      }
      r.overload = 4; // Overload: chain lightning gains 2 jumps and full damage on every jump for 4 s
      e.fx.shockwave(p.x, p.y, 0, '#fde047', 0.4, 30, 0.5);
      e.fx.shockwave(p.x, p.y, 0, '#4ade80', 0.2, 24, 0.4);
      e.projectiles.clearEnemy();
      e.setHitstop(0.08);
      e.shake(0.5);
      e.audio.playExplosion('large');
      e.float(`${name} — ${hits} TARGET`, p.x, p.y + 2, 0, '#FDE047', 'lg');
      break;
    }
    case 'singularity': r.vortex = { x: p.x, y: p.y, z: -24, t: 3.5 }; e.float(name, p.x, p.y + 2, 0, '#A855F7', 'lg'); break;
    case 'orbitalJudgement': r.orbital = { t: 4 }; e.float(name, p.x, p.y + 2, 0, r.colors[2], 'lg'); e.shake(0.4); break;
    default: break;
  }
}

export function getSkillActiveTimer(e: GameEngine): { active: number; max: number } {
  const r = e.r;
  switch (e.shipDef.skill.id) {
    case 'overdriveBarrage': return { active: Math.max(0, r.overdrive), max: 5 };
    case 'phaseDash': return { active: Math.max(0, r.dashTime), max: 0.45 };
    case 'aegisDome': return { active: Math.max(0, r.dome), max: 5 };
    case 'solarFlare': return { active: Math.max(0, r.overheat), max: 5 };
    case 'absoluteZero': return { active: Math.max(0, r.skillActive), max: 5.5 };
    case 'supernova': return { active: Math.max(0, r.supernovaCharge), max: 0.6 };
    case 'ghostProtocol': return { active: Math.max(0, r.phaseTime), max: 4 };
    case 'empStorm': return { active: Math.max(0, r.overload), max: 4 };
    case 'singularity': return { active: Math.max(0, r.vortex?.t ?? 0), max: 3.5 };
    case 'orbitalJudgement': return { active: Math.max(0, r.orbital?.t ?? 0), max: 4 };
    default: return { active: 0, max: Math.max(0.01, e.shipDef.skill.duration) };
  }
}

export function updateSkillEffects(e: GameEngine, s: number): void {
  const r = e.r;
  const p = e.shipGroup.position;
  const skillId = e.shipDef.skill.id;
  const zeroOn = skillId === 'absoluteZero' && r.skillActive > 0;
  if (r.overdrive > 0) r.overdrive -= s;
  if (r.overheat > 0) r.overheat -= s;
  if (r.resonance > 0) r.resonance -= s;
  if (r.overload > 0) r.overload -= s;
  // Absolute Zero's timer is only run down while the field is on; the moment it crosses zero the field ends — once.
  // (It used to be tested as "skillActive is a small negative number", which is also true for a timer that never
  //  started: the Frost Nova then went off every single frame of the run, even before the skill was ever used.)
  let frostEnded = false;
  if (r.skillActive > 0) { r.skillActive -= s; frostEnded = r.skillActive <= 0; }
  // Absolute Zero (Frostbite): a frost field grinds everything near the ship (≈3 dps) while the skill lasts,
  // and when it ends the field collapses into a Frost Nova that hits everything within 11 units
  if (zeroOn) {
    r.frostTimer += s;
    if (r.frostTimer >= 0.25) {
      r.frostTimer -= 0.25;
      for (const o of [...e.obstacles.activeList]) {
        if (!o.active || o.kind === 'gate' || o.kind === 'anomaly') continue;
        if (Math.abs(o.z) < 12 && dist2(o.x, o.y, p.x, p.y) < 7 + o.radius * 0.5) {
          e.hitObstacle(o, 0.8, p.x, p.y);
          if (o.active) e.particles.emit({ x: o.x + rand(-0.4, 0.4) * o.radius, y: o.y + rand(-0.4, 0.4) * o.radius, z: o.z, count: 1, color: '#a5f3fc', color2: '#ffffff', speed: [0.5, 2], size: [0.1, 0.25], life: [0.25, 0.5], drift: 0.3 });
        }
      }
    }
  }
  if (frostEnded && skillId === 'absoluteZero') {
    e.audio.playExplosion('large');
    e.fx.shockwave(p.x, p.y, 0, '#a5f3fc', 0.5, 12, 0.55);
    e.fx.shockwave(p.x, p.y, 0, '#22d3ee', 0.3, 9, 0.4);
    e.particles.emit({ x: p.x, y: p.y, z: 0, count: 70, color: '#a5f3fc', color2: '#ffffff', speed: [8, 26], size: [0.15, 0.5], life: [0.4, 0.9], drag: 1.2, drift: 0.2 });
    for (const o of [...e.obstacles.activeList]) {
      if (!o.active || o.kind === 'gate' || o.kind === 'anomaly') continue;
      const zLimit = o.kind === 'boss' ? 40 : 14;
      if (Math.abs(o.z) < zLimit && dist2(o.x, o.y, p.x, p.y) < 11 + o.radius * 0.5) { if (o.kind === 'boss') e.hitObstacle(o, 14, null, null); else e.hitObstacle(o, 6, p.x, p.y); }
    }
    e.setHitstop(0.08);
    e.shake(0.6);
    e.float('FROST NOVA', p.x, p.y + 3, 0, '#A5F3FC', 'lg');
  }
  // Aegis dome (3D sphere matches the visual dome radius 5)
  if (r.dome > 0) {
    r.dome -= s;
    e.fx.setDome(p.x, p.y, 0, 5, r.colors[2], Math.min(0.5, r.dome * 2));
    for (const o of [...e.obstacles.activeList]) {
      if (o.kind === 'gate' || o.kind === 'anomaly' || o.kind === 'boss') continue;
      if (Math.hypot(o.x - p.x, o.y - p.y, o.z) < 5 + o.radius * 0.5) {
        if (o.radius < 1.0) { destroyObstacle(e, o, 'skill'); continue; }
        e.hitObstacle(o, 6 * s, o.x, o.y);
      }
    }
    if (Math.random() < 0.4) { const a = Math.random() * Math.PI * 2; e.particles.emit({ x: p.x + Math.cos(a) * 5, y: p.y + Math.sin(a) * 5, z: rand(-2, 2), count: 1, color: r.colors[2], speed: [0.2, 1], size: [0.1, 0.25], life: [0.2, 0.4], drift: 0 }); }
    if (r.dome <= 0) { e.fx.hideDome(); e.fx.shockwave(p.x, p.y, 0, r.colors[2], 1, 5, 0.3); }
  }
  // Solar flare wave: fragile hazards go up in flames; everything else the ring touches is set alight for 4 s
  // (its burn stacks with Corona Burn) and softened
  if (r.flare) {
    r.flare.prev = r.flare.r;
    r.flare.r += (r.flare.max / 0.8) * s;
    e.fx.shockwave(p.x, p.y, 0, '#fbbf24', r.flare.r, r.flare.r + 0.6, 0.05);
    e.fx.shockwave(p.x, p.y, 0, '#f59e0b', r.flare.r * 0.9, r.flare.r, 0.05);
    for (const o of [...e.obstacles.activeList]) {
      if (o.kind === 'gate' || o.kind === 'anomaly') continue;
      const d = dist2(o.x, o.y, p.x, p.y);
      if (d > r.flare.prev && d <= r.flare.r && Math.abs(o.z) < (o.kind === 'boss' ? 40 : 32)) {
        if (FRAGILE.includes(o.kind)) destroyObstacle(e, o, 'skill');
        else { o.burning = Math.max(o.burning, 4); if (o.kind === 'boss') e.hitObstacle(o, 3, null, null); else e.hitObstacle(o, 3, o.x, o.y); }
      }
    }
    if (r.flare.r >= r.flare.max) r.flare = null;
  }
  // Supernova charge → detonation. The charge is an implosion: everything within 24 units is dragged toward
  // the blast point first, so the detonation catches what would otherwise have drifted out of reach
  if (r.supernovaCharge > 0) {
    r.supernovaCharge -= s;
    for (const o of e.obstacles.activeList) {
      if (o.kind === 'gate' || o.kind === 'anomaly' || o.kind === 'boss') continue;
      const dx = p.x - o.x, dy = p.y - o.y, dz = -12 - o.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 24 && d > 0.5) { const pull = 9 * s * (1 - d / 26); o.x += (dx / d) * pull; o.y += (dy / d) * pull; o.z += (dz / d) * pull; }
    }
    for (let i = 0; i < 3; i++) { const a = Math.random() * Math.PI * 2; e.particles.emit({ x: p.x + Math.cos(a) * 5, y: p.y + Math.sin(a) * 5, z: rand(-1, 1), count: 1, color: '#d946ef', color2: '#ffffff', speed: [8, 12], dir: { x: -Math.cos(a), y: -Math.sin(a), z: 0 }, spread: 0.05, size: [0.15, 0.35], life: [0.25, 0.4], drag: 0.2, drift: 0 }); }
    if (r.supernovaCharge <= 0) {
      r.resonance = 5; // Supernova Resonance: discs bounce further & hit harder for 5 s
      e.audio.playExplosion('boss');
      e.fx.shockwave(p.x, p.y, 0, '#e879f9', 0.4, 34, 0.6);
      e.fx.shockwave(p.x, p.y, 0, '#ffffff', 0.2, 22, 0.4);
      e.particles.emit({ x: p.x, y: p.y, z: 0, count: 120, color: '#d946ef', color2: '#ffffff', speed: [10, 40], size: [0.2, 0.7], life: [0.4, 1], drag: 1.5, drift: 0.2 });
      for (const o of [...e.obstacles.activeList]) {
        if (o.kind === 'gate' || o.kind === 'anomaly') continue;
        if (dist2(o.x, o.y, p.x, p.y) < 34 + o.radius && o.z > -50) { if (o.kind === 'boss') e.hitObstacle(o, 15, null, null); else destroyObstacle(e, o, 'skill'); }
      }
      for (const c of e.projectiles.drainEnemyProjectiles()) e.spawnCoins(c.x, c.y, c.z, 1, 'bonus');
      e.setHitstop(0.12);
      e.shake(0.8);
      e.float('SUPERNOVA!', p.x, p.y + 3, 0, '#E879F9', 'lg');
      e.float('RESONANCE 5s', p.x, p.y + 1.2, 0, '#F0ABFC', 'sm');
    }
  }
  // Singularity vortex
  if (r.vortex) {
    const v = r.vortex;
    v.t -= s;
    e.fx.setVortex(v.x, v.y, v.z, 2.4, Math.min(1, (3.5 - v.t) * 2.5));
    for (const o of e.obstacles.activeList) {
      if (o.kind === 'gate' || o.kind === 'anomaly' || o.kind === 'boss') continue;
      const dx = v.x - o.x, dy = v.y - o.y, dz = v.z - o.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 30 && d > 0.1) { const sp = 16 * s * (1 - d / 32); o.x += (dx / d) * sp; o.y += (dy / d) * sp; o.z += (dz / d) * sp; }
    }
    for (const c of e.pickups.coins) if (c.active && Math.hypot(c.x - v.x, c.y - v.y) < 32) { c.magnet = false; const dx = v.x - c.x, dy = v.y - c.y, dz = v.z - c.z, l = Math.hypot(dx, dy, dz) || 1; c.vx = (dx / l) * 20; c.vy = (dy / l) * 20; c.vz = (dz / l) * 20; }
    // crushed at the core: anything held inside 3.5 units is ground down (8 dps); coins that reach the core are
    // compressed to double value (they come out as a large coin)
    for (const o of [...e.obstacles.activeList]) {
      if (o.kind === 'gate' || o.kind === 'anomaly' || o.kind === 'boss') continue;
      if (Math.hypot(o.x - v.x, o.y - v.y, o.z - v.z) < 3.5 + o.radius * 0.5) { e.hitObstacle(o, 8 * s, v.x, v.y); if (o.active && Math.random() < 0.3) e.particles.emit({ x: o.x, y: o.y, z: o.z, count: 1, color: '#e879f9', color2: '#ffffff', speed: [1, 4], size: [0.1, 0.25], life: [0.2, 0.4], drift: 0.2 }); }
    }
    for (const c of e.pickups.coins) {
      if (!c.active || c.big) continue;
      if (Math.hypot(c.x - v.x, c.y - v.y, c.z - v.z) < 3) { c.value *= 2; c.big = true; }
    }
    if (Math.random() < 0.8) { const a = Math.random() * Math.PI * 2; e.particles.emit({ x: v.x + Math.cos(a) * 4, y: v.y + Math.sin(a) * 4, z: v.z, count: 1, color: '#a855f7', color2: '#e879f9', speed: [6, 10], dir: { x: -Math.cos(a), y: -Math.sin(a), z: 0 }, spread: 0.05, size: [0.12, 0.3], life: [0.25, 0.45], drag: 0.5, drift: 0 }); }
    if (v.t <= 0) {
      e.audio.playExplosion('large');
      e.fx.shockwave(v.x, v.y, v.z, '#e879f9', 0.3, 9, 0.5);
      e.particles.emit({ x: v.x, y: v.y, z: v.z, count: 60, color: '#a855f7', color2: '#ffffff', speed: [6, 20], size: [0.2, 0.6], life: [0.4, 1], drift: 0.2 });
      for (const o of [...e.obstacles.activeList]) { if (o.kind === 'gate' || o.kind === 'anomaly' || o.kind === 'boss') continue; if (Math.hypot(o.x - v.x, o.y - v.y, o.z - v.z) < 7.5) destroyObstacle(e, o, 'skill'); }
      for (const c of e.pickups.coins) if (c.active && Math.hypot(c.x - v.x, c.y - v.y, c.z - v.z) < 12) { c.magnet = true; c.vx = 0; c.vy = 0; c.vz = 0; }
      // the collapse throws 6 prism shards outward; they home in on whatever is left
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        e.projectiles.add({ x: v.x, y: v.y, z: v.z, vx: Math.cos(a) * 14, vy: Math.sin(a) * 14, vz: -18, dmg: 2 * e.damageMult(), kind: 'wave', color: '#e879f9', size: [0.5, 0.5, 0.5], radius: 0.6, pierce: 1, homing: 9, life: 2.4 });
      }
      e.fx.hideVortex();
      e.setHitstop(0.08);
      e.shake(0.5);
      r.vortex = null;
    }
  }
  // Orbital Judgement pillars
  if (r.orbital) {
    r.orbital.t -= s;
    const prog = 1 - r.orbital.t / 4;
    const base = -18 + prog * 36;
    for (let i = 0; i < 3; i++) {
      const px = base + (i - 1) * 9;
      e.fx.beamGlow(px, -16, -12, px, 16, -12, r.colors[2], 0.9, 0.9);
      e.fx.beam(px, -16, -12, px, 16, -12, '#ffffff', 0.3, 1);
      e.fx.beam(px, -16, -31, px, 16, -31, r.colors[2], 0.95, 0.3);
      for (const o of [...e.obstacles.activeList]) {
        if (o.kind === 'gate' || o.kind === 'anomaly') continue;
        if (Math.abs(o.x - px) < 0.95 + o.radius * 0.5 && o.z > -40 && o.z < 4) { if (o.kind === 'boss') e.hitObstacle(o, 22 * s, null, null); else destroyObstacle(e, o, 'skill'); }
      }
      for (const eb of e.projectiles.enemy) if (eb.active && Math.abs(eb.x - px) < 1.0 && eb.z > -40 && eb.z < 4) { eb.active = false; e.spawnCoins(eb.x, eb.y, eb.z, 1, 'bonus'); }
    }
    if (r.orbital.t <= 0) { r.orbital = null; e.shake(0.3); }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Destruction & loot
// ─────────────────────────────────────────────────────────────────────────────
const EXPLOSION_COLOR: Record<string, [string, string]> = {
  rockL: ['#9a9086', '#3b3a37'], rockM: ['#9a9086', '#3b3a37'], rockS: ['#a89f93', '#4a4641'], crystal: ['#fbbf24', '#f59e0b'],
  magma: ['#ff6a00', '#f43f5e'], iron: ['#cbd5e1', '#64748b'], mine: ['#f43f5e', '#fbbf24'], satellite: ['#94a3b8', '#3b82f6'],
  comet: ['#7dd3fc', '#ffffff'], drone: ['#f43f5e', '#94a3b8'], boss: ['#f43f5e', '#fbbf24'],
};

export function destroyObstacle(e: GameEngine, o: Obstacle, cause: Cause, noLoot = false): void {
  if (!o.active) return;
  const r = e.r;
  const kind = o.kind;
  const x = o.x, y = o.y, z = o.z;
  const radius = o.radius || 1;
  if (o.burning > 0 && e.shipDef.passive.id === 'coronaBurn') r.burnKills++;
  if (r.phaseTime > 0) r.ghostKills++;
  if (kind === 'crystal') r.crystalKills++;
  if (cause === 'chain') { r.magmaChainCur++; if (r.magmaChainCur > r.magmaChainMax) r.magmaChainMax = r.magmaChainCur; }
  e.obstacles.release(o);
  if (kind === 'boss') { e.boss = null; bossDefeated(e, x, y, z, cause, o); return; }

  const [c1, c2] = EXPLOSION_COLOR[kind] ?? ['#ffffff', '#94a3b8'];
  const count = Math.round(clamp(radius * 14, 10, 60) * (e.settings.quality === 'low' ? 0.5 : 1));
  e.particles.emit({ x, y, z, count, color: c1, color2: c2, speed: [3, 10 + radius * 5], size: [0.15, 0.45 + radius * 0.15], life: [0.3, 0.9], drag: 1.2, drift: 0.8 });
  if (radius > 1.4) { e.fx.shockwave(x, y, z, c1, radius * 0.4, radius * 2.4, 0.4); e.audio.playExplosion(radius > 1.6 ? 'large' : 'medium'); e.shake(0.18); }
  else e.audio.playExplosion('small');
  if (kind === 'iron') for (let i = 0; i < 10; i++) e.particles.emit({ x, y, z, count: 1, color: '#e2e8f0', color2: '#fbbf24', speed: [8, 20], size: [0.1, 0.25], life: [0.2, 0.5], drag: 0.5, drift: 0.5 });
  if (kind === 'satellite' || kind === 'drone' || kind === 'mine') e.audio.playMetalHit();

  if (noLoot) return;
  const isEnemy = kind === 'drone';
  if (isEnemy) { r.enemies++; r.droneKills++; } else if (kind !== 'gate' && kind !== 'anomaly') r.kills++;
  if (o.score > 0) { e.addScore(o.score); e.float(`+${Math.round(o.score * r.comboMult * (r.buffs.has('doubleScore') ? 2 : 1))}`, x, y, z, '#ffffff', 'sm'); }
  e.addCombo();
  // loot
  let cat: 'base' | 'crystal' | 'boss' | 'bonus' = 'base';
  let amount = o.coins;
  if (kind === 'crystal') { amount = randInt(10, 20); cat = 'crystal'; e.float('GOLDEN GEODE!', x, y, z, '#FBBF24', 'lg'); }
  if (o.burning > 0 && e.shipDef.passive.id === 'coronaBurn') { e.addBonusCoins(1); }
  e.spawnCoins(x, y, z, amount, cat);
  // buff drops
  const luck = e.shipDef.passive.id === 'celestialLuck' ? 1.25 : 1;
  const dropChance = (kind === 'crystal' ? 0.18 : 0.07) * luck;
  if (Math.random() < dropChance) dropBuff(e, x + 1, y, z);
  if (Math.random() < 0.05 * luck) e.pickups.spawnBuff('coinCache', x, y, z);
  else if (r.hp < r.maxHp && Math.random() < 0.03 * luck) e.pickups.spawnBuff('repair', x, y, z);
  // passives & chain reactions
  if (e.shipDef.passive.id === 'staticRecharge') {
    r.rechargeKills++;
    if (r.rechargeKills >= 10) { r.rechargeKills -= 10; r.rechargeProcs++; r.skillCd = Math.max(0, r.skillCd - 1.5); e.float('STATIC RECHARGE −1.5s', x, y + 1.5, z, '#FDE047', 'sm'); }
  }
  if (e.shipDef.passive.id === 'chainResonance') {
    const splash = r.resonance > 0 ? 3 : 1.5; // doubled while Supernova Resonance lasts
    e.fx.shockwave(x, y, z, r.resonance > 0 ? '#f0abfc' : '#d946ef', 0.2, 4.5, 0.3);
    for (const o2 of [...e.obstacles.activeList]) { if (o2.kind !== 'gate' && o2.kind !== 'anomaly' && o2.kind !== 'boss' && dist2(o2.x, o2.y, x, y) < 4.5 && Math.abs(o2.z - z) < 4.5) e.hitObstacle(o2, splash, o2.x, o2.y); }
  }
  // Corona Spread (Solaris): a burning target takes its neighbours down with it — they catch fire too
  if (o.burning > 0 && e.shipDef.passive.id === 'coronaBurn') {
    for (const o2 of e.obstacles.activeList) {
      if (o2 === o || o2.kind === 'gate' || o2.kind === 'anomaly' || o2.kind === 'boss' || o2.burning > 0) continue;
      if (dist2(o2.x, o2.y, x, y) < 3.2 && Math.abs(o2.z - z) < 3.2) {
        o2.burning = Math.max(o2.burning, 2.5);
        e.fx.lightning(x, y, z, o2.x, o2.y, o2.z, '#f59e0b', 0.5, 0.15);
      }
    }
  }
  // Shatter (Frostbite): targets destroyed while Absolute Zero is active burst into 2 homing frost shards
  if (e.shipDef.skill.id === 'absoluteZero' && r.skillActive > 0 && r.frostBudget > 0 && kind !== 'gate' && kind !== 'anomaly') {
    r.frostBudget--;
    for (const side of [-1, 1]) {
      e.projectiles.add({ x, y, z, vx: side * 9, vy: rand(-3, 3), vz: -60, dmg: 1.2 * e.damageMult(), kind: 'shard', color: '#a5f3fc', size: [0.3, 0.3, 1.0], radius: 0.32, homing: 10, life: 1.6 });
    }
    e.particles.emit({ x, y, z, count: 8, color: '#a5f3fc', color2: '#ffffff', speed: [3, 9], size: [0.1, 0.25], life: [0.2, 0.45], drift: 0.2 });
  }
  if (kind === 'rockL' && cause !== 'skill') {
    const n = randInt(2, 3);
    for (let i = 0; i < n; i++) {
      const s = e.spawnObstacle('rockS', x + rand(-0.6, 0.6), y + rand(-0.5, 0.5), z + rand(-0.4, 0.4), { vz: rand(8, 16), vx: rand(-5, 5), vy: rand(-4, 4) });
      s.hp = 1;
    }
  }
  if (kind === 'magma') {
    e.fx.shockwave(x, y, z, '#ff6a00', 0.3, 5.5, 0.4);
    e.particles.emit({ x, y, z, count: 40, color: '#ff6a00', color2: '#fbbf24', speed: [6, 22], size: [0.2, 0.6], life: [0.3, 0.9], drift: 0.5 });
    e.audio.playExplosion('large');
    e.setHitstop(0.05);
    e.shake(0.3);
    const top = r.magmaChainCur === 0;
    if (top) r.magmaChainCur = 1;
    areaDamage(e, x, y, z, 5, 2.5, 'chain');
    if (r.magmaChainCur > r.magmaChainMax) r.magmaChainMax = r.magmaChainCur;
    if (top) r.magmaChainCur = 0;
    if (e.mode === 'playing' && Math.abs(z) < 5 && dist2(x, y, e.shipGroup.position.x, e.shipGroup.position.y) < 5 + shipRadius(e)) damagePlayer(e, 1, 'magma');
  }
  if (kind === 'mine') {
    for (const o2 of [...e.obstacles.activeList]) { if (o2.kind !== 'gate' && o2.kind !== 'anomaly' && o2.kind !== 'boss' && dist2(o2.x, o2.y, x, y) < 3.6 && Math.abs(o2.z - z) < 3.6) e.hitObstacle(o2, 1.5, o2.x, o2.y); }
    if (e.mode === 'playing' && Math.abs(z) < 3.5 && dist2(x, y, e.shipGroup.position.x, e.shipGroup.position.y) < 3.5 + shipRadius(e)) damagePlayer(e, 1, 'mine');
  }
}

function bossDefeated(e: GameEngine, x: number, y: number, z: number, _cause: Cause, o: Obstacle): void {
  const r = e.r;
  const def = BOSS_DEFS[o.variant] ?? BOSS_DEFS[0];
  const tier = o.tier;
  for (let i = 0; i < 5; i++) {
    e.particles.emit({ x: x + rand(-4, 4), y: y + rand(-2, 2), z: z + rand(-1, 1), count: 50, color: '#f43f5e', color2: '#fbbf24', speed: [6, 26], size: [0.3, 1], life: [0.5, 1.5], drag: 1, drift: 0.3 });
  }
  e.fx.shockwave(x, y, z, '#fbbf24', 1, 26, 0.8);
  e.audio.playExplosion('boss');
  e.audio.playVictory();
  e.setHitstop(0.25);
  e.shake(1);
  e.callbacks?.onFlash('boss');
  r.bossKills++;
  r.bossTiersKilled.push(tier);
  r.bossVariantsKilled.push(def.id);
  if (!o.bossDamageTaken) r.bossFlawless++;
  // this MK has never been beaten before → its Katalog page opens (written to the profile when the run is finalised)
  if ((saveStore.get().stats.bossTierKills[def.id]?.[tier - 1] ?? 0) === 0) e.callbacks?.onToast(`Data Katalog terbuka: ${def.name} ${romanTier(tier)}.`, 'info');
  const [coinLo, coinHi] = coinsFor(o.variant, tier);
  const coins = randInt(coinLo, coinHi);
  e.spawnCoins(x, y, z + 10, coins, 'boss');
  const score = Math.round(o.score);
  e.addScore(score);
  e.addCombo();
  dropBuff(e, x - 3, y + 2, z + 10, chooseRareBuff(e));
  const label = `${romanTier(tier)} ${def.name}`.toUpperCase();
  e.float(`${label} HANCUR +${coins} KOIN`, x, y + 3, z, '#FBBF24', 'lg');
  e.callbacks?.onToast(`${def.name} ${romanTier(tier)} ditaklukkan! +${coins} koin, +${score} skor & buff langka.`, 'ok');
}
