/**
 * localStorage Migration Utility
 * 
 * Migrates user preferences from the old save format to a new preferences-only format.
 * This migration:
 * 1. Reads the old 'nova_vanguard_save_v1' localStorage key
 * 2. Extracts ONLY UI/audio preferences (no game progress data)
 * 3. Deletes the old key completely
 * 4. Writes a new 'nova_vanguard_preferences' key with only preferences
 * 
 * This ensures users keep their settings while removing local game progress data
 * in preparation for Firebase-based cloud saves.
 */

const OLD_KEY = 'nova_vanguard_save_v1';
const NEW_KEY = 'nova_vanguard_preferences';

export interface UserPreferences {
  muted: boolean;
  volume: number;
  quality: 'low' | 'medium' | 'high';
  shake: number;
  autoFire: boolean;
  sensitivity: number;
  effects: 'normal' | 'soft' | 'off';
  crosshair: boolean;
  tacticalScan: boolean;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  muted: false,
  volume: 0.8,
  quality: 'high',
  shake: 1,
  autoFire: true,
  sensitivity: 1,
  effects: 'normal',
  crosshair: true,
  tacticalScan: true,
};

/**
 * Performs the one-time migration from old save format to preferences-only format.
 * Safe to call multiple times - will only migrate if old key exists and new key doesn't.
 * 
 * @returns true if migration was performed, false if skipped (already migrated or no old data)
 */
export function migrateLocalStorage(): boolean {
  try {
    // Check if migration already completed
    const newData = localStorage.getItem(NEW_KEY);
    if (newData) {
      if (import.meta.env.DEV) console.log('[Migration] Already migrated - new preferences key exists');
      return false;
    }

    // Check if old save exists
    const oldData = localStorage.getItem(OLD_KEY);
    if (!oldData) {
      if (import.meta.env.DEV) console.log('[Migration] No old save data found - nothing to migrate');
      return false;
    }

    // Parse old save data
    let oldSave: any;
    try {
      oldSave = JSON.parse(oldData);
    } catch (parseError) {
      console.error('[Migration] Failed to parse old save data:', parseError);
      return false;
    }

    // Extract preferences from old save
    const oldSettings = oldSave?.settings;
    const preferences: UserPreferences = {
      muted: typeof oldSettings?.muted === 'boolean' ? oldSettings.muted : DEFAULT_PREFERENCES.muted,
      volume: typeof oldSettings?.volume === 'number' && Number.isFinite(oldSettings.volume) 
        ? Math.min(1, Math.max(0, oldSettings.volume)) 
        : DEFAULT_PREFERENCES.volume,
      quality: ['low', 'medium', 'high'].includes(oldSettings?.quality) 
        ? oldSettings.quality 
        : DEFAULT_PREFERENCES.quality,
      shake: typeof oldSettings?.shake === 'number' && Number.isFinite(oldSettings.shake) 
        ? Math.min(1, Math.max(0, oldSettings.shake)) 
        : DEFAULT_PREFERENCES.shake,
      autoFire: typeof oldSettings?.autoFire === 'boolean' ? oldSettings.autoFire : DEFAULT_PREFERENCES.autoFire,
      sensitivity: typeof oldSettings?.sensitivity === 'number' && Number.isFinite(oldSettings.sensitivity) 
        ? Math.min(2, Math.max(0.5, oldSettings.sensitivity)) 
        : DEFAULT_PREFERENCES.sensitivity,
      effects: ['normal', 'soft', 'off'].includes(oldSettings?.effects) 
        ? oldSettings.effects 
        : DEFAULT_PREFERENCES.effects,
      crosshair: typeof oldSettings?.crosshair === 'boolean' ? oldSettings.crosshair : DEFAULT_PREFERENCES.crosshair,
      tacticalScan: typeof oldSettings?.tacticalScan === 'boolean' ? oldSettings.tacticalScan : DEFAULT_PREFERENCES.tacticalScan,
    };

    // Write new preferences-only key
    localStorage.setItem(NEW_KEY, JSON.stringify(preferences));
    if (import.meta.env.DEV) console.log('[Migration] Preferences migrated successfully:', preferences);

    // Delete old key completely (removes all game progress data)
    localStorage.removeItem(OLD_KEY);
    if (import.meta.env.DEV) console.log('[Migration] Old save data deleted - local game progress removed');

    return true;
  } catch (error) {
    console.error('[Migration] Migration failed:', error);
    return false;
  }
}

/**
 * Loads user preferences from the new preferences key.
 * Falls back to defaults if not found.
 */
export function loadPreferences(): UserPreferences {
  try {
    const data = localStorage.getItem(NEW_KEY);
    if (!data) {
      return { ...DEFAULT_PREFERENCES };
    }

    const parsed = JSON.parse(data);
    
    // Validate and merge with defaults
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_PREFERENCES.muted,
      volume: typeof parsed.volume === 'number' && Number.isFinite(parsed.volume) 
        ? Math.min(1, Math.max(0, parsed.volume)) 
        : DEFAULT_PREFERENCES.volume,
      quality: ['low', 'medium', 'high'].includes(parsed.quality) 
        ? parsed.quality 
        : DEFAULT_PREFERENCES.quality,
      shake: typeof parsed.shake === 'number' && Number.isFinite(parsed.shake) 
        ? Math.min(1, Math.max(0, parsed.shake)) 
        : DEFAULT_PREFERENCES.shake,
      autoFire: typeof parsed.autoFire === 'boolean' ? parsed.autoFire : DEFAULT_PREFERENCES.autoFire,
      sensitivity: typeof parsed.sensitivity === 'number' && Number.isFinite(parsed.sensitivity) 
        ? Math.min(2, Math.max(0.5, parsed.sensitivity)) 
        : DEFAULT_PREFERENCES.sensitivity,
      effects: ['normal', 'soft', 'off'].includes(parsed.effects) 
        ? parsed.effects 
        : DEFAULT_PREFERENCES.effects,
      crosshair: typeof parsed.crosshair === 'boolean' ? parsed.crosshair : DEFAULT_PREFERENCES.crosshair,
      tacticalScan: typeof parsed.tacticalScan === 'boolean' ? parsed.tacticalScan : DEFAULT_PREFERENCES.tacticalScan,
    };
  } catch (error) {
    console.error('[Preferences] Failed to load preferences:', error);
    return { ...DEFAULT_PREFERENCES };
  }
}

/**
 * Saves user preferences to the new preferences key.
 */
export function savePreferences(preferences: Partial<UserPreferences>): void {
  try {
    const current = loadPreferences();
    const updated = { ...current, ...preferences };
    localStorage.setItem(NEW_KEY, JSON.stringify(updated));
  } catch (error) {
    console.error('[Preferences] Failed to save preferences:', error);
  }
}
