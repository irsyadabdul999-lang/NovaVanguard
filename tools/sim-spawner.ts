/**
 * Headless simulation of the Spawner (no WebGL / DOM) — bundle with esbuild, run with node:
 *   npx esbuild scripts/sim-v2.ts --bundle --platform=node --format=esm --outfile=/tmp/sim-v2.mjs && node /tmp/sim-v2.mjs
 *
 *  1. the ladder: the 24 fights come in one fixed order — Bos 1 MK-I → Bos 2 MK-I → Bos 3 MK-I → Bos 4 MK-I →
 *     Bos 1 MK-II → … → Bos 4 MK-VI — whatever the length of the fights, then Bos 4 MK-VI repeats
 *  2. hazard hold: no NEW hazard kind is introduced while a boss is in play or in the seconds before a launch
 */
import { Spawner } from '../src/game/Spawner';
import { BOSS_DEFS, LADDER_STEPS, ladderVariant, ladderTier, romanTier } from '../src/data/bosses';
import { saveStore } from '../src/game/Save';
import { CODEX_KEYS } from '../src/data/codex';
import type { ObstacleKind } from '../src/types';

const HORIZON = 6; // must equal Spawner.NEW_HAZARD_BOSS_HOLD
let failures = 0;
const mmss = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

interface Spawned { t: number; variant: number; tier: number; rematch: boolean }
const BREATHER = 25; // must equal Spawner.BOSS_BREATHER
const ENTRY = 30;    // must equal Spawner.BOSS_ENTRY
interface NewKind { t: number; kind: ObstacleKind }

function simulate(killAfter: number | ((variant: number, tier: number) => number), until: number, scanned: string[]): { spawned: Spawned[]; newKinds: NewKind[]; bossAlive: [number, number][] } {
  saveStore.update((d) => { d.scannedObstacles = [...scanned]; });
  const spawned: Spawned[] = [], newKinds: NewKind[] = [], bossAlive: [number, number][] = [];
  const r = { bossVariantsKilled: [] as string[] };
  let current: { variant: number; at: number } | null = null;
  const note = (kind: ObstacleKind): void => { if (!saveStore.get().scannedObstacles.includes(kind)) newKinds.push({ t: engine.time, kind }); };
  const engine: any = {
    r, time: 0, bossActive: false, boundX: 12, boundY: 6,
    obstacles: { countKind: () => 0, activeList: new Set() },
    introGating: false, introHorizon: 0, callbacks: null, // no call-outs in this simulation: only the boss hold is under test
    audio: new Proxy({}, { get: () => () => undefined }),
    addScore: () => undefined,
    spawnObstacle: (kind: ObstacleKind) => { note(kind); return {}; },
    spawnGate: () => note('gate'), spawnComet: () => note('comet'), spawnDrone: () => note('drone'), spawnAnomaly: () => note('anomaly'),
    spawnBoss: (target: { variant: number; tier: number; rematch?: boolean }) => {
      spawned.push({ t: engine.time, variant: target.variant, tier: target.tier, rematch: !!target.rematch });
      engine.bossActive = true;
      current = { variant: target.variant, at: engine.time };
    },
  };
  const spawner = new Spawner(engine);
  spawner.reset();
  const dt = 0.05;
  while (engine.time < until) {
    engine.time += dt;
    spawner.update(dt);
    if (current && engine.bossActive && engine.time - current.at >= (typeof killAfter === 'number' ? killAfter : killAfter(current.variant, spawned[spawned.length - 1].tier))) {
      r.bossVariantsKilled.push(BOSS_DEFS[current.variant].id);
      bossAlive.push([current.at, engine.time]);
      engine.bossActive = false;
      current = null;
    }
  }
  return { spawned, newKinds, bossAlive };
}

// ── 1. the ladder ─────────────────────────────────────────────────────────────────────────────────────────
function ladder(name: string, killAfter: number | ((variant: number, tier: number) => number), until: number): void {
  const { spawned, bossAlive } = simulate(killAfter, until, CODEX_KEYS);
  let ok = true;
  const out: string[] = [];
  // the order: rung i is Bos (i % 4 + 1) at tier 1 + i / 4, then the top rung repeats; a rematch from rung 5 on
  spawned.forEach((s, i) => {
    const step = Math.min(i, LADDER_STEPS - 1);
    if (s.variant !== ladderVariant(step) || s.tier !== ladderTier(step)) { ok = false; out.push(`  !! fight #${i + 1} was ${BOSS_DEFS[s.variant].id} ${romanTier(s.tier)}`); }
    if (s.rematch !== (i >= BOSS_DEFS.length)) { ok = false; out.push(`  !! fight #${i + 1} rematch flag ${s.rematch}`); }
  });
  // every one of the 24 rungs exactly once
  if (spawned.length < LADDER_STEPS) { ok = false; out.push(`  !! only ${spawned.length} of ${LADDER_STEPS} rungs were reached`); }
  // the first four rungs enter BOSS_ENTRY s into their sector (or right after the breather when the fight before ran long);
  // every later rung starts BREATHER s after the previous boss died
  for (let i = 0; i < spawned.length; i++) {
    const prevDeath = i > 0 ? bossAlive[i - 1][1] : -Infinity;
    const earliest = i < BOSS_DEFS.length ? Math.max(prevDeath + BREATHER, i * 60 + ENTRY) : prevDeath + BREATHER;
    if (spawned[i].t < earliest - 0.06) { ok = false; out.push(`  !! ${BOSS_DEFS[spawned[i].variant].id} ${romanTier(spawned[i].tier)} launched at ${spawned[i].t.toFixed(1)} s, not before ${earliest.toFixed(1)} s`); }
    if (i > 0 && spawned[i].t - prevDeath > BREATHER + 0.2 && i >= BOSS_DEFS.length) { ok = false; out.push(`  !! ${BOSS_DEFS[spawned[i].variant].id} ${romanTier(spawned[i].tier)} waited ${(spawned[i].t - prevDeath).toFixed(1)} s after the previous win`); }
  }
  console.log(`\n=== ladder · ${name} — ${ok ? 'PASS' : 'FAIL'} (${spawned.length} fights) ===`);
  console.log(spawned.map((s) => `  ${mmss(s.t).padStart(6)}  ${BOSS_DEFS[s.variant].id.padEnd(10)} ${romanTier(s.tier).padEnd(6)} ${s.rematch ? 'REMATCH' : 'first'}`).join('\n'));
  if (out.length) console.log(out.slice(0, 12).join('\n'));
  if (!ok) failures++;
}
ladder('normal kills (20 s)', 20, 2400);
ladder('fast kills (8 s)', 8, 2400);
ladder('slow kills (45 s)', 45, 3000);
ladder('very slow kills (100 s)', 100, 7000);
// every fight a different length: the order must not depend on it
ladder('random kills (5–120 s)', () => 5 + Math.random() * 115, 7000);

// ── 2. hazard hold ─────────────────────────────────────────────────────────────────────────────────────────
function hold(name: string, killAfter: number): void {
  const { newKinds, bossAlive, spawned } = simulate(killAfter, 1500, ['rockS', 'rockM', 'rockL']);
  let ok = true;
  const out: string[] = [];
  const bossIntervals: [number, number][] = bossAlive.map(([a, b], i) => [a, Math.max(b, spawned.filter((s) => s.t >= a && s.t <= b).at(-1)?.t ?? b)]);
  for (const k of newKinds) {
    const during = bossIntervals.find(([a, b]) => k.t >= a - 0.05 && k.t < b - 0.05); // the frame the boss dies on is free again
    if (during) { ok = false; out.push(`  !! new kind ${k.kind} at ${mmss(k.t)} while a boss was in play (${mmss(during[0])}–${mmss(during[1])})`); }
    const soon = spawned.find((s) => s.t > k.t && s.t - k.t < HORIZON);
    if (soon) { ok = false; out.push(`  !! new kind ${k.kind} at ${mmss(k.t)} — ${BOSS_DEFS[soon.variant].id} launched ${Math.round(soon.t - k.t)} s later`); }
  }
  const kinds = [...new Set(newKinds.map((k) => k.kind))];
  const missing = CODEX_KEYS.filter((k) => !k.startsWith('boss:') && !kinds.includes(k) && !['rockS', 'rockM', 'rockL'].includes(k));
  if (missing.length) { ok = false; out.push(`  !! never introduced: ${missing.join(', ')}`); }
  console.log(`\n=== hazard hold · ${name} — ${ok ? 'PASS' : 'FAIL'} (${newKinds.length} introductions of new kinds, ${kinds.length} kinds) ===`);
  console.log('  first appearance: ' + kinds.map((kind) => `${kind} ${mmss(newKinds.find((k) => k.kind === kind)!.t)}`).join(' · '));
  if (out.length) console.log(out.join('\n'));
  if (!ok) failures++;
}
hold('fast kills (8 s)', 8);
hold('normal kills (20 s)', 20);
hold('slow kills (45 s)', 45);
process.exit(failures ? 1 : 0);
