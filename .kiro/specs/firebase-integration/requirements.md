# Requirements Document

## Introduction

This document specifies the requirements for integrating Firebase backend services (Authentication, Firestore, Cloud Functions v2, and App Check) into the NOVA VANGUARD 3D space shooter web application. The integration establishes a backend-authoritative architecture for anti-cheat enforcement, user accounts (Google Sign-In and Guest), cloud data persistence, global leaderboards, and player profiles.

The existing game currently stores all data in localStorage. This integration will migrate sensitive data (coins, ships, scores, achievements) to a cloud backend while preserving existing gameplay mechanics, design system, and user experience patterns. Non-sensitive preferences (audio, graphics settings, control preferences) will remain in localStorage.

## Glossary

- **Firebase_Auth**: Firebase Authentication service managing user identity and sessions
- **Firestore**: Firebase NoSQL database storing player data, profiles, and leaderboard entries
- **Cloud_Functions**: Firebase Cloud Functions v2 providing backend-authoritative validation and economy mutations
- **App_Check**: Firebase App Check service providing reCAPTCHA v3 attestation to prevent unauthorized access
- **Google_Account**: User account authenticated via Google Sign-In OAuth provider
- **Guest_Account**: User account authenticated via Firebase Anonymous Authentication
- **Callsign**: Unique player display name (3–16 alphanumeric characters plus underscore)
- **Backend_Authoritative**: Architecture pattern where server validates all economy mutations and score submissions
- **Run_Session**: Single gameplay mission from launch to finalization with server-issued token and nonce
- **Ship_Colors**: Tuple of three hex color codes representing ship body, accent, and glow zones
- **Leaderboard_Entry**: Public record of player's highest score with associated metadata
- **Public_Profile**: Publicly visible player statistics and collection progress
- **Private_Document**: Player's full state document readable only by the owner
- **Avatar_Id**: Identifier for one of six built-in SVG pilot avatar designs
- **Rate_Limit**: Server-side throttling mechanism preventing abuse of Cloud Functions endpoints
- **Suspicious_Run**: Run flagged by server validation for mathematical inconsistency or impossible values
- **Top_10**: Global leaderboard showing the ten highest scores of all time
- **UI_Diff**: Minimal change to existing UI component (addition, removal, or replacement of specific elements)
- **Entry_Gate**: Initial authentication screen shown when no Firebase session exists
- **Callsign_Setup**: Modal screen for creating unique display name for new Google accounts or Guest upgrades
- **Pilot_Avatar**: SVG-based avatar icon in Tactical Aerospace Telemetry design style
- **Status_Dot**: Visual indicator showing account type (emerald for Google, amber for Guest)
- **Upgrade_Flow**: Process converting Guest account to Google account while preserving all progress
- **Username_Reservation**: Firestore document ensuring callsign uniqueness across all accounts
- **Account_Linking**: Firebase Auth operation connecting Google credential to existing Anonymous user
- **Idempotent**: Operation that produces same result when called multiple times with same parameters
- **Run_Token**: Server-issued identifier and cryptographic nonce validating run session authenticity
- **Checkpoint**: Periodic snapshot of run progress submitted to server for validation
- **Revive_Transaction**: Atomic server operation deducting 250 coins and granting HP restoration
- **Balance_Validation**: Server verification that run metrics align with game constants and spawn rates
- **Featured_Ship**: Ship most frequently used by player displayed in public profile
- **Codex_Discovery**: Set of obstacles and boss variants encountered and recorded by player
- **Contract_Claim**: Player-initiated action to bank reward from completed achievement or contract
- **Migration_Safety**: Principle that old localStorage data never auto-transfers to prevent manipulation
- **Environment_Variable**: Configuration value (VITE_FIREBASE_*, VITE_USE_EMULATOR) for build and runtime
- **Security_Rules**: Firestore declarative access control enforcing read/write permissions
- **Composite_Index**: Firestore index enabling efficient queries on multiple fields
- **Emulator_Suite**: Local Firebase development environment for testing without cloud deployment
- **Debug_Token**: App Check token for local development bypassing reCAPTCHA requirement
- **Masked_Email**: Partially obfuscated email address (e.g., "u***r@example.com") shown only to owner
- **Rename_Cooldown**: Minimum time interval between callsign changes (5 seconds)
- **Credential_Already_In_Use**: Firebase Auth error when Google account is already linked to different user
- **Link_Popup**: Browser popup window for Google OAuth authentication flow
- **Popup_Canceled**: User action of closing authentication popup before completion
- **Mono_Font**: Monospace font (IBM Plex Mono) with tabular-nums for consistent number alignment
- **Chamfer_Button**: Signature CTA button style with 45-degree corner cuts per design system
- **Hairline_Border**: 1px border using --border-hairline token from design system
- **Ice_Cyan**: Primary accent color (#73B3CE) from design system
- **Matte_Panel**: Non-glossy surface panel using --bg-surface token without blur or glow
- **Top_Bar**: Horizontal navigation bar at top of Hangar showing coins, record, and navigation buttons
- **Profile_Pill**: UI component in Top Bar showing avatar, callsign, and status dot
- **Bottom_Sheet**: Mobile-responsive panel sliding up from bottom for tabbed content
- **Real_Time_Check**: Input validation with debounced Firestore query (~400ms delay)
- **Atomic_Transaction**: Firestore operation ensuring all-or-nothing write consistency
- **Game_Version**: Client build identifier submitted with run sessions for compatibility tracking
- **Server_Duration**: Wall-clock time measured by server between startRun and finalizeRun
- **Pause_Tolerance**: Validation logic accounting for legitimate pauses in gameplay time
- **False_Positive**: Incorrect flagging of legitimate player as suspicious
- **Spawn_Ceiling**: Maximum theoretical spawn rate from Spawner.ts used for validation
- **Boss_Timeline**: Expected boss spawn schedule based on sector progression and defeat timing
- **Checkpoint_Consistency**: Validation comparing final metrics against periodic checkpoint snapshots
- **Buff_Stack_Limit**: Hard cap on permanent buff levels defined in buffs.ts
- **Coin_Breakdown**: Server-calculated coin sources (base, crystal, boss, bonus) for validation
- **Achievement_Reward**: Coins granted when player claims unlocked achievement via "Klaim" button
- **Contract_Reward**: Coins granted when player claims completed contract via "Klaim" button
- **Pending_Claim**: Unlocked achievement or completed contract awaiting "Klaim" button press
- **Scan_Reward**: 50 coins granted for first encounter with obstacle or boss variant
- **Emergency_Revive**: Free one-time HP restoration granted by Omega ship passive
- **Tactical_Scan**: Existing game feature showing first-encounter callouts for obstacles and bosses
- **Riwayat**: Indonesian term for "History" (feature being removed: local Top 5 runs list)
- **LocalStorage_Downgrade**: Conversion of localStorage to store only non-sensitive preferences
- **Existing_Gameplay**: Current game mechanics (10 ships, 4 bosses, physics, achievements) that must not break
- **Design_Preservation**: Rule requiring diff-only changes to existing UI without rebuilding components
- **DESIGN_md**: Design system document defining colors, fonts, spacing, and component patterns
- **Non_Blocking_Font**: Google Fonts loaded with fallback to avoid render delays
- **Responsive_Layout**: UI adaptation for screens below 1024px using viewport reflow and bottom sheets
- **Offline_Banner**: Toast or banner displayed when Cloud Functions calls fail due to network issues
- **Loading_State**: UI feedback (spinner, disabled state) during asynchronous operations
- **Double_Click_Prevention**: UI safeguard preventing duplicate submissions during loading
- **Duplicate_Submission**: Attempt to finalize same run twice (must be rejected by server)
- **Replay_Attack**: Malicious reuse of valid run token to submit fabricated results
- **Speedhack**: Client-side time manipulation causing reported time less than server duration
- **Score_Inflation**: Submission of mathematically impossible scores exceeding theoretical ceiling
- **Kill_Rate_Violation**: Reported kills per second exceeding maximum spawn rate
- **Boss_Count_Mismatch**: Reported boss kills inconsistent with spawn timeline and progression
- **Buff_Duration_Violation**: Buff effects exceeding maximum duration defined in buffs.ts
- **Instant_Score_Jump**: Large score increase in final submission without supporting checkpoint data
- **Collision_Detection**: Existing game physics system for near-miss and damage calculation
- **Weapon_Reticle**: Existing adaptive targeting system showing weapon firing lines
- **Bloom_Effect**: Existing post-processing effect controlled by settings (normal, soft, off)
- **Platform_Calibration**: Visual element (corner ticks) around 3D viewport in Hangar and Codex
- **Ship_Thumbnail**: 40px snapshot of 3D ship model shown in Armada list
- **Hologram_Material**: Cyan wireframe rendering for locked ships and undiscovered codex entries
- **Schematic_Diagram**: 72px square procedural illustration for weapons, skills, and passives
- **Tab_Indicator**: 2px underline in ice-cyan color showing active tab selection
- **Segmented_Control**: UI component with outlined container and elevated background for active segment
- **Progress_Bar**: 4px track with colored fill clamped to 0-100% width
- **Toast_Notification**: Brief matte strip with hairline border for non-modal feedback
- **Modal_Backdrop**: Semi-transparent overlay (--bg-backdrop) without blur behind modal panels
- **Focus_Ring**: 1px --border-strong outline on focused interactive elements
- **Hover_State**: --bg-elevated background on interactive rows and outlined buttons
- **Disabled_State**: Reduced opacity and pointer-events-none on unavailable actions
- **Empty_State**: Message and optional retry button shown when list or table has no data
- **Error_Handling**: User-friendly messaging when operations fail with actionable guidance
- **Confirmation_Dialog**: Modal requiring explicit user choice before destructive action
- **Firebase_SDK**: JavaScript client library for Firebase services
- **Cloud_Functions_v2**: Second generation Firebase Functions with improved performance and pricing
- **Firestore_Security_Rules**: Declarative rule language defining database access permissions
- **Firestore_Indexes**: Data structures enabling efficient multi-field queries
- **Firebase_Console**: Web dashboard for managing Firebase project configuration
- **Blaze_Plan**: Firebase pricing tier required for Cloud Functions outbound networking
- **Budget_Alert**: Cloud billing notification preventing unexpected charges
- **Authorized_Domains**: Whitelist of domains allowed for OAuth redirect in Firebase Auth
- **Environment_Setup**: Configuration of .env files and Firebase project credentials
- **Emulator_Setup**: Local Firebase development environment configuration
- **Deploy_Commands**: CLI operations pushing rules, indexes, and functions to Firebase
- **TypeScript_Build**: Compilation of functions source code before deployment
- **Vite_Build**: Frontend build process producing production bundle
- **npm_Scripts**: Package.json commands for development and deployment workflows

## Requirements

### Requirement 1: Firebase Authentication System

**User Story:** As a player, I want to authenticate with Google Sign-In or play as a Guest, so that I can access cloud-saved progress and compete on the global leaderboard.

#### Acceptance Criteria

1. WHEN THE Web_Application IS opened AND Firebase_Auth HAS no current user, THEN THE System SHALL display Entry_Gate screen with two options
2. THE Entry_Gate SHALL provide "MASUK DENGAN GOOGLE" button with chamfer style and "MAIN SEBAGAI GUEST" button with outlined style
3. WHEN THE Player clicks "MASUK DENGAN GOOGLE", THEN THE System SHALL initiate Google OAuth flow via signInWithPopup
4. WHEN THE Google OAuth popup IS canceled or closed by player, THEN THE System SHALL return to Entry_Gate without error messages
5. WHEN THE Google Sign-In succeeds AND Firestore document players/{uid} DOES NOT exist, THEN THE System SHALL display Callsign_Setup screen
6. WHEN THE Player clicks "MAIN SEBAGAI GUEST", THEN THE System SHALL execute signInAnonymously and call initGuestProfile Cloud Function
7. WHEN THE initGuestProfile Cloud Function executes, THEN THE Server SHALL create players/{uid} with accountType 'guest' and auto-generated unique displayName starting with "guest_" followed by six lowercase alphanumeric characters
8. WHEN THE Guest account IS created, THEN THE Server SHALL atomically reserve displayNameLower in usernames collection
9. WHEN THE Guest account IS created, THEN THE Server SHALL create public_profiles/{uid} with Guest badge data
10. WHEN THE Guest account IS created, THEN THE Server SHALL initialize economy with zero coins and VX-01 ship unlocked
11. WHEN THE Authentication session exists AND players/{uid} document exists, THEN THE System SHALL load player data and display Hangar
12. WHEN THE Authentication session exists AND players/{uid} document DOES NOT exist, THEN THE System SHALL display Callsign_Setup screen
13. WHEN THE Authentication session exists AND accountType IS 'guest' AND currentUser.providerData contains 'google.com' provider, THEN THE System SHALL display Callsign_Setup in upgrade mode
14. THE System SHALL store only non-sensitive preferences in localStorage: muted, volume, quality, shake, autoFire, sensitivity, effects, crosshair, and tacticalScan
15. THE System SHALL NOT auto-migrate coins, highScore, or unlockedShips from old localStorage data to new cloud accounts

### Requirement 2: Callsign Setup and Validation

**User Story:** As a new Google user or upgrading Guest, I want to choose a unique callsign, so that I can be identified in leaderboards and profiles.

#### Acceptance Criteria

1. THE Callsign_Setup SHALL display input field, real-time validation status, rules summary, "KONFIRMASI CALLSIGN" button, and "BATAL & KELUAR" button
2. THE Callsign input SHALL accept only alphanumeric characters and underscore matching pattern /^[a-zA-Z0-9_]{3,16}$/
3. THE System SHALL perform Real_Time_Check of callsign uniqueness with 400ms debounce via getDoc query to usernames/{displayNameLower}
4. THE System SHALL reject callsigns with case-insensitive prefix "guest_" to prevent impersonation
5. THE System SHALL display emerald checkmark WHEN callsign IS valid and available
6. THE System SHALL display coral warning WHEN callsign IS invalid or already taken
7. WHEN THE Player clicks "KONFIRMASI CALLSIGN" with valid callsign, THEN THE System SHALL call completeGoogleProfile Cloud Function for new Google users
8. WHEN THE Player clicks "KONFIRMASI CALLSIGN" with valid callsign, THEN THE System SHALL call upgradeGuestToGoogle Cloud Function for Guest upgrade
9. WHEN THE completeGoogleProfile Cloud Function executes, THEN THE Server SHALL atomically reserve username and create players/{uid} with accountType 'google'
10. WHEN THE completeGoogleProfile Cloud Function executes, THEN THE Server SHALL create public_profiles/{uid} with Google account metadata
11. WHEN THE upgradeGuestToGoogle Cloud Function executes, THEN THE Server SHALL verify auth token contains 'google.com' provider
12. WHEN THE upgradeGuestToGoogle Cloud Function executes, THEN THE Server SHALL update existing players/{uid} changing accountType to 'google' and nameLocked to false in Atomic_Transaction
13. WHEN THE upgradeGuestToGoogle Cloud Function executes, THEN THE Server SHALL delete old username reservation and create new reservation
14. WHEN THE upgradeGuestToGoogle Cloud Function executes, THEN THE Server SHALL update displayName in public_profiles/{uid} and leaderboard/{uid} if entry exists
15. WHEN THE upgradeGuestToGoogle Cloud Function executes, THEN THE Server SHALL preserve all coins, ships, colors, achievements, contracts, codex, and statistics
16. WHEN THE Player clicks "BATAL & KELUAR" on new Google account Callsign_Setup, THEN THE System SHALL execute auth.currentUser.delete() followed by signOut
17. WHEN THE Player clicks "BATAL & KELUAR" on Guest upgrade Callsign_Setup, THEN THE System SHALL execute unlink(auth.currentUser, 'google.com')
18. WHEN THE Browser tab IS closed during Callsign_Setup, THEN THE System SHALL create zero Firestore documents
19. WHEN THE Player reopens application after incomplete setup, THEN THE System SHALL redirect to Callsign_Setup based on auth state and document existence

### Requirement 3: Account Linking and Credential Conflict Handling

**User Story:** As a Guest user, I want to upgrade my account to Google Sign-In, so that I can secure my progress and unlock rename capability.

#### Acceptance Criteria

1. WHEN THE Player clicks "HUBUNGKAN AKUN GOOGLE" in Guest Private_Profile, THEN THE System SHALL execute linkWithPopup(auth.currentUser, googleProvider)
2. WHEN THE linkWithPopup succeeds, THEN THE UID SHALL remain unchanged and System SHALL redirect to Callsign_Setup in upgrade mode
3. WHEN THE linkWithPopup throws 'auth/credential-already-in-use' error, THEN THE System SHALL display modal with two chamfer buttons
4. THE Credential conflict modal SHALL offer "Pindah ke Akun Google Tersebut" button and "Tetap di Akun Guest" button
5. THE Credential conflict modal SHALL warn that choosing Google account will abandon current Guest progress
6. WHEN THE Player clicks "Pindah ke Akun Google Tersebut", THEN THE System SHALL execute signInWithCredential using credential from error object
7. WHEN THE Player clicks "Tetap di Akun Guest", THEN THE System SHALL dismiss modal and remain on Guest account
8. WHEN THE Link_Popup IS canceled or closed, THEN THE System SHALL return to Profile without error
9. WHEN THE Tab IS closed during linkWithPopup, THEN THE Guest account SHALL remain unchanged
10. WHEN THE Player reopens after incomplete linking, THEN THE System SHALL detect linked provider and redirect to Callsign_Setup

### Requirement 4: Pilot Avatar System

**User Story:** As a player, I want to select from six built-in pilot avatars, so that I can personalize my profile appearance.

#### Acceptance Criteria

1. THE System SHALL provide exactly six distinct Pilot_Avatar designs as inline SVG components
2. THE Pilot_Avatar designs SHALL follow Tactical Aerospace Telemetry style with monochrome slate base and ice-cyan accents
3. THE Pilot_Avatar SHALL render clearly at 24px (small), 48px (medium), and 96px (large) sizes
4. WHEN THE Player selects avatar in Private_Profile, THEN THE System SHALL call updateAvatar Cloud Function with avatarId
5. WHEN THE updateAvatar Cloud Function executes, THEN THE Server SHALL validate avatarId against whitelist of six IDs
6. WHEN THE updateAvatar Cloud Function executes, THEN THE Server SHALL update avatarId in players/{uid}, public_profiles/{uid}, and leaderboard/{uid}
7. THE System SHALL display selected avatar in Profile_Pill, Entry_Gate preview, Leaderboard entries, and Profile modals
8. THE System SHALL NOT support photo uploads or Google profile photos
9. Guest accounts SHALL access avatar selection with same options as Google accounts
10. THE Default avatar for new accounts SHALL be first avatar in whitelist

### Requirement 5: Callsign Rename for Google Accounts

**User Story:** As a Google account holder, I want to change my callsign with reasonable cooldown, so that I can update my identity without spam.

#### Acceptance Criteria

1. WHEN THE Player opens Private_Profile with accountType 'google', THEN THE System SHALL display callsign input with real-time uniqueness check
2. THE Callsign input validation SHALL follow same rules as Callsign_Setup (3-16 characters, alphanumeric plus underscore, unique, not guest_ prefix)
3. THE System SHALL display emerald "Tersedia" indicator WHEN new callsign IS valid and available
4. THE System SHALL display coral "Sudah dipakai" indicator WHEN new callsign IS taken or invalid
5. WHEN THE Player clicks "Simpan" with valid new callsign, THEN THE System SHALL call renamePilot Cloud Function
6. WHEN THE renamePilot Cloud Function executes, THEN THE Server SHALL verify accountType IS 'google' and nameLocked IS false
7. WHEN THE renamePilot Cloud Function executes, THEN THE Server SHALL verify at least 5 seconds elapsed since lastRenameAt
8. WHEN THE renamePilot Cloud Function executes, THEN THE Server SHALL atomically delete old username reservation and create new reservation
9. WHEN THE renamePilot Cloud Function executes, THEN THE Server SHALL update displayName in players/{uid}, public_profiles/{uid}, and leaderboard/{uid}
10. WHEN THE renamePilot Cloud Function executes, THEN THE Server SHALL update lastRenameAt timestamp
11. WHEN THE Rename operation succeeds, THEN THE System SHALL display success toast and update Profile_Pill immediately
12. Guest accounts SHALL display disabled rename input with message "Ganti Callsign hanya tersedia untuk Akun Google"

### Requirement 6: Sign Out Functionality

**User Story:** As a Google account holder, I want to sign out of my account, so that I can switch accounts or secure my session.

#### Acceptance Criteria

1. WHEN THE Player opens Private_Profile with accountType 'google', THEN THE System SHALL display outlined "Keluar" button
2. WHEN THE Player clicks "Keluar", THEN THE System SHALL execute signOut(auth)
3. WHEN THE signOut completes, THEN THE System SHALL clear all in-memory player state
4. WHEN THE signOut completes, THEN THE System SHALL navigate to Entry_Gate screen
5. Guest accounts SHALL NOT display "Keluar" button without clear warning about losing access
6. Guest accounts SHALL emphasize "HUBUNGKAN AKUN GOOGLE" CTA instead of logout

### Requirement 7: Firestore Data Architecture

**User Story:** As a system architect, I want properly structured Firestore collections with backend-authoritative security, so that player data is secure and performant.

#### Acceptance Criteria

1. THE Server SHALL maintain players/{uid} collection with private read access rule: allow read if request.auth.uid == uid
2. THE players/{uid} document SHALL store accountType, displayName, displayNameLower, nameLocked, avatarId, emailMasked, coins, unlockedShips, selectedShipId, shipColors, highScore, bestSector, bestWave, bestTimeSec, bestRunShipId, totalRuns, totalBossesDefeated, totalCoinsEarned, shipRunCounts, shipBestScores, achievements, contracts, codexDiscovered, lastRenameAt, createdAt, and updatedAt fields
3. THE Server SHALL maintain public_profiles/{uid} collection with authenticated read access rule: allow read if request.auth != null
4. THE public_profiles/{uid} document SHALL store uid, accountType, displayName, avatarId, createdAt, highScore, bestSector, bestWave, bestTimeSec, totalRuns, totalBossesDefeated, totalCoinsEarned, featuredShip object, and counts object
5. THE public_profiles/{uid} SHALL NOT contain email, coins, rate limit data, or any sensitive information
6. THE Server SHALL maintain leaderboard/{uid} collection with authenticated read access rule: allow read if request.auth != null
7. THE leaderboard/{uid} document SHALL store uid, displayName, accountType, avatarId, score, shipId, sector, wave, timeSec, bossesDefeated, and updatedAt fields
8. THE Server SHALL create composite index on leaderboard collection: score DESC, updatedAt ASC
9. THE Server SHALL maintain usernames/{displayNameLower} collection with get-only access rule: allow get if request.auth != null; allow list if false
10. THE usernames/{displayNameLower} document SHALL store uid, accountType, and createdAt fields
11. THE Server SHALL maintain runs/{runId} collection with admin-only access rule: allow read, write if false
12. THE Server SHALL maintain suspicious_runs/{runId} collection with admin-only access rule: allow read, write if false
13. THE Server SHALL maintain rate_limits/{uid} collection with admin-only access rule: allow read, write if false
14. THE Security_Rules SHALL deny all write operations to players, public_profiles, leaderboard, and usernames collections from client
15. THE Security_Rules SHALL provide default deny-all fallback: match /{document=**} { allow read, write if false }

### Requirement 8: Run Session Token Management

**User Story:** As an anti-cheat system, I want server-issued run tokens with cryptographic nonces, so that run submissions cannot be replayed or forged.

#### Acceptance Criteria

1. WHEN THE Player clicks "MULAI MISI" in Hangar, THEN THE System SHALL call startRun Cloud Function with shipId and gameVersion
2. WHEN THE startRun Cloud Function executes, THEN THE Server SHALL verify shipId exists in unlockedShips array
3. WHEN THE startRun Cloud Function executes, THEN THE Server SHALL check Rate_Limit allowing maximum 20 startRun calls per hour per uid
4. WHEN THE startRun Cloud Function executes, THEN THE Server SHALL close any existing run with status 'active' for same uid
5. WHEN THE startRun Cloud Function executes, THEN THE Server SHALL generate cryptographically random 32-character nonce
6. WHEN THE startRun Cloud Function executes, THEN THE Server SHALL create runs/{runId} document with status 'active', uid, shipId, gameVersion, nonce, serverStartedAt timestamp, and reviveUsed false
7. WHEN THE startRun Cloud Function executes, THEN THE Server SHALL return runId, nonce, and serverStartedAt to client
8. THE Client SHALL store runId and nonce in memory for duration of run session
9. THE Client SHALL include runId and nonce in all subsequent checkpoint, revive, and finalize calls
10. WHEN THE Rate limit IS exceeded, THEN THE Server SHALL return error and Client SHALL display rate limit message

### Requirement 9: Run Checkpoint Submission

**User Story:** As an anti-cheat system, I want periodic run checkpoints with sequence numbers, so that I can detect instant score jumps at finalization.

#### Acceptance Criteria

1. WHEN THE Run duration reaches 15 seconds, THEN THE Client SHALL call submitRunCheckpoint Cloud Function
2. WHEN THE Gameplay event occurs (boss defeated, sector changed, wave event survived), THEN THE Client SHALL call submitRunCheckpoint Cloud Function
3. THE submitRunCheckpoint call SHALL include runId, nonce, sequence number, and snapshot object with score, kills, wave, sector, coins, and timeSec
4. WHEN THE submitRunCheckpoint Cloud Function executes, THEN THE Server SHALL verify runId exists and nonce matches
5. WHEN THE submitRunCheckpoint Cloud Function executes, THEN THE Server SHALL verify run status IS 'active'
6. WHEN THE submitRunCheckpoint Cloud Function executes, THEN THE Server SHALL verify sequence number IS greater than previous checkpoint sequence
7. WHEN THE submitRunCheckpoint Cloud Function executes, THEN THE Server SHALL append snapshot to checkpoints array limited to maximum 60 entries
8. WHEN THE Checkpoint verification fails, THEN THE Server SHALL return error without updating run document
9. THE Client SHALL tolerate checkpoint failures due to network issues without blocking gameplay
10. THE Client SHALL continue submitting subsequent checkpoints with incrementing sequence numbers after transient failures

### Requirement 10: Revive Transaction

**User Story:** As a player, I want to spend 250 coins for mid-run revival, so that I can continue challenging missions.

#### Acceptance Criteria

1. WHEN THE Player HP reaches zero, THEN THE System SHALL pause gameplay and display Revive screen
2. THE Revive screen SHALL display countdown timer, coin cost (250), HP restoration description, "REVIVE" chamfer button, and "AKHIRI MISI" outlined button
3. WHEN THE Player clicks "REVIVE", THEN THE System SHALL call reviveRun Cloud Function with runId and nonce
4. WHEN THE reviveRun Cloud Function executes, THEN THE Server SHALL verify runId exists and nonce matches
5. WHEN THE reviveRun Cloud Function executes, THEN THE Server SHALL verify run status IS 'active' and reviveUsed IS false
6. WHEN THE reviveRun Cloud Function executes, THEN THE Server SHALL verify players/{uid} coins field IS greater than or equal to 250
7. WHEN THE reviveRun Cloud Function executes, THEN THE Server SHALL atomically deduct 250 from coins and set reviveUsed to true in runs/{runId}
8. WHEN THE reviveRun succeeds, THEN THE Server SHALL return new coin balance
9. WHEN THE reviveRun succeeds, THEN THE Client SHALL restore player HP to 50 percent, trigger shockwave effect, and resume gameplay
10. WHEN THE reviveRun fails due to insufficient coins, THEN THE Server SHALL return error and Client SHALL display insufficient funds message
11. WHEN THE Omega ship passive Emergency_Revive triggers, THEN THE Client SHALL restore HP without calling reviveRun
12. THE Client SHALL prevent multiple simultaneous reviveRun calls by disabling button during loading

### Requirement 11: Run Finalization and Validation

**User Story:** As an anti-cheat system, I want comprehensive server-side validation of run submissions, so that only mathematically consistent scores are accepted.

#### Acceptance Criteria

1. WHEN THE Player HP reaches zero without revive OR Player clicks "Kembali ke Hangar" in Pause OR Player clicks "Ulangi Misi" in Pause, THEN THE System SHALL call finalizeRun Cloud Function
2. THE finalizeRun call SHALL include runId, nonce, summary object with all run statistics, and endReason ('death', 'aborted', or 'restart')
3. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL verify runId exists and nonce matches
4. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL verify run status IS 'active'
5. WHEN THE finalizeRun Cloud Function executes AND status IS NOT 'active', THEN THE Server SHALL reject duplicate submission to prevent Replay_Attack
6. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL verify all numeric fields in summary are finite non-negative integers
7. WHEN THE Summary contains NaN or Infinity values, THEN THE Server SHALL reject submission with validation error
8. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL calculate serverDuration as (serverNow - serverStartedAt) / 1000
9. WHEN THE summary.timeSec exceeds serverDuration plus 5 seconds, THEN THE Server SHALL flag run as suspicious for Speedhack
10. WHEN THE serverDuration greatly exceeds summary.timeSec, THEN THE Server SHALL allow submission recognizing legitimate Pause_Tolerance
11. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL verify kills per second does not exceed Spawn_Ceiling from Spawner.ts
12. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL verify bossesDefeated count is consistent with Boss_Timeline based on sector and wave progression
13. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL verify score does not exceed theoretical ceiling from kill/boss/wave/combo/buff combinations
14. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL recalculate coin breakdown using base, crystal, boss sources and verify consistency
15. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL recalculate achievement and contract bonuses server-side ignoring client-submitted bonus values
16. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL verify wave and sector values are consistent with timeSec and sectors.ts definitions
17. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL verify buff stacks and durations do not exceed Buff_Stack_Limit from buffs.ts
18. WHEN THE Checkpoint data exists AND timeSec exceeds 30 seconds, THEN THE Server SHALL verify final metrics show reasonable progression from last checkpoint
19. WHEN ALL validation checks pass, THEN THE Server SHALL atomically update players/{uid} with coins, achievements, contracts, codex, highScore, bestSector, and statistics
20. WHEN ALL validation checks pass, THEN THE Server SHALL update public_profiles/{uid} with new statistics
21. WHEN ALL validation checks pass AND score exceeds current leaderboard/{uid} score, THEN THE Server SHALL update leaderboard entry
22. WHEN ANY validation check fails, THEN THE Server SHALL set runs/{runId} status to 'flagged' and create suspicious_runs/{runId} document
23. WHEN THE Run IS flagged, THEN THE Server SHALL NOT update leaderboard or grant coin anomalies
24. WHEN THE Run IS flagged, THEN THE Server SHALL store reasons array, claimedSummary, checkpoints, and serverDuration in suspicious_runs document
25. WHEN THE finalizeRun completes successfully, THEN THE Server SHALL return validated coin balance, achievements unlocked, contracts completed, and leaderboard rank
26. THE Client SHALL display server-returned values in Ringkasan Progres screen
27. WHEN THE finalizeRun is flagged, THEN THE Client SHALL display neutral message "Skor tidak dapat diverifikasi oleh server"

### Requirement 12: Balance Constants Derivation

**User Story:** As an anti-cheat system, I want validation limits derived from actual game constants, so that validation thresholds accurately reflect possible gameplay.

#### Acceptance Criteria

1. THE Cloud_Functions SHALL import balance constants from functions/src/balance.ts module
2. THE balance.ts module SHALL define MAX_KILLS_PER_SECOND derived from Spawner.ts spawn floor timings and simultaneous obstacle limits
3. THE balance.ts module SHALL define BOSS_SPAWN_TIMELINE array matching Boss.ts and Spawner.ts boss ladder scheduling
4. THE balance.ts module SHALL define SCORE_CEILING_FORMULA based on kill values from obstacles.ts, boss rewards from bosses.ts, combo multipliers, and buff effects from buffs.ts
5. THE balance.ts module SHALL define BUFF_MAX_STACKS mapping each buff ID to maxStack value from buffs.ts
6. THE balance.ts module SHALL define BUFF_MAX_DURATIONS mapping each buff ID to duration value from buffs.ts
7. THE balance.ts module SHALL define SECTOR_TIMING_RANGES based on sectors.ts and minimum wave durations
8. THE balance.ts module SHALL define SHIP_UNLOCK_PRICES array from ships.ts price fields
9. THE balance.ts module SHALL define SHIP_MAX_HP_VALUES mapping shipId to maxHp from ships.ts
10. THE balance.ts module SHALL define REVIVE_COST constant as 250 matching client game logic
11. THE balance.ts module SHALL define SCAN_REWARD constant as 50 matching Save.ts
12. THE Development team SHALL run tools/sim-spawner.ts to verify MAX_KILLS_PER_SECOND allows legitimate high-skill play
13. THE Development team SHALL run tools/check-ladder.ts to verify BOSS_SPAWN_TIMELINE matches actual boss scheduling
14. THE Development team SHALL update balance.ts when game constants change in src/data/ files
15. THE Server validation SHALL add safety margin (5-10 percent) to derived limits to prevent False_Positive flagging of legitimate players

### Requirement 13: Economy Mutation Endpoints

**User Story:** As a backend-authoritative system, I want all coin spending and ship purchases validated server-side, so that client-side manipulation is impossible.

#### Acceptance Criteria

1. WHEN THE Player clicks "BELI" button in Hangar, THEN THE System SHALL call purchaseShip Cloud Function with shipId
2. WHEN THE purchaseShip Cloud Function executes, THEN THE Server SHALL verify shipId exists in SHIPS array and is not already in unlockedShips
3. WHEN THE purchaseShip Cloud Function executes, THEN THE Server SHALL verify players/{uid} coins field is greater than or equal to ship price
4. WHEN THE purchaseShip Cloud Function executes, THEN THE Server SHALL atomically deduct price from coins, add shipId to unlockedShips, and set selectedShipId
5. WHEN THE purchaseShip succeeds, THEN THE Server SHALL return new coin balance and unlocked ships array
6. WHEN THE Player saves custom colors in "Cat" tab, THEN THE System SHALL call saveShipColors Cloud Function with shipId and colors array
7. WHEN THE saveShipColors Cloud Function executes, THEN THE Server SHALL verify shipId exists in unlockedShips
8. WHEN THE saveShipColors Cloud Function executes, THEN THE Server SHALL validate each color value matches /^#[0-9a-fA-F]{6}$/ pattern
9. WHEN THE saveShipColors Cloud Function executes, THEN THE Server SHALL update shipColors field in players/{uid}
10. WHEN THE Player selects different ship in Armada list, THEN THE System SHALL call selectShip Cloud Function with shipId
11. WHEN THE selectShip Cloud Function executes, THEN THE Server SHALL verify shipId exists in unlockedShips
12. WHEN THE selectShip Cloud Function executes, THEN THE Server SHALL update selectedShipId in players/{uid}
13. WHEN THE Player clicks "Reset Data Scan / Codex" in Settings, THEN THE System SHALL call resetCodex Cloud Function
14. WHEN THE resetCodex Cloud Function executes, THEN THE Server SHALL clear codexDiscovered array in players/{uid}
15. WHEN THE resetCodex Cloud Function executes, THEN THE Server SHALL NOT modify coins, ships, achievements, or leaderboard
16. WHEN THE Player confirms "Hapus Seluruh Progres" in Settings, THEN THE System SHALL call deleteAccountData Cloud Function
17. WHEN THE deleteAccountData Cloud Function executes, THEN THE Server SHALL reset players/{uid} to initial state with zero coins and VX-01 only
18. WHEN THE deleteAccountData Cloud Function executes, THEN THE Server SHALL delete leaderboard/{uid} entry if it exists
19. WHEN THE deleteAccountData Cloud Function executes, THEN THE Server SHALL update public_profiles/{uid} to reflect reset state
20. WHEN THE deleteAccountData completes, THEN THE Client SHALL navigate to Entry_Gate screen

### Requirement 14: Firebase App Check Integration

**User Story:** As a security system, I want App Check with reCAPTCHA v3 attestation, so that only legitimate client requests reach Cloud Functions.

#### Acceptance Criteria

1. THE Client SHALL initialize Firebase App Check with reCAPTCHA v3 provider using VITE_FIREBASE_RECAPTCHA_SITE_KEY
2. WHEN THE Environment variable VITE_USE_EMULATOR IS true, THEN THE Client SHALL use debug token provider for App Check
3. THE Cloud_Functions SHALL import and initialize App Check enforcement middleware
4. THE Cloud_Functions SHALL read ENFORCE_APP_CHECK flag from environment configuration
5. WHEN ENFORCE_APP_CHECK IS true, THEN THE Cloud Functions SHALL require valid App Check token on all callable functions
6. WHEN ENFORCE_APP_CHECK IS false, THEN THE Cloud Functions SHALL log App Check status without blocking requests
7. THE Production deployment SHALL set ENFORCE_APP_CHECK to true
8. THE Local emulator environment SHALL set ENFORCE_APP_CHECK to false
9. WHEN THE App Check token IS missing or invalid in production, THEN THE Server SHALL reject request with 401 error
10. THE Client SHALL handle App Check initialization failures gracefully without blocking render

### Requirement 15: Rate Limiting System

**User Story:** As an anti-abuse system, I want per-user rate limiting on Cloud Functions, so that spam and denial-of-service attempts are prevented.

#### Acceptance Criteria

1. THE Server SHALL maintain rate_limits/{uid} document with timestamps array for each rate-limited operation
2. WHEN THE startRun Cloud Function executes, THEN THE Server SHALL verify fewer than 20 calls occurred in past 60 minutes
3. WHEN THE finalizeRun Cloud Function executes, THEN THE Server SHALL verify fewer than 25 calls occurred in past 60 minutes
4. WHEN THE renamePilot Cloud Function executes, THEN THE Server SHALL verify at least 5 seconds elapsed since lastRenameAt timestamp
5. WHEN THE Rate limit IS exceeded, THEN THE Server SHALL return 429 error with retry-after information
6. WHEN THE Rate limit IS exceeded, THEN THE Client SHALL display user-friendly message explaining limit and suggesting wait time
7. THE Server SHALL prune timestamps older than tracking window to prevent unbounded document growth
8. THE Server SHALL apply rate limits per uid, not per IP address, to avoid false positives from shared networks
9. THE Server SHALL log rate limit violations for monitoring and abuse detection
10. THE Rate limit thresholds SHALL allow legitimate rapid gameplay without false positives

### Requirement 16: Global Leaderboard Top 10

**User Story:** As a player, I want to view the global Top 10 all-time high scores, so that I can see the best players and compete for ranking.

#### Acceptance Criteria

1. WHEN THE Player clicks "Leaderboard" button in Hangar Top_Bar, THEN THE System SHALL display LeaderboardModal
2. THE LeaderboardModal SHALL display header "LEADERBOARD GLOBAL — TOP 10 PILOT" without seasonal tabs
3. THE LeaderboardModal SHALL query leaderboard collection ordered by score DESC, updatedAt ASC limited to 10 documents
4. THE LeaderboardModal table SHALL display columns: Rank, Pilot (avatar + callsign + GUEST badge if accountType is guest), Pesawat Andalan (ship code and name), Sektor / Wave, Waktu (formatted m:ss), and Skor Akhir
5. THE Rank column SHALL display #1 in muted gold color, #2 in silver color, and #3 in bronze color
6. THE Rank column for ranks 4-10 SHALL display in default text color
7. WHEN THE Leaderboard entry uid matches current user uid, THEN THE System SHALL highlight row with --bg-elevated background and append "(KAMU)" to callsign
8. WHEN THE Current user IS NOT in Top 10 AND highScore IS greater than zero, THEN THE System SHALL display one additional row below table showing player's global rank
9. THE Player global rank calculation SHALL execute getCountFromServer query with where('score', '>', myScore) and add 1 to result
10. WHEN THE Player clicks any leaderboard row, THEN THE System SHALL open ProfileModal in public mode for that uid
11. THE LeaderboardModal SHALL display loading state while fetching data
12. THE LeaderboardModal SHALL display empty state message when zero entries exist
13. THE LeaderboardModal SHALL display refresh button allowing manual reload
14. WHEN THE Network request fails, THEN THE System SHALL display offline message with retry button
15. THE LeaderboardModal SHALL NOT show "MUSIM INI" tab or any time-filtered leaderboard views

### Requirement 17: Public Profile Display

**User Story:** As a player, I want to view other players' public profiles from the leaderboard, so that I can see their statistics and collections.

#### Acceptance Criteria

1. WHEN THE Player clicks leaderboard entry for another player, THEN THE System SHALL open ProfileModal in public mode
2. THE ProfileModal public mode SHALL query public_profiles/{targetUid} document
3. THE ProfileModal left column SHALL display large Pilot_Avatar, callsign, account type badge (GOOGLE or GUEST), global rank or "—" if unranked, and join date as "Bulan YYYY"
4. THE ProfileModal right column SHALL display Statistik Tempur section with hairline borders containing: Skor Tertinggi, Sektor / Wave Terbaik, Total Misi, Bos Dikalahkan, and Koin Dikumpulkan fields
5. THE ProfileModal right column SHALL display Pesawat Andalan section showing ship thumbnail with custom colors from featuredShip, ship code and name, mission count, usage percentage, and best score with that ship
6. THE ProfileModal right column SHALL display Progres Koleksi section with three progress bars: Armada (X/10), Codex Rintangan (X/16), and Achievement (X/25)
7. THE ProfileModal public mode SHALL NOT display email, masked email, coins balance, avatar picker, rename input, sign out button, or account linking CTA
8. THE ProfileModal public mode SHALL NOT display Riwayat or Run Terakhir lists
9. THE System SHALL calculate featuredShip as ship with highest value in shipRunCounts falling back to bestRunShipId or selectedShipId
10. WHEN THE public_profiles document DOES NOT exist, THEN THE System SHALL display "Profile not found" message
11. WHEN THE Network request fails, THEN THE System SHALL display error message with retry option
12. THE ProfileModal SHALL render ship thumbnail using same 3D model and color system as Hangar and Katalog

### Requirement 18: Private Profile Display and Management

**User Story:** As a player, I want to view and manage my own profile including account settings, so that I can update my avatar and callsign.

#### Acceptance Criteria

1. WHEN THE Player clicks Profile_Pill in Hangar Top_Bar, THEN THE System SHALL open ProfileModal in private mode
2. THE ProfileModal private mode SHALL query players/{uid} and public_profiles/{uid} documents
3. THE ProfileModal private mode SHALL display all content from public mode PLUS avatar picker, STATUS AKUN section, and account-specific actions
4. THE Avatar picker SHALL display all six Pilot_Avatar options as selectable tiles
5. WHEN THE Player clicks different avatar tile, THEN THE System SHALL call updateAvatar Cloud Function and update display immediately
6. WHEN THE accountType IS 'guest', THEN THE STATUS AKUN section SHALL display explanation of linking benefits, chamfer "HUBUNGKAN AKUN GOOGLE" button, and disabled rename input with message
7. WHEN THE accountType IS 'google', THEN THE STATUS AKUN section SHALL display Masked_Email (visible only to owner), callsign rename input with real-time uniqueness check, "Simpan" button, and outlined "Keluar" button
8. THE Callsign rename input SHALL follow same validation rules as Callsign_Setup
9. WHEN THE Rename validation passes, THEN THE "Simpan" button SHALL become enabled
10. WHEN THE Player clicks "Simpan" on rename, THEN THE System SHALL call renamePilot Cloud Function and update Profile_Pill immediately upon success
11. WHEN THE Player clicks "Keluar", THEN THE System SHALL execute sign out flow and return to Entry_Gate
12. THE ProfileModal private mode SHALL display same statistics, featured ship, and collection progress as public mode
13. THE ProfileModal SHALL NOT display Riwayat or Run Terakhir sections in either mode
14. WHEN THE Guest player clicks "HUBUNGKAN AKUN GOOGLE", THEN THE System SHALL initiate upgrade flow via linkWithPopup

### Requirement 19: Hangar UI Integration

**User Story:** As a player, I want the Hangar to integrate with Firebase backend, so that ship purchases and color saves persist to the cloud.

#### Acceptance Criteria

1. THE Hangar Top_Bar SHALL remove "Riwayat" button and its modal completely
2. THE Hangar Top_Bar navigation group SHALL display buttons in order: [Leaderboard] [Achievement] [Katalog] | [Settings icon] [Profile_Pill]
3. THE Profile_Pill SHALL display small avatar (24px), callsign, and Status_Dot (emerald for Google, amber for Guest)
4. THE Hangar ARMADA list SHALL display ship thumbnails, codes, names, prices, and owned status exactly as before
5. WHEN THE Ship is owned, THEN THE List entry SHALL display emerald checkmark and "DIPILIH" label for selected ship
6. WHEN THE Ship is locked, THEN THE List entry SHALL display lock icon, price, and render ship as hologram
7. WHEN THE Player clicks locked ship with sufficient coins, THEN THE "BELI" button SHALL call purchaseShip and reload ship list upon success
8. WHEN THE Player clicks locked ship with insufficient coins, THEN THE Footer SHALL display "Kurang N koin" message and disabled button
9. WHEN THE Player modifies ship colors in "Cat" tab, THEN THE "Simpan" button SHALL call saveShipColors function
10. WHEN THE Player clicks "MULAI MISI" with selected ship, THEN THE System SHALL call startRun before launching gameplay
11. THE Hangar SHALL display loading states on buttons during async operations
12. THE Hangar SHALL prevent duplicate clicks by disabling buttons during operations
13. THE Hangar SHALL preserve existing viewport 3D rendering, corner calibration ticks, and three-tab panel layout
14. THE Hangar responsive layout below 1024px SHALL preserve bottom sheet behavior
15. THE Hangar SHALL NOT modify Armada list visual design, panel widths, or existing color picker UI beyond connecting backend calls

### Requirement 20: Gameplay and HUD Integration

**User Story:** As a player, I want gameplay to integrate with run sessions, so that my progress is validated and persistent.

#### Acceptance Criteria

1. WHEN THE Gameplay launches after startRun succeeds, THEN THE Client SHALL store runId and nonce in GameEngine state
2. WHEN THE Gameplay duration reaches 15 seconds, THEN THE Client SHALL call submitRunCheckpoint
3. WHEN THE Boss is defeated OR Sector changes OR Wave event ends, THEN THE Client SHALL call submitRunCheckpoint
4. THE HUD SHALL display loading indicator briefly during checkpoint submission
5. THE HUD SHALL NOT block gameplay during checkpoint submission
6. WHEN THE Checkpoint submission fails, THEN THE Client SHALL log error and continue without disrupting play
7. THE HUD visual layout, positioning, and styling SHALL remain unchanged
8. THE HUD SHALL continue to display all existing elements: hull segments, shield charges, score, combo, wave, sector, coins, skill cooldowns, dash cooldown, buff tiles, boss bar, and event banner
9. THE Pause screen SHALL preserve existing layout with "DIJEDA" title, metrics strip, action buttons, and contract sidebar
10. WHEN THE Player clicks "Kembali ke Hangar" or "Ulangi Misi" in Pause, THEN THE System SHALL show confirmation dialog stating progress will be saved without revive offer
11. WHEN THE Player confirms end from Pause, THEN THE System SHALL call finalizeRun with appropriate endReason
12. THE Touch controls SHALL preserve existing joystick, SKILL button, and DASH button layouts and behaviors
13. THE Weapon reticle system SHALL continue to function without modification
14. THE Tactical Scan callouts SHALL continue to function without modification
15. THE Existing game mechanics (physics, collision, buff system, achievement evaluation) SHALL remain unchanged

### Requirement 21: Debrief Screen Integration

**User Story:** As a player, I want the Mission Debrief to show server-verified results, so that I know my score and rewards are validated.

#### Acceptance Criteria

1. THE Ringkasan Progres screen SHALL remove local "TOP 5 #X" badge completely
2. WHEN THE finalizeRun is in progress, THEN THE Screen SHALL display "Memverifikasi skor..." loading message
3. WHEN THE finalizeRun succeeds, THEN THE Screen SHALL display hero score, server-returned coin breakdown, achievement and contract rewards, and six metrics strip
4. WHEN THE Player earned global rank or entered Top 10, THEN THE Screen SHALL display badge "#X GLOBAL" or "MASUK TOP 10"
5. WHEN THE finalizeRun is flagged as suspicious, THEN THE Screen SHALL display neutral message "Skor tidak dapat diverifikasi oleh server" without punishment language
6. THE Screen SHALL display "KLAIM" buttons next to achievements and contracts that completed during run
7. WHEN THE Player clicks "KLAIM" button, THEN THE System SHALL call appropriate claim Cloud Function and update coin display
8. THE Coin breakdown section SHALL display Base, Crystal, Boss, and Bonus rows with server-calculated values
9. THE Six metrics strip SHALL display Ship, Duration, Wave/Sector, Kills, Boss Kills, and Max Combo with hairline separators
10. THE Unlock progress bar for next ship SHALL clamp percentage to maximum 100 using Math.min(100, (coins / nextShipPrice) * 100)
11. THE Footer SHALL display "MAIN LAGI" and "KE HANGAR" chamfer buttons and "Salin" link
12. WHEN THE Player clicks "MAIN LAGI", THEN THE System SHALL call startRun with same ship before launching gameplay
13. WHEN THE Player clicks "KE HANGAR", THEN THE System SHALL navigate to Hangar and reload player state
14. THE Screen layout, panel styling, and design system compliance SHALL remain unchanged
15. THE Screen SHALL NOT display local Top 5 rank or Riwayat references

### Requirement 22: Settings Screen Integration

**User Story:** As a player, I want Settings to handle cloud-based data operations, so that I can reset codex or delete progress securely.

#### Acceptance Criteria

1. THE Settings screen SHALL preserve existing four-section layout: Audio, Visual & Efek, Gameplay & Kontrol, and Data Save
2. THE Audio and Visual sections SHALL continue to store preferences in localStorage
3. THE Gameplay & Kontrol section SHALL continue to store preferences in localStorage
4. WHEN THE Player clicks "Reset Data Scan / Codex", THEN THE System SHALL call resetCodex Cloud Function after confirmation
5. THE "Reset Data Scan / Codex" confirmation SHALL warn that only codex discoveries will be cleared
6. WHEN THE resetCodex succeeds, THEN THE System SHALL display success toast
7. WHEN THE Player clicks "Hapus Seluruh Progres", THEN THE System SHALL show double confirmation dialog
8. THE "Hapus Seluruh Progres" confirmation SHALL warn that all coins, ships, scores, achievements, contracts, and leaderboard entry will be deleted
9. WHEN THE Player confirms deletion, THEN THE System SHALL call deleteAccountData Cloud Function
10. WHEN THE deleteAccountData succeeds, THEN THE System SHALL navigate to Entry_Gate
11. THE Settings SHALL display loading states during async operations
12. THE Settings SHALL prevent double-clicks by disabling action buttons during operations
13. THE Settings visual design and layout SHALL remain unchanged
14. THE Settings SHALL NOT display firebase-specific configuration to end users
15. THE Settings SHALL handle Cloud Function errors with user-friendly messages and retry options

### Requirement 23: Achievement System Integration

**User Story:** As a player, I want achievements to unlock during runs and be claimable for coin rewards, so that I can earn bonuses for accomplishments.

#### Acceptance Criteria

1. THE Achievement list SHALL display 25 achievements with icons, titles, descriptions, rewards, and progress bars
2. THE Achievement progress bar SHALL extend full width to right edge of list row
3. THE Progress display SHALL show "current / target · scope" where scope is "Akumulasi", "Rekor", or "Saat ini"
4. WHEN THE Achievement uses run record metric, THEN THE Progress SHALL display best value from stats.runRecords
5. WHEN THE Achievement is unlocked but not claimed, THEN THE Row SHALL display chamfer outlined amber "KLAIM +N" button
6. WHEN THE Player clicks "KLAIM" button, THEN THE System SHALL call claimAchievement Cloud Function
7. WHEN THE claimAchievement succeeds, THEN THE System SHALL update coin display and change button to "DIKLAIM" label with emerald color
8. THE Achievement list SHALL support filtering by "Semua", "Terbuka", and "Terkunci"
9. THE Achievement list SHALL support filtering by category chips: Skill, Mekanik, Armada, and Progresi
10. WHEN THE Achievement is unlocked, THEN THE Progress bar SHALL display full emerald fill
11. THE Achievement evaluation during runs SHALL use existing evaluateAchievements function
12. THE Server SHALL recalculate achievement unlocks during finalizeRun independent of client claims
13. THE Client SHALL display toast notification when achievement unlocks during run
14. THE Navigation button SHALL display amber coin dot badge when pending claims exist
15. THE Achievement UI design SHALL follow existing hairline borders, matte panels, and design system tokens

### Requirement 24: Contract System Integration

**User Story:** As a player, I want active contracts to track progress and be claimable for coin rewards, so that I can earn bonuses for completing objectives.

#### Acceptance Criteria

1. THE Kontrak tab in Hangar SHALL display three active contracts from players/{uid} document
2. EACH contract row SHALL display icon, title, progress bar extending to right edge, "current / target · Akumulasi or Per Run", and reward amount
3. WHEN THE Contract is complete (progress >= target), THEN THE Row SHALL display chamfer outlined amber "KLAIM +N" button
4. WHEN THE Player clicks "KLAIM" button, THEN THE System SHALL call claimContract Cloud Function
5. WHEN THE claimContract succeeds, THEN THE Server SHALL bank reward coins, remove completed contract, generate new contract, and return updated contracts array
6. WHEN THE claimContract succeeds, THEN THE Client SHALL update contracts display and coin balance
7. THE Server SHALL evaluate contract progress during finalizeRun using applyRunToContracts logic
8. THE Contract generation SHALL use existing contract templates and randomization from contracts.ts
9. THE Contracts display in Pause sidebar SHALL show same three contracts with live progress
10. THE Contracts in Pause SHALL display "KLAIM" buttons for completed contracts
11. THE Navigation "Kontrak" tab SHALL display amber coin dot badge when pending claims exist
12. THE Contract UI SHALL use existing progress bar, hairline borders, and typography styles
13. THE System SHALL ensure exactly three active contracts exist at all times after claims
14. THE Server SHALL validate contract metrics and targets match game balance constants
15. THE Contract progress updates SHALL occur only during run finalization, not mid-run

### Requirement 25: Codex Discovery Integration

**User Story:** As a player, I want Tactical Scan discoveries to persist to cloud, so that my codex progress is saved across devices.

#### Acceptance Criteria

1. WHEN THE Player encounters obstacle or boss variant for first time and Tactical Scan callout completes, THEN THE Client SHALL update codexDiscovered array in memory
2. THE Client SHALL continue to grant 50 coin Scan_Reward during run for first discoveries
3. WHEN THE finalizeRun executes, THEN THE Server SHALL merge client-submitted codex discoveries into players/{uid} codexDiscovered array
4. THE Server SHALL validate submitted codex keys against CODEX_KEYS whitelist
5. THE Server SHALL deduplicate codex discoveries to prevent double-rewards
6. THE Katalog modal SHALL query players/{uid} codexDiscovered to determine which entries show full details versus locked holograms
7. THE Katalog boss entries SHALL query stats.bossVariantKills to determine if variant is unlocked
8. THE Katalog boss tier pages SHALL query stats.bossTierKills to determine which MK segments show lock icons
9. THE "Reset Data Scan / Codex" action SHALL call resetCodex Cloud Function clearing codexDiscovered array
10. THE resetCodex operation SHALL NOT affect coins, ships, scores, achievements, or leaderboard
11. THE Codex progress display SHALL calculate "X / Y Ditemukan" from codexDiscovered array length
12. THE Codex 3D viewer SHALL continue to render hologram wireframes for locked entries
13. THE Tactical Scan gating system (10-second intro window, holdNew) SHALL continue to function without modification
14. THE Existing Codex thumbnail generation and 3D turntable viewer SHALL remain unchanged
15. THE Server SHALL add first-discovery keys to bonus coin calculation during finalization validation

### Requirement 26: Environment Configuration and Deployment

**User Story:** As a developer, I want clear environment configuration and deployment instructions, so that I can set up Firebase correctly for development and production.

#### Acceptance Criteria

1. THE Project SHALL provide .env.example file listing all required VITE_FIREBASE_* variables
2. THE .env.example SHALL include VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_STORAGE_BUCKET, VITE_FIREBASE_MESSAGING_SENDER_ID, VITE_FIREBASE_APP_ID, VITE_FIREBASE_RECAPTCHA_SITE_KEY, and VITE_USE_EMULATOR
3. THE Project SHALL provide firebase.json with hosting, functions, firestore, and emulators configuration
4. THE Project SHALL provide .firebaserc with projects object containing default Firebase project ID placeholder
5. THE Project SHALL provide firestore.rules file with complete security rules implementation
6. THE Project SHALL provide firestore.indexes.json file with leaderboard composite index definition
7. THE Project SHALL provide FIREBASE_SETUP.md guide in Indonesian language
8. THE FIREBASE_SETUP.md SHALL document creating Firebase project in console
9. THE FIREBASE_SETUP.md SHALL document enabling Google Sign-In and Anonymous Authentication providers
10. THE FIREBASE_SETUP.md SHALL document adding authorized domains for OAuth redirects
11. THE FIREBASE_SETUP.md SHALL document creating Firestore database in production mode
12. THE FIREBASE_SETUP.md SHALL document upgrading to Blaze plan and configuring budget alerts
13. THE FIREBASE_SETUP.md SHALL document registering app and obtaining configuration values
14. THE FIREBASE_SETUP.md SHALL document enabling App Check with reCAPTCHA v3 and obtaining site key
15. THE FIREBASE_SETUP.md SHALL document installing Firebase CLI and logging in
16. THE FIREBASE_SETUP.md SHALL document deploying firestore rules, indexes, and Cloud Functions
17. THE FIREBASE_SETUP.md SHALL document running local emulator suite for development
18. THE FIREBASE_SETUP.md SHALL document obtaining App Check debug token for local development
19. THE Frontend build command "npm run build" SHALL complete without TypeScript errors
20. THE Functions build command "npm --prefix functions run build" SHALL complete without TypeScript errors

### Requirement 27: Error Handling and Offline Experience

**User Story:** As a player, I want clear error messages and graceful degradation when network fails, so that I understand what happened and can retry.

#### Acceptance Criteria

1. WHEN ANY Cloud Function call fails due to network error, THEN THE System SHALL display toast or banner with user-friendly message
2. THE Error messages SHALL avoid technical jargon and provide actionable guidance
3. WHEN THE startRun fails, THEN THE System SHALL display error and prevent mission launch
4. WHEN THE Checkpoint submission fails, THEN THE System SHALL log error but continue gameplay without interruption
5. WHEN THE finalizeRun fails, THEN THE System SHALL display error and offer retry button on Debrief screen
6. WHEN THE purchaseShip fails after partial deduction, THEN THE Server idempotency SHALL prevent double-charging
7. WHEN THE claimContract fails, THEN THE System SHALL keep "KLAIM" button enabled for retry
8. WHEN THE Leaderboard query fails, THEN THE Modal SHALL display offline message with refresh button
9. WHEN THE Profile query fails, THEN THE Modal SHALL display error message with retry option
10. WHEN THE User is offline during authentication, THEN THE Entry_Gate SHALL display connectivity error
11. THE System SHALL implement exponential backoff for retried operations
12. THE System SHALL provide manual refresh controls for data-dependent screens
13. THE Loading states SHALL timeout after 30 seconds and show error
14. THE Error boundaries SHALL catch React errors and display fallback UI
15. THE System SHALL log errors to console for developer debugging without exposing sensitive data to users

### Requirement 28: Design System Compliance

**User Story:** As a designer, I want all new UI components to follow the existing design system, so that visual consistency is maintained.

#### Acceptance Criteria

1. ALL new UI components SHALL use color tokens from DESIGN.md: --bg-canvas, --bg-surface, --bg-elevated, --border-hairline, --text-primary, --text-secondary, --accent-primary, --sem-coin, --sem-permanent, etc.
2. ALL new UI components SHALL use font families: Barlow Condensed for display/CTA, IBM Plex Sans for UI body, IBM Plex Mono with tabular-nums for all numbers
3. ALL chamfer CTA buttons SHALL use 45-degree clip-path polygon exactly as existing "MULAI MISI" button
4. ALL outlined buttons SHALL use --border-strong 1px border with hover state using --bg-elevated background
5. ALL panels SHALL use --bg-surface background with 4px border radius and hairline borders
6. ALL modal backdrops SHALL use --bg-backdrop without blur effects
7. ALL progress bars SHALL use 4px track height with fill clamped to 0-100% width
8. ALL badge elements SHALL use 2px border radius
9. ALL tab indicators SHALL use 2px underline in --accent-primary color
10. ALL number displays SHALL use IBM Plex Mono font with tabular-nums variant
11. ALL coin amounts SHALL use --sem-coin color (#E0A93E)
12. ALL emerald indicators (checkmarks, owned status) SHALL use --sem-permanent color (#3BB28F)
13. ALL amber warnings and guest badges SHALL use --sem-coin color
14. ALL coral dangers and errors SHALL use --sem-danger color (#D95864)
15. ALL motion animations SHALL use 150-220ms duration with cubic-bezier(0.16, 1, 0.3, 1) easing
16. ALL hover transitions SHALL respect prefers-reduced-motion: reduce media query
17. THE Entry_Gate, Callsign_Setup, Leaderboard, and Profile components SHALL NOT use glassmorphism, neon glow, gradient text, or nested cards
18. THE Pilot_Avatar SVG designs SHALL follow monochrome slate base with ice-cyan accents and render clearly at 24px, 48px, and 96px
19. ALL new components SHALL be responsive with breakpoint at 1024px using bottom sheets or stacked layouts
20. ALL new sections in DESIGN.md SHALL document component patterns, do not modify existing token or layout sections

### Requirement 29: Type Safety and Code Quality

**User Story:** As a developer, I want TypeScript types for all Firebase data structures, so that compile-time errors catch schema mismatches.

#### Acceptance Criteria

1. THE functions/src/ SHALL define TypeScript interfaces for all Firestore document schemas
2. THE interface PlayerDocument SHALL match players/{uid} field structure
3. THE interface PublicProfileDocument SHALL match public_profiles/{uid} field structure
4. THE interface LeaderboardEntry SHALL match leaderboard/{uid} field structure
5. THE interface UsernameReservation SHALL match usernames/{displayNameLower} field structure
6. THE interface RunDocument SHALL match runs/{runId} field structure
7. THE interface SuspiciousRunDocument SHALL match suspicious_runs/{runId} field structure
8. THE interface RateLimitDocument SHALL match rate_limits/{uid} field structure
9. THE Cloud Functions SHALL use proper typing for callable function data parameters
10. THE Cloud Functions SHALL validate input data against expected schemas before processing
11. THE Frontend src/lib/api.ts SHALL define TypeScript return types for all Cloud Function calls
12. THE Frontend SHALL use existing types.ts interfaces where applicable
13. THE npm run typecheck command SHALL pass without errors for frontend
14. THE npm --prefix functions run build command SHALL pass without TypeScript errors
15. THE Cloud Functions SHALL use strict TypeScript configuration with noImplicitAny and strictNullChecks enabled

### Requirement 30: Testing and Validation Checklist

**User Story:** As a QA tester, I want a comprehensive test scenario checklist, so that I can verify all integration points work correctly.

#### Acceptance Criteria

1. THE Deliverable SHALL include test scenario checklist for manual testing in emulator
2. THE Checklist SHALL include scenario: New Google login cancelled at popup creates zero Firestore documents
3. THE Checklist SHALL include scenario: New Google login cancelled at Callsign_Setup creates zero Firestore documents
4. THE Checklist SHALL include scenario: Tab closed during Callsign_Setup creates zero documents and redirects to Callsign_Setup on reopen
5. THE Checklist SHALL include scenario: Guest account appears in leaderboard with GUEST badge
6. THE Checklist SHALL include scenario: Guest upgrade to Google preserves all coins, ships, scores, achievements, contracts, and codex
7. THE Checklist SHALL include scenario: Guest upgrade updates displayName in leaderboard entry immediately
8. THE Checklist SHALL include scenario: Credential-already-in-use error displays modal with two options
9. THE Checklist SHALL include scenario: Google account rename updates Profile_Pill, leaderboard, and public profile
10. THE Checklist SHALL include scenario: Ship purchase deducts coins and unlocks ship atomically
11. THE Checklist SHALL include scenario: Revive deducts 250 coins and sets reviveUsed flag atomically
12. THE Checklist SHALL include scenario: Pausing for long duration does not trigger suspicious flag
13. THE Checklist SHALL include scenario: Duplicate finalizeRun call with same runId is rejected
14. THE Checklist SHALL include scenario: localStorage manipulation of coins does not affect cloud balance
15. THE Checklist SHALL include scenario: Submitting impossible score creates suspicious_runs entry without updating leaderboard
16. THE Checklist SHALL include scenario: Achievement claim grants coins and updates claimedAchievements array
17. THE Checklist SHALL include scenario: Contract claim grants coins, removes contract, and generates replacement
18. THE Checklist SHALL include scenario: Offline gameplay blocks startRun with clear error message
19. THE Checklist SHALL include scenario: Checkpoint failure during gameplay does not interrupt play
20. THE Checklist SHALL include scenario: All 10 ships, 4 bosses, physics, achievements, Tactical Scan, and Codex function identically to pre-integration build
