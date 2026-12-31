/**
 * Gameplay check on the normal build: every boss is called in at the given tiers through the engine handle
 * (window.__nv.spawnBoss — the game's own spawn path), photographed from the player's camera, and every weak-point
 * orb is measured over a whole sway period against the band a straight shot reaches from the ship's edge.
 *   node scripts/verify-v2-bosses.mjs [width] [height] [tiers,comma,separated]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const URL = process.env.BASE ?? 'http://127.0.0.1:8766/dist/index.html';
const OUT = '/tmp/render';
const W = Number(process.argv[2] ?? 1440), H = Number(process.argv[3] ?? 900);
const TIERS = (process.argv[4] ?? '1,4,6').split(',').map(Number);
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
// the game loads Google Fonts non-blocking; the sandbox network may stall — keep the test local and deterministic
await page.route('**/*', (route) => route.request().url().startsWith('http://127.0.0.1') ? route.continue() : route.abort());
await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => window.__nv && window.__nv.mode === 'hangar', null, { timeout: 30000 });
await page.getByRole('button', { name: /Mulai Misi/ }).click();
await page.waitForFunction(() => window.__nv.mode === 'playing', null, { timeout: 20000 });

const R = 0.26; // the narrowest projectile (tri-needle)
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];
const report = [];
let failed = 0;
for (let v = 0; v < 4; v++) {
  for (const t of TIERS) {
    // keep the tester alive without any build flag: the hull is refilled and the ship kept invulnerable from outside
    await page.evaluate(([variant, tier]) => { const g = window.__nv; if (g.boss?.active) for (const w of [...g.boss.weak]) if (w.alive) g.hitObstacle(g.boss, 999, g.boss.x + w.ox * 1.55, g.boss.y + w.oy * 1.55); g.spawnBoss({ variant, tier, rematch: true }); }, [v, t]);
    await sleep(3400); // the boss glides in from z = -150 to its hold position (~2.8 s), then sways
    const sample = () => page.evaluate(() => {
      const g = window.__nv, o = g.boss;
      g.r.hp = g.r.maxHp; g.r.invuln = 2;
      if (!o || !o.active) return null;
      const S = 1.55, rows = [];
      for (const w of o.weak) {
        if (!w.alive) continue;
        const x = o.x + w.ox * S, y = o.y + w.oy * S, z = o.z + w.oz * S;
        const hit = 0.55 * w.baseScale * S + 0.15;
        const p = g.project(x, y, z);
        rows.push({ x, y, hit, onScreen: p.x > 0.02 && p.x < 0.98 && p.y > 0.02 && p.y < 0.98 });
      }
      return { tier: o.tier, state: o.state, bx: g.boundX, by: g.boundY, rows };
    });
    const n = 8, strict = new Array(n).fill(0), comfort = new Array(n).fill(0);
    const maxY = new Array(n).fill(-Infinity), maxX = new Array(n).fill(0);
    let frames = 0, last = null, minOrbs = 99;
    for (let i = 0; i < 56; i++) { // 22 s — the slowest sway period is ≈ 21 s, so the extremes are covered
      const s = await sample(); if (!s) break; last = s; frames++; minOrbs = Math.min(minOrbs, s.rows.length);
      s.rows.forEach((r, k) => {
        maxY[k] = Math.max(maxY[k], r.y); maxX[k] = Math.max(maxX[k], Math.abs(r.x));
        const within = (edge) => Math.abs(r.x) <= edge * s.bx + 0.5 + r.hit + R && r.y <= edge * s.by + 0.05 + r.hit + R && r.y >= -edge * s.by - 0.05 - r.hit - R;
        if (!r.onScreen || !within(1)) strict[k]++;   // hittable by the narrowest shot from the very edge of the play area
        if (!within(0.85)) comfort[k]++;             // …from 85 % of the edge (the ship need not hug the border)
      });
      await sleep(400);
    }
    const live = last ? last.rows.length : 0;
    const want = t === 1 ? 3 : t <= 3 ? 4 : 5;
    const bad = strict.slice(0, live).some((x) => x > 0) || live !== want || minOrbs !== want;
    if (bad) failed++;
    report.push({ boss: `B${v + 1} MK-${ROMAN[t - 1]}`, orbs: `${minOrbs}–${live}`, want, frames, strictOut: strict.slice(0, live).join(' '), comfortOut: comfort.slice(0, live).join(' '),
      orbMaxY: maxY.slice(0, live).map((x) => x.toFixed(1)).join(' '), orbMaxX: maxX.slice(0, live).map((x) => x.toFixed(1)).join(' '), bx: last?.bx.toFixed(1), by: last?.by.toFixed(1), ok: bad ? 'FAIL' : 'ok' });
    await page.screenshot({ path: `${OUT}/v2-game-${W}x${H}-boss${v + 1}-mk${t}.png` });
  }
}
console.log(`viewport ${W}×${H}`);
console.table(report);
console.log(failed ? `${failed} FAILING COMBO(S)` : 'Every orb of every combo: on screen and within reach of a straight shot at every frame.');
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'No console/page errors.');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
