import type { AchievementDef, RunRecordKey, RunStats, SaveData } from '../types';
import { codexProgress } from './codex';

export interface AchievementContext {
  /** finished run, or a live snapshot taken during a run (real-time toasts) */
  run: RunStats | null;
  save: SaveData;
  /** live run values that are not in RunStats yet */
  liveCombo?: number;
  liveTime?: number;
}

/** kunci `runRecords` yang sah (loadSave menjatuhkan yang lain) — harus mencakup setiap `RunRecordKey` di types.ts */
export const RUN_RECORD_KEYS: readonly RunRecordKey[] = [
  'kills', 'nearMisses', 'noHitTime', 'nearStreak', 'flawlessBoss', 'skills', 'magmaChain', 'maxedPerm', 'wave',
  'viperCombo', 'titanBoss', 'solarisBurn', 'phantomGhost', 'voltRecharge',
];

export interface AchievementDefWithCheck extends AchievementDef {
  check: (c: AchievementContext) => boolean;
  /** Bar progres tiap achievement — konsep tab Kontrak (bar + `kini / target` + cakupan). Syarat per-run menampilkan
   *  **rekor** (nilai terbaik dalam satu run, `stats.runRecords`); syarat seumur hidup menampilkan nilai sekarang.
   *  Murni presentasional: `check()` tetap satu-satunya sumber kebenaran. */
  progress: (save: SaveData) => AchievementProgress;
}

/** Angka di balik bar progres: `kini / target` dicetak menurut `fmt`, `scope` menjelaskan dari mana angkanya dihitung. */
export interface AchievementProgress {
  /** nilai sekarang (dibatasi base..target) */
  cur: number;
  target: number;
  fmt: 'num' | 'time' | 'combo' | 'sector' | 'tier';
  /** titik awal yang belum dihitung sebagai progres (combo dimulai ×1, sektor dimulai S1): bar mulai kosong dari sini.
   *  Angka `kini` tetap dicetak apa adanya (×1 / ×10). Default 0. */
  base?: number;
  /** Akumulasi = menumpuk antar-run · Rekor = nilai terbaik dalam satu run / tertinggi yang pernah dicapai · Saat ini = kondisi save sekarang */
  scope: 'Akumulasi' | 'Rekor' | 'Saat ini';
}

const prog = (cur: number, target: number, fmt: AchievementProgress['fmt'], scope: AchievementProgress['scope'], base = 0): AchievementProgress =>
  ({ cur: Math.max(base, Math.min(target, Math.floor(cur))), target, fmt, scope, base });

/** isi bar dalam persen (0..100) — dihitung dari `base`, jadi combo ×1 / Sektor 1 tidak pernah tampil sebagai progres */
export function achievementPct(p: AchievementProgress): number {
  const b = p.base ?? 0;
  return Math.min(100, Math.max(0, ((p.cur - b) / Math.max(1, p.target - b)) * 100));
}
/** rekor terbaik dalam satu run untuk metrik `k` (belum pernah terisi → 0) */
const rec = (save: SaveData, k: RunRecordKey): number => save.stats.runRecords[k] ?? 0;

const kills = (c: AchievementContext): number => (c.run?.kills ?? 0) + (c.run?.enemies ?? 0);

export const ACHIEVEMENTS: AchievementDefWithCheck[] = [
  // ── skill ──────────────────────────────────────────────────────────────────
  { id: 'firstBlood', name: 'Kontak Pertama', desc: 'Hancurkan 50 rintangan (akumulasi).', reward: 100, icon: 'crosshair', category: 'progress',
    check: (c) => c.save.stats.totalKills + kills(c) >= 50,
    progress: (save) => prog(save.stats.totalKills, 50, 'num', 'Akumulasi') },
  { id: 'meteor100', name: 'Penghancur 100 Meteor', desc: 'Hancurkan 100 rintangan dalam satu run.', reward: 150, icon: 'meteor', category: 'skill',
    check: (c) => kills(c) >= 100,
    progress: (save) => prog(rec(save, 'kills'), 100, 'num', 'Rekor') },
  { id: 'survivor3', name: 'Survivor 3 Menit', desc: 'Bertahan hidup selama 3 menit dalam satu misi.', reward: 250, icon: 'timer', category: 'skill',
    check: (c) => Math.max(c.run?.time ?? 0, c.liveTime ?? 0) >= 180,
    progress: (save) => prog(save.stats.bestTime, 180, 'time', 'Rekor') },
  { id: 'combo10', name: 'Master Combo ×10', desc: 'Capai combo multiplier ×10.', reward: 200, icon: 'zap', category: 'skill',
    check: (c) => Math.max(c.run?.maxCombo ?? 0, c.liveCombo ?? 0) >= 10,
    progress: (save) => prog(save.stats.maxCombo, 10, 'combo', 'Rekor', 1) }, // combo mulai dari ×1
  { id: 'dodger25', name: 'Pembelok Ahli', desc: 'Kumpulkan 25 Near Miss dalam satu run.', reward: 150, icon: 'wind', category: 'skill',
    check: (c) => (c.run?.nearMisses ?? 0) >= 25,
    progress: (save) => prog(rec(save, 'nearMisses'), 25, 'num', 'Rekor') },
  { id: 'untouchable', name: 'Tanpa Cela', desc: 'Selesaikan misi 3 menit tanpa kehilangan HP sedikit pun.', reward: 400, icon: 'shield', category: 'skill',
    check: (c) => (c.run?.noHitTime ?? 0) >= 180 && (c.run?.time ?? 0) >= 180,
    progress: (save) => prog(rec(save, 'noHitTime'), 180, 'time', 'Rekor') },
  { id: 'nearStreak', name: 'Penari Meteor', desc: 'Raih 15 Near Miss beruntun tanpa terkena hit.', reward: 300, icon: 'wind', category: 'skill',
    check: (c) => (c.run?.nearMissStreak ?? 0) >= 15,
    progress: (save) => prog(rec(save, 'nearStreak'), 15, 'num', 'Rekor') },
  { id: 'flawlessBoss', name: 'Bos Tak Tersentuh', desc: 'Kalahkan Bos tanpa menerima damage selama duel.', reward: 500, icon: 'skull', category: 'skill',
    check: (c) => (c.run?.bossFlawless ?? 0) >= 1,
    progress: (save) => prog(rec(save, 'flawlessBoss'), 1, 'num', 'Rekor') },
  { id: 'skillMaster', name: 'Maestro Skill', desc: 'Aktifkan Skill Aktif 15× dalam satu run.', reward: 300, icon: 'sparkles', category: 'skill',
    check: (c) => (c.run?.skillsUsed ?? 0) >= 15,
    progress: (save) => prog(rec(save, 'skills'), 15, 'num', 'Rekor') },

  // ── mechanic ───────────────────────────────────────────────────────────────
  { id: 'magmaChain', name: 'Reaksi Berantai', desc: 'Satu ledakan magma menghancurkan 4 target sekaligus.', reward: 300, icon: 'flame', category: 'mechanic',
    check: (c) => (c.run?.magmaChainMax ?? 0) >= 4,
    progress: (save) => prog(rec(save, 'magmaChain'), 4, 'num', 'Rekor') },
  { id: 'eventVeteran', name: 'Veteran Gelombang', desc: 'Selamat melewati 10 Event Gelombang (akumulasi).', reward: 350, icon: 'radio', category: 'mechanic',
    check: (c) => c.save.stats.eventsSurvived + (c.run?.eventsSurvived ?? 0) >= 10,
    progress: (save) => prog(save.stats.eventsSurvived, 10, 'num', 'Akumulasi') },
  { id: 'maxedOut', name: 'Dimasukkan Penuh', desc: 'Capai batas maksimum 3 buff permanen berbeda dalam satu run.', reward: 400, icon: 'layers', category: 'mechanic',
    check: (c) => (c.run?.maxedPerm ?? 0) >= 3,
    progress: (save) => prog(rec(save, 'maxedPerm'), 3, 'num', 'Rekor') },
  { id: 'collector3', name: 'Kolektor 3 Pesawat', desc: 'Miliki 3 pesawat di hangar.', reward: 300, icon: 'rocket', category: 'fleet',
    check: (c) => c.save.unlocked.length >= 3,
    progress: (save) => prog(save.unlocked.length, 3, 'num', 'Saat ini') },

  // ── fleet (per-ship milestones) ─────────────────────────────────────────────
  { id: 'viperCombo', name: 'Taring Viper', desc: 'Capai Combo ×8 memakai Viper dalam satu run.', reward: 350, icon: 'gauge', category: 'fleet',
    check: (c) => c.run?.shipId === 'viper' && (c.run?.maxCombo ?? 0) >= 8,
    progress: (save) => prog(rec(save, 'viperCombo'), 8, 'combo', 'Rekor') },
  { id: 'titanBoss', name: 'Dinding Baja', desc: 'Kalahkan Bos memakai Titan.', reward: 400, icon: 'hexagon', category: 'fleet',
    check: (c) => c.run?.shipId === 'titan' && (c.run?.bossKills ?? 0) >= 1,
    progress: (save) => prog(rec(save, 'titanBoss'), 1, 'num', 'Rekor') },
  { id: 'solarisBurn', name: 'Korona Membara', desc: 'Hancurkan 30 target dengan efek terbakar memakai Solaris dalam satu run.', reward: 350, icon: 'sun', category: 'fleet',
    check: (c) => c.run?.shipId === 'solaris' && (c.run?.burnKills ?? 0) >= 30,
    progress: (save) => prog(rec(save, 'solarisBurn'), 30, 'num', 'Rekor') },
  { id: 'phantomGhost', name: 'Bayangan Pemburu', desc: 'Hancurkan 20 target saat Ghost Protocol aktif dalam satu run (Phantom).', reward: 350, icon: 'ghost', category: 'fleet',
    check: (c) => c.run?.shipId === 'phantom' && (c.run?.ghostKills ?? 0) >= 20,
    progress: (save) => prog(rec(save, 'phantomGhost'), 20, 'num', 'Rekor') },
  { id: 'voltStatic', name: 'Arus Tak Henti', desc: 'Static Recharge terpicu 10× dalam satu run (Volt).', reward: 350, icon: 'bolt', category: 'fleet',
    check: (c) => c.run?.shipId === 'volt' && (c.run?.rechargeProcs ?? 0) >= 10,
    progress: (save) => prog(rec(save, 'voltRecharge'), 10, 'num', 'Rekor') },

  // ── progression ────────────────────────────────────────────────────────────
  { id: 'wave10', name: 'Veteran Garis Depan', desc: 'Capai Wave 10 dalam satu misi.', reward: 300, icon: 'award', category: 'progress',
    check: (c) => (c.run?.wave ?? 0) >= 10,
    progress: (save) => prog(rec(save, 'wave'), 10, 'num', 'Rekor') },
  { id: 'bossSlayer', name: 'Pembunuh Bos', desc: 'Taklukkan 1 Bos Sektor.', reward: 400, icon: 'skull', category: 'progress',
    check: (c) => c.save.stats.bossesKilled + (c.run?.bossKills ?? 0) >= 1,
    progress: (save) => prog(save.stats.bossesKilled, 1, 'num', 'Akumulasi') },
  { id: 'voidWalker', name: 'Penjelajah Void', desc: 'Capai Sektor 4 (Deep Void).', reward: 500, icon: 'sparkles', category: 'progress',
    check: (c) => Math.max(c.run?.sector ?? 0, c.save.bestSector) >= 4,
    progress: (save) => prog(save.bestSector, 4, 'sector', 'Rekor', 1) }, // semua run mulai dari Sektor 1
  // tier bos tertinggi yang pernah dikalahkan = jarak menuju tier berikutnya (MK-I dikalahkan → separuh jalan ke MK-II)
  { id: 'bossMK2', name: 'Di Atas Angin', desc: 'Kalahkan Bos MK-II.', reward: 600, icon: 'swords', category: 'progress',
    check: (c) => c.save.stats.maxBossTier >= 2 || (c.run?.bossTiersKilled ?? []).some((t) => t >= 2),
    progress: (save) => prog(save.stats.maxBossTier, 2, 'tier', 'Rekor') },
  { id: 'bossMK3', name: 'Pemburu Kapal Perang', desc: 'Kalahkan Bos MK-III.', reward: 1000, icon: 'swords', category: 'progress',
    check: (c) => c.save.stats.maxBossTier >= 3 || (c.run?.bossTiersKilled ?? []).some((t) => t >= 3),
    progress: (save) => prog(save.stats.maxBossTier, 3, 'tier', 'Rekor') },
  { id: 'codexFull', name: 'Ensiklopedia Nova', desc: 'Temukan 100% Codex rintangan.', reward: 1500, icon: 'book', category: 'progress',
    check: (c) => { const p = codexProgress(c.save.scannedObstacles, c.save.stats.bossVariantKills); return p.found >= p.total; },
    progress: (save) => { const p = codexProgress(save.scannedObstacles, save.stats.bossVariantKills); return prog(p.found, p.total, 'num', 'Saat ini'); } },
  { id: 'fleet', name: 'Kolektor Armada Lengkap', desc: 'Buka seluruh 10 pesawat.', reward: 2500, icon: 'crown', category: 'fleet',
    check: (c) => c.save.unlocked.length >= 10,
    progress: (save) => prog(save.unlocked.length, 10, 'num', 'Saat ini') },
];

export function evaluateAchievements(ctx: AchievementContext, owned: string[]): AchievementDef[] {
  return ACHIEVEMENTS.filter((a) => !owned.includes(a.id) && a.check(ctx));
}
