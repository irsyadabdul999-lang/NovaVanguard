/**
 * NOVA VANGUARD Cloud Functions
 *
 * Exports all 16 backend-authoritative callable functions:
 * - Auth (Tasks 4.2–4.6): initGuestProfile, completeGoogleProfile, upgradeGuestToGoogle, renamePilot, updateAvatar
 * - Run Sessions (Tasks 5.1–5.4): startRun, submitRunCheckpoint, reviveRun, finalizeRun
 * - Economy & Data (Tasks 6.1–6.7): purchaseShip, saveShipColors, selectShip, claimAchievement, claimContract, resetCodex, deleteAccountData
 */

import * as admin from 'firebase-admin';

admin.initializeApp();

export const db = admin.firestore();
export const auth = admin.auth();

export {
  initGuestProfile,
  completeGoogleProfile,
  upgradeGuestToGoogle,
  renamePilot,
  updateAvatar,
} from './authHandlers';

export {
  startRun,
  submitRunCheckpoint,
  reviveRun,
  finalizeRun,
} from './runSession';

export {
  purchaseShip,
  saveShipColors,
  selectShip,
  claimAchievement,
  claimContract,
  resetCodex,
  deleteAccountData,
} from './economy';
