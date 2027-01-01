/**
 * NOVA VANGUARD — Economy & Data Callable Functions (Tasks 6.1–6.7)
 */

import * as admin from 'firebase-admin';
import * as functions from 'firebase-functions';
import {HttpsError} from 'firebase-functions/v1/https';
import {validateAuth} from './auth';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const SHIP_PRICES: Record<string, number> = {
  vanguard: 0,
  viper: 800,
  titan: 1600,
  solaris: 2800,
  frostbite: 4000,
  nova: 5500,
  phantom: 7500,
  volt: 9800,
  astral: 13000,
  omega: 18000,
};

const ACHIEVEMENT_REWARDS: Record<string, number> = {
  firstBlood: 100,
  meteor100: 150,
  survivor3: 250,
  combo10: 200,
  dodger25: 150,
  untouchable: 400,
  nearStreak: 300,
  flawlessBoss: 500,
  skillMaster: 300,
  magmaChain: 300,
  eventVeteran: 350,
  maxedOut: 400,
  collector3: 300,
  viperCombo: 350,
  titanBoss: 400,
  solarisBurn: 350,
  phantomGhost: 350,
  voltStatic: 350,
  wave10: 300,
  bossSlayer: 400,
  voidWalker: 500,
  bossMK2: 600,
  bossMK3: 1000,
  codexFull: 1500,
  fleet: 2500,
};

/** Task 6.1: purchaseShip */
export const purchaseShip = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const shipId = typeof data?.shipId === 'string' ? data.shipId : '';
  if (!(shipId in SHIP_PRICES)) {
    throw new HttpsError('invalid-argument', 'Unknown shipId');
  }
  const price = SHIP_PRICES[shipId];

  const db = admin.firestore();
  const playerRef = db.collection('players').doc(uid);
  const publicRef = db.collection('public_profiles').doc(uid);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(playerRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Player profile not found');
    const p = snap.data()!;
    const unlocked: string[] = Array.isArray(p.unlockedShips) ? [...p.unlockedShips] : ['vanguard'];
    if (unlocked.includes(shipId)) {
      throw new HttpsError('already-exists', 'Ship already unlocked');
    }
    const coins = Number(p.coins) || 0;
    if (coins < price) {
      throw new HttpsError('failed-precondition', 'Insufficient coins');
    }
    const newBalance = coins - price;
    unlocked.push(shipId);
    tx.update(playerRef, {
      coins: newBalance,
      unlockedShips: unlocked,
      selectedShipId: shipId,
      updatedAt: Date.now(),
    });
    tx.update(publicRef, {'counts.shipsUnlocked': unlocked.length});
    return {success: true, newBalance, unlockedShips: unlocked};
  });
});

/** Task 6.2: saveShipColors */
export const saveShipColors = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const shipId = typeof data?.shipId === 'string' ? data.shipId : '';
  const colors = data?.colors;
  if (
    !(shipId in SHIP_PRICES) ||
    !Array.isArray(colors) ||
    colors.length !== 3 ||
    !colors.every((c) => typeof c === 'string' && HEX_COLOR_RE.test(c))
  ) {
    throw new HttpsError('invalid-argument', 'Invalid shipId or hex colors');
  }

  const normalized = colors.map((c: string) => c.toLowerCase()) as [string, string, string];
  const db = admin.firestore();
  const playerRef = db.collection('players').doc(uid);
  const publicRef = db.collection('public_profiles').doc(uid);

  await db.runTransaction(async (tx) => {
    const [pSnap, pubSnap] = await Promise.all([tx.get(playerRef), tx.get(publicRef)]);
    if (!pSnap.exists) throw new HttpsError('not-found', 'Player profile not found');
    const unlocked: string[] = pSnap.data()!.unlockedShips ?? [];
    if (!unlocked.includes(shipId)) {
      throw new HttpsError('failed-precondition', 'Ship is not unlocked');
    }
    tx.update(playerRef, {
      [`shipColors.${shipId}`]: normalized,
      updatedAt: Date.now(),
    });
    if (pubSnap.exists && pubSnap.data()?.featuredShip?.shipId === shipId) {
      tx.update(publicRef, {'featuredShip.colors': normalized});
    }
  });

  return {success: true};
});

/** Task 6.3: selectShip */
export const selectShip = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const shipId = typeof data?.shipId === 'string' ? data.shipId : '';
  const db = admin.firestore();
  const playerRef = db.collection('players').doc(uid);

  const snap = await playerRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Player profile not found');
  const unlocked: string[] = snap.data()!.unlockedShips ?? [];
  if (!unlocked.includes(shipId)) {
    throw new HttpsError('failed-precondition', 'Ship is not unlocked');
  }

  await playerRef.update({selectedShipId: shipId, updatedAt: Date.now()});
  return {success: true};
});

/** Task 6.4: claimAchievement */
export const claimAchievement = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const achievementId = typeof data?.achievementId === 'string' ? data.achievementId : '';
  if (!(achievementId in ACHIEVEMENT_REWARDS)) {
    throw new HttpsError('invalid-argument', 'Unknown achievementId');
  }
  const reward = ACHIEVEMENT_REWARDS[achievementId];

  const db = admin.firestore();
  const playerRef = db.collection('players').doc(uid);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(playerRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Player profile not found');
    const p = snap.data()!;
    const unlocked: string[] = Array.isArray(p.achievements) ? p.achievements : [];
    const claimed: string[] = Array.isArray(p.claimedAchievements) ? [...p.claimedAchievements] : [];
    if (!unlocked.includes(achievementId)) {
      throw new HttpsError('failed-precondition', 'Achievement not unlocked');
    }
    if (claimed.includes(achievementId)) {
      throw new HttpsError('already-exists', 'Achievement already claimed');
    }
    claimed.push(achievementId);
    const newBalance = (Number(p.coins) || 0) + reward;
    tx.update(playerRef, {
      coins: newBalance,
      totalCoinsEarned: (Number(p.totalCoinsEarned) || 0) + reward,
      claimedAchievements: claimed,
      updatedAt: Date.now(),
    });
    return {success: true, reward, newBalance};
  });
});

/** Task 6.5: claimContract */
export const claimContract = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const contractUid = typeof data?.contractUid === 'string' ? data.contractUid : '';
  if (!contractUid) throw new HttpsError('invalid-argument', 'contractUid is required');

  const db = admin.firestore();
  const playerRef = db.collection('players').doc(uid);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(playerRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Player profile not found');
    const p = snap.data()!;
    const contracts: Array<Record<string, unknown>> = Array.isArray(p.contracts) ? [...p.contracts] : [];
    const idx = contracts.findIndex((c) => c.uid === contractUid);
    if (idx === -1) throw new HttpsError('not-found', 'Contract not found');
    const target = contracts[idx];
    if (!target.done || Number(target.progress) < Number(target.target)) {
      throw new HttpsError('failed-precondition', 'Contract is not completed');
    }
    const reward = Math.max(0, Math.floor(Number(target.reward) || 0));
    const newBalance = (Number(p.coins) || 0) + reward;
    contracts.splice(idx, 1);

    tx.update(playerRef, {
      coins: newBalance,
      totalCoinsEarned: (Number(p.totalCoinsEarned) || 0) + reward,
      contracts,
      updatedAt: Date.now(),
    });
    return {success: true, reward, balance: newBalance, contracts};
  });
});

/** Task 6.6: resetCodex */
export const resetCodex = functions.https.onCall(async (_data, context) => {
  const uid = validateAuth(context);
  const db = admin.firestore();
  const batch = db.batch();
  batch.update(db.collection('players').doc(uid), {codexDiscovered: [], updatedAt: Date.now()});
  batch.update(db.collection('public_profiles').doc(uid), {'counts.codexDiscovered': 0});
  await batch.commit();
  return {success: true};
});

/** Task 6.7: deleteAccountData */
export const deleteAccountData = functions.https.onCall(async (_data, context) => {
  const uid = validateAuth(context);
  const db = admin.firestore();
  const playerRef = db.collection('players').doc(uid);
  const publicRef = db.collection('public_profiles').doc(uid);
  const lbRef = db.collection('leaderboard').doc(uid);
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    const [pSnap, lbSnap] = await Promise.all([tx.get(playerRef), tx.get(lbRef)]);
    if (!pSnap.exists) throw new HttpsError('not-found', 'Player profile not found');
    const p = pSnap.data()!;
    tx.update(playerRef, {
      coins: 0,
      unlockedShips: ['vanguard'],
      selectedShipId: 'vanguard',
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
      updatedAt: now,
    });
    tx.update(publicRef, {
      highScore: 0,
      bestSector: 1,
      bestWave: 1,
      bestTimeSec: 0,
      totalRuns: 0,
      totalBossesDefeated: 0,
      totalCoinsEarned: 0,
      featuredShip: {
        shipId: 'vanguard',
        colors: (p.shipColors && p.shipColors.vanguard) || ['#1e6fb8', '#93c5fd', '#38bdf8'],
        runsCount: 0,
        usagePercent: 0,
        bestScore: 0,
      },
      counts: {shipsUnlocked: 1, codexDiscovered: 0, achievementsUnlocked: 0},
    });
    if (lbSnap.exists) tx.delete(lbRef);
  });

  return {success: true};
});
