/**
 * NOVA VANGUARD — Authentication Callable Functions (Tasks 4.2–4.6)
 */

import * as admin from 'firebase-admin';
import * as functions from 'firebase-functions';
import {HttpsError} from 'firebase-functions/v1/https';
import {
  generateGuestUsername,
  maskEmail,
  validateAuth,
  validateCallsign,
} from './auth';

const AVATAR_IDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'] as const;
type AvatarId = (typeof AVATAR_IDS)[number];

const RENAME_COOLDOWN_MS = 5000;

const DEFAULT_SHIP_COLORS: Record<string, [string, string, string]> = {
  vanguard: ['#1e6fb8', '#93c5fd', '#38bdf8'],
  viper: ['#111827', '#f59e0b', '#fb923c'],
  titan: ['#374151', '#d97706', '#fbbf24'],
  solaris: ['#b45309', '#fde68a', '#fbbf24'],
  frostbite: ['#0e7490', '#cffafe', '#22d3ee'],
  nova: ['#4c1d95', '#f0abfc', '#d946ef'],
  phantom: ['#09090b', '#7e22ce', '#a855f7'],
  volt: ['#064e3b', '#fde047', '#facc15'],
  astral: ['#1e1b4b', '#67e8f9', '#22d3ee'],
  omega: ['#0b3d91', '#cbd5e1', '#60a5fa'],
};

function isValidAvatar(avatarId: unknown): avatarId is AvatarId {
  return typeof avatarId === 'string' && AVATAR_IDS.includes(avatarId as AvatarId);
}

function buildInitialPlayerDoc(params: {
  uid: string;
  accountType: 'guest' | 'google';
  displayName: string;
  avatarId: AvatarId;
  emailMasked?: string;
  now: number;
}): Record<string, unknown> {
  return {
    uid: params.uid,
    accountType: params.accountType,
    displayName: params.displayName,
    displayNameLower: params.displayName.toLowerCase(),
    nameLocked: params.accountType === 'guest',
    avatarId: params.avatarId,
    ...(params.emailMasked ? {emailMasked: params.emailMasked} : {}),
    coins: 0,
    unlockedShips: ['vanguard'],
    selectedShipId: 'vanguard',
    shipColors: {...DEFAULT_SHIP_COLORS},
    highScore: 0,
    bestSector: 1,
    bestWave: 1,
    bestTimeSec: 0,
    bestRunShipId: 'vanguard',
    totalRuns: 0,
    totalBossesDefeated: 0,
    totalCoinsEarned: 0,
    shipRunCounts: {},
    shipBestScores: {},
    achievements: [],
    claimedAchievements: [],
    contracts: [],
    codexDiscovered: [],
    createdAt: params.now,
    updatedAt: params.now,
  };
}

function buildInitialPublicProfile(params: {
  uid: string;
  accountType: 'guest' | 'google';
  displayName: string;
  avatarId: AvatarId;
  now: number;
}): Record<string, unknown> {
  return {
    uid: params.uid,
    accountType: params.accountType,
    displayName: params.displayName,
    avatarId: params.avatarId,
    createdAt: params.now,
    highScore: 0,
    bestSector: 1,
    bestWave: 1,
    bestTimeSec: 0,
    totalRuns: 0,
    totalBossesDefeated: 0,
    totalCoinsEarned: 0,
    featuredShip: {
      shipId: 'vanguard',
      colors: DEFAULT_SHIP_COLORS.vanguard,
      runsCount: 0,
      usagePercent: 0,
      bestScore: 0,
    },
    counts: {
      shipsUnlocked: 1,
      codexDiscovered: 0,
      achievementsUnlocked: 0,
    },
  };
}

/** Task 4.2: initGuestProfile */
export const initGuestProfile = functions.https.onCall(async (_data, context) => {
  const uid = validateAuth(context);
  const db = admin.firestore();
  const playerRef = db.collection('players').doc(uid);

  const existing = await playerRef.get();
  if (existing.exists) {
    const d = existing.data()!;
    return {
      success: true,
      displayName: d.displayName as string,
      avatarId: d.avatarId as AvatarId,
    };
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    const displayName = generateGuestUsername();
    const displayNameLower = displayName.toLowerCase();
    const usernameRef = db.collection('usernames').doc(displayNameLower);
    const publicRef = db.collection('public_profiles').doc(uid);
    const now = Date.now();

    try {
      await db.runTransaction(async (tx) => {
        const [pSnap, uSnap] = await Promise.all([tx.get(playerRef), tx.get(usernameRef)]);
        if (pSnap.exists) return;
        if (uSnap.exists) throw new Error('USERNAME_COLLISION');

        tx.set(usernameRef, {uid, accountType: 'guest', createdAt: now});
        tx.set(
          playerRef,
          buildInitialPlayerDoc({uid, accountType: 'guest', displayName, avatarId: 'alpha', now})
        );
        tx.set(
          publicRef,
          buildInitialPublicProfile({uid, accountType: 'guest', displayName, avatarId: 'alpha', now})
        );
      });
      return {success: true, displayName, avatarId: 'alpha' as AvatarId};
    } catch (err) {
      if (err instanceof Error && err.message === 'USERNAME_COLLISION') continue;
      throw err;
    }
  }

  throw new HttpsError('resource-exhausted', 'Failed to allocate unique guest callsign');
});

/** Task 4.3: completeGoogleProfile */
export const completeGoogleProfile = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const signInProvider = context.auth?.token?.firebase?.sign_in_provider;
  if (signInProvider !== 'google.com') {
    throw new HttpsError('failed-precondition', 'Google sign-in provider required');
  }

  const callsign = typeof data?.callsign === 'string' ? data.callsign.trim() : '';
  validateCallsign(callsign);
  const avatarId: AvatarId = isValidAvatar(data?.avatarId) ? data.avatarId : 'alpha';
  const emailMasked = maskEmail(context.auth?.token?.email ?? '');

  const db = admin.firestore();
  const lower = callsign.toLowerCase();
  const usernameRef = db.collection('usernames').doc(lower);
  const playerRef = db.collection('players').doc(uid);
  const publicRef = db.collection('public_profiles').doc(uid);
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    const [pSnap, uSnap] = await Promise.all([tx.get(playerRef), tx.get(usernameRef)]);
    if (pSnap.exists) {
      throw new HttpsError('already-exists', 'Player profile already exists');
    }
    if (uSnap.exists) {
      throw new HttpsError('already-exists', 'Callsign is already taken');
    }

    tx.set(usernameRef, {uid, accountType: 'google', createdAt: now});
    tx.set(
      playerRef,
      buildInitialPlayerDoc({uid, accountType: 'google', displayName: callsign, avatarId, emailMasked, now})
    );
    tx.set(
      publicRef,
      buildInitialPublicProfile({uid, accountType: 'google', displayName: callsign, avatarId, now})
    );
  });

  return {success: true, uid};
});

/** Task 4.4: upgradeGuestToGoogle */
export const upgradeGuestToGoogle = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const userRecord = await admin.auth().getUser(uid);
  const hasGoogle = userRecord.providerData.some((p) => p.providerId === 'google.com');
  if (!hasGoogle) {
    throw new HttpsError('failed-precondition', 'Google provider must be linked first');
  }

  const callsign = typeof data?.callsign === 'string' ? data.callsign.trim() : '';
  validateCallsign(callsign);
  const lower = callsign.toLowerCase();
  const emailMasked = maskEmail(userRecord.email ?? '');

  const db = admin.firestore();
  const playerRef = db.collection('players').doc(uid);
  const publicRef = db.collection('public_profiles').doc(uid);
  const leaderboardRef = db.collection('leaderboard').doc(uid);
  const newUsernameRef = db.collection('usernames').doc(lower);
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    const pSnap = await tx.get(playerRef);
    if (!pSnap.exists) throw new HttpsError('not-found', 'Player profile not found');
    const player = pSnap.data()!;
    if (player.accountType !== 'guest') {
      throw new HttpsError('failed-precondition', 'Account is not a guest account');
    }

    const oldLower = String(player.displayNameLower || '').toLowerCase();
    const uSnap = await tx.get(newUsernameRef);
    if (uSnap.exists && uSnap.data()?.uid !== uid) {
      throw new HttpsError('already-exists', 'Callsign is already taken');
    }

    const lbSnap = await tx.get(leaderboardRef);
    const nextAvatar: AvatarId = isValidAvatar(data?.avatarId)
      ? data.avatarId
      : (player.avatarId as AvatarId) || 'alpha';

    if (oldLower && oldLower !== lower) {
      tx.delete(db.collection('usernames').doc(oldLower));
    }
    tx.set(newUsernameRef, {uid, accountType: 'google', createdAt: now});
    tx.update(playerRef, {
      accountType: 'google',
      nameLocked: false,
      displayName: callsign,
      displayNameLower: lower,
      avatarId: nextAvatar,
      emailMasked,
      updatedAt: now,
    });
    tx.update(publicRef, {
      accountType: 'google',
      displayName: callsign,
      avatarId: nextAvatar,
    });
    if (lbSnap.exists) {
      tx.update(leaderboardRef, {
        accountType: 'google',
        displayName: callsign,
        avatarId: nextAvatar,
      });
    }
  });

  return {success: true};
});

/** Task 4.5: renamePilot */
export const renamePilot = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const newCallsign = typeof data?.newCallsign === 'string' ? data.newCallsign.trim() : '';
  validateCallsign(newCallsign);
  const newLower = newCallsign.toLowerCase();

  const db = admin.firestore();
  const playerRef = db.collection('players').doc(uid);
  const publicRef = db.collection('public_profiles').doc(uid);
  const leaderboardRef = db.collection('leaderboard').doc(uid);
  const newUsernameRef = db.collection('usernames').doc(newLower);
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    const pSnap = await tx.get(playerRef);
    if (!pSnap.exists) throw new HttpsError('not-found', 'Player profile not found');
    const player = pSnap.data()!;
    if (player.accountType !== 'google' || player.nameLocked) {
      throw new HttpsError('permission-denied', 'Rename is only available for Google accounts');
    }

    const lastRenameAt = typeof player.lastRenameAt === 'number' ? player.lastRenameAt : 0;
    if (now - lastRenameAt < RENAME_COOLDOWN_MS) {
      throw new HttpsError('resource-exhausted', 'Please wait before renaming again');
    }

    const oldLower = String(player.displayNameLower || '').toLowerCase();
    const uSnap = await tx.get(newUsernameRef);
    if (uSnap.exists && uSnap.data()?.uid !== uid) {
      throw new HttpsError('already-exists', 'Callsign is already taken');
    }
    const lbSnap = await tx.get(leaderboardRef);

    if (oldLower && oldLower !== newLower) {
      tx.delete(db.collection('usernames').doc(oldLower));
    }
    tx.set(newUsernameRef, {uid, accountType: 'google', createdAt: now});
    tx.update(playerRef, {
      displayName: newCallsign,
      displayNameLower: newLower,
      lastRenameAt: now,
      updatedAt: now,
    });
    tx.update(publicRef, {displayName: newCallsign});
    if (lbSnap.exists) {
      tx.update(leaderboardRef, {displayName: newCallsign});
    }
  });

  return {success: true, displayName: newCallsign};
});

/** Task 4.6: updateAvatar */
export const updateAvatar = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const avatarId = data?.avatarId;
  if (!isValidAvatar(avatarId)) {
    throw new HttpsError('invalid-argument', 'Invalid avatarId');
  }

  const db = admin.firestore();
  const batch = db.batch();
  const playerRef = db.collection('players').doc(uid);
  const publicRef = db.collection('public_profiles').doc(uid);
  const lbRef = db.collection('leaderboard').doc(uid);

  const lbSnap = await lbRef.get();
  batch.update(playerRef, {avatarId, updatedAt: Date.now()});
  batch.update(publicRef, {avatarId});
  if (lbSnap.exists) batch.update(lbRef, {avatarId});
  await batch.commit();

  return {success: true};
});
