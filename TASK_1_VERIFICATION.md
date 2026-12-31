# Task 1 Verification Checklist

Use this checklist to verify Task 1 (Firebase Infrastructure) is properly set up.

## ✅ File Creation Verification

Check that all required files exist:

```bash
# From project root, run:
ls -1 firebase.json .firebaserc firestore.rules firestore.indexes.json .env.example .gitignore FIREBASE_SETUP.md FIREBASE_QUICKSTART.md
ls -1 functions/package.json functions/tsconfig.json functions/README.md functions/.gitignore
ls -1 functions/src/index.ts
```

**Expected output:** All files listed without "No such file" errors

## ✅ Configuration File Validation

### Validate JSON Files

```bash
# Check firebase.json is valid JSON
node -e "JSON.parse(require('fs').readFileSync('firebase.json', 'utf8'))" && echo "✅ firebase.json valid"

# Check .firebaserc is valid JSON
node -e "JSON.parse(require('fs').readFileSync('.firebaserc', 'utf8'))" && echo "✅ .firebaserc valid"

# Check firestore.indexes.json is valid JSON
node -e "JSON.parse(require('fs').readFileSync('firestore.indexes.json', 'utf8'))" && echo "✅ firestore.indexes.json valid"

# Check functions/package.json is valid JSON
node -e "JSON.parse(require('fs').readFileSync('functions/package.json', 'utf8'))" && echo "✅ functions/package.json valid"

# Check functions/tsconfig.json is valid JSON
node -e "JSON.parse(require('fs').readFileSync('functions/tsconfig.json', 'utf8'))" && echo "✅ functions/tsconfig.json valid"
```

### Verify Package.json Scripts

```bash
# Check that Firebase scripts were added
grep -q "emulators" package.json && echo "✅ emulators script added"
grep -q "functions:build" package.json && echo "✅ functions:build script added"
grep -q "deploy:all" package.json && echo "✅ deploy:all script added"
```

## ✅ Configuration Content Verification

### firebase.json Requirements

- [ ] `firestore.rules` referenced
- [ ] `firestore.indexes.json` referenced
- [ ] Functions source set to `functions` directory
- [ ] Node.js 20 runtime specified
- [ ] Emulator ports configured (Auth: 9099, Functions: 5001, Firestore: 8080, UI: 4000)
- [ ] Hosting configured with `dist` as public directory
- [ ] SPA rewrite rule present

**Quick check:**
```bash
grep -c "nodejs20" firebase.json && echo "✅ Node.js 20 runtime configured"
grep -c "9099" firebase.json && echo "✅ Auth emulator port set"
grep -c "\"dist\"" firebase.json && echo "✅ Hosting public directory set"
```

### firestore.rules Requirements

- [ ] `rules_version = '2'` declared
- [ ] `players/{uid}` collection: owner read-only
- [ ] `public_profiles/{uid}` collection: authenticated read
- [ ] `leaderboard/{uid}` collection: authenticated read
- [ ] `usernames/{displayNameLower}` collection: authenticated read
- [ ] `runs/{runId}` collection: owner read-only
- [ ] All writes set to `false` (backend-authoritative)

**Quick check:**
```bash
grep -q "rules_version = '2'" firestore.rules && echo "✅ Rules version 2"
grep -c "allow write: if false" firestore.rules | awk '{if($1>=5) print "✅ Backend-authoritative pattern enforced"; else print "❌ Missing write restrictions"}'
```

### firestore.indexes.json Requirements

- [ ] Composite index on `leaderboard` collection
- [ ] `score` field with `DESCENDING` order
- [ ] `submittedAt` field with `DESCENDING` order

**Quick check:**
```bash
grep -q "leaderboard" firestore.indexes.json && echo "✅ Leaderboard index defined"
grep -q "score" firestore.indexes.json && echo "✅ Score field indexed"
```

### .env.example Requirements

- [ ] `VITE_FIREBASE_API_KEY` present
- [ ] `VITE_FIREBASE_AUTH_DOMAIN` present
- [ ] `VITE_FIREBASE_PROJECT_ID` present
- [ ] `VITE_FIREBASE_STORAGE_BUCKET` present
- [ ] `VITE_FIREBASE_MESSAGING_SENDER_ID` present
- [ ] `VITE_FIREBASE_APP_ID` present
- [ ] `VITE_FIREBASE_APP_CHECK_RECAPTCHA_SITE_KEY` present
- [ ] `VITE_USE_EMULATOR` present

**Quick check:**
```bash
grep -c "VITE_FIREBASE_" .env.example | awk '{if($1>=7) print "✅ All Firebase env vars documented"; else print "❌ Missing env vars"}'
```

### .gitignore Requirements

- [ ] `.env` excluded
- [ ] `.env.local` excluded
- [ ] `.env.*.local` excluded
- [ ] `node_modules/` excluded
- [ ] `dist/` excluded
- [ ] `.firebase/` excluded
- [ ] Firebase debug logs excluded

**Quick check:**
```bash
grep -q "^\.env$" .gitignore && echo "✅ .env excluded from git"
grep -q "node_modules" .gitignore && echo "✅ node_modules excluded"
grep -q ".firebase" .gitignore && echo "✅ Firebase cache excluded"
```

### functions/package.json Requirements

- [ ] `"engines": { "node": "20" }` specified
- [ ] `firebase-admin` dependency present
- [ ] `firebase-functions` v5+ dependency present
- [ ] `typescript` dev dependency present
- [ ] `build` script present
- [ ] `deploy` script present

**Quick check:**
```bash
grep -q '"node": "20"' functions/package.json && echo "✅ Node 20 engine requirement"
grep -q "firebase-admin" functions/package.json && echo "✅ firebase-admin dependency"
grep -q "firebase-functions" functions/package.json && echo "✅ firebase-functions dependency"
```

### functions/tsconfig.json Requirements

- [ ] `"module": "commonjs"` (required for Cloud Functions)
- [ ] `"target": "ES2021"` or higher
- [ ] `"strict": true` enabled
- [ ] `"outDir": "lib"` specified
- [ ] `"sourceMap": true` for debugging

**Quick check:**
```bash
grep -q '"module": "commonjs"' functions/tsconfig.json && echo "✅ CommonJS module format"
grep -q '"strict": true' functions/tsconfig.json && echo "✅ Strict mode enabled"
grep -q '"outDir": "lib"' functions/tsconfig.json && echo "✅ Output directory configured"
```

## ✅ Documentation Verification

### FIREBASE_SETUP.md

- [ ] Step-by-step Firebase Console instructions
- [ ] Blaze plan upgrade documented
- [ ] Auth provider setup (Google + Anonymous)
- [ ] Firestore database creation
- [ ] App Check configuration with reCAPTCHA v3
- [ ] Environment variable setup
- [ ] Deployment commands
- [ ] Emulator setup instructions
- [ ] Troubleshooting section

**Quick check:**
```bash
grep -c "Step [0-9]" FIREBASE_SETUP.md | awk '{if($1>=10) print "✅ Comprehensive setup guide"; else print "❌ Missing steps"}'
```

### FIREBASE_QUICKSTART.md

- [ ] Quick setup commands
- [ ] Daily development workflow
- [ ] Common Firebase commands
- [ ] Emulator endpoint URLs
- [ ] Troubleshooting quick fixes

**Quick check:**
```bash
grep -q "Quick Start" FIREBASE_QUICKSTART.md && echo "✅ Quickstart guide present"
grep -q "localhost:4000" FIREBASE_QUICKSTART.md && echo "✅ Emulator URLs documented"
```

### functions/README.md

- [ ] Architecture overview
- [ ] Function catalog by wave
- [ ] Development commands
- [ ] Anti-cheat validation strategy
- [ ] Rate limiting specifications
- [ ] Security considerations

**Quick check:**
```bash
grep -q "Architecture" functions/README.md && echo "✅ Architecture documented"
grep -q "Wave 1" functions/README.md && echo "✅ Function waves documented"
```

## ✅ TypeScript Configuration Test

```bash
# Check functions TypeScript compiles (should show placeholder is valid)
cd functions
npm install --silent
npx tsc --noEmit && echo "✅ Functions TypeScript configuration valid" || echo "❌ TypeScript errors"
cd ..
```

## ✅ Firebase CLI Validation

```bash
# Check Firebase CLI is installed
firebase --version && echo "✅ Firebase CLI installed" || echo "❌ Install Firebase CLI: npm install -g firebase-tools"

# Validate firebase.json structure
firebase projects:list > /dev/null 2>&1 && echo "✅ Firebase CLI authenticated" || echo "⚠️  Run 'firebase login' to authenticate"
```

## ✅ Requirements Coverage Mapping

| Requirement | File(s) | Status |
|-------------|---------|--------|
| 26.1 Firebase Project Setup | firebase.json, .firebaserc, FIREBASE_SETUP.md | ✅ |
| 26.2 Auth Configuration | FIREBASE_SETUP.md | ✅ |
| 26.3 Firestore Database | firestore.rules, firestore.indexes.json | ✅ |
| 26.4 Cloud Functions | functions/*, firebase.json | ✅ |
| 26.5 App Check | .env.example, FIREBASE_SETUP.md | ✅ |
| 26.6 Environment Variables | .env.example, .gitignore | ✅ |
| 26.7 Emulator Suite | firebase.json (emulators section) | ✅ |
| 26.8 Security Rules | firestore.rules | ✅ |
| 26.9 Deployment Config | firebase.json, package.json scripts | ✅ |
| 26.10 Documentation | FIREBASE_SETUP.md, FIREBASE_QUICKSTART.md, functions/README.md | ✅ |

## ✅ Manual Testing Steps

After completing Firebase Console setup:

### 1. Test Emulator Start

```bash
npm run emulators
```

**Expected:**
- Auth emulator starts on port 9099
- Functions emulator starts on port 5001
- Firestore emulator starts on port 8080
- Emulator UI accessible at http://localhost:4000
- No error messages in console

**Stop with:** Ctrl+C

### 2. Test Functions Build

```bash
npm run functions:build
```

**Expected:**
- TypeScript compiles successfully
- `functions/lib/` directory created
- `functions/lib/index.js` exists
- No compilation errors

### 3. Test Firebase Project Connection

```bash
firebase use --add
# Select your project
firebase projects:list
```

**Expected:**
- Your project appears in list
- `.firebaserc` updated with your selection

### 4. Test Rules Deployment

```bash
firebase deploy --only firestore:rules --project YOUR_PROJECT_ID
```

**Expected:**
- Rules upload successfully
- No syntax errors
- Firebase Console shows updated rules

### 5. Test Indexes Deployment

```bash
firebase deploy --only firestore:indexes --project YOUR_PROJECT_ID
```

**Expected:**
- Index creation initiated
- Leaderboard composite index building
- Check status in Firebase Console

## 🎯 Success Criteria

Task 1 is COMPLETE when:

- ✅ All 13+ files created and well-formed
- ✅ All JSON files pass validation
- ✅ TypeScript configuration compiles without errors
- ✅ Firebase emulators start successfully
- ✅ Security rules deploy without errors
- ✅ Indexes deploy without errors
- ✅ Documentation is comprehensive and accurate
- ✅ All 10 requirements (26.1-26.10) covered

## ⚠️ Known Limitations

This task intentionally does NOT include:

- ❌ Actual Firebase project creation (manual Console step)
- ❌ .env file with real credentials (developer must create)
- ❌ Firebase CLI authentication (developer must `firebase login`)
- ❌ Cloud Functions implementation (placeholder only, Wave 1-4)
- ❌ Frontend Firebase SDK initialization (Task 11)
- ❌ Detailed security rules (enhanced in later waves)

These are intentional and will be addressed in subsequent tasks or by the developer following FIREBASE_SETUP.md.

## 📊 Verification Report

Run this complete verification:

```bash
echo "=== TASK 1 VERIFICATION REPORT ==="
echo ""
echo "File Existence:"
ls firebase.json .firebaserc firestore.rules firestore.indexes.json .env.example > /dev/null 2>&1 && echo "  ✅ Root config files" || echo "  ❌ Missing root files"
ls functions/package.json functions/tsconfig.json functions/src/index.ts > /dev/null 2>&1 && echo "  ✅ Functions files" || echo "  ❌ Missing functions files"
ls FIREBASE_SETUP.md FIREBASE_QUICKSTART.md functions/README.md > /dev/null 2>&1 && echo "  ✅ Documentation" || echo "  ❌ Missing docs"
echo ""
echo "JSON Validation:"
node -e "JSON.parse(require('fs').readFileSync('firebase.json', 'utf8'))" 2>/dev/null && echo "  ✅ firebase.json" || echo "  ❌ firebase.json invalid"
node -e "JSON.parse(require('fs').readFileSync('.firebaserc', 'utf8'))" 2>/dev/null && echo "  ✅ .firebaserc" || echo "  ❌ .firebaserc invalid"
node -e "JSON.parse(require('fs').readFileSync('functions/package.json', 'utf8'))" 2>/dev/null && echo "  ✅ functions/package.json" || echo "  ❌ functions/package.json invalid"
echo ""
echo "Configuration:"
grep -q "nodejs20" firebase.json && echo "  ✅ Node.js 20 runtime" || echo "  ❌ Wrong runtime"
grep -q "rules_version = '2'" firestore.rules && echo "  ✅ Firestore rules v2" || echo "  ❌ Wrong rules version"
grep -q "VITE_USE_EMULATOR" .env.example && echo "  ✅ Emulator flag in .env.example" || echo "  ❌ Missing emulator flag"
echo ""
echo "Git Safety:"
grep -q "^\.env$" .gitignore && echo "  ✅ .env excluded from git" || echo "  ❌ .env NOT excluded!"
echo ""
echo "=== END REPORT ==="
```

Save output and confirm all items show ✅
