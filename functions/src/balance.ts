/**
 * Balance Constants Module
 * 
 * This module derives all validation thresholds from actual game constants in src/data/.
 * These constants are used by the anti-cheat validation system to detect impossible
 * or mathematically inconsistent run submissions.
 * 
 * IMPORTANT: Update these constants when game balance changes in src/data/
 */

// ============================================================================
// SPAWN RATE AND KILL LIMITS
// ============================================================================

/**
 * Maximum theoretical kills per second based on Spawner.ts spawn floor timings
 * 
 * Derived from:
 * - Spawner.interval() floor: 0.18 seconds minimum between regular spawns
 * - Simultaneous obstacle caps (CAPS.total = 60)
 * - Formation spawns (drones come in groups of ~3)
 * - Boss escort drones
 * 
 * Conservative estimate: ~8.5 kills/second allows for:
 * - Rapid fire weapons (Viper, Volt chain lightning)
 * - Piercing weapons (Solaris beam, Hyperbeam buff)
 * - Splash damage (Titan flak, Nova chain resonance, Volt arc)
 * - AOE skills (Nova Supernova, Volt EMP Storm, Solaris Solar Flare)
 */
export const MAX_KILLS_PER_SECOND = 8.5;

// ============================================================================
// BOSS SPAWN TIMELINE
// ============================================================================

/**
 * Boss spawn timeline matching Boss.ts ladder and Spawner.ts scheduling
 * 
 * The ladder has 24 fixed rungs:
 * - Rungs 0-3: Boss 1-4 MK-I (spawn at sectors 1-4, 30s into each sector)
 * - Rungs 4-7: Boss 1-4 MK-II (spawn 25s after previous boss defeat)
 * - Rungs 8-11: Boss 1-4 MK-III
 * - ... up to MK-VI (rungs 20-23)
 * 
 * Each entry defines the minimum wave and maximum boss count for that progression point.
 */
export interface BossTimelineEntry {
  minWave: number;      // Minimum wave required to reach this many bosses
  maxPerRun: number;    // Maximum boss kills possible at this point
}

export const BOSS_SPAWN_TIMELINE: BossTimelineEntry[] = [
  { minWave: 2, maxPerRun: 1 },   // Boss 1 spawns at 30s (wave 2) in sector 1
  { minWave: 5, maxPerRun: 2 },   // Boss 2 spawns at 90s (wave 5) in sector 2
  { minWave: 8, maxPerRun: 3 },   // Boss 3 spawns at 150s (wave 8) in sector 3
  { minWave: 11, maxPerRun: 4 },  // Boss 4 spawns at 210s (wave 11) in sector 4
  { minWave: 14, maxPerRun: 5 },  // Boss 1 MK-II (after 25s breather)
  { minWave: 17, maxPerRun: 6 },  // Boss 2 MK-II
  { minWave: 20, maxPerRun: 7 },  // Boss 3 MK-II
  { minWave: 23, maxPerRun: 8 },  // Boss 4 MK-II
  { minWave: 26, maxPerRun: 9 },  // Boss 1 MK-III
  { minWave: 29, maxPerRun: 10 }, // Boss 2 MK-III
  { minWave: 32, maxPerRun: 11 }, // Boss 3 MK-III
  { minWave: 35, maxPerRun: 12 }, // Boss 4 MK-III
  { minWave: 38, maxPerRun: 13 }, // Boss 1 MK-IV
  { minWave: 41, maxPerRun: 14 }, // Boss 2 MK-IV
  { minWave: 44, maxPerRun: 15 }, // Boss 3 MK-IV
  { minWave: 47, maxPerRun: 16 }, // Boss 4 MK-IV
  { minWave: 50, maxPerRun: 17 }, // Boss 1 MK-V
  { minWave: 53, maxPerRun: 18 }, // Boss 2 MK-V
  { minWave: 56, maxPerRun: 19 }, // Boss 3 MK-V
  { minWave: 59, maxPerRun: 20 }, // Boss 4 MK-V
  { minWave: 62, maxPerRun: 21 }, // Boss 1 MK-VI
  { minWave: 65, maxPerRun: 22 }, // Boss 2 MK-VI
  { minWave: 68, maxPerRun: 23 }, // Boss 3 MK-VI
  { minWave: 71, maxPerRun: 24 }, // Boss 4 MK-VI (repeats after this)
];

/**
 * Get maximum allowed boss kills for a given wave
 */
export function getMaxBossesForWave(wave: number): number {
  for (let i = BOSS_SPAWN_TIMELINE.length - 1; i >= 0; i--) {
    if (wave >= BOSS_SPAWN_TIMELINE[i].minWave) {
      return BOSS_SPAWN_TIMELINE[i].maxPerRun;
    }
  }
  return 0;
}

// ============================================================================
// SCORE CEILING CALCULATION
// ============================================================================

/**
 * Score ceiling factors from obstacles.ts and bosses.ts
 */
export const SCORE_VALUES = {
  // Regular obstacles (from obstacles.ts)
  rockS: 50,
  rockM: 100,
  rockL: 150,
  crystal: 200,
  magma: 150,
  iron: 250,
  mine: 120,
  satellite: 300,
  drone: 150,
  comet: 300,
  
  // Boss score range: 5,000 (MK-I) to 25,000 (MK-VI)
  bossMin: 5000,
  bossMax: 25000,
  
  // Combo multiplier caps
  maxComboMultiplier: 10,
  
  // Buff multipliers
  doubleScoreMultiplier: 2,
};

/**
 * Calculate theoretical maximum score ceiling for a run
 * This is a conservative upper bound to catch impossible scores
 */
export function calculateScoreCeiling(timeSec: number, kills: number, bossKills: number): number {
  // Base score from kills (assume high-value targets)
  const avgScorePerKill = 200; // Conservative average
  const baseScore = kills * avgScorePerKill;
  
  // Boss score (assume all MK-VI for maximum)
  const bossScore = bossKills * SCORE_VALUES.bossMax;
  
  // Combo and buff multipliers
  const maxMultiplier = SCORE_VALUES.maxComboMultiplier * SCORE_VALUES.doubleScoreMultiplier;
  
  // Near-miss bonus (Viper passive, estimate ~1 near-miss per 2 seconds)
  const nearMissBonus = Math.floor(timeSec / 2) * 150;
  
  return Math.round((baseScore + bossScore + nearMissBonus) * maxMultiplier);
}

// ============================================================================
// BUFF LIMITS
// ============================================================================

/**
 * Maximum stack counts for permanent buffs (from buffs.ts)
 */
export const BUFF_MAX_STACKS: Record<string, number> = {
  weaponLevel: 5,
  hullUp: 4,
  magnet: 3,
  bounty: 4,
  wingman: 3,
  cooling: 5,
};

/**
 * Maximum durations for temporary buffs (from buffs.ts)
 */
export const BUFF_MAX_DURATIONS: Record<string, number> = {
  rapidFire: 8,
  hyperBeam: 7,
  doubleScore: 10,
  chronoSlow: 6,
  megaMagnet: 10,
  ramShield: 5,
};

// ============================================================================
// SECTOR AND WAVE TIMING
// ============================================================================

/**
 * Sector timing ranges from sectors.ts
 * Each sector lasts ~60 seconds, with some overlap
 */
export interface SectorTiming {
  minSec: number;
  maxSec: number;
}

export const SECTOR_TIMING_RANGES: Record<number, SectorTiming> = {
  1: { minSec: 0, maxSec: 90 },      // Can stay in sector 1 briefly after transition
  2: { minSec: 60, maxSec: 150 },    // Enters at 60s
  3: { minSec: 120, maxSec: 210 },   // Enters at 120s
  4: { minSec: 180, maxSec: Infinity }, // Enters at 180s, stays forever
};

/**
 * Wave timing: 1 wave = 20 seconds
 */
export function getWaveForTime(timeSec: number): number {
  return 1 + Math.floor(timeSec / 20);
}

/**
 * Sector timing: 1 sector = 60 seconds
 */
export function getSectorForTime(timeSec: number): number {
  return Math.min(4, 1 + Math.floor(timeSec / 60));
}

/**
 * Validate sector and wave consistency with time
 */
export function isSectorWaveConsistent(sector: number, wave: number, timeSec: number): boolean {
  // Check sector timing
  const timing = SECTOR_TIMING_RANGES[sector];
  if (!timing || timeSec < timing.minSec || timeSec > timing.maxSec) {
    return false;
  }
  
  // Check wave timing (should be roughly timeSec / 20)
  const expectedWave = getWaveForTime(timeSec);
  const waveDiff = Math.abs(wave - expectedWave);
  
  // Allow some tolerance for edge cases (±2 waves)
  return waveDiff <= 2;
}

// ============================================================================
// SHIP BALANCE
// ============================================================================

/**
 * Ship unlock prices from ships.ts
 */
export const SHIP_UNLOCK_PRICES: number[] = [
  0,      // VX-01 Vanguard (starter)
  800,    // ST-04 Viper
  1600,   // BR-07 Titan
  2800,   // SR-12 Solaris
  4000,   // CR-09 Frostbite
  5500,   // NV-15 Nova
  7500,   // PH-20 Phantom
  9800,   // VL-24 Volt
  13000,  // AS-30 Astral
  18000,  // OM-99 Omega
];

/**
 * Ship maximum HP values from ships.ts
 */
export const SHIP_MAX_HP_VALUES: Record<string, number> = {
  vanguard: 4,
  viper: 3,
  titan: 6,
  solaris: 4,
  frostbite: 4,
  nova: 5,
  phantom: 2,
  volt: 4,
  astral: 4,
  omega: 6,
};

// ============================================================================
// ECONOMY CONSTANTS
// ============================================================================

/**
 * Cost to revive during a run (from requirements)
 */
export const REVIVE_COST = 250;

/**
 * Reward for first scan of obstacle/boss (from Save.ts and requirements)
 */
export const SCAN_REWARD = 50;

/**
 * Coin drop ranges from obstacles.ts
 */
export const COIN_VALUES = {
  rockS: 1,
  rockM: 2,
  rockL: 3,
  crystal: 14,  // High-value target
  magma: 2,
  iron: 3,
  mine: 2,
  satellite: 4,
  drone: 3,
  comet: 4,
  
  // Boss coin drop range: 100-250 (MK-I) to 400-900 (MK-VI)
  bossMin: 100,
  bossMax: 900,
};

/**
 * Calculate expected coin range for a run
 */
export function calculateExpectedCoins(kills: number, bossKills: number, crystalKills: number): [number, number] {
  // Regular kills (assume mix of obstacles, avg ~2 coins)
  const avgCoinsPerKill = 2;
  const regularCoins = kills * avgCoinsPerKill;
  
  // Crystal bonus (high-value targets)
  const crystalBonus = crystalKills * COIN_VALUES.crystal;
  
  // Boss coins (use average of range)
  const avgBossCoins = (COIN_VALUES.bossMin + COIN_VALUES.bossMax) / 2;
  const bossCoins = bossKills * avgBossCoins;
  
  // Bounty buff can increase coins by up to 80% (4 stacks × 20%)
  const maxBountyMultiplier = 1.8;
  
  // Golden Aura can double coins temporarily
  const goldenAuraMultiplier = 2;
  
  const baseCoins = regularCoins + crystalBonus + bossCoins;
  const minCoins = baseCoins * 0.5; // Conservative lower bound
  const maxCoins = baseCoins * maxBountyMultiplier * goldenAuraMultiplier;
  
  return [Math.round(minCoins), Math.round(maxCoins)];
}

// ============================================================================
// VALIDATION SAFETY MARGINS
// ============================================================================

/**
 * Safety margin to prevent false positives from legitimate high-skill play
 * 10% margin allows for:
 * - Timing variations
 * - Rounding errors
 * - Edge cases in spawn patterns
 * - Optimization strategies
 */
export const VALIDATION_MARGIN = 1.1; // 10% safety margin

/**
 * Pause tolerance: how many seconds client time can exceed server time
 * (speedhack detection threshold)
 */
export const PAUSE_TOLERANCE_SECONDS = 5;
