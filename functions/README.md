# NOVA VANGUARD Cloud Functions

Backend-authoritative game logic for Firebase integration.

## Architecture

This directory contains all Cloud Functions v2 implementations organized by feature:

```
functions/
├── src/
│   ├── index.ts              # Main entry point, exports all functions
│   ├── auth.ts              # Authentication functions (Wave 1)
│   ├── economy.ts           # Economy management (Wave 2)
│   ├── runSession.ts        # Run session validation (Wave 3)
│   ├── profile.ts           # Profile and utility functions (Wave 4)
│   └── utils/
│       ├── validation.ts    # Anti-cheat validation logic
│       ├── constants.ts     # Game constants mirrored from client
│       └── helpers.ts       # Shared utility functions
├── package.json
└── tsconfig.json
```

## Functions Overview

### Wave 1: Authentication (Task 2)

- `initGuestProfile` - Initialize new guest account with auto-generated callsign
- `completeGoogleProfile` - Complete Google account setup with custom callsign
- `upgradeGuestToGoogle` - Upgrade guest account to Google, preserving progress

### Wave 2: Economy (Task 3)

- `purchaseShip` - Buy ship with coins, validate price and ownership
- `saveShipColors` - Save custom color scheme for owned ship
- `selectShip` - Set active ship for next run
- `resetCodex` - Clear codex discoveries for 1000 coins
- `deletePlayerData` - Permanently delete all player data

### Wave 3: Run Sessions (Tasks 4-7)

- `startRun` - Initialize run session with server token and nonce
- `submitCheckpoint` - Record periodic progress snapshot
- `reviveWithCoins` - Deduct 250 coins and grant HP restoration
- `finalizeRun` - Validate run metrics and update player state

### Wave 4: Profile & Utility (Tasks 8-10)

- `renameCallsign` - Change display name (Google accounts only, 5s cooldown)
- `updateAvatar` - Set pilot avatar ID (1-6)
- `claimReward` - Bank achievement or contract reward coins

## Development

### Prerequisites

- Node.js 20+
- Firebase CLI installed globally
- Firebase project configured (see `/FIREBASE_SETUP.md`)

### Install Dependencies

```bash
npm install
```

### Build TypeScript

```bash
npm run build
```

### Watch Mode (auto-rebuild on changes)

```bash
npm run build:watch
```

### Run with Emulator

From project root:
```bash
firebase emulators:start
```

Or from functions directory:
```bash
npm run serve
```

### Deploy to Production

From project root:
```bash
firebase deploy --only functions
```

Or from functions directory:
```bash
npm run deploy
```

### View Logs

```bash
npm run logs
```

## TypeScript Configuration

- **Target:** ES2021
- **Module:** CommonJS (required for Cloud Functions)
- **Strict mode:** Enabled
- **Source maps:** Enabled for debugging

## Anti-Cheat Validation

All run finalization goes through multi-layered validation:

1. **Token verification** - Server-issued nonce prevents replay attacks
2. **Time consistency** - Client time vs server duration checks
3. **Score ceiling** - Mathematical maximum based on game constants
4. **Kill rate validation** - Spawner spawn rate limits
5. **Boss timeline** - Expected boss counts based on progression
6. **Checkpoint consistency** - Final metrics compared to periodic snapshots
7. **Buff validation** - Duration and stack limits from buffs.ts
8. **Coin breakdown** - Sources (crystal, boss, bonus) must align

Suspicious runs are flagged but not rejected to minimize false positives.

## Rate Limiting

Functions implement rate limiting to prevent abuse:

- `startRun`: Max 10 per minute per user
- `reviveWithCoins`: Max 5 per run
- `renameCallsign`: 5 second cooldown
- `claimReward`: Max 20 per minute per user

## Error Handling

All functions follow consistent error response format:

```typescript
{
  success: false,
  error: 'ERROR_CODE',
  message: 'Human-readable error message'
}
```

Client-side code should check `success` field and handle errors gracefully.

## Testing

### Unit Tests (Future)

```bash
npm test
```

### Integration Tests with Emulator

1. Start emulator suite: `firebase emulators:start`
2. Run test suite against emulator endpoints
3. Use Firebase Admin SDK in test mode

## Security

- All functions verify authentication via `context.auth`
- App Check enforcement prevents unauthorized access
- Firestore security rules enforce backend-authoritative pattern
- Sensitive operations use Firestore transactions for atomicity
- Username reservations prevent race conditions

## Performance

- Functions use 2nd generation runtime for better cold start performance
- Minimal dependencies to reduce bundle size
- Firestore batch operations where possible
- Efficient indexes for leaderboard queries

## Cost Optimization

- Functions use minimum memory allocation (256MB default)
- Aggressive timeout configuration (60s max)
- Emulator use for all development to avoid cloud costs
- Batch operations reduce Firestore read/write counts

## Monitoring

View function metrics in Firebase Console:

1. Go to **Functions** dashboard
2. Monitor invocations, errors, and execution time
3. Set up alerts for error rate thresholds
4. Use Cloud Logging for detailed debugging

## Common Issues

### "Billing account not configured"
- Ensure project is on Blaze plan
- Check billing is active in Google Cloud Console

### "CORS error" in browser
- Verify function region matches client configuration
- Check Firebase Hosting rewrites if using custom domain

### "Permission denied" writing to Firestore
- Functions must use Admin SDK (not client SDK)
- Security rules should allow Cloud Functions service account

### Cold starts
- 2nd gen functions have faster cold starts than 1st gen
- Keep bundle size small
- Consider min instances for critical functions (costs money)

## Documentation

- [Cloud Functions v2 Documentation](https://firebase.google.com/docs/functions)
- [Firebase Admin SDK](https://firebase.google.com/docs/admin/setup)
- [TypeScript Guide](https://firebase.google.com/docs/functions/typescript)
