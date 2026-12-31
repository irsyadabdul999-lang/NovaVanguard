/**
 * Firebase Configuration Module
 * 
 * Initializes Firebase app with configuration from environment variables.
 * Sets up Auth, Firestore, Functions, and App Check services.
 * Connects to emulators when VITE_USE_EMULATOR is true.
 * 
 * Requirements: 14.1, 14.2, 14.10, 26.11, 26.12, 26.13
 */

import { initializeApp, type FirebaseApp } from 'firebase/app';
import { 
  getAuth, 
  connectAuthEmulator, 
  GoogleAuthProvider,
  type Auth 
} from 'firebase/auth';
import { 
  getFirestore, 
  connectFirestoreEmulator,
  type Firestore 
} from 'firebase/firestore';
import { 
  getFunctions, 
  connectFunctionsEmulator,
  type Functions 
} from 'firebase/functions';
import { 
  initializeAppCheck, 
  ReCaptchaV3Provider,
  type AppCheck 
} from 'firebase/app-check';

// Firebase configuration from environment variables
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// Validate required environment variables
const requiredEnvVars = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

for (const varName of requiredEnvVars) {
  if (!import.meta.env[varName]) {
    throw new Error(
      `Missing required environment variable: ${varName}. ` +
      `Please check your .env file and ensure all VITE_FIREBASE_* variables are set.`
    );
  }
}

// Initialize Firebase app
export const app: FirebaseApp = initializeApp(firebaseConfig);

// Initialize Firebase services
export const auth: Auth = getAuth(app);
export const db: Firestore = getFirestore(app);
export const functions: Functions = getFunctions(app);

// Configure Google Auth Provider
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account', // Force account selection every time
});

// Initialize App Check
let appCheck: AppCheck | undefined;

try {
  const useEmulator = import.meta.env.VITE_USE_EMULATOR === 'true';
  
  if (useEmulator) {
    // Development: Use debug token for App Check bypass
    const debugToken = import.meta.env.VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN;
    
    if (debugToken) {
      // Set debug token for local development
      (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
    }
    
    // In emulator mode, App Check is bypassed automatically
    console.log('[Firebase] Running in emulator mode - App Check bypassed');
  } else {
    // Production: Use reCAPTCHA v3
    const recaptchaSiteKey = import.meta.env.VITE_FIREBASE_APP_CHECK_RECAPTCHA_SITE_KEY;
    
    if (!recaptchaSiteKey) {
      console.warn(
        '[Firebase] VITE_FIREBASE_APP_CHECK_RECAPTCHA_SITE_KEY not set. ' +
        'App Check will not be initialized. This is required for production.'
      );
    } else {
      appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
      console.log('[Firebase] App Check initialized with reCAPTCHA v3');
    }
  }
} catch (error) {
  console.error('[Firebase] Error initializing App Check:', error);
}

export { appCheck };

// Connect to emulators in development mode
const useEmulator = import.meta.env.VITE_USE_EMULATOR === 'true';

if (useEmulator) {
  try {
    // Auth Emulator (default port: 9099)
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { 
      disableWarnings: true 
    });
    console.log('[Firebase] Connected to Auth Emulator at http://127.0.0.1:9099');

    // Firestore Emulator (default port: 8080)
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    console.log('[Firebase] Connected to Firestore Emulator at http://127.0.0.1:8080');

    // Functions Emulator (default port: 5001)
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
    console.log('[Firebase] Connected to Functions Emulator at http://127.0.0.1:5001');

    console.log('[Firebase] ✓ All emulators connected successfully');
  } catch (error) {
    console.error('[Firebase] Error connecting to emulators:', error);
    console.error('[Firebase] Make sure Firebase emulators are running: npm run emulators');
  }
} else {
  console.log('[Firebase] Running in production mode');
}

// Export initialization status for debugging
export const firebaseInitialized = {
  app: !!app,
  auth: !!auth,
  db: !!db,
  functions: !!functions,
  appCheck: !!appCheck,
  emulatorMode: useEmulator,
};

// Log Firebase initialization status
console.log('[Firebase] Initialization complete:', {
  projectId: firebaseConfig.projectId,
  emulatorMode: useEmulator,
  services: {
    auth: firebaseInitialized.auth,
    firestore: firebaseInitialized.db,
    functions: firebaseInitialized.functions,
    appCheck: firebaseInitialized.appCheck,
  },
});
