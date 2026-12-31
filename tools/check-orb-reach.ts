/**
 * Analytic check of the weak-point reach rule in Boss.ts (no browser): for every boss and tier, over a FULL sway
 * cycle (every phase), every live orb must be on screen and inside the band a straight shot reaches from the ship's
 * edge of the play area — for several screen shapes. The slot table mirrors ObstacleFactory's boss builders.
 *   npx --prefix nova-vanguard esbuild scripts/reach-v2.ts --bundle --platform=node --format=esm --outfile=/tmp/reach.mjs && node /tmp/reach.mjs
 */
import { WEAK_PER_TIER } from '../src/data/bosses';

const S = 1.55, HOLD_Z = -31;
// Boss.ts MOVE (baseY / ay / ax / fx / fy) and the reach constants
const MOVE = [
  { ax: 6, ay: 1.0, fx: 0.45, fy: 0.3, baseY: 1.6 },
  { ax: 7.5, ay: 1.6, fx: 0.7, fy: 0.45, baseY: 2.0 },
  { ax: 5, ay: 1.0, fx: 0.35, fy: 0.5, baseY: 1.6 },
  { ax: 8, ay: 1.2, fx: 0.55, fy: 0.8, baseY: 1.8 },
];
const REACH_X = 0.75, REACH_Y = 0.35;
const SLOTS: { ox: number; oy: number; oz: number; scale?: number }[][] = [
  [{ ox: -4.2, oy: 0, oz: 2.4 }, { ox: 4.2, oy: 0, oz: 2.4 }, { ox: 0, oy: 0.55, oz: 3.45, scale: 1.4 }, { ox: 0, oy: -1.25, oz: 2.55 }, { ox: 0, oy: 2.05, oz: 0.9 }],
  [{ ox: -3.6, oy: 0.45, oz: -0.1 }, { ox: 3.6, oy: 0.45, oz: -0.1 }, { ox: 0, oy: 0.2, oz: 2.45, scale: 1.35 }, { ox: -1.9, oy: -0.55, oz: 1.1 }, { ox: 1.9, oy: -0.55, oz: 1.1 }],
  [{ ox: -2.3, oy: 0.1, oz: 2.2 }, { ox: 2.3, oy: 0.1, oz: 2.2 }, { ox: 0, oy: 0.1, oz: 3.6, scale: 1.4 }, { ox: 0, oy: -1.85, oz: 2.25 }, { ox: 0, oy: 2.0, oz: 1.95 }],
  [{ ox: -2.5, oy: 0.5, oz: 2.0 }, { ox: 2.5, oy: 0.5, oz: 2.0 }, { ox: 0, oy: 1.15, oz: 2.3, scale: 1.35 }, { ox: 0, oy: -0.75, oz: 2.9 }, { ox: -2.5, oy: -0.8, oz: 1.6 }],
];
const SHAPES: [string, number, number][] = [['16:9', 12.07, 5.3], ['16:10', 10.7, 5.3], ['4:3', 8.7, 5.3], ['portrait', 8.9, 7.0]];
const R = 0.26; // narrowest projectile
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

let failed = 0;
for (const [shape, bx, by] of SHAPES) {
  for (let v = 0; v < 4; v++) {
    for (let tier = 1; tier <= 6; tier++) {
      const mv = MOVE[v];
      const live = SLOTS[v].slice(0, WEAK_PER_TIER(tier)).map((s) => ({ ...s, hit: 0.55 * (s.scale ?? 1) * S + 0.15 }));
      // the trim of updateBoss (Boss.ts), computed from the live orbs
      let topLimit = Infinity, bottomLimit = -Infinity, outerX = 0;
      for (const w of live) {
        const ly = w.oy * S;
        topLimit = Math.min(topLimit, by + REACH_Y + w.hit - ly);
        bottomLimit = Math.max(bottomLimit, -by - REACH_Y - w.hit - ly);
        outerX = Math.max(outerX, Math.abs(w.ox) * S - w.hit);
      }
      const ampX = Math.min(mv.ax, Math.max(1, bx + REACH_X - outerX));
      const baseY = clamp(mv.baseY, bottomLimit, topLimit);
      const ampY = Math.max(0, Math.min(mv.ay, topLimit - baseY, baseY - bottomLimit));
      // the extremes of the sway (both sines reach ±1 somewhere in a full cycle), per orb CENTRE
      const top = Math.max(...live.map((w) => baseY + ampY + w.oy * S - w.hit));       // highest centre minus its own hit radius
      const bottom = Math.min(...live.map((w) => baseY - ampY + w.oy * S + w.hit));    // lowest centre plus its own hit radius
      const side = Math.max(...live.map((w) => ampX + Math.abs(w.ox) * S - w.hit));    // outermost centre minus its own hit radius
      // bossNodeAt(): the shot's (x, y) must be within hit + r of the orb centre. A shot from the very edge of the
      // play area sits at ±bx / ±by plus the muzzle offset, so centre ∓ hit must stay inside that plus the projectile radius
      const MX = 0.5, MY = 0.1; // largest muzzle offset of the weapons that fire from a muzzle
      const okTop = top <= by + MY + R, okBottom = bottom >= -by - MY - R, okSide = side <= bx + MX + R;
      if (!(okTop && okBottom && okSide)) { failed++; console.log(`!! ${shape} boss ${v + 1} MK-${tier}: top ${top.toFixed(2)}/${(by + MY + R).toFixed(2)} bottom ${bottom.toFixed(2)}/${(-by - MY - R).toFixed(2)} side ${side.toFixed(2)}/${(bx + MX + R).toFixed(2)}`); }
      if (tier === 6) console.log(`${shape.padEnd(8)} boss ${v + 1}: sway ±${ampX.toFixed(2)} x / ±${ampY.toFixed(2)} y (baseY ${baseY.toFixed(2)}) · orb centres y ${(bottom + 1).toFixed(1)}…${(top + 1).toFixed(1)} · |x| ≤ ${(side + 1).toFixed(1)} · play area ±${bx} / ±${by}`);
    }
  }
}
console.log(failed ? `${failed} FAILING combination(s)` : `All ${SHAPES.length * 24} boss × tier × screen-shape combinations: every orb inside the straight-shot band over a full sway cycle.`);
process.exit(failed ? 1 : 0);
