import type { WeaponType } from '../types';

/**
 * Single source of truth for the shape of one volley: which muzzle every projectile leaves from, where it
 * starts laterally and how fast it travels. `GameEngine.fireProjectiles()` launches exactly this list and
 * `WeaponReticle` draws exactly one mark per item — so the reticle can never disagree with the real
 * projectile count (Weapon Overclock adds projectiles; the reticle adds a mark for each).
 *
 * Pure data: damage, size and the visual kind stay with the weapon code.
 */

export interface VolleyItem {
  /** muzzle index — `engine.muzzleWorld(mz)` gives the world position the projectile leaves from */
  mz: number;
  /** lateral origin: `ship` = ship centre + x · `muzzle` = that muzzle's own x + x */
  base: 'ship' | 'muzzle';
  /** lateral offset from the origin above (world units) */
  x: number;
  /** lateral speed (world units / second); 0 = parallel to the ship's forward axis */
  vx: number;
  /** forward speed (negative = away from the camera) */
  vz: number;
}

/** fireProjectiles()'s symmetric-offset helper: n items around the centre, total spread capped at 3 × spacing */
const sym = (i: number, n: number, spacing: number): number => (i - (n - 1) / 2) * Math.min(spacing, (3 * spacing) / Math.max(1, n - 1));

/**
 * The projectiles one trigger pull launches for `type` at Weapon Overclock level `lvl` (1 = base).
 * `straight` = Vanguard's Overdrive Barrage (spread collapses to parallel lanes).
 * `side0` = the side the first homing missile leaves from (they alternate; the engine keeps the toggle state).
 */
export function weaponVolley(type: WeaponType, lvl: number, straight = false, side0 = 0): VolleyItem[] {
  const out: VolleyItem[] = [];
  switch (type) {
    case 'twinPulse': { // VX-01: both nose cannons always fire (L1 = 2 bolts); each level adds one more
      const n = 2 + Math.min(4, lvl - 1);
      for (let i = 0; i < n; i++) { const off = sym(i, n, 0.84); out.push({ mz: 0, base: 'ship', x: off, vx: straight ? 0 : off * 10, vz: -70 }); }
      break;
    }
    case 'triNeedle': { // ST-04: 3 needles at L1, +1 per level, in a narrow cone from alternating muzzles
      const n = 3 + Math.min(4, lvl - 1);
      for (let i = 0; i < n; i++) { const a = (i - (n - 1) / 2) * 0.06; out.push({ mz: i % 2, base: 'muzzle', x: 0, vx: Math.sin(a) * 90, vz: -92 }); }
      break;
    }
    case 'flakSpread': { // BR-07: 3 pellets at L1, +2 per level, fanned wide (tight when straight)
      const n = 3 + 2 * Math.min(3, lvl - 1);
      for (let i = 0; i < n; i++) { const a = (i - (n - 1) / 2) * (straight ? 0.04 : 0.16); out.push({ mz: 0, base: 'ship', x: sym(i, n, 1.5), vx: Math.sin(a) * 24, vz: -50 }); }
      break;
    }
    case 'cryoShards': { // CR-09: 2 shards at L1, +1 per level
      const n = 2 + Math.min(3, lvl - 1);
      for (let i = 0; i < n; i++) { const a = (i - (n - 1) / 2) * 0.07; out.push({ mz: 0, base: 'ship', x: sym(i, n, 1.0), vx: Math.sin(a) * 60, vz: -70 }); }
      break;
    }
    case 'ricochetDisc': { // NV-15: 1 disc at L1, a second at L3, a third at L5
      const n = 1 + Math.floor(Math.min(4, lvl - 1) / 2);
      for (let i = 0; i < n; i++) out.push({ mz: i % 2, base: 'muzzle', x: 0, vx: (i - (n - 1) / 2) * 8, vz: -48 });
      break;
    }
    case 'homingMissiles': { // PH-20: 2 at L1, 3 at L2–3, 4 at L4–5; alternating wing rails
      const n = 2 + Math.min(3, Math.floor(lvl / 2));
      for (let i = 0; i < n; i++) { const side = (side0 + i) & 1; out.push({ mz: side, base: 'ship', x: side ? 0.5 : -0.5, vx: (side ? 1 : -1) * 8, vz: -46 }); }
      break;
    }
    case 'prismWave': { // AS-30: 1 wave at L1, 2 at L3, 3 at L5, side by side
      const n = lvl >= 5 ? 3 : lvl >= 3 ? 2 : 1;
      for (let i = 0; i < n; i++) out.push({ mz: 0, base: 'ship', x: (i - (n - 1) / 2) * 1.4, vx: 0, vz: -44 });
      break;
    }
    case 'omegaCannon': { // OM-99: piercing rail + 2 wing plasma, + 2 fast wing plasma at L3
      out.push({ mz: 0, base: 'muzzle', x: 0, vx: 0, vz: -120 });
      for (const s of [-1, 1]) out.push({ mz: s < 0 ? 2 : 1, base: 'muzzle', x: 0, vx: s * 7, vz: -60 });
      if (lvl >= 3) for (const s of [-1, 1]) out.push({ mz: s < 0 ? 2 : 1, base: 'muzzle', x: 0, vx: s * 22, vz: -60 });
      break;
    }
    default: break; // thermalBeam / chainLightning are not projectile weapons
  }
  return out;
}
