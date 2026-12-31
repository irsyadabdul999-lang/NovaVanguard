# Implementation Plan: Firebase Integration for NOVA VANGUARD

## Overview

This implementation plan converts NOVA VANGUARD from a localStorage-based system to a backend-authoritative Firebase architecture. The integration introduces Google/Guest authentication, cloud data persistence, global leaderboards, player profiles, and comprehensive anti-cheat validation while preserving all existing gameplay mechanics and the established design system.

The tasks are organized in dependency waves: infrastructure setup → backend implementation → frontend integration → UI components → testing. All 30 requirements from requirements.md are covered across 15 Cloud Functions, 6 Firestore collections, and multiple UI components.

## Tasks

- [x] 1. Firebase Project Infrastructure and Configuration
  - Set up Firebase project, enable services, configure environment
  - Create firebase.json, .firebaserc, firestore.rules, firestore.indexes.json
  - Configure Blaze plan, budget alerts, App Check with reCAPTCHA v3
  - Set up local emulator suite for development
  - Create .env.example with all VITE_FIREBASE_* variables
  - _Requirements: 26.1, 26.2, 26.3, 26.4, 26.5, 26.6, 26.7, 26.8, 26.9, 26.10_

- [x] 2. Backend Foundation - Firestore Schema and Security Rules
  - [x] 2.1 Implement Firestore Security Rules
    - Write security rules for players, public_profiles, leaderboard, usernames collections
    - Implement private read-only access for players/{uid}
    - Implement authenticated read-only access for public_profiles and leaderboard
    - Implement get-only access for usernames (prevent enumeration)
    - Add admin-only rules for runs, suspicious_runs, rate_limits
    - Add default deny-all fallback rule
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 7.14, 7.15_

  - [x] 2.2 Create Firestore Composite Indexes
    - Define composite index for leaderboard collection (score DESC, updatedAt ASC)
    - Add index definitions to firestore.indexes.json
    - _Requirements: 7.8, 26.6_

  - [x] 2.3 Create TypeScript Type Definitions for Firestore Documents
    - Define PlayerDocument interface with all 30+ fields
    - Define PublicProfileDocument interface (no sensitive data)
    - Define LeaderboardEntry interface
    - Define UsernameReservation interface
    - Define RunDocument and SuspiciousRunDocument interfaces
    - Define RateLimitDocument interface
    - Create shared types file (src/types/firebase.ts)
    - _Requirements: 7.2, 7.4, 7.6, 7.10, 7.11, 7.12, 7.13_

- [ ] 3. Backend Foundation - Balance Constants and Validation
  - [x] 3.1 Create Balance Constants Module (functions/src/balance.ts)
    - Derive MAX_KILLS_PER_SECOND from Spawner.ts spawn floor timings
    - Define BOSS_SPAWN_TIMELINE from Boss.ts and Spawner.ts
    - Define SCORE_CEILING_FORMULA from obstacles.ts, bosses.ts, buffs.ts
    - Define BUFF_MAX_STACKS and BUFF_MAX_DURATIONS from buffs.ts
    - Define SECTOR_TIMING_RANGES from sectors.ts
    - Define SHIP_UNLOCK_PRICES and SHIP_MAX_HP_VALUES from ships.ts
    - Define REVIVE_COST (250) and SCAN_REWARD (50) constants
    - Add VALIDATION_MARGIN (5-10%) to prevent false positives
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.15_

  - [x] 3.2 Implement Anti-Cheat Validation Pipeline (functions/src/validators.ts)
    - Create ValidationResult interface with valid, reasons, confidence fields
    - Implement validateRunSubmission function with 9 validation checks
    - Check 1: Basic data integrity (NaN/Infinity detection)
    - Check 2: Time consistency (speedhack detection with pause tolerance)
    - Check 3: Kill rate validation against spawn ceiling
    - Check 4: Boss count validation against timeline
    - Check 5: Score ceiling validation
    - Check 6: Coin breakdown validation
    - Check 7: Sector/wave consistency validation
    - Check 8: Buff validation (stacks and durations)
    - Check 9: Checkpoint consistency validation
    - _Requirements: 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12, 11.13, 11.14, 11.15, 11.16, 11.17, 11.18_

- [ ] 4. Cloud Functions - Authentication Module
  - [x] 4.1 Create Authentication Middleware and Utilitieskem
    - Implement validateAuth helper for extracting uid from context
    - Implement checkRateLimit helper with timestamp pruning
    - Create username generation utility (guest_XXXXXX format)
    - Create masked email utility for privacy
    - Create callsign validation utility (regex, uniqueness, guest_ prefix check)
    - _Requirements: 1.7, 1.8, 2.3, 2.4, 14.1, 14.2, 14.3, 14.4, 14.5, 15.1, 15.2, 15.7_

  - [ ] 4.2 Implement initGuestProfile Cloud Function
    - Check if players/{uid} already exists (idempotent)
    - Generate unique guest_XXXXXX callsign with collision detection
    - Create atomic transaction: usernames, players, public_profiles
    - Set accountType 'guest', nameLocked true, default avatar
    - Initialize economy with 0 coins and VX-01 ship unlocked
    - Return displayName and avatarId
    - _Requirements: 1.6, 1.7, 1.8, 1.9, 1.10_

  - [ ] 4.3 Implement completeGoogleProfile Cloud Function
    - Validate callsign format and uniqueness
    - Verify auth token has 'google.com' provider
    - Atomic transaction: reserve username, create players and public_profiles
    - Set accountType 'google', nameLocked false
    - Extract and mask email from auth token
    - _Requirements: 2.7, 2.9, 2.10_

  - [ ] 4.4 Implement upgradeGuestToGoogle Cloud Function
    - Verify auth token contains 'google.com' provider
    - Verify existing players/{uid} has accountType 'guest'
    - Validate new callsign format and uniqueness
    - Atomic transaction: delete old username, create new, update all docs
    - Update players, public_profiles, and leaderboard (if exists)
    - Preserve ALL existing data (coins, ships, achievements, etc.)
    - _Requirements: 2.11, 2.12, 2.13, 2.14, 2.15_

  - [ ] 4.5 Implement renamePilot Cloud Function
    - Verify accountType 'google' and nameLocked false
    - Check 5-second cooldown since lastRenameAt
    - Validate new callsign (format, uniqueness, not guest_ prefix)
    - Atomic transaction: move username reservation, update all docs
    - Update players, public_profiles, leaderboard displayName
    - _Requirements: 5.6, 5.7, 5.8, 5.9, 5.10, 15.4_

  - [ ] 4.6 Implement updateAvatar Cloud Function
    - Validate avatarId against whitelist of 6 avatars
    - Update avatarId in players, public_profiles, leaderboard
    - _Requirements: 4.5, 4.6_

- [ ] 5. Cloud Functions - Run Session Module
  - [⏳] 5.1 Implement startRun Cloud Function
    - Check rate limit (20 calls per 60 minutes)
    - Verify shipId exists in unlockedShips array
    - Close any existing active run for this uid
    - Generate cryptographic random 32-character nonce
    - Create runs/{runId} with status 'active', nonce, timestamps
    - Return runId, nonce, serverStartedAt
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.10, 15.2_

  - [ ] 5.2 Implement submitRunCheckpoint Cloud Function
    - Verify runId exists and nonce matches
    - Verify run status is 'active'
    - Verify sequence number is greater than previous checkpoint
    - Append snapshot to checkpoints array (limit to 60 entries)
    - Handle failures gracefully without blocking gameplay
    - _Requirements: 9.4, 9.5, 9.6, 9.7, 9.8_

  - [ ] 5.3 Implement reviveRun Cloud Function
    - Verify runId exists and nonce matches
    - Verify run status 'active' and reviveUsed false
    - Atomic transaction: check coins >= 250, deduct, set reviveUsed
    - Return new coin balance
    - Handle insufficient funds error
    - _Requirements: 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10_

  - [ ] 5.4 Implement finalizeRun Cloud Function
    - Check rate limit (25 calls per 60 minutes)
    - Verify runId exists and nonce matches
    - Verify status 'active' (reject duplicates to prevent replay attacks)
    - Calculate serverDuration from timestamps
    - Run complete validation pipeline (all 9 checks)
    - If flagged: create suspicious_runs entry, don't update leaderboard
    - If valid: atomic update players, public_profiles, leaderboard
    - Recalculate achievements and contracts server-side
    - Calculate global rank and Top 10 status
    - Return validated results
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6-27, 15.3_

- [ ] 6. Cloud Functions - Economy Module
  - [ ] 6.1 Implement purchaseShip Cloud Function
    - Verify shipId exists in SHIPS array
    - Verify shipId not already in unlockedShips
    - Atomic transaction: check coins >= price, deduct, add to unlocked, set selected
    - Return new balance and unlocked ships array
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5_

  - [ ] 6.2 Implement saveShipColors Cloud Function
    - Verify shipId exists in unlockedShips
    - Validate each color matches /^#[0-9a-fA-F]{6}$/ pattern
    - Update shipColors field in players/{uid}
    - If featuredShip, update public_profiles colors too
    - _Requirements: 13.6, 13.7, 13.8, 13.9_

  - [ ] 6.3 Implement selectShip Cloud Function
    - Verify shipId exists in unlockedShips
    - Update selectedShipId in players/{uid}
    - _Requirements: 13.10, 13.11, 13.12_

  - [ ] 6.4 Implement claimAchievement Cloud Function
    - Verify achievementId in ACHIEVEMENTS array
    - Atomic transaction: check in achievements, not in claimed, add reward to coins
    - Add to claimedAchievements array
    - Return reward and new balance
    - _Requirements: 23.6, 23.7_

  - [ ] 6.5 Implement claimContract Cloud Function
    - Find contract by uid in contracts array
    - Verify contract.done true and progress >= target
    - Atomic transaction: add reward, remove contract, generate new one
    - Maintain exactly 3 contracts
    - Return reward, balance, and new contracts array
    - _Requirements: 24.4, 24.5, 24.6, 24.13_

  - [ ] 6.6 Implement resetCodex Cloud Function
    - Clear codexDiscovered array in players/{uid}
    - Update counts.codexDiscovered in public_profiles
    - Do NOT modify coins, ships, achievements, leaderboard
    - _Requirements: 13.13, 13.14, 13.15, 25.9, 25.10_

  - [ ] 6.7 Implement deleteAccountData Cloud Function
    - Atomic transaction: reset players to initial state (coins=0, only VX-01)
    - Delete leaderboard/{uid} entry if exists
    - Update public_profiles to reflect reset
    - Keep username reservation intact
    - _Requirements: 13.16, 13.17, 13.18, 13.19, 22.9, 22.10_

- [ ] 7. Frontend Foundation - Firebase Client SDK
  - [x] 7.1 Create Firebase Configuration Module (src/lib/firebase.ts)
    - Import and initialize Firebase app with config from env variables
    - Initialize Auth, Firestore, Functions services
    - Configure GoogleAuthProvider
    - Initialize App Check with reCAPTCHA v3 (production) or debug token (dev)
    - Connect to emulators when VITE_USE_EMULATOR is true
    - Export app, auth, db, functions, googleProvider instances
    - _Requirements: 14.1, 14.2, 14.10, 26.11, 26.12, 26.13_

  - [ ] 7.2 Create Cloud Functions API Client (src/lib/api.ts)
    - Define TypeScript interfaces for all Cloud Function requests/responses
    - Create httpsCallable wrappers for all 15 functions
    - Export: startRun, submitRunCheckpoint, reviveRun, finalizeRun
    - Export: purchaseShip, saveShipColors, selectShip
    - Export: initGuestProfile, completeGoogleProfile, upgradeGuestToGoogle
    - Export: renamePilot, updateAvatar
    - Export: claimAchievement, claimContract, resetCodex, deleteAccountData
    - _Requirements: All Cloud Function requirements_

  - [ ] 7.3 Create Error Handling Utilities (src/lib/errors.ts)
    - Create callFunction wrapper with error handling
    - Map Firebase error codes to user-friendly Indonesian messages
    - Handle: unauthenticated, resource-exhausted, failed-precondition, unavailable
    - Create toast/banner display utilities for errors
    - _Requirements: 15.5, 15.6, 22.11, 22.12, 22.15_

  - [x] 7.4 Migrate localStorage to Preferences-Only
    - Create migration function to downgrade localStorage
    - Extract only non-sensitive preferences: muted, volume, quality, shake, autoFire, sensitivity, effects, crosshair, tacticalScan
    - Delete old save key with coins, highScore, unlockedShips
    - Create new preferences key
    - Add migration call to app initialization
    - _Requirements: 1.14, 1.15, 26.14, 26.15, 26.16, 26.17, 26.18, 26.19, 26.20_

- [ ] 8. UI Components - Pilot Avatar System
  - [x] 8.1 Create Pilot Avatar SVG Components (src/ui/PilotAvatar.tsx)
    - Design 6 distinct avatar SVGs in Tactical Aerospace Telemetry style
    - Use monochrome slate base (#7C8C9F) with ice-cyan accents (#73B3CE)
    - Create helmet silhouettes, insignia, tactical symbols
    - Support 3 sizes: 24px (small), 48px (medium), 96px (large)
    - Export AvatarId type: 'alpha' | 'bravo' | 'charlie' | 'delta' | 'echo' | 'foxtrot'
    - Export AVATAR_IDS array
    - _Requirements: 4.1, 4.2, 4.3, 4.8_

- [ ] 9. UI Components - Entry Gate and Authentication
  - [ ] 9.1 Create Entry Gate Component (src/ui/EntryGate.tsx)
    - Design centered matte panel over starfield/3D background
    - Add NOVA VANGUARD title (Barlow Condensed 700)
    - Add chamfer ice-cyan "MASUK DENGAN GOOGLE" button
    - Add outlined "MAIN SEBAGAI GUEST" button
    - Display honest descriptions for each option
    - Handle onGoogleSignIn and onGuestSignIn callbacks
    - Display loading state during authentication
    - Handle popup canceled/closed gracefully
    - _Requirements: 1.1, 1.2, 1.3, 1.4_

  - [ ] 9.2 Create Callsign Setup Component (src/ui/CallsignSetup.tsx)
    - Create modal/screen with two modes: 'new-google' | 'upgrade-guest'
    - Add monospace callsign input with real-time validation
    - Implement 400ms debounced uniqueness check via usernames collection
    - Validate: 3-16 chars, alphanumeric + underscore, no "guest_" prefix
    - Display emerald checkmark (valid) or coral warning (invalid/taken)
    - Add rules summary section
    - Add avatar picker showing all 6 avatars
    - Add chamfer "KONFIRMASI CALLSIGN" button (enabled when valid)
    - Add outlined "BATAL & KELUAR" button
    - Display warning about cancellation creating zero DB records
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.16, 2.17, 2.18, 2.19_

  - [ ] 9.3 Implement Authentication Flow Logic in App.tsx
    - Detect Firebase auth state on app load
    - Route to Entry Gate when no session exists
    - Handle case: has session, no player doc → Callsign Setup
    - Handle case: has session, guest with google provider → Callsign Setup (upgrade mode)
    - Handle case: has session, has player doc → load data, enter Hangar
    - Implement Google sign-in with popup
    - Implement Guest sign-in with initGuestProfile call
    - Handle popup canceled/closed without errors
    - Implement completeGoogleProfile call after Callsign Setup
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.11, 1.12, 1.13, 2.7, 2.18, 2.19_

  - [ ] 9.4 Implement Guest Upgrade Flow
    - Add "HUBUNGKAN AKUN GOOGLE" button in Guest profile
    - Implement linkWithPopup with GoogleAuthProvider
    - Handle successful linking → redirect to Callsign Setup (upgrade mode)
    - Handle credential-already-in-use error → show modal with 2 options
    - Modal option 1: "Pindah ke Akun Google Tersebut" → signInWithCredential
    - Modal option 2: "Tetap di Akun Guest" → dismiss modal
    - Handle popup canceled → return to profile without error
    - Implement upgradeGuestToGoogle call after Callsign Setup
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 2.11-15_

- [ ] 10. UI Components - Leaderboard
  - [ ] 10.1 Create Leaderboard Component (src/ui/Leaderboard.tsx)
    - Create modal with header "LEADERBOARD GLOBAL — TOP 10 PILOT"
    - Query leaderboard collection: orderBy score DESC, updatedAt ASC, limit 10
    - Create table with columns: # | Pilot | Pesawat Andalan | Sektor/Wave | Waktu | Skor
    - Pilot column: avatar 24px + callsign + GUEST badge if accountType 'guest'
    - Apply rank colors: #1 muted gold, #2 silver, #3 bronze, 4-10 default
    - Highlight current user row with --bg-elevated + "(KAMU)" label
    - Calculate player global rank if not in Top 10: getCountFromServer(score > myScore) + 1
    - Display rank row below table when player not in Top 10
    - Handle loading, empty, offline/error states with refresh button
    - Implement click row → open ProfileModal (public mode)
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10, 16.11, 16.12, 16.13, 16.14, 16.15_

- [ ] 11. UI Components - Profile Modal
  - [ ] 11.1 Create Profile Modal Component (src/ui/Profile.tsx)
    - Create modal with two modes: 'public' | 'private'
    - Implement public mode layout: left column (avatar, callsign, badge, rank, join date)
    - Implement right column sections: Statistik Tempur, Pesawat Andalan, Progres Koleksi
    - Calculate featuredShip from shipRunCounts (highest usage)
    - Render ship thumbnail with custom colors
    - Create 3 progress bars: Armada X/10, Codex X/16, Achievement X/25
    - Handle profile not found and network errors
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11, 17.12_

  - [ ] 11.2 Implement Private Profile Features
    - Add avatar picker showing all 6 avatars with selection
    - Implement updateAvatar call on avatar selection
    - Create STATUS AKUN section for Guest: linking CTA + disabled rename
    - Create STATUS AKUN section for Google: masked email + rename input + Save + Keluar
    - Implement callsign rename with real-time uniqueness check
    - Implement renamePilot call on Save button
    - Implement sign out flow on Keluar button
    - Update Profile Pill immediately after successful rename
    - Display all public mode content plus private features
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9, 18.10, 18.11, 18.12, 18.13, 18.14, 5.1-12_

- [ ] 12. UI Integration - Hangar Modifications
  - [ ] 12.1 Update Hangar Top Bar Navigation
    - Remove "Riwayat" button and modal completely
    - Rearrange navigation: [Leaderboard] [Achievement] [Katalog] | [Settings icon] [Profile Pill]
    - Create Profile Pill component: avatar 24px + callsign + status dot
    - Status dot: emerald for Google, amber for Guest
    - Connect Profile Pill click → open ProfileModal (private mode)
    - Connect Leaderboard button → open LeaderboardModal
    - _Requirements: 19.1, 19.2, 19.3, 19.13, 19.14_

  - [ ] 12.2 Connect Hangar Ship Purchase to Backend
    - Connect "BELI" button click → purchaseShip Cloud Function call
    - Display loading state on button during purchase
    - Reload ship list and update coin display on success
    - Display "Kurang N koin" message when insufficient funds
    - Prevent duplicate clicks by disabling button during operation
    - _Requirements: 19.7, 19.8, 19.11, 19.12, 13.1-5_

  - [ ] 12.3 Connect Hangar Ship Customization to Backend
    - Connect "Simpan" button in Cat tab → saveShipColors Cloud Function call
    - Display loading state during save
    - Update 3D preview immediately after successful save
    - Preserve existing color picker UI unchanged
    - _Requirements: 19.9, 19.11, 19.12, 13.6-9_

  - [ ] 12.4 Connect Hangar Mission Start to Backend
    - Connect "MULAI MISI" button → startRun Cloud Function call
    - Wait for startRun response before launching gameplay
    - Store runId, nonce, serverStartedAt in game state
    - Display loading state during startRun call
    - Handle rate limit errors gracefully
    - _Requirements: 19.10, 19.11, 19.12, 8.1-10_

- [ ] 13. UI Integration - Gameplay and HUD
  - [ ] 13.1 Integrate Run Session State in GameEngine
    - Add runSession object to GameEngine state
    - Store runId, nonce, serverStartedAt, checkpointSeq, lastCheckpointTime
    - Initialize runSession after successful startRun
    - Preserve all existing game mechanics unchanged
    - _Requirements: 20.1_

  - [ ] 13.2 Implement Checkpoint Submission Logic
    - Submit checkpoint every 15 seconds of gameplay
    - Submit checkpoint on boss defeat event
    - Submit checkpoint on sector change event
    - Submit checkpoint on wave event end
    - Include: runId, nonce, seq (incrementing), snapshot (score, kills, wave, sector, coins, timeSec)
    - Handle failures gracefully without blocking gameplay
    - Log errors but continue playing normally
    - _Requirements: 20.2, 20.3, 20.4, 20.5, 20.6, 9.1-10_

  - [ ] 13.3 Integrate Revive Flow with Backend
    - Replace immediate HP restoration with reviveRun Cloud Function call
    - Display loading state on REVIVE button during call
    - Show insufficient funds message if server rejects (coins < 250)
    - Restore HP to 50% and trigger shockwave effect on success
    - Update coin display with new balance from server
    - Preserve Omega ship's free Emergency Revive (client-side)
    - Prevent multiple simultaneous calls by disabling button
    - _Requirements: 20.10, 20.11, 10.1-12_

  - [ ] 13.4 Integrate Pause Menu with Finalization
    - Show confirmation dialog on "Kembali ke Hangar" or "Ulangi Misi"
    - Display message: progress will be saved without revive offer
    - Call finalizeRun with appropriate endReason on confirmation
    - Pass endReason: 'aborted' for Hangar, 'restart' for retry, 'death' for HP=0
    - Preserve existing pause screen layout unchanged
    - _Requirements: 20.9, 20.10, 20.11_

  - [ ] 13.5 Preserve Existing HUD and Game Mechanics
    - Verify HUD layout unchanged: hull, shield, score, combo, wave, sector, coins, skills, buffs, boss bar
    - Verify touch controls unchanged: joystick, SKILL, DASH buttons
    - Verify weapon reticle system unchanged
    - Verify Tactical Scan callouts unchanged
    - Verify physics, collision, buff system unchanged
    - Verify achievement evaluation logic unchanged
    - _Requirements: 20.7, 20.8, 20.12, 20.13, 20.14, 20.15_

- [ ] 14. UI Integration - Debrief Screen
  - [ ] 14.1 Update Debrief Screen with Server Results
    - Remove local "TOP 5 #X" badge completely
    - Display "Memverifikasi skor..." loading message during finalizeRun
    - Display server-returned coin breakdown (base, crystal, boss, bonus)
    - Display achievement and contract rewards with "KLAIM" buttons
    - Display "#X GLOBAL" or "MASUK TOP 10" badge when applicable
    - Display neutral message for flagged runs: "Skor tidak dapat diverifikasi oleh server"
    - Clamp unlock progress bar to 100%: Math.min(100, (coins / nextShipPrice) * 100)
    - Preserve existing screen layout and styling unchanged
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.7, 21.8, 21.9, 21.10, 21.14, 21.15_

  - [ ] 14.2 Implement Claim Buttons in Debrief
    - Add "KLAIM" buttons next to achievements completed during run
    - Add "KLAIM" buttons next to contracts completed during run
    - Connect achievement claim → claimAchievement Cloud Function
    - Connect contract claim → claimContract Cloud Function
    - Update coin display immediately after successful claim
    - Change button to "DIKLAIM" label with emerald color after claim
    - _Requirements: 21.6, 21.7, 23.6, 23.7, 24.4, 24.5_

  - [ ] 14.3 Connect Debrief Actions to Backend
    - Connect "MAIN LAGI" → startRun with same ship before launching gameplay
    - Connect "KE HANGAR" → navigate to Hangar and reload player state
    - _Requirements: 21.12, 21.13_

- [ ] 15. UI Integration - Settings Screen
  - [ ] 15.1 Connect Settings Data Operations to Backend
    - Connect "Reset Data Scan / Codex" → resetCodex Cloud Function
    - Add confirmation dialog warning only codex will be cleared
    - Display success toast after resetCodex completes
    - Connect "Hapus Seluruh Progres" → deleteAccountData Cloud Function
    - Add double confirmation dialog warning all data will be deleted
    - Navigate to Entry Gate after successful deletion
    - Display loading states during async operations
    - Prevent double-clicks by disabling buttons during operations
    - Preserve existing Settings layout and sections unchanged
    - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8, 22.9, 22.10, 22.11, 22.12, 22.13_

  - [ ] 15.2 Verify localStorage Preferences Persistence
    - Verify Audio preferences (muted, volume) stored in localStorage
    - Verify Visual preferences (quality, shake, effects) stored in localStorage
    - Verify Gameplay preferences (autoFire, sensitivity, crosshair, tacticalScan) stored in localStorage
    - Verify no sensitive data (coins, ships, scores) in localStorage
    - _Requirements: 22.2, 22.3, 1.14_

- [ ] 16. UI Integration - Achievement and Contract Systems
  - [ ] 16.1 Update Achievement List with Claim Functionality
    - Display 25 achievements with icons, titles, descriptions, rewards, progress bars
    - Extend progress bar full width to right edge
    - Display progress: "current / target · scope" (Akumulasi/Rekor/Saat ini)
    - Display chamfer outlined amber "KLAIM +N" button when unlocked but not claimed
    - Connect "KLAIM" button → claimAchievement Cloud Function
    - Change button to emerald "DIKLAIM" label after claim
    - Update coin display after successful claim
    - Display amber coin dot badge on navigation when pending claims exist
    - Preserve existing achievement list filtering and UI design
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.7, 23.8, 23.9, 23.10, 23.14, 23.15_

  - [ ] 16.2 Update Contract System with Claim Functionality
    - Display 3 active contracts from players/{uid} document
    - Extend progress bar full width to right edge
    - Display progress: "current / target · Akumulasi or Per Run"
    - Display chamfer outlined amber "KLAIM +N" button when complete
    - Connect "KLAIM" button → claimContract Cloud Function
    - Update contracts display with new contract from server
    - Update coin display after successful claim
    - Display contracts in Pause sidebar with live progress
    - Display amber coin dot badge on Kontrak tab when pending claims exist
    - Preserve existing contract UI design
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 24.9, 24.10, 24.11, 24.12_

- [ ] 17. UI Integration - Codex Discovery System
  - [ ] 17.1 Integrate Codex with Cloud Persistence
    - Update codexDiscovered array in memory on first encounter
    - Continue granting 50 coin Scan_Reward during run
    - Submit codex discoveries in finalizeRun summary
    - Query players/{uid} codexDiscovered to determine locked/unlocked entries
    - Query stats.bossVariantKills for boss variant unlock status
    - Query stats.bossTierKills for boss MK tier unlock status
    - Verify resetCodex clears only codexDiscovered (not coins/ships/scores)
    - Calculate "X / Y Ditemukan" from codexDiscovered array length
    - Preserve existing Codex 3D viewer and hologram rendering
    - Preserve Tactical Scan gating system unchanged
    - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.8, 25.9, 25.10, 25.11, 25.12, 25.13, 25.14_

- [ ] 18. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 19. Documentation and Deployment Setup
  - [x] 19.1 Create FIREBASE_SETUP.md Guide
    - Write Firebase project creation instructions
    - Document enabling Google Sign-In and Anonymous Auth
    - Document adding authorized domains (localhost, production)
    - Document creating Firestore database in production mode
    - Document upgrading to Blaze plan requirement for Cloud Functions
    - Document configuring budget alert (e.g., $25/month)
    - Document App Check setup with reCAPTCHA v3
    - Document generating App Check debug token for local dev
    - Document deploy commands for rules, indexes, functions, hosting
    - Document emulator suite setup and usage
    - Create manual testing checklist with 20+ scenarios
    - _Requirements: 26.21, 26.22, 26.23, 26.24, 26.25, 26.26, 26.27, 26.28, 26.29, 26.30_

  - [ ] 19.2 Verify Build and Deploy Scripts
    - Test frontend build: npm run build
    - Test backend build: npm --prefix functions run build
    - Verify TypeScript compilation succeeds without errors
    - Verify Vite build produces clean bundle
    - Test firebase deploy commands
    - Verify no hardcoded secrets in codebase
    - _Requirements: 26.11, 26.12, 26.13_

  - [ ] 19.3 Update DESIGN.md with New Components
    - Add Entry Gate component documentation
    - Add Callsign Setup component documentation
    - Add Leaderboard component documentation
    - Add Profile Modal component documentation
    - Add Pilot Avatar component documentation
    - Document new tokens and patterns used
    - Preserve existing design system documentation unchanged
    - _Requirements: Design system compliance_

- [ ] 20. Final Integration Testing and Verification
  - [ ] 20.1 Test Authentication Flows
    - Test new Google login → cancel popup → zero DB records
    - Test new Google login → complete callsign → profile created
    - Test new Google login → cancel at callsign → zero DB records
    - Test Guest sign-in → profile created with guest_XXXXXX
    - Test Guest upgrade → Google credential already in use → modal displayed
    - Test Guest upgrade → complete → UID unchanged, data preserved, name updated in leaderboard
    - Test popup canceled during link → Guest account unchanged
    - _Requirements: All authentication requirements_

  - [ ] 20.2 Test Economy Operations
    - Test ship purchase with sufficient coins → atomic deduction and unlock
    - Test ship purchase with insufficient coins → rejected
    - Test save ship colors → updated in Firestore
    - Test revive with sufficient coins → atomic deduction
    - Test revive with insufficient coins → error message
    - Test achievement claim → coins added
    - Test contract claim → reward banked, new contract generated
    - Test resetCodex → only codex cleared
    - Test deleteAccountData → all data wiped, redirected to Entry Gate
    - _Requirements: All economy requirements_

  - [ ] 20.3 Test Run Session Lifecycle
    - Test startRun → runId and nonce returned
    - Test checkpoint submission during gameplay
    - Test finalizeRun with valid data → leaderboard updated
    - Test finalizeRun with duplicate call → rejected
    - Test run with 2-minute pause → NOT flagged (serverDuration > timeSec is normal)
    - Test manipulated localStorage coins → ignored, cloud balance unchanged
    - Test impossible score → flagged, suspicious_runs entry created
    - Test NaN/Infinity values → rejected immediately
    - _Requirements: All run session and anti-cheat requirements_

  - [ ] 20.4 Test Leaderboard and Profile
    - Test leaderboard Top 10 display
    - Test global rank calculation for player not in Top 10
    - Test click leaderboard row → public profile modal opens
    - Test public profile displays correct stats and featured ship
    - Test private profile avatar picker updates avatar
    - Test Google account callsign rename with uniqueness check
    - Test Guest profile shows linking CTA
    - _Requirements: All leaderboard and profile requirements_

  - [ ] 20.5 Test UI Integration
    - Test Hangar shows Profile Pill with correct avatar and status dot
    - Test Hangar ship purchase updates coin display
    - Test gameplay checkpoint submission doesn't block play
    - Test Debrief shows server-validated results
    - Test Debrief claim buttons update coins
    - Test Settings reset/delete operations
    - Test all existing game mechanics unchanged (physics, bosses, achievements)
    - _Requirements: All UI integration requirements_

  - [ ] 20.6 Test Error Handling
    - Test offline/network error displays user-friendly messages
    - Test rate limit error displays appropriate message
    - Test App Check failure handled gracefully
    - Test Firebase errors mapped to Indonesian messages
    - _Requirements: All error handling requirements_

- [ ] 21. Final Checkpoint - Complete verification
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- All Cloud Functions use TypeScript with Node.js 20 runtime
- Security rules enforce backend-authoritative architecture (client write access denied)
- Anti-cheat validation derived from actual game constants with safety margins
- No auto-migration of localStorage data to prevent manipulation exploits
- Checkpoint submission is non-blocking to avoid disrupting gameplay
- All UI changes are diff-only to preserve existing design and functionality
- Guest accounts can enter leaderboard and be upgraded to Google accounts with UID preservation
- Global rank calculation uses efficient getCountFromServer for players outside Top 10
- Featured ship calculation uses shipRunCounts from player statistics
- Rate limits prevent abuse while allowing legitimate rapid gameplay

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3"] },
    { "id": 2, "tasks": ["3.1", "3.2"] },
    { "id": 3, "tasks": ["4.1", "7.1", "7.4", "8.1"] },
    { "id": 4, "tasks": ["4.2", "4.3", "4.4", "4.5", "4.6", "7.2", "7.3"] },
    { "id": 5, "tasks": ["5.1", "5.2", "5.3", "9.1", "9.2"] },
    { "id": 6, "tasks": ["5.4", "6.1", "6.2", "6.3", "6.4", "6.5", "6.6", "6.7", "9.3", "9.4"] },
    { "id": 7, "tasks": ["10.1", "11.1", "11.2"] },
    { "id": 8, "tasks": ["12.1", "12.2", "12.3", "12.4"] },
    { "id": 9, "tasks": ["13.1", "13.2", "13.3", "13.4", "13.5"] },
    { "id": 10, "tasks": ["14.1", "14.2", "14.3"] },
    { "id": 11, "tasks": ["15.1", "15.2", "16.1", "16.2", "17.1"] },
    { "id": 12, "tasks": ["19.1", "19.2", "19.3"] },
    { "id": 13, "tasks": ["20.1", "20.2", "20.3", "20.4", "20.5", "20.6"] }
  ]
}
```
