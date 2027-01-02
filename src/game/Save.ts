import { useSyncExternalStore } from 'react';
import { SHIPS } from '../data/ships';
import { CODEX_KEYS, legacyUnlockKeys } from '../data/codex';
import { BOSS_DEFS, maxTierOf } from '../data/bosses';
import { applyRunToContracts, claimContract as payContract, ensureContracts, isContractMetric } from '../data/contracts';
import { ACHIEVEMENTS, RUN_RECORD_KEYS, evaluateAchievements } from '../data/achievements';
import { loadPreferences, savePreferences } from '../lib/migration';
import type {
  ActiveContract, AchievementDef, ContractClaim, EffectsIntensity, GameSettings,
  LifetimeStats, Quality, RunRecordKey, RunRecords, RunStats, SaveData, ShipColorsTuple, ShipId, TopRun,
} from '../types';
import type { PlayerDocument } from '../types/firebase';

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

export type CloudPlayerDoc = PlayerDocument & { stats?: LifetimeStats };

export function defaultColors(): Record<ShipId, ShipColorsTuple> {
  return Object.fromEntries(SHIPS.map((s) => [s.id, [...s.defaultColors] as ShipColorsTuple])) as Record<ShipId, ShipColorsTuple>;
}

export function defaultStats(): SaveData['stats'] {
  return {
    totalRuns: 0, totalKills: 0, totalCoins: 0, bossesKilled: 0,
    maxCombo: 1, bestTime: 0, nearMisses: 0, eventsSurvived: 0,
    contractsDone: 0, maxBossTier: 0, bossVariantKills: {},
    bossTierKills: {}, runRecords: {},
  };
}

export function tierKillsOfRun(run: Pick<RunStats, 'bossVariantsKilled' | 'bossTiersKilled'>): Record<string, number[]> {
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

export function cleanTierKills(raw: unknown, fallback: Record<string, number>): Record<string, number[]> {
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

const isShip = (id: unknown): id is ShipId => typeof id === 'string' && SHIPS.some((s) => s.id === id);
const isHex = (c: unknown): boolean => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
const isQuality = (q: unknown): q is Quality => q === 'low' || q === 'medium' || q === 'high';
const isEffects = (v: unknown): v is EffectsIntensity => v === 'normal' || v === 'soft' || v === 'off';
const CODEX_SET = new Set(CODEX_KEYS);
const isCodexKey = (k: unknown): k is string => typeof k === 'string' && CODEX_SET.has(k);

export function sanitizeSettings(raw: Partial<GameSettings> | undefined | null): GameSettings {
  const se = (raw ?? {}) as Record<string, unknown>;
  return {
    muted: typeof se.muted === 'boolean' ? se.muted : DEFAULT_SETTINGS.muted,
    volume: typeof se.volume === 'number' && Number.isFinite(se.volume) ? Math.min(1, Math.max(0, se.volume)) : DEFAULT_SETTINGS.volume,
    quality: isQuality(se.quality) ? se.quality : DEFAULT_SETTINGS.quality,
    shake: typeof se.shake === 'number' && Number.isFinite(se.shake) ? Math.min(1, Math.max(0, se.shake)) : DEFAULT_SETTINGS.shake,
    autoFire: typeof se.autoFire === 'boolean' ? se.autoFire : DEFAULT_SETTINGS.autoFire,
    sensitivity: typeof se.sensitivity === 'number' && Number.isFinite(se.sensitivity) ? Math.min(2, Math.max(0.5, se.sensitivity)) : DEFAULT_SETTINGS.sensitivity,
    effects: isEffects(se.effects) ? se.effects : DEFAULT_SETTINGS.effects,
    crosshair: typeof se.crosshair === 'boolean' ? se.crosshair : DEFAULT_SETTINGS.crosshair,
    tacticalScan: typeof se.tacticalScan === 'boolean' ? se.tacticalScan : DEFAULT_SETTINGS.tacticalScan,
  };
}

export function sanitizeColors(raw: unknown): Record<ShipId, ShipColorsTuple> {
  const colors = defaultColors();
  if (raw && typeof raw === 'object') {
    for (const s of SHIPS) {
      const c = (raw as Record<string, unknown>)[s.id];
      if (Array.isArray(c) && c.length === 3 && c.every(isHex)) {
        colors[s.id] = [String(c[0]).toLowerCase(), String(c[1]).toLowerCase(), String(c[2]).toLowerCase()];
      }
    }
  }
  return colors;
}

export function sanitizeStats(raw: unknown, fallback?: Partial<{ totalRuns: number; totalBossesDefeated: number; totalCoinsEarned: number; bestTimeSec: number; bestSector: number }>): LifetimeStats {
  const st = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : fb);

  const bossesKilled = Math.floor(num(st.bossesKilled, fallback?.totalBossesDefeated ?? 0));
  const variantKills: Record<string, number> = {};
  if (st.bossVariantKills && typeof st.bossVariantKills === 'object') {
    for (const [k, v] of Object.entries(st.bossVariantKills as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) variantKills[k] = Math.floor(v);
    }
  }
  const tierKills = cleanTierKills(st.bossTierKills, variantKills);

  const runRecords: RunRecords = {};
  if (st.runRecords && typeof st.runRecords === 'object') {
    for (const k of Object.keys(st.runRecords as Record<string, unknown>) as RunRecordKey[]) {
      const v = (st.runRecords as Record<string, unknown>)[k];
      if (RUN_RECORD_KEYS.includes(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        runRecords[k] = Math.floor(v);
      }
    }
  }

  return {
    totalRuns: Math.floor(num(st.totalRuns, fallback?.totalRuns ?? 0)),
    totalKills: Math.floor(num(st.totalKills, 0)),
    totalCoins: Math.floor(num(st.totalCoins, fallback?.totalCoinsEarned ?? 0)),
    bossesKilled,
    maxCombo: Math.max(1, Math.floor(num(st.maxCombo, 1))),
    bestTime: Math.floor(num(st.bestTime, fallback?.bestTimeSec ?? 0)),
    nearMisses: Math.floor(num(st.nearMisses, 0)),
    eventsSurvived: Math.floor(num(st.eventsSurvived, 0)),
    contractsDone: Math.floor(num(st.contractsDone, 0)),
    maxBossTier: Math.floor(num(st.maxBossTier, 0)),
    bossVariantKills: variantKills,
    bossTierKills: tierKills,
    runRecords,
  };
}

export function sanitizeContracts(raw: unknown, unlocked: ShipId[]): ActiveContract[] {
  const contracts: ActiveContract[] = [];
  if (Array.isArray(raw)) {
    for (const c of raw as unknown[]) {
      if (!c || typeof c !== 'object') continue;
      const o = c as Record<string, unknown>;
      if (!isContractMetric(o.metric) || typeof o.target !== 'number' || !(o.target > 0)) continue;
      const shipId = isShip(o.shipId) && unlocked.includes(o.shipId) ? o.shipId : null;
      const target = Math.floor(o.target);
      contracts.push({
        uid: typeof o.uid === 'string' ? o.uid : `c${Math.random().toString(36).slice(2, 9)}`,
        template: typeof o.template === 'string' ? o.template : (o.metric as string),
        metric: o.metric,
        cumulative: typeof o.cumulative === 'boolean' ? o.cumulative : false,
        target,
        shipId,
        progress: Math.min(target, typeof o.progress === 'number' && Number.isFinite(o.progress) ? Math.max(0, Math.floor(o.progress)) : 0),
        reward: typeof o.reward === 'number' && Number.isFinite(o.reward) ? Math.max(0, Math.floor(o.reward)) : 100,
        done: typeof o.done === 'boolean' ? o.done : false,
        title: typeof o.title === 'string' && o.title ? o.title : 'Misi',
      });
    }
  }
  return contracts;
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
    settings: sanitizeSettings(loadPreferences()),
    stats: defaultStats(),
    scannedObstacles: [],
    contracts: [],
    topRuns: [],
  };
  ensureContracts(s);
  return s;
}

/** Preferences-only loader: reads ONLY UI/audio settings from localStorage (no game progress). */
export function loadSave(): SaveData {
  return defaultSave();
}

/** Intentional no-op for game progress: only preferences are persisted to localStorage. */
export function writeSave(data: SaveData): void {
  savePreferences(data.settings);
}

// ── Reactive in-memory store hydrated from Firestore ─────────────────────────
type Listener = () => void;

class SaveStore {
  private data: SaveData;
  private playerDoc: CloudPlayerDoc | null = null;
  private listeners = new Set<Listener>();

  constructor() {
    this.data = defaultSave();
  }

  get(): SaveData {
    return this.data;
  }

  getPlayerDoc(): CloudPlayerDoc | null {
    return this.playerDoc;
  }

  hydrateFromCloud(doc: CloudPlayerDoc): void {
    this.playerDoc = doc;
    const unlockedRaw = Array.isArray(doc.unlockedShips) ? doc.unlockedShips.filter(isShip) : [];
    const unlocked = [...new Set<ShipId>(unlockedRaw.includes('vanguard') ? unlockedRaw : ['vanguard', ...unlockedRaw])];
    const colors = sanitizeColors(doc.shipColors);
    const bestSector = Math.min(4, Math.max(1, Math.floor(Number.isFinite(doc.bestSector) ? doc.bestSector : 1)));
    const stats = sanitizeStats(doc.stats, {
      totalRuns: doc.totalRuns,
      totalBossesDefeated: doc.totalBossesDefeated,
      totalCoinsEarned: doc.totalCoinsEarned,
      bestTimeSec: doc.bestTimeSec,
      bestSector,
    });

    const scannedRaw = Array.isArray(doc.codexDiscovered)
      ? doc.codexDiscovered.filter(isCodexKey)
      : (stats.totalRuns > 0 ? legacyUnlockKeys(bestSector, stats.bossesKilled) : []);
    const scanned = [...new Set(scannedRaw)];

    const achievements = Array.isArray(doc.achievements)
      ? doc.achievements.filter((a): a is string => typeof a === 'string')
      : [];
    const claimedAchievements = Array.isArray(doc.claimedAchievements)
      ? doc.claimedAchievements.filter((a): a is string => typeof a === 'string' && achievements.includes(a))
      : [];

    const sameUser = !this.playerDoc || this.playerDoc.uid === doc.uid;
    const docTopRuns = (doc as CloudPlayerDoc & { topRuns?: TopRun[] }).topRuns;
    const topRuns = Array.isArray(docTopRuns) && docTopRuns.length > 0
      ? docTopRuns.slice(0, 5)
      : (sameUser ? [...this.data.topRuns] : []);

    const next: SaveData = {
      coins: Math.max(0, Math.floor(Number.isFinite(doc.coins) ? doc.coins : 0)),
      unlocked,
      colors,
      selectedShip: isShip(doc.selectedShipId) && unlocked.includes(doc.selectedShipId) ? doc.selectedShipId : 'vanguard',
      highScore: Math.max(0, Math.floor(Number.isFinite(doc.highScore) ? doc.highScore : 0)),
      bestSector,
      achievements,
      claimedAchievements,
      settings: sanitizeSettings(loadPreferences()),
      stats,
      scannedObstacles: scanned,
      contracts: sanitizeContracts(doc.contracts, unlocked),
      topRuns,
    };
    ensureContracts(next);
    this.data = next;
    this.listeners.forEach((l) => l());
  }

  clearCloud(): void {
    this.playerDoc = null;
    this.data = defaultSave();
    this.listeners.forEach((l) => l());
  }

  update(fn: (draft: SaveData) => void): SaveData {
    const prev = this.data;
    const next: SaveData = {
      ...prev,
      settings: { ...prev.settings },
      stats: {
        ...prev.stats,
        bossVariantKills: { ...prev.stats.bossVariantKills },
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
    next.coins = Math.max(0, Math.floor(next.coins));
    this.data = next;
    // Persist ONLY UI/audio preferences locally.
    if (
      next.settings.muted !== prev.settings.muted ||
      next.settings.volume !== prev.settings.volume ||
      next.settings.quality !== prev.settings.quality ||
      next.settings.shake !== prev.settings.shake ||
      next.settings.autoFire !== prev.settings.autoFire ||
      next.settings.sensitivity !== prev.settings.sensitivity ||
      next.settings.effects !== prev.settings.effects ||
      next.settings.crosshair !== prev.settings.crosshair ||
      next.settings.tacticalScan !== prev.settings.tacticalScan
    ) {
      savePreferences(next.settings);
    }
    this.listeners.forEach((l) => l());
    return next;
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export const saveStore = new SaveStore();

export function hydrateSaveFromCloud(doc: CloudPlayerDoc): void {
  saveStore.hydrateFromCloud(doc);
}

export function clearCloudState(): void {
  saveStore.clearCloud();
}

export function useSave(): SaveData {
  return useSyncExternalStore(
    (cb) => saveStore.subscribe(cb),
    () => saveStore.get(),
    () => saveStore.get(),
  );
}

export function usePlayerDoc(): CloudPlayerDoc | null {
  return useSyncExternalStore(
    (cb) => saveStore.subscribe(cb),
    () => saveStore.getPlayerDoc(),
    () => saveStore.getPlayerDoc(),
  );
}

// ── Local optimistic/in-run helpers (persisted authoritatively via src/lib/api.ts) ──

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
  saveStore.clearCloud();
}

// ── Codex / Tactical Scan ───────────────────────────────────────────────────

export function recordScan(key: string): boolean {
  if (saveStore.get().scannedObstacles.includes(key)) return false;
  saveStore.update((d) => {
    if (d.scannedObstacles.includes(key)) return;
    d.scannedObstacles.push(key);
  });
  return true;
}

export function resetScanData(): void {
  saveStore.update((d) => { d.scannedObstacles = []; });
}

export function isScanned(key: string): boolean {
  return saveStore.get().scannedObstacles.includes(key);
}

// ── Run commit (used for immediate local debrief preview while server validates) ──

export interface RunCommitResult {
  isHighScore: boolean;
  previousHigh: number;
  isNewBestSector: boolean;
  topRank: number | null;
  finishedContracts: ContractClaim[];
  newAchievements: AchievementDef[];
  coinsAfter: number;
}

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
  saveStore.update((d) => {
    d.stats.totalRuns += 1;
    d.stats.totalKills += kills;
    d.stats.bossesKilled += run.bossKills;
    d.stats.maxCombo = Math.max(d.stats.maxCombo, run.maxCombo);
    d.stats.bestTime = Math.max(d.stats.bestTime, Math.floor(run.time));
    d.stats.nearMisses += run.nearMisses;
    d.stats.eventsSurvived += run.eventsSurvived;
    for (const v of run.bossVariantsKilled) d.stats.bossVariantKills[v] = (d.stats.bossVariantKills[v] ?? 0) + 1;
    for (const [id, tiers] of Object.entries(tierKillsOfRun(run))) {
      const dst = (d.stats.bossTierKills[id] ??= []);
      tiers.forEach((n, t) => { if (n > 0) dst[t] = (dst[t] ?? 0) + n; });
    }
    for (const t of run.bossTiersKilled) d.stats.maxBossTier = Math.max(d.stats.maxBossTier, t);
    const best = (k: RunRecordKey, v: number): void => {
      const n = Math.floor(v);
      if (n > (d.stats.runRecords[k] ?? 0)) d.stats.runRecords[k] = n;
    };
    best('kills', kills); best('nearMisses', run.nearMisses); best('noHitTime', run.noHitTime); best('nearStreak', run.nearMissStreak);
    best('flawlessBoss', run.bossFlawless); best('skills', run.skillsUsed); best('magmaChain', run.magmaChainMax); best('maxedPerm', run.maxedPerm); best('wave', run.wave);
    if (run.shipId === 'viper') best('viperCombo', run.maxCombo);
    if (run.shipId === 'titan') best('titanBoss', run.bossKills);
    if (run.shipId === 'solaris') best('solarisBurn', run.burnKills);
    if (run.shipId === 'phantom') best('phantomGhost', run.ghostKills);
    if (run.shipId === 'volt') best('voltRecharge', run.rechargeProcs);
    if (result.isHighScore) d.highScore = run.score;
    if (result.isNewBestSector) d.bestSector = run.sector;

    const openBefore = new Set(d.contracts.filter((c) => !c.done).map((c) => c.uid));
    applyRunToContracts(d, run);
    result.finishedContracts = d.contracts.filter((c) => c.done && openBefore.has(c.uid)).map((c) => ({ uid: c.uid, title: c.title, reward: c.reward }));

    if (run.score > 0) {
      const entry: TopRun = {
        score: run.score, wave: run.wave, sector: run.sector, shipId: run.shipId,
        shipName: `${SHIPS.find((s) => s.id === run.shipId)?.code ?? ''} ${SHIPS.find((s) => s.id === run.shipId)?.name ?? ''}`.trim(),
        durationSec: Math.round(run.time), bossesDefeated: run.bossKills, timestamp: Date.now(),
      };
      d.topRuns = [...d.topRuns, entry].sort((a, b) => b.score - a.score || a.timestamp - b.timestamp).slice(0, 5);
    }

    const ctx = { run, save: d };
    for (const a of evaluateAchievements(ctx, d.achievements)) {
      if (d.achievements.includes(a.id)) continue;
      d.achievements.push(a.id);
      result.newAchievements.push(a);
    }
    result.coinsAfter = d.coins;
  });
  return result;
}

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

export function isClaimable(save: SaveData, id: string): boolean {
  return save.achievements.includes(id) && !save.claimedAchievements.includes(id);
}

export function pendingClaims(save: SaveData): { contracts: ActiveContract[]; achievements: AchievementDef[]; coins: number } {
  const contracts = save.contracts.filter((c) => c.done);
  const achievements = ACHIEVEMENTS.filter((a) => isClaimable(save, a.id));
  const coins = contracts.reduce((n, c) => n + c.reward, 0) + achievements.reduce((n, a) => n + a.reward, 0);
  return { contracts, achievements, coins };
}

export function claimContract(uid: string): ContractClaim | null {
  let paid: ContractClaim | null = null;
  saveStore.update((d) => { paid = payContract(d, uid); });
  return paid;
}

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
