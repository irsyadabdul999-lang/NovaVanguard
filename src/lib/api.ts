import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { ACHIEVEMENTS, evaluateAchievements } from '../data/achievements';
import { applyRunToContracts, ensureContracts } from '../data/contracts';
import { SHIPS } from '../data/ships';
import {
  defaultColors,
  defaultStats,
  hydrateSaveFromCloud,
  sanitizeColors,
  sanitizeContracts,
  sanitizeStats,
  saveStore,
  tierKillsOfRun,
  type CloudPlayerDoc,
} from '../game/Save';
import type { ActiveContract, LifetimeStats, RunRecordKey, RunStats, SaveData, ShipColorsTuple, ShipId } from '../types';
import {
  AVATAR_IDS,
  CALLSIGN_REGEX,
  DEFAULT_AVATAR_ID,
  RENAME_COOLDOWN_MS,
  RESERVED_PREFIX,
  REVIVE_COST,
  type AvatarId,
  type FinalizeRunResponse,
  type LeaderboardEntry,
  type PublicProfileDocument,
  type RunCheckpointSnapshot,
  type RunSummary,
  type StartRunResponse,
} from '../types/firebase';
import { auth, db, functions, handleFirestoreError, OperationType } from './firebase';

const USE_CLOUD_FUNCTIONS = import.meta.env.VITE_USE_CLOUD_FUNCTIONS === 'true';
const GAME_VERSION = '2.0.0';
const MAX_CHECKPOINTS = 60;

// Anti-cheat validation ceilings (aligned with functions/src/balance.ts)
const MAX_SCORE_PER_SEC = 18000;
const MAX_KILLS_PER_SEC = 18;
const MAX_COINS_PER_SEC = 320;
const MAX_WAVE_PER_MIN = 22;
const MIN_DURATION_BUFFER_SEC = 4;

function requireUid(): string {
  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(new Error('Sesi belum aktif. Silakan masuk terlebih dahulu.'), { code: 'unauthenticated' });
  }
  return user.uid;
}

function maskEmail(email: string | null | undefined): string | undefined {
  if (!email) return undefined;
  const [local, domain] = email.split('@');
  if (!local || !domain) return undefined;
  if (local.length <= 2) return `${local[0] ?? '*'}***@${domain}`;
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

function randomHex(length: number): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, length);
}

function generateGuestCallsign(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += chars[bytes[i] % chars.length];
  return `guest_${suffix}`;
}

function isValidAvatarId(v: unknown): v is AvatarId {
  return typeof v === 'string' && AVATAR_IDS.includes(v as AvatarId);
}

function isValidShipId(v: unknown): v is ShipId {
  return typeof v === 'string' && SHIPS.some((s) => s.id === v);
}

function isHexColor(c: unknown): c is string {
  return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
}

export function validateCallsignFormat(
  callsign: string,
  allowGuestPrefix = false,
): { valid: boolean; reason?: string } {
  const trimmed = callsign.trim();
  if (trimmed.length < 3) return { valid: false, reason: 'Callsign minimal 3 karakter.' };
  if (trimmed.length > 16) return { valid: false, reason: 'Callsign maksimal 16 karakter.' };
  if (!CALLSIGN_REGEX.test(trimmed)) {
    return { valid: false, reason: 'Hanya boleh huruf, angka, dan underscore (_).' };
  }
  if (!allowGuestPrefix && trimmed.toLowerCase().startsWith(RESERVED_PREFIX)) {
    return { valid: false, reason: 'Awalan "guest_" dicadangkan untuk akun tamu.' };
  }
  return { valid: true };
}

function buildTempSave(player: CloudPlayerDoc): SaveData {
  const unlockedRaw = Array.isArray(player.unlockedShips) ? player.unlockedShips.filter(isValidShipId) : [];
  const unlocked = [...new Set<ShipId>(unlockedRaw.includes('vanguard') ? unlockedRaw : ['vanguard', ...unlockedRaw])];
  const stats = sanitizeStats(player.stats, {
    totalRuns: player.totalRuns,
    totalBossesDefeated: player.totalBossesDefeated,
    totalCoinsEarned: player.totalCoinsEarned,
    bestTimeSec: player.bestTimeSec,
    bestSector: player.bestSector,
  });
  const s: SaveData = {
    coins: Math.max(0, Math.floor(player.coins || 0)),
    unlocked,
    colors: sanitizeColors(player.shipColors),
    selectedShip: isValidShipId(player.selectedShipId) && unlocked.includes(player.selectedShipId) ? player.selectedShipId : 'vanguard',
    highScore: Math.max(0, Math.floor(player.highScore || 0)),
    bestSector: Math.min(4, Math.max(1, Math.floor(player.bestSector || 1))),
    achievements: Array.isArray(player.achievements) ? [...player.achievements] : [],
    claimedAchievements: Array.isArray(player.claimedAchievements) ? [...player.claimedAchievements] : [],
    settings: {
      muted: false, volume: 0.8, quality: 'high', shake: 1,
      autoFire: true, sensitivity: 1, effects: 'normal', crosshair: true, tacticalScan: true,
    },
    stats,
    scannedObstacles: Array.isArray(player.codexDiscovered) ? [...player.codexDiscovered] : [],
    contracts: sanitizeContracts(player.contracts, unlocked),
    topRuns: [],
  };
  ensureContracts(s);
  return s;
}

function buildInitialContracts(unlocked: ShipId[], totalRuns: number): ActiveContract[] {
  const temp: SaveData = {
    coins: 0,
    unlocked,
    colors: defaultColors(),
    selectedShip: 'vanguard',
    highScore: 0,
    bestSector: 1,
    achievements: [],
    claimedAchievements: [],
    settings: {
      muted: false, volume: 0.8, quality: 'high', shake: 1,
      autoFire: true, sensitivity: 1, effects: 'normal', crosshair: true, tacticalScan: true,
    },
    stats: { ...defaultStats(), totalRuns },
    scannedObstacles: [],
    contracts: [],
    topRuns: [],
  };
  ensureContracts(temp);
  return temp.contracts;
}

function computeFeaturedShip(player: CloudPlayerDoc): PublicProfileDocument['featuredShip'] {
  const counts = player.shipRunCounts ?? ({} as Record<ShipId, number>);
  const bests = player.shipBestScores ?? ({} as Record<ShipId, number>);
  const colors = sanitizeColors(player.shipColors);
  const totalRuns = Math.max(0, player.totalRuns || 0);

  let topShip: ShipId = isValidShipId(player.selectedShipId) ? player.selectedShipId : 'vanguard';
  let topCount = counts[topShip] ?? 0;

  for (const s of SHIPS) {
    const c = counts[s.id] ?? 0;
    if (c > topCount) {
      topShip = s.id;
      topCount = c;
    }
  }

  return {
    shipId: topShip,
    colors: colors[topShip] ?? defaultColors()[topShip],
    runsCount: topCount,
    usagePercent: totalRuns > 0 ? Math.min(100, Math.round((topCount / totalRuns) * 100)) : 0,
    bestScore: bests[topShip] ?? 0,
  };
}

function buildPublicProfile(player: CloudPlayerDoc): PublicProfileDocument {
  return {
    uid: player.uid,
    accountType: player.accountType,
    displayName: player.displayName,
    avatarId: player.avatarId,
    createdAt: player.createdAt,
    highScore: Math.max(0, Math.floor(player.highScore || 0)),
    bestSector: Math.min(4, Math.max(1, Math.floor(player.bestSector || 1))),
    bestWave: Math.max(0, Math.floor(player.bestWave || 0)),
    bestTimeSec: Math.max(0, Math.floor(player.bestTimeSec || 0)),
    totalRuns: Math.max(0, Math.floor(player.totalRuns || 0)),
    totalBossesDefeated: Math.max(0, Math.floor(player.totalBossesDefeated || 0)),
    totalCoinsEarned: Math.max(0, Math.floor(player.totalCoinsEarned || 0)),
    featuredShip: computeFeaturedShip(player),
    counts: {
      shipsUnlocked: player.unlockedShips?.length ?? 1,
      codexDiscovered: player.codexDiscovered?.length ?? 0,
      achievementsUnlocked: player.achievements?.length ?? 0,
    },
  };
}

function newPlayerDoc(
  uid: string,
  accountType: 'google' | 'guest',
  displayName: string,
  avatarId: AvatarId,
  email?: string | null,
): CloudPlayerDoc {
  const now = Date.now();
  const unlocked: ShipId[] = ['vanguard'];
  const docData: CloudPlayerDoc = {
    uid,
    accountType,
    displayName,
    displayNameLower: displayName.toLowerCase(),
    nameLocked: accountType === 'guest',
    avatarId,
    ...(maskEmail(email) ? { emailMasked: maskEmail(email) } : {}),
    coins: 0,
    unlockedShips: unlocked,
    selectedShipId: 'vanguard',
    shipColors: defaultColors(),
    highScore: 0,
    bestSector: 1,
    bestWave: 0,
    bestTimeSec: 0,
    bestRunShipId: 'vanguard',
    totalRuns: 0,
    totalBossesDefeated: 0,
    totalCoinsEarned: 0,
    shipRunCounts: Object.fromEntries(SHIPS.map((s) => [s.id, 0])) as Record<ShipId, number>,
    shipBestScores: Object.fromEntries(SHIPS.map((s) => [s.id, 0])) as Record<ShipId, number>,
    achievements: [],
    claimedAchievements: [],
    contracts: buildInitialContracts(unlocked, 0),
    codexDiscovered: [],
    stats: defaultStats(),
    createdAt: now,
    updatedAt: now,
  };
  return docData;
}

// ── Read Helpers ────────────────────────────────────────────────────────────

export async function loadPlayerDoc(uid: string): Promise<CloudPlayerDoc | null> {
  const path = `players/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'players', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as CloudPlayerDoc;
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchPublicProfile(uid: string): Promise<PublicProfileDocument | null> {
  const path = `public_profiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'public_profiles', uid));
    if (!snap.exists()) return null;
    return snap.data() as PublicProfileDocument;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]> {
  const path = 'leaderboard';
  try {
    const q = query(
      collection(db, 'leaderboard'),
      where('score', '>=', 0),
      orderBy('score', 'desc'),
      orderBy('updatedAt', 'asc'),
      limit(10),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as LeaderboardEntry);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getGlobalRank(score: number): Promise<number | null> {
  if (!Number.isFinite(score) || score <= 0) return null;
  const path = 'leaderboard';
  try {
    const q = query(collection(db, 'leaderboard'), where('score', '>', Math.floor(score)));
    const snap = await getCountFromServer(q);
    return snap.data().count + 1;
  } catch (err) {
    console.warn('[API] getGlobalRank failed:', err);
    return null;
  }
}

export async function checkCallsignAvailable(
  callsign: string,
  currentUid?: string,
): Promise<{ available: boolean; reason?: string }> {
  const check = validateCallsignFormat(callsign, false);
  if (!check.valid) return { available: false, reason: check.reason };
  const lower = callsign.trim().toLowerCase();
  const path = `usernames/${lower}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', lower));
    if (!snap.exists()) return { available: true };
    const data = snap.data() as { uid?: string };
    if (currentUid && data.uid === currentUid) return { available: true };
    return { available: false, reason: 'Callsign sudah dipakai pilot lain.' };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

// ── Auth & Profile Operations ───────────────────────────────────────────────

const guestInitInFlight = new Map<string, Promise<CloudPlayerDoc>>();

export async function initGuestProfile(): Promise<CloudPlayerDoc> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<void, { player: CloudPlayerDoc }>(functions, 'initGuestProfile')();
    hydrateSaveFromCloud(res.data.player);
    return res.data.player;
  }

  const uid = requireUid();
  const inflight = guestInitInFlight.get(uid);
  if (inflight) return inflight;

  const task = (async (): Promise<CloudPlayerDoc> => {
    const existing = await loadPlayerDoc(uid);
    if (existing) {
      hydrateSaveFromCloud(existing);
      return existing;
    }

    for (let attempt = 0; attempt < 6; attempt++) {
      const callsign = generateGuestCallsign();
      const lower = callsign.toLowerCase();
      try {
        const created = await runTransaction(db, async (tx) => {
          const playerRef = doc(db, 'players', uid);
          const usernameRef = doc(db, 'usernames', lower);
          const publicRef = doc(db, 'public_profiles', uid);

          const pSnap = await tx.get(playerRef);
          if (pSnap.exists()) return pSnap.data() as CloudPlayerDoc;

          const uSnap = await tx.get(usernameRef);
          if (uSnap.exists()) throw new Error('COLLISION');

          const docData = newPlayerDoc(uid, 'guest', callsign, DEFAULT_AVATAR_ID);
          tx.set(usernameRef, { uid, accountType: 'guest', createdAt: docData.createdAt });
          tx.set(playerRef, docData);
          tx.set(publicRef, buildPublicProfile(docData));
          return docData;
        });
        hydrateSaveFromCloud(created);
        return created;
      } catch (err) {
        if (err instanceof Error && err.message === 'COLLISION') continue;
        handleFirestoreError(err, OperationType.CREATE, `players/${uid}`);
      }
    }
    throw new Error('Gagal membuat callsign guest unik. Silakan coba lagi.');
  })();

  guestInitInFlight.set(uid, task);
  try {
    return await task;
  } finally {
    guestInitInFlight.delete(uid);
  }
}

export async function completeGoogleProfile(callsign: string, avatarId: AvatarId): Promise<CloudPlayerDoc> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ callsign: string; avatarId: AvatarId }, { player: CloudPlayerDoc }>(
      functions,
      'completeGoogleProfile',
    )({ callsign, avatarId });
    hydrateSaveFromCloud(res.data.player);
    return res.data.player;
  }

  const uid = requireUid();
  const trimmed = callsign.trim();
  const fmt = validateCallsignFormat(trimmed, false);
  if (!fmt.valid) throw Object.assign(new Error(fmt.reason), { code: 'invalid-argument' });
  const safeAvatar: AvatarId = isValidAvatarId(avatarId) ? avatarId : DEFAULT_AVATAR_ID;
  const lower = trimmed.toLowerCase();
  const email = auth.currentUser?.email;

  try {
    const created = await runTransaction(db, async (tx) => {
      const playerRef = doc(db, 'players', uid);
      const usernameRef = doc(db, 'usernames', lower);
      const publicRef = doc(db, 'public_profiles', uid);

      const pSnap = await tx.get(playerRef);
      if (pSnap.exists()) return pSnap.data() as CloudPlayerDoc;

      const uSnap = await tx.get(usernameRef);
      if (uSnap.exists()) {
        throw Object.assign(new Error('Callsign sudah dipakai pilot lain.'), { code: 'already-exists' });
      }

      const docData = newPlayerDoc(uid, 'google', trimmed, safeAvatar, email);
      tx.set(usernameRef, { uid, accountType: 'google', createdAt: docData.createdAt });
      tx.set(playerRef, docData);
      tx.set(publicRef, buildPublicProfile(docData));
      return docData;
    });
    hydrateSaveFromCloud(created);
    return created;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `players/${uid}`);
  }
}

export async function upgradeGuestToGoogle(callsign: string, avatarId: AvatarId): Promise<CloudPlayerDoc> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ callsign: string; avatarId: AvatarId }, { player: CloudPlayerDoc }>(
      functions,
      'upgradeGuestToGoogle',
    )({ callsign, avatarId });
    hydrateSaveFromCloud(res.data.player);
    return res.data.player;
  }

  const uid = requireUid();
  const trimmed = callsign.trim();
  const fmt = validateCallsignFormat(trimmed, false);
  if (!fmt.valid) throw Object.assign(new Error(fmt.reason), { code: 'invalid-argument' });
  const safeAvatar: AvatarId = isValidAvatarId(avatarId) ? avatarId : DEFAULT_AVATAR_ID;
  const newLower = trimmed.toLowerCase();
  const currentUser = auth.currentUser;
  const googleEmail =
    currentUser?.email ??
    currentUser?.providerData.find((p) => p.providerId === 'google.com')?.email ??
    null;
  const emailMasked = maskEmail(googleEmail);

  try {
    const updated = await runTransaction(db, async (tx) => {
      const playerRef = doc(db, 'players', uid);
      const newUserRef = doc(db, 'usernames', newLower);
      const publicRef = doc(db, 'public_profiles', uid);
      const lbRef = doc(db, 'leaderboard', uid);

      const pSnap = await tx.get(playerRef);
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });
      const current = pSnap.data() as CloudPlayerDoc;
      const oldLower = current.displayNameLower;

      if (newLower !== oldLower) {
        const uSnap = await tx.get(newUserRef);
        if (uSnap.exists()) {
          throw Object.assign(new Error('Callsign sudah dipakai pilot lain.'), { code: 'already-exists' });
        }
      }
      const lbSnap = await tx.get(lbRef);

      const now = Date.now();
      const next: CloudPlayerDoc = {
        ...current,
        accountType: 'google',
        displayName: trimmed,
        displayNameLower: newLower,
        nameLocked: false,
        avatarId: safeAvatar,
        ...(emailMasked ? { emailMasked } : {}),
        updatedAt: now,
      };

      if (newLower !== oldLower) {
        tx.delete(doc(db, 'usernames', oldLower));
        tx.set(newUserRef, { uid, accountType: 'google', createdAt: now });
      }
      tx.set(playerRef, next);
      tx.set(publicRef, buildPublicProfile(next));
      if (lbSnap.exists()) {
        tx.update(lbRef, { displayName: trimmed, accountType: 'google', avatarId: safeAvatar });
      }
      return next;
    });
    hydrateSaveFromCloud(updated);
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function renamePilot(newCallsign: string): Promise<CloudPlayerDoc> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ callsign: string }, { player: CloudPlayerDoc }>(
      functions,
      'renamePilot',
    )({ callsign: newCallsign });
    hydrateSaveFromCloud(res.data.player);
    return res.data.player;
  }

  const uid = requireUid();
  const trimmed = newCallsign.trim();
  const fmt = validateCallsignFormat(trimmed, false);
  if (!fmt.valid) throw Object.assign(new Error(fmt.reason), { code: 'invalid-argument' });
  const newLower = trimmed.toLowerCase();

  try {
    const updated = await runTransaction(db, async (tx) => {
      const playerRef = doc(db, 'players', uid);
      const newUserRef = doc(db, 'usernames', newLower);
      const publicRef = doc(db, 'public_profiles', uid);
      const lbRef = doc(db, 'leaderboard', uid);

      const pSnap = await tx.get(playerRef);
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });
      const current = pSnap.data() as CloudPlayerDoc;
      if (current.accountType === 'guest' || current.nameLocked) {
        throw Object.assign(new Error('Akun Guest tidak dapat mengganti callsign. Hubungkan akun Google terlebih dahulu.'), { code: 'failed-precondition' });
      }
      const now = Date.now();
      if (current.lastRenameAt && now - current.lastRenameAt < RENAME_COOLDOWN_MS) {
        throw Object.assign(new Error('Tunggu beberapa detik sebelum mengganti callsign lagi.'), { code: 'resource-exhausted' });
      }
      const oldLower = current.displayNameLower;
      if (newLower === oldLower && trimmed === current.displayName) return current;

      if (newLower !== oldLower) {
        const uSnap = await tx.get(newUserRef);
        if (uSnap.exists()) {
          throw Object.assign(new Error('Callsign sudah dipakai pilot lain.'), { code: 'already-exists' });
        }
      }
      const lbSnap = await tx.get(lbRef);

      const next: CloudPlayerDoc = {
        ...current,
        displayName: trimmed,
        displayNameLower: newLower,
        lastRenameAt: now,
        updatedAt: now,
      };

      if (newLower !== oldLower) {
        tx.delete(doc(db, 'usernames', oldLower));
        tx.set(newUserRef, { uid, accountType: 'google', createdAt: now });
      }
      tx.set(playerRef, next);
      tx.set(publicRef, buildPublicProfile(next));
      if (lbSnap.exists()) {
        tx.update(lbRef, { displayName: trimmed });
      }
      return next;
    });
    hydrateSaveFromCloud(updated);
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function updateAvatar(avatarId: AvatarId): Promise<CloudPlayerDoc> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ avatarId: AvatarId }, { player: CloudPlayerDoc }>(
      functions,
      'updateAvatar',
    )({ avatarId });
    hydrateSaveFromCloud(res.data.player);
    return res.data.player;
  }

  const uid = requireUid();
  if (!isValidAvatarId(avatarId)) {
    throw Object.assign(new Error('Avatar tidak valid.'), { code: 'invalid-argument' });
  }

  try {
    const updated = await runTransaction(db, async (tx) => {
      const playerRef = doc(db, 'players', uid);
      const publicRef = doc(db, 'public_profiles', uid);
      const lbRef = doc(db, 'leaderboard', uid);

      const pSnap = await tx.get(playerRef);
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });
      const current = pSnap.data() as CloudPlayerDoc;
      const lbSnap = await tx.get(lbRef);

      const next: CloudPlayerDoc = { ...current, avatarId, updatedAt: Date.now() };
      tx.set(playerRef, next);
      tx.set(publicRef, buildPublicProfile(next));
      if (lbSnap.exists()) tx.update(lbRef, { avatarId });
      return next;
    });
    hydrateSaveFromCloud(updated);
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

// ── Run Session Operations ──────────────────────────────────────────────────

export async function startRun(shipId: ShipId): Promise<StartRunResponse> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ shipId: ShipId; gameVersion: string }, StartRunResponse>(
      functions,
      'startRun',
    )({ shipId, gameVersion: GAME_VERSION });
    return res.data;
  }

  const uid = requireUid();
  if (!isValidShipId(shipId)) {
    throw Object.assign(new Error('Pesawat tidak valid.'), { code: 'invalid-argument' });
  }

  const player = await loadPlayerDoc(uid);
  if (!player) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });
  if (!player.unlockedShips.includes(shipId)) {
    throw Object.assign(new Error('Pesawat ini belum dibuka di hangar.'), { code: 'failed-precondition' });
  }

  const runId = `run_${Date.now().toString(36)}_${randomHex(10)}`;
  const nonce = randomHex(32);
  const serverStartedAt = Date.now();

  try {
    await setDoc(doc(db, 'runs', runId), {
      status: 'active',
      uid,
      shipId,
      gameVersion: GAME_VERSION,
      nonce,
      serverStartedAt,
      reviveUsed: false,
      checkpoints: [],
    });
    return { runId, nonce, serverStartedAt };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `runs/${runId}`);
  }
}

export async function submitRunCheckpoint(
  runId: string,
  nonce: string,
  seq: number,
  snapshot: RunCheckpointSnapshot,
): Promise<void> {
  if (USE_CLOUD_FUNCTIONS) {
    await httpsCallable(functions, 'submitRunCheckpoint')({ runId, nonce, seq, snapshot });
    return;
  }

  const uid = requireUid();
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, 'runs', runId);
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const run = snap.data() as {
        uid: string;
        status: string;
        nonce: string;
        checkpoints: Array<{ seq: number; timestamp: number; snapshot: RunCheckpointSnapshot }>;
      };
      if (run.uid !== uid || run.status !== 'active' || run.nonce !== nonce) return;
      if (run.checkpoints.length >= MAX_CHECKPOINTS) return;
      if (run.checkpoints.some((c) => c.seq >= seq)) return;

      const cleanSnap: RunCheckpointSnapshot = {
        score: Math.max(0, Math.floor(snapshot.score || 0)),
        kills: Math.max(0, Math.floor(snapshot.kills || 0)),
        wave: Math.max(1, Math.floor(snapshot.wave || 1)),
        sector: Math.min(4, Math.max(1, Math.floor(snapshot.sector || 1))),
        coins: Math.max(0, Math.floor(snapshot.coins || 0)),
        timeSec: Math.max(0, Math.floor(snapshot.timeSec || 0)),
      };

      tx.update(ref, {
        checkpoints: [...run.checkpoints, { seq, timestamp: Date.now(), snapshot: cleanSnap }],
      });
    });
  } catch (err) {
    console.warn('[API] Checkpoint skipped:', err);
  }
}

export async function reviveRun(
  runId: string,
  nonce: string,
): Promise<{ balance: number; player: CloudPlayerDoc }> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ runId: string; nonce: string }, { balance: number; player: CloudPlayerDoc }>(
      functions,
      'reviveRun',
    )({ runId, nonce });
    const localScanned = saveStore.get().scannedObstacles;
    const localAch = saveStore.get().achievements;
    hydrateSaveFromCloud({
      ...res.data.player,
      codexDiscovered: [...new Set([...(res.data.player.codexDiscovered ?? []), ...localScanned])].slice(0, 50),
      achievements: [...new Set([...(res.data.player.achievements ?? []), ...localAch])].slice(0, 50),
    });
    return res.data;
  }

  const uid = requireUid();
  try {
    const result = await runTransaction(db, async (tx) => {
      const runRef = doc(db, 'runs', runId);
      const playerRef = doc(db, 'players', uid);

      const [rSnap, pSnap] = await Promise.all([tx.get(runRef), tx.get(playerRef)]);
      if (!rSnap.exists()) throw Object.assign(new Error('Sesi misi tidak ditemukan.'), { code: 'not-found' });
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });

      const run = rSnap.data() as { uid: string; status: string; nonce: string; reviveUsed: boolean };
      const player = pSnap.data() as CloudPlayerDoc;

      if (run.uid !== uid || run.nonce !== nonce || run.status !== 'active') {
        throw Object.assign(new Error('Sesi misi tidak valid.'), { code: 'failed-precondition' });
      }
      if (run.reviveUsed) {
        throw Object.assign(new Error('Revive sudah digunakan dalam misi ini.'), { code: 'failed-precondition' });
      }
      if (player.coins < REVIVE_COST) {
        throw Object.assign(new Error(`Koin tidak cukup (butuh ${REVIVE_COST} koin).`), { code: 'failed-precondition' });
      }

      const next: CloudPlayerDoc = {
        ...player,
        coins: player.coins - REVIVE_COST,
        updatedAt: Date.now(),
      };
      tx.update(runRef, { reviveUsed: true });
      tx.set(playerRef, next);
      return { balance: next.coins, player: next };
    });
    const localScanned = saveStore.get().scannedObstacles;
    const localAch = saveStore.get().achievements;
    hydrateSaveFromCloud({
      ...result.player,
      codexDiscovered: [...new Set([...(result.player.codexDiscovered ?? []), ...localScanned])].slice(0, 50),
      achievements: [...new Set([...(result.player.achievements ?? []), ...localAch])].slice(0, 50),
    });
    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `runs/${runId}`);
  }
}

let codexResetDepth = 0;
let codexResetEpoch = 0;
const codexScansInFlight = new Set<Promise<void>>();

/**
 * Persist a newly discovered Codex / Tactical Scan key immediately so mid-run refreshes,
 * quits, or revives never cause already-scanned hazards to reappear on the next run.
 */
export async function persistCodexScan(key: string): Promise<void> {
  if (USE_CLOUD_FUNCTIONS || codexResetDepth > 0) return;
  const uid = auth.currentUser?.uid;
  if (!uid || !key) return;
  const startEpoch = codexResetEpoch;
  const task = (async () => {
    try {
      await runTransaction(db, async (tx) => {
        if (codexResetDepth > 0 || startEpoch !== codexResetEpoch) return;
        const playerRef = doc(db, 'players', uid);
        const publicRef = doc(db, 'public_profiles', uid);
        const pSnap = await tx.get(playerRef);
        if (!pSnap.exists()) return;
        const current = pSnap.data() as CloudPlayerDoc;
        const existing = Array.isArray(current.codexDiscovered) ? current.codexDiscovered : [];
        if (existing.includes(key) || existing.length >= 50) return;
        const nextCodex = [...existing, key];
        const next: CloudPlayerDoc = {
          ...current,
          codexDiscovered: nextCodex,
          updatedAt: Date.now(),
        };
        tx.set(playerRef, next);
        tx.set(publicRef, buildPublicProfile(next));
      });
    } catch (err) {
      console.warn('[API] persistCodexScan failed:', err);
    }
  })();
  codexScansInFlight.add(task);
  try {
    await task;
  } finally {
    codexScansInFlight.delete(task);
  }
}

function validateRunAntiCheat(
  summary: RunSummary,
  serverStartedAt: number,
  now: number,
  checkpoints: Array<{ seq: number; snapshot: RunCheckpointSnapshot }>,
): string[] {
  const reasons: string[] = [];
  const serverDuration = Math.max(0, (now - serverStartedAt) / 1000);
  const clientTime = Math.max(0, summary.time || 0);

  if (clientTime > serverDuration + MIN_DURATION_BUFFER_SEC) {
    reasons.push('Client duration exceeds server elapsed time');
  }
  const safeDur = Math.max(1, clientTime);
  const totalKills = (summary.kills || 0) + (summary.enemies || 0);
  if (summary.score > safeDur * MAX_SCORE_PER_SEC + 5000) {
    reasons.push('Score rate exceeds theoretical ceiling');
  }
  if (totalKills > safeDur * MAX_KILLS_PER_SEC + 35) {
    reasons.push('Kill rate exceeds theoretical ceiling');
  }
  if ((summary.coins?.total || 0) > safeDur * MAX_COINS_PER_SEC + 450 + (summary.bossKills || 0) * 500) {
    reasons.push('Coin rate exceeds theoretical ceiling');
  }
  if (summary.wave > Math.max(1, safeDur / 60) * MAX_WAVE_PER_MIN + 6) {
    reasons.push('Wave progression exceeds ceiling');
  }
  if (summary.score < 0 || summary.coins.total < 0 || summary.time < 0) {
    reasons.push('Negative values detected');
  }
  if (checkpoints.length > 0) {
    const last = checkpoints[checkpoints.length - 1].snapshot;
    if (summary.score + 100 < last.score) {
      reasons.push('Final score regressed below last checkpoint');
    }
  }
  return reasons;
}

export async function finalizeRun(
  runId: string,
  nonce: string,
  summary: RunSummary & { codexDiscovered?: string[] },
): Promise<{ result: FinalizeRunResponse; player: CloudPlayerDoc }> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<
      { runId: string; nonce: string; summary: RunSummary & { codexDiscovered?: string[] } },
      { result: FinalizeRunResponse; player: CloudPlayerDoc }
    >(functions, 'finalizeRun')({ runId, nonce, summary });
    hydrateSaveFromCloud(res.data.player);
    return res.data;
  }

  const uid = requireUid();
  try {
    const txOut = await runTransaction(db, async (tx) => {
      const runRef = doc(db, 'runs', runId);
      const playerRef = doc(db, 'players', uid);
      const publicRef = doc(db, 'public_profiles', uid);
      const lbRef = doc(db, 'leaderboard', uid);

      const [rSnap, pSnap, lbSnap] = await Promise.all([
        tx.get(runRef),
        tx.get(playerRef),
        tx.get(lbRef),
      ]);
      if (!rSnap.exists()) throw Object.assign(new Error('Sesi misi tidak ditemukan.'), { code: 'not-found' });
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });

      const run = rSnap.data() as {
        uid: string;
        status: string;
        nonce: string;
        serverStartedAt: number;
        checkpoints: Array<{ seq: number; snapshot: RunCheckpointSnapshot }>;
      };
      const player = pSnap.data() as CloudPlayerDoc;

      if (run.uid !== uid || run.nonce !== nonce) {
        throw Object.assign(new Error('Token sesi tidak valid.'), { code: 'failed-precondition' });
      }
      if (run.status !== 'active') {
        return {
          result: {
            success: run.status === 'finalized',
            flagged: run.status === 'flagged',
            balance: player.coins,
            achievements: [],
            contractsCompleted: [],
            globalRank: null,
            inTop10: false,
          },
          player,
          newHighScore: player.highScore,
        };
      }

      const now = Date.now();
      const reasons = validateRunAntiCheat(summary, run.serverStartedAt, now, run.checkpoints ?? []);

      if (reasons.length > 0) {
        tx.update(runRef, { status: 'flagged', serverFinalizedAt: now });
        tx.set(doc(db, 'suspicious_runs', runId), {
          runId,
          uid,
          reviewStatus: 'pending',
          reasons: reasons.slice(0, 20),
          serverDuration: Math.max(0, Math.round((now - run.serverStartedAt) / 1000)),
          flaggedAt: now,
        });
        return {
          result: {
            success: false,
            flagged: true,
            balance: player.coins,
            achievements: [],
            contractsCompleted: [],
            globalRank: null,
            inTop10: false,
          },
          player,
          newHighScore: player.highScore,
        };
      }

      // Apply validated rewards and stats
      const tempSave = buildTempSave(player);
      const earnedCoins = Math.max(0, Math.floor(summary.coins?.total || 0));
      const kills = Math.max(0, Math.floor((summary.kills || 0) + (summary.enemies || 0)));
      const cleanScore = Math.max(0, Math.floor(summary.score || 0));
      const cleanSector = Math.min(4, Math.max(1, Math.floor(summary.sector || 1)));
      const cleanWave = Math.max(1, Math.floor(summary.wave || 1));
      const cleanTime = Math.max(0, Math.floor(summary.time || 0));
      const cleanBossKills = Math.max(0, Math.floor(summary.bossKills || 0));

      const stats: LifetimeStats = {
        ...tempSave.stats,
        bossVariantKills: { ...tempSave.stats.bossVariantKills },
        bossTierKills: Object.fromEntries(
          Object.entries(tempSave.stats.bossTierKills).map(([k, v]) => [k, [...v]]),
        ),
        runRecords: { ...tempSave.stats.runRecords },
      };

      stats.totalRuns += 1;
      stats.totalKills += kills;
      stats.totalCoins += earnedCoins;
      stats.bossesKilled += cleanBossKills;
      stats.maxCombo = Math.max(stats.maxCombo, Math.max(1, Math.floor(summary.maxCombo || 1)));
      stats.bestTime = Math.max(stats.bestTime, cleanTime);
      stats.nearMisses += Math.max(0, Math.floor(summary.nearMisses || 0));
      stats.eventsSurvived += Math.max(0, Math.floor(summary.eventsSurvived || 0));

      const bVariants = Array.isArray(summary.bossVariantsKilled) ? summary.bossVariantsKilled : [];
      const bTiers = Array.isArray(summary.bossTiersKilled) ? summary.bossTiersKilled : [];
      for (const v of bVariants) stats.bossVariantKills[v] = (stats.bossVariantKills[v] ?? 0) + 1;
      for (const [id, tiers] of Object.entries(tierKillsOfRun({ bossVariantsKilled: bVariants, bossTiersKilled: bTiers }))) {
        const dst = (stats.bossTierKills[id] ??= []);
        tiers.forEach((n, t) => { if (n > 0) dst[t] = (dst[t] ?? 0) + n; });
      }
      for (const t of bTiers) stats.maxBossTier = Math.max(stats.maxBossTier, Math.floor(t || 0));

      const bestRec = (k: RunRecordKey, v: number) => {
        const n = Math.floor(v || 0);
        if (n > (stats.runRecords[k] ?? 0)) stats.runRecords[k] = n;
      };
      bestRec('kills', kills);
      bestRec('nearMisses', summary.nearMisses);
      bestRec('noHitTime', summary.noHitTime);
      bestRec('nearStreak', summary.nearMissStreak);
      bestRec('flawlessBoss', summary.bossFlawless);
      bestRec('skills', summary.skillsUsed);
      bestRec('magmaChain', summary.magmaChainMax);
      bestRec('maxedPerm', summary.maxedPerm);
      bestRec('wave', cleanWave);
      if (summary.shipId === 'viper') bestRec('viperCombo', summary.maxCombo);
      if (summary.shipId === 'titan') bestRec('titanBoss', cleanBossKills);
      if (summary.shipId === 'solaris') bestRec('solarisBurn', summary.burnKills);
      if (summary.shipId === 'phantom') bestRec('phantomGhost', summary.ghostKills);
      if (summary.shipId === 'volt') bestRec('voltRecharge', summary.rechargeProcs);

      const mergedCodex = [...new Set([...tempSave.scannedObstacles, ...(summary.codexDiscovered ?? [])])].slice(0, 50);

      tempSave.stats = stats;
      tempSave.scannedObstacles = mergedCodex;
      tempSave.coins += earnedCoins;
      if (cleanScore > tempSave.highScore) tempSave.highScore = cleanScore;
      if (cleanSector > tempSave.bestSector) tempSave.bestSector = cleanSector;

      const runStatsForEval: RunStats = {
        ...summary,
        liveAchCoins: 0,
      };
      const openBefore = new Set(tempSave.contracts.filter((c) => !c.done).map((c) => c.uid));
      applyRunToContracts(tempSave, runStatsForEval);
      const completedContractUids = tempSave.contracts
        .filter((c) => c.done && openBefore.has(c.uid))
        .map((c) => c.uid);

      const newlyUnlocked = evaluateAchievements({ run: runStatsForEval, save: tempSave }, tempSave.achievements);
      const newAchIds = newlyUnlocked.map((a) => a.id);
      tempSave.achievements = [...new Set([...tempSave.achievements, ...newAchIds])].slice(0, 50);

      const isHighScore = cleanScore > (player.highScore || 0);
      const shipRunCounts = { ...(player.shipRunCounts ?? {}) } as Record<ShipId, number>;
      const shipBestScores = { ...(player.shipBestScores ?? {}) } as Record<ShipId, number>;
      shipRunCounts[summary.shipId] = (shipRunCounts[summary.shipId] ?? 0) + 1;
      if (cleanScore > (shipBestScores[summary.shipId] ?? 0)) {
        shipBestScores[summary.shipId] = cleanScore;
      }

      const nextPlayer: CloudPlayerDoc = {
        ...player,
        coins: tempSave.coins,
        highScore: Math.max(player.highScore || 0, cleanScore),
        bestSector: Math.max(player.bestSector || 1, cleanSector),
        bestWave: Math.max(player.bestWave || 0, cleanWave),
        bestTimeSec: Math.max(player.bestTimeSec || 0, cleanTime),
        bestRunShipId: isHighScore ? summary.shipId : (player.bestRunShipId || summary.shipId),
        totalRuns: stats.totalRuns,
        totalBossesDefeated: stats.bossesKilled,
        totalCoinsEarned: Math.max(player.totalCoinsEarned || 0, stats.totalCoins),
        shipRunCounts,
        shipBestScores,
        achievements: tempSave.achievements,
        claimedAchievements: tempSave.claimedAchievements,
        contracts: tempSave.contracts,
        codexDiscovered: mergedCodex,
        stats,
        updatedAt: now,
      };

      tx.update(runRef, { status: 'finalized', serverFinalizedAt: now });
      tx.set(playerRef, nextPlayer);
      tx.set(publicRef, buildPublicProfile(nextPlayer));

      if (cleanScore > 0 && (!lbSnap.exists() || cleanScore > ((lbSnap.data() as LeaderboardEntry).score || 0))) {
        const entry: LeaderboardEntry = {
          uid,
          displayName: nextPlayer.displayName,
          accountType: nextPlayer.accountType,
          avatarId: nextPlayer.avatarId,
          score: cleanScore,
          shipId: summary.shipId,
          sector: cleanSector,
          wave: cleanWave,
          timeSec: cleanTime,
          bossesDefeated: cleanBossKills,
          updatedAt: now,
        };
        tx.set(lbRef, entry);
      }

      return {
        result: {
          success: true,
          flagged: false,
          balance: nextPlayer.coins,
          achievements: newAchIds,
          contractsCompleted: completedContractUids,
          globalRank: null,
          inTop10: false,
        },
        player: nextPlayer,
        newHighScore: nextPlayer.highScore,
      };
    });

    const rank = txOut.result.flagged ? null : await getGlobalRank(txOut.newHighScore);
    const finalResult: FinalizeRunResponse = {
      ...txOut.result,
      globalRank: rank,
      inTop10: rank !== null && rank <= 10,
    };
    hydrateSaveFromCloud(txOut.player);
    return { result: finalResult, player: txOut.player };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `runs/${runId}`);
  }
}

// ── Economy & Progression Operations ────────────────────────────────────────

export async function purchaseShip(shipId: ShipId): Promise<CloudPlayerDoc> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ shipId: ShipId }, { player: CloudPlayerDoc }>(
      functions,
      'purchaseShip',
    )({ shipId });
    hydrateSaveFromCloud(res.data.player);
    return res.data.player;
  }

  const uid = requireUid();
  const ship = SHIPS.find((s) => s.id === shipId);
  if (!ship) throw Object.assign(new Error('Pesawat tidak ditemukan.'), { code: 'not-found' });

  try {
    const updated = await runTransaction(db, async (tx) => {
      const playerRef = doc(db, 'players', uid);
      const publicRef = doc(db, 'public_profiles', uid);
      const pSnap = await tx.get(playerRef);
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });

      const current = pSnap.data() as CloudPlayerDoc;
      if (current.unlockedShips.includes(shipId)) return current;
      if (current.coins < ship.price) {
        throw Object.assign(new Error(`Koin tidak cukup untuk membeli ${ship.name}.`), { code: 'failed-precondition' });
      }

      const unlockedShips = [...new Set<ShipId>([...current.unlockedShips, shipId])];
      const temp = buildTempSave({ ...current, unlockedShips });
      const newAchs = evaluateAchievements({ run: null, save: temp }, temp.achievements).map((a) => a.id);

      const next: CloudPlayerDoc = {
        ...current,
        coins: current.coins - ship.price,
        unlockedShips,
        selectedShipId: shipId,
        achievements: [...new Set([...current.achievements, ...newAchs])].slice(0, 50),
        updatedAt: Date.now(),
      };
      tx.set(playerRef, next);
      tx.set(publicRef, buildPublicProfile(next));
      return next;
    });
    hydrateSaveFromCloud(updated);
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function saveShipColors(shipId: ShipId, colors: ShipColorsTuple): Promise<CloudPlayerDoc> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ shipId: ShipId; colors: ShipColorsTuple }, { player: CloudPlayerDoc }>(
      functions,
      'saveShipColors',
    )({ shipId, colors });
    hydrateSaveFromCloud(res.data.player);
    return res.data.player;
  }

  const uid = requireUid();
  if (!isValidShipId(shipId) || colors.length !== 3 || !colors.every(isHexColor)) {
    throw Object.assign(new Error('Warna pesawat tidak valid.'), { code: 'invalid-argument' });
  }
  const cleanColors: ShipColorsTuple = [colors[0].toLowerCase(), colors[1].toLowerCase(), colors[2].toLowerCase()];

  try {
    const updated = await runTransaction(db, async (tx) => {
      const playerRef = doc(db, 'players', uid);
      const publicRef = doc(db, 'public_profiles', uid);
      const pSnap = await tx.get(playerRef);
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });

      const current = pSnap.data() as CloudPlayerDoc;
      if (!current.unlockedShips.includes(shipId)) {
        throw Object.assign(new Error('Pesawat belum dimiliki.'), { code: 'failed-precondition' });
      }
      const next: CloudPlayerDoc = {
        ...current,
        shipColors: { ...sanitizeColors(current.shipColors), [shipId]: cleanColors },
        updatedAt: Date.now(),
      };
      tx.set(playerRef, next);
      tx.set(publicRef, buildPublicProfile(next));
      return next;
    });
    hydrateSaveFromCloud(updated);
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function selectShip(shipId: ShipId): Promise<CloudPlayerDoc> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ shipId: ShipId }, { player: CloudPlayerDoc }>(
      functions,
      'selectShip',
    )({ shipId });
    hydrateSaveFromCloud(res.data.player);
    return res.data.player;
  }

  const uid = requireUid();
  if (!isValidShipId(shipId)) throw Object.assign(new Error('Pesawat tidak valid.'), { code: 'invalid-argument' });

  try {
    const updated = await runTransaction(db, async (tx) => {
      const playerRef = doc(db, 'players', uid);
      const publicRef = doc(db, 'public_profiles', uid);
      const pSnap = await tx.get(playerRef);
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });
      const current = pSnap.data() as CloudPlayerDoc;
      if (!current.unlockedShips.includes(shipId)) {
        throw Object.assign(new Error('Pesawat belum dimiliki.'), { code: 'failed-precondition' });
      }
      const next: CloudPlayerDoc = { ...current, selectedShipId: shipId, updatedAt: Date.now() };
      tx.set(playerRef, next);
      tx.set(publicRef, buildPublicProfile(next));
      return next;
    });
    hydrateSaveFromCloud(updated);
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function claimAchievement(
  achievementId: string,
): Promise<{ reward: number; player: CloudPlayerDoc }> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ achievementId: string }, { reward: number; player: CloudPlayerDoc }>(
      functions,
      'claimAchievement',
    )({ achievementId });
    hydrateSaveFromCloud(res.data.player);
    return res.data;
  }

  const uid = requireUid();
  const def = ACHIEVEMENTS.find((a) => a.id === achievementId);
  if (!def) throw Object.assign(new Error('Achievement tidak ditemukan.'), { code: 'not-found' });

  try {
    const out = await runTransaction(db, async (tx) => {
      const playerRef = doc(db, 'players', uid);
      const publicRef = doc(db, 'public_profiles', uid);
      const pSnap = await tx.get(playerRef);
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });

      const current = pSnap.data() as CloudPlayerDoc;
      const unlocked = Array.isArray(current.achievements) ? current.achievements : [];
      const claimed = Array.isArray(current.claimedAchievements) ? current.claimedAchievements : [];
      if (!unlocked.includes(achievementId) || claimed.includes(achievementId)) {
        return { reward: 0, player: current };
      }

      const nextStats: LifetimeStats = {
        ...sanitizeStats(current.stats),
        totalCoins: (current.stats?.totalCoins ?? current.totalCoinsEarned ?? 0) + def.reward,
      };
      const next: CloudPlayerDoc = {
        ...current,
        coins: current.coins + def.reward,
        totalCoinsEarned: (current.totalCoinsEarned ?? 0) + def.reward,
        claimedAchievements: [...claimed, achievementId],
        stats: nextStats,
        updatedAt: Date.now(),
      };
      tx.set(playerRef, next);
      tx.set(publicRef, buildPublicProfile(next));
      return { reward: def.reward, player: next };
    });
    hydrateSaveFromCloud(out.player);
    return out;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function claimContract(
  contractUid: string,
): Promise<{ reward: number; title: string; player: CloudPlayerDoc }> {
  if (USE_CLOUD_FUNCTIONS) {
    const res = await httpsCallable<{ contractUid: string }, { reward: number; title: string; player: CloudPlayerDoc }>(
      functions,
      'claimContract',
    )({ contractUid });
    hydrateSaveFromCloud(res.data.player);
    return res.data;
  }

  const uid = requireUid();
  try {
    const out = await runTransaction(db, async (tx) => {
      const playerRef = doc(db, 'players', uid);
      const publicRef = doc(db, 'public_profiles', uid);
      const pSnap = await tx.get(playerRef);
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });

      const current = pSnap.data() as CloudPlayerDoc;
      const temp = buildTempSave(current);
      const target = temp.contracts.find((c) => c.uid === contractUid);
      if (!target || !target.done) {
        throw Object.assign(new Error('Kontrak belum selesai atau sudah diklaim.'), { code: 'failed-precondition' });
      }

      const reward = target.reward;
      const title = target.title;
      temp.coins += reward;
      temp.stats.totalCoins += reward;
      temp.stats.contractsDone += 1;
      temp.contracts = temp.contracts.filter((c) => c.uid !== contractUid);
      ensureContracts(temp);

      const next: CloudPlayerDoc = {
        ...current,
        coins: temp.coins,
        totalCoinsEarned: (current.totalCoinsEarned ?? 0) + reward,
        contracts: temp.contracts,
        stats: temp.stats,
        updatedAt: Date.now(),
      };
      tx.set(playerRef, next);
      tx.set(publicRef, buildPublicProfile(next));
      return { reward, title, player: next };
    });
    hydrateSaveFromCloud(out.player);
    return out;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${uid}`);
  }
}

export async function resetCodex(): Promise<CloudPlayerDoc> {
  codexResetDepth += 1;
  codexResetEpoch += 1;
  try {
    if (USE_CLOUD_FUNCTIONS) {
      const res = await httpsCallable<void, { player: CloudPlayerDoc }>(functions, 'resetCodex')();
      hydrateSaveFromCloud(res.data.player);
      return res.data.player;
    }

    if (codexScansInFlight.size > 0) {
      await Promise.allSettled([...codexScansInFlight]);
    }

    const uid = requireUid();
    const updated = await runTransaction(db, async (tx) => {
      const playerRef = doc(db, 'players', uid);
      const publicRef = doc(db, 'public_profiles', uid);
      const pSnap = await tx.get(playerRef);
      if (!pSnap.exists()) throw Object.assign(new Error('Profil pilot tidak ditemukan.'), { code: 'not-found' });
      const current = pSnap.data() as CloudPlayerDoc;
      const next: CloudPlayerDoc = { ...current, codexDiscovered: [], updatedAt: Date.now() };
      tx.set(playerRef, next);
      tx.set(publicRef, buildPublicProfile(next));
      return next;
    });
    hydrateSaveFromCloud(updated);
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `players/${auth.currentUser?.uid ?? 'unknown'}`);
  } finally {
    codexResetDepth -= 1;
  }
}

export async function deleteAccountData(): Promise<void> {
  if (USE_CLOUD_FUNCTIONS) {
    await httpsCallable<void, void>(functions, 'deleteAccountData')();
    return;
  }

  const uid = requireUid();
  try {
    const playerSnap = await getDoc(doc(db, 'players', uid));
    const displayNameLower = playerSnap.exists()
      ? ((playerSnap.data() as CloudPlayerDoc).displayNameLower ?? null)
      : null;

    let ownedUsernameKey: string | null = null;
    if (displayNameLower) {
      const usernameSnap = await getDoc(doc(db, 'usernames', displayNameLower));
      if (usernameSnap.exists() && usernameSnap.data()?.uid === uid) {
        ownedUsernameKey = displayNameLower;
      }
    }

    const batch = writeBatch(db);
    if (ownedUsernameKey) {
      batch.delete(doc(db, 'usernames', ownedUsernameKey));
    }
    batch.delete(doc(db, 'leaderboard', uid));
    batch.delete(doc(db, 'public_profiles', uid));
    batch.delete(doc(db, 'players', uid));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `players/${uid}`);
  }
}
