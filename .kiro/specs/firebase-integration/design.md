# Design Document: Firebase Integration for NOVA VANGUARD

## Overview

This design document specifies the technical architecture for integrating Firebase backend services into NOVA VANGUARD, transforming the existing localStorage-based system into a secure, backend-authoritative cloud architecture. The integration introduces user authentication (Google and Guest accounts), cloud data persistence, global leaderboards, player profiles, and comprehensive anti-cheat validation while preserving all existing gameplay mechanics and the established design system.

### Core Design Principles

1. **Backend Authoritative**: All economy mutations, score submissions, and account operations must be validated and executed server-side
2. **Zero Trust Client**: Client-submitted data is always validated against game constants and mathematical consistency checks
3. **Preservation First**: Existing gameplay mechanics, physics, visual design, and user experience patterns remain unchanged
4. **Diff-Only UI Changes**: Modifications to existing screens are minimal additions/removals/replacements only
5. **Design System Compliance**: All new components strictly follow tokens and patterns from DESIGN.md
6. **Migration Safety**: No automatic data transfer from old localStorage to prevent manipulation

---

## Architecture

### High-Level System Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                        CLIENT (React + TypeScript + Vite)                        │
├─────────────────────────────────────────────────────────────────┤
│  Entry Gate  │  Callsign Setup  │  Hangar  │  Gameplay  │  Debrief │
│  Profile     │  Leaderboard     │  Katalog │  Settings  │          │
└────────────┬──────────────────────────────────────────────┬──────┘
             │                                               │
             │  Firebase SDK (Auth + Firestore + Functions)  │
             │                                               │
┌────────────▼───────────────────────────────────────────────▼──────┐
│                     FIREBASE SERVICES                              │
├────────────────────────────────────────────────────────────────────┤
│  Firebase Auth           │  Firestore Database  │  App Check      │
│  - Google Sign-In        │  - Security Rules    │  - reCAPTCHA v3 │
│  - Anonymous Auth        │  - Composite Indexes │                 │
├────────────────────────────────────────────────────────────────────┤
│                   CLOUD FUNCTIONS V2 (Node.js 20)                 │
│  ┌──────────────┬──────────────┬──────────────┬────────────────┐ │
│  │ Auth Module  │ Economy      │ Run Sessions │ Anti-Cheat     │ │
│  │ - initGuest  │ - purchase   │ - startRun   │ - validation   │ │
│  │ - complete   │ - saveColors │ - checkpoint │ - balance.ts   │ │
│  │ - upgrade    │ - selectShip │ - revive     │ - flagging     │ │
│  │ - rename     │ - resetCodex │ - finalize   │ - consistency  │ │
│  │ - updateAvatar│ - deleteData │              │                │ │
│  └──────────────┴──────────────┴──────────────┴────────────────┘ │
└────────────────────────────────────────────────────────────────────┘
```

### Authentication Flow Diagram

```mermaid
graph TD
    A[App Loads] --> B{Auth Session?}
    B -->|No Session| C[Entry Gate]
    B -->|Has Session| D{Player Doc Exists?}
    
    C --> E[Google Sign-In]
    C --> F[Guest Sign-In]
    
    E --> G{Already Linked?}
    G -->|No Doc| H[Callsign Setup - New]
    G -->|Has Doc| I[Load & Enter Hangar]
    
    F --> J[signInAnonymously]
    J --> K[initGuestProfile CF]
    K --> L[Auto-generate guest_XXXXXX]
    L --> I
    
    H --> M[completeGoogleProfile CF]
    M --> I
    
    D -->|No Doc| H
    D -->|Guest + Google Provider| N[Callsign Setup - Upgrade]
    D -->|Has Doc| I
    
    N --> O[upgradeGuestToGoogle CF]
    O --> I
    
    style C fill:#0F1622
    style I fill:#16202F
    style K fill:#73B3CE
    style M fill:#73B3CE
    style O fill:#73B3CE
```

### Run Session Flow

```mermaid
sequenceDiagram
    participant C as Client
    participant CF as Cloud Functions
    participant FS as Firestore
    
    C->>CF: startRun(shipId, gameVersion)
    CF->>FS: Check rate limits
    CF->>FS: Verify ship ownership
    CF->>FS: Create runs/{runId} with nonce
    CF-->>C: { runId, nonce, serverStartedAt }
    
    Note over C: Gameplay starts
    
    loop Every 15s or Key Event
        C->>CF: submitRunCheckpoint(runId, nonce, seq, snapshot)
        CF->>FS: Validate & append checkpoint
    end
    
    opt Player HP = 0
        C->>CF: reviveRun(runId, nonce)
        CF->>FS: Atomic: deduct 250 coins, set reviveUsed
        CF-->>C: { newBalance }
        Note over C: Restore HP, continue
    end
    
    C->>CF: finalizeRun(runId, nonce, summary, reason)
    CF->>FS: Validate nonce, check status
    CF->>CF: Run anti-cheat validation
    
    alt Valid Run
        CF->>FS: Update players, public_profiles, leaderboard
        CF-->>C: { balance, achievements, rank }
    else Suspicious Run
        CF->>FS: Flag to suspicious_runs collection
        CF-->>C: { flagged: true }
    end
```

---

## Components and Interfaces

### Firebase Client SDK (`src/lib/firebase.ts`)

```typescript
// Firebase configuration and initialization
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app);
export const googleProvider = new GoogleAuthProvider();

// App Check initialization
if (import.meta.env.VITE_USE_EMULATOR === 'true') {
  // Debug token for local development
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
} else {
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider(import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  });
}

// Emulator connection for local development
if (import.meta.env.VITE_USE_EMULATOR === 'true') {
  connectAuthEmulator(auth, 'http://localhost:9099');
  connectFirestoreEmulator(db, 'localhost', 8080);
  connectFunctionsEmulator(functions, 'localhost', 5001);
}
```

### Cloud Functions API Client (`src/lib/api.ts`)

This module wraps all Cloud Function calls with TypeScript types and error handling:

```typescript
import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

// Type definitions for Cloud Function requests and responses
export interface StartRunRequest {
  shipId: string;
  gameVersion: string;
}

export interface StartRunResponse {
  runId: string;
  nonce: string;
  serverStartedAt: number;
}

export interface FinalizeRunRequest {
  runId: string;
  nonce: string;
  summary: RunSummary;
  endReason: 'death' | 'aborted' | 'restart';
}

export interface FinalizeRunResponse {
  success: boolean;
  flagged: boolean;
  balance: number;
  achievements: string[];
  contractsCompleted: string[];
  globalRank: number | null;
  inTop10: boolean;
}

// Callable function wrappers
export const startRun = httpsCallable<StartRunRequest, StartRunResponse>(functions, 'startRun');
export const submitRunCheckpoint = httpsCallable(functions, 'submitRunCheckpoint');
export const reviveRun = httpsCallable(functions, 'reviveRun');
export const finalizeRun = httpsCallable<FinalizeRunRequest, FinalizeRunResponse>(functions, 'finalizeRun');
export const purchaseShip = httpsCallable(functions, 'purchaseShip');
export const saveShipColors = httpsCallable(functions, 'saveShipColors');
export const selectShip = httpsCallable(functions, 'selectShip');
export const initGuestProfile = httpsCallable(functions, 'initGuestProfile');
export const completeGoogleProfile = httpsCallable(functions, 'completeGoogleProfile');
export const upgradeGuestToGoogle = httpsCallable(functions, 'upgradeGuestToGoogle');
export const renamePilot = httpsCallable(functions, 'renamePilot');
export const updateAvatar = httpsCallable(functions, 'updateAvatar');
export const claimAchievement = httpsCallable(functions, 'claimAchievement');
export const claimContract = httpsCallable(functions, 'claimContract');
export const resetCodex = httpsCallable(functions, 'resetCodex');
export const deleteAccountData = httpsCallable(functions, 'deleteAccountData');
```

### Pilot Avatar Component (`src/ui/PilotAvatar.tsx`)

Six distinct SVG avatar designs following Tactical Aerospace Telemetry style:

```typescript
export type AvatarId = 'alpha' | 'bravo' | 'charlie' | 'delta' | 'echo' | 'foxtrot';

interface PilotAvatarProps {
  avatarId: AvatarId;
  size: 24 | 48 | 96;
  className?: string;
}

export const PilotAvatar: React.FC<PilotAvatarProps> = ({ avatarId, size, className }) => {
  // Render inline SVG based on avatarId
  // Monochrome slate base (#7C8C9F) with ice-cyan accents (#73B3CE)
  // Sharp geometric designs: helmet silhouettes, insignia, tactical symbols
  // No gradients, no glow, clean vector paths
};

export const AVATAR_IDS: AvatarId[] = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
```

### Entry Gate Component (`src/ui/EntryGate.tsx`)

Initial authentication screen displayed when no Firebase session exists:

```typescript
interface EntryGateProps {
  onGoogleSignIn: () => void;
  onGuestSignIn: () => void;
  loading: boolean;
  error: string | null;
}

// Layout:
// - Centered matte panel over starfield/3D background
// - NOVA VANGUARD title (Barlow Condensed 700)
// - Brief subtitle
// - Chamfer ice-cyan button: "MASUK DENGAN GOOGLE"
// - Outlined button: "MAIN SEBAGAI GUEST"
// - Honest descriptions for each option
```

### Callsign Setup Component (`src/ui/CallsignSetup.tsx`)

Modal for new Google users and Guest upgrades:

```typescript
interface CallsignSetupProps {
  mode: 'new-google' | 'upgrade-guest';
  onSubmit: (callsign: string, avatarId?: AvatarId) => Promise<void>;
  onCancel: () => void;
}

// Features:
// - Real-time uniqueness check with 400ms debounce
// - Validation: 3-16 chars, alphanumeric + underscore, unique, no "guest_" prefix
// - Visual feedback: emerald check (valid) or coral warning (invalid/taken)
// - Avatar picker for all 6 avatars
// - Chamfer "KONFIRMASI CALLSIGN" button
// - Outlined "BATAL & KELUAR" button
// - Warning about cancellation creating zero DB records
```

### Leaderboard Component (`src/ui/Leaderboard.tsx`)

Global Top 10 modal replacing the old Riwayat:

```typescript
interface LeaderboardEntry {
  uid: string;
  displayName: string;
  accountType: 'google' | 'guest';
  avatarId: AvatarId;
  score: number;
  shipId: ShipId;
  sector: number;
  wave: number;
  timeSec: number;
  bossesDefeated: number;
  updatedAt: number;
}

// Layout:
// - Header: "LEADERBOARD GLOBAL — TOP 10 PILOT"
// - Table columns: # | Pilot (avatar + name + badge) | Pesawat Andalan | Sektor/Wave | Waktu | Skor
// - Rank colors: #1 muted gold, #2 silver, #3 bronze
// - Highlight current user row with --bg-elevated
// - If not in Top 10: show player's global rank below table
// - Click row → open ProfileModal (public mode)
// - States: loading, empty, offline/error with refresh button
```

### Profile Component (`src/ui/Profile.tsx`)

Two-mode modal for public and private profiles:

```typescript
interface ProfileProps {
  mode: 'public' | 'private';
  targetUid: string;
  currentUserUid: string;
}

// Public Mode (viewing others):
// Left column: Large avatar, callsign, badge, global rank, join date
// Right column:
//   - Statistik Tempur (scores, runs, bosses, coins)
//   - Pesawat Andalan (ship thumbnail with custom colors, stats)
//   - Progres Koleksi (3 progress bars: ships, codex, achievements)

// Private Mode (own profile):
// All public content PLUS:
//   - Avatar picker (6 options)
//   - STATUS AKUN section:
//     - Guest: linking CTA + disabled rename input
//     - Google: masked email + rename input + Save button + Keluar button
```

### Hangar UI Modifications

Minimal diff-only changes to existing Hangar.tsx:

**Removals:**
- Delete Riwayat button and modal completely
- Remove all references to topRuns state and UI

**Additions/Replacements:**
- Replace Top Bar navigation group:
  ```
  OLD: [Leaderboard] [Achievement] [Katalog] [Riwayat] [Settings]
  NEW: [Leaderboard] [Achievement] [Katalog] | [Settings icon] [Profile Pill]
  ```
- Profile Pill component: `<Avatar 24px> <Callsign> <Status Dot>`
- Connect BELI button to `purchaseShip()` with loading state
- Connect Simpan Warna to `saveShipColors()` with loading state
- Connect MULAI MISI to `startRun()` before gameplay launch

### Gameplay Integration

Minimal modifications to GameEngine.ts and Hud.tsx:

**GameEngine State:**
```typescript
interface GameEngineState {
  // Existing state...
  runSession: {
    runId: string;
    nonce: string;
    serverStartedAt: number;
    checkpointSeq: number;
    lastCheckpointTime: number;
  } | null;
}
```

**Checkpoint Logic:**
- Submit checkpoint every 15 seconds
- Submit on boss defeat, sector change, wave event end
- Include: runId, nonce, seq (incrementing), snapshot (score, kills, wave, sector, coins, timeSec)
- Handle failures gracefully without blocking gameplay

**Revive Integration:**
- Replace immediate HP restoration with async `reviveRun()` call
- Display loading state on REVIVE button
- Show insufficient funds message if server rejects
- Preserve Omega ship's free Emergency Revive (client-side)

### Debrief Screen Modifications

Changes to Ringkasan Progres in Screens.tsx:

**Removals:**
- Delete TOP 5 #X local rank badge

**Additions:**
- Loading phase: "Memverifikasi skor..." during `finalizeRun()`
- Display server-returned data: validated balance, global rank badge, flagged status
- Show "#X GLOBAL" or "MASUK TOP 10" badge when applicable
- Neutral message for flagged runs: "Skor tidak dapat diverifikasi oleh server"
- KLAIM buttons next to achievements/contracts completed during run

---

## Data Models

### Firestore Collections

#### `players/{uid}` (Private)

```typescript
interface PlayerDocument {
  uid: string;
  accountType: 'google' | 'guest';
  displayName: string;
  displayNameLower: string;
  nameLocked: boolean; // true for Guest, false for Google
  avatarId: AvatarId;
  emailMasked?: string; // Only for Google accounts
  
  // Economy
  coins: number;
  unlockedShips: ShipId[];
  selectedShipId: ShipId;
  shipColors: Record<ShipId, [string, string, string]>;
  
  // Statistics
  highScore: number;
  bestSector: number;
  bestWave: number;
  bestTimeSec: number;
  bestRunShipId: ShipId;
  totalRuns: number;
  totalBossesDefeated: number;
  totalCoinsEarned: number;
  shipRunCounts: Record<ShipId, number>;
  shipBestScores: Record<ShipId, number>;
  
  // Progress
  achievements: string[]; // unlocked achievement IDs
  claimedAchievements: string[]; // achievements whose rewards were claimed
  contracts: ActiveContract[];
  codexDiscovered: string[];
  
  // Metadata
  lastRenameAt?: number;
  createdAt: number;
  updatedAt: number;
}
```

Security Rule:
```javascript
match /players/{uid} {
  allow read: if request.auth != null && request.auth.uid == uid;
  allow write: if false; // Cloud Functions only
}
```

#### `public_profiles/{uid}` (Public)

```typescript
interface PublicProfileDocument {
  uid: string;
  accountType: 'google' | 'guest';
  displayName: string;
  avatarId: AvatarId;
  createdAt: number;
  
  // Public Statistics (no coins, no email!)
  highScore: number;
  bestSector: number;
  bestWave: number;
  bestTimeSec: number;
  totalRuns: number;
  totalBossesDefeated: number;
  totalCoinsEarned: number;
  
  // Featured Ship
  featuredShip: {
    shipId: ShipId;
    colors: [string, string, string];
    runsCount: number;
    usagePercent: number;
    bestScore: number;
  };
  
  // Collection Progress
  counts: {
    shipsUnlocked: number;
    codexDiscovered: number;
    achievementsUnlocked: number;
  };
}
```

Security Rule:
```javascript
match /public_profiles/{uid} {
  allow read: if request.auth != null;
  allow write: if false; // Cloud Functions only
}
```

#### `leaderboard/{uid}` (Public)

```typescript
interface LeaderboardEntry {
  uid: string;
  displayName: string;
  accountType: 'google' | 'guest';
  avatarId: AvatarId;
  score: number;
  shipId: ShipId;
  sector: number;
  wave: number;
  timeSec: number;
  bossesDefeated: number;
  updatedAt: number;
}
```

Composite Index Required:
```json
{
  "collectionGroup": "leaderboard",
  "queryScope": "COLLECTION",
  "fields": [
    { "fieldPath": "score", "order": "DESCENDING" },
    { "fieldPath": "updatedAt", "order": "ASCENDING" }
  ]
}
```

Security Rule:
```javascript
match /leaderboard/{uid} {
  allow read: if request.auth != null;
  allow write: if false; // Cloud Functions only
}
```

#### `usernames/{displayNameLower}` (Read-Only)

```typescript
interface UsernameReservation {
  uid: string;
  accountType: 'google' | 'guest';
  createdAt: number;
}
```

Security Rule:
```javascript
match /usernames/{name} {
  allow get: if request.auth != null;
  allow list: if false; // Prevent enumeration
  allow write: if false; // Cloud Functions only
}
```

#### `runs/{runId}` (Admin-Only)

```typescript
interface RunDocument {
  status: 'active' | 'finalized' | 'flagged';
  uid: string;
  shipId: ShipId;
  gameVersion: string;
  nonce: string;
  serverStartedAt: number;
  serverFinalizedAt?: number;
  reviveUsed: boolean;
  checkpoints: Array<{
    seq: number;
    timestamp: number;
    snapshot: {
      score: number;
      kills: number;
      wave: number;
      sector: number;
      coins: number;
      timeSec: number;
    };
  }>;
}
```

Security Rule:
```javascript
match /runs/{runId} {
  allow read, write: if false; // Cloud Functions only
}
```

#### `suspicious_runs/{runId}` (Admin-Only)

```typescript
interface SuspiciousRunDocument {
  runId: string;
  uid: string;
  reviewStatus: 'pending' | 'confirmed' | 'dismissed';
  reasons: string[];
  claimedSummary: any; // Full client-submitted data
  checkpoints: any[];
  serverDuration: number;
  flaggedAt: number;
}
```

#### `rate_limits/{uid}` (Admin-Only)

```typescript
interface RateLimitDocument {
  startRunTimestamps: number[];
  finalizeRunTimestamps: number[];
  lastRenameAt: number;
}
```

---

## Anti-Cheat Validation System

### Balance Constants Module (`functions/src/balance.ts`)

This module derives all validation thresholds from actual game constants:

```typescript
// Derived from Spawner.ts spawn floor timings
export const MAX_KILLS_PER_SECOND = 8.5; // Conservative estimate with margin

// Derived from Boss.ts ladder and Spawner.ts
export const BOSS_SPAWN_TIMELINE = [
  { minWave: 10, maxPerRun: 1 },
  { minWave: 20, maxPerRun: 2 },
  { minWave: 30, maxPerRun: 3 },
  // etc.
];

// Derived from obstacles.ts, bosses.ts, buffs.ts
export const SCORE_CEILING_PER_SECOND = {
  base: 500, // Max from high-value targets
  withCombo: 5000, // With x10 combo
  withBuffs: 10000, // With doubleScore buff
};

// From buffs.ts
export const BUFF_MAX_STACKS: Record<string, number> = {
  weaponLevel: 3,
  hullUp: 3,
  // etc.
};

// From buffs.ts
export const BUFF_MAX_DURATIONS: Record<string, number> = {
  rapidFire: 15,
  hyperBeam: 12,
  // etc.
};

// From sectors.ts
export const SECTOR_TIMING_RANGES = {
  1: { minSec: 0, maxSec: 300 },
  2: { minSec: 150, maxSec: 600 },
  3: { minSec: 400, maxSec: 900 },
  4: { minSec: 600, maxSec: Infinity },
};

// From ships.ts
export const SHIP_UNLOCK_PRICES = [0, 500, 1200, 2500, 4000, 6000, 8500, 11500, 15000, 20000];
export const SHIP_MAX_HP_VALUES: Record<ShipId, number> = {
  vanguard: 100,
  viper: 80,
  // etc.
};

export const REVIVE_COST = 250;
export const SCAN_REWARD = 50;

// Safety margins to prevent false positives
export const VALIDATION_MARGIN = 1.1; // 10% safety margin for legitimate high-skill play
```

### Validation Pipeline (`functions/src/validators.ts`)

```typescript
interface ValidationResult {
  valid: boolean;
  reasons: string[];
  confidence: 'high' | 'medium' | 'low';
}

export function validateRunSubmission(
  summary: RunSummary,
  checkpoints: Checkpoint[],
  serverDuration: number,
  ship: ShipDef
): ValidationResult {
  const reasons: string[] = [];
  
  // 1. Basic data integrity
  if (!isAllFinite(summary)) {
    reasons.push('Contains NaN or Infinity values');
    return { valid: false, reasons, confidence: 'high' };
  }
  
  // 2. Time consistency (CRITICAL: Account for pauses!)
  if (summary.timeSec > serverDuration + 5) {
    reasons.push(`Speedhack suspected: client ${summary.timeSec}s > server ${serverDuration}s`);
    // Note: serverDuration >> timeSec is NORMAL (paused gameplay)
  }
  
  // 3. Kill rate validation
  const killRate = (summary.kills + summary.enemies) / Math.max(summary.timeSec, 1);
  if (killRate > MAX_KILLS_PER_SECOND * VALIDATION_MARGIN) {
    reasons.push(`Kill rate ${killRate.toFixed(2)}/s exceeds maximum ${MAX_KILLS_PER_SECOND}`);
  }
  
  // 4. Boss count validation
  const maxBosses = getBossTimeline(summary.wave, summary.sector);
  if (summary.bossKills > maxBosses) {
    reasons.push(`Boss kills ${summary.bossKills} exceeds timeline maximum ${maxBosses}`);
  }
  
  // 5. Score ceiling validation
  const theoreticalMax = calculateScoreCeiling(summary.timeSec, summary.wave, summary.sector);
  if (summary.score > theoreticalMax * VALIDATION_MARGIN) {
    reasons.push(`Score ${summary.score} exceeds theoretical ceiling ${theoreticalMax}`);
  }
  
  // 6. Coin breakdown validation
  const expectedCoins = recalculateCoins(summary);
  if (Math.abs(summary.coins.total - expectedCoins) > 100) {
    reasons.push(`Coin mismatch: claimed ${summary.coins.total}, expected ~${expectedCoins}`);
  }
  
  // 7. Sector/wave consistency
  if (!isSectorWaveConsistent(summary.sector, summary.wave, summary.timeSec)) {
    reasons.push(`Sector ${summary.sector} / Wave ${summary.wave} inconsistent with ${summary.timeSec}s`);
  }
  
  // 8. Buff validation
  if (hasInvalidBuffs(summary)) {
    reasons.push('Buff stacks or durations exceed limits');
  }
  
  // 9. Checkpoint consistency (if available)
  if (checkpoints.length > 0 && summary.timeSec >= 30) {
    const lastCP = checkpoints[checkpoints.length - 1];
    if (hasInstantScoreJump(lastCP, summary)) {
      reasons.push('Large score increase without supporting checkpoint progression');
    }
  }
  
  const valid = reasons.length === 0;
  const confidence = reasons.length > 2 ? 'high' : reasons.length > 0 ? 'medium' : 'low';
  
  return { valid, reasons, confidence };
}
```

---

## Security Model

### Firestore Security Rules (`firestore.rules`)

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    
    // Private player documents: owner read-only
    match /players/{uid} {
      allow read: if request.auth != null && request.auth.uid == uid;
      allow write: if false;
    }
    
    // Public profiles: authenticated read-only
    match /public_profiles/{uid} {
      allow read: if request.auth != null;
      allow write: if false;
    }
    
    // Leaderboard: authenticated read-only
    match /leaderboard/{uid} {
      allow read: if request.auth != null;
      allow write: if false;
    }
    
    // Username reservations: get only (no list to prevent enumeration)
    match /usernames/{name} {
      allow get: if request.auth != null;
      allow list: if false;
      allow write: if false;
    }
    
    // Admin-only collections
    match /runs/{runId} {
      allow read, write: if false;
    }
    
    match /suspicious_runs/{runId} {
      allow read, write: if false;
    }
    
    match /rate_limits/{uid} {
      allow read, write: if false;
    }
    
    // Default deny
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

### Cloud Functions Authentication Middleware

```typescript
import { HttpsError } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';

export async function validateAuth(context: CallableContext): Promise<string> {
  if (!context.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required');
  }
  
  // Optional: Enforce App Check in production
  if (process.env.ENFORCE_APP_CHECK === 'true' && !context.app) {
    throw new HttpsError('failed-precondition', 'App Check verification required');
  }
  
  return context.auth.uid;
}

export async function checkRateLimit(uid: string, operation: string, maxCalls: number, windowMs: number): Promise<void> {
  const rateLimitRef = db.collection('rate_limits').doc(uid);
  const doc = await rateLimitRef.get();
  
  const now = Date.now();
  const timestamps = doc.exists ? (doc.data()?.[`${operation}Timestamps`] || []) : [];
  
  // Filter to window
  const recentCalls = timestamps.filter((ts: number) => now - ts < windowMs);
  
  if (recentCalls.length >= maxCalls) {
    throw new HttpsError('resource-exhausted', `Rate limit exceeded for ${operation}`);
  }
  
  // Update timestamps
  recentCalls.push(now);
  await rateLimitRef.set({ [`${operation}Timestamps`]: recentCalls }, { merge: true });
}
```

---

## Error Handling Strategy

### Error Categories and User Messages

| Error Type | User Message | Retry Strategy |
|------------|--------------|----------------|
| Network failure | "Koneksi terputus. Periksa internet Anda dan coba lagi." | Manual retry button |
| Rate limit exceeded | "Terlalu banyak permintaan. Tunggu [X detik] dan coba lagi." | Auto-retry with exponential backoff |
| Insufficient funds | "Koin tidak cukup untuk melakukan aksi ini." | No retry (user action required) |
| Invalid credentials | "Sesi kedaluwarsa. Silakan masuk kembali." | Redirect to Entry Gate |
| App Check failure | "Verifikasi keamanan gagal. Muat ulang halaman." | Page reload |
| Server validation error | "Skor tidak dapat diverifikasi oleh server." | No retry (suspicious run) |
| Duplicate submission | "Misi ini sudah difinalisasi." | No retry (idempotency) |
| General server error | "Terjadi kesalahan server. Coba lagi dalam beberapa saat." | Manual retry after delay |

### Client-Side Error Handling Patterns

```typescript
// Wrapper for Cloud Function calls with error handling
export async function callFunction<T>(
  fn: () => Promise<T>,
  operation: string
): Promise<{ success: true; data: T } | { success: false; error: string }> {
  try {
    const data = await fn();
    return { success: true, data };
  } catch (error) {
    console.error(`${operation} failed:`, error);
    
    if (error.code === 'functions/unauthenticated') {
      return { success: false, error: 'Sesi kedaluwarsa. Silakan masuk kembali.' };
    }
    
    if (error.code === 'functions/resource-exhausted') {
      return { success: false, error: 'Terlalu banyak permintaan. Tunggu sebentar dan coba lagi.' };
    }
    
    if (error.code === 'functions/failed-precondition') {
      return { success: false, error: 'Persyaratan tidak terpenuhi. Periksa status akun Anda.' };
    }
    
    if (error.code === 'unavailable') {
      return { success: false, error: 'Koneksi terputus. Periksa internet Anda dan coba lagi.' };
    }
    
    return { success: false, error: 'Terjadi kesalahan. Coba lagi dalam beberapa saat.' };
  }
}

// Usage example
const result = await callFunction(
  () => purchaseShip({ shipId: 'viper' }),
  'Ship Purchase'
);

if (!result.success) {
  showToast(result.error, 'error');
  return;
}

// Handle success
updateShipList(result.data);
```

### Checkpoint Failure Handling

Checkpoint submissions are **non-blocking** to gameplay:

```typescript
async function submitCheckpoint(snapshot: CheckpointSnapshot): Promise<void> {
  try {
    await submitRunCheckpoint({
      runId: gameState.runSession.runId,
      nonce: gameState.runSession.nonce,
      seq: ++gameState.runSession.checkpointSeq,
      snapshot,
    });
  } catch (error) {
    // Log but don't interrupt gameplay
    console.warn('Checkpoint submission failed:', error);
    // User continues playing normally
    // Server will rely on other checkpoints for validation
  }
}
```

---

## Testing Strategy

### Unit Tests

**Client-Side (`src/__tests__/`):**
- Authentication flow logic (session detection, redirect rules)
- Callsign validation regex and uniqueness check logic
- Profile data transformations (featuredShip calculation, collection counts)
- Error message mapping from Firebase error codes
- LocalStorage downgrade (verify only preferences remain)

**Server-Side (`functions/src/__tests__/`):**
- Balance constant derivation accuracy
- Validation pipeline individual checks
- Rate limiting logic (timestamp pruning, window calculations)
- Atomic transaction rollback scenarios
- Coin calculation and achievement evaluation

### Integration Tests (Emulator Suite)

**Authentication Scenarios:**
1. New Google login → cancel popup → zero Firestore documents created
2. New Google login → reach Callsign Setup → cancel → zero documents, auth.currentUser.delete() called
3. Guest sign-in → creates guest_XXXXXX profile atomically
4. Guest upgrade → Google credential already in use → modal displayed with correct options
5. Guest upgrade → complete → UID unchanged, displayName updated in leaderboard

**Economy Scenarios:**
1. Ship purchase with sufficient coins → atomic deduction and unlock
2. Ship purchase with insufficient coins → rejected, no state change
3. Revive with sufficient coins → atomic deduction, reviveUsed flag set
4. Duplicate revive call → rejected (reviveUsed=true check)
5. Achievement claim → coins added, claimedAchievements updated
6. Contract claim → reward banked, old contract removed, new generated

**Anti-Cheat Scenarios:**
1. Legitimate run with 2-minute pause → NOT flagged (serverDuration > timeSec is normal)
2. Duplicate finalizeRun call → rejected (status !== 'active')
3. Manipulated localStorage coins → ignored, cloud balance unchanged
4. Impossible score (100M in 10 seconds) → flagged, suspicious_runs entry created, leaderboard not updated
5. NaN/Infinity values in submission → rejected immediately
6. Kill rate exceeds spawn ceiling → flagged
7. Boss count exceeds timeline → flagged

**Leaderboard Scenarios:**
1. First-time high score → creates leaderboard/{uid} entry
2. Score improvement → updates existing entry
3. Guest appears in Top 10 with GUEST badge
4. Click leaderboard row → opens public profile modal
5. Player not in Top 10 → global rank calculated correctly

**Data Persistence:**
1. Guest plays, closes app, reopens → same Guest session, data intact
2. Google user changes callsign → Profile Pill, leaderboard, public profile all update
3. Codex discovery during run → finalizeRun merges into codexDiscovered
4. Reset Codex → clears discoveries, leaves coins/ships/scores untouched
5. Delete Account → wipes player data, removes leaderboard entry, redirects to Entry Gate

### Manual Testing Checklist

Provided in FIREBASE_SETUP.md with step-by-step scenarios covering:
- All authentication paths (Google, Guest, upgrade, credential conflicts)
- All economy operations (purchase, revive, claim)
- Run session lifecycle (start, checkpoint, finalize)
- UI integration (Hangar, Leaderboard, Profile, Debrief)
- Error handling (offline, rate limits, validation failures)
- Design system compliance visual inspection

---

## Performance Considerations

### Client Optimizations

1. **Lazy Load Firebase SDK**: Import Firebase modules only when authentication is required
2. **Debounced Uniqueness Checks**: 400ms debounce on callsign input to minimize Firestore reads
3. **Cached Leaderboard**: Client-side cache with manual refresh option (avoid refetch on every modal open)
4. **Optimistic UI Updates**: Immediately update local state after successful Cloud Function calls
5. **Checkpoint Throttling**: Maximum one checkpoint per 15 seconds during stable gameplay
6. **Minimal Checkpoint Data**: Only essential snapshot fields (score, kills, wave, sector, coins, timeSec)

### Server Optimizations

1. **Firestore Transactions**: Use batch writes where possible to reduce round-trips
2. **Index-Only Queries**: Leaderboard Top 10 query uses composite index (no document reads beyond 10)
3. **Lazy Profile Generation**: public_profiles/{uid} generated on-demand during first leaderboard entry
4. **Rate Limit Document Pruning**: Remove timestamps older than tracking window to prevent unbounded growth
5. **Checkpoint Array Limits**: Cap checkpoints array at 60 entries maximum
6. **Cloud Functions Cold Start**: Use Gen 2 functions with minimum instances for critical paths (startRun, finalizeRun)

### Firestore Read/Write Estimates

**Per User Session:**
- Login: 1 read (players/{uid})
- Hangar load: 1 read (players/{uid})
- Leaderboard view: 10 reads (top 10 entries) + 1 aggregation query (rank)
- Profile view: 1 read (public_profiles/{uid})
- Callsign uniqueness check: 1 read (usernames/{name}) per keystroke (debounced)

**Per Run:**
- Start: 2 writes (runs/{runId}, rate_limits/{uid})
- Checkpoints: ~4 writes per run (1 every 15s for 60s run)
- Revive: 1 write (players/{uid} coins update)
- Finalize: 3-5 writes (players, public_profiles, leaderboard, runs, possibly suspicious_runs)

**Cost Projection (1000 DAU, avg 5 runs/day):**
- Reads: ~15 per session + 10 per leaderboard view = ~50 reads/user/day = 50K reads/day
- Writes: ~8 per run × 5 runs = 40 writes/user/day = 40K writes/day
- Well within Spark plan limits initially; Blaze plan for Cloud Functions execution

---

## API Design (Cloud Functions)

### Authentication Functions

#### `initGuestProfile`

**Trigger:** Callable  
**Auth Required:** Yes (Anonymous)  
**Rate Limit:** None (idempotent)

**Request:**
```typescript
{} // No parameters (uses auth.uid)
```

**Response:**
```typescript
{
  success: boolean;
  displayName: string;
  avatarId: AvatarId;
}
```

**Logic:**
1. Check if players/{uid} already exists → return existing displayName (idempotent)
2. Generate unique guest_XXXXXX callsign (6 lowercase alphanumeric chars)
3. Atomic transaction:
   - Create usernames/{lower} reservation
   - Create players/{uid} with Guest defaults
   - Create public_profiles/{uid}
4. Return generated displayName and default avatarId

---

#### `completeGoogleProfile`

**Trigger:** Callable  
**Auth Required:** Yes (Google provider)  
**Rate Limit:** None (one-time operation)

**Request:**
```typescript
{
  callsign: string; // 3-16 chars, alphanumeric + underscore
  avatarId?: AvatarId; // Optional, defaults to 'alpha'
}
```

**Response:**
```typescript
{
  success: boolean;
  uid: string;
}
```

**Logic:**
1. Validate callsign format and no "guest_" prefix
2. Check auth token has 'google.com' provider
3. Atomic transaction:
   - Verify usernames/{callsign.toLowerCase()} not taken
   - Create usernames/{lower} reservation
   - Create players/{uid} with Google accountType, nameLocked=false
   - Create public_profiles/{uid}
4. Extract masked email from auth.token.email

---

#### `upgradeGuestToGoogle`

**Trigger:** Callable  
**Auth Required:** Yes (Guest with linked Google provider)  
**Rate Limit:** None (one-time operation)

**Request:**
```typescript
{
  callsign: string;
  avatarId?: AvatarId; // Optional, keeps existing if not provided
}
```

**Response:**
```typescript
{
  success: boolean;
}
```

**Logic:**
1. Validate auth.token contains 'google.com' provider
2. Verify players/{uid} has accountType='guest'
3. Validate new callsign format and uniqueness
4. Atomic transaction:
   - Delete old usernames/{oldGuestName} reservation
   - Create usernames/{newCallsign.toLowerCase()} reservation
   - Update players/{uid}: accountType='google', nameLocked=false, displayName, emailMasked
   - Update public_profiles/{uid}: accountType, displayName
   - If leaderboard/{uid} exists, update displayName and accountType
5. Preserve ALL existing data (coins, ships, colors, achievements, contracts, codex, stats)

---

#### `renamePilot`

**Trigger:** Callable  
**Auth Required:** Yes (Google only)  
**Rate Limit:** 5 seconds cooldown

**Request:**
```typescript
{
  newCallsign: string;
}
```

**Response:**
```typescript
{
  success: boolean;
  displayName: string;
}
```

**Logic:**
1. Verify accountType='google' and nameLocked=false
2. Check lastRenameAt + 5000ms < now
3. Validate newCallsign format and uniqueness
4. Atomic transaction:
   - Delete old usernames reservation
   - Create new reservation
   - Update players/{uid}: displayName, displayNameLower, lastRenameAt
   - Update public_profiles/{uid}: displayName
   - If leaderboard/{uid} exists, update displayName

---

#### `updateAvatar`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** None

**Request:**
```typescript
{
  avatarId: AvatarId;
}
```

**Response:**
```typescript
{
  success: boolean;
}
```

**Logic:**
1. Validate avatarId in AVATAR_IDS whitelist
2. Update players/{uid}.avatarId
3. Update public_profiles/{uid}.avatarId
4. If leaderboard/{uid} exists, update avatarId

---

### Economy Functions

#### `purchaseShip`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** None

**Request:**
```typescript
{
  shipId: ShipId;
}
```

**Response:**
```typescript
{
  success: boolean;
  newBalance: number;
  unlockedShips: ShipId[];
}
```

**Logic:**
1. Verify shipId in SHIPS array
2. Atomic transaction:
   - Check shipId not in unlockedShips
   - Check coins >= ship.price
   - Deduct price from coins
   - Add shipId to unlockedShips
   - Set selectedShipId = shipId
3. Return new balance and unlocked ships

---

#### `saveShipColors`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** None

**Request:**
```typescript
{
  shipId: ShipId;
  colors: [string, string, string]; // Hex color triplet
}
```

**Response:**
```typescript
{
  success: boolean;
}
```

**Logic:**
1. Verify shipId in unlockedShips
2. Validate each color matches /^#[0-9a-fA-F]{6}$/
3. Update players/{uid}.shipColors[shipId]
4. If shipId === featuredShip.shipId, update public_profiles/{uid}.featuredShip.colors

---

#### `selectShip`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** None

**Request:**
```typescript
{
  shipId: ShipId;
}
```

**Response:**
```typescript
{
  success: boolean;
}
```

**Logic:**
1. Verify shipId in unlockedShips
2. Update players/{uid}.selectedShipId

---

#### `resetCodex`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** None

**Request:**
```typescript
{} // No parameters
```

**Response:**
```typescript
{
  success: boolean;
}
```

**Logic:**
1. Update players/{uid}.codexDiscovered = []
2. Update public_profiles/{uid}.counts.codexDiscovered = 0
3. Do NOT modify coins, ships, achievements, leaderboard

---

#### `deleteAccountData`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** None (requires double confirmation)

**Request:**
```typescript
{} // No parameters
```

**Response:**
```typescript
{
  success: boolean;
}
```

**Logic:**
1. Atomic transaction:
   - Reset players/{uid} to initial state (coins=0, unlockedShips=['vanguard'], etc.)
   - Delete leaderboard/{uid} if exists
   - Update public_profiles/{uid} to reflect reset state
2. Keep username reservation (displayName unchanged)

---

### Run Session Functions

#### `startRun`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** 20 calls per 60 minutes

**Request:**
```typescript
{
  shipId: ShipId;
  gameVersion: string; // e.g., "1.0.0"
}
```

**Response:**
```typescript
{
  runId: string;
  nonce: string; // 32-char cryptographic random
  serverStartedAt: number; // Unix timestamp ms
}
```

**Logic:**
1. Check rate limit (20 per hour)
2. Verify shipId in unlockedShips
3. Close any existing run with status='active' for this uid (set status='abandoned')
4. Generate runId and cryptographic nonce
5. Create runs/{runId} document:
   ```typescript
   {
     status: 'active',
     uid,
     shipId,
     gameVersion,
     nonce,
     serverStartedAt: Date.now(),
     reviveUsed: false,
     checkpoints: []
   }
   ```
6. Return runId, nonce, serverStartedAt

---

#### `submitRunCheckpoint`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** None (non-blocking)

**Request:**
```typescript
{
  runId: string;
  nonce: string;
  seq: number; // Incrementing sequence number
  snapshot: {
    score: number;
    kills: number;
    wave: number;
    sector: number;
    coins: number;
    timeSec: number;
  };
}
```

**Response:**
```typescript
{
  success: boolean;
}
```

**Logic:**
1. Verify runs/{runId} exists and nonce matches
2. Verify status='active'
3. Verify seq > last checkpoint seq
4. Append snapshot to checkpoints array (max 60 entries)
5. If validation fails, return error but DON'T block client gameplay

---

#### `reviveRun`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** None

**Request:**
```typescript
{
  runId: string;
  nonce: string;
}
```

**Response:**
```typescript
{
  success: boolean;
  newBalance: number;
}
```

**Logic:**
1. Verify runs/{runId} exists and nonce matches
2. Verify status='active' and reviveUsed=false
3. Atomic transaction:
   - Check players/{uid}.coins >= 250
   - Deduct 250 from coins
   - Set runs/{runId}.reviveUsed = true
4. Return new balance

---

#### `finalizeRun`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** 25 calls per 60 minutes

**Request:**
```typescript
{
  runId: string;
  nonce: string;
  summary: {
    shipId: ShipId;
    score: number;
    timeSec: number;
    wave: number;
    sector: number;
    kills: number;
    enemies: number;
    bossKills: number;
    maxCombo: number;
    nearMisses: number;
    buffsPicked: number;
    coins: { base: number; crystal: number; boss: number; bonus: number; total: number };
    // ... all other run statistics
    codexDiscovered: string[];
  };
  endReason: 'death' | 'aborted' | 'restart';
}
```

**Response:**
```typescript
{
  success: boolean;
  flagged: boolean;
  balance: number;
  achievements: string[]; // Newly unlocked IDs
  contractsCompleted: string[]; // Completed contract UIDs
  globalRank: number | null;
  inTop10: boolean;
}
```

**Logic:**
1. Check rate limit (25 per hour)
2. Verify runs/{runId} exists and nonce matches
3. Verify status='active' (reject if 'finalized' → prevents replay attacks)
4. Calculate serverDuration = (now - serverStartedAt) / 1000
5. Run validation pipeline (see validators.ts section)
6. If validation fails:
   - Set runs/{runId}.status = 'flagged'
   - Create suspicious_runs/{runId} document
   - Return { flagged: true } without updating leaderboard or granting coins
7. If validation passes:
   - Atomic transaction:
     - Recalculate achievements (server-side evaluation, ignore client claims)
     - Recalculate contract progress (server-side, ignore client bonus)
     - Update players/{uid}: coins, achievements, contracts, codex, highScore, bestSector, all statistics
     - Update public_profiles/{uid}: statistics, featuredShip, counts
     - If score > current leaderboard/{uid}.score, update leaderboard entry
   - Calculate global rank (count docs with score > myScore)
   - Return validated results

---

### Reward Claim Functions

#### `claimAchievement`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** None

**Request:**
```typescript
{
  achievementId: string;
}
```

**Response:**
```typescript
{
  success: boolean;
  reward: number;
  newBalance: number;
}
```

**Logic:**
1. Verify achievementId in ACHIEVEMENTS array
2. Atomic transaction:
   - Check achievementId in achievements array
   - Check achievementId NOT in claimedAchievements array
   - Add reward to coins
   - Add achievementId to claimedAchievements
3. Return reward and new balance

---

#### `claimContract`

**Trigger:** Callable  
**Auth Required:** Yes  
**Rate Limit:** None

**Request:**
```typescript
{
  contractUid: string;
}
```

**Response:**
```typescript
{
  success: boolean;
  reward: number;
  newBalance: number;
  newContracts: ActiveContract[]; // Updated array with replacement contract
}
```

**Logic:**
1. Find contract in players/{uid}.contracts by uid
2. Verify contract.done = true and progress >= target
3. Atomic transaction:
   - Add contract.reward to coins
   - Remove completed contract from array
   - Generate new random contract
   - Add new contract to array (maintain exactly 3 contracts)
4. Return reward, new balance, and updated contracts array

---

## Deployment Architecture

### Environment Variables

**Client (`.env`):**
```bash
VITE_FIREBASE_API_KEY=<firebase-api-key>
VITE_FIREBASE_AUTH_DOMAIN=<project-id>.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=<project-id>
VITE_FIREBASE_STORAGE_BUCKET=<project-id>.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=<sender-id>
VITE_FIREBASE_APP_ID=<app-id>
VITE_FIREBASE_RECAPTCHA_SITE_KEY=<recaptcha-site-key>
VITE_USE_EMULATOR=false # true for local dev
```

**Functions (`.env` in functions/):**
```bash
ENFORCE_APP_CHECK=true # false for emulator/testing
```

### Firebase Project Configuration

**`firebase.json`:**
```json
{
  "hosting": {
    "public": "dist",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "rewrites": [
      { "source": "**", "destination": "/index.html" }
    ]
  },
  "functions": [
    {
      "source": "functions",
      "codebase": "default",
      "runtime": "nodejs20"
    }
  ],
  "firestore": {
    "rules": "firestore.rules",
    "indexes": "firestore.indexes.json"
  },
  "emulators": {
    "auth": { "port": 9099 },
    "functions": { "port": 5001 },
    "firestore": { "port": 8080 },
    "ui": { "enabled": true, "port": 4000 }
  }
}
```

**`firestore.indexes.json`:**
```json
{
  "indexes": [
    {
      "collectionGroup": "leaderboard",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "score", "order": "DESCENDING" },
        { "fieldPath": "updatedAt", "order": "ASCENDING" }
      ]
    }
  ],
  "fieldOverrides": []
}
```

### Deployment Steps

1. **Firebase Project Setup:**
   - Create project in Firebase Console
   - Enable Google Sign-In and Anonymous Auth
   - Add authorized domains (localhost, production domain)
   - Create Firestore in production mode
   - Upgrade to Blaze plan (required for Cloud Functions)
   - Configure budget alert (e.g., $25/month)

2. **App Check Setup:**
   - Register app in Firebase Console
   - Enable App Check with reCAPTCHA v3
   - Obtain site key → add to VITE_FIREBASE_RECAPTCHA_SITE_KEY
   - For local dev: generate debug token

3. **Deploy Rules and Indexes:**
   ```bash
   firebase deploy --only firestore:rules
   firebase deploy --only firestore:indexes
   ```

4. **Build and Deploy Functions:**
   ```bash
   cd functions
   npm install
   npm run build
   cd ..
   firebase deploy --only functions
   ```

5. **Build and Deploy Frontend:**
   ```bash
   npm run build
   firebase deploy --only hosting
   ```

---

## Migration Path from localStorage

### Downgrade Strategy (No Auto-Migration)

**localStorage Content BEFORE Integration:**
```json
{
  "nova_vanguard_save_v1": {
    "coins": 15000,
    "unlocked": ["vanguard", "viper", "titan"],
    "highScore": 125000,
    "achievements": ["first_kill", "combo_master"],
    "settings": { "muted": false, "volume": 0.8, ... }
  }
}
```

**localStorage Content AFTER Integration:**
```json
{
  "nova_vanguard_preferences_v1": {
    "muted": false,
    "volume": 0.8,
    "quality": "high",
    "shake": 1,
    "autoFire": true,
    "sensitivity": 1,
    "effects": "normal",
    "crosshair": true,
    "tacticalScan": true
  }
}
```

**Migration Logic:**
```typescript
// On first load after integration
export function migrateToCloudBackend(): void {
  const oldKey = 'nova_vanguard_save_v1';
  const newKey = 'nova_vanguard_preferences_v1';
  
  const oldData = localStorage.getItem(oldKey);
  if (!oldData) return;
  
  try {
    const parsed = JSON.parse(oldData);
    
    // Extract ONLY non-sensitive preferences
    const preferences = {
      muted: parsed.settings?.muted ?? false,
      volume: parsed.settings?.volume ?? 0.8,
      quality: parsed.settings?.quality ?? 'high',
      shake: parsed.settings?.shake ?? 1,
      autoFire: parsed.settings?.autoFire ?? true,
      sensitivity: parsed.settings?.sensitivity ?? 1,
      effects: parsed.settings?.effects ?? 'normal',
      crosshair: parsed.settings?.crosshair ?? true,
      tacticalScan: parsed.settings?.tacticalScan ?? true,
    };
    
    // Save preferences under new key
    localStorage.setItem(newKey, JSON.stringify(preferences));
    
    // Delete old key (coins, highScore, etc. are GONE from localStorage)
    localStorage.removeItem(oldKey);
    
    console.log('localStorage migrated to preferences-only storage');
  } catch (error) {
    console.error('Migration failed:', error);
    // Failsafe: just delete old key
    localStorage.removeItem(oldKey);
  }
}
```

**Important Notes:**
- **NO auto-transfer of coins, highScore, unlockedShips to new cloud accounts**
- Old data is intentionally discarded to prevent manipulation
- Users start fresh on cloud with VX-01 and 0 coins
- Only audio/graphics/control preferences are preserved
- This is a **security feature, not a bug**

---

## Conclusion

This design provides a comprehensive, secure, and maintainable architecture for Firebase integration into NOVA VANGUARD. Key highlights:

1. **Backend-Authoritative**: All economy and score mutations validated server-side
2. **Robust Anti-Cheat**: Multi-layered validation derived from actual game constants
3. **Minimal UI Impact**: Diff-only changes preserve existing design and functionality
4. **Type-Safe**: Full TypeScript coverage for client and server
5. **Performance-Conscious**: Optimized queries, caching, and minimal checkpoint data
6. **User-Friendly**: Clear error messages, graceful offline handling, smooth authentication flows
7. **Migration-Safe**: No auto-transfer prevents localStorage manipulation exploits

All existing gameplay mechanics (10 ships, 4 bosses, physics, achievements, contracts, Tactical Scan, Codex 3D viewer) remain unchanged. The integration adds cloud persistence, global leaderboards, and player profiles while maintaining the established Tactical Aerospace Telemetry design system.
