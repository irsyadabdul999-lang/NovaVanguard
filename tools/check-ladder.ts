/**
 * The boss ladder on paper (no WebGL / DOM) — bundle with esbuild, run with node:
 *   npx esbuild tools/check-ladder.ts --bundle --platform=node --format=esm --outfile=/tmp/ladder.mjs && node /tmp/ladder.mjs
 *
 * Prints every rung of the ladder and checks that each fight is harder than the one before it: the order
 * (Bos 1 MK-I → Bos 2 MK-I → Bos 3 MK-I → Bos 4 MK-I → Bos 1 MK-II → … → Bos 4 MK-VI, then Bos 4 MK-VI again),
 * and on every single rung more weak points / more HP / faster projectiles / a shorter overdrive clock / a wider
 * attack pool / a bigger reward than on the rung below.
 */
import {
  BOSS_DEFS, LADDER_STEPS, ladderVariant, ladderTier, ladderRungFor, ladderStepOf, romanTier,
  WEAK_PER_TIER, nodeHpFor, projSpeedFor, overdriveTimerFor, scoreFor, coinsFor, attacksForTier,
} from '../src/data/bosses';

let failures = 0;
const rows: { rung: string; boss: string; nodes: number; hpPerNode: number; hp: number; proj: string; overdrive: string; attacks: number; score: number; coins: string }[] = [];
const num: Record<string, number>[] = [];

/** the kill list of a run that has beaten `step` bosses: exactly the first `step` rungs of the ladder, in order */
const killsAfter = (step: number): string[] => Array.from({ length: step }, (_, i) => BOSS_DEFS[ladderVariant(i)].id);

for (let step = 0; step < LADDER_STEPS; step++) {
  const v = ladderVariant(step), t = ladderTier(step);
  const rung = ladderRungFor(killsAfter(step));
  if (rung.step !== step || rung.variant !== v || rung.tier !== t || rung.rematch !== step >= BOSS_DEFS.length) {
    failures++;
    console.log(`!! a run with ${step} wins is owed ${JSON.stringify(rung)}, expected Bos ${v + 1} ${romanTier(t)}`);
  }
  const nodes = WEAK_PER_TIER(t);
  const hpPerNode = nodeHpFor(v, t);
  const coins = coinsFor(v, t);
  num.push({ nodes, hpPerNode, hp: hpPerNode * nodes, proj: projSpeedFor(v, t), overdrive: overdriveTimerFor(v, t), attacks: attacksForTier(v, t).length, score: scoreFor(v, t), coinsLo: coins[0], coinsHi: coins[1] });
  rows.push({ rung: `#${step + 1}`, boss: `Bos ${v + 1} ${romanTier(t)}`, nodes, hpPerNode, hp: hpPerNode * nodes, proj: `×${projSpeedFor(v, t).toFixed(3)}`, overdrive: `${overdriveTimerFor(v, t).toFixed(1)} s`, attacks: attacksForTier(v, t).length, score: scoreFor(v, t), coins: `${coins[0]}–${coins[1]}` });
}
// a run that has cleared the ladder keeps repeating its top rung (Bos 4 MK-VI)
const top = ladderRungFor(killsAfter(LADDER_STEPS));
if (top.step !== LADDER_STEPS - 1 || top.variant !== BOSS_DEFS.length - 1 || top.tier !== ladderTier(LADDER_STEPS - 1)) { failures++; console.log(`!! top of the ladder: ${JSON.stringify(top)}`); }
for (const extra of [1, 2, 7]) {
  const rung = ladderRungFor([...killsAfter(LADDER_STEPS), ...Array(extra).fill(BOSS_DEFS[3].id)]);
  if (JSON.stringify(rung) !== JSON.stringify(top)) { failures++; console.log(`!! after the ladder: ${JSON.stringify(rung)}`); }
}
if (ladderStepOf([]) !== 0 || ladderStepOf(killsAfter(LADDER_STEPS + 9)) !== LADDER_STEPS - 1) { failures++; console.log('!! ladderStepOf'); }

console.table(rows);
console.log('attack pool (unique attacks): MK-I 2 · MK-II 4 · MK-III+ 5');
// every rung harder than the one below
for (let i = 1; i < num.length; i++) {
  const a = num[i - 1], b = num[i];
  const harder =
    b.nodes >= a.nodes && b.hpPerNode > a.hpPerNode && b.hp > a.hp &&
    b.proj > a.proj && b.overdrive < a.overdrive && b.attacks >= a.attacks &&
    b.score > a.score && b.coinsLo > a.coinsLo && b.coinsHi > a.coinsHi;
  if (!harder) {
    failures++;
    console.log(`!! rung #${i + 1} (${rows[i].boss}) is NOT harder than rung #${i} (${rows[i - 1].boss})`);
  }
}
console.log(failures ? `${failures} CHECK(S) FAILED` : `Ladder: ${LADDER_STEPS} fights in a fixed order, every rung harder than the one below (HP per weak point ${num[0].hpPerNode} → ${num.at(-1).hpPerNode}, total ${num[0].hp} → ${num.at(-1).hp}, projectiles ×${num[0].proj.toFixed(2)} → ×${num.at(-1).proj.toFixed(2)}, overdrive ${num[0].overdrive.toFixed(1)} s → ${num.at(-1).overdrive.toFixed(1)} s).`);
process.exit(failures ? 1 : 0);
