// ─────────────────────────────────────────────────────────────────────────────
//  NOVA VANGUARD — Shared type definitions
// ─────────────────────────────────────────────────────────────────────────────

export type ShipId =
  | 'vanguard' | 'viper' | 'titan' | 'solaris' | 'frostbite'
  | 'nova' | 'phantom' | 'volt' | 'astral' | 'omega';

export type WeaponType =
  | 'twinPulse' | 'triNeedle' | 'flakSpread' | 'thermalBeam' | 'cryoShards'
  | 'ricochetDisc' | 'homingMissiles' | 'chainLightning' | 'prismWave' | 'omegaCannon';

export type SkillId =
  | 'overdriveBarrage' | 'phaseDash' | 'aegisDome' | 'solarFlare' | 'absoluteZero'
  | 'supernova' | 'ghostProtocol' | 'empStorm' | 'singularity' | 'orbitalJudgement';

export type PassiveId =
  | 'balancedHull' | 'adrenaline' | 'bulkhead' | 'coronaBurn' | 'frostAura'
  | 'chainResonance' | 'phantomMagnet' | 'staticRecharge' | 'celestialLuck' | 'apexSovereign';

export interface ShipStats {
  hull: number;       // 1..10
  speed: number;      // 1..10
  firepower: number;  // 1..10
  fireRate: number;   // 1..10
  handling: number;  // 1..10
}

/** [body, accent, glow] as hex strings */
export type ShipColorsTuple = [string, string, string];

export interface ShipDef {
  id: ShipId;
  code: string;
  name: string;
  className: string;
  price: number;
  tagline: string;
  stats: ShipStats;
  maxHp: number;
  moveSpeed: number;   // world units / second
  hitRadius: number;   // collision radius (smaller than visual)
  weapon: { type: WeaponType; name: string; desc: string; damage: number; fireRate: number };
  skill: { id: SkillId; name: string; desc: string; cooldown: number; duration: number };
  passive: { id: PassiveId; name: string; desc: string };
  presets: ShipColorsTuple[];
  defaultColors: ShipColorsTuple;
}

export type BuffCategory = 'permanent' | 'temporary' | 'situational';
export type PickupKind = BuffCategory | 'instant';

export type BuffId =
  // permanent
  | 'weaponLevel' | 'hullUp' | 'magnet' | 'bounty' | 'wingman' | 'cooling'
  // temporary
  | 'rapidFire' | 'hyperBeam' | 'doubleScore' | 'chronoSlow' | 'megaMagnet' | 'ramShield'
  // situational
  | 'aegisBubble' | 'comboFury' | 'reflective' | 'overcharge' | 'lastStand' | 'goldenAura'
  // instant
  | 'repair' | 'coinCache';

export interface BuffDef {
  id: BuffId;
  name: string;
  category: PickupKind;
  color: string;
  desc: string;
  duration?: number;   // seconds (temporary)
  maxStack?: number;  // permanent stack cap
  weight: number;     // drop weight
}

export type ObstacleKind =
  | 'rockL' | 'rockM' | 'rockS' | 'crystal' | 'magma' | 'iron' | 'mine'
  | 'satellite' | 'gate' | 'comet' | 'drone' | 'anomaly' | 'boss';

export interface ObstacleDef {
  kind: ObstacleKind;
  name: string;
  desc: string;
  hp: number;
  score: number;
  coins: number;
  danger: 1 | 2 | 3;
  /** sector where the hazard first appears */
  from?: number;
  /** one-sentence Tactical-Scan call-out */
  tip?: string;
  /** locked Codex hint before discovery */
  hint?: string;
}

export type Quality = 'low' | 'medium' | 'high';
export type EffectsIntensity = 'normal' | 'soft' | 'off';

export interface GameSettings {
  muted: boolean;
  volume: number;       // 0..1
  quality: Quality;
  shake: number;       // 0..1 intensity
  autoFire: boolean;
  sensitivity: number; // 0.5..2
  /** Intensitas Efek / Bloom */
  effects: EffectsIntensity;
  /** Dynamic convergence crosshair */
  crosshair: boolean;
  /** Tactical Scan call-out when a hazard is met for the first time */
  tacticalScan: boolean;
}

/** metrik "rekor dalam SATU run" — nilai terbaik yang pernah dicapai dalam satu misi (bar `Rekor` achievement per-run) */
export type RunRecordKey =
  | 'kills' | 'nearMisses' | 'noHitTime' | 'nearStreak' | 'flawlessBoss' | 'skills' | 'magmaChain' | 'maxedPerm' | 'wave'
  | 'viperCombo' | 'titanBoss' | 'solarisBurn' | 'phantomGhost' | 'voltRecharge';
export type RunRecords = Partial<Record<RunRecordKey, number>>;

export interface LifetimeStats {
  totalRuns: number;
  totalKills: number;
  totalCoins: number;
  bossesKilled: number;
  maxCombo: number;
  bestTime: number;
  nearMisses: number;
  eventsSurvived: number;
  contractsDone: number;
  maxBossTier: number;
  /** lifetime kills per boss variant — a RECORD only (Codex unlock, stats). A boss's MK tier evolves inside a run
   *  from that run's own defeats of the variant (Spawner), capped at the variant's maxTier; this never feeds it. */
  bossVariantKills: Record<string, number>;
  /** lifetime kills per boss variant AND MK tier: variant id → [kills at MK-I, kills at MK-II, …]. A catalogue tier
   *  page (model + numbers of that MK) opens only once that very tier has been defeated — beating MK-I does not
   *  reveal MK-II. Always present (loadSave migrates old saves: a defeated variant counts as its MK-I beaten). */
  bossTierKills: Record<string, number[]>;
  /** nilai terbaik dalam satu run per metrik. Selalu ada (loadSave migrasi save lama); kunci yang belum pernah terisi = 0 */
  runRecords: RunRecords;
}

// ── Contracts ───────────────────────────────────────────────────────────────
export type ContractMetric =
  | 'nearMissRun' | 'crystalKillsShipRun' | 'waveNoMineDamage' | 'bossKill' | 'situationalRun'
  | 'killsRun' | 'scoreRun' | 'sectorReach' | 'eventsRun' | 'skillUsesRun' | 'droneKills'
  | 'coinsRun' | 'comboRun' | 'timeRun' | 'bossTierKill';

export interface ActiveContract {
  uid: string;
  template: string;
  metric: ContractMetric;
  /** true = progress adds up across runs, false = best single run counts */
  cumulative: boolean;
  target: number;
  shipId: ShipId | null;
  progress: number;
  reward: number;
  /** target reached — the reward is NOT paid yet; it waits for the "Klaim" button (claimContract) */
  done: boolean;
  title: string;
}

/** one reward that was paid out by a "Klaim" click (achievement or contract) */
export interface ContractClaim { uid: string; title: string; reward: number }

// ── Top runs ────────────────────────────────────────────────────────────────
export interface TopRun {
  score: number;
  wave: number;
  sector: number;
  shipId: ShipId;
  shipName: string;
  durationSec: number;
  bossesDefeated: number;
  timestamp: number;
}

export type FinalizeReason = 'death' | 'aborted' | 'restart';

export interface SaveData {
  coins: number;
  unlocked: ShipId[];
  colors: Record<ShipId, ShipColorsTuple>;
  selectedShip: ShipId;
  highScore: number;
  bestSector: number;
  achievements: string[];
  /** achievements whose reward was banked through the "Klaim" button. Earned ≠ claimed: everything in
   *  `achievements` that is missing here still has its reward waiting. (Saves from before the button
   *  paid on the spot, so the loader treats all of their achievements as claimed.) */
  claimedAchievements: string[];
  settings: GameSettings;
  stats: LifetimeStats;
  /** Codex discovery: obstacle kinds + `boss:<variant>` keys. Always present (loadSave migrates old saves). */
  scannedObstacles: string[];
  /** exactly 3 active contracts (auto-refilled after a claim) */
  contracts: ActiveContract[];
  /** best 5 runs, highest score first */
  topRuns: TopRun[];
}

export interface CoinBreakdown {
  base: number;      // from meteors/enemies
  crystal: number;   // crystal bonus
  boss: number;      // boss bonus
  bonus: number;     // bounty / golden aura / achievement rewards
  total: number;
}

export interface RunStats {
  shipId: ShipId;
  score: number;
  time: number;
  wave: number;
  sector: number;
  kills: number;
  enemies: number;
  bossKills: number;
  maxCombo: number;
  nearMisses: number;
  buffsPicked: number;
  coins: CoinBreakdown;
  revives: number;
  // extended counters (always present; default 0 / false)
  skillsUsed: number;
  noHitTime: number;       // longest streak without losing HP (seconds)
  nearMissStreak: number;  // most near misses in a row without being hit
  bossFlawless: number;    // bosses killed without taking damage during their fight
  magmaChainMax: number;   // most targets destroyed by a single magma blast
  eventsSurvived: number;
  maxedPerm: number;       // permanent buffs that reached their hard cap this run
  burnKills: number;
  ghostKills: number;
  rechargeProcs: number;
  crystalKills: number;
  mineDamage: number;
  situationalPicked: number;
  droneKills: number;
  bossTiersKilled: number[];
  bossVariantsKilled: string[];
  /** koin achievement yang dibayar SELAMA run. Selalu 0 sejak hadiah achievement harus diklaim lewat tombol
   *  "Klaim" (Simpan.ts: claimAchievement) — field dipertahankan agar bentuk data run tidak berubah. */
  liveAchCoins: number;
  /** koin yang dibayar untuk Revive selama run — hanya untuk rincian koin Debrief */
  reviveSpent: number;
  reason: FinalizeReason;
}

export interface ActiveBuffView {
  id: BuffId;
  name: string;
  category: BuffCategory;
  stacks: number;
  remaining: number; // seconds left (0 for permanent)
  total: number;    // full duration (0 for permanent)
}

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  shield: number;          // mini-shield charges
  score: number;
  combo: number;           // multiplier (1,2,3,5,10)
  comboKills: number;
  comboProgress: number;   // 0..1 decay bar
  wave: number;
  sector: number;
  sectorName: string;
  coins: number;
  time: number;
  speedLine: number;       // 0..1 (thruster intensity / warp)
  skillName: string;
  skillCd: number;
  skillCdMax: number;
  skillActive: number;     // remaining active seconds
  skillActiveMax: number;  // full duration of active skill phase
  dashCd: number;
  dashCdMax: number;
  buffs: ActiveBuffView[];
  boss: BossView | null;
  lowHp: boolean;
  event: { name: string; remaining: number; total: number } | null;
  record: { target: number; near: boolean; broken: boolean };
}

export interface BossView {
  name: string;
  tier: number;
  variant: string;
  hp: number;
  maxHp: number;
  /** seconds left before OVERDRIVE (visible timer) */
  timer: number;
  timerMax: number;
  enraged: boolean;
  overdrive: boolean;
}

export interface ScanInfo {
  key: string;
  title: string;
  tip: string;
  x: number; // reticle, 0..1 (tracks the hazard)
  y: number;
  /** info-card centre, 0..1 — fixed for the whole scan so the card (and its button) never drifts */
  cardX: number;
  cardY: number;
  /** lock box side in CSS px — follows the hazard's projected size */
  size: number;
  canSkip: boolean;
  remaining: number;
}

export interface FloatText {
  id: number;
  text: string;
  x: number;   // 0..1 viewport
  y: number;   // 0..1 viewport
  color: string;
  size: 'sm' | 'md' | 'lg';
}

export type EngineMode = 'boot' | 'hangar' | 'launching' | 'playing' | 'paused' | 'dying' | 'revive' | 'debrief';

export type AchievementCategory = 'skill' | 'mechanic' | 'fleet' | 'progress';

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  reward: number;
  icon: string; // lucide icon key
  category: AchievementCategory;
}
