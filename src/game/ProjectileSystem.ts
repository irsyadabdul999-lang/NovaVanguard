import * as THREE from 'three';

export type BulletKind = 'pulse' | 'needle' | 'plasma' | 'shard' | 'disc' | 'missile' | 'rail' | 'wave' | 'big' | 'drone';

export class Bullet {
  active = false;
  x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0;
  life = 0; dmg = 0; radius = 0.3;
  pierce = 0;          // remaining targets to pass through (-1 = infinite)
  kind: BulletKind = 'pulse';
  sx = 1; sy = 1; sz = 1;
  color = new THREE.Color('#ffffff');
  homing = 0;          // turn strength (rad/s)
  ricochet = 0;        // remaining bounces
  aoe = 0;             // explosion radius
  split = false;       // cryo shard splits on hit
  spin = 0;
  trail = 0;           // smoke trail accumulator
  hitIds: number[] = [];
}

export class EnemyBullet {
  active = false;
  x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0;
  radius = 0.35; life = 0; dmg = 1; id = 0;
}

export interface BulletSpawn {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz: number;
  dmg: number; kind: BulletKind;
  color: THREE.ColorRepresentation;
  size?: [number, number, number];
  radius?: number;
  pierce?: number;
  life?: number;
  homing?: number;
  ricochet?: number;
  aoe?: number;
  split?: boolean;
}

const SCRATCH = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const Z_AXIS = new THREE.Vector3(0, 0, -1);
const DIR = new THREE.Vector3();
const AXIS = new THREE.Vector3();

/** Instanced, pooled projectiles for the player (any weapon) and enemies. */
export class ProjectileSystem {
  readonly playerMesh: THREE.InstancedMesh;
  readonly enemyMesh: THREE.InstancedMesh;
  readonly bullets: Bullet[] = [];
  readonly enemy: EnemyBullet[] = [];
  private playerCap: number;
  private enemyCap = 140;
  private nextId = 1;
  private time = 0;

  constructor(playerCap = 320) {
    this.playerCap = playerCap;
    const pGeo = new THREE.SphereGeometry(0.5, 8, 6);
    const pMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    this.playerMesh = new THREE.InstancedMesh(pGeo, pMat, playerCap);
    this.playerMesh.frustumCulled = false;
    this.playerMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < playerCap; i++) {
      this.bullets.push(new Bullet());
      this.playerMesh.setColorAt(i, new THREE.Color('#ffffff'));
    }
    this.playerMesh.count = 0;
    const eGeo = new THREE.SphereGeometry(0.35, 10, 8);
    const eMat = new THREE.MeshBasicMaterial({ color: '#ff6a3d', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    this.enemyMesh = new THREE.InstancedMesh(eGeo, eMat, this.enemyCap);
    this.enemyMesh.frustumCulled = false;
    this.enemyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < this.enemyCap; i++) this.enemy.push(new EnemyBullet());
    this.enemyMesh.count = 0;
  }

  add(s: BulletSpawn): Bullet | null {
    let b: Bullet | undefined;
    for (const c of this.bullets) if (!c.active) { b = c; break; }
    if (!b) return null;
    b.active = true;
    b.x = s.x; b.y = s.y; b.z = s.z;
    b.vx = s.vx ?? 0; b.vy = s.vy ?? 0; b.vz = s.vz ?? -70;
    b.dmg = s.dmg; b.kind = s.kind;
    b.color.set(s.color);
    const sz = s.size ?? [0.35, 0.35, 1.6];
    b.sx = sz[0]; b.sy = sz[1]; b.sz = sz[2];
    b.radius = s.radius ?? Math.max(sz[0], sz[1]) * 0.9;
    b.pierce = s.pierce ?? 0;
    b.life = s.life ?? 3.2;
    b.homing = s.homing ?? 0;
    b.ricochet = s.ricochet ?? 0;
    b.aoe = s.aoe ?? 0;
    b.split = s.split ?? false;
    b.spin = 0; b.trail = 0;
    b.hitIds.length = 0;
    return b;
  }

  spawnEnemy(x: number, y: number, z: number, vx: number, vy: number, vz: number, radius = 0.35, dmg = 1): void {
    const e = this.enemy.find((c) => !c.active);
    if (!e) return;
    e.active = true; e.x = x; e.y = y; e.z = z; e.vx = vx; e.vy = vy; e.vz = vz; e.radius = radius; e.life = 9; e.dmg = dmg;
    e.id = this.nextId++;
  }

  /** Convert an enemy projectile to coins: returns positions for the caller to spawn coins */
  drainEnemyProjectiles(): { x: number; y: number; z: number }[] {
    const out: { x: number; y: number; z: number }[] = [];
    for (const e of this.enemy) if (e.active) { out.push({ x: e.x, y: e.y, z: e.z }); e.active = false; }
    return out;
  }

  clearEnemy(): void {
    for (const e of this.enemy) e.active = false;
  }

  clear(): void {
    for (const b of this.bullets) b.active = false;
    this.clearEnemy();
    this.playerMesh.count = 0;
    this.enemyMesh.count = 0;
  }

  /** `targetFinder` resolves the point a homing projectile steers to (an obstacle's centre, or a boss's live weak point) */
  update(dt: number, _worldSpeed: number, targetFinder: (x: number, y: number, z: number, maxDist: number) => { x: number; y: number; z: number } | null, enemyTimeScale: number): void {
    this.time += dt;
    let n = 0;
    for (const b of this.bullets) {
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0 || b.z < -120 || Math.abs(b.x) > 60 || Math.abs(b.y) > 40) { b.active = false; continue; }
      if (b.homing > 0) {
        const t = targetFinder(b.x, b.y, b.z, 40);
        if (t) {
          DIR.set(t.x - b.x, t.y - b.y, t.z - b.z);
          const sp = Math.hypot(b.vx, b.vy, b.vz);
          if (DIR.lengthSq() > 1e-6 && sp > 1e-4) {
            DIR.normalize();
            Q.setFromUnitVectors(Z_AXIS, DIR);
            // steer current velocity toward target by limited angle
            P.set(b.vx / sp, b.vy / sp, b.vz / sp);
            const angle = P.angleTo(DIR);
            const maxTurn = b.homing * dt;
            if (angle > maxTurn) {
              AXIS.crossVectors(P, DIR);
              if (AXIS.lengthSq() <= 1e-6) {
                AXIS.set(Math.abs(P.y) < 0.9 ? 0 : 1, Math.abs(P.y) < 0.9 ? 1 : 0, 0).cross(P);
              }
              AXIS.normalize();
              P.applyAxisAngle(AXIS, maxTurn);
            } else P.copy(DIR);
            b.vx = P.x * sp; b.vy = P.y * sp; b.vz = P.z * sp;
          }
        }
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.kind === 'disc') b.spin += dt * 12;
      // write instance
      P.set(b.x, b.y, b.z);
      S.set(b.sx, b.sy, b.sz);
      if (b.kind === 'disc') { Q.setFromAxisAngle(Z_AXIS, b.spin); }
      else Q.identity();
      SCRATCH.compose(P, Q, S);
      this.playerMesh.setMatrixAt(n, SCRATCH);
      this.playerMesh.setColorAt(n, b.color);
      n++;
      if (n >= this.playerCap) break;
    }
    this.playerMesh.count = n;
    this.playerMesh.instanceMatrix.needsUpdate = true;
    if (this.playerMesh.instanceColor) this.playerMesh.instanceColor.needsUpdate = true;

    let m = 0;
    const ets = enemyTimeScale;
    for (const e of this.enemy) {
      if (!e.active) continue;
      e.life -= dt;
      if (e.life <= 0 || e.z > 10 || Math.abs(e.x) > 50 || Math.abs(e.y) > 40) { e.active = false; continue; }
      e.x += e.vx * ets * dt; e.y += e.vy * ets * dt; e.z += e.vz * ets * dt;
      P.set(e.x, e.y, e.z); Q.identity(); S.setScalar(e.radius / 0.35);
      SCRATCH.compose(P, Q, S);
      this.enemyMesh.setMatrixAt(m, SCRATCH);
      m++;
    }
    this.enemyMesh.count = m;
    this.enemyMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.playerMesh.geometry.dispose();
    (this.playerMesh.material as THREE.Material).dispose();
    this.playerMesh.dispose();
    this.enemyMesh.geometry.dispose();
    (this.enemyMesh.material as THREE.Material).dispose();
    this.enemyMesh.dispose();
  }
}
