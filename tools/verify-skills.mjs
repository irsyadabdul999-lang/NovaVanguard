/**
 * Skill audit for all 10 ships on the real build (nothing injected into the game code):
 *   idle  — 8 s after launch with no input: no skill may go off by itself (no "FROST NOVA" / skill floats, no large
 *           explosion, no hitstop), skillsUsed stays 0;
 *   cast  — triggerSkill() once: exactly one activation, the cooldown blocks an immediate second cast;
 *   end   — Frostbite: the field collapses into exactly ONE Frost Nova when it ends.
 *   BASE=http://127.0.0.1:8766/dist/index.html node scripts/verify-skills.mjs
 */
import { chromium } from 'playwright';

const URL = process.env.BASE ?? 'http://127.0.0.1:8766/dist/index.html';
const SHIPS = ['vanguard', 'viper', 'titan', 'solaris', 'frostbite', 'nova', 'phantom', 'volt', 'astral', 'omega'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
let failed = 0;
const rows = [];
for (const id of SHIPS) {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('ERR_FAILED')) errors.push(`${id}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${id}: ${e.message}`));
  await page.route('**/*', (route) => (route.request().url().startsWith('http://127.0.0.1') ? route.continue() : route.abort()));
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate((ship) => {
    localStorage.clear();
    localStorage.setItem('nova_vanguard_save_v1', JSON.stringify({ coins: 0, unlocked: [ship], colors: {}, selectedShip: ship, highScore: 0, bestSector: 1, achievements: [], claimedAchievements: [], settings: {}, stats: { bossVariantKills: {}, bossTierKills: {}, runRecords: {} }, scannedObstacles: [], contracts: [], topRuns: [] }));
  }, id);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__nv && window.__nv.mode === 'hangar', null, { timeout: 30000 });
  await page.getByRole('button', { name: /Mulai Misi/ }).click();
  await page.waitForFunction(() => window.__nv.mode === 'playing', null, { timeout: 20000 });
  await page.evaluate(() => {
    const g = window.__nv;
    window.__count = { floats: [], large: 0, hitstop: 0, frames: 0 };
    const pf = g.callbacks.onFloat; g.callbacks.onFloat = (f) => { window.__count.floats.push(f.text); pf(f); };
    const pe = g.audio.playExplosion.bind(g.audio); g.audio.playExplosion = (size) => { if (size === 'large' || size === 'boss') window.__count.large++; return pe(size); };
  });
  // ── idle: no input at all ──
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) {
    await page.evaluate(() => { const g = window.__nv; g.r.hp = g.r.maxHp; g.r.invuln = 2; window.__count.frames++; if (g.hitstop > 0) window.__count.hitstop++; });
    await sleep(100);
  }
  const idle = await page.evaluate(() => ({ ...window.__count, skillsUsed: window.__nv.r.skillsUsed, ship: window.__nv.shipDef.id, skill: window.__nv.shipDef.skill.id }));
  const idleFloats = idle.floats.filter((t) => !/^\+\d+$/.test(t) && !/NEAR MISS|COMBO|MAX |Data Scan|misi dimulai/i.test(t));
  // ── cast once, then try again at once ──
  await page.evaluate(() => { window.__count.floats.length = 0; window.__count.large = 0; window.__nv.triggerSkill(); window.__nv.triggerSkill(); });
  await sleep(600);
  const cast = await page.evaluate(() => ({ skillsUsed: window.__nv.r.skillsUsed, cd: window.__nv.r.skillCd, active: window.__nv.r.skillActive, large: window.__count.large, floats: window.__count.floats.slice() }));
  // ── the end of the Frostbite field: exactly one Frost Nova ──
  let nova = null;
  if (id === 'frostbite') {
    await page.evaluate(() => { window.__count.floats.length = 0; });
    const t1 = Date.now();
    let ended = false;
    while (Date.now() - t1 < 120000 && !ended) {
      ended = await page.evaluate(() => { const g = window.__nv; g.r.hp = g.r.maxHp; g.r.invuln = 2; return g.r.skillActive <= 0 && g.r.skillCd > 0 && g.r.skillCd < g.skillCdMax() - 6; });
      await sleep(200);
    }
    await sleep(1500);
    nova = await page.evaluate(() => window.__count.floats.filter((t) => t === 'FROST NOVA').length);
  }
  const ok = idle.skillsUsed === 0 && idleFloats.length === 0 && idle.large === 0 && idle.hitstop === 0 && cast.skillsUsed === 1 && cast.cd > 0 && (nova === null || nova === 1);
  if (!ok) failed++;
  rows.push({ ship: id, skill: idle.skill, idleSkillCasts: idle.skillsUsed, idleSkillFloats: idleFloats.length, idleLargeExplosions: idle.large, idleHitstopFrames: idle.hitstop, castOnce: cast.skillsUsed === 1, cooldownBlocks: cast.cd > 0, frostNovaCount: nova ?? '—', ok: ok ? 'ok' : 'FAIL' });
  if (!ok) console.log(`  ${id}: idle floats ${JSON.stringify(idleFloats.slice(0, 5))} · cast ${JSON.stringify(cast)}`);
  await ctx.close();
}
console.table(rows);
console.log(failed ? `${failed} SHIP(S) FAILED` : 'All 10 ships: no skill fires by itself, one cast = one activation, Frost Nova fires exactly once.');
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'No console/page errors.');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
