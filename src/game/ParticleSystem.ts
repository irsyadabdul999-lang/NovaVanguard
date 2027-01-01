import * as THREE from 'three';
import { makeVfxSpriteSheet } from './TextureGenerator';

const VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aAge;
  attribute float aKind;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vAge;
  varying float vKind;
  uniform float uScale;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vAge = aAge;
    vKind = aKind;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(-mv.z, 0.5);
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vAge;
  varying float vKind;
  void main() {
    float col = floor(clamp(vAge * 3.99, 0.0, 3.0));
    float row = floor(clamp(vKind + 0.5, 0.0, 3.0));
    vec2 cellUv = clamp(gl_PointCoord, vec2(0.02), vec2(0.98));
    vec2 uv = vec2((col + cellUv.x) * 0.25, 1.0 - (row + cellUv.y) * 0.25);
    vec4 tex = texture2D(uMap, uv);
    gl_FragColor = vec4(vColor * tex.rgb, tex.a * vAlpha);
    if (gl_FragColor.a < 0.004) discard;
  }
`;

export type ParticleKind = 'explosion' | 'spark' | 'smoke' | 'flare';

export interface EmitOptions {
  x: number; y: number; z: number;
  count?: number;
  color?: THREE.ColorRepresentation;
  color2?: THREE.ColorRepresentation;
  /** speed range (units/s) */
  speed?: [number, number];
  /** direction bias (normalised); random spread added around it. omit for spherical */
  dir?: { x: number; y: number; z: number };
  /** 0..1 how much of the cone deviates from dir (1 = full sphere) */
  spread?: number;
  size?: [number, number];
  life?: [number, number];
  drag?: number;
  /** shrink over life (1 = shrink fully) */
  shrink?: number;
  /** fade in over first N seconds */
  fadeIn?: number;
  /** extra +z drift from world scroll applied by update() (0..1) */
  drift?: number;
  /** explicit animated sprite sheet row override */
  kind?: ParticleKind;
}

function resolveKind(o: EmitOptions): number {
  switch (o.kind) {
    case 'explosion': return 0;
    case 'spark': return 1;
    case 'smoke': return 2;
    case 'flare': return 3;
    default: break;
  }
  const sz = o.size?.[1] ?? 0.5;
  const lf = o.life?.[1] ?? 0.8;
  const sp = o.speed?.[1] ?? 4;
  if (o.dir && o.dir.z < -0.5 && lf <= 0.3 && (o.drift ?? 1) === 0) return 3; // muzzle / nose flare
  if (o.fadeIn || ((o.drag ?? 1.5) < 1.1 && sz >= 0.45)) return 0;          // fireball / big burst
  if ((o.drift ?? 1) === 0 && sp <= 2.2) return 2;                           // hangar / idle exhaust plume
  if (o.dir && sp >= 6 && sz <= 0.38) return 1;                              // directional sparks / hit shards
  if ((o.count ?? 8) >= 14 && sz >= 0.4) return 0;                           // large spherical explosion
  return 1;
}

/** Pooled GPU particle system (THREE.Points + 4×4 animated procedural sprite sheet). No allocations in the hot loop. */
export class ParticleSystem {
  readonly points: THREE.Points;
  private readonly max: number;
  private count = 0;
  private pos: Float32Array; private vel: Float32Array; private life: Float32Array; private maxLife: Float32Array;
  private size: Float32Array; private col: Float32Array; private alpha: Float32Array; private drag: Float32Array;
  private shrink: Float32Array; private fadeIn: Float32Array; private drift: Float32Array;
  private ageFrac: Float32Array; private kind: Float32Array;
  private aPos: THREE.BufferAttribute; private aSize: THREE.BufferAttribute; private aCol: THREE.BufferAttribute;
  private aAlpha: THREE.BufferAttribute; private aAge: THREE.BufferAttribute; private aKind: THREE.BufferAttribute;
  private material: THREE.ShaderMaterial;
  /** 0..1 density multiplier (Settings → Intensitas Efek) + per-frame emission budget */
  private intensity = 1;
  private budgetMax = 480;
  private budget = 480;
  private cursor = 0;
  private c1 = new THREE.Color();
  private c2 = new THREE.Color();

  constructor(max = 1500) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.col = new Float32Array(max * 3);
    this.alpha = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.shrink = new Float32Array(max);
    this.fadeIn = new Float32Array(max);
    this.drift = new Float32Array(max);
    this.ageFrac = new Float32Array(max);
    this.kind = new Float32Array(max);

    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1);
    this.aCol = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    this.aAlpha = new THREE.BufferAttribute(new Float32Array(max), 1);
    this.aAge = new THREE.BufferAttribute(new Float32Array(max), 1);
    this.aKind = new THREE.BufferAttribute(new Float32Array(max), 1);
    this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aSize.setUsage(THREE.DynamicDrawUsage);
    this.aCol.setUsage(THREE.DynamicDrawUsage);
    this.aAlpha.setUsage(THREE.DynamicDrawUsage);
    this.aAge.setUsage(THREE.DynamicDrawUsage);
    this.aKind.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aColor', this.aCol);
    geo.setAttribute('aAlpha', this.aAlpha);
    geo.setAttribute('aAge', this.aAge);
    geo.setAttribute('aKind', this.aKind);
    geo.setDrawRange(0, 0);

    this.material = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: makeVfxSpriteSheet() }, uScale: { value: 600 } },
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  setViewport(height: number, fovDeg: number): void {
    this.material.uniforms.uScale.value = height / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2)) * 0.9;
  }

  get activeCount(): number {
    return this.count;
  }

  /** live density: 1 = Normal, ~0.6 = Lembut, ~0.35 = Mati */
  setIntensity(v: number): void {
    this.intensity = Math.max(0, Math.min(1, v));
    this.budgetMax = Math.round(480 * this.intensity);
  }

  /** call once per frame to refill the emission budget */
  beginFrame(): void {
    this.budget = this.budgetMax;
  }

  /** index of a slot to reuse when the pool is full: the "oldest" particle near a rotating cursor (O(64)) */
  private recycleSlot(): number {
    const max = this.max;
    let best = this.cursor % max;
    let bestT = 1;
    for (let k = 0; k < 64; k++) {
      const i = (this.cursor + k) % max;
      const t = this.life[i] / this.maxLife[i];
      if (t < bestT) { bestT = t; best = i; }
      if (t <= 0.25) break;
    }
    this.cursor = (best + 1) % max;
    return best;
  }

  emit(o: EmitOptions): void {
    let n = Math.max(1, Math.round((o.count ?? 8) * this.intensity));
    if (this.budget <= 0) return;
    if (n > this.budget) n = this.budget;
    this.budget -= n;
    const speed = o.speed ?? [1, 4];
    const size = o.size ?? [0.2, 0.5];
    const life = o.life ?? [0.3, 0.8];
    const spread = o.spread ?? 1;
    const kindIdx = resolveKind(o);
    this.c1.set(o.color ?? '#ffffff');
    this.c2.set(o.color2 ?? o.color ?? '#ffffff');
    const hasDir = !!o.dir;
    const dx = o.dir?.x ?? 0, dy = o.dir?.y ?? 0, dz = o.dir?.z ?? 0;
    for (let k = 0; k < n; k++) {
      // pool full → recycle the oldest particle instead of dropping the new one (keeps explosions alive in long runs)
      const i = this.count >= this.max ? this.recycleSlot() : this.count++;
      const t = Math.random();
      // random direction in cone
      let ux = Math.random() * 2 - 1, uy = Math.random() * 2 - 1, uz = Math.random() * 2 - 1;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      if (hasDir) {
        const dl = Math.hypot(dx, dy, dz) || 1;
        ux = (dx / dl) * (1 - spread) + ux * spread;
        uy = (dy / dl) * (1 - spread) + uy * spread;
        uz = (dz / dl) * (1 - spread) + uz * spread;
        const l2 = Math.hypot(ux, uy, uz) || 1;
        ux /= l2; uy /= l2; uz /= l2;
      }
      const sp = speed[0] + (speed[1] - speed[0]) * Math.random();
      this.pos[i * 3] = o.x; this.pos[i * 3 + 1] = o.y; this.pos[i * 3 + 2] = o.z;
      this.vel[i * 3] = ux * sp; this.vel[i * 3 + 1] = uy * sp; this.vel[i * 3 + 2] = uz * sp;
      const ml = life[0] + (life[1] - life[0]) * Math.random();
      this.life[i] = ml; this.maxLife[i] = ml;
      this.size[i] = size[0] + (size[1] - size[0]) * Math.random();
      this.col[i * 3] = this.c1.r + (this.c2.r - this.c1.r) * t;
      this.col[i * 3 + 1] = this.c1.g + (this.c2.g - this.c1.g) * t;
      this.col[i * 3 + 2] = this.c1.b + (this.c2.b - this.c1.b) * t;
      this.alpha[i] = 1;
      this.drag[i] = o.drag ?? 1.5;
      this.shrink[i] = o.shrink ?? 0.6;
      this.fadeIn[i] = o.fadeIn ?? 0;
      this.drift[i] = o.drift ?? 1;
      this.ageFrac[i] = 0;
      this.kind[i] = kindIdx;
    }
    this.geometry.setDrawRange(0, this.count);
  }

  private get geometry(): THREE.BufferGeometry {
    return this.points.geometry;
  }

  update(dt: number, worldSpeed: number): void {
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // swap-remove
        const last = this.count - 1;
        if (i !== last) {
          this.pos[i * 3] = this.pos[last * 3]; this.pos[i * 3 + 1] = this.pos[last * 3 + 1]; this.pos[i * 3 + 2] = this.pos[last * 3 + 2];
          this.vel[i * 3] = this.vel[last * 3]; this.vel[i * 3 + 1] = this.vel[last * 3 + 1]; this.vel[i * 3 + 2] = this.vel[last * 3 + 2];
          this.life[i] = this.life[last]; this.maxLife[i] = this.maxLife[last]; this.size[i] = this.size[last];
          this.col[i * 3] = this.col[last * 3]; this.col[i * 3 + 1] = this.col[last * 3 + 1]; this.col[i * 3 + 2] = this.col[last * 3 + 2];
          this.alpha[i] = this.alpha[last]; this.drag[i] = this.drag[last]; this.shrink[i] = this.shrink[last];
          this.fadeIn[i] = this.fadeIn[last]; this.drift[i] = this.drift[last];
          this.ageFrac[i] = this.ageFrac[last]; this.kind[i] = this.kind[last];
        }
        this.count--;
        continue;
      }
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 1] *= d;
      this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt + worldSpeed * this.drift[i] * dt;
      const t = 1 - this.life[i] / this.maxLife[i];
      this.ageFrac[i] = t;
      const a = Math.min(1, this.life[i] / (this.maxLife[i] * 0.5));
      this.alpha[i] = a * (this.fadeIn[i] > 0 ? Math.min(1, t * this.maxLife[i] / this.fadeIn[i]) : 1);
      this.size[i] *= 1 - this.shrink[i] * dt * 2;
      i++;
    }
    this.geometry.setDrawRange(0, this.count);
    if (this.count > 0) {
      this.aPos.array.set(this.pos.subarray(0, this.count * 3));
      this.aCol.array.set(this.col.subarray(0, this.count * 3));
      this.aSize.array.set(this.size.subarray(0, this.count));
      this.aAlpha.array.set(this.alpha.subarray(0, this.count));
      this.aAge.array.set(this.ageFrac.subarray(0, this.count));
      this.aKind.array.set(this.kind.subarray(0, this.count));
      this.aPos.needsUpdate = true; this.aCol.needsUpdate = true; this.aSize.needsUpdate = true;
      this.aAlpha.needsUpdate = true; this.aAge.needsUpdate = true; this.aKind.needsUpdate = true;
    }
  }

  clear(): void {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
