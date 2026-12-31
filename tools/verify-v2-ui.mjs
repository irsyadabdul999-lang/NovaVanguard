/**
 * Katalog check on the normal build (fresh profile + a profile that has beaten some tiers):
 * every boss shows MK-I … MK-VI, beaten tiers are open, the others are locked holograms.
 *   BASE=http://127.0.0.1:8766/dist/index.html node scripts/verify-v2-ui.mjs
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const URL = process.env.BASE ?? 'http://127.0.0.1:8766/dist/index.html';
const OUT = '/tmp/render';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
let failed = 0;
async function open(save, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('ERR_FAILED')) errors.push(m.text()); }); // ERR_FAILED = the blocked font request
  page.on('pageerror', (e) => errors.push(e.message));
  // the game loads Google Fonts non-blocking; the sandbox network may stall — keep the test local and deterministic
await page.route('**/*', (route) => route.request().url().startsWith('http://127.0.0.1') ? route.continue() : route.abort());
await page.goto(URL);
  await page.evaluate((s) => { localStorage.clear(); if (s) localStorage.setItem('nova_vanguard_save_v1', JSON.stringify(s)); }, save);
  await page.reload();
  await page.waitForFunction(() => window.__nv && window.__nv.mode === 'hangar', null, { timeout: 30000 });
  await sleep(600);
  return { ctx, page };
}
async function openBoss(page, name, catalogOpen = false) {
  if (!catalogOpen) { await page.getByRole('button', { name: 'Katalog' }).click(); await sleep(250); }
  await page.getByRole('tab', { name: 'Rintangan' }).click();
  await sleep(300);
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await sleep(700);
}
const segs = (page) => page.getByRole('radio').evaluateAll((els) => els.map((e) => e.textContent + (e.getAttribute('aria-label')?.includes('terkunci') ? '🔒' : '')).join(' '));

// ── fresh profile: no boss beaten → every boss card locked, no tier selector ──
{
  const { ctx, page } = await open(null);
  await openBoss(page, 'Ancaman Utama Sektor 1'); // an unbeaten boss is listed as ??? + its hint
  const title = await page.locator('h3').first().textContent();
  const radios = await page.getByRole('radio').count();
  console.log('fresh · Bastion title:', JSON.stringify(title), '| tier buttons:', radios);
  if (title !== '???' || radios !== 0) failed++;
  await ctx.close();
}

// ── profile: Bastion I–III, Tempest I, Helios none, Leviathan I–V ──
const save = {
  coins: 1500, unlocked: ['vanguard'], colors: {}, selectedShip: 'vanguard', highScore: 99, bestSector: 2, achievements: [], claimedAchievements: [], settings: {},
  stats: { totalRuns: 4, bossesKilled: 9, bossVariantKills: { bastion: 3, tempest: 1, leviathan: 5 }, bossTierKills: { bastion: [1, 1, 1], tempest: [1], leviathan: [1, 1, 1, 1, 1] }, maxBossTier: 5 },
  scannedObstacles: ['rockL', 'rockM', 'rockS'], contracts: [], topRuns: [],
};
{
  const { ctx, page } = await open(save);
  const expect = {
    'Bastion Dreadnought': 'MK-I MK-II MK-III MK-IV🔒 MK-V🔒 MK-VI🔒',
    'Tempest Weaver': 'MK-I MK-II🔒 MK-III🔒 MK-IV🔒 MK-V🔒 MK-VI🔒',
    'Eclipse Leviathan': 'MK-I MK-II MK-III MK-IV MK-V MK-VI🔒',
  };
  let first = true;
  for (const [name, want] of Object.entries(expect)) {
    await openBoss(page, name, !first); first = false;
    const got = await segs(page);
    console.log(name.padEnd(20), got, got === want ? 'OK' : `MISMATCH (want ${want})`);
    if (got !== want) failed++;
    if (name === 'Bastion Dreadnought') {
      await page.getByRole('radio', { name: 'MK-I', exact: true }).click(); await sleep(600);
      await page.screenshot({ path: `${OUT}/v2-bastion-mk1.png` });
      await page.getByRole('radio', { name: 'MK-IV (terkunci)' }).click(); await sleep(700);
      await page.screenshot({ path: `${OUT}/v2-bastion-mk4-locked.png` });
      const t = await page.locator('h3').first().textContent();
      console.log('  MK-IV page title:', t);
      if (!t.includes('MK-IV')) failed++;
    }
    if (name === 'Eclipse Leviathan') {
      await page.getByRole('radio', { name: 'MK-V', exact: true }).click(); await sleep(700);
      await page.screenshot({ path: `${OUT}/v2-leviathan-mk5.png` });
    }
    await page.getByRole('button', { name: 'Daftar' }).click(); await sleep(250);
  }
  // a boss that was never beaten stays a plain locked card even though other bosses are known
  await page.getByRole('button', { name: /Ancaman Utama Sektor 3/ }).click(); await sleep(600);
  const h = await page.locator('h3').first().textContent();
  console.log('Helios Colossus'.padEnd(20), JSON.stringify(h), '| tier buttons:', await page.getByRole('radio').count());
  if (h !== '???') failed++;
  await ctx.close();
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'All catalogue checks passed.');
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'No console/page errors.');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
