/**
 * Authentication Utilities for Firebase Cloud Functions
 * 
 * Provides helper functions for:
 * - Authentication validation
 * - Rate limiting
 * - Username generation and validation
 * - Email masking
 */

import * as admin from 'firebase-admin';
import {CallableContext} from 'firebase-functions/v1/https';
import {HttpsError} from 'firebase-functions/v1/https';

/**
 * Extract and validate user ID from Firebase auth context
 * @param context - Firebase callable function context
 * @returns Authenticated user ID
 * @throws HttpsError if user is not authenticated
 */
export function validateAuth(context: CallableContext): string {
  if (!context.auth || !context.auth.uid) {
    throw new HttpsError(
      'unauthenticated',
      'User must be authenticated to perform this action'
    );
  }
  return context.auth.uid;
}

/**
 * Check rate limit for a specific action by a user
 * Rate limits are stored in Firestore at rate_limits/{uid} with action -> timestamps array
 * Old timestamps outside the window are automatically pruned
 * 
 * @param uid - User ID to check rate limit for
 * @param action - Action identifier (e.g., 'rename_callsign', 'purchase_ship')
 * @param limit - Maximum number of actions allowed in the time window
 * @param windowMinutes - Time window in minutes
 * @throws HttpsError if rate limit is exceeded
 */
export async function checkRateLimit(
  uid: string,
  action: string,
  limit: number,
  windowMinutes: number
): Promise<void> {
  const db = admin.firestore();
  const rateLimitRef = db.collection('rate_limits').doc(uid);
  
  const now = Date.now();
  const windowMs = windowMinutes * 60 * 1000;
  const cutoffTime = now - windowMs;
  
  try {
    await db.runTransaction(async (transaction) => {
      const doc = await transaction.get(rateLimitRef);
      
      let timestamps: number[] = [];
      if (doc.exists) {
        const data = doc.data();
        if (data && data[action] && Array.isArray(data[action])) {
          timestamps = data[action];
        }
      }
      
      // Prune old timestamps outside the window
      const validTimestamps = timestamps.filter((ts) => ts > cutoffTime);
      
      // Check if rate limit is exceeded
      if (validTimestamps.length >= limit) {
        const oldestTimestamp = Math.min(...validTimestamps);
        const resetTimeMs = oldestTimestamp + windowMs - now;
        const resetMinutes = Math.ceil(resetTimeMs / 60000);
        
        throw new HttpsError(
          'resource-exhausted',
          `Rate limit exceeded for ${action}. Try again in ${resetMinutes} minute(s).`
        );
      }
      
      // Add current timestamp
      validTimestamps.push(now);
      
      // Update document
      transaction.set(
        rateLimitRef,
        {[action]: validTimestamps},
        {merge: true}
      );
    });
  } catch (error) {
    // Re-throw HttpsError for rate limit exceeded
    if (error instanceof HttpsError) {
      throw error;
    }
    // Log and throw for other errors
    console.error('Rate limit check failed:', error);
    throw new HttpsError(
      'internal',
      'Failed to check rate limit'
    );
  }
}

/**
 * Generate a random guest username
 * Format: "guest_" + 6 random uppercase alphanumeric characters
 * @returns Generated guest username (e.g., "guest_A3B9K2")
 */
export function generateGuestUsername(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let randomPart = '';
  
  for (let i = 0; i < 6; i++) {
    const randomIndex = Math.floor(Math.random() * chars.length);
    randomPart += chars[randomIndex];
  }
  
  return `guest_${randomPart}`;
}

/**
 * Mask an email address for privacy
 * Shows first 2 characters + "***" + "@domain.com"
 * @param email - Email address to mask
 * @returns Masked email (e.g., "ab***@example.com")
 */
export function maskEmail(email: string): string {
  if (!email || typeof email !== 'string') {
    return '***';
  }
  
  const atIndex = email.indexOf('@');
  if (atIndex === -1) {
    // Invalid email format, return generic mask
    return '***';
  }
  
  const localPart = email.substring(0, atIndex);
  const domain = email.substring(atIndex);
  
  if (localPart.length <= 2) {
    // For very short local parts, just mask everything before @
    return `${localPart[0] || ''}***${domain}`;
  }
  
  // Show first 2 characters + *** + domain
  return `${localPart.substring(0, 2)}***${domain}`;
}

/**
 * Validate a callsign according to game rules
 * Rules:
 * - Must be 3-16 characters long
 * - Can only contain alphanumeric characters and underscores
 * - Cannot start with "guest_" prefix (reserved for guest accounts)
 * 
 * @param callsign - Callsign to validate
 * @throws HttpsError if callsign is invalid
 */
export function validateCallsign(callsign: string): void {
  // Check if callsign is provided
  if (!callsign || typeof callsign !== 'string') {
    throw new HttpsError(
      'invalid-argument',
      'Callsign must be a non-empty string'
    );
  }
  
  // Check length
  if (callsign.length < 3 || callsign.length > 16) {
    throw new HttpsError(
      'invalid-argument',
      'Callsign must be between 3 and 16 characters long'
    );
  }
  
  // Check for valid characters (alphanumeric + underscore)
  const validPattern = /^[a-zA-Z0-9_]+$/;
  if (!validPattern.test(callsign)) {
    throw new HttpsError(
      'invalid-argument',
      'Callsign can only contain letters, numbers, and underscores'
    );
  }
  
  // Check for reserved "guest_" prefix (case-insensitive)
  if (callsign.toLowerCase().startsWith('guest_')) {
    throw new HttpsError(
      'invalid-argument',
      'Callsign cannot start with "guest_" prefix (reserved for guest accounts)'
    );
  }
}
