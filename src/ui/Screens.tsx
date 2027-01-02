import { useEffect, useRef, useState } from 'react';
import { Award, Check, Copy, Home, Loader2, Orbit, Play, RotateCcw, Settings, ShieldAlert, Trophy } from 'lucide-react';
import type { DebriefMeta } from '../game/GameEngine';
import type { RunStats, ShipId } from '../types';
import { useSave } from '../game/Save';
import { claimAchievement as claimAchievementCloud, claimContract as claimContractCloud } from '../lib/api';
import { game, pushToast } from '../game/instance';
import { Brand, clampPct, CoinIcon, fmt, fmtTime, GameButton, ProgressBar } from './primitives';
import { SettingsPanel } from './Menus';
import { ClaimButton, ContractsPanel } from './Contracts';
import { isClaimable } from '../game/Save';

// ── Pause ───────────────────────────────────────────────────────────────────
export function PauseMenu({ onResume, onRestart, onQuit }: { onResume: () => void; onRestart: () => void; onQuit: () => void }) {
  const [settings, setSettings] = useState(false);
  const [confirm, setConfirm] = useState<null | 'quit' | 'restart'>(null);
  const [showContracts, setShowContracts] = useState(false);
  const save = useSave();
  const hud = game.getHud();
  const coins = hud?.coins ?? 0;
  const score = hud?.score ?? 0;
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-backdrop p-3 sm:p-4">
      <div className="flex max-h-[94vh] w-full flex-col items-center gap-4 lg:flex-row lg:items-start lg:justify-center lg:gap-6">
        <div className="panel animate-rise flex max-h-[94vh] w-full max-w-[420px] flex-col p-6">
          {confirm ? (
            <div className="scroll-thin min-h-0 overflow-y-auto">
              <h2 className="font-ui text-[18px] font-semibold leading-snug text-fg">{confirm === 'restart' ? 'Ulangi misi & simpan progres?' : 'Akhiri misi & simpan progres?'}</h2>
              <p className="mt-3 font-mono text-[13px] text-fg-2">
                <span className="text-coin">{fmt(coins)} koin</span> · Skor <span className="text-fg">{fmt(score)}</span> · Disimpan otomatis
              </p>
              <p className="mt-1.5 text-[12px] text-fg-3">Tanpa penawaran Revive.</p>
              <div className="mt-5 flex gap-2">
                <GameButton variant="outline" upper={false} className="flex-1" onClick={() => setConfirm(null)}>Batal</GameButton>
                <GameButton variant="cta-outline" upper={false} className="flex-1" onClick={() => { if (confirm === 'restart') onRestart(); else onQuit(); }}>
                  {confirm === 'restart' ? 'Ulangi & Simpan' : 'Akhiri & Simpan'}
                </GameButton>
              </div>
            </div>
          ) : settings ? (
            <>
              {/* header tetap + isi menggulir: tombol tutup selalu terjangkau di layar mana pun */}
              <div className="mb-3 flex shrink-0 items-center justify-between">
                <h2 className="font-display text-[16px] font-semibold uppercase tracking-[0.18em] text-fg">Pengaturan</h2>
                <button type="button" onClick={() => { game.audio.playUiClick(); setSettings(false); }} aria-label="Tutup pengaturan"
                  className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[2px] border border-hairline text-fg-2 transition-colors hover:border-line-strong hover:bg-elevated hover:text-fg"><Settings size={16} /></button>
              </div>
              <div className="scroll-thin -mr-2 min-h-0 flex-1 overflow-y-auto pr-2"><SettingsPanel compact /></div>
              <GameButton variant="cta" className="mt-4 shrink-0" onClick={() => { game.audio.playUiClick(); setSettings(false); }}>Selesai</GameButton>
            </>
          ) : (
            <div className="scroll-thin min-h-0 overflow-y-auto">
              {/* satu judul saja */}
              <h2 className="font-display text-[28px] font-bold uppercase leading-none tracking-[0.18em] text-fg">Dijeda</h2>
              {hud && (
                <div className="mt-5 grid grid-cols-3 divide-x divide-hairline border-y border-hairline py-3 text-center">
                  <Metric label="Skor" value={fmt(hud.score)} />
                  <Metric label="Wave" value={`W${hud.wave}`} />
                  <Metric label="Koin" value={fmt(hud.coins)} coin />
                </div>
              )}
              <div className="mt-5 flex flex-col gap-2">
                <GameButton variant="cta" size="lg" icon={<Play size={16} />} onClick={onResume}>Lanjutkan</GameButton>
                <GameButton variant="outline" icon={<RotateCcw size={15} />} onClick={() => setConfirm('restart')}>Ulangi Misi</GameButton>
                <GameButton variant="outline" icon={<Settings size={15} />} onClick={() => { game.audio.playUiClick(); setSettings(true); }}>Settings</GameButton>
                <GameButton variant="danger" icon={<Home size={15} />} onClick={() => setConfirm('quit')}>Akhiri & ke Hangar</GameButton>
              </div>
              {/* layar sempit: kontrak sebagai lipatan ringkas (di layar lebar berada di blok samping) */}
              <div className="mt-4 border-t border-hairline lg:hidden">
                <button type="button" onClick={() => { game.audio.playUiClick(); setShowContracts((v) => !v); }} aria-expanded={showContracts}
                  className="flex h-11 w-full cursor-pointer items-center justify-between font-ui text-[13px] font-medium text-fg-2 hover:text-fg">
                  <span>Kontrak aktif ({save.contracts.length})</span><span className="font-display text-[14px]">{showContracts ? '−' : '+'}</span>
                </button>
                {showContracts && <ContractsPanel className="pb-1" />}
              </div>
              <p className="mt-4 text-center font-ui text-[12px] text-fg-3">P atau Esc untuk lanjut</p>
            </div>
          )}
        </div>
        {/* kontrak: blok samping tenang di layar lebar — tidak memadati kolom aksi utama */}
        {!confirm && !settings && (
          <div className="panel animate-rise hidden w-full max-w-[320px] p-5 lg:block">
            <ContractsPanel />
            <p className="mt-3 text-[12px] text-fg-3">Progres kontrak dihitung saat misi berakhir; hadiahnya diklaim lewat tombol [Klaim].</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value, coin = false }: { label: string; value: string; coin?: boolean }) {
  return (
    <div>
      <div className="hud-label">{label}</div>
      <div className={`mt-1 font-mono text-[18px] font-medium ${coin ? 'text-coin' : 'text-fg'}`}>{value}</div>
    </div>
  );
}

// ── Revive offer ───────────────────────────────────────────────────────────
export function ReviveOffer({
  seconds,
  busy = false,
  error = null,
  onRevive,
  onEnd,
}: {
  seconds: number;
  busy?: boolean;
  error?: string | null;
  onRevive: () => void;
  onEnd: () => void;
}) {
  const [t, setT] = useState(seconds);
  const leftRef = useRef(seconds);
  useEffect(() => {
    leftRef.current = seconds;
    setT(seconds);
  }, [seconds]);
  useEffect(() => {
    if (busy) return;
    let last = performance.now();
    let raf = 0;
    const tick = (): void => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      const left = Math.max(0, leftRef.current - dt);
      leftRef.current = left;
      setT(left);
      if (left > 0) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [busy]);
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-backdrop p-4">
      <div className="panel animate-rise w-full max-w-[420px] p-6">
        <h2 className="font-display text-[28px] font-bold leading-none tracking-[0.04em] text-fg">Lanjutkan misi?</h2>
        <p className="mt-3 text-[14px] text-fg-2"><span className="font-mono text-coin">250 koin</span> · Pulih 50% HP + shockwave</p>
        {error && (
          <p className="mt-3 rounded-chip border border-danger/55 bg-danger/10 px-3 py-2 text-[12.5px] text-danger">
            {error}
          </p>
        )}
        <div className="mt-5 h-[3px] w-full rounded-[1px] bg-fg-3/25">
          <div className="h-full rounded-[1px] bg-accent" style={{ width: `${Math.max(0, Math.min(100, (t / seconds) * 100))}%` }} />
        </div>
        <div className="mt-1.5 flex items-center justify-between font-mono text-[12px] text-fg-3">
          <span>Sisa waktu</span><span className="text-fg">{Math.ceil(t)}s</span>
        </div>
        <div className="mt-5 flex gap-2">
          <GameButton variant="cta" size="lg" className="flex-1" disabled={busy} onClick={onRevive}>
            {busy ? 'Memproses...' : 'Revive'}
          </GameButton>
          <GameButton variant="outline" size="lg" className="flex-1" disabled={busy} onClick={onEnd}>
            Akhiri Misi
          </GameButton>
        </div>
      </div>
    </div>
  );
}

// ── Debrief / Ringkasan Progres ─────────────────────────────────────────────
function useCountUp(target: number, duration = 1400): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const d = reduce ? 0 : duration;
    if (d <= 0) { setV(target); return; }
    let raf = 0;
    const start = performance.now();
    const tick = (): void => {
      const t = Math.min(1, (performance.now() - start) / d);
      const e = 1 - Math.pow(1 - t, 3);
      setV(target * e);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return v;
}

/** salin teks ke clipboard dengan fallback untuk konteks non-aman; true bila berhasil */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through to the legacy path */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function Debrief({ run, meta, restarting = false, onRetry, onHangar }: {
  run: RunStats; meta: DebriefMeta; restarting?: boolean; onRetry: () => void; /** `focus` = kapal yang dituju tombol “Ke Hangar →” (pesawat berikutnya yang belum terbuka) */
  onHangar: (focus?: ShipId) => void;
}) {
  const score = useCountUp(run.score);
  const save = useSave();
  useEffect(() => {
    // Enter / Space = Main Lagi — kecuali fokus berada di tombol lain (agar tombol itu yang diaktifkan)
    const onKey = (e: KeyboardEvent): void => {
      if (restarting || (e.code !== 'Enter' && e.code !== 'Space')) return;
      if ((e.target as HTMLElement | null)?.closest?.('button, a, input, textarea, select')) return;
      e.preventDefault(); onRetry();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onRetry, restarting]);

  const ship = meta.nextShip;
  const [headline, squareColor] = meta.reason === 'death'
    ? (['Mission Failed', 'var(--sem-danger)'] as const)
    : meta.reason === 'aborted'
      ? (['Misi Dihentikan', 'var(--accent-primary)'] as const)
      : (['Misi Diulang', 'var(--accent-primary)'] as const);
  const shipDef = game.shipDef;
  const displayCoins = meta.verifying && !meta.flagged ? save.coins + run.coins.total : save.coins;
  const canUnlock = ship !== null && displayCoins >= ship.price;
  const unlockPct = ship ? clampPct(displayCoins / Math.max(1, ship.price)) : 100;

  // koin run ini. Hadiah kontrak / achievement tidak masuk di sini: keduanya dibayar hanya lewat tombol [Klaim]
  const breakdown: { label: string; value: number }[] = [
    { label: 'Meteor', value: run.coins.base },
    { label: 'Crystal', value: run.coins.crystal },
    { label: 'Bos', value: run.coins.boss },
    { label: 'Bonus', value: run.coins.bonus },
  ].filter((s) => s.value > 0);
  if (run.reviveSpent > 0) breakdown.push({ label: 'Revive', value: -run.reviveSpent });

  const copy = async (): Promise<void> => {
    const text = `NOVA VANGUARD — ${shipDef.code} ${shipDef.name}\nSkor ${fmt(run.score)} · Wave ${run.wave} · Sektor ${run.sector} · Combo ×${run.maxCombo}\nBertahan ${fmtTime(run.time)} · ${run.kills + run.enemies} target hancur · ${run.nearMisses} near miss`;
    const ok = await copyText(text);
    if (ok) pushToast('Skor disalin ke clipboard.', 'ok');
    else pushToast('Gagal menyalin — browser memblokir akses clipboard.', 'warn');
  };

  const statusLabel = meta.verifying
    ? 'Memverifikasi skor...'
    : meta.flagged
      ? 'Tidak terverifikasi'
      : 'Progres tersimpan';

  const metrics: { label: string; value: string; sub?: string; title?: string }[] = [
    { label: 'Wave', value: `W${run.wave}` },
    { label: 'Waktu', value: fmtTime(run.time) },
    { label: 'Hancur', value: `${run.kills + run.enemies}`, sub: run.bossKills > 0 ? `incl. ${run.bossKills} bos` : undefined, title: run.bossKills > 0 ? `${run.kills + run.enemies} target, termasuk ${run.bossKills} bos` : undefined },
    { label: 'Combo', value: `×${run.maxCombo}` },
    { label: 'Near Miss', value: `${run.nearMisses}` },
    { label: 'Buff', value: `${run.buffsPicked}` },
  ];

  // yang dibuka / diselesaikan run ini. Hadiahnya belum dibayar: tombol [Klaim] di tiap baris (atau "Diklaim"
  // bila sudah diklaim — mis. dari toast Hangar atau baris ini sendiri)
  const news: { kind: 'ach' | 'contract'; text: string; reward: number; id: string; claimed: boolean }[] = meta.flagged
    ? []
    : [
        ...meta.newAchievements.map((a) => ({ kind: 'ach' as const, text: a.name, reward: a.reward, id: a.id, claimed: !isClaimable(save, a.id) })),
        ...meta.finishedContracts.map((c) => ({ kind: 'contract' as const, text: c.title, reward: c.reward, id: c.uid, claimed: !save.contracts.some((x) => x.uid === c.uid) })),
      ];

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-backdrop p-3 sm:p-6">
      {/* top context bar tipis */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex h-14 items-center justify-between px-4 sm:px-6">
        <Brand subtitle="3D Endless Space Shooter · Ringkasan Progres" className="hidden sm:flex" />
        <Brand compact className="sm:hidden" />
        <div className="flex items-center gap-5">
          <span className="inline-flex items-center gap-2 font-mono text-[15px] text-coin" title={meta.verifying ? 'Estimasi saldo setelah verifikasi' : 'Saldo koin'}>
            <CoinIcon size={14} />{meta.verifying ? `~${fmt(displayCoins)}` : fmt(displayCoins)}
          </span>
          <span className="hidden items-center gap-2 font-mono text-[15px] text-fg sm:inline-flex"><Award size={15} className="text-coin" />{fmt(save.highScore)}</span>
        </div>
      </div>

      <div className="panel animate-rise scroll-thin relative mt-10 flex max-h-[calc(100dvh-4.5rem)] w-full max-w-[720px] flex-col overflow-y-auto">
        {/* 1. header 1 baris */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 pt-5 sm:px-7">
          <span className="h-2.5 w-2.5 shrink-0" style={{ background: squareColor }} />
          <h1 className="font-display text-[20px] font-bold uppercase tracking-[0.1em] text-fg">{headline}</h1>
          <span className="ml-auto inline-flex items-center gap-1.5 font-mono text-[12px] uppercase tracking-[0.08em] text-fg-2">
            {meta.verifying && <Loader2 size={12} className="animate-spin text-accent" />}
            {shipDef.code} {shipDef.name} · Sektor {run.sector} · {statusLabel}
          </span>
        </div>

        {meta.flagged && (
          <div className="mx-5 mt-4 flex items-center gap-2.5 rounded-chip border border-danger/55 bg-danger/10 px-4 py-2.5 text-[13px] text-fg sm:mx-7">
            <ShieldAlert size={16} className="shrink-0 text-danger" />
            <span>Skor tidak dapat diverifikasi oleh server. Hadiah koin dan peringkat leaderboard tidak diberikan untuk misi ini.</span>
          </div>
        )}

        {meta.verifyError && !meta.flagged && (
          <div className="mx-5 mt-4 rounded-chip border border-coin/55 bg-coin/10 px-4 py-2.5 text-[12.5px] text-coin sm:mx-7">
            {meta.verifyError}
          </div>
        )}

        {/* 2. skor hero */}
        <div className="flex flex-col items-center px-5 pb-6 pt-7 text-center">
          <div className="hud-label">Skor Akhir</div>
          <div className={`mt-2 font-mono text-[56px] font-medium leading-none tabular-nums sm:text-[68px] ${meta.isHighScore && !meta.flagged ? 'text-coin' : 'text-fg'}`}>{fmt(score)}</div>
          <div className="mt-3 flex min-h-[22px] flex-wrap items-center justify-center gap-2">
            {meta.verifying && (
              <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-accent/40 bg-accent/10 px-2.5 py-0.5 font-display text-[12px] font-semibold uppercase tracking-[0.14em] text-accent">
                <Loader2 size={12} className="animate-spin" />Memverifikasi skor...
              </span>
            )}
            {!meta.verifying && !meta.flagged && meta.isHighScore && (
              <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-coin/60 bg-coin/15 px-2.5 py-0.5 font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-coin">
                <Award size={12} />Rekor Baru
              </span>
            )}
            {!meta.verifying && !meta.flagged && meta.inTop10 && (
              <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-coin/60 bg-coin/15 px-2.5 py-0.5 font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-coin">
                <Trophy size={12} />Masuk Top 10
              </span>
            )}
            {!meta.verifying && !meta.flagged && meta.topRank && (
              <span className="rounded-[2px] border border-line-strong px-2.5 py-0.5 font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-fg">
                #{meta.topRank} Global
              </span>
            )}
            {!meta.flagged && meta.isNewBestSector && (
              <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-line-strong px-2.5 py-0.5 font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-perm">
                <Orbit size={12} />Sektor Terbaik
              </span>
            )}
            {!meta.isHighScore && meta.previousHigh > 0 && <span className="font-mono text-[12px] text-fg-3">Rekor {fmt(meta.previousHigh)}</span>}
          </div>
        </div>

        {/* 3. baris koin + breakdown inline */}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-y border-hairline px-5 py-4 sm:px-7">
          {meta.flagged ? (
            <span className="inline-flex items-center gap-2 font-display text-[20px] font-semibold uppercase tracking-[0.1em] text-fg-3">
              <CoinIcon size={16} />+0 Koin <span className="font-ui text-[12px] font-normal normal-case tracking-normal">(tidak dikreditkan)</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 font-display text-[20px] font-semibold uppercase tracking-[0.1em] text-coin"><CoinIcon size={16} />+{fmt(run.coins.total)} Koin</span>
          )}
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[13px] text-fg-2">
            {!meta.flagged && breakdown.map((s, i) => (
              <span key={s.label} className="inline-flex items-center gap-2">
                {i > 0 && <span className="text-fg-3">·</span>}
                <span className="font-ui text-fg-3">{s.label}</span> <span className={s.value < 0 ? 'text-danger' : 'text-fg'}>{s.value < 0 ? '−' : ''}{fmt(Math.abs(s.value))}</span>
              </span>
            ))}
            {!meta.flagged && breakdown.length > 0 && <span className="text-fg-3">→</span>}
            <span className="font-ui text-fg-3">Saldo</span>{' '}
            <span className="inline-flex items-center gap-1.5 text-coin">
              <CoinIcon size={11} />
              {meta.verifying ? `~${fmt(displayCoins)}` : fmt(displayCoins)}
              {meta.verifying && <Loader2 size={11} className="animate-spin text-accent" />}
            </span>
          </span>
        </div>

        {/* 4. strip 6 metrik — hanya hairline vertikal */}
        <div className="grid grid-cols-3 sm:grid-cols-6">
          {metrics.map((m, i) => (
            <div key={m.label} className={`border-hairline px-2 py-4 text-center ${i % 3 === 0 ? (i === 0 ? '' : 'sm:border-l') : 'border-l'} ${i >= 3 ? 'border-t sm:border-t-0' : ''}`} title={m.title}>
              <div className="hud-label">{m.label}</div>
              <div className="mt-1.5 font-mono text-[20px] font-medium leading-none text-fg">{m.value}</div>
              {m.sub && <div className="mt-1 text-[11px] text-fg-3">{m.sub}</div>}
            </div>
          ))}
        </div>

        {/* 5. progres unlock pesawat berikutnya */}
        <div className="border-t border-hairline px-5 py-4 sm:px-7">
          {ship ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <span className="font-ui text-[14px] font-medium text-fg"><span className="font-mono text-fg-2">{ship.code}</span> {ship.name}</span>
                <span className={`font-mono text-[13px] ${canUnlock ? 'text-perm' : 'text-fg-2'}`}>
                  {canUnlock ? <>Siap dibuka · {fmt(displayCoins)} / {fmt(ship.price)}</> : <>{fmt(displayCoins)} / {fmt(ship.price)} · kurang {fmt(ship.price - displayCoins)}</>}
                </span>
                <TextLink onClick={() => onHangar(ship.id)}>Ke Hangar →</TextLink>
              </div>
              <ProgressBar pct={unlockPct} color={canUnlock ? 'var(--sem-permanent)' : 'var(--accent-primary)'} className="mt-2.5" />
            </>
          ) : (
            <div className="flex items-center justify-between gap-4">
              <span className="font-ui text-[14px] text-fg">Semua 10 pesawat terbuka</span>
              <TextLink onClick={() => onHangar()}>Ke Hangar →</TextLink>
            </div>
          )}
        </div>

        {/* 6. achievement / kontrak yang terbuka run ini — hadiah diklaim di sini (default tersembunyi bila kosong) */}
        {news.length > 0 && (
          <div className="border-t border-hairline px-5 py-3 sm:px-7">
            {news.map((n) => (
              <div key={`${n.kind}-${n.id}`} className={`flex items-center gap-3 py-1.5 ${news.indexOf(n) > 0 ? 'border-t border-hairline' : ''}`}>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: n.kind === 'ach' ? 'var(--sem-coin)' : 'var(--sem-permanent)' }} />
                <span className="font-ui text-[12px] uppercase tracking-[0.12em] text-fg-3">{n.kind === 'ach' ? 'Achievement' : 'Kontrak'}</span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{n.text}</span>
                {n.claimed ? (
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[13px] text-fg-3"><Check size={14} className="text-perm" />+{fmt(n.reward)} diklaim</span>
                ) : n.kind === 'ach' ? (
                  <ClaimButton
                    reward={n.reward}
                    disabled={meta.verifying}
                    onClaim={async () => {
                      const res = await claimAchievementCloud(n.id);
                      return res.reward;
                    }}
                    className="shrink-0"
                  />
                ) : (
                  <ClaimButton
                    reward={n.reward}
                    disabled={meta.verifying}
                    onClaim={async () => {
                      const res = await claimContractCloud(n.id);
                      return res.reward;
                    }}
                    className="shrink-0"
                  />
                )}
              </div>
            ))}
          </div>
        )}

        {/* 7. footer aksi */}
        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-hairline px-4 py-4 sm:flex-nowrap sm:px-7">
          <GameButton variant="cta" size="lg" className="flex-1 px-4 sm:flex-none sm:px-6" disabled={restarting} icon={<RotateCcw size={16} className="hidden sm:inline" />} onClick={onRetry}>
            {restarting ? 'Memulai...' : 'Main Lagi'}
          </GameButton>
          <GameButton variant="outline" size="lg" className="flex-1 px-4 sm:flex-none sm:px-6" icon={<Home size={15} className="hidden sm:inline" />} onClick={() => onHangar()}>Ke Hangar</GameButton>
          <button type="button" onClick={() => void copy()} title="Salin skor"
            className="ml-auto inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[2px] px-2.5 font-ui text-[13px] font-medium text-fg-2 transition-colors duration-150 ease-telemetry hover:bg-elevated hover:text-fg active:bg-elevated"
          ><Copy size={14} />Salin</button>
        </div>
      </div>
    </div>
  );
}

function TextLink({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={() => { game.audio.playUiClick(); onClick(); }}
      className="inline-flex h-9 cursor-pointer items-center rounded-[2px] px-2 font-ui text-[13px] font-medium text-accent transition-colors duration-150 ease-telemetry hover:bg-elevated hover:text-accent-hover"
    >{children}</button>
  );
}
