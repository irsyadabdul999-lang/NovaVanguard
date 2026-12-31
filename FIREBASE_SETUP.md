# Firebase Setup Guide for NOVA VANGUARD

This guide walks through the complete Firebase project setup required for NOVA VANGUARD's backend integration.

## Prerequisites

- Node.js 20+ installed
- npm or yarn package manager
- Firebase CLI installed: `npm install -g firebase-tools`
- Google account for Firebase Console access

## Step 1: Create Firebase Project

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Click **Add project**
3. Project name: `Nova Vanguard` (or your preferred name)
4. Enable Google Analytics (recommended for monitoring)
5. Wait for project creation to complete

## Step 2: Upgrade to Blaze Plan

Cloud Functions v2 requires the Blaze (pay-as-you-go) plan:

1. In Firebase Console, click **Upgrade** in the left sidebar
2. Select **Blaze plan**
3. Configure billing account
4. Set up **Budget alerts** (recommended: $25/month threshold)

## Step 3: Enable Firebase Services

### 3.1 Authentication

1. Navigate to **Build > Authentication**
2. Click **Get started**
3. Enable **Google** sign-in provider:
   - Toggle enabled
   - Set project support email
   - Save
4. Enable **Anonymous** sign-in provider:
   - Toggle enabled
   - Save

### 3.2 Firestore Database

1. Navigate to **Build > Firestore Database**
2. Click **Create database**
3. Start in **production mode** (we'll deploy security rules shortly)
4. Choose location: `us-central1` (or closest to target audience)
5. Click **Enable**

### 3.3 Cloud Functions

Cloud Functions will be deployed automatically when you run `firebase deploy --only functions` after completing setup.

### 3.4 App Check

1. Navigate to **Build > App Check**
2. Click **Get started**
3. Register your web app
4. Select **reCAPTCHA v3** as the provider
5. Register site:
   - For production: add your production domain
   - For development: add `localhost`
6. Copy the **reCAPTCHA site key** (you'll need this for `.env`)
7. Enable enforcement for:
   - Firestore
   - Cloud Functions
8. Set enforcement to **Monitor** mode initially for testing

## Step 4: Configure Web App

1. In Firebase Console, go to **Project Settings** (gear icon)
2. Scroll to **Your apps** section
3. Click **Add app** > **Web** (</> icon)
4. App nickname: `Nova Vanguard Web`
5. Check **Also set up Firebase Hosting** (optional but recommended)
6. Register app
7. Copy the Firebase configuration object

## Step 5: Create Environment File

1. In your project root, copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```

2. Fill in the values from Firebase Console:
   ```env
   VITE_FIREBASE_API_KEY=your-api-key-from-config
   VITE_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=your-project-id
   VITE_FIREBASE_STORAGE_BUCKET=your-project-id.appspot.com
   VITE_FIREBASE_MESSAGING_SENDER_ID=your-sender-id
   VITE_FIREBASE_APP_ID=your-app-id
   VITE_FIREBASE_APP_CHECK_RECAPTCHA_SITE_KEY=your-recaptcha-site-key
   VITE_USE_EMULATOR=true
   ```

3. **Important:** Never commit `.env` to version control. It's already in `.gitignore`.

## Step 6: Update Firebase Project ID

1. Open `.firebaserc` in your project root
2. Replace `nova-vanguard-prod` with your actual Firebase project ID:
   ```json
   {
     "projects": {
       "default": "your-actual-project-id"
     }
   }
   ```

## Step 7: Install Dependencies

### Root project dependencies (already done):
```bash
npm install
```

### Functions dependencies:
```bash
cd functions
npm install
cd ..
```

## Step 8: Deploy Firebase Configuration

### 8.1 Login to Firebase CLI
```bash
firebase login
```

### 8.2 Deploy Firestore Rules
```bash
firebase deploy --only firestore:rules
```

### 8.3 Deploy Firestore Indexes
```bash
firebase deploy --only firestore:indexes
```

### 8.4 Build and Deploy Cloud Functions
```bash
cd functions
npm run build
cd ..
firebase deploy --only functions
```

**Note:** Initial deployment will show no functions since the implementation is in subsequent tasks. This is expected.

## Step 9: Set Up Local Development with Emulators

### 9.1 Install Emulator Suite (if not already installed)
```bash
firebase init emulators
```

Select:
- Authentication Emulator
- Functions Emulator
- Firestore Emulator
- Emulator UI

Ports are already configured in `firebase.json`.

### 9.2 Start Emulators
```bash
firebase emulators:start
```

This will start:
- Auth Emulator: http://localhost:9099
- Functions Emulator: http://localhost:5001
- Firestore Emulator: http://localhost:8080
- Emulator UI: http://localhost:4000

### 9.3 Enable Emulator Mode in Development

Ensure your `.env` file has:
```env
VITE_USE_EMULATOR=true
```

## Step 10: Configure Authorized Domains

For production deployment:

1. In Firebase Console, go to **Authentication > Settings > Authorized domains**
2. Add your production domain (e.g., `nova-vanguard.web.app`, `yourdomain.com`)
3. `localhost` is already authorized by default for development

## Step 11: Generate App Check Debug Token (Optional)

For local development without reCAPTCHA prompts:

1. In Firebase Console, go to **App Check > Apps**
2. Select your web app
3. Click **Manage debug tokens**
4. Click **Add debug token**
5. Copy the token
6. Add to `.env`:
   ```env
   VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN=your-debug-token
   ```

## Verification Checklist

After completing setup, verify:

- [ ] Firebase project created and upgraded to Blaze plan
- [ ] Budget alerts configured
- [ ] Google and Anonymous auth providers enabled
- [ ] Firestore database created
- [ ] App Check enabled with reCAPTCHA v3
- [ ] `.env` file created and populated (not committed)
- [ ] `.firebaserc` updated with correct project ID
- [ ] Firestore rules deployed
- [ ] Firestore indexes deployed
- [ ] Functions dependencies installed
- [ ] Emulator suite configured
- [ ] Can start emulators successfully

## Development Workflow

### Local Development
```bash
# Terminal 1: Start Firebase Emulators
firebase emulators:start

# Terminal 2: Start Vite dev server
npm run dev
```

### Production Build
```bash
# Build frontend
npm run build

# Deploy to Firebase Hosting (optional)
firebase deploy --only hosting
```

### Deploy Functions
```bash
cd functions
npm run build
cd ..
firebase deploy --only functions
```

## Troubleshooting

### "Billing account not configured"
- Ensure you've upgraded to Blaze plan in Firebase Console

### "Permission denied" on Firestore
- Check that security rules are deployed: `firebase deploy --only firestore:rules`
- Verify user is authenticated
- Check App Check is properly configured

### Emulator connection refused
- Ensure emulators are running: `firebase emulators:start`
- Check `.env` has `VITE_USE_EMULATOR=true`
- Verify ports are not in use by other processes

### Functions not deploying
- Check Node.js version: `node --version` (must be 20+)
- Ensure TypeScript compiles: `cd functions && npm run build`
- Check functions/src/index.ts has valid exports

## Security Considerations

1. **Never commit `.env` files** - Contains sensitive API keys
2. **Enable App Check enforcement** - Switch from Monitor to Enforce mode after testing
3. **Review security rules** - Current rules are basic; will be enhanced in later tasks
4. **Set up budget alerts** - Prevent unexpected charges
5. **Use emulators for development** - Avoid unnecessary cloud usage and costs

## Next Steps

After completing this setup:
1. Wave 1 tasks will implement authentication Cloud Functions
2. Wave 2 will add economy management
3. Wave 3 will implement run session validation
4. Wave 4 will add profile and utility functions

## Support

- [Firebase Documentation](https://firebase.google.com/docs)
- [Cloud Functions v2 Guide](https://firebase.google.com/docs/functions)
- [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/get-started)
- [App Check Documentation](https://firebase.google.com/docs/app-check)
