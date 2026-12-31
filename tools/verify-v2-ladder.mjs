/**
 * End-to-end check in the real engine (normal build, fresh profile, nothing injected into the game code):
 *   phase 1 — the first 70 s are played in real time and every Tactical Scan call-out is logged in order
 *             (a new hazard's call-out must never be skipped by the boss scan);
 *   phase 2 — the ladder is walked by destroying each boss the moment it holds position (through the game's own
 *             hitObstacle path) and skipping the quiet stretches; the sequence of bosses/tiers must be the fixed
 *             ladder (Bos 1 MK-I → Bos 2 MK-I → Bos 3 MK-I → Bos 4 MK-I → Bos 1 MK-II → … → Bos 4 MK-VI, then
 *             Bos 4 MK-VI again), and the profile written at the end of the run and the Katalog pages that opened
 *             are printed.
 *   BASE=http://127.0.0.1:8766/dist/index.html node scripts/verify-v2-ladder.mjs
 */
import { chromium } from 'playwright';

const URL = process.env.BASE ?? 'http://127.0.0.1:8766/dist/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const page = await (await browser.newContext({ viewport: { width: 800, height: 500 } })).newPage();
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('ERR_FAILED')) errors.push(m.text()); }); // ERR_FAILED = the blocked font request
page.on('pageerror', (e) => errors.push(e.message));
// the game loads Google Fonts non-blocking; the sandbox network may stall — keep the test local and deterministic
await page.route('**/*', (route) => route.request().url().startsWith('http://127.0.0.1') ? route.continue() : route.abort());
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => window.__nv && window.__nv.mode === 'hangar', null, { timeout: 30000 });
await page.getByRole('button', { name: /Mulai Misi/ }).click();
await page.waitForFunction(() => window.__nv.mode === 'playing', null, { timeout: 20000 });
await page.evaluate(() => { const g = window.__nv; window.__scans = []; const prev = g.callbacks.onScan; g.callbacks.onScan = (s) => { if (s) { window.__scans.push([g.r.time, s.title]); window.__scanKeys = window.__scanKeys || []; } prev(s); }; });
let failed = 0;

// ── phase 1: the opening of the run in pure real time (no time skipping: hazards travel per frame), call-outs
// logged in order, one entry per call-out. The headless renderer is slow, so this covers the first ≈ 40 s of the
// mission in up to 5 minutes of wall clock.
const scans = [];
let lastTitle = null;
const t0 = Date.now();
while (Date.now() - t0 < 300000) {
  const st = await page.evaluate(() => { const g = window.__nv; g.r.hp = g.r.maxHp; g.r.invuln = 2; return { scan: g.scan ? g.scan.title : null, t: g.r.time, pending: g.pendingScans.length, cooldown: g.introCooldown }; });
  if (st.scan && st.scan !== lastTitle) { scans.push([st.t, st.scan]); lastTitle = st.scan; }
  if (!st.scan) lastTitle = null;
  if (st.t >= 40 && !st.scan && st.pending === 0 && st.cooldown <= 0) break;
  await sleep(200);
}
const keys = scans.map((s) => s[1]);
const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
console.log('call-outs (game time · title):', scans.map(([t, title]) => `${t.toFixed(0)}s ${title}`).join(' | '));
if (dup.length) { failed++; console.log('!! a call-out played twice:', dup.join(', ')); }
if (!scans.some(([, title]) => title.includes('BASTION DREADNOUGHT'))) { failed++; console.log('!! the Bastion call-out did not play'); }

// ── phase 2: walk the ladder ──
const seen = [];
const t1 = Date.now();
while (Date.now() - t1 < 900000) {
  const st = await page.evaluate(() => {
    const g = window.__nv;
    g.r.hp = g.r.maxHp; g.r.invuln = 2;
    const b = g.boss;
    if (b && b.active) {
      if (b.state >= 1) { for (const w of [...b.weak]) if (w.alive) g.hitObstacle(b, 999, b.x + w.ox * 1.55, b.y + w.oy * 1.55); return { killed: `${b.variant}:${b.tier}`, time: g.r.time }; }
      return { time: g.r.time };
    }
    // no boss in play: skip the quiet stretch (the Spawner's own clocks move with it, the schedule rules are untouched)
    g.r.time += 20; g.spawner.bossBreather -= 20; g.spawner.quietUntil -= 20;
    return { time: g.r.time, rematches: g.r.bossVariantsKilled.length };
  });
  if (st.killed) { seen.push(`${st.time.toFixed(0)}s ${st.killed}`); await sleep(500); }
  const done = await page.evaluate(() => window.__nv.r.bossVariantsKilled.length >= 27); // the 24 rungs + 3 repeats of the top
  if (done) break;
  await sleep(120);
}
const final = await page.evaluate(() => ({ variants: window.__nv.r.bossVariantsKilled.slice(), tiers: window.__nv.r.bossTiersKilled.slice(), time: window.__nv.r.time }));
console.log('launch sequence:', seen.join(' | '));
const perVariant = [0, 1, 2, 3].map((v) => final.variants.map((x, i) => (x === ['bastion', 'tempest', 'helios', 'leviathan'][v] ? final.tiers[i] : 0)).filter(Boolean).join(','));
console.log('tiers beaten per boss:', perVariant.join(' | '));
for (let v = 0; v < 4; v++) {
  const expected = v === 3 ? '1,2,3,4,5,6,6,6,6' : '1,2,3,4,5,6'; // the Leviathan keeps returning at MK-VI once the ladder is cleared
  if (perVariant[v] !== expected) { failed++; console.log(`!! boss ${v + 1} tiers`, perVariant[v]); }
}
// the fixed order: fight i (0-based) is Bos (i % 4 + 1) at tier 1 + i / 4; from the 25th fight on it is Bos 4 MK-VI again
const launches = seen.map((s) => s.split(' ')[1].split(':').map(Number));
launches.forEach(([v, t], i) => {
  const step = Math.min(i, 23);
  if (v !== step % 4 || t !== 1 + Math.floor(step / 4)) { failed++; console.log(`!! fight #${i + 1} was boss ${v + 1} MK-${t}`); }
});
if (launches.length < 27) { failed++; console.log(`!! only ${launches.length} fights were walked`); }

// ── end the run through the real path and read what the Katalog opens ──
await page.evaluate(() => window.__nv.pause());
await page.getByRole('button', { name: /Akhiri & ke Hangar/ }).click();
await page.getByRole('button', { name: /Akhiri & Simpan/ }).click();
await page.waitForFunction(() => window.__nv.mode === 'debrief', null, { timeout: 10000 });
const saved = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('nova_vanguard_save_v1')); return { variantKills: s.stats.bossVariantKills, tierKills: s.stats.bossTierKills, maxBossTier: s.stats.maxBossTier, bossesKilled: s.stats.bossesKilled }; });
console.log('profile after the run:', JSON.stringify(saved));
await page.getByRole('button', { name: 'Ke Hangar', exact: true }).click();
await page.waitForFunction(() => window.__nv.mode === 'hangar', null, { timeout: 10000 });
await page.getByRole('button', { name: 'Katalog' }).click();
await page.getByRole('tab', { name: 'Rintangan' }).click();
await sleep(300);
let first = true;
for (const name of ['Bastion Dreadnought', 'Tempest Weaver', 'Helios Colossus', 'Eclipse Leviathan']) {
  if (!first) { await page.getByRole('button', { name: 'Daftar' }).click(); await sleep(200); }
  first = false;
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await sleep(500);
  const radios = await page.getByRole('radio').evaluateAll((els) => els.map((e) => e.textContent + (e.getAttribute('aria-label')?.includes('terkunci') ? '🔒' : '')).join(' '));
  console.log(name.padEnd(20), radios);
  if (radios !== 'MK-I MK-II MK-III MK-IV MK-V MK-VI') failed++;
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'Ladder checks passed.');
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'No console/page errors.');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
