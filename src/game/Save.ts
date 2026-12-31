import { useSyncExternalStore } from 'react';
import { SHIPS } from '../data/ships';
import { CODEX_KEYS, legacyUnlockKeys } from '../data/codex';
import { BOSS_DEFS, maxTierOf } from '../data/bosses';
import { applyRunToContracts, claimContract as payContract, ensureContracts, isContractMetric } from '../data/contracts';
import { ACHIEVEMENTS, RUN_RECORD_KEYS, evaluateAchievements } from '../data/achievements';
import type {
  ActiveContract, AchievementDef, ContractClaim, EffectsIntensity, GameSettings, Quality, RunRecordKey, RunStats,
  RunRecords, SaveData, ShipId, TopRun,
} from '../types';

const KEY = 'nova_vanguard_save_v1'; // same key as v1 — the loader migrates old payloads in place

export const DEFAULT_SETTINGS: GameSettings = {
  muted: false,
  volume: 0.8,
  quality: 'high',
  shake: 1,
  autoFire: true,
  sensitivity: 1,
  effects: 'normal',
  crosshair: true,
  tacticalScan: true,
};

export const SCAN_REWARD = 50; // Data Scan bonus per first discovery

function defaultColors(): Record<ShipId, [string, string, string]> {
  return Object.fromEntries(SHIPS.map((s) => [s.id, [...s.defaultColors] as [string, string, string]])) as Record<ShipId, [string, string, string]>;
}

export function defaultStats(): SaveData['stats'] {
  return { totalRuns: 0, totalKills: 0, totalCoins: 0, bossesKilled: 0, maxCombo: 1, bestTime: 0, nearMisses: 0, eventsSurvived: 0, contractsDone: 0, maxBossTier: 0, bossVariantKills: {}, bossTierKills: {}, runRecords: {} };
}

/** counts of a run's boss kills per variant AND tier (the two run lists are written together in bossDefeated) */
function tierKillsOfRun(run: RunStats): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  const n = Math.min(run.bossVariantsKilled.length, run.bossTiersKilled.length);
  for (let i = 0; i < n; i++) {
    const id = run.bossVariantsKilled[i];
    const tier = Math.max(1, Math.floor(run.bossTiersKilled[i] ?? 1));
    (out[id] ??= []);
    out[id][tier - 1] = (out[id][tier - 1] ?? 0) + 1;
  }
  return out;
}

/** `bossTierKills` as stored: only known variants, only tiers inside the variant's range, positive integers.
 *  A variant the profile has beaten without tier data (a save from before the per-tier records) counts as MK-I beaten. */
function cleanTierKills(raw: unknown, fallback: Record<string, number>): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  for (let v = 0; v < BOSS_DEFS.length; v++) {
    const id = BOSS_DEFS[v].id;
    const max = maxTierOf(v);
    const list: number[] = [];
    const arr = src ? src[id] : null;
    if (Array.isArray(arr)) {
      for (let t = 0; t < max; t++) {
        const x = arr[t];
        if (typeof x === 'number' && Number.isFinite(x) && x > 0) list[t] = Math.floor(x);
      }
    }
    if (list.length === 0 && (fallback[id] ?? 0) > 0) list[0] = fallback[id];
    if (list.length > 0) out[id] = list;
  }
  return out;
}

export function defaultSave(): SaveData {
  const s: SaveData = {
    coins: 0,
    unlocked: ['vanguard'],
    colors: defaultColors(),
    selectedShip: 'vanguard',
    highScore: 0,
    bestSector: 1,
    achievements: [],
    claimedAchievements: [],
    settings: { ...DEFAULT_SETTINGS },
    stats: defaultStats(),
    scannedObstacles: [],
    contracts: [],
    topRuns: [],
  };
  ensureContracts(s); // a brand-new profile starts with 3 contracts
  return s;
}

const isShip = (id: unknown): id is ShipId => typeof id === 'string' && SHIPS.some((s) => s.id === id);
const isHex = (c: unknown): boolean => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
const isQuality = (q: unknown): q is Quality => q === 'low' || q === 'medium' || q === 'high';
const isEffects = (v: unknown): v is EffectsIntensity => v === 'normal' || v === 'soft' || v === 'off';
const CODEX_SET = new Set(CODEX_KEYS);
const isCodexKey = (k: unknown): k is string => typeof k === 'string' && CODEX_SET.has(k);

/** Load & sanitise persisted save data. Never throws; falls back to defaults on corruption.
 *  Old (v1) payloads are merged field-by-field: every missing field gets a safe default and
 *  existing coins / ships / colours / high score are never touched. */
export function loadSave(): SaveData {
  const base = defaultSave();
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== 'object') return base;
  const d = raw as Record<string, unknown>;
  const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : fb);

  const unlocked = Array.isArray(d.unlocked) ? (d.unlocked.filter(isShip) as ShipId[]) : [];
  if (!unlocked.includes('vanguard')) unlocked.unshift('vanguard');

  const colors = defaultColors();
  if (d.colors && typeof d.colors === 'object') {
    for (const s of SHIPS) {
      const c = (d.colors as Record<string, unknown>)[s.id];
      if (Array.isArray(c) && c.length === 3 && c.every(isHex)) {
        colors[s.id] = [String(c[0]).toLowerCase(), String(c[1]).toLowerCase(), String(c[2]).toLowerCase()];
      }
    }
  }

  const st = (d.stats ?? {}) as Record<string, unknown>;
  const se = (d.settings ?? {}) as Record<string, unknown>;
  const bestSector = Math.min(4, Math.max(1, Math.floor(num(d.bestSector, 1))));
  const bossesKilled = Math.floor(num(st.bossesKilled, 0));

  // ── v2 fields: migrate when missing ────────────────────────────────────────
  let scanned: string[] | null = Array.isArray(d.scannedObstacles) ? d.scannedObstacles.filter(isCodexKey) : null;
  if (!scanned) {
    // legacy save: grant what a veteran has certainly encountered, so the Codex does not start blank
    scanned = Math.floor(num(st.totalRuns, 0)) > 0 ? legacyUnlockKeys(bestSector, bossesKilled) : [];
  }
  scanned = [...new Set(scanned)];

  const variantKills: Record<string, number> = {};
  const rawVk = st.bossVariantKills;
  if (rawVk && typeof rawVk === 'object') {
    for (const [k, v] of Object.entries(rawVk as Record<string, unknown>)) if (typeof v === 'number' && Number.isFinite(v) && v > 0) variantKills[k] = Math.floor(v);
  } else if (bossesKilled > 0 && !Array.isArray(d.scannedObstacles)) {
    // legacy: the old single Dreadnought returns as Bastion MK-II
    variantKills.bastion = 1;
  }
  // per-tier records (always present): an old save only knew the variant count → that variant counts as MK-I beaten
  const tierKills = cleanTierKills(st.bossTierKills, variantKills);

  // rekor per-run (v3): hanya kunci yang sah dengan angka positif; save lama tanpa field ini mulai dari kosong
  const runRecords: RunRecords = {};
  const rawRr = st.runRecords;
  if (rawRr && typeof rawRr === 'object') {
    for (const k of Object.keys(rawRr as Record<string, unknown>) as RunRecordKey[]) {
      const v = (rawRr as Record<string, unknown>)[k];
      if (RUN_RECORD_KEYS.includes(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) runRecords[k] = Math.floor(v);
    }
  }

  let contracts: ActiveContract[] = [];
  if (Array.isArray(d.contracts)) {
    for (const c of d.contracts as unknown[]) {
      if (!c || typeof c !== 'object') continue;
      const o = c as Record<string, unknown>;
      if (!isContractMetric(o.metric) || typeof o.target !== 'number' || !(o.target > 0)) continue;
      const shipId = isShip(o.shipId) && unlocked.includes(o.shipId) ? o.shipId : null;
      const target = Math.floor(o.target);
      contracts.push({
        uid: typeof o.uid === 'string' ? o.uid : `c${Math.random().toString(36).slice(2, 9)}`,
        template: typeof o.template === 'string' ? o.template : o.metric as string,
        metric: o.metric,
        cumulative: typeof o.cumulative === 'boolean' ? o.cumulative : false,
        target,
        shipId,
        progress: Math.min(target, Math.floor(num(o.progress, 0))),
        reward: Math.floor(num(o.reward, 100)),
        done: typeof o.done === 'boolean' ? o.done : false,
        title: typeof o.title === 'string' && o.title ? o.title : 'Misi',
      });
    }
  }

  let topRuns: TopRun[] = [];
  if (Array.isArray(d.topRuns)) {
    for (const t of d.topRuns as unknown[]) {
      if (!t || typeof t !== 'object') continue;
      const o = t as Record<string, unknown>;
      if (typeof o.score !== 'number' || !(o.score > 0) || !isShip(o.shipId)) continue;
      topRuns.push({
        score: Math.floor(o.score), wave: Math.floor(num(o.wave, 1)), sector: Math.min(4, Math.max(1, Math.floor(num(o.sector, 1)))),
        shipId: o.shipId, shipName: typeof o.shipName === 'string' ? o.shipName : o.shipId,
        durationSec: Math.floor(num(o.durationSec, 0)), bossesDefeated: Math.floor(num(o.bossesDefeated, 0)), timestamp: Math.floor(num(o.timestamp, Date.now())),
      });
    }
  }

  const achievements = Array.isArray(d.achievements) ? (d.achievements.filter((a) => typeof a === 'string') as string[]) : [];
  // saves from before the "Klaim" button paid every achievement the moment it was earned — nothing of theirs may be paid twice
  const claimedAchievements = Array.isArray(d.claimedAchievements)
    ? (d.claimedAchievements.filter((a) => typeof a === 'string' && achievements.includes(a as string)) as string[])
    : [...achievements];

  const save: SaveData = {
    coins: Math.floor(num(d.coins, 0)),
    unlocked: [...new Set(unlocked)],
    colors,
    selectedShip: isShip(d.selectedShip) && unlocked.includes(d.selectedShip) ? d.selectedShip : 'vanguard',
    highScore: Math.floor(num(d.highScore, 0)),
    bestSector,
    achievements,
    claimedAchievements,
    settings: {
      muted: typeof se.muted === 'boolean' ? se.muted : base.settings.muted,
      volume: typeof se.volume === 'number' && Number.isFinite(se.volume) ? Math.min(1, Math.max(0, se.volume)) : base.settings.volume,
      quality: isQuality(se.quality) ? se.quality : base.settings.quality,
      shake: typeof se.shake === 'number' && Number.isFinite(se.shake) ? Math.min(1, Math.max(0, se.shake)) : base.settings.shake,
      autoFire: typeof se.autoFire === 'boolean' ? se.autoFire : base.settings.autoFire,
      sensitivity: typeof se.sensitivity === 'number' && Number.isFinite(se.sensitivity) ? Math.min(2, Math.max(0.5, se.sensitivity)) : base.settings.sensitivity,
      effects: isEffects(se.effects) ? se.effects : base.settings.effects,
      crosshair: typeof se.crosshair === 'boolean' ? se.crosshair : base.settings.crosshair,
      tacticalScan: typeof se.tacticalScan === 'boolean' ? se.tacticalScan : base.settings.tacticalScan,
    },
    stats: {
      totalRuns: Math.floor(num(st.totalRuns, 0)),
      totalKills: Math.floor(num(st.totalKills, 0)),
      totalCoins: Math.floor(num(st.totalCoins, 0)),
      bossesKilled,
      maxCombo: Math.max(1, Math.floor(num(st.maxCombo, 1))),
      bestTime: num(st.bestTime, 0),
      nearMisses: Math.floor(num(st.nearMisses, 0)),
      eventsSurvived: Math.floor(num(st.eventsSurvived, 0)),
      contractsDone: Math.floor(num(st.contractsDone, 0)),
      maxBossTier: st.maxBossTier === undefined && bossesKilled > 0 && !Array.isArray(d.scannedObstacles) ? 1 : Math.floor(num(st.maxBossTier, 0)),
      bossVariantKills: variantKills,
      bossTierKills: tierKills,
      runRecords,
    },
    scannedObstacles: scanned,
    contracts,
    topRuns,
  };
  ensureContracts(save);
  save.topRuns = topRuns.sort((a, b) => b.score - a.score || a.timestamp - b.timestamp).slice(0, 5);
  return save;
}

export function writeSave(data: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage full / private mode — ignore */
  }
}

// ── tiny reactive store ─────────────────────────────────────────────────────
type Listener = () => void;

class SaveStore {
  private data: SaveData;
  private listeners = new Set<Listener>();

  constructor() {
    this.data = loadSave();
  }

  get(): SaveData {
    return this.data;
  }

  update(fn: (draft: SaveData) => void): SaveData {
    const prev = this.data;
    const next: SaveData = {
      ...prev,
      settings: { ...prev.settings },
      stats: {
        ...prev.stats, bossVariantKills: { ...prev.stats.bossVariantKills },
        bossTierKills: Object.fromEntries(Object.entries(prev.stats.bossTierKills).map(([k, v]) => [k, [...v]])),
        runRecords: { ...prev.stats.runRecords },
      },
      unlocked: [...prev.unlocked],
      achievements: [...prev.achievements],
      claimedAchievements: [...prev.claimedAchievements],
      scannedObstacles: [...prev.scannedObstacles],
      contracts: prev.contracts.map((c) => ({ ...c })),
      topRuns: [...prev.topRuns],
      colors: { ...prev.colors },
    };
    fn(next);
    next.coins = Math.max(0, Math.floor(next.coins)); // saldo tidak pernah negatif
    this.data = next;
    writeSave(next);
    this.listeners.forEach((l) => l());
    return next;
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export const saveStore = new SaveStore();

export function useSave(): SaveData {
  return useSyncExternalStore(
    (cb) => saveStore.subscribe(cb),
    () => saveStore.get(),
    () => saveStore.get(),
  );
}

/** Spend coins safely: returns false (and changes nothing) when balance is insufficient. */
export function spendCoins(amount: number): boolean {
  const cur = saveStore.get().coins;
  if (amount <= 0) return true;
  if (cur < amount) return false;
  saveStore.update((d) => { d.coins -= amount; });
  return true;
}

export function addCoins(amount: number): void {
  if (amount <= 0) return;
  saveStore.update((d) => { d.coins += Math.floor(amount); });
}

export function unlockShip(id: ShipId, price: number): boolean {
  const s = saveStore.get();
  if (s.unlocked.includes(id)) return true;
  if (s.coins < price) return false;
  saveStore.update((d) => {
    d.coins -= price;
    if (!d.unlocked.includes(id)) d.unlocked.push(id);
    d.selectedShip = id;
  });
  return true;
}

export function setShipColors(id: ShipId, colors: [string, string, string]): void {
  saveStore.update((d) => { d.colors[id] = [...colors]; });
}

export function updateSettings(patch: Partial<GameSettings>): void {
  saveStore.update((d) => { Object.assign(d.settings, patch); });
}

export function resetProgress(): void {
  writeSave(defaultSave());
  saveStore.update((d) => { Object.assign(d, defaultSave()); });
}

// ── Codex / Tactical Scan ───────────────────────────────────────────────────

/** Record a first encounter. Returns true when it was new (and grants the Data Scan bonus). */
export function recordScan(key: string): boolean {
  if (saveStore.get().scannedObstacles.includes(key)) return false;
  saveStore.update((d) => {
    if (d.scannedObstacles.includes(key)) return;
    d.scannedObstacles.push(key);
    d.stats.totalCoins += SCAN_REWARD; // the coin itself is paid out through the run (coins.bonus) so it shows in the debrief
  });
  return true;
}

/** Settings → "Reset data scan / codex" (keeps coins, ships, achievements). */
export function resetScanData(): void {
  saveStore.update((d) => { d.scannedObstacles = []; });
}

export function isScanned(key: string): boolean {
  return saveStore.get().scannedObstacles.includes(key);
}

// ── Run commit (single source of truth for everything a finished run writes) ──

export interface RunCommitResult {
  isHighScore: boolean;
  previousHigh: number;
  isNewBestSector: boolean;
  /** 1-based place in "Riwayat Skor (Top 5)" or null when the run did not make it */
  topRank: number | null;
  /** contracts whose target was reached by this run — their reward waits for the "Klaim" button */
  finishedContracts: ContractClaim[];
  /** achievements unlocked by this run — their reward waits for the "Klaim" button */
  newAchievements: AchievementDef[];
  coinsAfter: number;
}

/** Merge a finished run into the save: stats, records, contract progress, Top 5, achievements.
 *  Coins earned during the run must already be banked by the engine; they are only counted here.
 *  Rewards for finished contracts and unlocked achievements are NOT paid here — the player claims them
 *  (claimContract / claimAchievement), so a reward is never granted without the "Klaim" click. */
export function commitRun(run: RunStats): RunCommitResult {
  const prev = saveStore.get();
  const result: RunCommitResult = {
    isHighScore: run.score > prev.highScore && run.score > 0,
    previousHigh: prev.highScore,
    isNewBestSector: run.sector > prev.bestSector,
    topRank: null,
    finishedContracts: [],
    newAchievements: [],
    coinsAfter: 0,
  };
  const kills = run.kills + run.enemies;
  const next = saveStore.update((d) => {
    d.stats.totalRuns += 1;
    d.stats.totalKills += kills;
    d.stats.bossesKilled += run.bossKills;
    d.stats.maxCombo = Math.max(d.stats.maxCombo, run.maxCombo);
    d.stats.bestTime = Math.max(d.stats.bestTime, run.time);
    d.stats.nearMisses += run.nearMisses;
    d.stats.eventsSurvived += run.eventsSurvived;
    for (const v of run.bossVariantsKilled) d.stats.bossVariantKills[v] = (d.stats.bossVariantKills[v] ?? 0) + 1;
    // per variant AND tier → which MK pages of the Katalog are open (MK-I beaten opens MK-I only)
    for (const [id, tiers] of Object.entries(tierKillsOfRun(run))) {
      const dst = (d.stats.bossTierKills[id] ??= []);
      tiers.forEach((n, t) => { if (n > 0) dst[t] = (dst[t] ?? 0) + n; });
    }
    for (const t of run.bossTiersKilled) d.stats.maxBossTier = Math.max(d.stats.maxBossTier, t);
    // rekor dalam satu run (bar `Rekor` achievement per-run): nilai terbaik per metrik, per kapal bila syaratnya spesifik kapal
    const best = (k: RunRecordKey, v: number): void => { const n = Math.floor(v); if (n > (d.stats.runRecords[k] ?? 0)) d.stats.runRecords[k] = n; };
    best('kills', kills); best('nearMisses', run.nearMisses); best('noHitTime', run.noHitTime); best('nearStreak', run.nearMissStreak);
    best('flawlessBoss', run.bossFlawless); best('skills', run.skillsUsed); best('magmaChain', run.magmaChainMax); best('maxedPerm', run.maxedPerm); best('wave', run.wave);
    if (run.shipId === 'viper') best('viperCombo', run.maxCombo);
    if (run.shipId === 'titan') best('titanBoss', run.bossKills);
    if (run.shipId === 'solaris') best('solarisBurn', run.burnKills);
    if (run.shipId === 'phantom') best('phantomGhost', run.ghostKills);
    if (run.shipId === 'volt') best('voltRecharge', run.rechargeProcs);
    if (result.isHighScore) d.highScore = run.score;
    if (result.isNewBestSector) d.bestSector = run.sector;

    // contracts: progress → done (the slot and the reward wait for "Klaim")
    const openBefore = new Set(d.contracts.filter((c) => !c.done).map((c) => c.uid));
    applyRunToContracts(d, run);
    result.finishedContracts = d.contracts.filter((c) => c.done && openBefore.has(c.uid)).map((c) => ({ uid: c.uid, title: c.title, reward: c.reward }));

    // Top 5
    if (run.score > 0) {
      const entry: TopRun = {
        score: run.score, wave: run.wave, sector: run.sector, shipId: run.shipId,
        shipName: `${SHIPS.find((s) => s.id === run.shipId)?.code ?? ''} ${SHIPS.find((s) => s.id === run.shipId)?.name ?? ''}`.trim(),
        durationSec: Math.round(run.time), bossesDefeated: run.bossKills, timestamp: Date.now(),
      };
      const list = [...d.topRuns, entry].sort((a, b) => b.score - a.score || a.timestamp - b.timestamp).slice(0, 5);
      const idx = list.indexOf(entry);
      d.topRuns = list;
      result.topRank = idx >= 0 ? idx + 1 : null;
    }

    // achievements (full evaluation incl. the just-committed lifetime stats) — unlocked, not paid
    const ctx = { run, save: d };
    for (const a of evaluateAchievements(ctx, d.achievements)) {
      if (d.achievements.includes(a.id)) continue;
      d.achievements.push(a.id);
      result.newAchievements.push(a);
    }
    result.coinsAfter = d.coins;
  });
  void next;
  return result;
}

/** Evaluate achievements that do not need a run (fleet / codex / progression). Unlocked only — the reward
 *  waits for the "Klaim" button. */
export function evaluatePassiveAchievements(): AchievementDef[] {
  const fresh: AchievementDef[] = [];
  saveStore.update((d) => {
    for (const a of evaluateAchievements({ run: null, save: d }, d.achievements)) {
      if (d.achievements.includes(a.id)) continue;
      d.achievements.push(a.id);
      fresh.push(a);
    }
  });
  return fresh;
}

// ── "Klaim": the only way a contract / achievement reward reaches the balance ────────────────────────

/** Achievement unlocked but not yet claimed → its reward is still waiting. */
export function isClaimable(save: SaveData, id: string): boolean {
  return save.achievements.includes(id) && !save.claimedAchievements.includes(id);
}

/** everything whose reward is waiting for a "Klaim" click right now */
export function pendingClaims(save: SaveData): { contracts: ActiveContract[]; achievements: AchievementDef[]; coins: number } {
  const contracts = save.contracts.filter((c) => c.done);
  const achievements = ACHIEVEMENTS.filter((a) => isClaimable(save, a.id));
  const coins = contracts.reduce((n, c) => n + c.reward, 0) + achievements.reduce((n, a) => n + a.reward, 0);
  return { contracts, achievements, coins };
}

/** "Klaim" on one finished contract: banks the reward, frees the slot (a new contract is drawn). */
export function claimContract(uid: string): ContractClaim | null {
  let paid: ContractClaim | null = null;
  saveStore.update((d) => { paid = payContract(d, uid); });
  return paid;
}

/** "Klaim" on one unlocked achievement. Returns the reward paid, or 0 when there was nothing to claim. */
export function claimAchievement(id: string): number {
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (!a || !isClaimable(saveStore.get(), id)) return 0;
  saveStore.update((d) => {
    if (!d.achievements.includes(id) || d.claimedAchievements.includes(id)) return;
    d.claimedAchievements.push(id);
    d.coins += a.reward;
    d.stats.totalCoins += a.reward;
  });
  return a.reward;
}
