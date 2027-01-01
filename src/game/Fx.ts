import * as THREE from 'three';
import { makeHexGridTexture, makeParticleSprite, makeRingGradientTexture } from './TextureGenerator';

interface Ring { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; max: number; r0: number; r1: number }
interface Bolt { line: THREE.LineSegments; mat: THREE.LineBasicMaterial; life: number; segs: number }
interface Beam { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }

const MAX_RINGS = 10; // concurrently animating shockwave rings
const MAX_WARNS = 6;  // concurrently drawn warning lines

/**
 * Pooled visual effects: shockwave rings, transient beams/laser pillars, warning lines,
 * chain-lightning bolts, Aegis dome, singularity vortex and dash afterimages.
 * All methods are allocation-free in the hot path (vectors/colours are reused).
 */
export class Fx {
  readonly group = new THREE.Group();
  private rings: Ring[] = [];
  private beams: Beam[] = [];
  private warns: Beam[] = [];
  private bolts: Bolt[] = [];
  private ghosts: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number }[] = [];
  readonly dome: THREE.Mesh;
  private domeMat: THREE.MeshBasicMaterial;
  readonly vortex: THREE.Group;
  private vortexRings: THREE.Mesh[] = [];
  private vortexCore: THREE.Mesh;
  private time = 0;
  private va = new THREE.Vector3();
  private vb = new THREE.Vector3();
  private vq = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  /** 0..1 multiplier on every additive effect (Settings → Intensitas Efek) */
  private intensity = 1;
  private warnCount = 0;

  constructor() {
    const ringGeo = new THREE.RingGeometry(0.62, 1, 56);
    const ringTex = makeRingGradientTexture();
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: ringTex, color: '#ffffff', transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, mat, life: 0, max: 1, r0: 0, r1: 1 });
    }
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const mesh = new THREE.Mesh(beamGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.beams.push({ mesh, mat });
    }
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const mesh = new THREE.Mesh(boxGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.warns.push({ mesh, mat });
    }
    for (let i = 0; i < 8; i++) {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(2 * 9 * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.LineBasicMaterial({ color: '#fde047', transparent: true, opacity: 1, blending: THREE.AdditiveBlending, fog: false });
      const line = new THREE.LineSegments(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      this.group.add(line);
      this.bolts.push({ line, mat, life: 0, segs: 9 });
    }
    const ghostGeo = new THREE.SphereGeometry(1, 12, 8);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(ghostGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.ghosts.push({ mesh, mat, life: 0 });
    }

    this.domeMat = new THREE.MeshBasicMaterial({ map: makeHexGridTexture('#38bdf8'), color: '#7dd3fc', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.dome = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), this.domeMat);
    this.dome.visible = false;
    this.group.add(this.dome);

    this.vortex = new THREE.Group();
    this.vortexCore = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), new THREE.MeshBasicMaterial({ color: '#000000' }));
    this.vortex.add(this.vortexCore);
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.8 + i * 0.35, 0.04, 6, 48), new THREE.MeshBasicMaterial({ color: i === 0 ? '#e879f9' : i === 1 ? '#a855f7' : '#6d28d9', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.vortexRings.push(r);
      this.vortex.add(r);
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeParticleSprite(), color: '#a855f7', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(3);
    this.vortex.add(glow);
    this.vortex.visible = false;
    this.group.add(this.vortex);
  }

  /** must be called once per frame before drawing transient beams / warnings */
  beginFrame(): void {
    for (const b of this.beams) b.mesh.visible = false;
    for (const w of this.warns) w.mesh.visible = false;
    this.warnCount = 0;
  }

  /** live effects intensity: 1 = Normal, ~0.6 = Lembut, ~0.35 = Mati */
  setIntensity(v: number): void {
    this.intensity = Math.max(0, Math.min(1, v));
  }

  private get fxScale(): number {
    return this.intensity;
  }

  /** free ring, or the oldest one when the pool is busy (recycle) — never more than MAX_RINGS animate at once */
  private takeRing(): Ring | null {
    let free = this.rings.find((k) => !k.mesh.visible);
    if (free) return free;
    let visible = 0;
    for (const k of this.rings) if (k.mesh.visible) visible++;
    if (visible < MAX_RINGS) {
      let oldest = this.rings[0];
      for (const k of this.rings) if (k.life / k.max < oldest.life / oldest.max) oldest = k;
      return oldest;
    }
    return null;
  }

  private place(mesh: THREE.Mesh, ax: number, ay: number, az: number, bx: number, by: number, bz: number, radius: number): void {
    this.va.set(ax, ay, az);
    this.vb.set(bx, by, bz);
    const len = this.va.distanceTo(this.vb) || 0.001;
    this.vb.sub(this.va).normalize();
    mesh.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    this.vq.setFromUnitVectors(this.up, this.vb);
    mesh.quaternion.copy(this.vq);
    mesh.scale.set(radius, len, radius);
    mesh.visible = true;
  }

  private take(list: Beam[]): Beam | null {
    for (const b of list) if (!b.mesh.visible) return b;
    return null;
  }

  shockwave(x: number, y: number, z: number, color: THREE.ColorRepresentation, r0: number, r1: number, life = 0.5): void {
    const r = this.takeRing();
    if (!r) return;
    r.mesh.position.set(x, y, z);
    r.mesh.rotation.set(0, 0, Math.random() * Math.PI);
    r.mesh.scale.setScalar(r0);
    r.r0 = r0; r.r1 = r1; r.life = life; r.max = life;
    r.mat.color.set(color);
    r.mat.opacity = 1;
    r.mesh.visible = true;
  }

  /** vertical (XY plane) ring facing the camera — used for blast radius cues */
  shockwaveFacing(x: number, y: number, z: number, color: THREE.ColorRepresentation, r0: number, r1: number, life = 0.5): void {
    const r = this.takeRing();
    if (!r) return;
    r.mesh.position.set(x, y, z);
    r.mesh.rotation.set(0, 0, 0);
    r.mesh.scale.setScalar(r0);
    r.r0 = r0; r.r1 = r1; r.life = life; r.max = life;
    r.mat.color.set(color);
    r.mat.opacity = 1;
    r.mesh.visible = true;
  }

  /** transient beam (one frame). Call every frame while active. */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: THREE.ColorRepresentation, radius: number, opacity = 0.9): void {
    const b = this.take(this.beams);
    if (!b) return;
    this.place(b.mesh, ax, ay, az, bx, by, bz, radius);
    b.mat.color.set(color);
    b.mat.opacity = opacity * this.fxScale;
  }

  /** core + halo beam (two cylinders) for a stronger look */
  beamGlow(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: THREE.ColorRepresentation, radius: number, opacity = 0.9): void {
    this.beam(ax, ay, az, bx, by, bz, '#ffffff', radius * 0.45, Math.min(1, opacity + 0.1));
    this.beam(ax, ay, az, bx, by, bz, color, radius * 1.6, opacity * 0.35);
    this.beam(ax, ay, az, bx, by, bz, color, radius, opacity);
  }

  /** telegraph line: pulsing thin bar, progress 0..1 (fills the danger area) */
  warn(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: THREE.ColorRepresentation, progress: number, width = 0.08): void {
    if (this.warnCount >= MAX_WARNS) return; // cap: the most important lines are drawn first (hazards near the player)
    const w = this.take(this.warns);
    if (!w) return;
    this.warnCount++;
    this.place(w.mesh, ax, ay, az, bx, by, bz, width);
    w.mat.color.set(color);
    w.mat.opacity = (0.35 + 0.45 * Math.abs(Math.sin(this.time * 18)) * (0.5 + progress * 0.5)) * Math.max(0.4, this.fxScale); // warnings stay readable even on Lembut
  }

  lightning(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: THREE.ColorRepresentation, jag = 0.5, life = 0.14): void {
    const b = this.bolts.find((k) => !k.line.visible);
    if (!b) return;
    const arr = (b.line.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const n = b.segs;
    let px = ax, py = ay, pz = az;
    for (let i = 0; i < n; i++) {
      const t1 = (i + 1) / n;
      const nx = i === n - 1 ? bx : ax + (bx - ax) * t1 + (Math.random() - 0.5) * jag;
      const ny = i === n - 1 ? by : ay + (by - ay) * t1 + (Math.random() - 0.5) * jag;
      const nz = i === n - 1 ? bz : az + (bz - az) * t1 + (Math.random() - 0.5) * jag * 0.3;
      arr[i * 6] = px; arr[i * 6 + 1] = py; arr[i * 6 + 2] = pz;
      arr[i * 6 + 3] = nx; arr[i * 6 + 4] = ny; arr[i * 6 + 5] = nz;
      px = nx; py = ny; pz = nz;
    }
    (b.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    b.mat.color.set(color);
    b.mat.opacity = this.fxScale;
    b.life = life;
    b.line.visible = true;
  }

  ghost(x: number, y: number, z: number, color: THREE.ColorRepresentation, sx: number, sy: number, sz: number, life = 0.35): void {
    const g = this.ghosts.find((k) => !k.mesh.visible);
    if (!g) return;
    g.mesh.position.set(x, y, z);
    g.mesh.scale.set(sx, sy, sz);
    g.mat.color.set(color);
    g.mat.opacity = 0.6 * this.fxScale;
    g.life = life;
    g.mesh.visible = true;
  }

  setDome(x: number, y: number, z: number, radius: number, color: THREE.ColorRepresentation, opacity: number): void {
    this.dome.position.set(x, y, z);
    this.dome.scale.setScalar(radius);
    this.domeMat.color.set(color);
    this.domeMat.opacity = opacity * Math.max(0.5, this.fxScale);
    this.dome.rotation.y += 0.02;
    this.dome.visible = opacity > 0.001;
  }

  hideDome(): void {
    this.dome.visible = false;
  }

  setVortex(x: number, y: number, z: number, radius: number, intensity: number): void {
    this.vortex.position.set(x, y, z);
    this.vortex.visible = intensity > 0.001;
    this.vortexCore.scale.setScalar(radius * 0.5 * intensity);
    this.vortexRings.forEach((r, i) => { r.scale.setScalar(radius * (0.9 + i * 0.35) * intensity); });
  }

  hideVortex(): void {
    this.vortex.visible = false;
  }

  update(dt: number): void {
    this.time += dt;
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.life -= dt;
      if (r.life <= 0) { r.mesh.visible = false; continue; }
      const t = 1 - r.life / r.max;
      const e = 1 - (1 - t) * (1 - t);
      r.mesh.scale.setScalar(r.r0 + (r.r1 - r.r0) * e);
      r.mat.opacity = (1 - t) * (1 - t) * this.fxScale;
    }
    for (const b of this.bolts) {
      if (!b.line.visible) continue;
      b.life -= dt;
      if (b.life <= 0) b.line.visible = false;
      else b.mat.opacity = (b.life / 0.14) * this.fxScale;
    }
    for (const g of this.ghosts) {
      if (!g.mesh.visible) continue;
      g.life -= dt;
      if (g.life <= 0) g.mesh.visible = false;
      else { g.mat.opacity = g.life * 1.6 * this.fxScale; g.mesh.scale.multiplyScalar(1 + dt * 0.6); }
    }
    if (this.vortex.visible) {
      this.vortexRings.forEach((r, i) => { r.rotation.x = this.time * (1.5 + i * 0.7); r.rotation.y = this.time * (0.9 + i * 0.4); });
    }
  }

  clear(): void {
    this.rings.forEach((r) => { r.mesh.visible = false; });
    this.bolts.forEach((b) => { b.line.visible = false; });
    this.ghosts.forEach((g) => { g.mesh.visible = false; });
    this.hideDome();
    this.hideVortex();
    this.beginFrame();
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments || o instanceof THREE.Sprite) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
  }
}
