/**
 * NOVA VANGUARD — Run Session Callable Functions (Tasks 5.1–5.4)
 */

import * as crypto from 'crypto';
import * as admin from 'firebase-admin';
import * as functions from 'firebase-functions';
import {HttpsError} from 'firebase-functions/v1/https';
import {checkRateLimit, validateAuth} from './auth';
import {REVIVE_COST} from './balance';
import {validateRunSubmission, type RunSubmission} from './validators';

const MAX_CHECKPOINTS = 60;

/** Task 5.1: startRun */
export const startRun = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  await checkRateLimit(uid, 'startRunTimestamps', 20, 60);

  const shipId = typeof data?.shipId === 'string' ? data.shipId : '';
  const gameVersion = typeof data?.gameVersion === 'string' ? data.gameVersion.slice(0, 32) : '1.0.0';
  if (!shipId) throw new HttpsError('invalid-argument', 'shipId is required');

  const db = admin.firestore();
  const playerSnap = await db.collection('players').doc(uid).get();
  if (!playerSnap.exists) throw new HttpsError('not-found', 'Player profile not found');

  const unlockedShips: string[] = playerSnap.data()?.unlockedShips ?? [];
  if (!unlockedShips.includes(shipId)) {
    throw new HttpsError('failed-precondition', 'Ship is not unlocked');
  }

  // Close any stale active run for this uid
  const activeRuns = await db
    .collection('runs')
    .where('uid', '==', uid)
    .where('status', '==', 'active')
    .limit(5)
    .get();
  const batch = db.batch();
  for (const doc of activeRuns.docs) {
    batch.update(doc.ref, {status: 'abandoned', serverFinalizedAt: Date.now()});
  }

  const runRef = db.collection('runs').doc();
  const nonce = crypto.randomBytes(16).toString('hex'); // 32-char hex nonce
  const serverStartedAt = Date.now();

  batch.set(runRef, {
    status: 'active',
    uid,
    shipId,
    gameVersion,
    nonce,
    serverStartedAt,
    reviveUsed: false,
    checkpoints: [],
  });
  await batch.commit();

  return {runId: runRef.id, nonce, serverStartedAt};
});

/** Task 5.2: submitRunCheckpoint */
export const submitRunCheckpoint = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const runId = typeof data?.runId === 'string' ? data.runId : '';
  const nonce = typeof data?.nonce === 'string' ? data.nonce : '';
  const seq = typeof data?.seq === 'number' ? Math.floor(data.seq) : -1;
  const snapshot = data?.snapshot;

  if (!runId || !nonce || seq < 1 || !snapshot || typeof snapshot !== 'object') {
    throw new HttpsError('invalid-argument', 'Invalid checkpoint payload');
  }

  const db = admin.firestore();
  const runRef = db.collection('runs').doc(runId);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(runRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Run session not found');
    const run = snap.data()!;
    if (run.uid !== uid || run.nonce !== nonce) {
      throw new HttpsError('permission-denied', 'Invalid run token');
    }
    if (run.status !== 'active') {
      throw new HttpsError('failed-precondition', 'Run is no longer active');
    }

    const cps: Array<{seq: number; timestamp: number; snapshot: Record<string, number>}> =
      Array.isArray(run.checkpoints) ? [...run.checkpoints] : [];
    const lastSeq = cps.length > 0 ? cps[cps.length - 1].seq : 0;
    if (seq <= lastSeq) {
      throw new HttpsError('invalid-argument', 'Checkpoint sequence must increase');
    }
    if (cps.length >= MAX_CHECKPOINTS) return;

    cps.push({
      seq,
      timestamp: Date.now(),
      snapshot: {
        score: Number(snapshot.score) || 0,
        kills: Number(snapshot.kills) || 0,
        wave: Number(snapshot.wave) || 1,
        sector: Number(snapshot.sector) || 1,
        coins: Number(snapshot.coins) || 0,
        timeSec: Number(snapshot.timeSec) || 0,
      },
    });

    tx.update(runRef, {checkpoints: cps});
  });

  return {success: true};
});

/** Task 5.3: reviveRun */
export const reviveRun = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  const runId = typeof data?.runId === 'string' ? data.runId : '';
  const nonce = typeof data?.nonce === 'string' ? data.nonce : '';
  if (!runId || !nonce) throw new HttpsError('invalid-argument', 'runId and nonce required');

  const db = admin.firestore();
  const runRef = db.collection('runs').doc(runId);
  const playerRef = db.collection('players').doc(uid);

  const newBalance = await db.runTransaction(async (tx) => {
    const [rSnap, pSnap] = await Promise.all([tx.get(runRef), tx.get(playerRef)]);
    if (!rSnap.exists) throw new HttpsError('not-found', 'Run session not found');
    if (!pSnap.exists) throw new HttpsError('not-found', 'Player profile not found');

    const run = rSnap.data()!;
    if (run.uid !== uid || run.nonce !== nonce) {
      throw new HttpsError('permission-denied', 'Invalid run token');
    }
    if (run.status !== 'active') {
      throw new HttpsError('failed-precondition', 'Run is not active');
    }
    if (run.reviveUsed) {
      throw new HttpsError('failed-precondition', 'Revive already used for this run');
    }

    const coins = Number(pSnap.data()!.coins) || 0;
    if (coins < REVIVE_COST) {
      throw new HttpsError('failed-precondition', 'Insufficient coins for revive');
    }

    const nextBalance = coins - REVIVE_COST;
    tx.update(playerRef, {coins: nextBalance, updatedAt: Date.now()});
    tx.update(runRef, {reviveUsed: true});
    return nextBalance;
  });

  return {success: true, newBalance};
});

/** Task 5.4: finalizeRun */
export const finalizeRun = functions.https.onCall(async (data, context) => {
  const uid = validateAuth(context);
  await checkRateLimit(uid, 'finalizeRunTimestamps', 25, 60);

  const runId = typeof data?.runId === 'string' ? data.runId : '';
  const nonce = typeof data?.nonce === 'string' ? data.nonce : '';
  const summary = data?.summary;
  if (!runId || !nonce || !summary || typeof summary !== 'object') {
    throw new HttpsError('invalid-argument', 'Invalid finalizeRun payload');
  }

  const db = admin.firestore();
  const runRef = db.collection('runs').doc(runId);
  const playerRef = db.collection('players').doc(uid);
  const publicRef = db.collection('public_profiles').doc(uid);
  const leaderboardRef = db.collection('leaderboard').doc(uid);
  const now = Date.now();

  const runSnap = await runRef.get();
  if (!runSnap.exists) throw new HttpsError('not-found', 'Run session not found');
  const run = runSnap.data()!;
  if (run.uid !== uid || run.nonce !== nonce) {
    throw new HttpsError('permission-denied', 'Invalid run token');
  }
  if (run.status !== 'active') {
    throw new HttpsError('failed-precondition', 'Run has already been finalized');
  }

  const serverDuration = Math.max(0, (now - Number(run.serverStartedAt || now)) / 1000);
  const checkpoints = Array.isArray(run.checkpoints) ? run.checkpoints : [];
  const totalKills = (Number(summary.kills) || 0) + (Number(summary.enemies) || 0);
  const coinsTotal = Number(summary.coins?.total) || 0;

  const submission: RunSubmission = {
    score: Number(summary.score),
    timeSec: Number(summary.timeSec ?? summary.time),
    serverDuration,
    sector: Number(summary.sector),
    wave: Number(summary.wave),
    kills: totalKills,
    bossKills: Number(summary.bossKills),
    coinsEarned: coinsTotal,
    coinsSpent: Number(summary.reviveSpent) || 0,
    buffs: {permanent: {}, temporary: {}},
    breakdown: {
      crystalKills: Number(summary.crystalKills) || 0,
      revives: Number(summary.revives) || 0,
      checkpoints: checkpoints.map((c: {snapshot?: {timeSec?: number}}) => Number(c.snapshot?.timeSec) || 0),
    },
  };

  const validation = validateRunSubmission(submission);
  if (!validation.valid) {
    const batch = db.batch();
    batch.update(runRef, {status: 'flagged', serverFinalizedAt: now});
    batch.set(db.collection('suspicious_runs').doc(runId), {
      runId,
      uid,
      reviewStatus: 'pending',
      reasons: validation.reasons,
      claimedSummary: summary,
      checkpoints,
      serverDuration,
      flaggedAt: now,
    });
    await batch.commit();

    return {
      success: true,
      flagged: true,
      balance: 0,
      achievements: [],
      contractsCompleted: [],
      globalRank: null,
      inTop10: false,
    };
  }

  const result = await db.runTransaction(async (tx) => {
    const [pSnap, lbSnap] = await Promise.all([tx.get(playerRef), tx.get(leaderboardRef)]);
    if (!pSnap.exists) throw new HttpsError('not-found', 'Player profile not found');
    const p = pSnap.data()!;

    const score = Math.floor(submission.score);
    const wave = Math.floor(submission.wave);
    const sector = Math.min(4, Math.max(1, Math.floor(submission.sector)));
    const timeSec = Math.floor(submission.timeSec);
    const bossKills = Math.floor(submission.bossKills);
    const nextCoins = (Number(p.coins) || 0) + Math.max(0, Math.floor(coinsTotal));
    const shipId = String(summary.shipId || p.selectedShipId || 'vanguard');

    const shipRunCounts: Record<string, number> = {...(p.shipRunCounts || {})};
    shipRunCounts[shipId] = (shipRunCounts[shipId] || 0) + 1;
    const shipBestScores: Record<string, number> = {...(p.shipBestScores || {})};
    shipBestScores[shipId] = Math.max(shipBestScores[shipId] || 0, score);

    const newHighScore = Math.max(Number(p.highScore) || 0, score);
    const newBestSector = Math.max(Number(p.bestSector) || 1, sector);
    const newBestWave = Math.max(Number(p.bestWave) || 1, wave);
    const newBestTime = Math.max(Number(p.bestTimeSec) || 0, timeSec);
    const totalRuns = (Number(p.totalRuns) || 0) + 1;
    const totalBosses = (Number(p.totalBossesDefeated) || 0) + bossKills;
    const totalCoinsEarned = (Number(p.totalCoinsEarned) || 0) + Math.max(0, Math.floor(coinsTotal));

    const discovered = new Set<string>(Array.isArray(p.codexDiscovered) ? p.codexDiscovered : []);
    if (Array.isArray(summary.codexDiscovered)) {
      for (const k of summary.codexDiscovered) {
        if (typeof k === 'string' && k.length <= 64) discovered.add(k);
      }
    }

    tx.update(runRef, {status: 'finalized', serverFinalizedAt: now});
    tx.update(playerRef, {
      coins: nextCoins,
      highScore: newHighScore,
      bestSector: newBestSector,
      bestWave: newBestWave,
      bestTimeSec: newBestTime,
      bestRunShipId: score >= (Number(p.highScore) || 0) ? shipId : (p.bestRunShipId || shipId),
      totalRuns,
      totalBossesDefeated: totalBosses,
      totalCoinsEarned,
      shipRunCounts,
      shipBestScores,
      codexDiscovered: [...discovered],
      updatedAt: now,
    });

    // Determine featured ship
    let featuredId = shipId;
    let maxRuns = -1;
    for (const [id, count] of Object.entries(shipRunCounts)) {
      if (count > maxRuns) {
        maxRuns = count;
        featuredId = id;
      }
    }

    tx.update(publicRef, {
      highScore: newHighScore,
      bestSector: newBestSector,
      bestWave: newBestWave,
      bestTimeSec: newBestTime,
      totalRuns,
      totalBossesDefeated: totalBosses,
      totalCoinsEarned,
      featuredShip: {
        shipId: featuredId,
        colors: (p.shipColors && p.shipColors[featuredId]) || ['#1e6fb8', '#93c5fd', '#38bdf8'],
        runsCount: shipRunCounts[featuredId] || 0,
        usagePercent: totalRuns > 0 ? Math.round(((shipRunCounts[featuredId] || 0) / totalRuns) * 100) : 0,
        bestScore: shipBestScores[featuredId] || 0,
      },
      counts: {
        shipsUnlocked: Array.isArray(p.unlockedShips) ? p.unlockedShips.length : 1,
        codexDiscovered: discovered.size,
        achievementsUnlocked: Array.isArray(p.achievements) ? p.achievements.length : 0,
      },
    });

    const currentLbScore = lbSnap.exists ? Number(lbSnap.data()?.score) || 0 : 0;
    if (score > currentLbScore) {
      tx.set(leaderboardRef, {
        uid,
        displayName: p.displayName,
        accountType: p.accountType,
        avatarId: p.avatarId,
        score,
        shipId,
        sector,
        wave,
        timeSec,
        bossesDefeated: bossKills,
        updatedAt: now,
      });
    }

    return {balance: nextCoins, leaderboardScore: Math.max(score, currentLbScore)};
  });

  const higherCount = await db
    .collection('leaderboard')
    .where('score', '>', result.leaderboardScore)
    .count()
    .get();
  const globalRank = result.leaderboardScore > 0 ? higherCount.data().count + 1 : null;

  return {
    success: true,
    flagged: false,
    balance: result.balance,
    achievements: [],
    contractsCompleted: [],
    globalRank,
    inTop10: globalRank !== null && globalRank <= 10,
  };
});
