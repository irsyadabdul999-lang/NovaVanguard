import * as THREE from 'three';
import type { ObstacleKind } from '../types';
import { BOSS_DEFS } from '../data/bosses';
import { makeCrystalTexture, makeMagmaTextures, makeMetalTexture, makeParticleSprite, makeRockTextures, makeSolarPanelTexture } from './TextureGenerator';

/** one boss weak point: local offset (ox, oy, oz) inside the boss group, its own HP (`maxHp` at spawn), alive flag and hit-flash */
export interface WeakPoint { mesh: THREE.Mesh; ox: number; oy: number; oz: number; alive: boolean; flash: number; baseScale: number; hp: number; maxHp: number }

/** Runtime state of one obstacle (visual + physics). Pooled per key (kind, or `boss:<variant>`). */
export class Obstacle {
  kind: ObstacleKind = 'rockM';
  /** pool key: the kind, or `boss:<variant>` for bosses */
  poolKey = 'rockM';
  readonly group = new THREE.Group();
  active = false;
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  radius = 1;          // collision (hitbox) radius — deliberately smaller than visuals
  hp = 1; maxHp = 1;
  score = 0; coins = 0;
  spinX = 0; spinY = 0;
  age = 0;
  passed = false;      // crossed the ship plane
  missed = false;      // near-miss already evaluated
  slow = 1;           // time-scale applied this frame (frost / chrono)
  burning = 0; burnTick = 0;
  phase = 0; state = 0;
  armed = false;
  data = 0;           // kind-specific numeric (e.g. gate orientation, formation index)
  ax = 0; ay = 0; bx = 0; by = 0;  // gate endpoints (local offsets)
  shootTimer = 0;
  uid = 0;
  parts: Record<string, THREE.Object3D> = {};
  weak: WeakPoint[] = [];
  hitFlash = 0;
  /** Tactical-Scan / Codex bookkeeping: this instance was already evaluated for discovery */
  encountered = false;
  // boss-only
  variant = 0;         // index into BOSS_DEFS
  tier = 1;            // MK tier (1 = MK-I)
  enraged = false;    // HP < 50%
  overdrive = false;   // visible timer ran out
  timer = 0; timerMax = 0;
  bossDamageTaken = false; // player was hit during this boss fight (flawless check)
  nodeHp = 1;          // HP per weak point (boss)
  cols: number[] = []; // thermal column x positions (boss)
  bx2 = 0;             // sweep direction (boss)
  age2 = 0;            // secondary timer (boss)
  moveT = 0;           // sway phase (boss): advances only while holding, so the hold position is continuous
  /** boss materials that change with enrage */
  bossMats: { hull?: THREE.MeshStandardMaterial; accent?: THREE.MeshStandardMaterial; weak?: THREE.MeshStandardMaterial; glow?: THREE.SpriteMaterial } = {};

  reset(): void {
    this.active = false;
    this.age = 0; this.passed = false; this.missed = false; this.slow = 1;
    this.burning = 0; this.burnTick = 0; this.phase = 0; this.state = 0; this.armed = false;
    this.data = 0; this.shootTimer = 0; this.hitFlash = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.encountered = false;
    this.tier = 1; this.enraged = false; this.overdrive = false; this.timer = 0; this.timerMax = 0; this.bossDamageTaken = false;
    this.nodeHp = 1; this.cols.length = 0; this.bx2 = 0; this.age2 = 0; this.moveT = 0;
    this.weak.forEach((w) => { w.alive = true; w.flash = 0; w.hp = w.maxHp = 1; w.mesh.visible = true; w.mesh.scale.setScalar(w.baseScale); });
    this.group.visible = true;
    this.group.scale.setScalar(1);
    this.setEnrage(false);
  }

  setEnrage(on: boolean): void {
    this.enraged = on;
    const m = this.bossMats;
    if (m.accent) m.accent.emissiveIntensity = on ? 2.2 : 0.9;
    if (m.hull) m.hull.emissiveIntensity = on ? 1.4 : 0.6;
    if (m.weak) m.weak.emissiveIntensity = on ? 2.4 : 1.6;
    if (m.glow) { m.glow.color.set(on ? '#f43f5e' : BOSS_DEFS[this.variant]?.accent ?? '#f43f5e'); m.glow.opacity = on ? 0.55 : 0.3; }
  }
}

type Builder = (o: Obstacle, geos: THREE.BufferGeometry[], mats: THREE.Material[]) => void;

export class ObstacleFactory {
  private pools = new Map<string, Obstacle[]>();
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private builders: Record<string, Builder> = {};
  private rockGeo: THREE.BufferGeometry[] = [];
  private active = new Set<Obstacle>();
  private uidSeq = 1;
  /** shared boss material templates (cloned per boss instance so enrage tint is independent) */
  private bossMatT!: THREE.MeshStandardMaterial;
  private bossAccentT!: THREE.MeshStandardMaterial;
  private weakMatT!: THREE.MeshStandardMaterial;
  private satMat!: THREE.MeshStandardMaterial;
  private ironMat!: THREE.MeshStandardMaterial;

  static poolKey(kind: ObstacleKind, variant = 0): string {
    return kind === 'boss' ? `boss:${variant}` : kind;
  }

  constructor(private scene: THREE.Scene) {
    const G = (g: THREE.BufferGeometry): THREE.BufferGeometry => { this.geos.push(g); return g; };
    const M = <T extends THREE.Material>(m: T): T => { this.mats.push(m); return m; };

    // ── shared materials ─────────────────────────────────────────────────────
    const rockTex = makeRockTextures(256);
    const rockMat = M(new THREE.MeshStandardMaterial({ map: rockTex.map, bumpMap: rockTex.bumpMap, bumpScale: 0.6, roughnessMap: rockTex.roughnessMap, roughness: 0.95, metalness: 0.02, color: '#b9b2a7' }));
    const darkRockMat = M(new THREE.MeshStandardMaterial({ map: rockTex.map, bumpMap: rockTex.bumpMap, bumpScale: 0.5, roughness: 0.9, metalness: 0.05, color: '#5c5853' }));
    const magmaTex = makeMagmaTextures();
    // emissive intensities are capped so nothing feeds the bloom pass harder than the threshold
    const magmaMat = M(new THREE.MeshStandardMaterial({ map: magmaTex.map, emissiveMap: magmaTex.emissiveMap, emissive: '#ff6a00', emissiveIntensity: 1.2, roughness: 0.9, metalness: 0.02, bumpMap: rockTex.bumpMap, bumpScale: 0.4 }));
    const crystalMat = M(new THREE.MeshStandardMaterial({ map: makeCrystalTexture(), color: '#fbbf24', emissive: '#f59e0b', emissiveIntensity: 0.9, metalness: 0.6, roughness: 0.25 }));
    this.ironMat = M(new THREE.MeshStandardMaterial({ map: makeMetalTexture(), color: '#9aa3ad', metalness: 0.95, roughness: 0.32 }));
    const ironMat = this.ironMat;
    const ironPlateMat = M(new THREE.MeshStandardMaterial({ color: '#4b5563', metalness: 0.9, roughness: 0.4 }));
    const mineMat = M(new THREE.MeshStandardMaterial({ color: '#2a2f3a', metalness: 0.85, roughness: 0.35 }));
    const spikeMat = M(new THREE.MeshStandardMaterial({ color: '#6b7280', metalness: 0.9, roughness: 0.3 }));
    const mineLightMat = M(new THREE.MeshStandardMaterial({ color: '#3b0a0a', emissive: '#ff2d2d', emissiveIntensity: 1.3 }));
    this.satMat = M(new THREE.MeshStandardMaterial({ color: '#8a94a3', metalness: 0.9, roughness: 0.35 }));
    const satMat = this.satMat;
    const panelMat = M(new THREE.MeshStandardMaterial({ map: makeSolarPanelTexture(), metalness: 0.6, roughness: 0.35, color: '#3b82f6' }));
    const cometMat = M(new THREE.MeshStandardMaterial({ color: '#dff6ff', emissive: '#38bdf8', emissiveIntensity: 0.9, roughness: 0.2, metalness: 0.1 }));
    const cometRockMat = M(new THREE.MeshStandardMaterial({ map: rockTex.map, bumpMap: rockTex.bumpMap, bumpScale: 0.5, roughness: 0.9, metalness: 0.05, color: '#6b7280', emissive: '#0c4a6e', emissiveIntensity: 0.4 }));
    const cometTailMat = M(new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    const droneMat = M(new THREE.MeshStandardMaterial({ color: '#1f2937', metalness: 0.8, roughness: 0.35 }));
    const droneGlow = M(new THREE.MeshStandardMaterial({ color: '#200', emissive: '#f43f5e', emissiveIntensity: 1.5 }));
    const anomalyMat = M(new THREE.MeshBasicMaterial({ color: '#a855f7', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    const blackMat = M(new THREE.MeshBasicMaterial({ color: '#05030a' }));
    this.bossMatT = M(new THREE.MeshStandardMaterial({ color: '#55657c', metalness: 0.8, roughness: 0.35, emissive: '#1e293b', emissiveIntensity: 0.6 }));
    this.bossAccentT = M(new THREE.MeshStandardMaterial({ color: '#7f1d1d', metalness: 0.6, roughness: 0.4, emissive: '#f43f5e', emissiveIntensity: 0.9 }));
    this.weakMatT = M(new THREE.MeshStandardMaterial({ color: '#300', emissive: '#fbbf24', emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.2 }));
    const gateMat = M(new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.85, roughness: 0.3, emissive: '#f43f5e', emissiveIntensity: 0.35 }));
    const spriteTex = makeParticleSprite();

    for (let v = 0; v < 4; v++) {
      const g = new THREE.IcosahedronGeometry(1, 1);
      const p = g.attributes.position as THREE.BufferAttribute;
      const seed = v * 7.13;
      for (let i = 0; i < p.count; i++) {
        const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
        const n = Math.sin(vx * 3.1 + seed) * Math.cos(vy * 2.7 + seed * 0.5) + Math.sin(vz * 4.3 + seed * 0.7) * 0.5;
        const s = 1 + n * 0.18;
        p.setXYZ(i, vx * s, vy * s, vz * s);
      }
      g.computeVertexNormals();
      this.rockGeo.push(G(g));
    }
    const shardGeo = G(new THREE.OctahedronGeometry(0.3, 0));
    const spikeGeo = G(new THREE.ConeGeometry(0.12, 0.5, 6));
    const panelGeo = G(new THREE.BoxGeometry(2.0, 0.05, 1.1));
    const pylonGeo = G(new THREE.BoxGeometry(0.55, 0.55, 2.6));
    const weakGeo = G(new THREE.SphereGeometry(0.55, 14, 10));

    const mk = <T extends THREE.Object3D>(o: Object3DLike, obj: T, name?: string): T => { o.group.add(obj); if (name) o.parts[name] = obj; return obj; };
    type Object3DLike = { group: THREE.Group; parts: Record<string, THREE.Object3D>; weak: WeakPoint[] };

    const buildRock = (variant: number, radius: number, hitFactor: number): Builder => (o) => {
      const m = new THREE.Mesh(this.rockGeo[variant], rockMat);
      m.castShadow = false; m.receiveShadow = false;
      m.scale.setScalar(radius);
      o.radius = radius * hitFactor;
      mk(o, m, 'body');
    };
    const rockL = buildRock(0, 1.9, 0.8);
    const rockM = buildRock(1, 1.2, 0.8);
    const rockS = buildRock(2, 0.7, 0.78);

    // ── boss helpers ──────────────────────────────────────────────────────────
    /** weak-point slots: up to 5 per variant; MK tier decides how many are live (see WEAK_PER_TIER). Every slot sits on
     *  the FRONT of the model (local +z, toward the player) and clear of other parts, so each orb is visible and every
     *  weapon can reach it — with per-orb HP an unseen orb would make a boss impossible to beat. */
    interface WeakSlot { ox: number; oy: number; oz: number; scale?: number }
    const bossBase = (o: Obstacle, geos: THREE.BufferGeometry[], mats: THREE.Material[], variant: number, slots: WeakSlot[]): { hull: THREE.MeshStandardMaterial; accent: THREE.MeshStandardMaterial; weak: THREE.MeshStandardMaterial; glow: THREE.SpriteMaterial } => {
      const def = BOSS_DEFS[variant];
      const hull = this.bossMatT.clone(); mats.push(hull);
      const accent = this.bossAccentT.clone(); mats.push(accent);
      accent.color.set(def.accent); accent.emissive.set(def.accent);
      const weak = this.weakMatT.clone(); mats.push(weak);
      o.variant = variant;
      o.bossMats = { hull, accent, weak };
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteTex, color: def.accent, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
      mats.push(glow.material);
      glow.scale.setScalar(14);
      o.group.add(glow);
      o.parts.glow = glow;
      o.bossMats.glow = glow.material;
      for (const s of slots) {
        const w = new THREE.Mesh(weakGeo, weak);
        w.position.set(s.ox, s.oy, s.oz);
        w.scale.setScalar(s.scale ?? 1);
        o.group.add(w);
        const baseScale = s.scale ?? 1;
        o.weak.push({ mesh: w, ox: s.ox, oy: s.oy, oz: s.oz, alive: true, flash: 0, baseScale, hp: 1, maxHp: 1 });
      }
      o.radius = 5.2;
      return { hull, accent, weak, glow: glow.material };
    };
    const box = (geos: THREE.BufferGeometry[], w: number, h: number, d: number): THREE.BoxGeometry => G(new THREE.BoxGeometry(w, h, d)) as THREE.BoxGeometry;

    this.builders = {
      rockL, rockM, rockS,
      crystal: (o) => {
        const body = new THREE.Mesh(this.rockGeo[3], darkRockMat);
        body.scale.setScalar(1.1);
        mk(o, body, 'body');
        const shards = new THREE.Group();
        for (let i = 0; i < 7; i++) {
          const s = new THREE.Mesh(shardGeo, crystalMat);
          const th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI;
          s.position.setFromSphericalCoords(0.85, ph, th);
          s.lookAt(0, 0, 0);
          s.scale.set(1, 1.6 + Math.random() * 0.8, 1);
          s.rotateX(Math.PI / 2);
          shards.add(s);
        }
        mk(o, shards, 'crystals');
        o.radius = 1.05;
      },
      magma: (o) => {
        const body = new THREE.Mesh(this.rockGeo[1], magmaMat);
        body.scale.setScalar(1.25);
        mk(o, body, 'body');
        o.radius = 1.0;
      },
      iron: (o) => {
        const body = new THREE.Mesh(this.rockGeo[0], ironMat);
        body.scale.setScalar(1.25);
        mk(o, body, 'body');
        const plates = new THREE.Group();
        for (let i = 0; i < 3; i++) {
          const ring = new THREE.Mesh(G(new THREE.TorusGeometry(1.12 - i * 0.18, 0.07, 6, 40)), ironPlateMat);
          ring.rotation.set(i * 1.1, i * 0.7, 0);
          plates.add(ring);
        }
        mk(o, plates, 'plates');
        o.radius = 1.05;
      },
      mine: (o) => {
        const body = new THREE.Mesh(G(new THREE.SphereGeometry(0.55, 14, 10)), mineMat);
        mk(o, body, 'body');
        const spikes = new THREE.Group();
        for (let i = 0; i < 8; i++) {
          const s = new THREE.Mesh(spikeGeo, spikeMat);
          s.position.setFromSphericalCoords(0.62, Math.acos(1 - 2 * ((i + 0.5) / 8)), Math.PI * (1 + Math.sqrt(5)) * i);
          s.lookAt(0, 0, 0);
          s.rotateX(-Math.PI / 2);
          spikes.add(s);
        }
        mk(o, spikes, 'spikes');
        const light = new THREE.Mesh(G(new THREE.SphereGeometry(0.16, 10, 8)), M(mineLightMat.clone()));
        light.position.set(0, 0, 0.5);
        mk(o, light, 'light');
        o.parts.light = light;
        o.radius = 0.72;
      },
      satellite: (o) => {
        const beam = new THREE.Mesh(G(new THREE.BoxGeometry(4.4, 0.35, 0.35)), satMat);
        mk(o, beam, 'body');
        for (const s of [-1, 1]) {
          const p = new THREE.Mesh(panelGeo, panelMat);
          p.position.x = s * 2.2;
          p.rotation.x = 0.2 * s;
          o.group.add(p);
          o.parts[`panel${s}`] = p;
        }
        const dish = new THREE.Mesh(G(new THREE.ConeGeometry(0.45, 0.5, 16, 1, true)), satMat);
        dish.position.set(0, 0.4, 0);
        o.group.add(dish);
        o.radius = 2.2;
      },
      gate: (o) => {
        for (const s of [-1, 1]) {
          const p = new THREE.Mesh(pylonGeo, gateMat);
          p.position.set(s * 1, 0, 0);
          o.group.add(p);
          o.parts[s < 0 ? 'pylonA' : 'pylonB'] = p;
        }
        o.radius = 0; // gate itself is not a solid body; beam is handled separately
      },
      comet: (o, geos) => {
        // readable hazard: a crisp rock silhouette with a thin icy crust, a modest halo and a sharp tail
        const head = new THREE.Mesh(this.rockGeo[2], cometRockMat);
        head.scale.setScalar(0.82);
        mk(o, head, 'body');
        const crust = new THREE.Mesh(G(new THREE.IcosahedronGeometry(0.74, 1)), cometMat);
        crust.scale.setScalar(0.95);
        mk(o, crust, 'crust');
        const glow = new THREE.Sprite(M(new THREE.SpriteMaterial({ map: spriteTex, color: '#7dd3fc', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })));
        glow.scale.setScalar(2.6);
        o.group.add(glow);
        o.parts.glow = glow;
        const tail = new THREE.Mesh(G(new THREE.ConeGeometry(0.42, 3.4, 8, 1, true)), cometTailMat);
        tail.rotation.x = -Math.PI / 2; // apex toward -z (behind the comet)
        tail.position.z = -1.7;
        o.group.add(tail);
        o.parts.tail = tail;
        const tailCore = new THREE.Mesh(G(new THREE.ConeGeometry(0.16, 2.2, 6, 1, true)), cometTailMat);
        tailCore.rotation.x = -Math.PI / 2;
        tailCore.position.z = -1.1;
        o.group.add(tailCore);
        o.parts.tailCore = tailCore;
        o.radius = 0.75;
      },
      drone: (o) => {
        const body = new THREE.Mesh(G(new THREE.ConeGeometry(0.32, 1.3, 6)), droneMat);
        body.rotation.x = Math.PI / 2; // tip toward +z (the player)
        mk(o, body, 'body');
        for (const s of [-1, 1]) {
          const w = new THREE.Mesh(G(new THREE.BoxGeometry(0.9, 0.04, 0.4)), droneMat);
          w.position.x = s * 0.5;
          o.group.add(w);
        }
        const eye = new THREE.Mesh(G(new THREE.SphereGeometry(0.14, 10, 8)), droneGlow);
        eye.position.set(0, 0, 0.45);
        mk(o, eye, 'eye');
        o.radius = 0.55;
      },
      anomaly: (o) => {
        const core = new THREE.Mesh(G(new THREE.SphereGeometry(0.95, 20, 14)), blackMat);
        mk(o, core, 'core');
        for (let i = 0; i < 2; i++) {
          const r = new THREE.Mesh(G(new THREE.TorusGeometry(1.5 + i * 0.6, 0.07, 6, 56)), anomalyMat);
          o.group.add(r);
          o.parts[`ring${i}`] = r;
        }
        const glow = new THREE.Sprite(M(new THREE.SpriteMaterial({ map: spriteTex, color: '#a855f7', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })));
        glow.scale.setScalar(7);
        o.group.add(glow);
        o.radius = 0.8;
      },

      // ── Sector bosses (one pool + builder per variant) ──────────────────────
      'boss:0': (o, geos, mats) => {
        // Bastion Dreadnought — armoured slab with broadside pylons (the classic dreadnought silhouette)
        // weak points: front face of each pylon, the big core on the hull's front, the belly and the command bridge
        const m = bossBase(o, geos, mats, 0, [
          { ox: -4.2, oy: 0, oz: 2.4 }, { ox: 4.2, oy: 0, oz: 2.4 }, { ox: 0, oy: 0.55, oz: 3.45, scale: 1.4 },
          { ox: 0, oy: -1.25, oz: 2.55 }, { ox: 0, oy: 2.05, oz: 0.9 },
        ]);
        const hull = new THREE.Mesh(G(new THREE.SphereGeometry(3.2, 24, 16)), m.hull);
        hull.scale.set(1.25, 0.5, 1.1);
        hull.castShadow = true;
        mk(o, hull, 'hull');
        const belly = new THREE.Mesh(G(new THREE.SphereGeometry(2.4, 20, 12)), m.accent);
        belly.scale.set(1.1, 0.35, 0.9);
        belly.position.y = -0.9;
        o.group.add(belly);
        for (const s of [-1, 1]) { const prong = new THREE.Mesh(G(new THREE.ConeGeometry(0.5, 2.4, 8)), satMat); prong.position.set(s * 1.6, -0.2, -2.4); prong.rotation.x = -Math.PI / 2; o.group.add(prong); }
        const spine = new THREE.Mesh(box(geos, 4.6, 0.18, 0.3), m.accent);
        spine.position.set(0, 1.0, -1.6);
        o.group.add(spine);
        for (const s of [-1, 1]) {
          const pylon = new THREE.Mesh(box(geos, 1.6, 1.2, 4.2), m.hull);
          pylon.position.set(s * 4.2, 0, 0);
          o.group.add(pylon);
          const stripe = new THREE.Mesh(box(geos, 0.15, 1.25, 3.6), m.accent);
          stripe.position.set(s * 3.45, 0, 0);
          o.group.add(stripe);
          const fin = new THREE.Mesh(box(geos, 0.14, 1.4, 1.6), m.hull);
          fin.position.set(s * 4.2, 1.2, 1.4);
          o.group.add(fin);
        }
        const bridge = new THREE.Mesh(box(geos, 2.4, 0.9, 1.6), m.hull);
        bridge.position.set(0, 1.2, 0.4);
        o.group.add(bridge);
        const bridgeGlass = new THREE.Mesh(G(new THREE.SphereGeometry(0.5, 12, 8)), ironMat);
        bridgeGlass.position.set(0, 1.75, 0.4);
        bridgeGlass.scale.set(1, 0.6, 1.2);
        o.group.add(bridgeGlass);
      },
      'boss:1': (o, geos, mats) => {
        // Tempest Weaver — a sleek ion manta: swept blades around a narrow core, plus a spinning halo
        // weak points: one on each blade's top, the big eye on the core's front, two under the core's front corners
        const m = bossBase(o, geos, mats, 1, [
          { ox: -3.6, oy: 0.45, oz: -0.1 }, { ox: 3.6, oy: 0.45, oz: -0.1 }, { ox: 0, oy: 0.2, oz: 2.45, scale: 1.35 },
          { ox: -1.9, oy: -0.55, oz: 1.1 }, { ox: 1.9, oy: -0.55, oz: 1.1 },
        ]);
        const core = new THREE.Mesh(G(new THREE.SphereGeometry(2.2, 20, 12)), m.hull);
        core.scale.set(1.4, 0.35, 0.9);
        core.castShadow = true;
        mk(o, core, 'core');
        for (const s of [-1, 1]) {
          const blade = new THREE.Mesh(box(geos, 5.2, 0.14, 1.5), m.hull);
          blade.position.set(s * 3.3, 0.15, -0.3);
          blade.rotation.y = s * 0.5; // swept back
          blade.rotation.z = s * 0.22;
          o.group.add(blade);
          const edge = new THREE.Mesh(box(geos, 5.3, 0.06, 0.2), m.accent);
          edge.position.set(s * 3.3, 0.26, 0.4);
          edge.rotation.copy(blade.rotation);
          o.group.add(edge);
        }
        const nose = new THREE.Mesh(G(new THREE.ConeGeometry(0.6, 2.6, 8)), m.accent);
        nose.position.set(0, 0, -2.4);
        nose.rotation.x = -Math.PI / 2;
        o.group.add(nose);
        const halo = new THREE.Mesh(G(new THREE.TorusGeometry(4.6, 0.09, 6, 64)), m.accent);
        halo.position.set(0, -0.2, 0.6);
        o.group.add(halo);
        o.parts.halo = halo;
      },
      'boss:2': (o, geos, mats) => {
        // Helios Colossus — a captive sun: hot core, corona ring, four solar-sail wings
        // weak points: front-left / front-right, the big core front and centre, the lower and the upper front
        const m = bossBase(o, geos, mats, 2, [
          { ox: -2.3, oy: 0.1, oz: 2.2 }, { ox: 2.3, oy: 0.1, oz: 2.2 }, { ox: 0, oy: 0.1, oz: 3.6, scale: 1.4 },
          { ox: 0, oy: -1.85, oz: 2.25 }, { ox: 0, oy: 2.0, oz: 1.95 },
        ]);
        const sun = new THREE.Mesh(G(new THREE.SphereGeometry(3.0, 28, 18)), m.accent);
        sun.scale.set(1, 0.82, 1);
        sun.castShadow = true;
        mk(o, sun, 'sun');
        for (let i = 0; i < 2; i++) {
          const corona = new THREE.Mesh(G(new THREE.TorusGeometry(3.9 + i * 0.5, 0.1, 6, 72)), m.hull);
          corona.position.y = -0.3 * i;
          corona.rotation.x = 0.5 + i * 0.9;
          o.group.add(corona);
          o.parts[`corona${i}`] = corona;
        }
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          const wing = new THREE.Mesh(box(geos, 1.6, 0.08, 3.4), m.hull);
          wing.position.set(Math.cos(a) * 4.0, Math.sin(a) * 3.2, 0.2);
          wing.rotation.z = a + Math.PI / 2;
          o.group.add(wing);
        }
        const crown = new THREE.Mesh(G(new THREE.ConeGeometry(0.7, 1.6, 10)), m.accent);
        crown.position.set(0, 2.7, 0.3);
        o.group.add(crown);
      },
      'boss:3': (o, geos, mats) => {
        // Eclipse Leviathan — a void serpent: armoured head + two spine segments trailing behind
        // weak points: all on the head's front (upper left / right, the big crown, the chin between the jaws, lower left)
        // — the spine segments trail BEHIND the head and are hidden from the player, so nothing sits on them
        const m = bossBase(o, geos, mats, 3, [
          { ox: -2.5, oy: 0.5, oz: 2.0 }, { ox: 2.5, oy: 0.5, oz: 2.0 }, { ox: 0, oy: 1.15, oz: 2.3, scale: 1.35 },
          { ox: 0, oy: -0.75, oz: 2.9 }, { ox: -2.5, oy: -0.8, oz: 1.6 },
        ]);
        const head = new THREE.Mesh(G(new THREE.SphereGeometry(2.6, 22, 14)), m.hull);
        head.scale.set(1.35, 0.6, 1.1);
        head.castShadow = true;
        mk(o, head, 'head');
        for (const s of [-1, 1]) {
          const jaw = new THREE.Mesh(G(new THREE.ConeGeometry(0.5, 2.6, 8)), m.accent);
          jaw.position.set(s * 1.4, -0.3, 2.4);
          jaw.rotation.x = Math.PI / 2;
          jaw.rotation.z = s * 0.3;
          o.group.add(jaw);
          const eye = new THREE.Mesh(G(new THREE.SphereGeometry(0.32, 12, 8)), m.accent);
          eye.position.set(s * 1.6, 0.5, 2.2);
          o.group.add(eye);
        }
        const spineA = new THREE.Mesh(G(new THREE.SphereGeometry(2.0, 18, 12)), m.hull);
        spineA.scale.set(1.2, 0.5, 1.0);
        spineA.position.set(0, 0, -3.6);
        o.group.add(spineA);
        o.parts.spineA = spineA;
        const spineB = new THREE.Mesh(G(new THREE.SphereGeometry(1.5, 16, 10)), m.hull);
        spineB.scale.set(1.1, 0.45, 1.0);
        spineB.position.set(0, 0, -7.0);
        o.group.add(spineB);
        o.parts.spineB = spineB;
        for (let i = 0; i < 3; i++) {
          const fin = new THREE.Mesh(box(geos, 0.1, 1.2 + i * 0.2, 0.9), m.accent);
          fin.position.set(0, 0.8 - i * 0.1, -1.2 - i * 2.2);
          o.group.add(fin);
        }
      },
    };
  }

  private create(key: string, kind: ObstacleKind): Obstacle {
    const o = new Obstacle();
    o.kind = kind;
    o.poolKey = key;
    o.uid = this.uidSeq++;
    (this.builders[key] ?? this.builders.rockM)(o, this.geos, this.mats);
    o.group.matrixAutoUpdate = true;
    this.scene.add(o.group);
    o.group.visible = false;
    return o;
  }

  /** Get an obstacle of `kind` in a fresh state, positioned at (x,y,z). `variant` only applies to bosses. */
  acquire(kind: ObstacleKind, x: number, y: number, z: number, variant = 0): Obstacle {
    const key = ObstacleFactory.poolKey(kind, variant);
    const pool = this.pools.get(key);
    let o: Obstacle | undefined;
    if (pool && pool.length > 0) o = pool.pop();
    if (!o) o = this.create(key, kind);
    o.reset();
    o.kind = kind;
    o.poolKey = key;
    o.x = x; o.y = y; o.z = z;
    o.group.position.set(x, y, z);
    o.group.rotation.set(0, 0, 0);
    o.active = true;
    o.group.visible = true;
    this.active.add(o);
    return o;
  }

  release(o: Obstacle): void {
    if (!o.active) return;
    o.active = false;
    o.group.visible = false;
    this.active.delete(o);
    let pool = this.pools.get(o.poolKey);
    if (!pool) { pool = []; this.pools.set(o.poolKey, pool); }
    pool.push(o);
  }

  releaseAll(): void {
    for (const o of [...this.active]) this.release(o);
  }

  /** Standalone model for the Codex gallery / scan thumbnails, built by the same builder as the pooled
   *  obstacles but never added to the game scene and never touched by gameplay. `key` is a pool key
   *  (`rockM`, `boss:2`…). Geometry & materials stay factory-owned (released in dispose()). */
  buildPreview(key: string): Obstacle {
    const o = new Obstacle();
    const boss = key.startsWith('boss:');
    o.kind = (boss ? 'boss' : key) as ObstacleKind;
    o.poolKey = key;
    (this.builders[key] ?? this.builders.rockM)(o, this.geos, this.mats);
    return o;
  }

  /** release obstacles that went off-screen behind the camera */
  get activeList(): Set<Obstacle> {
    return this.active;
  }

  /** how many active obstacles have the given kind */
  countKind(kind: ObstacleKind): number {
    let n = 0;
    for (const o of this.active) if (o.active && o.kind === kind) n++;
    return n;
  }

  dispose(): void {
    this.releaseAll();
    for (const [, pool] of this.pools) for (const o of pool) this.scene.remove(o.group);
    this.pools.clear();
    this.geos.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
  }
}
