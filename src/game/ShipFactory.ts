import * as THREE from 'three';
import type { ShipColorsTuple } from '../types';
import {
  makeAfterburnerTexture,
  makeGratingMaps,
  makeMetalMaps,
  makeShipGlowEmissiveMap,
  makeShipHullDataMaps,
  paintShipHullCanvas,
} from './TextureGenerator';

type P = [number, number];

export interface Mats {
  body: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  glow: THREE.MeshStandardMaterial;
  thruster: THREE.MeshBasicMaterial;
  glass: THREE.MeshPhysicalMaterial;
  dark: THREE.MeshStandardMaterial;
  fin: THREE.MeshPhysicalMaterial;
  grating: THREE.MeshStandardMaterial;
  vent: THREE.MeshStandardMaterial;
}

export interface Thruster {
  mesh: THREE.Mesh;
  base: number;
  anchor: THREE.Vector3;
  dir: THREE.Vector3;
  abMats: THREE.ShaderMaterial[];
  abCones: THREE.Mesh[];
}

export interface ShipVisual {
  readonly group: THREE.Group;
  readonly muzzles: THREE.Vector3[];
  /** local-space exhaust points (for particles) */
  readonly exhaust: THREE.Vector3[];
  readonly span: number;
  setColors(c: ShipColorsTuple): void;
  setLocked(locked: boolean): void;
  setOpacity(a: number): void;
  /** @param t elapsed seconds, @param dt frame delta, @param thrust 0..1.5, @param steerX -1..1, @param steerY -1..1 */
  update(t: number, dt: number, thrust: number, steerX?: number, steerY?: number): void;
  triggerRecoil?(strength?: number): void;
  dispose(): void;
}

interface AileronPart { mesh: THREE.Object3D; baseRx: number; baseRz: number; sign: number; weight: number }
interface GimbalPart { group: THREE.Group; sign: number }
interface BarrelPart { mesh: THREE.Object3D; baseZ: number }

interface BuildCtx {
  root: THREE.Group;
  m: Mats;
  geos: THREE.BufferGeometry[];
  mirrored: Map<THREE.BufferGeometry, THREE.BufferGeometry>;
  extraMats: THREE.Material[];
  thrusters: Thruster[];
  ailerons: AileronPart[];
  gimbals: GimbalPart[];
  barrels: BarrelPart[];
  animators: ((t: number, dt: number, thrust: number) => void)[];
}

const AFTERBURNER_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AFTERBURNER_FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uThrust;
  uniform float uOpacity;
  uniform float uSeed;
  uniform float uIsCore;
  varying vec2 vUv;
  void main() {
    float axial = clamp(1.0 - vUv.y, 0.0, 1.0);
    float texVal = texture2D(uTex, vec2(vUv.x, 1.0 - vUv.y)).a;
    float pulse = 0.86 + 0.14 * sin(uTime * 36.0 + uSeed * 11.0 + axial * 18.0);
    float shock = 0.65 + 0.35 * sin(axial * 24.0 + uTime * 28.0 + uSeed * 5.0);
    float tipFade = smoothstep(0.0, 0.82, axial);
    float intensity = mix(0.45, 1.35, clamp(uThrust, 0.0, 1.5)) * pulse * shock * tipFade * max(texVal, 0.35);
    vec3 col = mix(uColor, vec3(1.0), uIsCore * 0.72 + axial * 0.22);
    float alpha = clamp(intensity * mix(0.46, 0.82, uIsCore), 0.0, 0.95) * uOpacity;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col * (1.0 + uIsCore * 0.55), alpha);
  }
`;

const G = {
  box: (c: BuildCtx, w: number, h: number, d: number): THREE.BoxGeometry => track(c, new THREE.BoxGeometry(w, h, d)),
  cyl: (c: BuildCtx, rt: number, rb: number, h: number, seg = 12, open = false): THREE.CylinderGeometry => track(c, new THREE.CylinderGeometry(rt, rb, h, seg, 1, open)),
  sph: (c: BuildCtx, r: number, w = 14, h = 10): THREE.SphereGeometry => track(c, new THREE.SphereGeometry(r, w, h)),
  ico: (c: BuildCtx, r: number, detail = 0): THREE.IcosahedronGeometry => track(c, new THREE.IcosahedronGeometry(r, detail)),
  oct: (c: BuildCtx, r: number, detail = 0): THREE.OctahedronGeometry => track(c, new THREE.OctahedronGeometry(r, detail)),
  cone: (c: BuildCtx, r: number, h: number, seg = 10, open = false): THREE.ConeGeometry => track(c, new THREE.ConeGeometry(r, h, seg, 1, open)),
  tor: (c: BuildCtx, r: number, t: number, seg = 32, arc = Math.PI * 2): THREE.TorusGeometry => track(c, new THREE.TorusGeometry(r, t, 8, seg, arc)),
};

function track<T extends THREE.BufferGeometry>(c: BuildCtx, g: T): T {
  c.geos.push(g);
  return g;
}

function scaleUv(geo: THREE.BufferGeometry, sx: number, sy: number): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  }
  uv.needsUpdate = true;
}

function safeTangents(geo: THREE.BufferGeometry): void {
  if (geo.index && geo.attributes.normal && geo.attributes.uv) {
    geo.computeTangents();
  }
}

function mirrorBufferGeoX(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.clone();
  const pos = g.attributes.position as THREE.BufferAttribute | undefined;
  if (pos) {
    for (let i = 0; i < pos.count; i++) pos.setX(i, -pos.getX(i));
    pos.needsUpdate = true;
  }
  const norm = g.attributes.normal as THREE.BufferAttribute | undefined;
  if (norm) {
    for (let i = 0; i < norm.count; i++) norm.setX(i, -norm.getX(i));
    norm.needsUpdate = true;
  }
  if (g.index) {
    const idx = g.index;
    for (let i = 0; i < idx.count; i += 3) {
      const b = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, b);
    }
    idx.needsUpdate = true;
  } else if (pos) {
    for (const key of Object.keys(g.attributes)) {
      if (key === 'tangent') continue;
      const attr = g.attributes[key] as THREE.BufferAttribute;
      const itemSize = attr.itemSize;
      for (let i = 0; i < attr.count; i += 3) {
        for (let k = 0; k < itemSize; k++) {
          const i1 = (i + 1) * itemSize + k;
          const i2 = (i + 2) * itemSize + k;
          const tmp = attr.array[i1];
          (attr.array as Float32Array)[i1] = attr.array[i2];
          (attr.array as Float32Array)[i2] = tmp;
        }
      }
      attr.needsUpdate = true;
    }
  }
  if (g.attributes.tangent) {
    g.deleteAttribute('tangent');
    safeTangents(g);
  }
  return g;
}

function mirrorGeoX(c: BuildCtx, src: THREE.BufferGeometry): THREE.BufferGeometry {
  let m = c.mirrored.get(src);
  if (!m) {
    m = track(c, mirrorBufferGeoX(src));
    c.mirrored.set(src, m);
  }
  return m;
}

/** Revolved fuselage along -Z (nose at negative z). profile: [radius, z] */
function latheBody(c: BuildCtx, profile: P[], seg = 18): THREE.LatheGeometry {
  // Reverse from tail (+z -> -y) to nose (-z -> +y) so Three.LatheGeometry winds faces outward.
  const pts = profile.slice().reverse().map(([r, z]) => new THREE.Vector2(r, -z));
  const g = track(c, new THREE.LatheGeometry(pts, seg));
  g.rotateX(-Math.PI / 2);
  scaleUv(g, 2, 2);
  safeTangents(g);
  return g;
}

/** Extruded flat wing lying in the XZ plane. Shape y maps to +z (backward). Symmetric via mirror. */
function wing(c: BuildCtx, pts: P[], depth = 0.08, bevel = 0.05): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const g = track(c, new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel * 0.6, bevelSize: bevel, bevelSegments: 1 }));
  g.rotateX(Math.PI / 2);
  g.translate(0, depth / 2, 0);
  scaleUv(g, 0.38, 0.38);
  return g;
}

/** Chamfered / bevelled aerospace pod block built via ExtrudeGeometry. */
function bevelBlock(c: BuildCtx, w: number, h: number, d: number, bevel = 0.03): THREE.ExtrudeGeometry {
  const hw = Math.max(0.02, w * 0.5 - bevel);
  const hh = Math.max(0.02, h * 0.5 - bevel);
  const ch = Math.min(hw, hh) * 0.35;
  const s = new THREE.Shape();
  s.moveTo(-hw + ch, -hh);
  s.lineTo(hw - ch, -hh);
  s.lineTo(hw, -hh + ch);
  s.lineTo(hw, hh - ch);
  s.lineTo(hw - ch, hh);
  s.lineTo(-hw + ch, hh);
  s.lineTo(-hw, hh - ch);
  s.lineTo(-hw, -hh + ch);
  s.closePath();
  const len = Math.max(0.04, d - bevel * 2);
  const g = track(c, new THREE.ExtrudeGeometry(s, {
    depth: len,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  }));
  g.translate(0, 0, -len * 0.5);
  scaleUv(g, 0.5, 0.5);
  return g;
}

interface OwnedShipTextures {
  bodyCanvas: HTMLCanvasElement | null;
  accentCanvas: HTMLCanvasElement | null;
  bodyTex: THREE.Texture;
  accentTex: THREE.Texture;
}

function makeOwnedHullTexture(mainHex: string, trimHex: string, glowHex: string, variant: 'body' | 'accent'): {
  canvas: HTMLCanvasElement | null;
  tex: THREE.Texture;
} {
  if (typeof document === 'undefined') {
    return { canvas: null, tex: new THREE.Texture() };
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  paintShipHullCanvas(canvas, mainHex, trimHex, glowHex, variant);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return { canvas, tex };
}

function createMaterials(colors: ShipColorsTuple): { mats: Mats; owned: OwnedShipTextures } {
  const hullData = makeShipHullDataMaps();
  const metalMaps = makeMetalMaps();
  const grateMaps = makeGratingMaps();
  const ventEmissive = makeShipGlowEmissiveMap();
  const b = makeOwnedHullTexture(colors[0], colors[1], colors[2], 'body');
  const a = makeOwnedHullTexture(colors[1], colors[0], colors[2], 'accent');

  const mats: Mats = {
    body: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: b.tex,
      normalMap: hullData.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: hullData.roughnessMap,
      metalnessMap: hullData.metalnessMap,
      aoMap: hullData.aoMap,
      aoMapIntensity: 0.85,
      metalness: 1.0,
      roughness: 1.0,
      envMapIntensity: 0.9,
    }),
    accent: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: a.tex,
      normalMap: hullData.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: hullData.roughnessMap,
      metalnessMap: hullData.metalnessMap,
      aoMap: hullData.aoMap,
      aoMapIntensity: 0.8,
      metalness: 1.0,
      roughness: 1.0,
      envMapIntensity: 0.85,
    }),
    glow: new THREE.MeshStandardMaterial({
      color: '#0b0b0b',
      emissive: colors[2],
      emissiveIntensity: 1.15,
      metalness: 0.25,
      roughness: 0.28,
    }),
    thruster: new THREE.MeshBasicMaterial({
      color: colors[2],
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#06111f',
      metalness: 0.15,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.25,
    }),
    dark: new THREE.MeshStandardMaterial({
      color: '#5a6370',
      map: metalMaps.map,
      normalMap: metalMaps.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: metalMaps.roughnessMap,
      metalnessMap: metalMaps.metalnessMap,
      aoMap: metalMaps.aoMap,
      aoMapIntensity: 0.85,
      metalness: 1.0,
      roughness: 1.0,
      envMapIntensity: 0.9,
    }),
    fin: new THREE.MeshPhysicalMaterial({
      color: colors[2],
      metalness: 0.1,
      roughness: 0.14,
      transparent: true,
      opacity: 0.55,
      emissive: colors[2],
      emissiveIntensity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      envMapIntensity: 0.9,
    }),
    grating: new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      map: grateMaps.map,
      alphaMap: grateMaps.alphaMap,
      alphaTest: 0.45,
      metalness: 0.86,
      roughness: 0.32,
      side: THREE.DoubleSide,
      envMapIntensity: 0.85,
    }),
    vent: new THREE.MeshStandardMaterial({
      color: '#475569',
      map: metalMaps.map,
      normalMap: metalMaps.normalMap,
      roughnessMap: metalMaps.roughnessMap,
      metalnessMap: metalMaps.metalnessMap,
      emissive: colors[2],
      emissiveMap: ventEmissive,
      emissiveIntensity: 1.2,
      metalness: 1.0,
      roughness: 1.0,
      envMapIntensity: 0.85,
    }),
  };

  return {
    mats,
    owned: {
      bodyCanvas: b.canvas,
      accentCanvas: a.canvas,
      bodyTex: b.tex,
      accentTex: a.tex,
    },
  };
}

function mesh(c: BuildCtx, g: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, opts?: { sx?: number; sy?: number; sz?: number; rx?: number; ry?: number; rz?: number; shadow?: boolean }): THREE.Mesh {
  const negX = opts?.sx !== undefined && opts.sx < 0;
  const geom = negX ? mirrorGeoX(c, g) : g;
  const m = new THREE.Mesh(geom, mat);
  m.position.set(x, y, z);
  if (opts) {
    m.scale.set(Math.abs(opts.sx ?? 1), opts.sy ?? 1, opts.sz ?? 1);
    if (opts.rx) m.rotation.x = opts.rx;
    if (opts.ry) m.rotation.y = opts.ry;
    if (opts.rz) m.rotation.z = opts.rz;
  }
  m.castShadow = opts?.shadow ?? true;
  c.root.add(m);
  return m;
}

function makeAfterburnerShaderMat(c: BuildCtx, color: THREE.Color, seed: number, isCore: boolean): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTex: { value: makeAfterburnerTexture() },
      uColor: { value: color.clone() },
      uTime: { value: 0 },
      uThrust: { value: 0.4 },
      uOpacity: { value: 1 },
      uSeed: { value: seed },
      uIsCore: { value: isCore ? 1 : 0 },
    },
    vertexShader: AFTERBURNER_VERT,
    fragmentShader: AFTERBURNER_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  c.extraMats.push(mat);
  return mat;
}

/** Add a gimbaled thruster: bevelled collar + nozzle ring + glowing core + layered volumetric afterburner cones. */
function thruster(c: BuildCtx, x: number, y: number, z: number, r: number, spread = 0): Thruster {
  const gimbal = new THREE.Group();
  gimbal.position.set(x, y, z);
  c.root.add(gimbal);
  c.gimbals.push({ group: gimbal, sign: x === 0 ? 0 : Math.sign(x) });

  const collar = new THREE.Mesh(G.tor(c, r * 1.08, Math.max(0.02, r * 0.16), 20), c.m.accent);
  collar.position.set(0, 0, -0.06);
  collar.castShadow = true;
  gimbal.add(collar);

  const noz = new THREE.Mesh(G.cyl(c, r * 0.95, r * 1.15, 0.28, 14, true), c.m.dark);
  noz.rotation.x = Math.PI / 2;
  noz.castShadow = false;
  gimbal.add(noz);

  const inner = new THREE.Mesh(G.cyl(c, r * 0.7, r * 0.7, 0.3, 12), c.m.glow);
  inner.rotation.x = Math.PI / 2;
  inner.castShadow = false;
  gimbal.add(inner);

  const outerH = Math.max(0.85, r * 6.5);
  const innerH = outerH * 0.65;
  const outerGeo = G.cone(c, r * 0.78, outerH, 14, true);
  outerGeo.translate(0, outerH * 0.5, 0);
  outerGeo.rotateX(Math.PI / 2);

  const innerGeo = G.cone(c, r * 0.42, innerH, 12, true);
  innerGeo.translate(0, innerH * 0.5, 0);
  innerGeo.rotateX(Math.PI / 2);

  const seed = x * 3.1 + y * 5.7 + z * 0.7;
  const abOuterMat = makeAfterburnerShaderMat(c, c.m.glow.emissive, seed, false);
  const abInnerMat = makeAfterburnerShaderMat(c, c.m.glow.emissive, seed + 1.7, true);

  const abOuter = new THREE.Mesh(outerGeo, abOuterMat);
  abOuter.position.set(0, 0, 0.08);
  abOuter.castShadow = false;
  abOuter.userData.afterburner = true;
  gimbal.add(abOuter);

  const abInner = new THREE.Mesh(innerGeo, abInnerMat);
  abInner.position.set(0, 0, 0.06);
  abInner.castShadow = false;
  abInner.userData.afterburner = true;
  gimbal.add(abInner);

  const th: Thruster = {
    mesh: abOuter,
    base: r,
    anchor: new THREE.Vector3(x, y, z + 0.6),
    dir: new THREE.Vector3(spread, 0, 1).normalize(),
    abMats: [abOuterMat, abInnerMat],
    abCones: [abOuter, abInner],
  };
  c.thrusters.push(th);
  return th;
}

function cockpit(c: BuildCtx, x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
  const g = track(c, new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2));
  mesh(c, g, c.m.glass, x, y, z, { sx, sy, sz });
  // Canopy frame collar
  mesh(c, G.tor(c, 0.98, 0.07, 24), c.m.dark, x, y, z, { sx, sy: sy * 0.35, sz, rx: Math.PI / 2 });
}

function cannon(c: BuildCtx, x: number, y: number, z: number, len: number, r = 0.07, mat?: THREE.Material): THREE.Vector3 {
  // Fixed weapon shroud / cooling pod
  mesh(c, bevelBlock(c, r * 3.1, r * 2.7, len * 0.48, 0.018), c.m.accent, x, y, z + len * 0.12);
  // Recoiling barrel + muzzle glow ring
  const barrel = new THREE.Group();
  barrel.position.set(x, y, z);
  c.root.add(barrel);
  const tube = new THREE.Mesh(G.cyl(c, r, r * 1.2, len, 10), mat ?? c.m.dark);
  tube.rotation.x = Math.PI / 2;
  tube.castShadow = true;
  barrel.add(tube);
  const muzzleGlow = new THREE.Mesh(G.cyl(c, r * 0.6, r * 0.6, 0.12, 8), c.m.glow);
  muzzleGlow.rotation.x = Math.PI / 2;
  muzzleGlow.position.set(0, 0, -len / 2 - 0.05);
  barrel.add(muzzleGlow);
  c.barrels.push({ mesh: barrel, baseZ: z });
  return new THREE.Vector3(x, y, z - len / 2 - 0.2);
}

function regAileron(c: BuildCtx, m: THREE.Mesh, sign: number, weight = 1): THREE.Mesh {
  c.ailerons.push({ mesh: m, baseRx: m.rotation.x, baseRz: m.rotation.z, sign, weight });
  return m;
}

/** Small wingman drone (also used by Omega and the Wingman buff) */
export function buildDrone(color: string, bodyColor = '#1f2937'): { group: THREE.Group; glow: THREE.MeshStandardMaterial; body: THREE.MeshStandardMaterial; geos: THREE.BufferGeometry[]; dispose(): void } {
  const geos: THREE.BufferGeometry[] = [];
  const group = new THREE.Group();
  const metalMaps = makeMetalMaps();
  const body = new THREE.MeshStandardMaterial({
    color: bodyColor === '#1f2937' ? '#64748b' : bodyColor,
    map: metalMaps.map,
    normalMap: metalMaps.normalMap,
    roughnessMap: metalMaps.roughnessMap,
    metalnessMap: metalMaps.metalnessMap,
    metalness: 1.0,
    roughness: 1.0,
    envMapIntensity: 0.9,
  });
  const glow = new THREE.MeshStandardMaterial({ color: '#0b0b0b', emissive: color, emissiveIntensity: 1.2, metalness: 0.2, roughness: 0.3 });
  const g = <T extends THREE.BufferGeometry>(x: T): T => { geos.push(x); return x; };
  const core = new THREE.Mesh(g(new THREE.SphereGeometry(0.2, 14, 10)), body);
  core.castShadow = true;
  group.add(core);
  const eye = new THREE.Mesh(g(new THREE.SphereGeometry(0.08, 10, 8)), glow);
  eye.position.set(0, 0, -0.18);
  group.add(eye);
  const wShape = new THREE.Shape();
  wShape.moveTo(0, -0.1);
  wShape.lineTo(0.7, 0.02);
  wShape.lineTo(0.62, 0.14);
  wShape.lineTo(0, 0.12);
  wShape.closePath();
  const wg = g(new THREE.ExtrudeGeometry(wShape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 }));
  wg.rotateX(Math.PI / 2);
  const wgL = g(mirrorBufferGeoX(wg));
  const wl = new THREE.Mesh(wgL, body); wl.position.set(-0.1, 0, 0.05); group.add(wl);
  const wr = new THREE.Mesh(wg, body); wr.position.set(0.1, 0, 0.05); group.add(wr);
  const tip = g(new THREE.BoxGeometry(0.08, 0.05, 0.1));
  const tips = [-0.75, 0.75].map((x) => { const t = new THREE.Mesh(tip, glow); t.position.set(x, 0, 0.08); group.add(t); return t; });
  tips.forEach((t) => { t.castShadow = false; });
  return { group, glow, body, geos, dispose: () => { geos.forEach((geo) => geo.dispose()); body.dispose(); glow.dispose(); } };
}

// ─────────────────────────────────────────────────────────────────────────────
//  Ship builders — each returns { muzzles, span } and registers parts into ctx
// ─────────────────────────────────────────────────────────────────────────────

type Builder = (c: BuildCtx) => { muzzles: THREE.Vector3[]; span: number };

const buildVanguard: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.4], [0.16, -2.0], [0.36, -1.1], [0.46, -0.1], [0.4, 0.9], [0.28, 1.7], [0.2, 2.0]]), c.m.body);
  mesh(c, bevelBlock(c, 0.56, 0.18, 1.25, 0.03), c.m.vent, 0, -0.14, 0.45);
  cockpit(c, 0, 0.22, -0.5, 0.26, 0.24, 0.62);
  const w = wing(c, [[0.3, -0.1], [2.7, 1.9], [0.45, 2.0], [0.3, 1.4]], 0.09, 0.05);
  regAileron(c, mesh(c, w, c.m.body, 0, 0, 0), 1, 0.7);
  regAileron(c, mesh(c, w, c.m.body, 0, 0, 0, { sx: -1 }), -1, 0.7);
  const stripe = wing(c, [[0.4, 0.2], [2.5, 1.75], [2.35, 1.82], [0.5, 0.5]], 0.03, 0);
  mesh(c, stripe, c.m.accent, 0, 0.06, 0);
  mesh(c, stripe, c.m.accent, 0, 0.06, 0, { sx: -1 });
  for (const s of [-1, 1]) {
    // Intake radiator grating + sensor pod
    mesh(c, G.box(c, 0.42, 0.02, 0.44), c.m.grating, s * 0.72, 0.075, 0.85, { shadow: false });
    mesh(c, bevelBlock(c, 0.14, 0.14, 0.95, 0.02), c.m.dark, s * 0.54, -0.05, -0.2);
  }
  mesh(c, G.box(c, 0.06, 0.04, 0.9), c.m.glow, 2.45, 0, 1.55, { rz: -0.78 });
  mesh(c, G.box(c, 0.06, 0.04, 0.9), c.m.glow, -2.45, 0, 1.55, { rz: 0.78 });
  const tail = wing(c, [[0.15, 1.2], [0.9, 2.1], [0.2, 2.1]], 0.05, 0.03);
  mesh(c, tail, c.m.accent, 0, 0.3, 0, { rz: 0.5 });
  mesh(c, tail, c.m.accent, 0, 0.3, 0, { rz: Math.PI - 0.5 });
  const mz1 = cannon(c, 0.42, -0.04, -1.6, 1.0);
  const mz2 = cannon(c, -0.42, -0.04, -1.6, 1.0);
  thruster(c, 0.27, 0, 1.95, 0.17, 0.15);
  thruster(c, -0.27, 0, 1.95, 0.17, -0.15);
  return { muzzles: [mz1, mz2], span: 2.8 };
};

const buildViper: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.6], [0.1, -2.2], [0.26, -1.3], [0.33, -0.2], [0.3, 0.9], [0.22, 2.0], [0.14, 2.4]]), c.m.body);
  mesh(c, bevelBlock(c, 0.38, 0.14, 1.4, 0.02), c.m.vent, 0, 0.14, 0.85);
  cockpit(c, 0, 0.17, -0.9, 0.17, 0.16, 0.55);
  // forward-swept main wings (articulated aileron tilt)
  const w = wing(c, [[0.22, 1.1], [2.35, -1.9], [2.5, -1.5], [0.28, 1.5]], 0.05, 0.03);
  regAileron(c, mesh(c, w, c.m.body), 1, 0.85);
  regAileron(c, mesh(c, w, c.m.body, 0, 0, 0, { sx: -1 }), -1, 0.85);
  const stripe = wing(c, [[0.4, 0.9], [2.2, -1.6], [2.25, -1.4], [0.5, 1.0]], 0.02, 0);
  mesh(c, stripe, c.m.accent, 0, 0.04, 0);
  mesh(c, stripe, c.m.accent, 0, 0.04, 0, { sx: -1 });
  // canards (responsive forward surfaces)
  const cd = wing(c, [[0.12, -1.0], [0.8, -1.55], [0.14, -1.3]], 0.03, 0.02);
  regAileron(c, mesh(c, cd, c.m.accent), 1, 1.2);
  regAileron(c, mesh(c, cd, c.m.accent, 0, 0, 0, { sx: -1 }), -1, 1.2);
  // twin tail fins + ventral radiator slats
  const fin = wing(c, [[0, 0], [1.0, 0.6], [1.1, 0.3], [0.1, -0.3]], 0.04, 0.02);
  mesh(c, fin, c.m.body, 0.12, 0.1, 1.3, { rx: -1.1 });
  mesh(c, fin, c.m.body, -0.12, 0.1, 1.3, { rx: -1.1, sx: -1 });
  for (const s of [-1, 1]) {
    mesh(c, G.box(c, 0.18, 0.02, 0.55), c.m.grating, s * 0.42, 0.05, 0.9, { shadow: false });
  }
  const mz = cannon(c, 0, -0.1, -1.9, 0.9, 0.05);
  thruster(c, 0, 0, 2.35, 0.14);
  thruster(c, 0.3, 0, 1.9, 0.08);
  thruster(c, -0.3, 0, 1.9, 0.08);
  return { muzzles: [mz], span: 2.6 };
};

const buildTitan: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.2], [0.3, -1.8], [0.62, -0.8], [0.68, 0.6], [0.55, 1.7], [0.4, 2.2]]), c.m.body, 0, 0, 0, { sy: 0.8 });
  mesh(c, bevelBlock(c, 0.78, 0.2, 1.5, 0.04), c.m.vent, 0, 0.32, 1.15);
  cockpit(c, 0, 0.4, 0.2, 0.32, 0.3, 0.6);
  for (const s of [-1, 1]) {
    // bevelled twin booms
    mesh(c, bevelBlock(c, 0.44, 0.44, 4.3, 0.045), c.m.body, s * 1.5, 0, 0.2);
    mesh(c, G.cyl(c, 0.21, 0.26, 0.6, 10), c.m.dark, s * 1.5, 0, -2.1, { rx: Math.PI / 2 });
    // bevelled armour plates & radiator grilles
    mesh(c, bevelBlock(c, 0.14, 0.52, 2.0, 0.025), c.m.accent, s * 1.78, 0, 0.1);
    const flap = mesh(c, bevelBlock(c, 0.62, 0.1, 1.2, 0.02), c.m.accent, s * 1.0, 0.3, 0.6);
    regAileron(c, flap, s, 0.6);
    mesh(c, G.box(c, 0.5, 0.02, 0.85), c.m.grating, s * 0.85, 0.13, 0.8, { shadow: false });
    // heavy cannons (bevelled barrel pods + recoil barrels)
    const barrelG = new THREE.Group();
    barrelG.position.set(s * 1.5, -0.05, -2.2);
    c.root.add(barrelG);
    const cylMain = new THREE.Mesh(G.cyl(c, 0.14, 0.14, 2.2, 12), c.m.dark);
    cylMain.rotation.x = Math.PI / 2;
    cylMain.castShadow = true;
    barrelG.add(cylMain);
    const cylGlow = new THREE.Mesh(G.cyl(c, 0.09, 0.09, 0.3, 10), c.m.glow);
    cylGlow.rotation.x = Math.PI / 2;
    cylGlow.position.set(0, 0, -1.0);
    barrelG.add(cylGlow);
    c.barrels.push({ mesh: barrelG, baseZ: -2.2 });

    mesh(c, G.cyl(c, 0.22, 0.22, 0.28, 12), c.m.accent, s * 1.5, -0.05, -1.6, { rx: Math.PI / 2 });
    // connecting bevelled wing
    mesh(c, bevelBlock(c, 1.3, 0.12, 1.3, 0.025), c.m.body, s * 0.75, 0.05, 0.8);
    mesh(c, G.box(c, 0.03, 0.08, 1.6), c.m.glow, s * 1.85, 0.1, 0.1);
    thruster(c, s * 1.5, 0, 2.5, 0.2, s * 0.15);
  }
  mesh(c, bevelBlock(c, 3.1, 0.12, 0.52, 0.025), c.m.body, 0, 0.1, 1.75);
  mesh(c, bevelBlock(c, 0.5, 0.5, 0.32, 0.03), c.m.dark, 0, 0, 2.3, { rx: Math.PI / 4 });
  thruster(c, 0, 0, 2.45, 0.24);
  return { muzzles: [new THREE.Vector3(1.5, -0.05, -3.5), new THREE.Vector3(-1.5, -0.05, -3.5), new THREE.Vector3(0, -0.1, -2.4)], span: 3.9 };
};

const buildSolaris: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.9], [0.08, -2.4], [0.22, -1.4], [0.3, 0], [0.26, 1.2], [0.16, 2.2], [0.1, 2.5]]), c.m.body);
  mesh(c, bevelBlock(c, 0.32, 0.12, 1.1, 0.02), c.m.vent, 0, -0.15, 0.5);
  cockpit(c, 0, 0.14, -0.9, 0.14, 0.13, 0.5);
  // 4 bevelled solar fins + perforated thermal radiator frames
  const panel = bevelBlock(c, 1.7, 0.04, 0.55, 0.012);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * (Math.PI / 2);
    const p = mesh(c, panel, c.m.accent, Math.cos(a) * 1.2, Math.sin(a) * 0.5, 0.3, { rz: a, ry: 0.25 });
    p.rotation.z = a;
    p.rotation.y = -0.35 * Math.sign(Math.cos(a));
    regAileron(c, p, Math.sign(Math.cos(a)), 0.55);
    mesh(c, G.box(c, 0.55, 0.02, 0.35), c.m.grating, Math.cos(a) * 0.72, Math.sin(a) * 0.32, 0.34, { rz: a, shadow: false });
    mesh(c, G.box(c, 0.03, 0.03, 0.5), c.m.glow, Math.cos(a) * 2.0, Math.sin(a) * 0.85, 0.3);
  }
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    mesh(c, G.box(c, 0.04, 0.06, 2.2), c.m.glow, s * 0.28, 0, -0.2);
  }
  const ring = mesh(c, G.tor(c, 0.75, 0.035, 48), c.m.glow, 0, 0, -0.2, { rx: 0.3 });
  c.animators.push((t) => { ring.rotation.z = t * 0.8; ring.rotation.x = 0.3 + Math.sin(t * 0.7) * 0.25; });
  const mz = cannon(c, 0, 0, -2.4, 0.7, 0.05);
  thruster(c, 0, 0, 2.45, 0.12);
  return { muzzles: [mz], span: 2.2 };
};

const buildFrostbite: Builder = (c) => {
  const core = mesh(c, G.oct(c, 0.5, 0), c.m.body, 0, 0, 0, { sx: 0.9, sy: 0.55, sz: 2.6 });
  core.rotation.y = 0;
  mesh(c, G.oct(c, 0.25, 0), c.m.glow, 0, 0.1, -1.6, { sx: 0.6, sy: 0.5, sz: 1.8 });
  mesh(c, bevelBlock(c, 0.48, 0.14, 1.0, 0.025), c.m.vent, 0, 0.16, 0.7);
  cockpit(c, 0, 0.2, -0.2, 0.18, 0.15, 0.45);
  const w = wing(c, [[0.3, 0.3], [2.3, 1.2], [2.6, 0.9], [0.4, -0.6]], 0.07, 0.03);
  regAileron(c, mesh(c, w, c.m.body), 1, 0.75);
  regAileron(c, mesh(c, w, c.m.body, 0, 0, 0, { sx: -1 }), -1, 0.75);
  const finG = wing(c, [[0.5, 0.1], [1.9, 0.6], [1.8, 0.85], [0.5, 0.45]], 0.02, 0);
  for (let i = 0; i < 4; i++) {
    const s = i % 2 === 0 ? 1 : -1;
    mesh(c, finG, c.m.fin, 0, 0.18 + Math.floor(i / 2) * 0.06, 0.1, { sx: s });
  }
  c.animators.push((t) => { c.m.fin.opacity = 0.45 + Math.sin(t * 3) * 0.12; });
  const spk = wing(c, [[0, 0], [0.5, 1.0], [0.5, -0.2]], 0.05, 0.02);
  mesh(c, spk, c.m.accent, 0.25, 0.05, -0.4, { rx: -0.4 });
  mesh(c, spk, c.m.accent, -0.25, 0.05, -0.4, { rx: -0.4, sx: -1 });
  for (const s of [-1, 1]) {
    mesh(c, G.box(c, 0.36, 0.02, 0.46), c.m.grating, s * 0.95, 0.07, 0.45, { shadow: false });
  }
  const mz1 = cannon(c, 0.5, -0.05, -1.3, 0.8, 0.05);
  const mz2 = cannon(c, -0.5, -0.05, -1.3, 0.8, 0.05);
  thruster(c, 0, 0, 1.9, 0.14);
  return { muzzles: [mz1, mz2], span: 2.7 };
};

const buildNova: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.3], [0.2, -1.8], [0.42, -0.5], [0.44, 0.8], [0.3, 1.9], [0.2, 2.2]]), c.m.body);
  mesh(c, bevelBlock(c, 0.52, 0.16, 1.25, 0.03), c.m.vent, 0, -0.18, 0.5);
  cockpit(c, 0, 0.25, -0.3, 0.28, 0.24, 0.6);
  const orbs: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const spar = mesh(c, bevelBlock(c, 1.25, 0.13, 0.52, 0.025), c.m.body, s * 1.1, 0, 0.3);
    regAileron(c, spar, s, 0.6);
    mesh(c, G.box(c, 0.6, 0.02, 0.36), c.m.grating, s * 1.05, 0.08, 0.3, { shadow: false });
    mesh(c, G.sph(c, 0.3, 16, 12), c.m.accent, s * 2.1, 0, 0.1, { sz: 2.6 });
    mesh(c, G.tor(c, 0.36, 0.04, 24), c.m.dark, s * 2.1, 0, -0.4, { rx: 0 });
    mesh(c, G.tor(c, 0.36, 0.04, 24), c.m.dark, s * 2.1, 0, 0.6, { rx: 0 });
    const orb = mesh(c, G.sph(c, 0.24, 14, 10), c.m.glow, s * 2.5, 0.35, -0.6);
    orb.castShadow = false;
    orbs.push(orb);
    mesh(c, G.box(c, 0.05, 0.05, 1.3), c.m.glow, s * 2.1, 0.28, 0.2);
    thruster(c, s * 2.1, 0, 1.6, 0.16, s * 0.2);
  }
  mesh(c, G.box(c, 0.08, 0.06, 2.4), c.m.glow, 0, 0.4, 0.1);
  c.animators.push((t) => { orbs.forEach((o) => { o.position.y = 0.35 + Math.sin(t * 2) * 0.12; o.rotation.y = t; }); });
  const mz = cannon(c, 0, -0.05, -1.9, 0.7, 0.06);
  thruster(c, 0, 0, 2.15, 0.2);
  return { muzzles: [mz], span: 5.0 };
};

const buildPhantom: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.6], [0.08, -2.1], [0.2, -1.1], [0.27, 0], [0.22, 1.3], [0.12, 2.3]]), c.m.body);
  mesh(c, bevelBlock(c, 0.32, 0.12, 1.1, 0.02), c.m.vent, 0, 0.12, 0.6);
  cockpit(c, 0, 0.13, -0.8, 0.13, 0.12, 0.5);
  // asymmetric blades (deliberate — the one ship in the roster that is not mirrored)
  const left = wing(c, [[0.2, 0.2], [3.0, 1.9], [3.2, 1.4], [0.25, -0.6]], 0.06, 0.03);
  const lm = mesh(c, left, c.m.body, 0, 0.1, 0, { rz: 0.18 });
  regAileron(c, lm, 1, 0.7);
  const right = wing(c, [[0.2, 0.6], [1.7, 1.3], [1.9, 0.9], [0.25, -0.2]], 0.06, 0.03);
  const rm = mesh(c, right, c.m.body, 0, 0.1, 0, { sx: -1, rz: -0.1 });
  regAileron(c, rm, -1, 0.7);
  mesh(c, wing(c, [[0.5, 0.5], [2.8, 1.75], [2.9, 1.55], [0.6, 0.2]], 0.02, 0), c.m.accent, 0, 0.16, 0, { rz: 0.18 });
  mesh(c, G.box(c, 0.35, 0.02, 0.48), c.m.grating, 0.9, 0.17, 0.75, { rz: 0.18, shadow: false });
  const trailMat = new THREE.MeshBasicMaterial({ color: c.m.glow.emissive.clone(), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  c.extraMats.push(trailMat);
  const trail = mesh(c, G.box(c, 0.16, 0.02, 3.2), trailMat, 0, 0, 3.4);
  trail.castShadow = false;
  c.animators.push((t, _dt, thrust) => {
    trail.scale.z = 0.6 + thrust * 0.8;
    trailMat.opacity = 0.3 + Math.sin(t * 12) * 0.08 + thrust * 0.2;
    lm.rotation.x += Math.sin(t * 1.3) * 0.03;
    rm.rotation.x += Math.sin(t * 1.3 + 1) * 0.03;
    trailMat.color.copy(c.m.glow.emissive);
  });
  const mz1 = cannon(c, 0.9, 0.08, -0.3, 0.5, 0.05);
  const mz2 = cannon(c, -0.55, 0.08, 0.2, 0.5, 0.05);
  thruster(c, 0.1, 0, 2.2, 0.13);
  thruster(c, -0.08, 0, 2.2, 0.1);
  return { muzzles: [mz1, mz2], span: 3.3 };
};

const buildVolt: Builder = (c) => {
  const hull = G.cyl(c, 0.22, 0.28, 4.4, 12);
  for (const s of [-1, 1]) {
    mesh(c, hull, c.m.body, s * 0.6, 0, 0, { rx: Math.PI / 2, sz: 0.8 });
    mesh(c, bevelBlock(c, 0.24, 0.16, 0.95, 0.02), c.m.vent, s * 0.6, 0.14, 0.65);
    const rail = mesh(c, G.cyl(c, 0.07, 0.07, 1.6, 10), c.m.dark, s * 0.6, 0.02, -2.9, { rx: Math.PI / 2 });
    c.barrels.push({ mesh: rail, baseZ: -2.9 });
    mesh(c, G.box(c, 0.06, 0.08, 1.2), c.m.glow, s * 0.6, 0.2, -1.0);
    const wg = wing(c, [[0.1, 0.2], [1.4, 1.2], [1.6, 0.9], [0.15, -0.4]], 0.05, 0.03);
    regAileron(c, mesh(c, wg, c.m.accent, s * 0.6, 0, 0, { sx: s }), s, 0.8);
    mesh(c, G.box(c, 0.36, 0.02, 0.44), c.m.grating, s * 1.1, 0.06, 0.45, { shadow: false });
    thruster(c, s * 0.6, 0, 2.2, 0.15, s * 0.2);
  }
  for (const z of [-1.4, -0.2, 1.0]) mesh(c, bevelBlock(c, 1.22, 0.14, 0.32, 0.025), c.m.accent, 0, 0, z);
  cockpit(c, 0, 0.22, -0.4, 0.22, 0.18, 0.55);
  // electric arcs between rail tips
  const arcGeo = track(c, new THREE.BufferGeometry());
  const arcPos = new Float32Array(3 * 2 * 4);
  arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPos, 3));
  const arcMat = new THREE.LineBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
  c.extraMats.push(arcMat);
  const arcs = new THREE.LineSegments(arcGeo, arcMat);
  arcs.frustumCulled = false;
  c.root.add(arcs);
  let acc = 0;
  c.animators.push((t, dt) => {
    acc += dt;
    if (acc < 0.05) return;
    acc = 0;
    for (let i = 0; i < 4; i++) {
      const z = -3.6 + i * 0.2;
      arcPos[i * 6] = 0.6; arcPos[i * 6 + 1] = (Math.random() - 0.5) * 0.1; arcPos[i * 6 + 2] = z;
      arcPos[i * 6 + 3] = -0.6; arcPos[i * 6 + 4] = (Math.random() - 0.5) * 0.1; arcPos[i * 6 + 5] = z + 0.2;
    }
    arcGeo.attributes.position.needsUpdate = true;
    arcMat.opacity = 0.5 + Math.random() * 0.5;
  });
  return { muzzles: [new THREE.Vector3(0.6, 0, -3.8), new THREE.Vector3(-0.6, 0, -3.8), new THREE.Vector3(0, 0, -2.3)], span: 2.2 };
};

const buildAstral: Builder = (c) => {
  mesh(c, G.tor(c, 1.55, 0.14, 64), c.m.body, 0, 0, 0, { rx: Math.PI / 2 });
  const inner = mesh(c, G.tor(c, 1.2, 0.05, 64), c.m.glow, 0, 0, 0, { rx: Math.PI / 2 });
  const core = mesh(c, G.oct(c, 0.45, 0), c.m.glow, 0, 0, -0.1, { sx: 0.7, sy: 0.9, sz: 1.9 });
  const shell = mesh(c, G.oct(c, 0.6, 0), c.m.glass, 0, 0, -0.1, { sx: 0.8, sy: 1.0, sz: 2.1 });
  const orbit: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const [rx, ry] = ([[Math.PI / 2 + 0.8, 0.6], [Math.PI / 2 + 0.8, -0.6], [Math.PI / 2 + 1.5, 0]] as const)[i];
    const o = mesh(c, G.tor(c, 0.85, 0.025, 48), c.m.accent, 0, 0, -0.1, { rx, ry });
    orbit.push(o);
  }
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    mesh(c, bevelBlock(c, 0.34, 0.14, 0.34, 0.025), c.m.dark, Math.cos(a) * 1.55, Math.sin(a) * 1.55, 0, { rz: a });
    mesh(c, G.box(c, 0.24, 0.02, 0.24), c.m.grating, Math.cos(a) * 1.55, Math.sin(a) * 1.55 + 0.08, 0, { rz: a, shadow: false });
  }
  c.animators.push((t) => {
    core.rotation.y = t * 1.4; core.rotation.x = Math.sin(t * 0.8) * 0.3;
    shell.rotation.copy(core.rotation);
    inner.rotation.z = -t * 0.6;
    orbit.forEach((o, i) => { o.rotation.z = t * (0.7 + i * 0.3) * (i % 2 ? 1 : -1); });
  });
  return { muzzles: [new THREE.Vector3(0, 0, -1.0)], span: 3.2 };
};

const buildOmega: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -3.2], [0.14, -2.7], [0.4, -1.5], [0.55, 0], [0.5, 1.4], [0.32, 2.6], [0.22, 3.0]]), c.m.body);
  mesh(c, bevelBlock(c, 0.66, 0.22, 1.8, 0.04), c.m.vent, 0, -0.22, 0.75);
  cockpit(c, 0, 0.32, -1.0, 0.3, 0.26, 0.8);
  const main = wing(c, [[0.4, -0.3], [3.2, 2.3], [3.3, 2.8], [0.5, 2.4]], 0.1, 0.05);
  regAileron(c, mesh(c, main, c.m.body), 1, 0.65);
  regAileron(c, mesh(c, main, c.m.body, 0, 0, 0, { sx: -1 }), -1, 0.65);
  const mid = wing(c, [[0.4, 0.4], [2.1, 1.9], [2.15, 2.2], [0.45, 1.6]], 0.08, 0.04);
  mesh(c, mid, c.m.accent, 0, 0.28, 0);
  mesh(c, mid, c.m.accent, 0, 0.28, 0, { sx: -1 });
  const back = wing(c, [[0.3, 1.5], [1.6, 3.0], [1.7, 3.3], [0.3, 2.6]], 0.07, 0.04);
  regAileron(c, mesh(c, back, c.m.body, 0, -0.18, 0), 1, 0.9);
  regAileron(c, mesh(c, back, c.m.body, 0, -0.18, 0, { sx: -1 }), -1, 0.9);
  const vfin = wing(c, [[0, 0], [1.2, 0.5], [1.3, 0.2], [0.1, -0.5]], 0.05, 0.03);
  for (const s of [-1, 1]) mesh(c, vfin, c.m.accent, s * 0.35, 0.2, 1.6, { rx: -1.2, sx: s });
  for (const s of [-1, 1]) {
    mesh(c, G.box(c, 0.05, 0.05, 2.6), c.m.glow, s * 0.6, 0.2, 0.2);
    mesh(c, bevelBlock(c, 0.3, 0.26, 0.9, 0.025), c.m.accent, s * 1.2, -0.05, -1.35);
    const wingBar = mesh(c, G.cyl(c, 0.12, 0.14, 1.4, 10), c.m.dark, s * 1.2, -0.05, -1.6, { rx: Math.PI / 2 });
    c.barrels.push({ mesh: wingBar, baseZ: -1.6 });
    mesh(c, G.box(c, 0.55, 0.02, 0.68), c.m.grating, s * 1.1, 0.09, 1.35, { shadow: false });
    mesh(c, G.box(c, 0.03, 0.04, 1.0), c.m.glow, s * 3.05, 0, 2.3, { rz: -0.75 * s });
    thruster(c, s * 0.45, 0, 2.9, 0.17, s * 0.1);
  }
  const noseBar = mesh(c, G.cyl(c, 0.12, 0.12, 1.8, 10), c.m.dark, 0, 0.05, -2.9, { rx: Math.PI / 2 });
  c.barrels.push({ mesh: noseBar, baseZ: -2.9 });
  const noseGlow = mesh(c, G.cyl(c, 0.07, 0.07, 0.3, 8), c.m.glow, 0, 0.05, -3.75, { rx: Math.PI / 2 });
  c.barrels.push({ mesh: noseGlow, baseZ: -3.75 });
  return { muzzles: [new THREE.Vector3(0, 0.05, -3.9), new THREE.Vector3(1.2, -0.05, -2.4), new THREE.Vector3(-1.2, -0.05, -2.4)], span: 6.6 };
};

const BUILDERS: Record<string, Builder> = {
  vanguard: buildVanguard, viper: buildViper, titan: buildTitan, solaris: buildSolaris, frostbite: buildFrostbite,
  nova: buildNova, phantom: buildPhantom, volt: buildVolt, astral: buildAstral, omega: buildOmega,
};

// shared hologram materials (locked ships — also used by the Codex gallery for undiscovered hazards)
export const HOLO = new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false });
export const HOLO_WIRE = new THREE.MeshBasicMaterial({ color: '#7dd3fc', wireframe: true, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });

/** Build a procedural ship. Disposing the result releases all geometries, textures & materials it owns. */
export function buildShip(shipId: string, colors: ShipColorsTuple): ShipVisual {
  const root = new THREE.Group();
  const { mats: m, owned } = createMaterials(colors);
  const c: BuildCtx = {
    root,
    m,
    geos: [],
    mirrored: new Map(),
    extraMats: [],
    thrusters: [],
    ailerons: [],
    gimbals: [],
    barrels: [],
    animators: [],
  };
  const builder = BUILDERS[shipId] ?? buildVanguard;
  const { muzzles, span } = builder(c);

  // wireframe overlays for the hologram (locked) look — skip afterburners & holographic fins
  const wires: THREE.Mesh[] = [];
  const targets: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.userData.afterburner && o.material !== m.thruster && o.material !== m.fin) {
      targets.push(o);
    }
  });
  for (const t of targets) {
    const w = new THREE.Mesh(t.geometry, HOLO_WIRE);
    w.visible = false;
    t.add(w);
    wires.push(w);
  }

  let recoilAmt = 0;
  let curSteerX = 0;
  let curSteerY = 0;

  const exhaust = c.thrusters.map((th) => th.anchor.clone());
  return {
    group: root,
    muzzles,
    exhaust,
    span,
    setColors(cols) {
      if (owned.bodyCanvas) {
        paintShipHullCanvas(owned.bodyCanvas, cols[0], cols[1], cols[2], 'body');
        owned.bodyTex.needsUpdate = true;
      }
      if (owned.accentCanvas) {
        paintShipHullCanvas(owned.accentCanvas, cols[1], cols[0], cols[2], 'accent');
        owned.accentTex.needsUpdate = true;
      }
      m.glow.emissive.set(cols[2]);
      m.vent.emissive.set(cols[2]);
      m.thruster.color.set(cols[2]);
      m.fin.color.set(cols[2]);
      m.fin.emissive.set(cols[2]);
      for (const th of c.thrusters) {
        for (const ab of th.abMats) ab.uniforms.uColor.value.set(cols[2]);
      }
    },
    setLocked(locked) {
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || wires.includes(o)) return;
        if (o.userData.afterburner) {
          o.visible = !locked;
          return;
        }
        if (locked) {
          o.userData.mat = o.userData.mat ?? o.material;
          o.material = HOLO;
          o.castShadow = false;
        } else if (o.userData.mat) {
          o.material = o.userData.mat as THREE.Material;
          o.userData.mat = undefined;
          o.castShadow = true;
        }
      });
      wires.forEach((w) => { w.visible = locked; });
    },
    setOpacity(a) {
      const t = a < 0.999;
      [m.body, m.accent, m.dark, m.grating, m.vent].forEach((mm) => { mm.transparent = t; mm.opacity = a; mm.depthWrite = a > 0.5; });
      m.glass.transparent = true; m.glass.opacity = Math.min(a, 0.95); m.glass.depthWrite = a > 0.5;
      m.fin.transparent = true; m.fin.opacity = 0.55 * a;
      m.thruster.opacity = 0.4 * a;
      m.glow.transparent = t; m.glow.opacity = a; m.glow.depthWrite = a > 0.5;
      for (const th of c.thrusters) {
        for (const ab of th.abMats) ab.uniforms.uOpacity.value = a;
      }
    },
    triggerRecoil(strength = 1) {
      recoilAmt = Math.min(1.5, Math.max(recoilAmt, 0.08 * strength));
    },
    update(t, dt, thrust, steerX = 0, steerY = 0) {
      const lerpFactor = 1 - Math.exp(-12 * Math.max(0, dt));
      curSteerX += (steerX - curSteerX) * lerpFactor;
      curSteerY += (steerY - curSteerY) * lerpFactor;
      recoilAmt *= Math.exp(-18 * Math.max(0, dt));
      if (recoilAmt < 0.0005) recoilAmt = 0;

      for (const th of c.thrusters) {
        const flick = 1 + Math.sin(t * 32 + th.base * 10) * 0.06;
        const zStretch = (0.72 + thrust * 0.85) * flick;
        const radScale = 0.88 + thrust * 0.14;
        for (const cone of th.abCones) cone.scale.set(radScale, radScale, zStretch);
        for (const ab of th.abMats) {
          ab.uniforms.uTime.value = t;
          ab.uniforms.uThrust.value = thrust;
        }
      }

      for (const gb of c.gimbals) {
        gb.group.rotation.y = curSteerX * 0.22;
        gb.group.rotation.x = -curSteerY * 0.16;
      }

      for (const al of c.ailerons) {
        al.mesh.rotation.x = al.baseRx + curSteerX * 0.22 * al.sign * al.weight - curSteerY * 0.08 * al.weight;
      }

      for (const br of c.barrels) {
        br.mesh.position.z = br.baseZ + recoilAmt;
      }

      for (const a of c.animators) a(t, dt, thrust);
    },
    dispose() {
      wires.forEach((w) => w.parent?.remove(w));
      c.geos.forEach((g) => g.dispose());
      owned.bodyTex.dispose();
      owned.accentTex.dispose();
      Object.values(m).forEach((mm) => mm.dispose());
      c.extraMats.forEach((mm) => mm.dispose());
    },
  };
}
