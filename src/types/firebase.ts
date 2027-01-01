// ─────────────────────────────────────────────────────────────────────────────
//  NOVA VANGUARD — Firebase/Firestore Type Definitions
// ─────────────────────────────────────────────────────────────────────────────

import type { ShipId, ShipColorsTuple, ActiveContract } from '../types';

/**
 * Pilot avatar identifier - one of six built-in SVG pilot avatar designs
 * following Tactical Aerospace Telemetry style
 */
export type AvatarId = 'alpha' | 'bravo' | 'charlie' | 'delta' | 'echo' | 'foxtrot';

/**
 * User account type for Firebase Authentication
 * - 'google': Authenticated via Google Sign-In OAuth provider
 * - 'guest': Authenticated via Firebase Anonymous Authentication
 */
export type AccountType = 'google' | 'guest';

/**
 * Run session status lifecycle
 * - 'active': Run currently in progress
 * - 'finalized': Run completed with server validation
 * - 'flagged': Run failed anti-cheat validation
 * - 'abandoned': Stale active run superseded by a newer startRun call
 */
export type RunStatus = 'active' | 'finalized' | 'flagged' | 'abandoned';

/**
 * Run finalization reason
 * - 'death': Player HP reached zero without revive
 * - 'aborted': Player clicked "Kembali ke Hangar" in pause menu
 * - 'restart': Player clicked "Ulangi Misi" in pause menu
 */
export type FinalizeReason = 'death' | 'aborted' | 'restart';

/**
 * Suspicious run review status for admin moderation
 * - 'pending': Awaiting manual review
 * - 'confirmed': Confirmed as cheating/exploit
 * - 'dismissed': False positive, run is legitimate
 */
export type ReviewStatus = 'pending' | 'confirmed' | 'dismissed';

// ─────────────────────────────────────────────────────────────────────────────
// FIRESTORE DOCUMENT INTERFACES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * PlayerDocument - Full player state document (PRIVATE)
 * 
 * Firestore Path: `players/{uid}`
 * Security Rule: allow read if request.auth.uid == uid
 * 
 * This document contains the complete player state including sensitive data:
 * economy (coins, ships, colors), statistics, progress (achievements, contracts,
 * codex), and account metadata. Only readable by the document owner.
 * 
 * All writes are performed server-side via Cloud Functions only.
 */
export interface PlayerDocument {
  // ── Identity ──────────────────────────────────────────────────────────────
  /** User ID matching Firebase Auth UID */
  uid: string;
  
  /** Account type: Google Sign-In or Anonymous Guest */
  accountType: AccountType;
  
  /** Player's chosen display name (callsign) - 3-16 alphanumeric + underscore */
  displayName: string;
  
  /** Lowercase version of displayName for case-insensitive uniqueness checks */
  displayNameLower: string;
  
  /** If true, rename is not allowed (Guest accounts always true, Google always false) */
  nameLocked: boolean;
  
  /** Selected pilot avatar identifier */
  avatarId: AvatarId;
  
  /** Partially obfuscated email (e.g., "u***r@example.com") - only for Google accounts */
  emailMasked?: string;

  // ── Economy ───────────────────────────────────────────────────────────────
  /** Current coin balance - all economy mutations are backend-authoritative */
  coins: number;
  
  /** Array of ship IDs player has purchased (VX-01 'vanguard' always included) */
  unlockedShips: ShipId[];
  
  /** Currently selected ship for next mission */
  selectedShipId: ShipId;
  
  /** Ship color customizations: shipId → [body, accent, glow] hex colors */
  shipColors: Record<ShipId, ShipColorsTuple>;

  // ── Statistics ────────────────────────────────────────────────────────────
  /** All-time highest score achieved */
  highScore: number;
  
  /** Farthest sector reached */
  bestSector: number;
  
  /** Highest wave survived */
  bestWave: number;
  
  /** Longest survival time in seconds */
  bestTimeSec: number;
  
  /** Ship used in the best run (by score) */
  bestRunShipId: ShipId;
  
  /** Total number of missions launched */
  totalRuns: number;
  
  /** Total bosses defeated across all runs */
  totalBossesDefeated: number;
  
  /** Total coins earned across all runs (not current balance) */
  totalCoinsEarned: number;
  
  /** Number of runs completed per ship: shipId → count */
  shipRunCounts: Record<ShipId, number>;
  
  /** Best score achieved per ship: shipId → score */
  shipBestScores: Record<ShipId, number>;

  // ── Progress ──────────────────────────────────────────────────────────────
  /** Array of unlocked achievement IDs */
  achievements: string[];
  
  /** Array of achievement IDs whose rewards have been claimed via "Klaim" button */
  claimedAchievements: string[];
  
  /** Exactly 3 active contracts (auto-refilled after claim) */
  contracts: ActiveContract[];
  
  /** Array of discovered obstacle kinds and boss variants (e.g., 'rockL', 'boss:ravager') */
  codexDiscovered: string[];

  // ── Metadata ──────────────────────────────────────────────────────────────
  /** Timestamp of last callsign rename (for cooldown enforcement) */
  lastRenameAt?: number;
  
  /** Account creation timestamp */
  createdAt: number;
  
  /** Last document update timestamp */
  updatedAt: number;
}

/**
 * PublicProfileDocument - Public player statistics (NO SENSITIVE DATA)
 * 
 * Firestore Path: `public_profiles/{uid}`
 * Security Rule: allow read if request.auth != null
 * 
 * This document contains only publicly visible player information for leaderboards
 * and profile viewing. It explicitly excludes email, coins, rate limits, and any
 * sensitive data. Readable by all authenticated users.
 * 
 * All writes are performed server-side via Cloud Functions only.
 */
export interface PublicProfileDocument {
  // ── Identity ──────────────────────────────────────────────────────────────
  /** User ID matching Firebase Auth UID */
  uid: string;
  
  /** Account type: Google Sign-In or Anonymous Guest */
  accountType: AccountType;
  
  /** Player's display name (callsign) */
  displayName: string;
  
  /** Selected pilot avatar identifier */
  avatarId: AvatarId;
  
  /** Account creation timestamp */
  createdAt: number;

  // ── Public Statistics (NO COINS, NO EMAIL) ────────────────────────────────
  /** All-time highest score achieved */
  highScore: number;
  
  /** Farthest sector reached */
  bestSector: number;
  
  /** Highest wave survived */
  bestWave: number;
  
  /** Longest survival time in seconds */
  bestTimeSec: number;
  
  /** Total number of missions launched */
  totalRuns: number;
  
  /** Total bosses defeated across all runs */
  totalBossesDefeated: number;
  
  /** Total coins earned across all runs (not current balance - safe to show) */
  totalCoinsEarned: number;

  // ── Featured Ship ─────────────────────────────────────────────────────────
  /** Ship most frequently used by player (displayed in public profile) */
  featuredShip: {
    /** Ship identifier */
    shipId: ShipId;
    
    /** Custom color configuration [body, accent, glow] */
    colors: ShipColorsTuple;
    
    /** Number of runs completed with this ship */
    runsCount: number;
    
    /** Percentage of total runs using this ship (0-100) */
    usagePercent: number;
    
    /** Best score achieved with this ship */
    bestScore: number;
  };

  // ── Collection Progress ───────────────────────────────────────────────────
  /** Progress counters for ships, codex, and achievements */
  counts: {
    /** Number of ships unlocked out of 10 total */
    shipsUnlocked: number;
    
    /** Number of codex entries discovered (obstacles + boss variants) */
    codexDiscovered: number;
    
    /** Number of achievements unlocked */
    achievementsUnlocked: number;
  };
}

/**
 * LeaderboardEntry - Global leaderboard record
 * 
 * Firestore Path: `leaderboard/{uid}`
 * Security Rule: allow read if request.auth != null
 * Composite Index: score DESC, updatedAt ASC
 * 
 * This document stores the player's highest score with associated run metadata
 * for display in the global Top 10 leaderboard. Only the best run per player
 * is stored (upserted on each new high score).
 * 
 * All writes are performed server-side via Cloud Functions only.
 */
export interface LeaderboardEntry {
  /** User ID matching Firebase Auth UID */
  uid: string;
  
  /** Player's display name (callsign) for leaderboard display */
  displayName: string;
  
  /** Account type: Google Sign-In or Anonymous Guest */
  accountType: AccountType;
  
  /** Selected pilot avatar identifier for leaderboard display */
  avatarId: AvatarId;
  
  /** Highest score achieved (primary sort field) */
  score: number;
  
  /** Ship used in the high-score run */
  shipId: ShipId;
  
  /** Farthest sector reached in the high-score run */
  sector: number;
  
  /** Highest wave survived in the high-score run */
  wave: number;
  
  /** Survival time in seconds for the high-score run */
  timeSec: number;
  
  /** Bosses defeated in the high-score run */
  bossesDefeated: number;
  
  /** Timestamp of last leaderboard update (secondary sort for tiebreaker) */
  updatedAt: number;
}

/**
 * UsernameReservation - Callsign uniqueness enforcement
 * 
 * Firestore Path: `usernames/{displayNameLower}`
 * Security Rule: allow get if request.auth != null; allow list if false
 * 
 * This document reserves a callsign (case-insensitive) to ensure uniqueness
 * across all players. The document ID is the lowercase version of the callsign.
 * Client can check existence via getDoc() for real-time validation, but cannot
 * enumerate all usernames (list blocked).
 * 
 * All writes are performed server-side via Cloud Functions only (atomic transactions).
 */
export interface UsernameReservation {
  /** User ID of the player who owns this callsign */
  uid: string;
  
  /** Account type of the owner */
  accountType: AccountType;
  
  /** Timestamp when this callsign was first reserved */
  createdAt: number;
}

/**
 * RunDocument - Active run session state (ADMIN-ONLY ACCESS)
 * 
 * Firestore Path: `runs/{runId}`
 * Security Rule: allow read, write if false (Cloud Functions only)
 * 
 * This document tracks an active gameplay session from launch to finalization.
 * It stores server-issued run token (nonce) for anti-cheat validation and
 * periodic checkpoint snapshots for consistency verification.
 * 
 * Client receives runId and nonce from startRun() Cloud Function and must
 * include them in all subsequent checkpoint, revive, and finalize calls.
 */
export interface RunDocument {
  /** Current run lifecycle status */
  status: RunStatus;
  
  /** User ID of the player who owns this run */
  uid: string;
  
  /** Ship selected for this run */
  shipId: ShipId;
  
  /** Client build version submitted with startRun() */
  gameVersion: string;
  
  /** Cryptographically random 32-character nonce for anti-replay protection */
  nonce: string;
  
  /** Server timestamp when run was created (startRun() call) */
  serverStartedAt: number;
  
  /** Server timestamp when run was finalized (finalizeRun() call) */
  serverFinalizedAt?: number;
  
  /** Whether player used paid revive (250 coins) during this run */
  reviveUsed: boolean;
  
  /** Array of periodic checkpoint snapshots (max 60 entries) */
  checkpoints: Array<{
    /** Incrementing sequence number for ordering and duplicate detection */
    seq: number;
    
    /** Server timestamp when checkpoint was received */
    timestamp: number;
    
    /** Client-submitted game state snapshot at checkpoint time */
    snapshot: {
      /** Current score */
      score: number;
      
      /** Total enemies + obstacles destroyed */
      kills: number;
      
      /** Current wave number */
      wave: number;
      
      /** Current sector number */
      sector: number;
      
      /** Current coin count in run */
      coins: number;
      
      /** Client-measured gameplay time in seconds (excludes pauses) */
      timeSec: number;
    };
  }>;
}

/**
 * SuspiciousRunDocument - Flagged run for admin review (ADMIN-ONLY ACCESS)
 * 
 * Firestore Path: `suspicious_runs/{runId}`
 * Security Rule: allow read, write if false (Cloud Functions only)
 * 
 * This document stores runs that failed anti-cheat validation for manual review.
 * It includes the full client-submitted data, checkpoint history, server-measured
 * duration, and specific validation failure reasons.
 * 
 * Admins can review flagged runs to identify cheaters, tune validation thresholds,
 * or dismiss false positives.
 */
export interface SuspiciousRunDocument {
  /** Original run ID from runs collection */
  runId: string;
  
  /** User ID of the player who submitted this run */
  uid: string;
  
  /** Manual review status for admin moderation */
  reviewStatus: ReviewStatus;
  
  /** Array of validation failure reasons (e.g., 'Kill rate exceeds maximum') */
  reasons: string[];
  
  /** Complete client-submitted run summary (all fields) */
  claimedSummary: any; // Full RunSummary object from client
  
  /** Complete checkpoint history from RunDocument */
  checkpoints: any[];
  
  /** Server-measured wall-clock time between startRun and finalizeRun (seconds) */
  serverDuration: number;
  
  /** Timestamp when run was flagged */
  flaggedAt: number;
}

/**
 * RateLimitDocument - Anti-abuse tracking (ADMIN-ONLY ACCESS)
 * 
 * Firestore Path: `rate_limits/{uid}`
 * Security Rule: allow read, write if false (Cloud Functions only)
 * 
 * This document tracks timestamps of rate-limited operations per user to prevent
 * abuse (e.g., spam run submissions, rapid rename attempts). Cloud Functions
 * check these timestamps and reject requests exceeding configured thresholds.
 * 
 * Example limits:
 * - startRun: max 20 calls per hour
 * - finalizeRun: max 30 calls per hour
 * - renamePilot: min 5 seconds between calls
 */
export interface RateLimitDocument {
  /** Array of timestamps (ms) for recent startRun calls (sliding window) */
  startRunTimestamps: number[];
  
  /** Array of timestamps (ms) for recent finalizeRun calls (sliding window) */
  finalizeRunTimestamps: number[];
  
  /** Timestamp (ms) of last callsign rename (for cooldown enforcement) */
  lastRenameAt: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// SUPPORTING TYPES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * RunCheckpointSnapshot - Game state snapshot for validation
 * 
 * Submitted by client every 15 seconds and on key gameplay events
 * (boss defeated, sector change, wave event end) for anti-cheat consistency checks.
 */
export interface RunCheckpointSnapshot {
  /** Current score */
  score: number;
  
  /** Total enemies + obstacles destroyed */
  kills: number;
  
  /** Current wave number */
  wave: number;
  
  /** Current sector number */
  sector: number;
  
  /** Current coin count in run */
  coins: number;
  
  /** Client-measured gameplay time in seconds (excludes pauses) */
  timeSec: number;
}

/**
 * RunSummary - Complete run statistics for finalization
 * 
 * Submitted by client at end of run (death, abort, or restart) for
 * server-side validation and player state updates.
 */
export interface RunSummary {
  /** Ship used in this run */
  shipId: ShipId;
  
  /** Final score */
  score: number;
  
  /** Client-measured gameplay time in seconds (excludes pauses) */
  time: number;
  
  /** Final wave number */
  wave: number;
  
  /** Final sector number */
  sector: number;
  
  /** Total enemies + obstacles destroyed */
  kills: number;
  
  /** Total enemies spawned (for validation) */
  enemies: number;
  
  /** Total bosses defeated */
  bossKills: number;
  
  /** Maximum combo multiplier achieved */
  maxCombo: number;
  
  /** Total near misses (collision avoidance) */
  nearMisses: number;
  
  /** Total buffs/pickups collected */
  buffsPicked: number;
  
  /** Coin breakdown by source */
  coins: {
    /** Base coins from obstacles/enemies */
    base: number;
    
    /** Bonus from crystal destruction */
    crystal: number;
    
    /** Bonus from boss defeats */
    boss: number;
    
    /** Bonus from buffs (Bounty, Golden Aura) and achievements */
    bonus: number;
    
    /** Total coins earned */
    total: number;
  };
  
  /** Number of paid revives used (250 coins each) */
  revives: number;
  
  /** Extended statistics for validation and contracts */
  skillsUsed: number;
  noHitTime: number;
  nearMissStreak: number;
  bossFlawless: number;
  magmaChainMax: number;
  eventsSurvived: number;
  maxedPerm: number;
  burnKills: number;
  ghostKills: number;
  rechargeProcs: number;
  crystalKills: number;
  mineDamage: number;
  situationalPicked: number;
  droneKills: number;
  bossTiersKilled: number[];
  bossVariantsKilled: string[];
  
  /** Coins spent on revives during run */
  reviveSpent: number;
  
  /** Run termination reason */
  reason: FinalizeReason;
}

/**
 * FinalizeRunResponse - Server response after run validation
 * 
 * Returned by finalizeRun Cloud Function with validated results,
 * updated balance, achievement unlocks, and leaderboard rank.
 */
export interface FinalizeRunResponse {
  /** Whether server accepted the run */
  success: boolean;
  
  /** Whether run was flagged as suspicious (true = no rewards granted) */
  flagged: boolean;
  
  /** Updated coin balance after rewards */
  balance: number;
  
  /** Array of achievement IDs newly unlocked during this run */
  achievements: string[];
  
  /** Array of contract UIDs newly completed during this run */
  contractsCompleted: string[];
  
  /** Player's global leaderboard rank (null if not in top rankings) */
  globalRank: number | null;
  
  /** Whether player's score is in global Top 10 */
  inTop10: boolean;
}

/**
 * StartRunResponse - Server response with run session token
 * 
 * Returned by startRun Cloud Function with server-issued runId,
 * nonce, and server start timestamp for validation.
 */
export interface StartRunResponse {
  /** Unique run session identifier (UUID) */
  runId: string;
  
  /** Cryptographically random 32-character nonce for anti-replay protection */
  nonce: string;
  
  /** Server timestamp (ms) when run was created */
  serverStartedAt: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// EXPORTS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Array of all six pilot avatar IDs for iteration/validation
 */
export const AVATAR_IDS: AvatarId[] = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];

/**
 * Default avatar ID for new accounts
 */
export const DEFAULT_AVATAR_ID: AvatarId = 'alpha';

/**
 * Callsign validation regex: 3-16 alphanumeric characters or underscore
 */
export const CALLSIGN_REGEX = /^[a-zA-Z0-9_]{3,16}$/;

/**
 * Reserved callsign prefix (case-insensitive) - prevents Guest impersonation
 */
export const RESERVED_PREFIX = 'guest_';

/**
 * Minimum time between callsign renames (milliseconds)
 */
export const RENAME_COOLDOWN_MS = 5000;

/**
 * Revive cost in coins
 */
export const REVIVE_COST = 250;

/**
 * Scan reward for first codex discovery (coins)
 */
export const SCAN_REWARD = 50;
