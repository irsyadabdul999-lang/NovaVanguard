import * as THREE from 'three';
import type { BuffId } from '../types';
import { getBuff } from '../data/buffs';
import { makeCoinTexture, makeParticleSprite } from './TextureGenerator';

export type CoinCategory = 'base' | 'crystal' | 'boss' | 'bonus';
export interface Coin { active: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; value: number; life: number; spin: number; magnet: boolean; big: boolean; category: CoinCategory }
export interface Pickup { active: boolean; id: BuffId; x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; magnet: boolean; group: THREE.Group; holder: THREE.Group; ring: THREE.Mesh }

type CoreBuilder = () => THREE.Object3D;
const CORE_BUILDERS: Record<BuffId, CoreBuilder> = {
  weaponLevel: () => { const g = new THREE.Group(); for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.4, 4)); m.rotation.x = -Math.PI / 2; m.position.z = i * 0.3 - 0.15; g.add(m); } return g; },
  hullUp: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.18))); g.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.55, 0.18))); return g; },
  magnet: () => new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.1, 8, 20, Math.PI * 1.5)),
  bounty: () => new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.1, 12)),
  wingman: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8))); const w = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 0.16)); g.add(w); return g; },
  cooling: () => { const g = new THREE.Group(); for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.08)); m.rotation.z = i * Math.PI / 3; g.add(m); } return g; },
  rapidFire: () => { const g = new THREE.Group(); for (let i = -1; i <= 1; i++) { const m = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.6, 6)); m.rotation.x = -Math.PI / 2; m.position.x = i * 0.22; g.add(m); } return g; },
  hyperBeam: () => new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 8)),
  doubleScore: () => { const g = new THREE.Group(); const a = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.1)); const b = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.1)); b.position.x = 0.2; b.position.y = 0.2; a.position.x = -0.2; a.position.y = -0.2; g.add(a, b); return g; },
  chronoSlow: () => new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.07, 8, 24)),
  megaMagnet: () => new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.14, 8, 20, Math.PI * 1.5)),
  ramShield: () => { const s = new THREE.Shape(); s.moveTo(0, 0.4); s.lineTo(0.32, 0.2); s.lineTo(0.28, -0.2); s.lineTo(0, -0.4); s.lineTo(-0.28, -0.2); s.lineTo(-0.32, 0.2); s.closePath(); return new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: false })); },
  aegisBubble: () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1)),
  comboFury: () => { const g = new THREE.Group(); const c = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.6, 8)); const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.4, 8)); c2.position.set(0.14, -0.1, 0); g.add(c, c2); return g; },
  reflective: () => new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.04)),
  overcharge: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10))); g.add(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 6, 24))); return g; },
  lastStand: () => new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0)),
  goldenAura: () => { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 === 0 ? 0.42 : 0.18; const a = (i / 10) * Math.PI * 2 - Math.PI / 2; if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r); } s.closePath(); return new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: false })); },
  repair: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.18))); g.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.55, 0.18))); return g; },
  coinCache: () => new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.36)),
};

export class PickupSystem {
  readonly coinMesh: THREE.InstancedMesh;
  readonly coins: Coin[] = [];
  readonly pickups: Pickup[] = [];
  private coinCap: number;
  private pickupCap = 16;
  private cores: Record<BuffId, THREE.Object3D>;
  private mats = new Map<string, { core: THREE.MeshStandardMaterial; glow: THREE.SpriteMaterial }>();
  private geos: THREE.BufferGeometry[] = [];
  private ringGeo: THREE.BufferGeometry;
  private time = 0;

  constructor(scene: THREE.Scene, coinCap = 260) {
    this.coinCap = coinCap;
    const cGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.07, 10);
    cGeo.rotateX(Math.PI / 2);
    this.geos.push(cGeo);
    const cMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', map: makeCoinTexture(), metalness: 0.85, roughness: 0.22, emissive: '#b45309', emissiveIntensity: 0.45 });
    this.coinMesh = new THREE.InstancedMesh(cGeo, cMat, coinCap);
    this.coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coinMesh.frustumCulled = false;
    this.coinMesh.count = 0;
    scene.add(this.coinMesh);
    for (let i = 0; i < coinCap; i++) this.coins.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, value: 1, life: 0, spin: 0, magnet: false, big: false, category: 'base' });

    // shared core objects (one per buff id)
    this.cores = {} as Record<BuffId, THREE.Object3D>;
    const categories = new Set<string>();
    for (const id of Object.keys(CORE_BUILDERS) as BuffId[]) {
      const def = getBuff(id);
      categories.add(def.category);
    }
    const sprite = makeParticleSprite();
    for (const cat of categories) {
      const color = cat === 'permanent' ? '#10B981' : cat === 'temporary' ? '#38BDF8' : cat === 'situational' ? '#A855F7' : '#FBBF24';
      this.mats.set(cat, {
        core: new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2, metalness: 0.3, roughness: 0.3 }),
        glow: new THREE.SpriteMaterial({ map: sprite, color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      });
    }
    this.ringGeo = new THREE.TorusGeometry(0.55, 0.04, 8, 32);
    const ringGeo = this.ringGeo;
    this.geos.push(ringGeo);
    for (let _i = 0; _i < this.pickupCap; _i++) {
      const group = new THREE.Group();
      const holder = new THREE.Group();
      group.add(holder);
      const ring = new THREE.Mesh(ringGeo, this.mats.get('temporary')!.core);
      group.add(ring);
      const glow = new THREE.Sprite(this.mats.get('temporary')!.glow);
      glow.scale.setScalar(2.6);
      group.add(glow);
      group.visible = false;
      scene.add(group);
      this.pickups.push({ active: false, id: 'weaponLevel', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, magnet: false, group, holder, ring });
    }
  }

  private coreFor(id: BuffId): THREE.Object3D {
    if (!this.cores[id]) this.cores[id] = CORE_BUILDERS[id]();
    return this.cores[id];
  }

  spawnCoin(x: number, y: number, z: number, value: number, big = false, category: CoinCategory = 'base'): void {
    const c = this.coins.find((k) => !k.active);
    if (!c) return;
    const a = Math.random() * Math.PI * 2;
    const sp = big ? 3 : 5;
    c.active = true; c.x = x; c.y = y; c.z = z;
    c.vx = Math.cos(a) * sp; c.vy = Math.sin(a) * sp; c.vz = -2 + Math.random() * 4;
    c.value = value; c.life = big ? 16 : 12; c.spin = Math.random() * 6; c.magnet = false; c.big = big; c.category = category;
  }

  spawnBurst(x: number, y: number, z: number, count: number, perCoin = 1): void {
    for (let i = 0; i < count; i++) this.spawnCoin(x + (Math.random() - 0.5) * 2, y + (Math.random() - 0.5) * 2, z + (Math.random() - 0.5) * 2, perCoin, perCoin >= 5);
  }

  spawnBuff(id: BuffId, x: number, y: number, z: number): void {
    const p = this.pickups.find((k) => !k.active);
    if (!p) return;
    const def = getBuff(id);
    p.active = true; p.id = id;
    p.x = x; p.y = y; p.z = z; p.vx = 0; p.vy = 0; p.vz = 0; p.life = 11; p.magnet = false;
    p.holder.clear();
    p.holder.add(this.coreFor(id).clone());
    const m = this.mats.get(def.category)!;
    p.ring.material = m.core;
    p.group.children.forEach((ch) => { if (ch instanceof THREE.Sprite) ch.material = m.glow; });
    p.group.visible = true;
    p.group.position.set(x, y, z);
  }

  /** Standalone copy of one buff pickup (core + ring + glow) for the Codex gallery / thumbnails — the
   *  same parts spawnBuff() assembles. Shares factory-owned geometry & materials; caller owns the group. */
  buildPreview(id: BuffId): THREE.Group {
    const m = this.mats.get(getBuff(id).category)!;
    const group = new THREE.Group();
    const holder = new THREE.Group();
    holder.add(this.coreFor(id).clone());
    group.add(holder, new THREE.Mesh(this.ringGeo, m.core));
    const glow = new THREE.Sprite(m.glow);
    glow.scale.setScalar(2.6);
    group.add(glow);
    return group;
  }

  releasePickup(p: Pickup): void {
    p.active = false;
    p.group.visible = false;
  }

  clear(): void {
    for (const c of this.coins) c.active = false;
    for (const p of this.pickups) this.releasePickup(p);
    this.coinMesh.count = 0;
  }

  update(dt: number, worldSpeed: number): void {
    this.time += dt;
    let n = 0;
    for (const c of this.coins) {
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0 || c.z > 12) { c.active = false; continue; }
      if (!c.magnet) {
        const d = Math.exp(-3 * dt); // scatter velocity decays, then the coin flows with the world
        c.vx *= d; c.vy *= d; c.vz *= d;
      }
      c.x += c.vx * dt; c.y += c.vy * dt;
      c.z += c.magnet ? c.vz * dt : c.vz * dt + worldSpeed * 0.9 * dt;
      c.spin += dt * 6;
      P.set(c.x, c.y, c.z);
      Q.setFromAxisAngle(Y_AXIS, c.spin);
      S.setScalar(c.big ? 1.6 : 1);
      M.compose(P, Q, S);
      this.coinMesh.setMatrixAt(n++, M);
      if (n >= this.coinCap) break;
    }
    this.coinMesh.count = n;
    this.coinMesh.instanceMatrix.needsUpdate = true;

    for (const p of this.pickups) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0 || p.z > 12) { this.releasePickup(p); continue; }
      if (!p.magnet) p.z += worldSpeed * 0.8 * dt; // buffs linger a little longer so they are easier to grab
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.group.position.set(p.x, p.y + Math.sin(this.time * 3 + p.x) * 0.15, p.z);
      p.holder.rotation.y += dt * 2.2;
      p.ring.rotation.x = this.time * 1.8;
      p.ring.rotation.y = this.time * 1.2;
      // blink when about to expire
      p.group.visible = p.life > 3 || Math.sin(this.time * 14) > -0.2;
    }
  }

  dispose(): void {
    this.geos.forEach((g) => g.dispose());
    (this.coinMesh.material as THREE.Material).dispose();
    this.coinMesh.dispose();
    for (const [, m] of this.mats) { m.core.dispose(); m.glow.dispose(); }
    for (const id of Object.keys(this.cores) as BuffId[]) this.cores[id].traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); } });
    this.pickups.forEach((p) => p.group.parent?.remove(p.group));
  }
}

const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), M = new THREE.Matrix4();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
