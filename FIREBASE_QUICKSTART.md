# Firebase Integration - Quick Start

Fast reference for common Firebase operations during NOVA VANGUARD development.

## Initial Setup (One Time)

```bash
# 1. Install Firebase CLI globally
npm install -g firebase-tools

# 2. Install root dependencies
npm install

# 3. Install functions dependencies
cd functions && npm install && cd ..

# 4. Create .env from template
cp .env.example .env
# Then edit .env with your Firebase project credentials

# 5. Update .firebaserc with your project ID
# Edit .firebaserc and replace 'nova-vanguard-prod' with your project ID

# 6. Login to Firebase
firebase login

# 7. Deploy rules and indexes
firebase deploy --only firestore:rules,firestore:indexes
```

## Daily Development Workflow

### Option A: With Firebase Emulators (Recommended)

```bash
# Terminal 1: Start Firebase Emulators
npm run emulators

# Terminal 2: Start Vite dev server
npm run dev
```

Then open http://localhost:5173

**Benefits:**
- No cloud costs during development
- Faster iteration (no network latency)
- Can work offline
- Emulator UI at http://localhost:4000

**Setup:** Ensure `.env` has `VITE_USE_EMULATOR=true`

### Option B: Against Production Firebase

```bash
# Start Vite dev server only
npm run dev
```

**Setup:** Set `VITE_USE_EMULATOR=false` in `.env`

**Warning:** Uses production Firebase (incurs costs, affects live data)

## Common Commands

### Firebase Emulators

```bash
# Start all emulators
npm run emulators

# Start with data export/import (preserves data between sessions)
npm run emulators:export

# Stop emulators
# Ctrl+C in terminal
```

### Cloud Functions

```bash
# Build functions TypeScript
npm run functions:build

# Deploy functions only
npm run functions:deploy

# View function logs
cd functions && npm run logs
```

### Firestore

```bash
# Deploy security rules
npm run deploy:rules

# Deploy indexes
npm run deploy:indexes

# Deploy both
firebase deploy --only firestore
```

### Full Deployment

```bash
# Build everything and deploy
npm run deploy:all

# Deploy specific services
npm run deploy:hosting    # Frontend only
npm run functions:deploy  # Functions only
```

## Project Structure

```
/
├── functions/              # Cloud Functions (Node.js 20)
│   ├── src/
│   │   └── index.ts       # Function exports (placeholder)
│   ├── package.json
│   └── tsconfig.json
├── src/                   # Frontend React app
├── firebase.json          # Firebase config
├── .firebaserc            # Project aliases
├── firestore.rules        # Security rules
├── firestore.indexes.json # Database indexes
├── .env                   # Local config (DO NOT COMMIT)
└── .env.example           # Template for .env
```

## Environment Variables

Required in `.env`:

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_APP_CHECK_RECAPTCHA_SITE_KEY=...
VITE_USE_EMULATOR=true
```

Get these from: Firebase Console > Project Settings > General > Your apps

## Emulator Endpoints

When `VITE_USE_EMULATOR=true`:

- **Emulator UI:** http://localhost:4000
- **Auth Emulator:** http://localhost:9099
- **Firestore Emulator:** http://localhost:8080
- **Functions Emulator:** http://localhost:5001

## Testing Authentication

### With Emulators

1. Start emulators: `npm run emulators`
2. Open Emulator UI: http://localhost:4000
3. Go to **Authentication** tab
4. Add test users manually or sign in through app
5. No real Google account needed

### Production

1. Ensure `.env` has `VITE_USE_EMULATOR=false`
2. Use real Google account for sign-in
3. Guest accounts work automatically

## Troubleshooting

### "Module not found" in functions

```bash
cd functions
npm install
npm run build
```

### Emulator won't start - "Port already in use"

```bash
# Find and kill process using port 8080 (or other port)
lsof -ti:8080 | xargs kill -9
```

### ".env not loaded" or "undefined" errors

- Check `.env` exists in project root (not `src/`)
- Variables must start with `VITE_` prefix
- Restart Vite dev server after changing `.env`

### "Permission denied" in Firestore

- Check security rules deployed: `npm run deploy:rules`
- Verify user is authenticated
- Check emulator is running if using emulators

### Functions not found (404)

- Ensure functions are deployed: `npm run functions:deploy`
- Check function name matches client call
- Verify region matches (default: us-central1)

## Firebase Console URLs

- **Project Overview:** https://console.firebase.google.com/project/YOUR_PROJECT_ID
- **Authentication:** https://console.firebase.google.com/project/YOUR_PROJECT_ID/authentication/users
- **Firestore:** https://console.firebase.google.com/project/YOUR_PROJECT_ID/firestore
- **Functions:** https://console.firebase.google.com/project/YOUR_PROJECT_ID/functions
- **App Check:** https://console.firebase.google.com/project/YOUR_PROJECT_ID/appcheck

## Cost Management

### Free Tier Limits (Spark Plan)

- Firestore: 1GB storage, 50K reads/day, 20K writes/day
- Auth: Unlimited
- Functions: Not available on free tier

### Blaze Plan (Pay-as-you-go)

- **Set up budget alerts** in Firebase Console > Usage and billing
- Use emulators for all development (zero cost)
- Monitor usage in Console

### Cost-Saving Tips

1. Use emulators for development
2. Set low budget alerts ($5-10)
3. Optimize Firestore queries (use limits, indexes)
4. Avoid unnecessary function invocations
5. Use Firestore batch operations

## Next Steps

After infrastructure setup:

1. ✅ Task 1: Infrastructure (Complete)
2. ⏭️ Task 2: Implement auth functions
3. ⏭️ Task 3: Implement economy functions
4. ⏭️ Task 4-7: Implement run session validation
5. ⏭️ Task 8-10: Implement profile functions
6. ⏭️ Task 11+: Integrate frontend components

## Resources

- Full setup guide: `FIREBASE_SETUP.md`
- Functions README: `functions/README.md`
- Firebase Docs: https://firebase.google.com/docs
- Cloud Functions Guide: https://firebase.google.com/docs/functions
