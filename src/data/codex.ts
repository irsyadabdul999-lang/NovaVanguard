import { HAZARDS } from './obstacles';
import { BOSS_DEFS, bossKey, isBossKey, maxTierOf } from './bosses';
import type { LifetimeStats } from '../types';

/** Every Codex entry: 12 hazards + 4 boss variants. Bosses use the `boss:<variant>` key. */
export const CODEX_KEYS: string[] = [...HAZARDS.map((h) => h.kind), ...BOSS_DEFS.map((b) => bossKey(b.id))];
export const CODEX_TOTAL = CODEX_KEYS.length;

/** Legacy-save migration: what a veteran player has certainly met, by best sector reached. */
const BY_SECTOR: Record<number, string[]> = {
  1: ['rockL', 'rockM', 'rockS', 'crystal', 'magma'],
  2: ['iron', 'mine', 'gate', 'drone'],
  3: ['satellite', 'comet'],
  4: ['anomaly'],
};

export function legacyUnlockKeys(bestSector: number, bossesKilled: number): string[] {
  const keys: string[] = [];
  for (let s = 1; s <= Math.min(4, bestSector); s++) keys.push(...(BY_SECTOR[s] ?? []));
  // one boss variant unlocked per sector the player has cleared of its boss
  for (let s = 1; s <= Math.min(4, bossesKilled, bestSector); s++) keys.push(bossKey(BOSS_DEFS[s - 1].id));
  return [...new Set(keys)];
}

/** Is a Codex card open? Hazards: after their first Tactical Scan. Boss variants: only once that variant has
 *  actually been defeated (lifetime `stats.bossVariantKills`) — meeting a boss and losing to it keeps the card locked. */
export function codexKnown(scanned: readonly string[], bossKills: Record<string, number>, key: string): boolean {
  if (isBossKey(key)) return (bossKills[key.slice(5)] ?? 0) > 0;
  return scanned.includes(key);
}

/** Is one MK tier page of a boss open? Only once that very tier has been defeated (`stats.bossTierKills`) —
 *  beating MK-I opens MK-I alone; MK-II stays a locked hologram until MK-II itself is beaten. */
export function bossTierKnown(stats: Pick<LifetimeStats, 'bossTierKills'>, variantId: string, tier: number): boolean {
  return ((stats.bossTierKills ?? {})[variantId] ?? [])[Math.max(0, tier - 1)] > 0;
}

/** every tier of a variant: index 0 = MK-I … true = that page is open in the catalogue right now */
export function bossTiersKnown(stats: Pick<LifetimeStats, 'bossTierKills'>, variant: number): boolean[] {
  const id = BOSS_DEFS[variant].id;
  const out: boolean[] = [];
  for (let t = 1; t <= maxTierOf(variant); t++) out.push(bossTierKnown(stats, id, t));
  return out;
}

export function codexProgress(scanned: readonly string[], bossKills: Record<string, number>): { found: number; total: number } {
  let found = 0;
  for (const k of CODEX_KEYS) if (codexKnown(scanned, bossKills, k)) found++;
  return { found, total: CODEX_TOTAL };
}
