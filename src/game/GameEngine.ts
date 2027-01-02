import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  AchievementDef, ActiveContract, BuffId, CoinBreakdown, ContractClaim, EngineMode, FinalizeReason, FloatText,
  GameSettings, HudSnapshot, ObstacleKind, RunStats, ScanInfo, ShipColorsTuple, ShipDef, ShipId,
} from '../types';
import { getShip, SHIPS } from '../data/ships';
import { getBuff } from '../data/buffs';
import { getSector } from '../data/sectors';
import { getObstacleDef } from '../data/obstacles';
import { BOSS_DEFS, bossKey, ladderRungFor, romanTier } from '../data/bosses';
import { ACHIEVEMENTS } from '../data/achievements';
import { isScanned, recordScan, SCAN_REWARD, DEFAULT_SETTINGS, commitRun, evaluatePassiveAchievements } from './Save';
import { persistCodexScan, submitRunCheckpoint } from '../lib/api';
import { clamp, damp, dist2, DT_MAX, HUD_HZ, lerp, rand, BOUND_X, BOUND_Y } from './constants';
import { Input, type Action } from './Input';
import { Environment } from './Environment';
import { ParticleSystem } from './ParticleSystem';
import { Fx } from './Fx';
import { buildShip, buildDrone, type ShipVisual } from './ShipFactory';
import { ObstacleFactory, type Obstacle } from './ObstacleFactory';
import { ProjectileSystem } from './ProjectileSystem';
import { PickupSystem, type CoinCategory } from './PickupSystem';
import { Spawner } from './Spawner';
import { AudioEngine } from './AudioEngine';
import { disposeTextureCache } from './TextureGenerator';
import { WeaponReticle } from './WeaponReticle';
import { weaponVolley, type VolleyItem } from './Volley';
import { saveStore } from './Save';
import {
  applyBuff, areaDamage, destroyObstacle, dropBuff, getSkillActiveTimer, shipRadius, updateBuffs, updateBullets,
  updateEnemyBullets, updateObstacles, updatePickups, updateSkillEffects, useSkill,
} from './Combat';
import { bossArmourAt, bossNodeAt, closestLiveNode, hitBoss, nodeId, nodeWorld, spawnBoss, strikeNode, bossName, type NodePoint } from './Boss';

export interface EngineCallbacks {
  onHud: (h: HudSnapshot) => void;
  onMode: (m: EngineMode) => void;
  onFloat: (f: FloatText) => void;
  onFlash: (kind: 'near' | 'hit' | 'heal' | 'skill' | 'boss') => void;
  onAchievement: (a: AchievementDef) => void;
  onToast: (msg: string, kind?: 'info' | 'warn' | 'ok') => void;
  onReviveOffer: (seconds: number) => void;
  onDebrief: (r: RunStats, meta: DebriefMeta) => void;
  /** Tactical Scan call-out (null when no scan is active) */
  onScan: (info: ScanInfo | null) => void;
}

export interface RunSessionInfo {
  runId: string;
  nonce: string;
  serverStartedAt: number;
  checkpointSeq: number;
  lastCheckpointTime: number;
}

export interface DebriefMeta {
  isHighScore: boolean;
  isNewBestSector: boolean;
  newAchievements: AchievementDef[];
  coinsAfter: number;
  nextShip: ShipDef | null;
  reason: FinalizeReason;
  previousHigh: number;
  /** 1-based place in global leaderboard or null */
  topRank: number | null;
  /** true while finalizeRun is validating the run on server */
  verifying?: boolean;
  /** true when server anti-cheat flagged the run */
  flagged?: boolean;
  /** true when player score is in global Top 10 */
  inTop10?: boolean;
  /** error text if finalization failed */
  verifyError?: string | null;
  /** contracts whose target this run reached — their reward waits for the "Klaim" button */
  finishedContracts: ContractClaim[];
  /** the 3 active contracts as they stand after the run (progress reflects this run; finished ones wait for "Klaim") */
  contracts: ActiveContract[];
  /** achievement IDs already toasted mid-run so cloud finalization will not duplicate toasts */
  toastedAchIds?: string[];
}

export interface DroneUnit {
  handle: ReturnType<typeof buildDrone>;
  phase: number;
  fireTimer: number;
  offset: number;
}

export interface RunState {
  hp: number; maxHp: number;
  shieldCharges: number; shieldRegen: number;
  invuln: number;
  score: number; scoreFrac: number;
  comboKills: number; comboMult: number; comboTimer: number;
  coins: CoinBreakdown;
  buffs: Map<BuffId, { stacks: number; remaining: number; total: number }>;
  skillCd: number; skillActive: number; skillWasReady: boolean;
  dashCd: number; dashTime: number; dashDir: { x: number; y: number }; dashRoll: number;
  fireCd: number; missileSide: number;
  kills: number; enemies: number; bossKills: number; maxCombo: number; nearMisses: number; buffsPicked: number;
  revivesPaid: number; omegaReviveUsed: boolean;
  /** coins already written to the save during this run (delta banking → nothing is ever lost or doubled) */
  coinsBankedAmount: number;
  // extended run counters (achievements / contracts)
  skillsUsed: number; noHitCur: number; noHitTime: number; nearMissCur: number; nearMissStreak: number;
  bossFlawless: number; magmaChainMax: number; magmaChainCur: number; eventsSurvived: number;
  burnKills: number; ghostKills: number; rechargeProcs: number; crystalKills: number; mineDamage: number;
  situationalPicked: number; droneKills: number; bossTiersKilled: number[]; bossVariantsKilled: string[];
  maxedIds: Set<BuffId>;
  /** Debrief coin breakdown: achievements awarded live during the run / coins paid for Revive */
  liveAchCoins: number; reviveSpent: number;
  liveAchIds: string[];
  time: number; wave: number; sector: number; worldSpeed: number;
  slowFactor: number; slowTimer: number;
  flare: { r: number; prev: number; max: number } | null;
  supernovaCharge: number;
  vortex: { x: number; y: number; z: number; t: number } | null;
  orbital: { t: number } | null;
  dome: number;
  phaseTime: number;
  rechargeKills: number;
  coinCombo: number; coinComboTimer: number;
  shipId: ShipId;
  colors: ShipColorsTuple;
  weaponLevel: number;
  overdrive: number;
  lastStand: boolean;
  aoeCharge: boolean;
  /** skill after-effects (seconds left): Solaris' Solar Overheat (wider, hotter beam), Nova's Supernova
   *  Resonance (discs bounce further & hit harder), Volt's Overload (chain lightning jumps further) */
  overheat: number; resonance: number; overload: number;
  /** Frostbite: tick accumulator of the damaging frost field Absolute Zero emits while active, and how many
   *  frost shards the field may still burst into this activation (reset to 24 on every use) */
  frostTimer: number; frostBudget: number;
  launchT: number;
  dyingT: number;
  reviveT: number;
  warp: number;
  thrust: number;
}

function createRun(shipId: ShipId, colors: ShipColorsTuple): RunState {
  // the HUD is live from the first launch frame: it must show the selected ship's hull from the start
  // (a hardcoded 4 made the Phantom read "4 / 4" for the launch animation, then snap to "2 / 2")
  const def = getShip(shipId);
  const shipMaxHp = def.maxHp + (def.passive.id === 'bulkhead' ? 2 : 0);
  const shieldRegen = def.passive.id === 'bulkhead' ? 25 : 0;
  return {
    hp: shipMaxHp, maxHp: shipMaxHp, shieldCharges: 0, shieldRegen, invuln: 0,
    score: 0, scoreFrac: 0, comboKills: 0, comboMult: 1, comboTimer: 0,
    coins: { base: 0, crystal: 0, boss: 0, bonus: 0, total: 0 },
    buffs: new Map(), skillCd: 0, skillActive: 0, skillWasReady: true, dashCd: 0, dashTime: 0, dashDir: { x: 0, y: 0 }, dashRoll: 0,
    fireCd: 0, missileSide: 0,
    kills: 0, enemies: 0, bossKills: 0, maxCombo: 1, nearMisses: 0, buffsPicked: 0,
    revivesPaid: 0, omegaReviveUsed: false, coinsBankedAmount: 0,
    skillsUsed: 0, noHitCur: 0, noHitTime: 0, nearMissCur: 0, nearMissStreak: 0,
    bossFlawless: 0, magmaChainMax: 0, magmaChainCur: 0, eventsSurvived: 0,
    burnKills: 0, ghostKills: 0, rechargeProcs: 0, crystalKills: 0, mineDamage: 0,
    situationalPicked: 0, droneKills: 0, bossTiersKilled: [], bossVariantsKilled: [], maxedIds: new Set<BuffId>(),
    liveAchCoins: 0, reviveSpent: 0, liveAchIds: [],
    time: 0, wave: 1, sector: 1, worldSpeed: 24, slowFactor: 1, slowTimer: 0,
    flare: null, supernovaCharge: 0, vortex: null, orbital: null, dome: 0, phaseTime: 0,
    rechargeKills: 0, coinCombo: 0, coinComboTimer: 0,
    shipId, colors: [...colors] as ShipColorsTuple, weaponLevel: 1, overdrive: 0, lastStand: false, aoeCharge: false,
    overheat: 0, resonance: 0, overload: 0, frostTimer: 0, frostBudget: 0,
    launchT: 0, dyingT: 0, reviveT: 0, warp: 0, thrust: 0.4,
  };
}

// model is built facing -Z; in the hangar the nose faces the camera (+Z) plus a 3/4 offset
const HANGAR_YAW = 0.45;
const COMBO_TABLE: [number, number][] = [[15, 10], [10, 5], [6, 3], [3, 2], [0, 1]];
const COMBO_TABLE_FAST: [number, number][] = [[12, 10], [8, 5], [5, 3], [2, 2], [0, 1]];

export class GameEngine {
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.1, 420);
  composer: EffectComposer | null = null;
  bloom: UnrealBloomPass | null = null;
  bokeh: BokehPass | null = null;
  env!: Environment;
  particles!: ParticleSystem;
  readonly fx = new Fx();
  obstacles!: ObstacleFactory;
  readonly projectiles = new ProjectileSystem(320);
  pickups!: PickupSystem;
  readonly audio = new AudioEngine();
  readonly input = new Input();
  /** adaptive weapon reticle overlay (created by the HUD, drawn from the loop) */
  private reticle: WeaponReticle | null = null;
  spawner = new Spawner(this);

  r: RunState = createRun('vanguard', ['#1e6fb8', '#dbeafe', '#38bdf8']);
  shipDef: ShipDef = getShip('vanguard');
  ship: ShipVisual | null = null;
  readonly shipGroup = new THREE.Group();
  drones: DroneUnit[] = [];
  boss: Obstacle | null = null;

  mode: EngineMode = 'boot';
  callbacks: EngineCallbacks | null = null;
  settings: GameSettings = { ...DEFAULT_SETTINGS };
  // ── run bookkeeping ──
  private isRunFinalized = false;
  private revivePending = false;
  private highScoreAtStart = 0;
  private recordBroken = false;
  runSession: RunSessionInfo | null = null;
  private lastBossKillsCkpt = 0;
  private lastEventsCkpt = 0;

  setRevivePending(pending: boolean): void {
    this.revivePending = pending;
  }

  setRunSession(session: { runId: string; nonce: string; serverStartedAt: number } | null): void {
    this.runSession = session
      ? { ...session, checkpointSeq: 0, lastCheckpointTime: 0 }
      : null;
    this.lastBossKillsCkpt = 0;
    this.lastEventsCkpt = 0;
  }

  private maybeCheckpoint(force = false): void {
    const sess = this.runSession;
    if (!sess || this.mode !== 'playing' || this.isRunFinalized) return;
    const r = this.r;
    const now = r.time;
    const bossChanged = r.bossKills > this.lastBossKillsCkpt;
    const eventChanged = r.eventsSurvived > this.lastEventsCkpt;
    if (!force && !bossChanged && !eventChanged && now - sess.lastCheckpointTime < 15) return;
    sess.lastCheckpointTime = now;
    sess.checkpointSeq += 1;
    this.lastBossKillsCkpt = r.bossKills;
    this.lastEventsCkpt = r.eventsSurvived;
    void submitRunCheckpoint(sess.runId, sess.nonce, sess.checkpointSeq, {
      score: Math.floor(r.score),
      kills: r.kills + r.enemies,
      wave: r.wave,
      sector: r.sector,
      coins: this.runCoins(),
      timeSec: Math.floor(r.time),
    });
  }
  // ── Tactical Scan ──
  private scan: { key: string; title: string; tip: string; obj: Obstacle; t: number; card: { x: number; y: number } | null; cardFixed: boolean; cardW: number; cardH: number } | null = null;
  /** real size of the call-out card (CSS px), reported by the UI once it has rendered */
  private scanCardSize: { w: number; h: number } | null = null;
  /** Intro gating (real seconds): while > 0 the Spawner swaps unseen hazards for known ones and no new
   *  hazard is introduced. Set when a call-out closes (or at launch); counts down only while playing. */
  private introCooldown = 0;
  /** bounded safety wait (real seconds) before a call-out while something is about to hit the ship */
  private scanHoldT = 0;
  private pendingScans: Obstacle[] = [];
  /** reported by the HUD: touch controls are on screen → the scan card keeps clear of them */
  private touchLayout = false;
  /** gravity pull applied by Eclipse Leviathan (set by Boss.ts each frame while active) */
  bossPull: { x: number; y: number; f: number } | null = null;

  private container: HTMLElement | null = null;
  private raf = 0;
  private lastTime = 0;
  timeScale = 1;
  private hitstop = 0;
  private shakeAmp = 0;
  private hudTimer = 0;
  private elapsed = 0;
  private floatId = 1;
  private lowHpBeep = 0;
  private achTimer = 0;
  private beamSoundTimer = 0;
  private readonly camPos = new THREE.Vector3(0, 4, 14);
  private readonly camLook = new THREE.Vector3(0, 0, -10);
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private camFov = 62;
  private camDist = 12.5;
  private readonly sv = { x: 0, y: 0 };
  private hangar = { yaw: 0.6, pitch: 0.25, dist: 8.5, tYaw: 0.6, tPitch: 0.25, tDist: 8.5, dragging: false, shipId: 'vanguard' as ShipId, colors: ['#1e6fb8', '#dbeafe', '#38bdf8'] as ShipColorsTuple, locked: false, idle: 0 };
  private pmrem: THREE.PMREMGenerator | null = null;
  private envTex: THREE.Texture | null = null;
  private lastHud: HudSnapshot | null = null;
  private deathDone = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private lastPX = 0;
  private lastPY = 0;
  private launchYaw = 0;
  private readonly launchFrom = new THREE.Vector3();
  private readonly launchFromLook = new THREE.Vector3();
  private launchFromFov = 50;
  private hideHandler = (): void => { if (this.mode === 'playing') this.pause(); };
  private resizeBound = (): void => this.resize();
  private audioBound = false;

  // ─────────────────────────────────────────────────────────────────────────
  //  Lifecycle
  // ─────────────────────────────────────────────────────────────────────────
  setCallbacks(cb: EngineCallbacks): void { this.callbacks = cb; }

  attach(container: HTMLElement): void {
    if (this.container) return;
    this.container = container;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false });
    renderer.setClearColor('#060a13', 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoftShadowMap was removed in three r0.188; PCF + radius gives soft edges
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;
    container.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    this.scene.background = new THREE.Color('#060a13');
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envTex = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTex;
    this.scene.add(this.fx.group, this.shipGroup, this.projectiles.playerMesh, this.projectiles.enemyMesh);

    this.env = new Environment(this.scene, this.settings.quality, Math.min(2, renderer.capabilities.maxSamples || 0));
    this.scene.fog = this.env.fog;
    this.particles = new ParticleSystem(this.settings.quality === 'low' ? 900 : 1600);
    this.scene.add(this.particles.points);
    const fxScale = this.settings.effects === 'normal' ? 1 : this.settings.effects === 'soft' ? 0.6 : 0.35;
    this.fx.setIntensity(fxScale);
    this.particles.setIntensity(fxScale);
    this.obstacles = new ObstacleFactory(this.scene);
    this.pickups = new PickupSystem(this.scene, 260);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.3, 1.25); // only genuinely hot pixels bloom
    composer.addPass(this.bloom);
    const bokeh = new BokehPass(this.scene, this.camera, { focus: 8, aperture: 0.00022, maxblur: 0.0038 });
    const origBokehRender = bokeh.render.bind(bokeh);
    bokeh.render = (r, wb, rb, dt, mask) => {
      this.env.setBokehDepthHidden(true);
      try {
        origBokehRender(r, wb, rb, dt, mask);
      } finally {
        this.env.setBokehDepthHidden(false);
      }
    };
    bokeh.enabled = false;
    this.bokeh = bokeh;
    composer.addPass(bokeh);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.syncRenderMode();

    this.input.attach(renderer.domElement);
    this.bindHangarPointer();
    window.addEventListener('resize', this.resizeBound);
    window.addEventListener('orientationchange', this.resizeBound);
    document.addEventListener('visibilitychange', this.hideHandler);
    this.bindAudioUnlock();
    this.resize();
    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  private bindAudioUnlock(): void {
    if (this.audioBound) return;
    this.audioBound = true;
    const unlock = (): void => {
      this.audio.unlock();
      if (this.audio.ready) {
        this.audio.setVolume(this.settings.volume);
        this.audio.setMuted(this.settings.muted);
        if (this.mode !== 'boot' && this.mode !== 'debrief') this.audio.startAmbient();
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
  }

  resize(): void {
    if (!this.container) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camDist = aspect < 1.3 ? clamp(12.5 * 1.3 / aspect, 12.5, 34) : 12.5;
    this.camera.updateProjectionMatrix();
    const dpr = this.pixelRatio();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(dpr);
    this.composer?.setSize(w, h);
    this.bloom?.setSize(w / 2, h / 2);
    this.bokeh?.setSize(w, h);
    this.particles?.setViewport(h * dpr, this.camera.fov);
  }

  private pixelRatio(): number {
    const dpr = window.devicePixelRatio || 1;
    const q = this.settings.quality;
    return q === 'low' ? 1 : q === 'medium' ? Math.min(dpr, 1.5) : Math.min(dpr, 2);
  }

  /** Showcase (Hangar / Launching) vs Gameplay rendering budget: heavy features never run during gameplay. */
  private syncRenderMode(): void {
    if (!this.renderer || !this.env) return;
    const inShowcase = this.mode === 'hangar' || this.mode === 'launching';
    const q = this.settings.quality;
    const highShadows = inShowcase && q !== 'low';
    this.renderer.shadowMap.enabled = highShadows;
    this.env.key.castShadow = highShadows;
    this.env.setReflectorEnabled(highShadows);
    this.scene.environmentIntensity = inShowcase ? 0.95 : 0.55;
    this.env.rimDir.intensity = inShowcase ? 0.85 : 0.65;
    if (this.bokeh) this.bokeh.enabled = this.mode === 'hangar' && q === 'high';
  }

  applySettings(s: GameSettings): void {
    this.settings = { ...s };
    this.audio.setMuted(s.muted);
    this.audio.setVolume(s.volume);
    if (!s.tacticalScan) { this.introCooldown = 0; this.pendingScans.length = 0; } // no call-outs → no intro gating either
    this.syncRenderMode();
    // Intensitas Efek: bloom strength/threshold, additive FX opacity and particle density — all live
    const fxScale = s.effects === 'normal' ? 1 : s.effects === 'soft' ? 0.6 : 0.35;
    if (this.bloom) {
      this.bloom.strength = 0.38 * fxScale;
      this.bloom.threshold = s.effects === 'normal' ? 1.25 : s.effects === 'soft' ? 1.45 : 2.0;
    }
    this.fx.setIntensity(fxScale);
    this.particles?.setIntensity(fxScale);
    if (this.ship) this.ship.group.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.Material).needsUpdate = true; });
    this.resize();
  }

  detach(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resizeBound);
    window.removeEventListener('orientationchange', this.resizeBound);
    document.removeEventListener('visibilitychange', this.hideHandler);
    this.input.detach();
    this.reticle?.dispose(); this.reticle = null;
    this.disposeShip();
    this.obstacles?.dispose();
    this.pickups?.dispose();
    this.projectiles.dispose();
    this.env?.dispose();
    this.particles?.dispose();
    this.fx.dispose();
    this.bokeh?.dispose(); this.bokeh = null;
    this.composer?.dispose(); this.composer = null;
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    this.audio.stopAmbient();
    this.container = null;
    this.pmrem?.dispose();
    this.envTex?.dispose();
    this.audio.dispose();
    disposeTextureCache();
  }

  get boundX(): number { return clamp(0.6 * this.camDist * this.camera.aspect - 1.3, 5, BOUND_X - 0.5); }
  get boundY(): number { return clamp(0.6 * this.camDist - 2.2, 4, BOUND_Y); }
  get time(): number { return this.r.time; }
  get isLive(): boolean { return this.mode === 'playing' || this.mode === 'dying' || this.mode === 'revive'; }

  // ─────────────────────────────────────────────────────────────────────────
  //  Main loop
  // ─────────────────────────────────────────────────────────────────────────
  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    // realDelta: wall-clock time — drives UI timers, hitstop, Tactical Scan slow-mo and cooldowns.
    // dt (→ sdt) is the game-time delta after hitstop and timeScale.
    const realDelta = Math.min(Math.max((now - this.lastTime) / 1000, 0), DT_MAX);
    this.lastTime = now;
    this.elapsed += realDelta;
    this.handleActions();
    let dt = realDelta;
    if (this.hitstop > 0) { this.hitstop -= realDelta; dt = 0; }
    const sdt = dt * this.timeScale;
    this.fx.beginFrame(); // transient beams / warning lines are re-drawn every frame
    this.particles?.beginFrame(); // refill the per-frame particle emission budget

    switch (this.mode) {
      case 'hangar': this.updateHangar(dt); break;
      case 'launching': this.updateLaunching(dt); break;
      case 'playing': case 'dying': case 'revive': this.updateGame(sdt, realDelta); break;
      default: break;
    }
    this.fx.update(sdt || dt * 0.2);
    this.syncCameraMatrix(); // reticle + scan lock must project through the camera this frame is rendered with
    this.reticle?.update(realDelta); // adaptive reticle + hit-marks, in step with the camera applied above
    this.render();
  };

  private handleActions(): void {
    let a: Action | null;
    while ((a = this.input.consume()) !== null) {
      if (a === 'pause') { if (this.mode === 'playing') this.pause(); else if (this.mode === 'paused') this.resume(); }
      else if (a === 'confirm') this.skipScan();
      else if (a === 'skill' && this.mode === 'playing') this.triggerSkill();
      else if (a === 'dash' && this.mode === 'playing') this.triggerDash();
    }
  }

  private setMode(m: EngineMode): void {
    this.mode = m;
    this.input.capture = m === 'playing' || m === 'launching' || m === 'dying';
    this.syncRenderMode();
    this.callbacks?.onMode(m);
  }

  private render(): void {
    if (this.settings.quality === 'low' || !this.composer) { this.renderer.render(this.scene, this.camera); return; }
    if (this.bloom) this.bloom.strength = (this.settings.effects === 'normal' ? 0.38 : this.settings.effects === 'soft' ? 0.22 : 0.12) + this.r.warp * 0.08;
    if (this.bokeh?.enabled) {
      const uniforms = this.bokeh.uniforms as Record<string, THREE.IUniform>;
      if (uniforms.focus) uniforms.focus.value = this.camera.position.distanceTo(this.shipGroup.position);
    }
    this.composer.render();
  }

  // ─────────────────────────────────────────────────────────────────────────
  //  Hangar
  // ─────────────────────────────────────────────────────────────────────────
  private pointerDistance(): number {
    const pts = [...this.pointers.values()];
    return pts.length >= 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
  }

  /** One finger / mouse = drag to rotate (turntable). Two fingers = pinch to zoom. */
  private bindHangarPointer(): void {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'hangar') return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.hangar.idle = 0;
      try { el.setPointerCapture(e.pointerId); } catch { /* pointer may already be released */ }
      if (this.pointers.size === 1) {
        this.hangar.dragging = true;
        this.lastPX = e.clientX; this.lastPY = e.clientY;
        el.style.cursor = 'grabbing';
      } else {
        this.hangar.dragging = false;
        this.pinchDist = this.pointerDistance();
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (this.mode !== 'hangar' || !this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.hangar.idle = 0;
      if (this.pointers.size >= 2) {
        const d = this.pointerDistance();
        if (this.pinchDist > 0 && d > 0) this.hangarZoom((this.pinchDist - d) * 0.03);
        this.pinchDist = d;
        return;
      }
      if (!this.hangar.dragging) return;
      this.hangarDrag(e.clientX - this.lastPX, e.clientY - this.lastPY);
      this.lastPX = e.clientX; this.lastPY = e.clientY;
    });
    const end = (e: PointerEvent): void => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchDist = 0;
      if (this.pointers.size === 1) {
        const [p] = [...this.pointers.values()];
        this.lastPX = p.x; this.lastPY = p.y;
        this.hangar.dragging = true;
      } else if (this.pointers.size === 0) {
        this.hangar.dragging = false;
        el.style.cursor = 'grab';
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      if (this.mode !== 'hangar') return;
      e.preventDefault();
      this.hangarZoom(Math.sign(e.deltaY) * 0.6);
    }, { passive: false });
  }

  hangarDrag(dx: number, dy: number): void {
    const h = this.hangar;
    h.tYaw += dx * 0.012; // turntable: the near surface follows the pointer
    h.tPitch = clamp(h.tPitch + dy * 0.008, -0.35, 1.1);
    h.idle = 0;
  }

  hangarZoom(delta: number): void {
    this.hangar.tDist = clamp(this.hangar.tDist + delta, 5, 14);
    this.hangar.idle = 0;
  }

  showHangar(shipId: ShipId, colors: ShipColorsTuple, locked: boolean): void {
    this.clearWorld();
    this.timeScale = 1;
    this.hitstop = 0;
    this.env.setSector(0);
    this.env.showPlatform(true);
    this.r = createRun(shipId, colors);
    this.hangar.shipId = shipId;
    this.hangar.colors = [...colors] as ShipColorsTuple;
    this.hangar.locked = locked;
    this.buildShip(shipId, colors, locked);
    this.shipGroup.position.set(0, 0.4, 0);
    this.shipGroup.rotation.set(0, Math.PI + HANGAR_YAW, 0);
    Object.assign(this.hangar, { yaw: Math.PI + HANGAR_YAW, pitch: 0.22, dist: 7.6, tYaw: Math.PI + HANGAR_YAW, tPitch: 0.22, tDist: 7.6 });
    this.input.clearQueue();
    this.setMode('hangar');
    this.audio.startAmbient();
    this.audio.setAmbientIntensity(0.2);
    // achievements that do not need a run (fleet / codex / progression) — never double-rewarded
    for (const a of evaluatePassiveAchievements()) this.callbacks?.onAchievement(a);
    this.emitHud();
  }

  setHangarShip(shipId: ShipId, colors: ShipColorsTuple, locked: boolean): void {
    if (this.mode !== 'hangar') { this.showHangar(shipId, colors, locked); return; }
    this.hangar.shipId = shipId;
    this.hangar.colors = [...colors] as ShipColorsTuple;
    this.hangar.locked = locked;
    this.buildShip(shipId, colors, locked);
  }

  setHangarColors(colors: ShipColorsTuple): void {
    this.hangar.colors = [...colors] as ShipColorsTuple;
    this.ship?.setColors(colors);
  }

  setHangarLocked(locked: boolean): void {
    this.hangar.locked = locked;
    this.ship?.setLocked(locked);
  }

  private clearWorld(): void {
    this.obstacles.releaseAll();
    this.projectiles.clear();
    this.pickups.clear();
    this.particles.clear();
    this.fx.clear();
    this.boss = null;
  }

  private buildShip(shipId: ShipId, colors: ShipColorsTuple, locked: boolean): void {
    this.disposeShip();
    this.shipDef = getShip(shipId);
    const v = buildShip(shipId, colors);
    v.setLocked(locked);
    this.ship = v;
    this.shipGroup.add(v.group);
    this.shipGroup.visible = true;
  }

  private disposeShip(): void {
    if (this.ship) { this.shipGroup.remove(this.ship.group); this.ship.dispose(); this.ship = null; }
    for (const d of this.drones) { this.shipGroup.remove(d.handle.group); d.handle.dispose(); }
    this.drones = [];
  }

  private updateHangar(dt: number): void {
    const h = this.hangar;
    h.idle += dt;
    if (!h.dragging && h.idle > 2.5) h.tYaw += dt * 0.25;
    h.yaw = damp(h.yaw, h.tYaw, 10, dt);
    h.pitch = damp(h.pitch, h.tPitch, 10, dt);
    h.dist = damp(h.dist, h.tDist, 8, dt);
    // portrait / tablet: the fixed 7.6 framing crops the model, so scale the whole zoom range (drag = rotate,
    // pinch = zoom) by the viewport's aspect. Desktop aspect ≥ 1.3 → fit = 7.6, i.e. exactly the old behaviour.
    const fitDist = this.camera.aspect < 1.3 ? clamp(7.6 * Math.pow(1.3 / this.camera.aspect, 0.85), 7.6, 15) : 7.6;
    const dist = fitDist * (h.dist / 7.6);
    this.env.update(dt, 6, 0);
    const t = this.elapsed;
    this.shipGroup.position.y = 0.4 + Math.sin(t * 1.2) * 0.12;
    this.shipGroup.rotation.z = Math.sin(t * 0.9) * 0.04;
    this.shipGroup.rotation.x = Math.sin(t * 0.7) * 0.05;
    this.shipGroup.rotation.y = h.yaw;
    this.env.setContactShadow(this.shipGroup.position.y, !h.locked);
    if (this.ship) {
      this.ship.update(t, dt, 0.3, 0, 0);
      if (!h.locked && Math.random() < 0.5) {
        for (const p of this.ship.exhaust) {
          this.tmpV.copy(p).applyEuler(this.shipGroup.rotation).add(this.shipGroup.position);
          this.particles.emit({ x: this.tmpV.x, y: this.tmpV.y, z: this.tmpV.z, count: 1, color: h.colors[2], speed: [0.4, 1], dir: { x: 0, y: -0.4, z: 1 }, spread: 0.3, size: [0.1, 0.25], life: [0.3, 0.7], drift: 0 });
        }
      }
    }
    this.particles.update(dt, 0);
    this.rimFollow();
    // fixed camera on the +Z side; the drag rotates the SHIP (turntable), pitch only raises/lowers the camera
    this.tmpV.set(0, Math.sin(h.pitch) * dist + 0.4, Math.cos(h.pitch) * dist);
    this.camPos.lerp(this.tmpV, 1 - Math.exp(-12 * dt));
    // portrait: look below the ship so it sits in the upper third (above the bottom sheet UI)
    const lift = this.camera.aspect < 0.8 ? 0.26 : this.camera.aspect < 1.3 ? 0.14 : 0;
    this.camLook.lerp(this.tmpV2.set(0, 0.3 - dist * lift, 0), 1 - Math.exp(-12 * dt));
    this.camFov = damp(this.camFov, 50, 6, dt);
    this.applyCamera(0);
  }

  // ─────────────────────────────────────────────────────────────────────────
  //  Launch → run
  // ─────────────────────────────────────────────────────────────────────────
  launch(shipId: ShipId, colors: ShipColorsTuple): void {
    if (this.mode !== 'hangar') return;
    this.hangar.shipId = shipId;
    this.hangar.colors = [...colors] as ShipColorsTuple;
    this.buildShip(shipId, colors, false);
    this.r = createRun(shipId, colors);
    this.launchFrom.copy(this.camPos);
    this.launchFromLook.copy(this.camLook);
    this.launchFromFov = this.camFov;
    this.launchYaw = this.hangar.yaw;
    this.setMode('launching');
    this.emitHud(); // the HUD is live during the 1.5 s launch — show the new ship's hull (not the previous run's snapshot)
    this.audio.playSkill('launch');
    this.audio.setAmbientIntensity(0.7);
  }

  private updateLaunching(dt: number): void {
    const r = this.r;
    r.launchT = Math.min(1, r.launchT + dt / 1.5);
    const t = r.launchT;
    const e = t * t * (3 - 2 * t);
    this.env.showPlatform(t < 0.45);
    this.env.setContactShadow(this.shipGroup.position.y, t < 0.45);
    this.env.update(dt, lerp(6, 24, e), e);
    this.shipGroup.position.set(0, lerp(0.4 + Math.sin(this.elapsed * 1.2) * 0.12, 0, e), lerp(0, 4, e * e));
    this.shipGroup.rotation.z = lerp(Math.sin(this.elapsed * 0.9) * 0.04, 0, e);
    this.shipGroup.rotation.x = lerp(Math.sin(this.elapsed * 0.7) * 0.05, -0.12 * (1 - e), e);
    this.shipGroup.rotation.y = lerp(this.launchYaw, this.launchYaw > Math.PI ? Math.PI * 2 : 0, e);
    if (this.ship) {
      this.ship.update(this.elapsed, dt, 0.3 + e * 1.2, 0, 0);
      const thrust = e * e;
      for (const p of this.ship.exhaust) {
        this.tmpV.copy(p).applyEuler(this.shipGroup.rotation).add(this.shipGroup.position);
        this.particles.emit({ x: this.tmpV.x, y: this.tmpV.y, z: this.tmpV.z, count: Math.round(1 + thrust * 4), color: this.hangar.colors[2], color2: '#ffffff', speed: [3, 9 * thrust], dir: { x: 0, y: 0, z: 1 }, spread: 0.25, size: [0.15, 0.4], life: [0.2, 0.5], drift: 0 });
      }
    }
    this.particles.update(dt, lerp(6, 24, e));
    this.rimFollow();
    this.chasePose(this.tmpV, this.tmpV2);
    this.camPos.lerpVectors(this.launchFrom, this.tmpV, e);
    this.camLook.lerpVectors(this.launchFromLook, this.tmpV2, e);
    this.camFov = lerp(this.launchFromFov, 62, e);
    this.applyCamera(0);
    if (t >= 1) this.startRun();
  }

  private startRun(): void {
    this.input.setTouchAxis(0, 0); // a stick released while the HUD was gone must not drag the new run
    const r = this.r;
    this.shipDef = getShip(r.shipId);
    r.maxHp = this.shipDef.maxHp + (this.shipDef.passive.id === 'bulkhead' ? 2 : 0);
    r.hp = r.maxHp;
    r.shieldRegen = this.shipDef.passive.id === 'bulkhead' ? 25 : 0;
    r.worldSpeed = 24;
    this.env.showPlatform(false);
    this.shipGroup.position.set(0, 0, 0);
    this.shipGroup.rotation.set(0, 0, 0);
    this.clearWorld();
    this.spawner.reset();
    this.buildDrones();
    this.input.clearQueue();
    this.deathDone = false;
    this.isRunFinalized = false;
    this.revivePending = false;
    this.r.coinsBankedAmount = 0;
    this.highScoreAtStart = saveStore.get().highScore;
    this.recordBroken = false;
    // a short breather after launch, then one intro window per call-out (see Tactical Scan)
    this.introCooldown = GameEngine.INTRO_START;
    this.scanHoldT = 0;
    this.scan = null;
    this.pendingScans.length = 0;
    this.bossPull = null;
    this.timeScale = 1;
    this.hitstop = 0;
    this.shakeAmp = 0;
    this.camFov = 62;
    this.chasePose(this.camPos, this.camLook);
    this.setMode('playing');
    this.audio.setAmbientIntensity(0.8);
    this.callbacks?.onToast(`${this.shipDef.code} ${this.shipDef.name} — misi dimulai. Semoga beruntung, Pilot.`, 'info');
    this.emitHud();
  }

  private buildDrones(): void {
    for (const d of this.drones) { this.shipGroup.remove(d.handle.group); d.handle.dispose(); }
    this.drones = [];
    const make = (off: number, color: string): DroneUnit => {
      const handle = buildDrone(color);
      this.shipGroup.add(handle.group);
      return { handle, phase: Math.random() * 6, fireTimer: 0.5 + Math.random() * 0.5, offset: off };
    };
    if (this.shipDef.passive.id === 'apexSovereign') { this.drones.push(make(1, this.r.colors[2]), make(-1, this.r.colors[2])); }
    const wing = this.r.buffs.get('wingman')?.stacks ?? 0;
    for (let i = 0; i < wing; i++) this.drones.push(make((i % 2 === 0 ? 1 : -1) * (2 + i), '#10B981'));
  }

  addWingmanDrone(): void {
    const d: DroneUnit = { handle: buildDrone('#10B981'), phase: Math.random() * 6, fireTimer: 0.5, offset: this.drones.length % 2 === 0 ? 2.4 : -2.4 };
    this.shipGroup.add(d.handle.group);
    this.drones.push(d);
  }

  /** instant restart with the same ship & colours (only from the debrief — a paused run must be finalized first) */
  restart(): void {
    if (this.mode !== 'debrief') return;
    const r = this.r;
    this.disposeShip();
    this.buildShip(r.shipId, r.colors, false);
    this.r = createRun(r.shipId, r.colors);
    this.shipGroup.position.set(0, 0, 0);
    this.shipGroup.rotation.set(0, 0, 0);
    this.shipGroup.visible = true;
    this.startRun();
  }

  pause(): void {
    if (this.mode !== 'playing') return;
    this.abortScan(); // a scan must never leave the game in slow motion
    this.input.setTouchAxis(0, 0); // the HUD (and its stick) unmounts on pause — never leave an axis stuck
    this.setMode('paused');
    this.audio.setAmbientIntensity(0.3);
  }

  /** Leave a paused run the honest way: finalize exactly like a death (coins, records, stats, contracts, Top 5)
   *  and show the debrief. No revive offer is ever made on a voluntary end. */
  abortRun(reason: 'aborted' | 'restart'): void {
    if (this.mode !== 'paused') return;
    this.finalizeRun(reason);
  }

  resume(): void {
    if (this.mode !== 'paused') return;
    this.input.clearQueue();
    this.input.setTouchAxis(0, 0);
    this.setMode('playing');
    this.audio.setAmbientIntensity(0.8);
  }

  quitToHangar(): void {
    const h = this.hangar;
    this.showHangar(h.shipId, h.colors, false);
  }

  // ─────────────────────────────────────────────────────────────────────────
  //  Gameplay update
  // ─────────────────────────────────────────────────────────────────────────
  private updateGame(sdt: number, dt: number): void {
    const r = this.r;
    const playing = this.mode === 'playing';
    if (playing) {
      const s = sdt;
      r.time += s;
      this.updateScan(dt);
      // leaving a call-out: ease the game back to full speed over ~0.6 s (never a snap). Chrono Slow /
      // Absolute Zero live in r.slowFactor, so they are untouched by this ramp.
      if (!this.scan) this.timeScale = damp(this.timeScale, 1, GameEngine.SCAN_RAMP, dt);
      r.noHitCur += s;
      if (r.noHitCur > r.noHitTime) r.noHitTime = r.noHitCur;
      this.checkRecord();
      r.wave = 1 + Math.floor(r.time / 20);
      const sec = clamp(1 + Math.floor(r.time / 60), 1, 4);
      if (sec !== r.sector) {
        r.sector = sec;
        this.env.setSector(sec - 1);
        this.callbacks?.onToast(`MEMASUKI SEKTOR ${sec} — ${getSector(sec - 1).name.toUpperCase()}`, 'ok');
        this.audio.playWarning();
        this.maybeCheckpoint(true);
      }
      r.worldSpeed = Spawner.worldSpeed(r.time); // soft cap at MAX_SPEED
      this.spawner.update(s);
      this.updateShip(s);
      this.updateWeapons(s);
      this.updateDrones(s);
      updateSkillEffects(this, s);
      updateBuffs(this, s);
      this.checkAchievementsLive(s);
      this.maybeCheckpoint(false);
    } else if (this.mode === 'dying') {
      r.dyingT += dt;
      this.timeScale = damp(this.timeScale, 0.22, 3, dt);
      if (r.dyingT > 1.2 && !this.deathDone) { this.deathDone = true; this.afterDeath(); }
    } else if (this.mode === 'revive') {
      if (!this.revivePending) {
        r.reviveT -= dt;
        if (r.reviveT <= 0) this.endRun();
      }
    }
    updateObstacles(this, sdt);
    updateBullets(this, sdt);
    updateEnemyBullets(this, sdt);
    updatePickups(this, sdt);
    this.pickups.update(sdt, r.worldSpeed);
    this.particles.update(sdt, playing || this.mode === 'dying' ? r.worldSpeed : 0);
    this.projectiles.update(sdt, r.worldSpeed, (x, y, z, max) => this.aimTarget(x, y, z, max), r.slowFactor);
    r.warp = damp(r.warp, r.dashTime > 0 ? 1 : r.overdrive > 0 ? 0.45 : 0, 6, dt);
    this.env.update(sdt, r.worldSpeed * (this.isLive ? 1 : 0.6), r.warp);
    this.rimFollow();
    this.updateCameraChase(dt);
    this.hudTimer += dt; // HUD cadence is real-time, independent of timeScale
    if (this.hudTimer > 1 / HUD_HZ) { this.hudTimer = 0; this.emitHud(); }
    if (this.scan) this.callbacks?.onScan(this.scanInfo());
  }

  private rimFollow(): void {
    const p = this.shipGroup.position;
    this.env.rim.position.set(p.x, p.y + 1.5, p.z + 2.5);
    this.env.rim.intensity = this.mode === 'hangar' ? 4 : 2.2;
  }

  private updateShip(s: number): void {
    const r = this.r;
    const def = this.shipDef;
    const ax = this.input.getAxis();
    const speedMult = 1 + (def.passive.id === 'adrenaline' ? 0.2 : 0) + (r.lastStand ? 0.4 : 0);
    const maxV = def.moveSpeed * speedMult * this.settings.sensitivity;
    this.sv.x = damp(this.sv.x, ax.x * maxV, 9, s);
    this.sv.y = damp(this.sv.y, ax.y * maxV, 9, s);
    let px = this.shipGroup.position.x + this.sv.x * s;
    let py = this.shipGroup.position.y + this.sv.y * s;
    for (const o of this.obstacles.activeList) {
      if (o.kind !== 'anomaly') continue;
      const d = Math.hypot(o.x - px, o.y - py);
      if (d < 9 && Math.abs(o.z) < 28 && d > 0.001) {
        const f = (1 - d / 9) * 11;
        px += ((o.x - px) / d) * f * s;
        py += ((o.y - py) / d) * f * s;
      }
    }
    if (this.bossPull && !this.bossActive) this.bossPull = null; // no boss → no pull
    const pull = this.bossPull;
    if (pull) {
      const d = Math.hypot(pull.x - px, pull.y - py);
      if (d > 0.001) { px += ((pull.x - px) / d) * pull.f * s; py += ((pull.y - py) / d) * pull.f * s; }
    }
    if (r.dashTime > 0) {
      r.dashTime -= s;
      px += r.dashDir.x * 46 * s;
      py += r.dashDir.y * 46 * s;
      r.dashRoll += (s * Math.PI * 2) / 0.3;
      this.fx.ghost(this.shipGroup.position.x, this.shipGroup.position.y, 0.6, r.colors[2], 0.9, 0.5, 2.2, 0.3);
      this.particles.emit({ x: px, y: py, z: 1.2, count: 4, color: r.colors[2], color2: '#ffffff', speed: [2, 6], dir: { x: 0, y: 0, z: 1 }, spread: 0.5, size: [0.15, 0.35], life: [0.2, 0.45], drift: 0 });
      if (def.skill.id === 'phaseDash') this.phaseRupture(px, py, s); // Viper: phase straight through hazards
    } else r.dashRoll = 0;
    const bx = this.boundX, by = this.boundY;
    if (px > bx) { px = bx; this.sv.x = 0; } else if (px < -bx) { px = -bx; this.sv.x = 0; }
    if (py > by) { py = by; this.sv.y = 0; } else if (py < -by) { py = -by; this.sv.y = 0; }
    this.shipGroup.position.set(px, py, 0);
    const roll = clamp(-this.sv.x / maxV, -1, 1) * 0.75;
    const pitch = clamp(this.sv.y / maxV, -1, 1) * 0.42;
    this.shipGroup.rotation.z = damp(this.shipGroup.rotation.z, roll, 10, s) + (r.dashTime > 0 ? r.dashRoll : 0);
    this.shipGroup.rotation.x = damp(this.shipGroup.rotation.x, pitch, 10, s);
    this.shipGroup.rotation.y = 0; // nose toward -Z (away from the chase camera)
    const thrust = clamp(Math.hypot(this.sv.x, this.sv.y) / maxV, 0, 1) * 0.6 + 0.4 + r.warp * 0.5;
    r.thrust = thrust;
    this.ship?.update(this.elapsed, s, thrust, clamp(this.sv.x / maxV, -1, 1), clamp(this.sv.y / maxV, -1, 1));
    if (this.ship && Math.random() < 0.7) {
      for (const p of this.ship.exhaust) {
        this.tmpV.copy(p).applyEuler(this.shipGroup.rotation).add(this.shipGroup.position);
        this.particles.emit({ x: this.tmpV.x, y: this.tmpV.y, z: this.tmpV.z, count: 1, color: r.colors[2], color2: '#ffffff', speed: [4, 10], dir: { x: 0, y: 0, z: 1 }, spread: 0.3, size: [0.12, 0.3], life: [0.18, 0.4], drift: 0 });
      }
    }
    if (r.invuln > 0) {
      r.invuln -= s;
      this.ship?.setOpacity(r.phaseTime > 0 ? 0.35 : Math.sin(this.elapsed * 30) > 0 ? 0.4 : 1);
      if (r.invuln <= 0) this.ship?.setOpacity(r.phaseTime > 0 ? 0.35 : 1);
    } else if (r.phaseTime > 0) {
      r.phaseTime -= s;
      this.ship?.setOpacity(0.35);
      if (r.phaseTime <= 0) this.ship?.setOpacity(1);
    }
    if (r.skillCd > 0) {
      r.skillCd -= s;
      if (r.skillCd <= 0 && !r.skillWasReady) { r.skillWasReady = true; this.audio.playSkillReady(); }
    }
    if (r.dashCd > 0) r.dashCd -= s;
    if (r.shieldRegen > 0) {
      r.shieldRegen -= s;
      if (r.shieldRegen <= 0 && this.shipDef.passive.id === 'bulkhead' && r.shieldCharges < 1) { r.shieldCharges = 1; this.audio.playPickup('permanent'); }
    }
    if (r.hp / r.maxHp < 0.3 && this.mode === 'playing') {
      this.lowHpBeep -= s;
      if (this.lowHpBeep <= 0) { this.lowHpBeep = 0.7; this.audio.playLowHpWarning(); }
    }
    r.scoreFrac += s * 10 * r.comboMult * (r.buffs.has('doubleScore') ? 2 : 1);
    if (r.scoreFrac >= 1) { const n = Math.floor(r.scoreFrac); r.score += n; r.scoreFrac -= n; }
    this.audio.setAmbientIntensity(0.7 + r.warp * 0.3);
  }

  // ─────────────────────────────────────────────────────────────────────────
  //  Weapons
  // ─────────────────────────────────────────────────────────────────────────
  private updateWeapons(s: number): void {
    const r = this.r;
    const w = this.shipDef.weapon;
    r.fireCd -= s;
    if (!(this.settings.autoFire || this.input.fireHeld())) return;
    if (w.type === 'thermalBeam') { this.updateThermalBeam(s); return; }
    if (r.fireCd > 0) return;
    const rateMult = (r.buffs.has('rapidFire') ? 2 : 1) * (r.overdrive > 0 ? 2 : 1) * (r.lastStand ? 1.4 : 1);
    r.fireCd += 1 / (w.fireRate * rateMult);
    if (w.type === 'chainLightning') this.fireChainLightning(); else this.fireProjectiles();
  }

  /** world position of muzzle `i` (shared by the weapons and the adaptive reticle) */
  muzzleWorld(i: number, out: THREE.Vector3): THREE.Vector3 {
    const n = this.ship ? Math.max(1, this.ship.muzzles.length) : 1;
    const mz = this.ship?.muzzles[i % n];
    return mz ? out.copy(mz).applyEuler(this.shipGroup.rotation).add(this.shipGroup.position) : out.copy(this.shipGroup.position).add(this.tmpV2.set(0, 0, -1.5));
  }

  private fireProjectiles(): void {
    const r = this.r;
    const w = this.shipDef.weapon;
    const P = this.projectiles;
    const lvl = r.weaponLevel;
    const dmgBase = w.damage * this.damageMult();
    const glow = r.colors[2];
    const pierceAll = r.buffs.has('hyperBeam') ? -1 : 0;
    const straight = r.overdrive > 0;
    const big = r.aoeCharge;
    if (big) { r.aoeCharge = false; r.buffs.delete('overcharge'); }
    const px = this.shipGroup.position.x;
    const dmg = (m: number): number => dmgBase * (big ? m : 1);
    const sizeBig: [number, number, number] = [1.1, 1.1, 3.2];
    // the volley's shape (muzzles, offsets, launch speeds) comes from the one layout the Adaptive Weapon
    // Reticle also draws from (Volley.ts) — the reticle's mark count always equals the real projectile count
    const volley = weaponVolley(w.type, lvl, straight, r.missileSide ^ 1);
    if (w.type === 'homingMissiles') r.missileSide ^= volley.length & 1; // missiles alternate wing rails, volley to volley
    type Opts = Partial<Parameters<typeof P.add>[0]>;
    const spawn = (it: VolleyItem, opts: Opts) => {
      this.muzzleWorld(it.mz, this.tmpV);
      P.add({
        x: (it.base === 'ship' ? px : this.tmpV.x) + it.x, y: this.tmpV.y, z: this.tmpV.z, vx: it.vx, vz: it.vz,
        dmg: 1, kind: 'pulse', color: glow, ...opts,
      } as Parameters<typeof P.add>[0]);
    };
    switch (w.type) {
      case 'twinPulse': {
        for (const it of volley) spawn(it, { dmg: dmg(6), kind: big ? 'big' : 'pulse', size: big ? sizeBig : [0.42, 0.42, 2.0], radius: big ? 0.9 : 0.34, pierce: big ? 2 : pierceAll, aoe: big ? 4 : 0 });
        break;
      }
      case 'triNeedle': {
        for (const it of volley) spawn(it, { dmg: dmg(6), kind: big ? 'big' : 'needle', size: big ? [0.8, 0.8, 2.8] : [0.16, 0.16, 1.6], radius: big ? 0.7 : 0.26, pierce: big ? 2 : pierceAll, aoe: big ? 3.5 : 0 });
        break;
      }
      case 'flakSpread': {
        for (const it of volley) spawn(it, { dmg: dmg(5), kind: big ? 'big' : 'plasma', size: big ? [1.3, 1.3, 1.3] : [0.6, 0.6, 0.9], radius: big ? 1 : 0.5, pierce: big ? 2 : pierceAll, aoe: big ? 4.5 : 0 });
        break;
      }
      case 'cryoShards': {
        for (const it of volley) spawn(it, { dmg: dmg(5), kind: big ? 'big' : 'shard', size: big ? [0.9, 0.9, 2.4] : [0.36, 0.36, 1.2], radius: big ? 0.8 : 0.34, split: !big, pierce: big ? 1 : pierceAll, aoe: big ? 4 : 0 });
        break;
      }
      case 'ricochetDisc': {
        // Supernova Resonance (5 s after the detonation): discs bounce twice more and hit 50 % harder, glowing pink
        const res = r.resonance > 0;
        for (const it of volley) spawn(it, { dmg: dmg(5) * (res ? 1.5 : 1), kind: big ? 'big' : 'disc', color: res ? '#f0abfc' : glow, size: big ? [1.6, 1.6, 0.8] : [0.9, 0.9, 0.3], radius: big ? 1 : 0.6, ricochet: 2 + Math.floor(lvl / 2) + (res ? 2 : 0), homing: 6, pierce: big ? 1 : 0, aoe: big ? 4 : 0 });
        break;
      }
      case 'homingMissiles': {
        for (const it of volley) spawn(it, { dmg: dmg(5), kind: big ? 'big' : 'missile', size: big ? [0.8, 0.8, 2.6] : [0.18, 0.18, 0.7], radius: big ? 0.8 : 0.3, homing: 7, pierce: big ? 1 : pierceAll, aoe: big ? 3.5 : 1.2 });
        break;
      }
      case 'prismWave': {
        for (const it of volley) spawn(it, { dmg: dmg(5), kind: big ? 'big' : 'wave', size: big ? [2.2, 2.2, 1] : [1.1 + lvl * 0.18, 0.5, 0.5], radius: big ? 1.6 : 0.9 + lvl * 0.12, pierce: 1, aoe: big ? 5 : 0 });
        break;
      }
      case 'omegaCannon': {
        const [rail, ...wing] = volley;
        if (rail) spawn(rail, { dmg: dmg(4), kind: big ? 'big' : 'rail', size: big ? [1.2, 1.2, 4.5] : [0.2, 0.2, 3.6], radius: big ? 1 : 0.38, pierce: -1, aoe: big ? 5 : 0 });
        wing.forEach((it, i) => spawn(it, { dmg: dmgBase * (i < 2 ? 0.55 : 0.45), kind: 'plasma', size: [0.36, 0.36, 1.3], radius: 0.34, pierce: pierceAll }));
        break;
      }
      default: break;
    }
    this.audio.playShoot(r.shipId);
    this.fireFeedback();
    this.ship?.triggerRecoil?.(w.type === 'omegaCannon' ? 1.4 : 1.0);
    this.muzzleWorld(0, this.tmpV);
    this.particles.emit({ x: this.tmpV.x, y: this.tmpV.y, z: this.tmpV.z, count: 3, color: glow, color2: '#ffffff', speed: [3, 7], dir: { x: 0, y: 0, z: -1 }, spread: 0.4, size: [0.15, 0.3], life: [0.08, 0.2], drift: 0 });
  }

  /** thermal beam: continuous piercing line damaging the whole column */
  private updateThermalBeam(s: number): void {
    const r = this.r;
    const px = this.shipGroup.position.x, py = this.shipGroup.position.y + 0.05;
    // Solar Overheat (5 s after Solar Flare): the beam is 60 % wider and 50 % hotter, burning white-gold
    const heat = r.overheat > 0;
    const wide = r.weaponLevel * 0.12 + (r.buffs.has('hyperBeam') ? 0.3 : 0) + (r.overdrive > 0 ? 0.25 : 0) + (heat ? 0.3 : 0);
    const flick = 0.9 + Math.sin(this.elapsed * 40) * 0.1;
    this.fx.beamGlow(px, py, -1.6, px, py, -160, heat ? '#fde68a' : r.colors[2], (0.28 + wide) * flick * (heat ? 1.3 : 1), 0.85);
    if (Math.random() < 0.6) this.particles.emit({ x: px, y: py, z: -2, count: 1, color: r.colors[2], color2: '#ffffff', speed: [2, 5], dir: { x: 0, y: 0, z: -1 }, spread: 0.5, size: [0.1, 0.25], life: [0.1, 0.3], drift: 0 });
    this.beamSoundTimer -= s;
    if (this.beamSoundTimer <= 0) { this.audio.playShoot(r.shipId); this.beamSoundTimer = 0.18; this.fireFeedback(); this.ship?.triggerRecoil?.(0.45); }
    const dmg = this.shipDef.weapon.damage * this.damageMult() * (r.overdrive > 0 ? 1.6 : 1) * (heat ? 1.5 : 1) * s;
    let burstAt: { x: number; y: number; z: number } | null = null;
    const reach = (0.35 + wide * 0.5) * (heat ? 1.3 : 1);
    for (const o of this.obstacles.activeList) {
      if (o.radius <= 0 && o.kind !== 'gate') continue;
      if (o.z > -1.2 || o.z < -160) continue;
      if (Math.hypot(o.x - px, o.y - py) < o.radius + reach) {
        if (!this.hitObstacle(o, dmg, px, py, true, reach)) continue; // a boss: the beam is on its armour, not on an orb
        const aim = this.aimPoint(o, px, py);
        if (r.aoeCharge && !burstAt) burstAt = { x: aim.x, y: aim.y, z: aim.z };
        this.hitMarker(o, aim.x, aim.y, aim.z, 140); // continuous beam: one steady marker per target, rate-limited
        if (o.active && Math.random() < 0.3) this.hitSpark(o, r.colors[2]);
      }
    }
    if (burstAt) {
      r.aoeCharge = false;
      r.buffs.delete('overcharge');
      const burstDmg = this.shipDef.weapon.damage * this.damageMult() * 4;
      const burstColor = heat ? '#fde68a' : r.colors[2];
      this.fx.shockwaveFacing(burstAt.x, burstAt.y, burstAt.z, burstColor, 0.4, 4.5, 0.35);
      this.particles.emit({ x: burstAt.x, y: burstAt.y, z: burstAt.z, count: 16, color: burstColor, color2: '#ffffff', speed: [5, 13], size: [0.22, 0.48], life: [0.2, 0.45], drift: 0.2 });
      this.audio.playExplosion('large');
      this.shake(0.22);
      areaDamage(this, burstAt.x, burstAt.y, burstAt.z, 4.5, burstDmg, 'bullet');
    }
  }

  /** chain lightning hitscan: nearest ahead, then jumps to nearby targets */
  private fireChainLightning(): void {
    const r = this.r;
    const px = this.shipGroup.position.x, py = this.shipGroup.position.y;
    const dmg = this.shipDef.weapon.damage * this.damageMult() * (r.aoeCharge ? 4 : 1);
    if (r.aoeCharge) { r.aoeCharge = false; r.buffs.delete('overcharge'); }
    const first = this.findTarget(px, py, -6, 26);
    if (!first) { r.fireCd = Math.max(r.fireCd, 0.1); return; }
    const visited = new Set<Obstacle>();
    let prevX = px, prevY = py, prevZ = -1.5;
    let cur: Obstacle | null = first;
    // Overload (4 s after EMP Storm): two more jumps and every jump hits as hard as the first
    const jumps = 2 + r.weaponLevel + (r.overload > 0 ? 2 : 0);
    const jumpDmg = r.overload > 0 ? 1 : 0.8;
    for (let i = 0; i < jumps && cur; i++) {
      if (!visited.has(cur)) {
        // the arc lands on a boss's nearest live weak point (its armour would take nothing)
        const aim = this.aimPoint(cur, prevX, prevY);
        this.fx.lightning(prevX, prevY, prevZ, aim.x, aim.y, aim.z, i === 0 ? r.colors[2] : r.overload > 0 ? '#4ade80' : '#fde047', 0.6);
        if (this.hitObstacle(cur, dmg * (i === 0 ? 1 : jumpDmg), aim.x, aim.y)) {
          this.hitMarker(cur, aim.x, aim.y, aim.z);
          this.hitSpark(cur, '#fde047');
        }
        visited.add(cur);
        prevX = aim.x; prevY = aim.y; prevZ = aim.z;
      }
      cur = this.nearestExcept(prevX, prevY, prevZ, 8, visited);
    }
    this.audio.playShoot(r.shipId);
    this.fireFeedback();
    this.ship?.triggerRecoil?.(0.9);
    this.shake(0.08);
  }

  /** nearest shootable obstacle to a point within `max` (z weighted ×0.3) — chain-lightning jumps */
  nearestExcept(x: number, y: number, z: number, max: number, skip: Set<Obstacle>): Obstacle | null {
    let best: Obstacle | null = null, bd = max * max;
    for (const o of this.obstacles.activeList) {
      if (skip.has(o) || o.radius <= 0 || o.kind === 'anomaly' || o.kind === 'gate') continue;
      const d = (o.x - x) ** 2 + (o.y - y) ** 2 + (o.z - z) ** 2 * 0.3;
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  findTarget(x: number, y: number, z: number, max: number): Obstacle | null {
    let best: Obstacle | null = null, bd = max * max;
    for (const o of this.obstacles.activeList) {
      if (o.radius <= 0 || o.kind === 'anomaly' || o.kind === 'gate' || o.z > z + 2) continue;
      const d = (o.x - x) ** 2 + (o.y - y) ** 2 + (o.z - z) ** 2 * 0.3;
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  private updateDrones(s: number): void {
    const r = this.r;
    const px = this.shipGroup.position.x, py = this.shipGroup.position.y;
    this.drones.forEach((d, i) => {
      d.phase += s * 2.2;
      const side = d.offset >= 0 ? 1 : -1;
      const rad = Math.abs(d.offset) + 0.3 + Math.sin(d.phase) * 0.25;
      d.handle.group.position.set(px + side * rad * 0.6, py + Math.sin(d.phase * 0.8) * 0.55 + 0.2 - (i % 2) * 0.4, 0.8 + Math.cos(d.phase) * 0.3);
      d.handle.group.rotation.z = Math.sin(d.phase) * 0.15;
      d.fireTimer -= s;
      if (d.fireTimer <= 0) {
        d.fireTimer = 0.55;
        const gp = d.handle.group.position;
        this.projectiles.add({ x: gp.x, y: gp.y, z: gp.z - 0.3, dmg: 0.55 * this.damageMult(), vz: -78, kind: 'drone', color: this.shipDef.passive.id === 'apexSovereign' && i < 2 ? r.colors[2] : '#10B981', size: [0.18, 0.18, 1.0], radius: 0.26, pierce: r.buffs.has('hyperBeam') ? -1 : 0 });
      }
    });
  }

  damageMult(): number { return this.r.buffs.has('comboFury') && this.r.comboKills > 0 ? 1.35 : 1; }

  sparkAt(x: number, y: number, z: number, color: string): void {
    this.particles.emit({ x, y, z, count: 3, color, color2: '#ffffff', speed: [3, 8], dir: { x: 0, y: 0, z: 1 }, spread: 0.9, size: [0.1, 0.25], life: [0.1, 0.3], drift: 0.5 });
  }

  hitSpark(o: Obstacle, color: string): void {
    this.particles.emit({ x: o.x, y: o.y, z: o.z + o.radius * 0.8, count: 3, color, color2: '#ffffff', speed: [3, 8], dir: { x: 0, y: 0, z: 1 }, spread: 0.9, size: [0.1, 0.25], life: [0.1, 0.3], drift: 0.5 });
  }

  /** Viper's Phase Dash: the ship is out of phase while dashing, so hazards on its path are torn apart as it
   *  passes through them (+50 score each, and each rupture keeps the phase alive a moment longer). A boss is
   *  grazed for continuous damage instead (12 / s while overlapped). */
  private phaseRupture(px: number, py: number, s: number): void {
    const r = this.r;
    for (const o of [...this.obstacles.activeList]) {
      if (!o.active || o.kind === 'gate' || o.kind === 'anomaly') continue;
      if (Math.abs(o.z) > 4 || dist2(o.x, o.y, px, py) > 2.2 + o.radius * 0.7) continue;
      if (o.kind === 'boss') { this.hitObstacle(o, 12 * s, px, py); continue; }
      this.fx.lightning(px, py, 0, o.x, o.y, o.z, r.colors[2], 0.7, 0.18);
      this.particles.emit({ x: o.x, y: o.y, z: o.z, count: 10, color: r.colors[1], color2: '#ffffff', speed: [4, 12], size: [0.12, 0.3], life: [0.2, 0.45], drift: 0.3 });
      destroyObstacle(this, o, 'skill');
      this.r.score += 50;
      r.invuln = Math.max(r.invuln, 0.5);
      this.float('PHASE +50', o.x, o.y, o.z, r.colors[1], 'sm');
    }
  }

  /** Apply damage to any obstacle; bosses route through their weak points (returns whether anything was damaged —
   *  a shot that only meets a boss's armour deals nothing). `reach` widens the weak-point hit box (beam width, blast
   *  radius). bx/by null on a boss = skill damage with no point of impact. */
  hitObstacle(o: Obstacle, dmg: number, bx: number | null, by: number | null, beam = false, reach = 0): boolean {
    if (!o.active) return false;
    if (o.kind === 'boss') return hitBoss(this, o, dmg, bx, by, beam, reach) !== null;
    o.hp -= dmg;
    o.hitFlash = 0.08;
    if (this.shipDef.passive.id === 'coronaBurn' && dmg < 1.5) o.burning = Math.max(o.burning, 2.5);
    if (o.kind === 'iron') this.audio.playMetalHit();
    if (o.hp <= 0) destroyObstacle(this, o, 'bullet');
    return true;
  }

  /** where a homing / arcing weapon should meet an obstacle: a boss is met at its live weak point nearest to (x, y),
   *  everything else at its centre */
  aimPoint(o: Obstacle, x: number, y: number): NodePoint {
    if (o.kind === 'boss' && o.state !== 0) {
      const n = closestLiveNode(o, x, y);
      if (n) return nodeWorld(o, n.w);
    }
    return { x: o.x, y: o.y, z: o.z };
  }

  /** findTarget, resolved to the point a projectile steers to (ProjectileSystem targetFinder) */
  aimTarget(x: number, y: number, z: number, max: number): NodePoint | null {
    const o = this.findTarget(x, y, z, max);
    return o ? this.aimPoint(o, x, y) : null;
  }

  // ─────────────────────────────────────────────────────────────────────────
  //  Camera
  // ─────────────────────────────────────────────────────────────────────────
  private chasePose(pos: THREE.Vector3, look: THREE.Vector3): void {
    const p = this.shipGroup.position;
    pos.set(p.x * 0.42, p.y * 0.38 + 2.9, this.camDist);
    look.set(p.x * 0.6, p.y * 0.55 + 0.4, -22);
  }

  private updateCameraChase(dt: number): void {
    this.chasePose(this.tmpV, this.tmpV2);
    this.camPos.lerp(this.tmpV, 1 - Math.exp(-6 * dt));
    this.camLook.lerp(this.tmpV2, 1 - Math.exp(-7 * dt));
    this.camFov = damp(this.camFov, 62 + this.r.warp * 11, 5, dt);
    this.shakeAmp = damp(this.shakeAmp, 0, 7, dt);
    this.applyCamera(this.shakeAmp * this.settings.shake);
  }

  private applyCamera(shake: number): void {
    const ox = (Math.random() - 0.5) * shake * 1.2, oy = (Math.random() - 0.5) * shake * 1.2;
    this.camera.position.set(this.camPos.x + ox, this.camPos.y + oy, this.camPos.z);
    this.camera.lookAt(this.camLook);
    this.camera.rotation.z += (Math.random() - 0.5) * shake * 0.02;
    if (Math.abs(this.camera.fov - this.camFov) > 0.01) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
      if (this.container) this.particles.setViewport(this.container.clientHeight * this.pixelRatio(), this.camFov);
    }
  }

  shake(amount: number): void { this.shakeAmp = Math.min(1.2, this.shakeAmp + amount); }
  setHitstop(sec: number): void { this.hitstop = Math.max(this.hitstop, sec); }

  // ─────────────────────────────────────────────────────────────────────────
  //  Spawning helpers
  // ─────────────────────────────────────────────────────────────────────────
  spawnObstacle(kind: ObstacleKind, x: number, y: number, z = -210, opts: { vz?: number; vx?: number; vy?: number } = {}): Obstacle {
    const o = this.obstacles.acquire(kind, x, y, z);
    const def = getObstacleDef(kind);
    o.hp = def.hp * Spawner.hpMult(this.r.time);
    o.maxHp = o.hp;
    o.score = def.score;
    o.coins = def.coins;
    o.vz = opts.vz ?? 0; o.vx = opts.vx ?? 0; o.vy = opts.vy ?? 0;
    o.spinX = rand(-0.6, 0.6); o.spinY = rand(-0.9, 0.9);
    return o;
  }

  spawnGate(ax: number, ay: number, bx: number, by: number): Obstacle {
    const cx = (ax + bx) / 2, cy = (ay + by) / 2;
    const o = this.obstacles.acquire('gate', cx, cy, -215);
    o.ax = ax - cx; o.ay = ay - cy; o.bx = bx - cx; o.by = by - cy;
    const a = Math.atan2(by - ay, bx - ax);
    const pa = o.parts.pylonA, pb = o.parts.pylonB;
    if (pa && pb) {
      pa.position.set(o.ax, o.ay, 0); pb.position.set(o.bx, o.by, 0);
      pa.rotation.y = pb.rotation.y = -a + Math.PI / 2;
    }
    o.phase = 0;
    this.audio.playWarning();
    return o;
  }

  spawnComet(x: number, y: number): Obstacle {
    const o = this.obstacles.acquire('comet', x, y, -150);
    o.state = 0;
    o.phase = 1.2;
    this.audio.playWarning();
    return o;
  }

  spawnDrone(x: number, y: number, z: number, idx: number): Obstacle {
    const o = this.obstacles.acquire('drone', x, y, z);
    o.data = idx;
    o.state = 0;
    o.shootTimer = rand(1.2, 2.6);
    o.vz = 32;
    return o;
  }

  spawnAnomaly(x: number, y: number): Obstacle {
    const o = this.obstacles.acquire('anomaly', x, y, -120);
    o.vz = 14;
    return o;
  }

  /** `target` = the fight the Spawner scheduled (variant + tier of the run's ladder rung). Without it: the rung the
   *  run is on right now (one per boss already beaten in this run — see data/bosses.ts `ladderRungFor`).
   *  `rematch` = a boss the run has met before, back at a higher tier. */
  spawnBoss(target?: { variant: number; tier: number; rematch?: boolean }): Obstacle {
    const pick = target ?? ladderRungFor(this.r.bossVariantsKilled);
    const variant = pick.variant, tier = pick.tier;
    const name = BOSS_DEFS[variant].name;
    this.boss = this.obstacles.acquire('boss', 0, 2.5, -150, variant);
    spawnBoss(this, this.boss, tier);
    this.boss.encountered = true;
    this.noteEncounter(this.boss);
    this.callbacks?.onToast(target?.rematch ? `REMATCH: ${name} ${romanTier(tier)} kembali lebih kuat!` : `PERINGATAN: ${name} ${romanTier(tier)} terdeteksi!`, 'warn');
    this.audio.playBossAlarm();
    this.callbacks?.onFlash('boss');
    return this.boss;
  }

  enemySpeedMult(): number { return Spawner.enemySpeed(this.r.time); }

  /** a maxed permanent buff converts into +1 HP (when hurt) or +40 coins */
  convertMaxed(id: BuffId, x: number, y: number, z: number): void {
    const r = this.r;
    r.maxedIds.add(id); // counts as a capped permanent for the "maxed out" achievement
    const def = getBuff(id);
    if (r.hp < r.maxHp) { r.hp++; this.float(`MAX ${def.name} → +1 HP`, x, y + 0.6, z, '#10B981', 'lg'); }
    else { this.addBonusCoins(40); this.float(`MAX ${def.name} → +40 KOIN`, x, y + 0.6, z, '#FBBF24', 'lg'); }
    this.audio.playCoin(4);
  }

  get bossActive(): boolean { return !!this.boss && this.boss.active; }

  // ─────────────────────────────────────────────────────────────────────────
  //  Input triggers
  // ─────────────────────────────────────────────────────────────────────────
  triggerSkill(): void { if (this.mode === 'playing') useSkill(this); }

  triggerDash(): void {
    const r = this.r;
    if (this.mode !== 'playing' || r.dashCd > 0 || r.dashTime > 0) return;
    const ax = this.input.getAxis();
    if (ax.x === 0 && ax.y === 0) return;
    r.dashDir = { x: ax.x, y: ax.y };
    r.dashTime = 0.3;
    r.dashCd = 2.6;
    r.invuln = Math.max(r.invuln, 0.35);
    this.audio.playDash();
    this.shake(0.15);
  }

  setTouchAxis(x: number, y: number): void { this.input.setTouchAxis(x, y); }
  setTouchFire(on: boolean): void { this.input.setTouchFire(on); }

  // ─────────────────────────────────────────────────────────────────────────
  //  Adaptive weapon reticle
  // ─────────────────────────────────────────────────────────────────────────
  /** HUD → engine: the overlay canvas (null on unmount). Hidden entirely while "Tampilkan Crosshair" is off. */
  setReticleCanvas(canvas: HTMLCanvasElement | null): void {
    this.reticle?.dispose();
    this.reticle = canvas ? new WeaponReticle(this, canvas) : null;
  }
  private fireFeedback(): void { this.reticle?.onFire(); }
  /** a projectile / beam / arc really hit something → micro hit-marker at that spot (pooled, rate-limited) */
  hitMarker(o: Obstacle, x: number, y: number, z: number, gapMs = 60): void { this.reticle?.addHit(o.uid, x, y, z, gapMs); }

  // ─────────────────────────────────────────────────────────────────────────
  //  HUD & events
  // ─────────────────────────────────────────────────────────────────────────
  emitHud(): void {
    const r = this.r;
    const buffs: HudSnapshot['buffs'] = [];
    for (const [id, b] of r.buffs) {
      if (id === 'lastStand' && !r.lastStand) continue;
      const def = getBuff(id);
      buffs.push({ id, name: def.name, category: def.category as 'permanent' | 'temporary' | 'situational', stacks: b.stacks, remaining: b.remaining, total: b.total });
    }
    const skillTimer = getSkillActiveTimer(this);
    const snap: HudSnapshot = {
      hp: Math.max(0, r.hp), maxHp: r.maxHp, shield: r.shieldCharges,
      score: Math.floor(r.score), combo: r.comboMult, comboKills: r.comboKills, comboProgress: clamp(r.comboTimer / 4, 0, 1),
      wave: r.wave, sector: r.sector, sectorName: getSector(r.sector - 1).name,
      coins: this.runCoins(), time: r.time, speedLine: r.warp,
      skillName: this.shipDef.skill.name, skillCd: Math.max(0, r.skillCd), skillCdMax: this.skillCdMax(),
      skillActive: skillTimer.active, skillActiveMax: skillTimer.max,
      dashCd: Math.max(0, r.dashCd), dashCdMax: 2.6,
      buffs,
      boss: this.boss && this.boss.active && this.boss.state >= 1 ? {
        name: bossName(this.boss), tier: this.boss.tier, variant: romanTier(this.boss.tier), hp: this.boss.hp, maxHp: this.boss.maxHp,
        timer: this.boss.overdrive ? 0 : Math.max(0, this.boss.timer), timerMax: this.boss.timerMax, enraged: this.boss.enraged, overdrive: this.boss.overdrive,
      } : null,
      lowHp: r.hp / r.maxHp < 0.3,
      event: (() => { const ev = this.spawner.currentEvent; return ev ? { name: ev.name, remaining: ev.remaining, total: ev.total } : null; })(),
      record: { target: this.highScoreAtStart, near: !this.recordBroken && this.highScoreAtStart > 0 && r.score >= this.highScoreAtStart * 0.85, broken: this.recordBroken },
    };
    this.lastHud = snap;
    this.callbacks?.onHud(snap);
  }

  skillCdMax(): number {
    const stacks = this.r.buffs.get('cooling')?.stacks ?? 0;
    return this.shipDef.skill.cooldown * (1 - Math.min(0.5, stacks * 0.1)); // Cooling Capacitor: up to −50%
  }

  /** "REKOR BARU!" — fires once per run when the previous high score is passed (never on a first run) */
  private checkRecord(): void {
    const r = this.r;
    if (this.recordBroken || this.highScoreAtStart <= 0 || r.score <= this.highScoreAtStart) return;
    this.recordBroken = true;
    this.audio.playRecordChime();
    this.callbacks?.onFlash('skill');
  }

  runCoins(): number { const c = this.r.coins; return c.base + c.crystal + c.boss + c.bonus; }

  addBonusCoins(amount: number): void {
    this.r.coins.bonus += amount;
    this.r.coins.total = this.runCoins();
  }

  /** camera matrices of the frame being built (applyCamera moves the camera; render() would refresh them too late) */
  syncCameraMatrix(): void {
    this.camera.updateMatrixWorld();
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
  }

  project(x: number, y: number, z: number): { x: number; y: number } {
    this.syncCameraMatrix();
    this.tmpV.set(x, y, z).project(this.camera);
    return { x: this.tmpV.x * 0.5 + 0.5, y: -this.tmpV.y * 0.5 + 0.5 };
  }

  float(text: string, x: number, y: number, z: number, color = '#ffffff', size: 'sm' | 'md' | 'lg' = 'md'): void {
    const p = this.project(x, y, z);
    this.callbacks?.onFloat({ id: this.floatId++, text, x: clamp(p.x, 0.05, 0.95), y: clamp(p.y, 0.08, 0.92), color, size });
  }

  addScore(n: number): void { this.r.score += n * this.r.comboMult * (this.r.buffs.has('doubleScore') ? 2 : 1); }

  addCombo(): void {
    const r = this.r;
    r.comboKills++;
    r.comboTimer = 4;
    const table = this.shipDef.passive.id === 'celestialLuck' ? COMBO_TABLE_FAST : COMBO_TABLE;
    const m = table.find(([k]) => r.comboKills >= k)?.[1] ?? 1;
    if (m > r.comboMult) { this.audio.playPickup('temporary'); this.float(`COMBO ×${m}`, this.shipGroup.position.x, this.shipGroup.position.y + 2.2, 0, '#38BDF8', 'lg'); }
    r.comboMult = m;
    r.maxCombo = Math.max(r.maxCombo, m);
    if (r.comboMult === 10 && !r.buffs.has('comboFury') && Math.random() < 0.3) dropBuff(this, this.shipGroup.position.x + 3, this.shipGroup.position.y, -6, 'comboFury');
  }

  resetCombo(): void {
    const r = this.r;
    r.comboKills = 0; r.comboMult = 1; r.comboTimer = 0;
    if (r.buffs.delete('comboFury')) this.callbacks?.onToast('Combo Fury hilang — combo terputus.', 'warn');
  }

  /** spawn coin pickups worth `amount` (after multipliers) */
  spawnCoins(x: number, y: number, z: number, amount: number, category: CoinCategory): void {
    const r = this.r;
    const total = Math.max(0, Math.round(amount * this.coinMult() * (r.buffs.has('goldenAura') ? 2 : 1)));
    if (total <= 0) return;
    if (total >= 12) {
      const per = Math.floor(total / 6);
      for (let i = 0; i < 6; i++) this.pickups.spawnCoin(x, y, z, i === 5 ? total - per * 5 : per, true, category);
    } else {
      for (let i = 0; i < total; i++) this.pickups.spawnCoin(x, y, z, 1, false, category);
    }
  }

  collectCoin(value: number, category: CoinCategory): void {
    const r = this.r;
    r.coinCombo = r.coinComboTimer > 0 ? Math.min(12, r.coinCombo + 1) : 0;
    r.coinComboTimer = 0.9;
    r.coins[category] += value;
    r.coins.total = this.runCoins();
    this.audio.playCoin(r.coinCombo);
  }

  coinMult(): number {
    const r = this.r;
    return (this.shipDef.passive.id === 'balancedHull' ? 1.15 : 1) * (1 + 0.2 * (r.buffs.get('bounty')?.stacks ?? 0));
  }

  // ─────────────────────────────────────────────────────────────────────────
  //  Death, revive, debrief
  // ─────────────────────────────────────────────────────────────────────────
  killShip(): void {
    if (this.isRunFinalized || (this.mode !== 'playing' && this.mode !== 'launching')) return; // a finished run cannot die again
    const r = this.r;
    r.hp = 0;
    this.abortScan();
    this.pendingScans.length = 0;
    this.bossPull = null;
    this.shipGroup.visible = false;
    this.projectiles.clearEnemy();
    const p = this.shipGroup.position;
    for (let i = 0; i < 4; i++) {
      this.particles.emit({ x: p.x + rand(-0.6, 0.6), y: p.y + rand(-0.3, 0.3), z: rand(-0.5, 0.5), count: 40, color: i < 2 ? '#fbbf24' : '#f43f5e', color2: '#ffffff', speed: [4, 22], size: [0.2, 0.7], life: [0.6, 1.6], drag: 0.8, drift: 0.2 });
      this.fx.shockwave(p.x, p.y, 0, i % 2 ? '#fbbf24' : '#f43f5e', 0.5, 6 + i * 2, 0.9);
    }
    this.audio.playExplosion('large');
    this.shake(1);
    this.hitstop = 0.09;
    r.dyingT = 0;
    this.deathDone = false;
    this.setMode('dying');
    this.timeScale = 1;
  }

  private afterDeath(): void {
    const r = this.r;
    this.bankCoins();
    if (this.shipDef.passive.id === 'apexSovereign' && !r.omegaReviveUsed) {
      r.omegaReviveUsed = true;
      this.callbacks?.onToast('APEX SOVEREIGN — Emergency Revive otomatis diaktifkan!', 'ok');
      this.performRevive();
      return;
    }
    if (r.revivesPaid < 1 && saveStore.get().coins >= 250) {
      r.reviveT = 6;
      this.setMode('revive');
      this.callbacks?.onReviveOffer(6);
      return;
    }
    this.endRun();
  }

  /** Bank only the coins not yet written (delta) — when a cloud runSession is active, finalizeRun persists coins authoritatively */
  bankCoins(): void {
    const r = this.r;
    const total = this.runCoins();
    r.coins.total = total;
    if (this.runSession) return;
    const delta = total - r.coinsBankedAmount;
    if (delta > 0) {
      r.coinsBankedAmount = total;
      saveStore.update((d) => { d.coins += delta; d.stats.totalCoins += delta; });
    }
  }

  /** paid revive from the offer screen (250 coins) — local fallback when no cloud session */
  revive(): void {
    if (this.mode !== 'revive') return;
    if (saveStore.get().coins < 250) { this.endRun(); return; }
    saveStore.update((d) => { d.coins -= 250; });
    this.completePaidRevive();
  }

  /** Complete a paid revive after server confirmation */
  completePaidRevive(): void {
    if (this.mode !== 'revive') return;
    this.r.revivesPaid++;
    this.r.reviveSpent += 250;
    this.performRevive();
  }

  private performRevive(): void {
    const r = this.r;
    r.hp = Math.max(1, Math.ceil(r.maxHp * 0.5));
    r.invuln = 2.5;
    r.dyingT = 0;
    this.shipGroup.visible = true;
    this.ship?.setOpacity(1);
    this.timeScale = 1;
    this.hitstop = 0;
    this.deathDone = false;
    this.revivePending = false;
    this.projectiles.clearEnemy();
    const p = this.shipGroup.position;
    this.fx.shockwave(p.x, p.y, 0, '#38bdf8', 0.5, 14, 0.7);
    this.fx.shockwave(p.x, p.y, 0, '#ffffff', 0.2, 9, 0.5);
    for (const o of [...this.obstacles.activeList]) {
      if (o.kind === 'boss' || o.kind === 'gate' || o.kind === 'anomaly') continue;
      if (Math.hypot(o.x - p.x, o.y - p.y) < 12 && o.z > -40) destroyObstacle(this, o, 'skill', true);
    }
    this.shake(0.6);
    this.audio.playRevive();
    this.callbacks?.onFlash('heal');
    this.float('REVIVE', p.x, p.y + 2, 0, '#10B981', 'lg');
    this.setMode('playing');
  }

  /** Single source of truth for ending a run. Idempotent (`isRunFinalized`): no double save, no lost progress. */
  endRun(reason: FinalizeReason = 'death'): void {
    this.finalizeRun(reason);
  }

  private finalizeRun(reason: FinalizeReason): void {
    if (this.mode === 'debrief' || this.isRunFinalized) return;
    this.isRunFinalized = true;
    this.revivePending = false;
    this.abortScan();
    this.pendingScans.length = 0;
    this.bossPull = null;
    this.bankCoins();
    this.timeScale = 1;
    this.projectiles.clearEnemy();
    this.setMode('debrief');
    const run = this.buildRunStats(reason);
    const hasCloudSession = !!this.runSession;
    const res = commitRun(run);
    if (!hasCloudSession) {
      for (const a of res.newAchievements) this.callbacks?.onAchievement(a);
    }
    const liveDefs = ACHIEVEMENTS.filter((a) => this.r.liveAchIds.includes(a.id));
    const initialNewAchs = [...liveDefs, ...res.newAchievements.filter((a) => !this.r.liveAchIds.includes(a.id))];
    const next = SHIPS.filter((s) => !saveStore.get().unlocked.includes(s.id)).sort((a, b) => a.price - b.price)[0] ?? null;
    this.audio.setAmbientIntensity(0.3);
    this.callbacks?.onDebrief(run, {
      isHighScore: res.isHighScore, isNewBestSector: res.isNewBestSector, newAchievements: initialNewAchs,
      coinsAfter: res.coinsAfter, nextShip: next, reason, previousHigh: res.previousHigh, topRank: null,
      verifying: hasCloudSession, flagged: false, inTop10: false, verifyError: null,
      finishedContracts: res.finishedContracts, contracts: saveStore.get().contracts,
      toastedAchIds: [...this.r.liveAchIds],
    });
  }

  /** Unlock an achievement mid-run. The reward is NOT paid here — it waits for the "Klaim" button (claimAchievement). */
  private award(a: AchievementDef): void {
    saveStore.update((d) => { if (!d.achievements.includes(a.id)) d.achievements.push(a.id); });
    if (!this.r.liveAchIds.includes(a.id)) this.r.liveAchIds.push(a.id);
    this.callbacks?.onAchievement(a);
  }

  buildRunStats(reason: FinalizeReason = 'death'): RunStats {
    const r = this.r;
    const c = r.coins;
    return {
      shipId: r.shipId, score: Math.floor(r.score), time: r.time, wave: r.wave, sector: r.sector,
      kills: r.kills, enemies: r.enemies, bossKills: r.bossKills, maxCombo: r.maxCombo, nearMisses: r.nearMisses, buffsPicked: r.buffsPicked,
      coins: { base: c.base, crystal: c.crystal, boss: c.boss, bonus: c.bonus, total: this.runCoins() },
      revives: r.revivesPaid + (r.omegaReviveUsed ? 1 : 0),
      skillsUsed: r.skillsUsed, noHitTime: r.noHitTime, nearMissStreak: r.nearMissStreak, bossFlawless: r.bossFlawless,
      magmaChainMax: r.magmaChainMax, eventsSurvived: r.eventsSurvived, maxedPerm: r.maxedIds.size,
      burnKills: r.burnKills, ghostKills: r.ghostKills, rechargeProcs: r.rechargeProcs, crystalKills: r.crystalKills,
      mineDamage: r.mineDamage, situationalPicked: r.situationalPicked, droneKills: r.droneKills,
      bossTiersKilled: [...r.bossTiersKilled], bossVariantsKilled: [...r.bossVariantsKilled],
      liveAchCoins: r.liveAchCoins, reviveSpent: r.reviveSpent, reason,
    };
  }

  private checkAchievementsLive(s: number): void {
    this.achTimer += s;
    if (this.achTimer < 1) return;
    this.achTimer = 0;
    const save = saveStore.get();
    const ctx = { run: this.buildRunStats('death'), save, liveCombo: this.r.comboMult, liveTime: this.r.time };
    for (const a of ACHIEVEMENTS) {
      if (save.achievements.includes(a.id) || !a.check(ctx)) continue;
      this.award(a);
      this.audio.playVictory();
      this.float(`ACHIEVEMENT: ${a.name} · KLAIM +${a.reward}`, this.shipGroup.position.x, this.shipGroup.position.y + 3, 0, '#FBBF24', 'lg');
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  //  Tactical Scan — first-encounter spotlight (no camera move, slow-mo in REAL time)
  // ─────────────────────────────────────────────────────────────────────────
  private static readonly SCAN_SLOW = 0.18;
  static readonly SCAN_DURATION = 2.2; // real seconds
  private static readonly SCAN_SKIP_GUARD = 0.3; // real seconds before [LEWATI] is accepted
  private static readonly SCAN_RAMP = 4.2;        // timeScale eases back to 1 with this rate (≈ −95 % after 0.7 s real time)
  static readonly INTRO_DELAY = 0;                 // no cooldown between Tactical Scan call-outs
  private static readonly INTRO_START = 4;        // real seconds of gating right after launch
  private static readonly SCAN_HOLD_MAX = 0.4;     // real seconds a call-out may be postponed for safety, at most

  /** Intro gating is active (and Tactical Scan is on): the Spawner must keep unseen hazards out of the
   *  slots — during the countdown, while a call-out is running, and while an unseen hazard is already on
   *  its way to its own scan (nothing new is wasted in a moment that cannot be scanned). */
  get introGating(): boolean {
    if (!this.settings.tacticalScan) return false;
    if (this.introCooldown > 0 || this.scan || this.pendingScans.length > 0) return true;
    for (const o of this.obstacles.activeList) {
      if (o.kind !== 'boss' && !o.encountered && !isScanned(o.kind)) return true; // still short of the scan range
    }
    return false;
  }
  get introRemaining(): number { return Math.max(0, this.introCooldown); }
  /** rough seconds until gating opens again: the countdown, plus the call-out and the window that follows when
   *  something is about to be scanned (the Spawner's held specials retry after this instead of re-filling). */
  get introHorizon(): number {
    const scanDue = !!this.scan || this.pendingScans.length > 0 || (this.introGating && this.introCooldown <= 0);
    return this.introRemaining + (scanDue ? GameEngine.SCAN_DURATION + GameEngine.INTRO_DELAY : 0);
  }
  /** Settings → "Reset data scan / codex": the gating timer is cleared with the Codex. */
  resetIntroCooldown(): void { this.introCooldown = 0; this.scanHoldT = 0; }

  private codexKeyOf(o: Obstacle): string {
    return o.kind === 'boss' ? bossKey(BOSS_DEFS[o.variant]?.id ?? 'bastion') : o.kind;
  }

  /** Called by Combat/Boss when a hazard type is met for the first time this run. Discovery itself is
   *  permanent regardless of the scan setting; the call-out only happens with Tactical Scan enabled. */
  noteEncounter(o: Obstacle): void {
    const key = this.codexKeyOf(o);
    if (isScanned(key) || this.pendingScans.includes(o)) return;
    this.pendingScans.push(o);
  }

  private updateScan(realDelta: number): void {
    if (this.scan) {
      this.scan.t += realDelta;
      this.timeScale = damp(this.timeScale, GameEngine.SCAN_SLOW, 12, realDelta);
      if (this.scan.t >= GameEngine.SCAN_DURATION) this.endScan();
      return;
    }
    // the gating clock is wall-clock: Pause stops it, Chrono Slow / Absolute Zero never stretch it
    if (this.introCooldown > 0) this.introCooldown -= realDelta;
    // drop stale candidates (their object is gone before it could be scanned → not recorded, retried on its next appearance)
    this.pendingScans = this.pendingScans.filter((c) => c.active);
    if (!this.settings.tacticalScan) {
      for (const o of this.pendingScans) {
        const key = this.codexKeyOf(o);
        if (!recordScan(key)) continue;
        void persistCodexScan(key);
        this.addBonusCoins(SCAN_REWARD);
      }
      this.pendingScans.length = 0;
      return;
    }
    // Queue order: a hazard that is already waiting keeps its turn (the boss is scanned right after it), so a boss
    // arriving while a new hazard is on its way can never skip that hazard's call-out. Otherwise a boss jumps the
    // queue and ignores the intro window: its schedule is never held, and its scan cancels the window. (The Spawner
    // in turn never introduces a NEW hazard kind while a boss is in play or about to arrive — Spawner.holdNew.)
    const first = this.pendingScans[0];
    const boss = this.pendingScans.find((c) => c.kind === 'boss');
    let o: Obstacle | undefined;
    if (first && first.kind !== 'boss' && this.introCooldown <= 0) o = first;
    else if (boss) o = boss;
    else if (this.introCooldown <= 0) o = first;
    const isBoss = o?.kind === 'boss';
    if (!o) return;
    if (!isBoss) {
      // safety: never start a slow-mo while something is about to hit the ship — but never for long
      if (this.collisionImminent()) {
        this.scanHoldT += realDelta;
        if (this.scanHoldT < GameEngine.SCAN_HOLD_MAX) return;
      }
      this.scanHoldT = 0;
    }
    const idx = this.pendingScans.indexOf(o);
    if (idx >= 0) this.pendingScans.splice(idx, 1);
    const key = this.codexKeyOf(o);
    if (!recordScan(key)) return; // already scanned meanwhile
    void persistCodexScan(key);
    this.addBonusCoins(SCAN_REWARD);
    const def = isBoss ? BOSS_DEFS[o.variant] : getObstacleDef(o.kind);
    const title = isBoss ? `${def.name.toUpperCase()} — ${romanTier(o.tier)}` : String(def.name).toUpperCase();
    this.scan = { key, title, tip: def.tip ?? '', obj: o, t: 0, card: null, cardFixed: false, cardW: 0, cardH: 0 };
    if (isBoss) this.introCooldown = 0;
    this.audio.playScanPing();
    this.float(`DATA SCAN +${SCAN_REWARD} KOIN`, this.shipGroup.position.x, this.shipGroup.position.y - 1.6, 0, '#7DD3FC', 'md'); // below the ship so it never covers the reticle
  }

  /** something is about to hit the ship within roughly 0.4 s: a solid hazard in its lane, an armed mine
   *  close by, or enemy plasma on target — the moment a call-out would be dangerous to get out of */
  private collisionImminent(): boolean {
    const p = this.shipGroup.position;
    const sr = shipRadius(this);
    for (const o of this.obstacles.activeList) {
      if (o.kind === 'boss' || o.kind === 'anomaly' || o.kind === 'gate') continue;
      if (o.z > -12 && o.z < 3 && Math.hypot(o.x - p.x, o.y - p.y) < o.radius + sr + 1.0) return true;
    }
    for (const eb of this.projectiles.enemy) {
      if (eb.active && eb.z > -10 && Math.hypot(eb.x - p.x, eb.y - p.y) < eb.radius + sr + 0.6) return true;
    }
    return false;
  }

  /** where the one-sentence card goes (viewport 0..1). Desktop: pinned to the screen edge on the hazard's own
   *  side (short leader line, "Tactical Aerospace Telemetry" layout), flipped to the other edge when the lock
   *  box would be covered, and kept clear of the top HUD, the bottom-left skill module and the bottom-right
   *  buff strip. Touch / portrait: beside the reticle — never off-screen, never under the top HUD, never
   *  covering the player's ship or the touch controls */
  private scanCardPos(x: number, y: number, shipY: number): { x: number; y: number } {
    const vw = this.container?.clientWidth || window.innerWidth;
    const vh = this.container?.clientHeight || window.innerHeight;
    const wide = vw >= 640;
    const cardW = this.scanCardSize?.w ?? (wide ? 352 : Math.min(300, vw * 0.78)); // picture + title + one-sentence card (Hud.ScanCallout)
    const cardH = this.scanCardSize?.h ?? (wide ? 136 : 124);
    const gap = 56, m = 8;
    const topHud = wide ? 110 : 104; // vertical space reserved for the HUD panels at the top
    if (wide && !this.touchLayout) {
      const pad = 16; // same inset as the HUD's edge panels
      const clear = 120 + gap; // room for the lock box (≤ ~230 px for a boss) plus the leader-line gap
      const fitsRight = x * vw + clear <= vw - cardW - pad;
      const fitsLeft = x * vw - clear >= cardW + pad;
      const right = fitsRight || !fitsLeft;
      const bottom = right ? 92 : 140; // buff strip (right) / skill module (left)
      return {
        x: right ? 1 - (cardW / 2 + pad) / vw : (cardW / 2 + pad) / vw,
        y: clamp(y, (cardH / 2 + topHud) / vh, Math.max((cardH / 2 + topHud) / vh, 1 - (cardH / 2 + bottom) / vh)),
      };
    }
    if (wide) {
      return {
        x: clamp(x + (x < 0.5 ? 1 : -1) * (cardW / 2 + gap) / vw, (cardW / 2 + m) / vw, 1 - (cardW / 2 + m) / vw),
        y: clamp(y, (cardH / 2 + topHud) / vh, 0.6),
      };
    }
    const myTop = (cardH / 2 + topHud) / vh;
    const above = y - (cardH / 2 + gap) / vh >= myTop;
    const cy = above ? y - (cardH / 2 + gap) / vh : y + (cardH / 2 + gap) / vh;
    const limitBelow = shipY - 0.1 - (cardH / 2) / vh; // a card placed downward must stop short of the ship
    return { x: clamp(x, (cardW / 2 + m) / vw, 1 - (cardW / 2 + m) / vw), y: clamp(cy, myTop, above ? 0.75 : Math.max(myTop, limitBelow)) };
  }

  private endScan(): void {
    if (!this.scan) return;
    this.scan = null;
    // the call-out is closed: start the 10 s intro window. From here the Spawner keeps unseen hazards
    // out of its slots, so the next new hazard enters on its very first spawn and is scanned right then.
    this.introCooldown = this.settings.tacticalScan ? GameEngine.INTRO_DELAY : 0;
    this.callbacks?.onScan(null);
  }

  /** hard stop (death / pause / finalize): restores timeScale immediately */
  private abortScan(): void {
    if (this.scan) this.introCooldown = this.settings.tacticalScan ? GameEngine.INTRO_DELAY : 0;
    this.scan = null;
    this.timeScale = 1;
    this.callbacks?.onScan(null);
  }

  /** UI → engine: the rendered card's real size, so the placement can account for wrapped text */
  reportScanCardSize(w: number, h: number): void {
    if (w > 0 && h > 0 && (!this.scanCardSize || this.scanCardSize.w !== w || this.scanCardSize.h !== h)) this.scanCardSize = { w, h };
  }

  /** UI → engine: touch controls are on screen (phones / tablets), so the card must keep clear of them */
  setTouchLayout(touch: boolean): void { this.touchLayout = touch; }

  skipScan(): void {
    const sc = this.scan;
    if (!sc || sc.t < GameEngine.SCAN_SKIP_GUARD) return;
    this.endScan();
  }

  /** reticle position in the viewport, clamped away from the edges and from the player's ship */
  scanInfo(): ScanInfo | null {
    const sc = this.scan;
    if (!sc) return null;
    if (!sc.obj.active) { this.endScan(); return null; }
    const p = this.project(sc.obj.x, sc.obj.y, sc.obj.z);
    const ship = this.project(this.shipGroup.position.x, this.shipGroup.position.y, 0);
    // the reticle marks the hazard itself. It used to be shoved 24 % of the screen away from the ship and
    // clamped 5 % inside the edges, which left the box visibly beside its target.
    const margin = this.camera.aspect < 0.8 ? 0.05 : 0.025;
    const x = clamp(p.x, margin, 1 - margin);
    const y = clamp(p.y, margin + 0.03, 1 - margin - 0.03);
    // the card is placed once (open side on wide screens, above/below on narrow ones) and then stays put:
    // a drifting card is hard to read and impossible to tap
    if (!sc.card) sc.card = this.scanCardPos(x, y, ship.y);
    else if (!sc.cardFixed && this.scanCardSize && (sc.cardW !== this.scanCardSize.w || sc.cardH !== this.scanCardSize.h)) {
      // first real measurement of the rendered card → re-place it once with the true size (happens during the pop-in)
      sc.cardW = this.scanCardSize.w; sc.cardH = this.scanCardSize.h; sc.cardFixed = true; sc.card = this.scanCardPos(x, y, ship.y);
    }
    // lock box size follows the hazard: its visual radius projected to screen (gate: half the laser span)
    const o = sc.obj;
    const visR = o.kind === 'gate' ? Math.max(1.5, Math.hypot(o.ax, o.ay)) * 1.15 : o.kind === 'anomaly' ? 2.0 : o.kind === 'boss' ? o.radius * 1.0 : o.radius > 0 ? o.radius * 1.6 : 0.9;
    const edge = this.project(o.x + visR, o.y, o.z);
    const vw = this.container?.clientWidth || window.innerWidth, vh = this.container?.clientHeight || window.innerHeight;
    const size = Math.min(Math.max(Math.abs(edge.x - p.x) * 2 * vw, 44), Math.max(44, Math.min(vh * 0.7, vw * 0.6)));
    return { key: sc.key, title: sc.title, tip: sc.tip, x, y, size, cardX: sc.card.x, cardY: sc.card.y, canSkip: sc.t >= GameEngine.SCAN_SKIP_GUARD, remaining: Math.max(0, GameEngine.SCAN_DURATION - sc.t) };
  }

  getHud(): HudSnapshot | null { return this.lastHud; }
}
