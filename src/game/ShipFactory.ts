import * as THREE from 'three';
import type { ShipColorsTuple } from '../types';

type P = [number, number];

export interface Mats {
  body: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  glow: THREE.MeshStandardMaterial;
  thruster: THREE.MeshBasicMaterial;
  glass: THREE.MeshPhysicalMaterial;
  dark: THREE.MeshStandardMaterial;
  fin: THREE.MeshPhysicalMaterial;
}

export interface Thruster { mesh: THREE.Mesh; base: number; anchor: THREE.Vector3; dir: THREE.Vector3 }

export interface ShipVisual {
  readonly group: THREE.Group;
  readonly muzzles: THREE.Vector3[];
  /** local-space exhaust points (for particles) */
  readonly exhaust: THREE.Vector3[];
  readonly span: number;
  setColors(c: ShipColorsTuple): void;
  setLocked(locked: boolean): void;
  setOpacity(a: number): void;
  /** @param t elapsed seconds, @param dt frame delta, @param thrust 0..1.5 */
  update(t: number, dt: number, thrust: number): void;
  dispose(): void;
}

interface BuildCtx {
  root: THREE.Group;
  m: Mats;
  geos: THREE.BufferGeometry[];
  extraMats: THREE.Material[];
  thrusters: Thruster[];
  animators: ((t: number, dt: number, thrust: number) => void)[];
}

const G = {
  box: (c: BuildCtx, w: number, h: number, d: number): THREE.BoxGeometry => track(c, new THREE.BoxGeometry(w, h, d)),
  cyl: (c: BuildCtx, rt: number, rb: number, h: number, seg = 12, open = false): THREE.CylinderGeometry => track(c, new THREE.CylinderGeometry(rt, rb, h, seg, 1, open)),
  sph: (c: BuildCtx, r: number, w = 14, h = 10): THREE.SphereGeometry => track(c, new THREE.SphereGeometry(r, w, h)),
  ico: (c: BuildCtx, r: number, detail = 0): THREE.IcosahedronGeometry => track(c, new THREE.IcosahedronGeometry(r, detail)),
  oct: (c: BuildCtx, r: number, detail = 0): THREE.OctahedronGeometry => track(c, new THREE.OctahedronGeometry(r, detail)),
  cone: (c: BuildCtx, r: number, h: number, seg = 10): THREE.ConeGeometry => track(c, new THREE.ConeGeometry(r, h, seg)),
  tor: (c: BuildCtx, r: number, t: number, seg = 32, arc = Math.PI * 2): THREE.TorusGeometry => track(c, new THREE.TorusGeometry(r, t, 8, seg, arc)),
};

function track<T extends THREE.BufferGeometry>(c: BuildCtx, g: T): T {
  c.geos.push(g);
  return g;
}

/** Revolved fuselage along -Z (nose at negative z). profile: [radius, z] */
function latheBody(c: BuildCtx, profile: P[], seg = 18): THREE.LatheGeometry {
  const pts = profile.map(([r, z]) => new THREE.Vector2(r, -z));
  const g = track(c, new THREE.LatheGeometry(pts, seg));
  g.rotateX(-Math.PI / 2);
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
  return g;
}

function createMaterials(colors: ShipColorsTuple): Mats {
  return {
    body: new THREE.MeshStandardMaterial({ color: colors[0], metalness: 0.6, roughness: 0.36, envMapIntensity: 0.7 }),
    accent: new THREE.MeshStandardMaterial({ color: colors[1], metalness: 0.45, roughness: 0.4, envMapIntensity: 0.6 }),
    glow: new THREE.MeshStandardMaterial({ color: '#0b0b0b', emissive: colors[2], emissiveIntensity: 1.0, metalness: 0.2, roughness: 0.3 }),
    thruster: new THREE.MeshBasicMaterial({ color: colors[2], transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#06111f', metalness: 0.95, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 0.7 }),
    dark: new THREE.MeshStandardMaterial({ color: '#0f141f', metalness: 0.75, roughness: 0.42 }),
    fin: new THREE.MeshPhysicalMaterial({ color: colors[2], metalness: 0.1, roughness: 0.15, transparent: true, opacity: 0.55, emissive: colors[2], emissiveIntensity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
  };
}

function mesh(c: BuildCtx, g: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, opts?: { sx?: number; sy?: number; sz?: number; rx?: number; ry?: number; rz?: number; shadow?: boolean }): THREE.Mesh {
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  if (opts) {
    m.scale.set(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
    if (opts.rx) m.rotation.x = opts.rx;
    if (opts.ry) m.rotation.y = opts.ry;
    if (opts.rz) m.rotation.z = opts.rz;
  }
  m.castShadow = opts?.shadow ?? true;
  c.root.add(m);
  return m;
}

/** Add a thruster: nozzle ring + glow blob. Returns the glow mesh (scaled by thrust) */
function thruster(c: BuildCtx, x: number, y: number, z: number, r: number, spread = 0): Thruster {
  const noz = mesh(c, G.cyl(c, r * 0.95, r * 1.15, 0.28, 12, true), c.m.dark, x, y, z, { rx: Math.PI / 2 });
  noz.castShadow = false;
  const inner = mesh(c, G.cyl(c, r * 0.7, r * 0.7, 0.3, 10), c.m.glow, x, y, z, { rx: Math.PI / 2 });
  inner.castShadow = false;
  const glow = mesh(c, G.sph(c, r * 0.8, 10, 8), c.m.thruster, x, y, z + 0.25, { sx: 1, sy: 1, sz: 1.5 });
  glow.castShadow = false;
  const th: Thruster = { mesh: glow, base: r, anchor: new THREE.Vector3(x, y, z + 0.6), dir: new THREE.Vector3(spread, 0, 1).normalize() };
  c.thrusters.push(th);
  return th;
}

function cockpit(c: BuildCtx, x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
  const g = track(c, new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2));
  mesh(c, g, c.m.glass, x, y, z, { sx, sy, sz });
}

function cannon(c: BuildCtx, x: number, y: number, z: number, len: number, r = 0.07, mat?: THREE.Material): THREE.Vector3 {
  mesh(c, G.cyl(c, r, r * 1.2, len, 10), mat ?? c.m.dark, x, y, z, { rx: Math.PI / 2 });
  mesh(c, G.cyl(c, r * 0.6, r * 0.6, 0.12, 8), c.m.glow, x, y, z - len / 2 - 0.05, { rx: Math.PI / 2 });
  return new THREE.Vector3(x, y, z - len / 2 - 0.2);
}

/** Small wingman drone (also used by Omega and the Wingman buff) */
export function buildDrone(color: string, bodyColor = '#1f2937'): { group: THREE.Group; glow: THREE.MeshStandardMaterial; body: THREE.MeshStandardMaterial; geos: THREE.BufferGeometry[]; dispose(): void } {
  const geos: THREE.BufferGeometry[] = [];
  const group = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: bodyColor, metalness: 0.7, roughness: 0.35 });
  const glow = new THREE.MeshStandardMaterial({ color: '#0b0b0b', emissive: color, emissiveIntensity: 1.0, metalness: 0.2, roughness: 0.3 });
  const g = (x: THREE.BufferGeometry): THREE.BufferGeometry => { geos.push(x); return x; };
  const core = new THREE.Mesh(g(new THREE.SphereGeometry(0.2, 12, 8)), body);
  core.castShadow = true;
  group.add(core);
  const eye = new THREE.Mesh(g(new THREE.SphereGeometry(0.08, 8, 6)), glow);
  eye.position.set(0, 0, -0.18);
  group.add(eye);
  const wg = g(new THREE.BoxGeometry(0.7, 0.03, 0.22));
  const wl = new THREE.Mesh(wg, body); wl.position.set(-0.4, 0, 0.05); group.add(wl);
  const wr = new THREE.Mesh(wg, body); wr.position.set(0.4, 0, 0.05); group.add(wr);
  const tip = g(new THREE.BoxGeometry(0.08, 0.05, 0.1));
  const tips = [-0.72, 0.72].map((x) => { const t = new THREE.Mesh(tip, glow); t.position.set(x, 0, 0.05); group.add(t); return t; });
  tips.forEach((t) => { t.castShadow = false; });
  return { group, glow, body, geos, dispose: () => { geos.forEach((g) => g.dispose()); body.dispose(); glow.dispose(); } };
}

// ─────────────────────────────────────────────────────────────────────────────
//  Ship builders — each returns { muzzles, span } and registers parts into ctx
// ─────────────────────────────────────────────────────────────────────────────

type Builder = (c: BuildCtx) => { muzzles: THREE.Vector3[]; span: number };

const buildVanguard: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.4], [0.16, -2.0], [0.36, -1.1], [0.46, -0.1], [0.4, 0.9], [0.28, 1.7], [0.2, 2.0]]), c.m.body);
  cockpit(c, 0, 0.22, -0.5, 0.26, 0.24, 0.62);
  const w = wing(c, [[0.3, -0.1], [2.7, 1.9], [0.45, 2.0], [0.3, 1.4]], 0.09, 0.05);
  mesh(c, w, c.m.body, 0, 0, 0);
  mesh(c, w, c.m.body, 0, 0, 0, { sx: -1 });
  const stripe = wing(c, [[0.4, 0.2], [2.5, 1.75], [2.35, 1.82], [0.5, 0.5]], 0.03, 0);
  mesh(c, stripe, c.m.accent, 0, 0.06, 0);
  mesh(c, stripe, c.m.accent, 0, 0.06, 0, { sx: -1 });
  mesh(c, G.box(c, 0.06, 0.04, 0.9), c.m.glow, 2.45, 0, 1.55, { rz: -0.78 });
  mesh(c, G.box(c, 0.06, 0.04, 0.9), c.m.glow, -2.45, 0, 1.55, { rz: 0.78 });
  const tail = wing(c, [[0.15, 1.2], [0.9, 2.1], [0.2, 2.1]], 0.05, 0.03);
  mesh(c, tail, c.m.accent, 0, 0.3, 0, { rz: 0.5 });                    // twin tail fins, mirrored pair
  mesh(c, tail, c.m.accent, 0, 0.3, 0, { rz: Math.PI - 0.5 });
  const mz1 = cannon(c, 0.42, -0.04, -1.6, 1.0);
  const mz2 = cannon(c, -0.42, -0.04, -1.6, 1.0);
  thruster(c, 0.27, 0, 1.95, 0.17, 0.15);
  thruster(c, -0.27, 0, 1.95, 0.17, -0.15);
  return { muzzles: [mz1, mz2], span: 2.8 };
};

const buildViper: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.6], [0.1, -2.2], [0.26, -1.3], [0.33, -0.2], [0.3, 0.9], [0.22, 2.0], [0.14, 2.4]]), c.m.body);
  cockpit(c, 0, 0.17, -0.9, 0.17, 0.16, 0.55);
  // forward-swept main wings
  const w = wing(c, [[0.22, 1.1], [2.35, -1.9], [2.5, -1.5], [0.28, 1.5]], 0.05, 0.03);
  mesh(c, w, c.m.body);
  mesh(c, w, c.m.body, 0, 0, 0, { sx: -1 });
  const stripe = wing(c, [[0.4, 0.9], [2.2, -1.6], [2.25, -1.4], [0.5, 1.0]], 0.02, 0);
  mesh(c, stripe, c.m.accent, 0, 0.04, 0);
  mesh(c, stripe, c.m.accent, 0, 0.04, 0, { sx: -1 });
  // canards
  const cd = wing(c, [[0.12, -1.0], [0.8, -1.55], [0.14, -1.3]], 0.03, 0.02);
  mesh(c, cd, c.m.accent);
  mesh(c, cd, c.m.accent, 0, 0, 0, { sx: -1 });
  // twin tail fins
  const fin = wing(c, [[0, 0], [1.0, 0.6], [1.1, 0.3], [0.1, -0.3]], 0.04, 0.02);
  mesh(c, fin, c.m.body, 0.12, 0.1, 1.3, { rx: -1.1 });
  mesh(c, fin, c.m.body, -0.12, 0.1, 1.3, { rx: -1.1, sx: -1 });
  const mz = cannon(c, 0, -0.1, -1.9, 0.9, 0.05);
  thruster(c, 0, 0, 2.35, 0.14);
  thruster(c, 0.3, 0, 1.9, 0.08);
  thruster(c, -0.3, 0, 1.9, 0.08);
  return { muzzles: [mz], span: 2.6 };
};

const buildTitan: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.2], [0.3, -1.8], [0.62, -0.8], [0.68, 0.6], [0.55, 1.7], [0.4, 2.2]]), c.m.body, 0, 0, 0, { sy: 0.8 });
  cockpit(c, 0, 0.4, 0.2, 0.32, 0.3, 0.6);
  for (const s of [-1, 1]) {
    // twin booms
    mesh(c, G.box(c, 0.42, 0.42, 4.3), c.m.body, s * 1.5, 0, 0.2);
    mesh(c, G.cyl(c, 0.21, 0.26, 0.6, 8), c.m.dark, s * 1.5, 0, -2.1, { rx: Math.PI / 2 });
    // armour plates
    mesh(c, G.box(c, 0.12, 0.5, 2.0), c.m.accent, s * 1.78, 0, 0.1);
    mesh(c, G.box(c, 0.6, 0.1, 1.2), c.m.accent, s * 1.0, 0.3, 0.6);
    // heavy cannons
    mesh(c, G.cyl(c, 0.14, 0.14, 2.2, 10), c.m.dark, s * 1.5, -0.05, -2.2, { rx: Math.PI / 2 });
    mesh(c, G.cyl(c, 0.09, 0.09, 0.3, 8), c.m.glow, s * 1.5, -0.05, -3.2, { rx: Math.PI / 2 });
    mesh(c, G.cyl(c, 0.2, 0.2, 0.25, 10), c.m.accent, s * 1.5, -0.05, -1.6, { rx: Math.PI / 2 });
    // connecting wing
    mesh(c, G.box(c, 1.3, 0.1, 1.3), c.m.body, s * 0.75, 0.05, 0.8);
    // side plates glow
    mesh(c, G.box(c, 0.03, 0.08, 1.6), c.m.glow, s * 1.85, 0.1, 0.1);
    thruster(c, s * 1.5, 0, 2.5, 0.2, s * 0.15);
  }
  mesh(c, G.box(c, 3.1, 0.1, 0.5), c.m.body, 0, 0.1, 1.75);
  mesh(c, G.box(c, 0.5, 0.5, 0.3), c.m.dark, 0, 0, 2.3, { rx: Math.PI / 4 });
  thruster(c, 0, 0, 2.45, 0.24);
  return { muzzles: [new THREE.Vector3(1.5, -0.05, -3.5), new THREE.Vector3(-1.5, -0.05, -3.5), new THREE.Vector3(0, -0.1, -2.4)], span: 3.9 };
};

const buildSolaris: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.9], [0.08, -2.4], [0.22, -1.4], [0.3, 0], [0.26, 1.2], [0.16, 2.2], [0.1, 2.5]]), c.m.body);
  cockpit(c, 0, 0.14, -0.9, 0.14, 0.13, 0.5);
  // 4 solar fins radiating at 45°
  const panel = G.box(c, 1.7, 0.03, 0.55);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * (Math.PI / 2);
    const p = mesh(c, panel, c.m.accent, Math.cos(a) * 1.2, Math.sin(a) * 0.5, 0.3, { rz: a, ry: 0.25 });
    p.rotation.z = a;
    p.rotation.y = -0.35 * Math.sign(Math.cos(a));
    mesh(c, G.box(c, 0.03, 0.03, 0.5), c.m.glow, Math.cos(a) * 2.0, Math.sin(a) * 0.85, 0.3);
  }
  // glowing ribs
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    mesh(c, G.box(c, 0.04, 0.06, 2.2), c.m.glow, s * 0.28, 0, -0.2);
  }
  // rotating halo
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
  cockpit(c, 0, 0.2, -0.2, 0.18, 0.15, 0.45);
  const w = wing(c, [[0.3, 0.3], [2.3, 1.2], [2.6, 0.9], [0.4, -0.6]], 0.07, 0.03);
  mesh(c, w, c.m.body);
  mesh(c, w, c.m.body, 0, 0, 0, { sx: -1 });
  const finG = wing(c, [[0.5, 0.1], [1.9, 0.6], [1.8, 0.85], [0.5, 0.45]], 0.02, 0);
  const fins: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) { // two mirrored pairs, stacked
    const s = i % 2 === 0 ? 1 : -1;
    fins.push(mesh(c, finG, c.m.fin, 0, 0.18 + Math.floor(i / 2) * 0.06, 0.1, { sx: s }));
  }
  c.animators.push((t) => { c.m.fin.opacity = 0.45 + Math.sin(t * 3) * 0.12; });
  const spk = wing(c, [[0, 0], [0.5, 1.0], [0.5, -0.2]], 0.05, 0.02);
  mesh(c, spk, c.m.accent, 0.25, 0.05, -0.4, { rx: -0.4 });
  mesh(c, spk, c.m.accent, -0.25, 0.05, -0.4, { rx: -0.4, sx: -1 });
  const mz1 = cannon(c, 0.5, -0.05, -1.3, 0.8, 0.05);
  const mz2 = cannon(c, -0.5, -0.05, -1.3, 0.8, 0.05);
  thruster(c, 0, 0, 1.9, 0.14);
  return { muzzles: [mz1, mz2], span: 2.7 };
};

const buildNova: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.3], [0.2, -1.8], [0.42, -0.5], [0.44, 0.8], [0.3, 1.9], [0.2, 2.2]]), c.m.body);
  cockpit(c, 0, 0.25, -0.3, 0.28, 0.24, 0.6);
  const orbs: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    mesh(c, G.box(c, 1.2, 0.12, 0.5), c.m.body, s * 1.1, 0, 0.3);
    mesh(c, G.sph(c, 0.3, 14, 10), c.m.accent, s * 2.1, 0, 0.1, { sz: 2.6 });
    mesh(c, G.tor(c, 0.36, 0.04, 24), c.m.dark, s * 2.1, 0, -0.4, { rx: 0 });
    mesh(c, G.tor(c, 0.36, 0.04, 24), c.m.dark, s * 2.1, 0, 0.6, { rx: 0 });
    const orb = mesh(c, G.sph(c, 0.24, 14, 10), c.m.glow, s * 2.5, 0.35, -0.6);
    orb.castShadow = false;
    orbs.push(orb);
    mesh(c, G.box(c, 0.05, 0.05, 1.3), c.m.glow, s * 2.1, 0.28, 0.2);
    thruster(c, s * 2.1, 0, 1.6, 0.16, s * 0.2);
  }
  mesh(c, G.box(c, 0.08, 0.06, 2.4), c.m.glow, 0, 0.4, 0.1);
  c.animators.push((t) => { orbs.forEach((o) => { o.position.y = 0.35 + Math.sin(t * 2) * 0.12; o.rotation.y = t; }); }); // both orbs bob in phase → the pair stays mirrored
  const mz = cannon(c, 0, -0.05, -1.9, 0.7, 0.06);
  thruster(c, 0, 0, 2.15, 0.2);
  return { muzzles: [mz], span: 5.0 };
};

const buildPhantom: Builder = (c) => {
  mesh(c, latheBody(c, [[0, -2.6], [0.08, -2.1], [0.2, -1.1], [0.27, 0], [0.22, 1.3], [0.12, 2.3]]), c.m.body);
  cockpit(c, 0, 0.13, -0.8, 0.13, 0.12, 0.5);
  // asymmetric blades (deliberate — the one ship in the roster that is not mirrored)
  const left = wing(c, [[0.2, 0.2], [3.0, 1.9], [3.2, 1.4], [0.25, -0.6]], 0.06, 0.03);
  const lm = mesh(c, left, c.m.body, 0, 0.1, 0, { rz: 0.18 });
  const right = wing(c, [[0.2, 0.6], [1.7, 1.3], [1.9, 0.9], [0.25, -0.2]], 0.06, 0.03);
  const rm = mesh(c, right, c.m.body, 0, 0.1, 0, { sx: -1, rz: -0.1 });
  mesh(c, wing(c, [[0.5, 0.5], [2.8, 1.75], [2.9, 1.55], [0.6, 0.2]], 0.02, 0), c.m.accent, 0, 0.16, 0, { rz: 0.18 });
  const trailMat = new THREE.MeshBasicMaterial({ color: c.m.glow.emissive.clone(), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  c.extraMats.push(trailMat);
  const trail = mesh(c, G.box(c, 0.16, 0.02, 3.2), trailMat, 0, 0, 3.4);
  trail.castShadow = false;
  c.animators.push((t, _dt, thrust) => {
    trail.scale.z = 0.6 + thrust * 0.8;
    trailMat.opacity = 0.3 + Math.sin(t * 12) * 0.08 + thrust * 0.2;
    lm.rotation.x = Math.sin(t * 1.3) * 0.06;
    rm.rotation.x = Math.sin(t * 1.3 + 1) * 0.06;
    trailMat.color.copy(c.m.glow.emissive);
  });
  const mz1 = cannon(c, 0.9, 0.08, -0.3, 0.5, 0.05);
  const mz2 = cannon(c, -0.55, 0.08, 0.2, 0.5, 0.05);
  thruster(c, 0.1, 0, 2.2, 0.13);
  thruster(c, -0.08, 0, 2.2, 0.1);
  return { muzzles: [mz1, mz2], span: 3.3 };
};

const buildVolt: Builder = (c) => {
  const hull = G.cyl(c, 0.22, 0.28, 4.4, 10);
  for (const s of [-1, 1]) {
    mesh(c, hull, c.m.body, s * 0.6, 0, 0, { rx: Math.PI / 2, sz: 0.8 });
    mesh(c, G.cyl(c, 0.07, 0.07, 1.6, 8), c.m.dark, s * 0.6, 0.02, -2.9, { rx: Math.PI / 2 }); // rails
    mesh(c, G.box(c, 0.06, 0.08, 1.2), c.m.glow, s * 0.6, 0.2, -1.0);
    const wg = wing(c, [[0.1, 0.2], [1.4, 1.2], [1.6, 0.9], [0.15, -0.4]], 0.05, 0.03);
    mesh(c, wg, c.m.accent, s * 0.6, 0, 0, { sx: s });
    thruster(c, s * 0.6, 0, 2.2, 0.15, s * 0.2);
  }
  for (const z of [-1.4, -0.2, 1.0]) mesh(c, G.box(c, 1.2, 0.12, 0.3), c.m.accent, 0, 0, z);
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
    // three orbit rings, mirror-symmetric about the centre plane: a mirrored pair + one upright ring
    const [rx, ry] = ([[Math.PI / 2 + 0.8, 0.6], [Math.PI / 2 + 0.8, -0.6], [Math.PI / 2 + 1.5, 0]] as const)[i];
    const o = mesh(c, G.tor(c, 0.85, 0.025, 48), c.m.accent, 0, 0, -0.1, { rx, ry });
    orbit.push(o);
  }
  // 4 small emitter pods on the ring
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    mesh(c, G.box(c, 0.3, 0.12, 0.3), c.m.dark, Math.cos(a) * 1.55, Math.sin(a) * 1.55, 0, { rz: a });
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
  cockpit(c, 0, 0.32, -1.0, 0.3, 0.26, 0.8);
  const main = wing(c, [[0.4, -0.3], [3.2, 2.3], [3.3, 2.8], [0.5, 2.4]], 0.1, 0.05);
  mesh(c, main, c.m.body);
  mesh(c, main, c.m.body, 0, 0, 0, { sx: -1 });
  const mid = wing(c, [[0.4, 0.4], [2.1, 1.9], [2.15, 2.2], [0.45, 1.6]], 0.08, 0.04);
  mesh(c, mid, c.m.accent, 0, 0.28, 0);
  mesh(c, mid, c.m.accent, 0, 0.28, 0, { sx: -1 });
  const back = wing(c, [[0.3, 1.5], [1.6, 3.0], [1.7, 3.3], [0.3, 2.6]], 0.07, 0.04);
  mesh(c, back, c.m.body, 0, -0.18, 0);
  mesh(c, back, c.m.body, 0, -0.18, 0, { sx: -1 });
  const vfin = wing(c, [[0, 0], [1.2, 0.5], [1.3, 0.2], [0.1, -0.5]], 0.05, 0.03);
  for (const s of [-1, 1]) mesh(c, vfin, c.m.accent, s * 0.35, 0.2, 1.6, { rx: -1.2, sx: s }); // mirrored V-fins
  for (const s of [-1, 1]) {
    mesh(c, G.box(c, 0.05, 0.05, 2.6), c.m.glow, s * 0.6, 0.2, 0.2);
    mesh(c, G.cyl(c, 0.12, 0.14, 1.4, 10), c.m.dark, s * 1.2, -0.05, -1.6, { rx: Math.PI / 2 });
    mesh(c, G.box(c, 0.03, 0.04, 1.0), c.m.glow, s * 3.05, 0, 2.3, { rz: -0.75 * s });
    thruster(c, s * 0.45, 0, 2.9, 0.17, s * 0.1);
  }
  mesh(c, G.cyl(c, 0.12, 0.12, 1.8, 10), c.m.dark, 0, 0.05, -2.9, { rx: Math.PI / 2 });
  mesh(c, G.cyl(c, 0.07, 0.07, 0.3, 8), c.m.glow, 0, 0.05, -3.75, { rx: Math.PI / 2 });
  return { muzzles: [new THREE.Vector3(0, 0.05, -3.9), new THREE.Vector3(1.2, -0.05, -2.4), new THREE.Vector3(-1.2, -0.05, -2.4)], span: 6.6 };
};

const BUILDERS: Record<string, Builder> = {
  vanguard: buildVanguard, viper: buildViper, titan: buildTitan, solaris: buildSolaris, frostbite: buildFrostbite,
  nova: buildNova, phantom: buildPhantom, volt: buildVolt, astral: buildAstral, omega: buildOmega,
};

// shared hologram materials (locked ships — also used by the Codex gallery for undiscovered hazards)
export const HOLO = new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false });
export const HOLO_WIRE = new THREE.MeshBasicMaterial({ color: '#7dd3fc', wireframe: true, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });

/** Build a procedural ship. Disposing the result releases all geometries & materials it owns. */
export function buildShip(shipId: string, colors: ShipColorsTuple): ShipVisual {
  const root = new THREE.Group();
  const m = createMaterials(colors);
  const c: BuildCtx = { root, m, geos: [], extraMats: [], thrusters: [], animators: [] };
  const builder = BUILDERS[shipId] ?? buildVanguard;
  const { muzzles, span } = builder(c);

  // wireframe overlays for the hologram (locked) look
  const wires: THREE.Mesh[] = [];
  const targets: THREE.Mesh[] = [];
  root.traverse((o) => { if (o instanceof THREE.Mesh && o.material !== m.thruster && o.material !== m.fin) targets.push(o); });
  for (const t of targets) {
    const w = new THREE.Mesh(t.geometry, HOLO_WIRE);
    w.visible = false;
    t.add(w);
    wires.push(w);
  }

  const exhaust = c.thrusters.map((th) => th.anchor.clone());
  return {
    group: root,
    muzzles,
    exhaust,
    span,
    setColors(cols) {
      m.body.color.set(cols[0]);
      m.accent.color.set(cols[1]);
      m.glow.emissive.set(cols[2]);
      m.thruster.color.set(cols[2]);
      m.fin.color.set(cols[2]);
      m.fin.emissive.set(cols[2]);
    },
    setLocked(locked) {
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || wires.includes(o)) return;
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
      [m.body, m.accent, m.dark].forEach((mm) => { mm.transparent = t; mm.opacity = a; mm.depthWrite = a > 0.5; });
      m.glass.transparent = true; m.glass.opacity = Math.min(a, 0.95); m.glass.depthWrite = a > 0.5;
      m.fin.transparent = true; m.fin.opacity = 0.55 * a;
      m.thruster.opacity = 0.38 * a;
      m.glow.transparent = t; m.glow.opacity = a; m.glow.depthWrite = a > 0.5;
    },
    update(t, dt, thrust) {
      for (const th of c.thrusters) {
        const flick = 1 + Math.sin(t * 30 + th.base * 10) * 0.08;
        th.mesh.scale.set(flick, flick, (0.9 + thrust * 0.9) * flick);
      }
      for (const a of c.animators) a(t, dt, thrust);
    },
    dispose() {
      wires.forEach((w) => w.parent?.remove(w));
      c.geos.forEach((g) => g.dispose());
      Object.values(m).forEach((mm) => mm.dispose());
      c.extraMats.forEach((mm) => mm.dispose());
    },
  };
}
