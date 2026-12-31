/**
 * The four sector bosses and the run's boss ladder. The ladder is ONE fixed order of 24 fights:
 *   Bos 1 MK-I → Bos 2 MK-I → Bos 3 MK-I → Bos 4 MK-I → Bos 1 MK-II → Bos 2 MK-II → … → Bos 4 MK-VI.
 * A boss only ever shows up once the fight before it has been won (see Spawner), and every rung of the ladder is
 * measurably stronger than the one below it: all of a boss's numbers are scaled by its rung (see "per-rung
 * scaling" at the bottom of this file), not by its tier alone.
 */
export type BossVariant = 'bastion' | 'tempest' | 'helios' | 'leviathan';

export interface BossDef {
  id: BossVariant;
  name: string;
  archetype: string;
  sector: number;
  desc: string;
  tip: string;
  hint: string;
  accent: string;      // HUD / weak-point accent colour
  nodes: number;       // weak points at MK-I
  hpPerNode: number;   // weak-point HP on the bottom rung of the ladder (Bos 1 MK-I)
  /** highest MK tier this variant can reach (MK-I … MK-`maxTier`) — VI for every boss */
  maxTier: number;
}

export const BOSS_DEFS: BossDef[] = [
  { id: 'bastion', name: 'Bastion Dreadnought', archetype: 'Bodi berat berzirah · meriam ganda & turret pelindung', sector: 1,
    desc: 'Kapal benteng baja dari Sabuk Asteroid. Meriam ganda dan turret pelindungnya menembakkan laser terarah dan rentetan plasma.',
    tip: 'BASTION DREADNOUGHT — lemah di titik kuning. Hindari garis laser merah.', hint: 'Ancaman Utama Sektor 1 — Asteroid Belt.',
    accent: '#fbbf24', nodes: 3, hpPerNode: 20, maxTier: 6 },
  { id: 'tempest', name: 'Tempest Weaver', archetype: 'Cincin lebar · bola plasma & sapuan energi teal-ungu', sector: 2,
    desc: 'Tenaga ion yang menjalin cincin plasma. Menyapu layar dengan beam energi dan menghujani bola plasma radial.',
    tip: 'TEMPEST WEAVER — sapuan energinya menghanguskan satu baris. Lihat garis peringatannya.', hint: 'Ancaman Utama Sektor 2 — Ion Nebula.',
    accent: '#2dd4bf', nodes: 3, hpPerNode: 20, maxTier: 6 },
  { id: 'helios', name: 'Helios Colossus', archetype: 'Inti panas · semburan garis thermal oranye-merah', sector: 3,
    desc: 'Inti bintang yang belum mati. Semburan thermal vertikalnya membakar satu kolom penuh sebelum meluas ke seluruh layar.',
    tip: 'HELIOS COLOSSUS — garis oranye menandai kolom yang akan terbakar. Menyingkir!', hint: 'Ancaman Utama Sektor 3 — Solar Storm.',
    accent: '#fb923c', nodes: 3, hpPerNode: 20, maxTier: 6 },
  { id: 'leviathan', name: 'Eclipse Leviathan', archetype: 'Konstruksi anomali · drone pendamping & pusaran tarik', sector: 4,
    desc: 'Konstruksi indigo dari kehampaan, dijaga drone pendamping. Gravitasinya menarik pesawat ke arah cakar-cakarnya.',
    tip: 'ECLIPSE LEVIATHAN — gravitasinya menarikmu. Lawan tarikan & hancurkan titik lemahnya.', hint: 'Ancaman Utama Sektor 4 — Deep Void.',
    accent: '#a78bfa', nodes: 3, hpPerNode: 20, maxTier: 6 },
];

export const bossDefFor = (sector: number): BossDef => BOSS_DEFS[Math.max(0, Math.min(BOSS_DEFS.length - 1, sector - 1))];
export const bossDef = (id: string): BossDef => BOSS_DEFS.find((b) => b.id === id) ?? BOSS_DEFS[0];
export const bossKey = (variant: string): string => `boss:${variant}`;
export const isBossKey = (key: string): boolean => key.startsWith('boss:');

export const romanTier = (tier: number): string => {
  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const r = romans[Math.max(0, Math.min(romans.length - 1, tier - 1))];
  return `MK-${r}`;
};

/** weak points on a boss of `tier` (MK-I: 3, MK-II–III: 4, MK-IV+: 5) */
export const WEAK_PER_TIER = (tier: number): number => 3 + (tier >= 2 ? 1 : 0) + (tier >= 4 ? 1 : 0);

/** highest MK tier a variant can reach in a run (MK-VI for all four) */
export const maxTierOf = (variant: number): number => BOSS_DEFS[variant]?.maxTier ?? 1;

// ── the ladder ────────────────────────────────────────────────────────────────────────────────────────────────
/** highest tier of the ladder: every boss climbs to MK-VI */
export const LADDER_TOP_TIER = Math.max(...BOSS_DEFS.map((b) => b.maxTier));
/** fights in the ladder: every boss once per tier, 4 × 6 = 24 */
export const LADDER_STEPS = BOSS_DEFS.length * LADDER_TOP_TIER;
/** the boss of rung `step` (0-based): Bos 1, 2, 3, 4 at MK-I, then Bos 1, 2, 3, 4 at MK-II … */
export const ladderVariant = (step: number): number => step % BOSS_DEFS.length;
export const ladderTier = (step: number): number => Math.min(LADDER_TOP_TIER, 1 + Math.floor(step / BOSS_DEFS.length));
/** the rung a run is on: one per boss already beaten in this run (r.bossVariantsKilled). A run that has cleared
 *  the ladder stays on its top rung — Bos 4 MK-VI keeps coming back. */
export const ladderStepOf = (killedThisRun: readonly string[]): number => Math.min(LADDER_STEPS - 1, killedThisRun.length);
export interface LadderRung { step: number; variant: number; tier: number; rematch: boolean }
/** the fight a run is owed right now. `rematch` = a boss that has been met before in this run, back at a higher tier
 *  (every rung from Bos 1 MK-II on). The lifetime `stats.bossVariantKills` in the save never feeds this: every new
 *  run starts again at Bos 1 MK-I and climbs only through its own wins. */
export function ladderRungFor(killedThisRun: readonly string[]): LadderRung {
  const step = ladderStepOf(killedThisRun);
  return { step, variant: ladderVariant(step), tier: ladderTier(step), rematch: step >= BOSS_DEFS.length };
}
/** the rung a (variant, tier) pair sits on: 0 = Bos 1 MK-I … 23 = Bos 4 MK-VI. Every number of a boss scales with
 *  it, so each fight of the ladder is stronger than the one before — including Bos 1 MK-II over Bos 4 MK-I. */
export const ladderRung = (variant: number, tier: number): number =>
  (Math.max(1, Math.min(LADDER_TOP_TIER, tier)) - 1) * BOSS_DEFS.length + Math.max(0, Math.min(BOSS_DEFS.length - 1, variant));

// ── per-rung scaling (the single source of truth for gameplay in Boss.ts / Combat.ts and the Codex numbers) ──
/** rungs between the bottom (Bos 1 MK-I) and the top (Bos 4 MK-VI) of the ladder */
const RUNG_SPAN = LADDER_STEPS - 1;

/** weak-point HP: ×1 on the bottom rung → ×2.25 on the top one (20 → 45). Rounds to whole HP and still grows on
 *  every single rung (one rung is worth more than 1 HP). */
export const nodeHpFor = (variant: number, tier: number): number =>
  Math.round(BOSS_DEFS[variant].hpPerNode * (1 + 1.25 * ladderRung(variant, tier) / RUNG_SPAN));
/** multiplier on the speed of the boss's projectiles: ×1 → ×1.3 */
export const projSpeedFor = (variant: number, tier: number): number => 1 + 0.3 * ladderRung(variant, tier) / RUNG_SPAN;
/** seconds before the boss goes OVERDRIVE: 45 s on the bottom rung → 28 s on the top one */
export const overdriveTimerFor = (variant: number, tier: number): number => 45 - 17 * ladderRung(variant, tier) / RUNG_SPAN;
/** score for the kill: 5.000 → 25.000 */
export const scoreFor = (variant: number, tier: number): number => Math.round(5000 * (1 + 4 * ladderRung(variant, tier) / RUNG_SPAN));
/** coin drop range: 100–250 → 400–900 */
export const coinsFor = (variant: number, tier: number): [number, number] => {
  const k = ladderRung(variant, tier) / RUNG_SPAN;
  return [Math.round(100 + 300 * k), Math.round(250 + 650 * k)];
};

// ── attack pool per tier: [always, from MK-II, from MK-III and up] — Boss.pickAttack draws from these ──
export const ATTACK_NAMES: Record<string, string> = {
  laser: 'Laser Terarah', fan: 'Kipas Plasma', ring: 'Cincin Radial', dual: 'Laser Ganda', mortar: 'Mortir',
  sweep: 'Sapuan Beam', burst: 'Rentetan Plasma', cross: 'Cross Laser', spiral: 'Spiral',
  columns: 'Kolom Thermal', columnsWide: 'Kolom Lebar', dash: 'Dash', escort: 'Drone Pendamping', pull: 'Tarikan Gravitasi',
};
export const BOSS_ATTACKS: [string[], string[], string[]][] = [
  [['laser', 'fan'], ['ring', 'dual'], ['mortar', 'laser']],
  [['sweep', 'burst'], ['cross', 'fan'], ['spiral', 'sweep']],
  [['columns', 'fan'], ['ring', 'dash'], ['columnsWide', 'fan']],
  [['laser', 'escort'], ['pull', 'fan'], ['spiral', 'laser']],
];
/** attack names a boss of `tier` can use (the pool widens at MK-II and MK-III) */
export function attacksForTier(variant: number, tier: number): string[] {
  const [always, fromT2, fromT3] = BOSS_ATTACKS[variant] ?? BOSS_ATTACKS[0];
  const ids = [...always, ...(tier >= 2 ? fromT2 : []), ...(tier >= 3 ? fromT3 : [])];
  return [...new Set(ids)].map((id) => ATTACK_NAMES[id] ?? id);
}

/** "MK-I – MK-VI" — the variant's whole range (a single tier prints without the dash) */
export const tierRangeLabel = (variant: number): string => {
  const lo = romanTier(1), hi = romanTier(maxTierOf(variant));
  return lo === hi ? lo : `${lo} – ${hi}`;
};

/**
 * Codex text "3 di MK-I → 4 di MK-II – MK-III → 5 di MK-IV – MK-V": the weak-point count of every tier
 * within the variant's own range, equal counts merged into one stop.
 */
export const weakPointProgression = (variant: number): string => {
  const max = maxTierOf(variant);
  const stops: { n: number; from: number; to: number }[] = [];
  for (let t = 1; t <= max; t++) {
    const n = WEAK_PER_TIER(t);
    const last = stops[stops.length - 1];
    if (last && last.n === n) last.to = t; else stops.push({ n, from: t, to: t });
  }
  return stops.map((s) => `${s.n} di ${s.from === s.to ? romanTier(s.from) : `${romanTier(s.from)} – ${romanTier(s.to)}`}`).join(' → ');
};
