/**
 * Anti-Cheat Validation Pipeline
 * 
 * This module implements a comprehensive backend-authoritative validation system
 * to detect and prevent cheating in run submissions. All validation checks use
 * conservative thresholds with a 10% safety margin to prevent false positives.
 * 
 * Architecture:
 * - Backend-authoritative: Server validates all submissions against game constants
 * - Defense in depth: 9 independent validation checks
 * - Conservative thresholds: 10% margin to prevent legitimate runs from being flagged
 * - Mathematical consistency: Validates relationships between metrics (time, kills, score)
 * 
 * @module validators
 */

import {
  MAX_KILLS_PER_SECOND,
  BOSS_SPAWN_TIMELINE,
  getMaxBossesForWave,
  calculateScoreCeiling,
  BUFF_MAX_STACKS,
  BUFF_MAX_DURATIONS,
  isSectorWaveConsistent,
  calculateExpectedCoins,
  REVIVE_COST,
  VALIDATION_MARGIN,
  PAUSE_TOLERANCE_SECONDS,
} from './balance';

// ============================================================================
// VALIDATION TYPES
// ============================================================================

/**
 * Result of a validation check
 */
export interface ValidationResult {
  valid: boolean;
  reasons: string[];
  confidence: number; // 0.0 to 1.0, where 1.0 = definitely invalid
}

/**
 * Run submission data structure (matches client submission format)
 */
export interface RunSubmission {
  // Core metrics
  score: number;
  timeSec: number;
  serverDuration: number; // Server-measured elapsed time
  sector: number;
  wave: number;
  
  // Combat statistics
  kills: number;
  bossKills: number;
  
  // Economy
  coinsEarned: number;
  coinsSpent: number;
  
  // Buff tracking
  buffs: {
    permanent: Record<string, number>; // buff name -> stack count
    temporary: Record<string, number>; // buff name -> remaining duration
  };
  
  // Optional detailed breakdown
  breakdown?: {
    crystalKills?: number;
    revives?: number;
    scans?: number;
    checkpoints?: number[];
  };
}

// ============================================================================
// MAIN VALIDATION ENTRY POINT
// ============================================================================

/**
 * Validate a run submission against all anti-cheat checks
 * 
 * This function runs 9 independent validation checks and aggregates the results.
 * Each check is designed to catch a specific category of cheating or impossible data.
 * 
 * @param submission - The run data submitted by the client
 * @returns ValidationResult with aggregated reasons and confidence score
 */
export function validateRunSubmission(submission: RunSubmission): ValidationResult {
  const reasons: string[] = [];
  let totalConfidence = 0;
  let checkCount = 0;

  // Run all validation checks
  const checks = [
    validateDataIntegrity(submission),
    validateTimeConsistency(submission),
    validateKillRate(submission),
    validateBossCount(submission),
    validateScoreCeiling(submission),
    validateCoinBreakdown(submission),
    validateSectorWaveConsistency(submission),
    validateBuffs(submission),
    validateCheckpointConsistency(submission),
  ];

  // Aggregate results
  for (const check of checks) {
    if (!check.valid) {
      reasons.push(...check.reasons);
      totalConfidence += check.confidence;
    }
    checkCount++;
  }

  // Calculate average confidence
  const avgConfidence = reasons.length > 0 ? totalConfidence / checkCount : 0;

  return {
    valid: reasons.length === 0,
    reasons,
    confidence: avgConfidence,
  };
}

// ============================================================================
// CHECK 1: BASIC DATA INTEGRITY
// ============================================================================

/**
 * Check 1: Validate basic data integrity (NaN, Infinity, negative values)
 * 
 * Detects:
 * - Memory corruption
 * - Type coercion errors
 * - Client-side manipulation that produces invalid numbers
 * 
 * @param submission - Run data
 * @returns ValidationResult
 */
function validateDataIntegrity(submission: RunSubmission): ValidationResult {
  const reasons: string[] = [];

  // Check for NaN or Infinity in numeric fields
  const numericFields: Array<keyof RunSubmission> = [
    'score', 'timeSec', 'serverDuration', 'sector', 'wave',
    'kills', 'bossKills', 'coinsEarned', 'coinsSpent'
  ];

  for (const field of numericFields) {
    const value = submission[field];
    if (typeof value === 'number' && (!isFinite(value) || isNaN(value))) {
      reasons.push(`Invalid numeric value for ${field}: ${value}`);
    }
  }

  // Check for negative values where inappropriate
  if (submission.score < 0) reasons.push('Negative score');
  if (submission.timeSec < 0) reasons.push('Negative time');
  if (submission.serverDuration < 0) reasons.push('Negative server duration');
  if (submission.kills < 0) reasons.push('Negative kills');
  if (submission.bossKills < 0) reasons.push('Negative boss kills');
  if (submission.coinsEarned < 0) reasons.push('Negative coins earned');

  // Check for invalid sector/wave values
  if (submission.sector < 1 || submission.sector > 4) {
    reasons.push(`Invalid sector: ${submission.sector} (must be 1-4)`);
  }
  if (submission.wave < 1) {
    reasons.push(`Invalid wave: ${submission.wave} (must be >= 1)`);
  }

  return {
    valid: reasons.length === 0,
    reasons,
    confidence: reasons.length > 0 ? 1.0 : 0.0,
  };
}

// ============================================================================
// CHECK 2: TIME CONSISTENCY
// ============================================================================

/**
 * Check 2: Validate time consistency between client and server
 * 
 * Detects:
 * - Speedhacks (serverDuration > timeSec is NORMAL due to pauses)
 * - Time manipulation
 * 
 * IMPORTANT: serverDuration > timeSec is NORMAL behavior because:
 * - serverDuration includes pause time
 * - timeSec is in-game active time only
 * - We validate that the difference is reasonable (not speedhack)
 * 
 * @param submission - Run data
 * @returns ValidationResult
 */
function validateTimeConsistency(submission: RunSubmission): ValidationResult {
  const reasons: string[] = [];
  const { timeSec, serverDuration } = submission;

  // Check if client time significantly exceeds server time (speedhack)
  // Note: serverDuration > timeSec is NORMAL (pauses)
  const timeDiff = timeSec - serverDuration;
  
  if (timeDiff > PAUSE_TOLERANCE_SECONDS) {
    reasons.push(
      `Time inconsistency detected: client reports ${timeSec.toFixed(1)}s ` +
      `but server measured ${serverDuration.toFixed(1)}s ` +
      `(diff: ${timeDiff.toFixed(1)}s exceeds ${PAUSE_TOLERANCE_SECONDS}s tolerance)`
    );
  }

  // Sanity check: extremely long runs (over 2 hours)
  if (timeSec > 7200) {
    reasons.push(`Unusually long run time: ${timeSec}s (over 2 hours)`);
  }

  return {
    valid: reasons.length === 0,
    reasons,
    confidence: reasons.length > 0 ? 0.9 : 0.0,
  };
}

// ============================================================================
// CHECK 3: KILL RATE VALIDATION
// ============================================================================

/**
 * Check 3: Validate kill rate against spawn ceiling
 * 
 * Detects:
 * - Impossible kill rates (beyond game's spawn capacity)
 * - Kill count manipulation
 * 
 * Uses MAX_KILLS_PER_SECOND from balance.ts (8.5 kills/sec conservative estimate)
 * with 10% safety margin to allow for optimal play.
 * 
 * @param submission - Run data
 * @returns ValidationResult
 */
function validateKillRate(submission: RunSubmission): ValidationResult {
  const reasons: string[] = [];
  const { kills, timeSec } = submission;

  if (timeSec === 0) {
    if (kills > 0) {
      reasons.push('Kills reported with zero time');
    }
    return { valid: reasons.length === 0, reasons, confidence: 1.0 };
  }

  // Calculate actual kill rate
  const killRate = kills / timeSec;
  
  // Apply safety margin to threshold
  const maxAllowedKillRate = MAX_KILLS_PER_SECOND * VALIDATION_MARGIN;

  if (killRate > maxAllowedKillRate) {
    reasons.push(
      `Kill rate ${killRate.toFixed(2)} kills/sec exceeds maximum ` +
      `${maxAllowedKillRate.toFixed(2)} kills/sec (${kills} kills in ${timeSec.toFixed(1)}s)`
    );
  }

  return {
    valid: reasons.length === 0,
    reasons,
    confidence: reasons.length > 0 ? 0.95 : 0.0,
  };
}

// ============================================================================
// CHECK 4: BOSS COUNT VALIDATION
// ============================================================================

/**
 * Check 4: Validate boss count against timeline
 * 
 * Detects:
 * - Impossible boss kills for given wave progression
 * - Boss kill manipulation
 * 
 * Uses BOSS_SPAWN_TIMELINE from balance.ts with 10% safety margin.
 * Timeline defines minimum waves required for each boss encounter.
 * 
 * @param submission - Run data
 * @returns ValidationResult
 */
function validateBossCount(submission: RunSubmission): ValidationResult {
  const reasons: string[] = [];
  const { bossKills, wave } = submission;

  // Get maximum allowed bosses for this wave
  const maxAllowedBosses = getMaxBossesForWave(wave);
  
  // Apply safety margin (round up)
  const maxWithMargin = Math.ceil(maxAllowedBosses * VALIDATION_MARGIN);

  if (bossKills > maxWithMargin) {
    reasons.push(
      `Boss kills ${bossKills} exceeds maximum ${maxWithMargin} for wave ${wave} ` +
      `(timeline allows ${maxAllowedBosses}, +10% margin)`
    );
  }

  // Sanity check: boss kills should not exceed total kills
  if (bossKills > submission.kills) {
    reasons.push(`Boss kills (${bossKills}) exceeds total kills (${submission.kills})`);
  }

  return {
    valid: reasons.length === 0,
    reasons,
    confidence: reasons.length > 0 ? 0.95 : 0.0,
  };
}

// ============================================================================
// CHECK 5: SCORE CEILING VALIDATION
// ============================================================================

/**
 * Check 5: Validate score against theoretical ceiling
 * 
 * Detects:
 * - Impossible scores beyond mathematical ceiling
 * - Score manipulation
 * 
 * Calculates theoretical maximum score based on:
 * - Kill counts and values
 * - Boss values
 * - Maximum combo multipliers
 * - Buff multipliers
 * 
 * @param submission - Run data
 * @returns ValidationResult
 */
function validateScoreCeiling(submission: RunSubmission): ValidationResult {
  const reasons: string[] = [];
  const { score, timeSec, kills, bossKills } = submission;

  // Calculate theoretical score ceiling
  const scoreCeiling = calculateScoreCeiling(timeSec, kills, bossKills);
  
  // Apply safety margin
  const ceilingWithMargin = scoreCeiling * VALIDATION_MARGIN;

  if (score > ceilingWithMargin) {
    reasons.push(
      `Score ${score} exceeds theoretical ceiling ${ceilingWithMargin.toFixed(0)} ` +
      `(calculated: ${scoreCeiling.toFixed(0)}, +10% margin)`
    );
  }

  // Sanity check: zero kills should mean zero score
  if (kills === 0 && score > 0) {
    reasons.push('Score reported with zero kills');
  }

  return {
    valid: reasons.length === 0,
    reasons,
    confidence: reasons.length > 0 ? 0.9 : 0.0,
  };
}

// ============================================================================
// CHECK 6: COIN BREAKDOWN VALIDATION
// ============================================================================

/**
 * Check 6: Validate coin breakdown and economy consistency
 * 
 * Detects:
 * - Coin amounts beyond expected ranges
 * - Economy manipulation
 * 
 * Validates that coins earned are within expected range based on:
 * - Kill counts
 * - Crystal kills (high-value targets)
 * - Boss kills
 * - Buff multipliers (Bounty, Golden Aura)
 * 
 * @param submission - Run data
 * @returns ValidationResult
 */
function validateCoinBreakdown(submission: RunSubmission): ValidationResult {
  const reasons: string[] = [];
  const { coinsEarned, kills, bossKills, breakdown } = submission;

  // Get crystal kills if available
  const crystalKills = breakdown?.crystalKills ?? 0;

  // Calculate expected coin range (upper bound catches inflated coins; do not punish
  // legitimate players who miss dropped coins or fight early MK-I bosses below the average)
  const [, maxExpected] = calculateExpectedCoins(kills, bossKills, crystalKills);

  // Apply safety margin on upper bound
  const maxWithMargin = maxExpected * VALIDATION_MARGIN;

  if (coinsEarned < 0 || coinsEarned > maxWithMargin) {
    reasons.push(
      `Coins earned ${coinsEarned} outside expected range ` +
      `[0, ${maxWithMargin.toFixed(0)}] ` +
      `for ${kills} kills and ${bossKills} boss kills`
    );
  }

  // Sanity check: coins spent (revives) come from the player's wallet balance, not just this run's earnings
  const revives = Math.max(0, Math.floor(breakdown?.revives ?? 0));
  const maxReviveSpend = revives * REVIVE_COST;
  if (submission.coinsSpent < 0 || submission.coinsSpent > maxReviveSpend) {
    reasons.push(
      `Coins spent (${submission.coinsSpent}) invalid for ${revives} revive(s) (max ${maxReviveSpend})`
    );
  }

  return {
    valid: reasons.length === 0,
    reasons,
    confidence: reasons.length > 0 ? 0.85 : 0.0,
  };
}

// ============================================================================
// CHECK 7: SECTOR/WAVE CONSISTENCY VALIDATION
// ============================================================================

/**
 * Check 7: Validate sector and wave consistency with time
 * 
 * Detects:
 * - Sector/wave values inconsistent with time progression
 * - Progression manipulation
 * 
 * Validates that:
 * - Sector matches time (60 seconds per sector)
 * - Wave matches time (20 seconds per wave)
 * - Sector/wave relationship is consistent
 * 
 * @param submission - Run data
 * @returns ValidationResult
 */
function validateSectorWaveConsistency(submission: RunSubmission): ValidationResult {
  const reasons: string[] = [];
  const { sector, wave, timeSec } = submission;

  // Check sector and wave consistency using balance function
  if (!isSectorWaveConsistent(sector, wave, timeSec)) {
    reasons.push(
      `Sector/wave inconsistent with time: sector ${sector}, wave ${wave}, ` +
      `time ${timeSec.toFixed(1)}s (expected sector ${Math.min(4, 1 + Math.floor(timeSec / 60))}, ` +
      `wave ~${1 + Math.floor(timeSec / 20)})`
    );
  }

  return {
    valid: reasons.length === 0,
    reasons,
    confidence: reasons.length > 0 ? 0.9 : 0.0,
  };
}

// ============================================================================
// CHECK 8: BUFF VALIDATION
// ============================================================================

/**
 * Check 8: Validate buff stacks and durations
 * 
 * Detects:
 * - Impossible buff stack counts
 * - Impossible buff durations
 * - Buff manipulation
 * 
 * Validates that:
 * - Permanent buff stacks do not exceed maximums
 * - Temporary buff durations do not exceed maximums
 * 
 * @param submission - Run data
 * @returns ValidationResult
 */
function validateBuffs(submission: RunSubmission): ValidationResult {
  const reasons: string[] = [];
  const { buffs } = submission;

  // Validate permanent buff stacks
  if (buffs.permanent) {
    for (const [buffName, stacks] of Object.entries(buffs.permanent)) {
      const maxStacks = BUFF_MAX_STACKS[buffName];
      
      if (maxStacks !== undefined) {
        const maxWithMargin = Math.ceil(maxStacks * VALIDATION_MARGIN);
        
        if (stacks > maxWithMargin) {
          reasons.push(
            `Buff ${buffName} has ${stacks} stacks, exceeds maximum ${maxWithMargin} ` +
            `(limit: ${maxStacks}, +10% margin)`
          );
        }
      }
      
      // Sanity check: negative stacks
      if (stacks < 0) {
        reasons.push(`Buff ${buffName} has negative stacks: ${stacks}`);
      }
    }
  }

  // Validate temporary buff durations
  if (buffs.temporary) {
    for (const [buffName, duration] of Object.entries(buffs.temporary)) {
      const maxDuration = BUFF_MAX_DURATIONS[buffName];
      
      if (maxDuration !== undefined) {
        const maxWithMargin = maxDuration * VALIDATION_MARGIN;
        
        if (duration > maxWithMargin) {
          reasons.push(
            `Buff ${buffName} has ${duration.toFixed(1)}s duration, exceeds maximum ` +
            `${maxWithMargin.toFixed(1)}s (limit: ${maxDuration}s, +10% margin)`
          );
        }
      }
      
      // Sanity check: negative duration
      if (duration < 0) {
        reasons.push(`Buff ${buffName} has negative duration: ${duration.toFixed(1)}s`);
      }
    }
  }

  return {
    valid: reasons.length === 0,
    reasons,
    confidence: reasons.length > 0 ? 0.9 : 0.0,
  };
}

// ============================================================================
// CHECK 9: CHECKPOINT CONSISTENCY VALIDATION
// ============================================================================

/**
 * Check 9: Validate checkpoint consistency
 * 
 * Detects:
 * - Invalid checkpoint progression
 * - Checkpoint manipulation
 * 
 * Validates that:
 * - Checkpoints are in ascending order
 * - Checkpoint values are within reasonable ranges
 * - Number of checkpoints is consistent with run duration
 * 
 * @param submission - Run data
 * @returns ValidationResult
 */
function validateCheckpointConsistency(submission: RunSubmission): ValidationResult {
  const reasons: string[] = [];
  const { breakdown, timeSec } = submission;

  if (!breakdown?.checkpoints || breakdown.checkpoints.length === 0) {
    // No checkpoints to validate (optional data)
    return { valid: true, reasons: [], confidence: 0.0 };
  }

  const checkpoints = breakdown.checkpoints;

  // Check that checkpoints are in ascending order
  for (let i = 1; i < checkpoints.length; i++) {
    if (checkpoints[i] <= checkpoints[i - 1]) {
      reasons.push(
        `Checkpoints not in ascending order: ${checkpoints[i - 1]} -> ${checkpoints[i]}`
      );
    }
  }

  // Check that checkpoints are within time bounds
  for (const checkpoint of checkpoints) {
    if (checkpoint < 0 || checkpoint > timeSec) {
      reasons.push(
        `Checkpoint ${checkpoint.toFixed(1)}s outside run duration [0, ${timeSec.toFixed(1)}s]`
      );
    }
  }

  // Sanity check: excessive number of checkpoints
  // Assuming max ~1 checkpoint per 10 seconds (very generous)
  const maxCheckpoints = Math.ceil(timeSec / 10) * VALIDATION_MARGIN;
  if (checkpoints.length > maxCheckpoints) {
    reasons.push(
      `Too many checkpoints: ${checkpoints.length} for ${timeSec.toFixed(1)}s run ` +
      `(max ~${maxCheckpoints.toFixed(0)})`
    );
  }

  return {
    valid: reasons.length === 0,
    reasons,
    confidence: reasons.length > 0 ? 0.8 : 0.0,
  };
}

// ============================================================================
// EXPORTS
// ============================================================================

export {
  validateDataIntegrity,
  validateTimeConsistency,
  validateKillRate,
  validateBossCount,
  validateScoreCeiling,
  validateCoinBreakdown,
  validateSectorWaveConsistency,
  validateBuffs,
  validateCheckpointConsistency,
};
