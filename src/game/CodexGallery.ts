import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { BuffId, ObstacleKind, ShipColorsTuple, ShipId } from '../types';
import { SHIPS } from '../data/ships';
import { buildShip, type ShipVisual } from './ShipFactory';
import { BOSS_DEFS, WEAK_PER_TIER, maxTierOf } from '../data/bosses';
import { CODEX_KEYS } from '../data/codex';
import { HAZARDS } from '../data/obstacles';
import { BUFFS } from '../data/buffs';
import { HOLO, HOLO_WIRE } from './ShipFactory';
import type { Obstacle, ObstacleFactory } from './ObstacleFactory';
import type { PickupSystem } from './PickupSystem';
import { clamp, damp } from './constants';
import { makeContactShadowTexture, makeGlowSprite, makeHexGridTexture } from './TextureGenerator';

/**
 * Codex gallery — the catalogue's pictures and its 3D viewer.
 *
 * Every picture is a snapshot of the real procedural model (built by the same code the game uses), so a
 * Codex entry always looks exactly like the thing the player meets in a run. Nothing is loaded from disk:
 * no broken link, no asset to ship. Undiscovered hazards are shown as a hologram with the very materials
 * the Hangar uses for locked ships.
 *
 *   CodexPreview  one model prepared for display (hologram switch + idle animation mirroring the game)
 *   CodexThumbs   background "photographer": renders thumbnails one small frame at a time, caches data URLs
 *   CodexViewer   interactive turntable (drag = rotate, wheel / pinch = zoom) for the detail page
 */

// ── keys ────────────────────────────────────────────────────────────────────

/** The live engine's factories — the only place the real models come from. */
export interface GallerySources { obstacles: ObstacleFactory; pickups: PickupSystem }

export type CodexSubject =
  | { type: 'hazard'; kind: ObstacleKind } // 12 hazards (key = kind)
  | { type: 'boss'; variant: number }      // 4 bosses (key = `boss:<variant id>`)
  | { type: 'buff'; id: BuffId }           // 20 buffs (key = `buff:<id>`)
  | { type: 'ship'; id: ShipId; colors: ShipColorsTuple | null }; // Armada pictures (key = shipThumbKey)

export const BUFF_KEYS: string[] = BUFFS.map((b) => `buff:${b.id}`);
const bossFactoryKey = (variant: number): string => `boss:${variant}`;

/** Picture key of a ship. With `colors` (an owned ship in the player's paint) the colours are part of the key,
 *  so repainting the ship photographs a fresh picture; without (the locked hologram) the paint is irrelevant. */
export function shipThumbKey(id: ShipId, colors?: ShipColorsTuple): string {
  return `ship:${id}${colors ? `:${colors.map((c) => c.slice(1).toLowerCase()).join('')}` : ''}`;
}
const SHIP_KEY_RE = /^ship:([a-z]+)(?::([0-9a-f]{18}))?$/;

export function codexSubjectOf(key: string): CodexSubject | null {
  if (key.startsWith('buff:')) {
    const id = key.slice(5) as BuffId;
    return BUFFS.some((b) => b.id === id) ? { type: 'buff', id } : null;
  }
  if (key.startsWith('boss:')) {
    const variant = BOSS_DEFS.findIndex((b) => `boss:${b.id}` === key);
    return variant >= 0 ? { type: 'boss', variant } : null;
  }
  const ship = SHIP_KEY_RE.exec(key);
  if (ship) {
    const id = ship[1] as ShipId;
    if (!SHIPS.some((s) => s.id === id)) return null;
    const hex = ship[2];
    const colors = hex ? ([0, 6, 12].map((i) => `#${hex.slice(i, i + 6)}`) as ShipColorsTuple) : null;
    return { type: 'ship', id, colors };
  }
  return HAZARDS.some((h) => h.kind === key) ? { type: 'hazard', kind: key as ObstacleKind } : null;
}

// ── shared helpers ──────────────────────────────────────────────────────────

/** spawnBoss() scales bosses by this (Boss.ts keeps its own copy) */
const BOSS_SCALE = 1.55;
const FOV = 34;
/** age (s) a model is posed at for its picture: laser-gate beam on, mine lamp lit */
const THUMB_POSE = 2.0;
/** backdrop colour behind hologram pictures (additive materials need something to add onto) */
const THUMB_BG = new THREE.Color('#0a1322');
/** ship pictures sit on a deep hangar studio backdrop so metallic panels, shadows, and afterburners read cleanly */
const SHIP_BG = new THREE.Color('#0f1a2e');

type View = { az: number; el: number };
const VIEW_DEFAULT: View = { az: 0.55, el: 0.32 };
const VIEW_BOSS: View = { az: 0.45, el: 0.55 };
const VIEW_BUFF: View = { az: 0.5, el: 0.35 };
const VIEW_SHIP: View = { az: 2.32, el: 0.30 }; // forward-right 3/4 Hangar hero view showing cockpit, wings & rear jets
const VIEW_BY_KIND: Record<string, View> = {
  comet: { az: 1.15, el: 0.2 }, // side-on so the tail shows
  satellite: { az: 0.9, el: 0.3 },
  gate: { az: 0.35, el: 0.25 },
  drone: { az: 0.3, el: 0.2 },
};
function viewOf(key: string, subject: CodexSubject): View {
  if (subject.type === 'boss') return VIEW_BOSS;
  if (subject.type === 'buff') return VIEW_BUFF;
  if (subject.type === 'ship') return VIEW_SHIP;
  return VIEW_BY_KIND[key] ?? VIEW_DEFAULT;
}

/** Put the camera at a 3/4 view that fits a sphere of `radius` centred on `center`; returns the distance. */
function frameCamera(camera: THREE.PerspectiveCamera, center: THREE.Vector3, radius: number, view: View, margin: number): number {
  const vHalf = THREE.MathUtils.degToRad(camera.fov) / 2;
  const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
  const d = Math.max(radius / Math.sin(vHalf), radius / Math.sin(hHalf)) * margin;
  camera.position.set(Math.sin(view.az) * Math.cos(view.el), Math.sin(view.el), Math.cos(view.az) * Math.cos(view.el)).multiplyScalar(d).add(center);
  camera.lookAt(center);
  return d;
}

/** Lights + environment reflection, mirroring the Hangar (Environment.ts) so metals read the same. */
function createRig(renderer: THREE.WebGLRenderer): { scene: THREE.Scene; pmrem: THREE.PMREMGenerator; envTex: THREE.Texture; under: THREE.PointLight; rimDir: THREE.DirectionalLight } {
  const scene = new THREE.Scene();
  const ambient = new THREE.AmbientLight('#1b2a44', 0.5);
  const hemi = new THREE.HemisphereLight('#4f7fb8', '#0b1020', 0.55);
  const key = new THREE.DirectionalLight('#bcd8ff', 1.0);
  key.position.set(6, 10, 8);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 36;
  key.shadow.camera.left = -6;
  key.shadow.camera.right = 6;
  key.shadow.camera.top = 6;
  key.shadow.camera.bottom = -6;
  key.shadow.bias = -0.0005;
  key.shadow.radius = 4;
  const rimDir = new THREE.DirectionalLight('#7dd3fc', 0.95);
  rimDir.position.set(-4, 7, -9);
  const rim = new THREE.PointLight('#38bdf8', 4, 22, 1.6);
  rim.position.set(0, 1.5, 2.5);
  // off by default: switched on for ship pictures only (a soft under-light like the Hangar platform)
  const under = new THREE.PointLight('#7dd3fc', 0, 16, 1.6);
  under.position.set(0, -1.5, 5);
  scene.add(ambient, hemi, key, rimDir, rim, under);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envTex = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  scene.environment = envTex;
  scene.environmentIntensity = 0.95;
  return { scene, pmrem, envTex, under, rimDir };
}

// ── one model, prepared for display ────────────────────────────────────────

export class CodexPreview {
  readonly root = new THREE.Group(); // fixed frame the camera is aimed at; the model animates inside it
  readonly key: string;
  readonly subject: CodexSubject;
  /** bounding sphere & box of the model in the root frame — camera framing & platform placement */
  readonly radius: number;
  readonly center = new THREE.Vector3();
  readonly min = new THREE.Vector3();
  private readonly obstacle: Obstacle | null; // hazards & bosses
  private readonly ship: ShipVisual | null = null;       // ships: owns its geometry, materials and hologram switch
  private readonly holder: THREE.Object3D | null = null; // buff pickup: spinning core
  private readonly ring: THREE.Mesh | null = null;        // buff pickup: orbiting ring
  private readonly wires: THREE.Mesh[] = [];   // hologram wireframe overlays (hidden until setHolo)
  private readonly sprites: { s: THREE.Sprite; vis: boolean }[] = [];
  private readonly meshes: THREE.Mesh[] = [];
  /** laser-gate beam (gallery-only extra; in-game Fx draws it) */
  private beam: THREE.Mesh | null = null;
  private beamCore: THREE.Mesh | null = null;
  private beamMat: THREE.MeshBasicMaterial | null = null;
  private beamCoreMat: THREE.MeshBasicMaterial | null = null;
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private age = 0;
  private shipThrust = 0.4;
  private holoOn = false;
  get holo(): boolean { return this.holoOn; }

  private constructor(key: string, subject: CodexSubject, model: THREE.Object3D, obstacle: Obstacle | null, ship: ShipVisual | null = null) {
    this.key = key;
    this.subject = subject;
    this.obstacle = obstacle;
    this.ship = ship;
    this.root.add(model);

    if (subject.type === 'hazard' && subject.kind === 'gate' && obstacle) this.buildGateBeam(obstacle);
    if (subject.type === 'buff') {
      const [h, r] = model.children;
      this.holder = h ?? null;
      this.ring = r instanceof THREE.Mesh ? r : null;
    }

    // hologram bookkeeping: wireframe overlays on every mesh (hidden until setHolo), sprites dimmed out.
    // collect first, add afterwards — adding children while traversing would visit them forever
    const meshes: THREE.Mesh[] = [];
    model.traverse((o) => {
      if (o instanceof THREE.Mesh) meshes.push(o);
      else if (o instanceof THREE.Sprite) this.sprites.push({ s: o, vis: o.visible });
    });
    for (const o of meshes) {
      this.meshes.push(o);
      // a ship brings its own wireframe overlays (ShipFactory) — adding a second set would double the hologram lines
      if (o.userData.keepMat || subject.type === 'ship') continue;
      const w = new THREE.Mesh(o.geometry, HOLO_WIRE);
      w.visible = false;
      w.userData.wire = true;
      o.add(w);
      this.wires.push(w);
    }

    // bounds from meshes only — sprites are glow quads and would blow the frame up
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const m of this.meshes) box.expandByObject(m);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    this.center.copy(sphere.center);
    this.radius = Math.max(0.5, sphere.radius);
    this.min.copy(box.min);
  }

  /** `tier` (bosses only) = which MK to show: the model carries that tier's number of live weak points. */
  static build(key: string, src: GallerySources, tier = 1): CodexPreview {
    const subject = codexSubjectOf(key);
    if (!subject) throw new Error(`CodexPreview: unknown key "${key}"`);
    if (subject.type === 'buff') return new CodexPreview(key, subject, src.pickups.buildPreview(subject.id), null);
    if (subject.type === 'ship') {
      const def = SHIPS.find((s) => s.id === subject.id)!;
      const v = buildShip(def.id, subject.colors ?? def.defaultColors); // an owned ship in the player's paint
      return new CodexPreview(key, subject, v.group, null, v);
    }
    const o = src.obstacles.buildPreview(subject.type === 'boss' ? bossFactoryKey(subject.variant) : subject.kind);
    if (subject.type === 'boss') {
      // as spawnBoss() leaves it: ×1.55 and the tier's weak points live (3 at MK-I, 4 at MK-II–III, 5 at MK-IV+)
      const nodes = WEAK_PER_TIER(Math.max(1, Math.min(maxTierOf(subject.variant), tier)));
      o.weak.forEach((w, i) => { w.alive = i < nodes; w.mesh.visible = i < nodes; w.mesh.scale.setScalar(w.baseScale * BOSS_SCALE); });
      o.group.scale.setScalar(BOSS_SCALE);
    }
    return new CodexPreview(key, subject, o.group, o);
  }

  /** Two pylons with a beam between them, cycling like in-game: warning 1.2 s → beam 1.5 s → off 0.9 s. */
  private buildGateBeam(o: Obstacle): void {
    const a = o.parts.pylonA, b = o.parts.pylonB;
    if (a && b) {
      a.position.set(-2.4, 0, 0); b.position.set(2.4, 0, 0); // a horizontal gate (spawnGate with a = 0)
      a.rotation.y = b.rotation.y = Math.PI / 2;
    }
    const len = 4.3;
    const geo = new THREE.CylinderGeometry(0.09, 0.09, len, 10, 1, true);
    const coreGeo = new THREE.CylinderGeometry(0.035, 0.035, len, 6, 1, true);
    this.beamMat = new THREE.MeshBasicMaterial({ color: '#f43f5e', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.beamCoreMat = new THREE.MeshBasicMaterial({ color: '#ffe4e6', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.ownedGeos.push(geo, coreGeo);
    this.ownedMats.push(this.beamMat, this.beamCoreMat);
    this.beam = new THREE.Mesh(geo, this.beamMat);
    this.beamCore = new THREE.Mesh(coreGeo, this.beamCoreMat);
    for (const m of [this.beam, this.beamCore]) {
      m.rotation.z = Math.PI / 2; // axis along x, between the pylons
      m.userData.keepMat = true;  // keeps its own colour through a hologram switch
      o.group.add(m);
    }
  }

  /** Swap between the real materials and the Hangar's locked-ship hologram. */
  setHolo(on: boolean): void {
    if (on === this.holoOn) return;
    this.holoOn = on;
    if (this.ship) { this.ship.setLocked(on); return; } // the Hangar's own locked-ship hologram
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.wire || o.userData.keepMat) return;
      if (on) {
        o.userData.mat = o.userData.mat ?? o.material;
        o.material = HOLO;
      } else if (o.userData.mat !== undefined) {
        o.material = o.userData.mat as THREE.Material | THREE.Material[];
        delete o.userData.mat;
      }
    });
    for (const w of this.wires) w.visible = on;
    for (const { s, vis } of this.sprites) s.visible = on ? false : vis;
    if (this.beam && this.beamCore && this.beamMat && this.beamCoreMat) {
      // the hologram keeps a faint static line instead of the cycling laser
      this.beamMat.opacity = on ? 0.3 : 0;
      this.beam.scale.set(0.5, 1, 0.5);
      this.beam.visible = on;
      this.beamCore.visible = false;
    }
  }

  /** Jump to time `t` of the idle animation (used for pictures). */
  pose(t: number, thrust = 0.4): void { this.age = t; this.shipThrust = thrust; this.update(0); }

  /** Idle animation, mirroring Combat.updateObstacles / Boss.updateBoss / PickupSystem.update. */
  update(dt: number): void {
    this.age += dt;
    const t = this.age;
    const s = this.subject;
    if (this.ship) { this.ship.update(t, dt, this.shipThrust); return; } // thruster flicker, as in the Hangar
    if (s.type === 'buff') {
      if (this.holder) this.holder.rotation.y += dt * 2.2;
      if (this.ring) { this.ring.rotation.x = t * 1.8; this.ring.rotation.y = t * 1.2; }
      this.root.position.y = Math.sin(t * 3) * 0.15;
      return;
    }
    const o = this.obstacle;
    if (!o) return;
    const g = o.group, p = o.parts;
    const live = !this.holoOn; // holograms animate their shape only — never a shared material
    if (s.type === 'boss') {
      // Boss.updateBoss idle: heavy sway + the variant's articulated mechanical animation
      g.rotation.z = -Math.cos(t * 0.45) * 0.12;
      const radar = p.radar; if (radar) radar.rotation.y += dt * 1.4;
      const shieldL = p.shieldL; if (shieldL) shieldL.rotation.z = Math.sin(t * 1.8) * 0.16;
      const shieldR = p.shieldR; if (shieldR) shieldR.rotation.z = -Math.sin(t * 1.8) * 0.16;
      const halo = p.halo; if (halo) halo.rotation.z += dt * 0.8;
      const innerRing = p.innerRing; if (innerRing) innerRing.rotation.z -= dt * 1.05;
      const c0 = p.corona0; if (c0) c0.rotation.z += dt * 0.5;
      const c1 = p.corona1; if (c1) c1.rotation.z -= dt * 0.35;
      for (let i = 0; i < 4; i++) {
        const petal = p[`petal${i}`];
        if (petal) petal.rotation.x = Math.sin(t * 1.6 + i * 0.8) * 0.14;
      }
      const jawL = p.jawL; if (jawL) jawL.rotation.y = -Math.abs(Math.sin(t * 2.2)) * 0.18;
      const jawR = p.jawR; if (jawR) jawR.rotation.y = Math.abs(Math.sin(t * 2.2)) * 0.18;
      const sA = p.spineA; if (sA) sA.position.x = Math.sin(t * 1.4) * 0.5;
      const sB = p.spineB; if (sB) sB.position.x = Math.sin(t * 1.4 + 0.8) * 1.0;
      const tailRing = p.tailRing; if (tailRing) {
        tailRing.position.x = sB ? sB.position.x : 0;
        tailRing.rotation.z += dt * 1.2;
      }
      return;
    }
    if (s.type !== 'hazard') return;
    switch (s.kind) {
      case 'gate': {
        if (!live || !this.beam || !this.beamCore || !this.beamMat || !this.beamCoreMat) break;
        const cyc = t % 3.6;
        this.beam.visible = this.beamCore.visible = cyc < 2.7;
        if (cyc < 1.2) { // warning: a thin dim line
          this.beam.scale.set(0.3, 1, 0.3);
          this.beamMat.opacity = 0.2 + Math.sin(t * 25) * 0.08;
          this.beamCore.visible = false;
        } else { // beam on, flickering like the boss beams
          this.beam.scale.set(1, 1, 1);
          this.beamMat.opacity = 0.8 + Math.sin(t * 60) * 0.15;
          this.beamCoreMat.opacity = 0.9;
        }
        break;
      }
      case 'comet': // spin only the rock — the tail must keep pointing back
        (p.body as THREE.Mesh).rotation.y += dt * 4;
        (p.crust as THREE.Mesh).rotation.y -= dt * 2;
        break;
      case 'drone': { // hovering hunter: bob, weave, keep its eye roughly on the camera
        g.position.y = Math.sin(t * 1.6) * 0.08;
        g.rotation.y = Math.sin(t * 1.1) * 0.35;
        g.rotation.z = Math.sin(t * 0.9) * 0.08;
        const eye = p.eye as THREE.Mesh | undefined;
        if (eye && live) (eye.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.4 + Math.sin(t * 3) * 0.3;
        break;
      }
      case 'anomaly':
        g.children.forEach((c, i) => { c.rotation.x += dt * (0.8 + i * 0.4); c.rotation.y += dt * 0.6; });
        g.scale.setScalar(1 + Math.sin(t * 2) * 0.08);
        break;
      case 'mine': {
        g.rotation.z += dt * 0.6;
        const light = p.light as THREE.Mesh | undefined;
        if (light && live) (light.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(t * 7) > 0 ? 3.5 : 0.2;
        break;
      }
      case 'satellite':
        g.rotation.y += dt * 0.9;
        g.rotation.z += dt * 0.35;
        break;
      default: // rocks, crystal, magma, iron: slow tumble (Spawner spin range)
        g.rotation.x += 0.35 * dt;
        g.rotation.y += 0.5 * dt;
        if (s.kind === 'magma' && p.body && live) {
          ((p.body as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = 1.4 + Math.sin(t * 5) * 0.5;
        }
    }
  }

  /** Releases only what the preview owns (the gate beam); geometry & materials stay factory-owned. */
  dispose(): void {
    this.root.parent?.remove(this.root);
    this.ownedGeos.forEach((g) => g.dispose());
    this.ownedMats.forEach((m) => m.dispose());
    this.ship?.dispose(); // a ship owns its geometry & materials (hazard models stay factory-owned)
  }
}

// ── thumbnails (background photographer) ───────────────────────────────────

type ThumbEntry = { key: string; holo: boolean };
const THUMB_PX = 256;
/** ms between two renders: one small frame at a time so the Hangar never stutters */
const THUMB_INTERVAL = 90;

export class CodexThumbs {
  private cache = new Map<string, string | null>();
  private queue: ThumbEntry[] = [];
  private queued = new Set<string>();
  private timer: number | null = null;
  private sources: GallerySources | null = null;
  private failed = false;
  private renderer: THREE.WebGLRenderer | null = null;
  private rig: ReturnType<typeof createRig> | null = null;
  private halo: THREE.Sprite | null = null;
  private haloMat: THREE.SpriteMaterial | null = null;
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 200);
  private previews = new Map<string, CodexPreview>();
  private listeners = new Set<() => void>();

  private static id(key: string, holo: boolean): string { return `${holo ? 'holo' : 'real'}:${key}`; }

  /** Hand over the live factories; queued requests start rendering once this is set. */
  bind(sources: GallerySources): void { this.sources = sources; this.pump(); }

  get(key: string, holo = false): string | null { return this.cache.get(CodexThumbs.id(key, holo)) ?? null; }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  };

  /** Queue a thumbnail for background rendering (no-op when cached or already queued). */
  request(key: string, holo = false): void {
    if (this.failed || codexSubjectOf(key) === null) return;
    const id = CodexThumbs.id(key, holo);
    if (this.cache.has(id) || this.queued.has(id)) return;
    this.queued.add(id);
    this.queue.push({ key, holo });
    this.pump();
  }

  /** Warm the catalogue in the background: every hazard / boss (also used by the Tactical-Scan card) then every buff. */
  warm(): void {
    for (const k of CODEX_KEYS) this.request(k, false);
    for (const k of BUFF_KEYS) this.request(k, false);
  }

  private pump(): void {
    if (this.timer !== null || this.queue.length === 0 || !this.sources || this.failed) return;
    this.timer = window.setTimeout(() => { this.timer = null; this.tick(); }, THUMB_INTERVAL);
  }

  private tick(): void {
    const item = this.queue.shift();
    if (!item) { this.teardown(); return; }
    const id = CodexThumbs.id(item.key, item.holo);
    this.queued.delete(id);
    try {
      this.render(item);
    } catch (err) {
      console.warn('[Codex] thumbnail renderer unavailable — falling back to icons', err);
      this.cache.set(id, null);
      this.failed = true;
      this.queue.length = 0;
      this.queued.clear();
      this.teardown();
    }
    this.notify();
    // done for now → free the GL context; a fresh one is created when more thumbnails are requested
    if (this.queue.length === 0 || this.failed) this.teardown(); else this.pump();
  }

  private render({ key, holo }: ThumbEntry): void {
    const id = CodexThumbs.id(key, holo);
    if (this.cache.has(id) || !this.sources) return;
    if (!this.renderer || !this.rig) {
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(1);
      renderer.setSize(THUMB_PX, THUMB_PX, false);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.95;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer = renderer;
      this.rig = createRig(renderer);
      this.haloMat = new THREE.SpriteMaterial({
        map: makeGlowSprite(),
        color: '#38bdf8',
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
      this.halo = new THREE.Sprite(this.haloMat);
      this.halo.visible = false;
      this.rig.scene.add(this.halo);
    }
    let preview = this.previews.get(key);
    if (!preview) {
      const subject = codexSubjectOf(key);
      if (subject?.type === 'ship') {
        // a repaint gives the same ship a new key: release the previous picture's model instead of keeping both
        for (const [k, old] of this.previews) {
          if (k !== key && k.startsWith(`ship:${subject.id}`)) { old.dispose(); this.previews.delete(k); }
        }
      }
      preview = CodexPreview.build(key, this.sources);
      this.previews.set(key, preview);
    }
    const isShip = preview.subject.type === 'ship';
    preview.setHolo(holo);
    preview.pose(holo ? 0 : THUMB_POSE, isShip && !holo ? 0.85 : 0.4);
    preview.root.updateMatrixWorld(true);
    this.rig.scene.add(preview.root);
    // ships get a tighter hero 3/4 frame so upgraded hull panels, wings & afterburners fill the card
    frameCamera(this.camera, preview.center, preview.radius * (isShip ? 0.78 : 1), viewOf(key, preview.subject), isShip ? 0.98 : 1.06);
    if (this.halo && this.haloMat) {
      const subj = preview.subject;
      if (subj.type === 'ship' && !holo) {
        const glowHex = subj.colors?.[2] ?? SHIPS.find((s) => s.id === subj.id)?.defaultColors[2] ?? '#38bdf8';
        this.haloMat.color.set(glowHex);
        this.halo.position.copy(preview.center).sub(this.camera.position).normalize().multiplyScalar(preview.radius * 0.9).add(preview.center);
        this.halo.scale.setScalar(preview.radius * 2.5);
        this.halo.visible = true;
      } else {
        this.halo.visible = false;
      }
    }
    this.renderer.setClearColor(isShip ? SHIP_BG : THUMB_BG, holo || isShip ? 1 : 0); // real hazards keep a transparent backdrop
    this.rig.under.intensity = isShip ? 1.35 : 0;
    // the Hangar's hologram materials are shared singletons: a ship's many thin wireframes merge into a white
    // blob at picture size, so for this one synchronous render the picture keeps only the translucent fill; the
    // Hangar's values are restored right after
    const holoOpacity = HOLO.opacity, wireOpacity = HOLO_WIRE.opacity;
    if (isShip && holo) { HOLO.opacity = 0.34; HOLO_WIRE.opacity = 0; } // the ghost fill alone: the dense wireframe only reads as a white blob at this size
    const exposure = this.renderer.toneMappingExposure;
    if (isShip && !holo) this.renderer.toneMappingExposure = 1.18; // crisp PBR contrast without blowing out metallic panel seams
    this.renderer.render(this.rig.scene, this.camera);
    this.renderer.toneMappingExposure = exposure;
    HOLO.opacity = holoOpacity; HOLO_WIRE.opacity = wireOpacity;
    this.rig.under.intensity = 0;
    if (this.halo) this.halo.visible = false;
    const url = this.renderer.domElement.toDataURL('image/webp', 0.92);
    this.rig.scene.remove(preview.root);
    preview.setHolo(false);
    this.cache.set(id, url);
  }

  /** Render done for now: free the GL context (a fresh one is created when more thumbnails are requested). */
  private teardown(): void {
    if (this.halo) {
      this.halo.parent?.remove(this.halo);
      this.halo = null;
    }
    if (this.haloMat) {
      this.haloMat.dispose();
      this.haloMat = null;
    }
    if (this.rig) {
      this.rig.scene.environment = null;
      this.rig.envTex.dispose();
      this.rig.pmrem.dispose();
      this.rig.rimDir.dispose();
      this.rig = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer = null;
    }
  }

  private notify(): void { this.listeners.forEach((l) => l()); }
}
export const codexThumbs = new CodexThumbs();

/** models owned by the detail viewer — kept across viewer mounts so reopening the catalogue adds nothing */
const viewerPreviews = new Map<string, CodexPreview>();

// ── interactive turntable ──────────────────────────────────────────────────

const DRAG_YAW = 0.012, DRAG_PITCH = 0.008; // same drag sensitivity as the Hangar
const TURN_YAW = 0.5; // initial 3/4 angle

const CODEX_REFLECTOR_SHADER = {
  name: 'CodexReflectorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec2 vLocalUv;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vLocalUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    varying vec2 vLocalUv;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec4 base = texture2DProj(tDiffuse, vUv);
      float dist = length(vLocalUv - vec2(0.5)) * 2.0;
      float radialFade = smoothstep(1.0, 0.35, dist);
      vec3 col = mix(color, base.rgb * 0.85, 0.16 * radialFade);
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

/** Drag = rotate the model, scroll / pinch = zoom, idle = slow turn — the Hangar's controls. */
export class CodexViewer {
  private renderer: THREE.WebGLRenderer;
  private rig: ReturnType<typeof createRig>;
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 400);
  private turntable = new THREE.Group();
  private platform = new THREE.Group();
  private platformRings: THREE.Mesh[] = [];
  private hexPlane!: THREE.Mesh;
  private reflector: Reflector | null = null;
  private contactShadow!: THREE.Mesh;
  private current: CodexPreview | null = null;
  private target = new THREE.Vector3();
  private baseDist = 8;
  private yaw = 0; private pitch = 0.3; private dist = 8;
  private tYaw = 0; private tPitch = 0.3; private tDist = 8;
  private idle = 0;
  private dragging = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private lastPX = 0; private lastPY = 0;
  private raf = 0;
  private last = 0;
  private time = 0;
  private obs: ResizeObserver | null = null;
  private ac = new AbortController();
  private ownedGeos: THREE.BufferGeometry[] = [];
  private ownedMats: THREE.Material[] = [];
  private sources: GallerySources;

  constructor(private container: HTMLElement, sources: GallerySources) {
    this.sources = sources;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor('#000000', 0); // the CSS backdrop of the host shows through
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const el = renderer.domElement;
    el.style.touchAction = 'none';
    el.style.display = 'block';
    el.style.width = '100%';
    el.style.height = '100%';
    el.style.cursor = 'grab';
    container.appendChild(el);
    this.renderer = renderer;
    this.rig = createRig(renderer);
    this.rig.scene.add(this.camera, this.turntable, this.platform);
    this.buildPlatform();
    this.bindPointer(el);
    this.obs = new ResizeObserver(() => this.resize());
    this.obs.observe(container);
    this.resize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  private buildPlatform(): void {
    const G = (g: THREE.BufferGeometry): THREE.BufferGeometry => { this.ownedGeos.push(g); return g; };
    const M = <T extends THREE.Material>(m: T): T => { this.ownedMats.push(m); return m; };
    // a smaller sibling of the Hangar platform (Environment.ts): disc, planar reflector, contact shadow, hex grid, three matte rings
    const disc = new THREE.Mesh(
      G(new THREE.CylinderGeometry(3.4, 3.9, 0.32, 56)),
      M(new THREE.MeshStandardMaterial({ color: '#0D141F', metalness: 0.4, roughness: 0.55, emissive: '#73B3CE', emissiveIntensity: 0.02 })),
    );
    disc.receiveShadow = true;
    disc.position.y = -0.16;
    this.platform.add(disc);

    const reflector = new Reflector(new THREE.CircleGeometry(3.36, 48), {
      clipBias: 0.003,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x0d141f,
      multisample: Math.min(2, this.renderer.capabilities.maxSamples || 0),
      shader: CODEX_REFLECTOR_SHADER,
    });
    const origBeforeRender = reflector.onBeforeRender;
    reflector.onBeforeRender = (renderer, s, camera, geometry, material, group) => {
      if (!this.platform.visible || !!s.overrideMaterial) return;
      origBeforeRender.call(reflector, renderer, s, camera, geometry, material, group);
    };
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.y = 0.002;
    this.reflector = reflector;
    this.platform.add(reflector);

    this.contactShadow = new THREE.Mesh(
      G(new THREE.PlaneGeometry(4.4, 4.4)),
      M(new THREE.MeshBasicMaterial({ map: makeContactShadowTexture(), transparent: true, opacity: 0.5, depthWrite: false })),
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.004;
    this.platform.add(this.contactShadow);

    this.hexPlane = new THREE.Mesh(
      G(new THREE.PlaneGeometry(6.8, 6.8)),
      M(new THREE.MeshBasicMaterial({ map: makeHexGridTexture('#73B3CE'), transparent: true, opacity: 0.03, depthWrite: false, blending: THREE.AdditiveBlending })),
    );
    this.hexPlane.rotation.x = -Math.PI / 2;
    this.hexPlane.position.y = 0.005;
    this.platform.add(this.hexPlane);
    const ringMat = M(new THREE.MeshStandardMaterial({ color: '#16202F', metalness: 0.6, roughness: 0.4, emissive: '#73B3CE', emissiveIntensity: 0.16 }));
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(G(new THREE.TorusGeometry(3.6 - i * 0.45, 0.035, 8, 96)), ringMat);
      ring.rotation.x = Math.PI / 2 + (i === 1 ? 0.25 : i === 2 ? -0.18 : 0);
      ring.position.y = 0.05 + i * 0.12;
      this.platformRings.push(ring);
      this.platform.add(ring);
    }
  }

  private bindPointer(el: HTMLCanvasElement): void {
    const distance = (): number => {
      const pts = [...this.pointers.values()];
      return pts.length >= 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
    };
    const sig = this.ac.signal;
    el.addEventListener('pointerdown', (e) => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.idle = 0;
      try { el.setPointerCapture(e.pointerId); } catch { /* pointer may already be released */ }
      if (this.pointers.size === 1) {
        this.dragging = true;
        this.lastPX = e.clientX; this.lastPY = e.clientY;
        el.style.cursor = 'grabbing';
      } else {
        this.dragging = false;
        this.pinch = distance();
      }
    }, { signal: sig });
    el.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.idle = 0;
      if (this.pointers.size >= 2) {
        const d = distance();
        if (this.pinch > 0 && d > 0) this.zoom(clamp((this.pinch - d) * 0.01, -0.3, 0.3));
        this.pinch = d;
        return;
      }
      if (!this.dragging) return;
      // turntable: the near surface follows the pointer; dragging down raises the camera
      this.tYaw += (e.clientX - this.lastPX) * DRAG_YAW;
      this.tPitch = clamp(this.tPitch + (e.clientY - this.lastPY) * DRAG_PITCH, -0.35, 1.1);
      this.lastPX = e.clientX; this.lastPY = e.clientY;
    }, { signal: sig });
    const end = (e: PointerEvent): void => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = 0;
      if (this.pointers.size === 1) {
        const [p] = [...this.pointers.values()];
        this.lastPX = p.x; this.lastPY = p.y;
        this.dragging = true;
      } else if (this.pointers.size === 0) {
        this.dragging = false;
        el.style.cursor = 'grab';
      }
    };
    el.addEventListener('pointerup', end, { signal: sig });
    el.addEventListener('pointercancel', end, { signal: sig });
    el.addEventListener('wheel', (e) => {
      e.preventDefault(); // the catalogue must not scroll while zooming the model
      this.zoom(Math.sign(e.deltaY) * 0.12);
    }, { signal: sig, passive: false });
  }

  /** positive = step back, negative = closer (fractions of the current distance) */
  private zoom(f: number): void {
    this.tDist = clamp(this.tDist * (1 + f), this.baseDist * 0.45, this.baseDist * 2.6);
    this.idle = 0;
  }

  /** back to the default 3/4 view */
  reset(): void {
    this.tYaw = TURN_YAW;
    this.tPitch = 0.3;
    this.tDist = this.baseDist;
    this.idle = 0;
  }

  /** `tier` (bosses): the MK to display — every tier of a boss has its own cached preview (the catalogue
   *  thumbnails and the tactical-scan picture always show MK-I). */
  show(key: string, holo: boolean, tier = 1): void {
    const cacheKey = tier > 1 ? `${key}@${tier}` : key;
    let p = viewerPreviews.get(cacheKey);
    if (!p) {
      const subject = codexSubjectOf(key);
      if (subject?.type === 'ship') {
        for (const [k, old] of viewerPreviews) {
          if (k !== cacheKey && k.startsWith(`ship:${subject.id}`)) {
            if (this.current === old) { this.turntable.remove(old.root); this.current = null; }
            old.dispose();
            viewerPreviews.delete(k);
          }
        }
      }
      p = CodexPreview.build(key, this.sources, tier);
      viewerPreviews.set(cacheKey, p);
    }
    if (this.current && this.current !== p) this.turntable.remove(this.current.root);
    this.current = p;
    p.setHolo(holo);
    this.contactShadow.visible = !holo;
    p.pose(0);
    p.root.position.set(-p.center.x, -p.center.y, -p.center.z); // the model turns about its own centre
    this.turntable.add(p.root);
    // the platform hugs the model: scaled to it and set just under its lowest point
    const s = clamp(p.radius * 0.4, 0.35, 2.6);
    this.platform.scale.setScalar(s);
    this.platform.position.y = p.root.position.y + p.min.y - 0.02;
    this.target.set(0, -0.25 * s, 0);
    this.camera.aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    this.baseDist = Math.max(
      (p.radius * 1.05 + 0.3 * s) / Math.sin(THREE.MathUtils.degToRad(this.camera.fov) / 2),
      (p.radius * 1.05 + 0.3 * s) / Math.sin(Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * this.camera.aspect)),
    ) * 1.1;
    this.yaw = this.tYaw = viewOf(key, p.subject).az;
    this.pitch = this.tPitch = viewOf(key, p.subject).el;
    this.dist = this.tDist = this.baseDist;
    this.idle = 0;
  }

  private resize(): void {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.time += dt;
    this.idle += dt;
    if (!this.dragging && this.idle > 2.5) this.tYaw += dt * 0.25; // slow turn when left alone
    this.yaw = damp(this.yaw, this.tYaw, 10, dt);
    this.pitch = damp(this.pitch, this.tPitch, 10, dt);
    this.dist = damp(this.dist, this.tDist, 8, dt);
    this.turntable.rotation.y = this.yaw;
    this.current?.update(dt);
    this.platformRings.forEach((r, i) => { r.rotation.z += dt * (0.25 + i * 0.15) * (i % 2 === 0 ? 1 : -1); });
    // fixed camera on the +Z side; the drag rotates the MODEL, pitch only raises/lowers the camera
    this.camera.position.set(this.target.x, this.target.y + Math.sin(this.pitch) * this.dist, this.target.z + Math.cos(this.pitch) * this.dist);
    this.camera.lookAt(this.target);
    this.renderer.render(this.rig.scene, this.camera);
  };

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.obs?.disconnect();
    this.ac.abort();
    if (this.current) this.turntable.remove(this.current.root);
    this.current = null;
    for (const p of viewerPreviews.values()) p.dispose();
    viewerPreviews.clear();
    this.rig.scene.environment = null;
    this.rig.envTex.dispose();
    this.rig.pmrem.dispose();
    this.rig.rimDir.dispose();
    this.reflector?.dispose();
    this.reflector = null;
    this.ownedGeos.forEach((g) => g.dispose());
    this.ownedMats.forEach((m) => m.dispose()); // shared cached textures (hex grid, contact shadow) stay alive
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
