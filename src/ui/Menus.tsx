import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle, Bomb, Check, ChevronLeft, ChevronRight, Circle, Crown, Flame, Hand, Lock, Orbit, Radar, Satellite, ScanLine, Shield, Sparkles, Target,
  Trophy, Volume2, VolumeX, X, Zap,
} from 'lucide-react';
import { BUFFS } from '../data/buffs';
import { getObstacleDef, HAZARDS } from '../data/obstacles';
import { BOSS_DEFS, bossKey, romanTier, WEAK_PER_TIER, attacksForTier, coinsFor, maxTierOf, nodeHpFor, overdriveTimerFor, scoreFor, tierRangeLabel, weakPointProgression } from '../data/bosses';
import { bossTierKnown, bossTiersKnown, codexKnown, codexProgress } from '../data/codex';
import { getSector } from '../data/sectors';
import { ACHIEVEMENTS, achievementPct, type AchievementDefWithCheck, type AchievementProgress } from '../data/achievements';
import { isClaimable, usePlayerDoc, useSave, updateSettings, SCAN_REWARD } from '../game/Save';
import { claimAchievement as claimAchievementCloud, resetCodex } from '../lib/api';
import { showFirebaseErrorToast } from '../lib/errors';
import { game, pushToast } from '../game/instance';
import { BUFF_KEYS, codexSubjectOf } from '../game/CodexGallery';
import type { AchievementCategory, BuffCategory, GameSettings, Quality, TopRun } from '../types';
import { CoinIcon, fmt, fmtDate, fmtTime, GameButton, IconButton, KeyCap, Modal, ModalHeader, ProgressBar, Segmented, Slider, Tabs, Toggle } from './primitives';
import { ACH_CAT, ACH_ICON, BuffGlyph, CAT_LABEL } from './icons';
import { CodexThumb } from './CodexThumb';
import { CodexModel } from './CodexModel';
import { ClaimButton } from './Contracts';
import { DeleteAccountModal, isAccountActionBlocked, warnAccountActionBlocked } from './AccountModals';

// ── Pengaturan ──────────────────────────────────────────────────────────────
function Row({ label, hint, children, compact }: { label: string; hint?: ReactNode; children: ReactNode; compact: boolean }) {
  return (
    <div className={compact
      ? 'flex flex-col gap-2 border-b border-hairline py-3 last:border-0'
      : 'flex flex-col gap-2 border-b border-hairline py-3 last:border-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6'}>
      <div className="min-w-0">
        <div className="font-ui text-[14px] font-medium text-fg">{label}</div>
        {hint && <div className="mt-0.5 text-[12px] leading-snug text-fg-3">{hint}</div>}
      </div>
      <div className={`shrink-0 ${compact ? 'w-full' : 'w-full sm:w-[232px]'}`}>{children}</div>
    </div>
  );
}

function Section({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <h3 className="section-label mb-1">{title}</h3>
      {children}
    </section>
  );
}

/** Dua aksi destruktif SELALU pada baris terpisah (bukan dua tombol yang menempel), masing-masing dengan konfirmasi kedua. */
export function DestructiveRow({ title, desc, confirmLabel, tone, confirming, disabled = false, onAsk, onCancel, onConfirm }: {
  title: string; desc: string; confirmLabel: string; tone: 'coin' | 'danger';
  confirming: boolean; disabled?: boolean; onAsk: () => void; onCancel: () => void; onConfirm: () => void;
}) {
  const toneCls = tone === 'coin' ? 'text-coin border-coin/50 hover:bg-coin/10 hover:text-coin' : 'text-danger border-danger/60 hover:bg-danger/10 hover:text-danger';
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <div className="font-ui text-[14px] font-medium text-fg">{title}</div>
        <div className="mt-0.5 text-[12px] leading-snug text-fg-3">{desc}</div>
      </div>
      {confirming ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="font-ui text-[12px] text-fg-2">Yakin?</span>
          <GameButton variant="outline" size="sm" disabled={disabled} className={toneCls} onClick={onConfirm}>{confirmLabel}</GameButton>
          <GameButton variant="quiet" size="sm" disabled={disabled} upper={false} onClick={onCancel}>Batal</GameButton>
        </div>
      ) : (
        <GameButton variant="outline" size="sm" disabled={disabled} className={`shrink-0 self-start sm:self-auto ${toneCls}`} onClick={onAsk}>
          {tone === 'coin' ? 'Reset' : 'Hapus'}
        </GameButton>
      )}
    </div>
  );
}

export function SettingsPanel({ compact = false, onAccountDeleted, onDeleteModalChange }: {
  compact?: boolean;
  onAccountDeleted?: () => void;
  onDeleteModalChange?: (open: boolean) => void;
}) {
  const save = useSave();
  const playerDoc = usePlayerDoc();
  const s = save.settings;
  const [confirmScanReset, setConfirmScanReset] = useState(false);
  const [busyCodex, setBusyCodex] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const setDeleteModalOpen = (next: boolean): void => {
    setDeleteOpen(next);
    onDeleteModalChange?.(next);
  };
  useEffect(() => () => { onDeleteModalChange?.(false); }, [onDeleteModalChange]);
  const set = (patch: Partial<GameSettings>): void => updateSettings(patch);
  return (
    <div className={compact ? '' : 'space-y-7'}>
      <Section title="Audio">
        <Row label="Mute" hint="Matikan seluruh suara" compact={compact}>
          <div className="flex items-center justify-between gap-3 sm:justify-end">
            {s.muted ? <VolumeX size={16} className="text-danger" /> : <Volume2 size={16} className="text-accent" />}
            <Toggle checked={s.muted} onChange={(v) => set({ muted: v })} label="Mute" />
          </div>
        </Row>
        <Row label="Volume" hint={<span className="font-mono">{Math.round(s.volume * 100)}%</span>} compact={compact}>
          <Slider value={s.volume} min={0} max={1} step={0.05} onChange={(v) => set({ volume: v })} label="Volume" />
        </Row>
      </Section>

      <Section title="Visual & Efek">
        <Row label="Kualitas Grafis" hint="Rendah = tanpa bloom, DPR 1 (untuk perangkat lemah)" compact={compact}>
          <div className={compact ? '' : 'flex justify-end'}>
            <Segmented value={s.quality} onChange={(q: Quality) => set({ quality: q })} options={[{ value: 'low', label: 'Rendah' }, { value: 'medium', label: 'Sedang' }, { value: 'high', label: 'Tinggi' }]} />
          </div>
        </Row>
        <Row label="Intensitas Efek / Bloom" hint="Normal = cahaya penuh · Lembut = lebih redup · Mati = tanpa bloom & partikel minim" compact={compact}>
          <div className={compact ? '' : 'flex justify-end'}>
            <Segmented value={s.effects} onChange={(v) => set({ effects: v })} options={[{ value: 'normal', label: 'Normal' }, { value: 'soft', label: 'Lembut' }, { value: 'off', label: 'Mati' }]} />
          </div>
        </Row>
        <Row label="Intensitas Camera Shake" hint={<span className="font-mono">{Math.round(s.shake * 100)}%</span>} compact={compact}>
          <Slider value={s.shake} min={0} max={1} step={0.1} onChange={(v) => set({ shake: v })} label="Intensitas Camera Shake" />
        </Row>
      </Section>

      <Section title="Gameplay & Kontrol">
        <Row label="Tampilkan Crosshair" hint="Reticle senjata mengikuti jalur peluru pesawat; amber = target sejajar di jalur tembak" compact={compact}>
          <div className="flex justify-end"><Toggle checked={s.crosshair} onChange={(v) => set({ crosshair: v })} label="Tampilkan Crosshair" /></div>
        </Row>
        <Row label="Tactical Scan Rintangan Baru" hint="Slow-mo singkat + info saat rintangan atau bos baru muncul pertama kali" compact={compact}>
          <div className="flex justify-end"><Toggle checked={s.tacticalScan} onChange={(v) => set({ tacticalScan: v })} label="Tactical Scan" /></div>
        </Row>
        <Row label="Auto-Fire" hint="Menembak terus-menerus tanpa tombol" compact={compact}>
          <div className="flex justify-end"><Toggle checked={s.autoFire} onChange={(v) => set({ autoFire: v })} label="Auto-Fire" /></div>
        </Row>
        <Row label="Sensitivitas Kontrol" hint={<span className="font-mono">{s.sensitivity.toFixed(1)}×</span>} compact={compact}>
          <Slider value={s.sensitivity} min={0.5} max={2} step={0.1} onChange={(v) => set({ sensitivity: v })} label="Sensitivitas Kontrol" />
        </Row>
      </Section>

      {/* Data Save: terpisah tegas di paling bawah */}
      <Section title="Data Save" className="border-t border-line-strong pt-6">
        <p className="mb-4 flex items-start gap-2 text-[12px] leading-snug text-fg-2">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-coin" />
          Tindakan di seksi ini mengubah data akun di server secara permanen. Preferensi audio & grafis tetap tersimpan.
        </p>
        <div className="border-b border-hairline pb-5">
          <DestructiveRow
            title="Reset Data Scan / Codex"
            desc="Hanya mengulang pengenalan rintangan & Codex; koin, kapal, dan skor tetap aman."
            confirmLabel={busyCodex ? 'Mereset...' : 'Ya, reset'} tone="coin" confirming={confirmScanReset}
            disabled={busyCodex || deleteOpen}
            onAsk={() => { game.audio.playUiClick(); setConfirmScanReset(true); }} onCancel={() => setConfirmScanReset(false)}
            onConfirm={() => {
              if (busyCodex || deleteOpen) return;
              setBusyCodex(true);
              void resetCodex()
                .then(() => {
                  game.resetIntroCooldown();
                  setConfirmScanReset(false);
                  pushToast('Data scan / Codex direset di server.', 'ok');
                })
                .catch((err) => showFirebaseErrorToast(err, 'Gagal Reset Codex'))
                .finally(() => setBusyCodex(false));
            }}
          />
        </div>
        <div className="pt-5">
          {compact ? (
            <div className="flex flex-col gap-1">
              <div className="font-ui text-[14px] font-medium text-fg-2">Hapus Akun Permanen</div>
              <div className="text-[12px] leading-snug text-fg-3">
                Kelola keluar, ganti akun, dan hapus akun permanen hanya tersedia di Hangar.
              </div>
            </div>
          ) : (
            <DestructiveRow
              title="Hapus Akun Permanen"
              desc="Menghapus profil pilot, callsign, peringkat Leaderboard, dan seluruh progres cloud."
              confirmLabel="Hapus" tone="danger" confirming={false}
              disabled={busyCodex || deleteOpen || !playerDoc}
              onAsk={() => {
                if (isAccountActionBlocked()) {
                  warnAccountActionBlocked();
                  return;
                }
                game.audio.playUiClick();
                setDeleteModalOpen(true);
              }}
              onCancel={() => {}}
              onConfirm={() => {}}
            />
          )}
        </div>
      </Section>

      {!compact && playerDoc && (
        <DeleteAccountModal
          open={deleteOpen}
          accountType={playerDoc.accountType}
          callsign={playerDoc.displayName}
          onClose={() => setDeleteModalOpen(false)}
          onDeleted={onAccountDeleted}
        />
      )}
    </div>
  );
}

export function SettingsModal({ open, onClose, onAccountDeleted }: { open: boolean; onClose: () => void; onAccountDeleted?: () => void }) {
  const [childOpen, setChildOpen] = useState(false);
  const safeClose = (): void => { if (!childOpen) onClose(); };
  return (
    <Modal open={open} onClose={safeClose} labelledBy="settings-title" width="max-w-xl">
      <ModalHeader id="settings-title" title="Pengaturan" onClose={safeClose} />
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-5">
        <SettingsPanel onAccountDeleted={onAccountDeleted} onDeleteModalChange={setChildOpen} />
      </div>
    </Modal>
  );
}

// ── Achievement ─────────────────────────────────────────────────────────────
type AchFilter = 'all' | 'done' | 'locked';

export function AchievementsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const save = useSave();
  const owned = save.achievements;
  const [filter, setFilter] = useState<AchFilter>('all');
  const [cat, setCat] = useState<'all' | AchievementCategory>('all');
  useEffect(() => { if (open) { setFilter('all'); setCat('all'); } }, [open]);
  const list = ACHIEVEMENTS.filter((a) => (cat === 'all' || a.category === cat) && (filter === 'all' || (filter === 'done') === owned.includes(a.id)));
  const earned = owned.filter((id) => !isClaimable(save, id)).reduce((sum, id) => sum + (ACHIEVEMENTS.find((a) => a.id === id)?.reward ?? 0), 0);
  return (
    <Modal open={open} onClose={onClose} labelledBy="ach-title" width="max-w-3xl">
      <ModalHeader
        id="ach-title" title="Achievement" onClose={onClose}
        count={
          <span className="ml-auto inline-flex items-center gap-3 whitespace-nowrap font-mono text-[13px] text-fg-2">
            <span><span className="sm:hidden">{owned.length} / {ACHIEVEMENTS.length}</span><span className="hidden sm:inline">{owned.length} / {ACHIEVEMENTS.length} Terbuka</span></span>
            <span className="inline-flex items-center gap-1.5 text-coin" title="Total koin achievement yang sudah diklaim"><CoinIcon size={12} />{fmt(earned)}</span>
          </span>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-hairline px-5">
        <Tabs<AchFilter> size="sm" value={filter} onChange={setFilter} items={[{ value: 'all', label: 'Semua' }, { value: 'done', label: 'Terbuka' }, { value: 'locked', label: 'Terkunci' }]} />
        <div className="flex flex-wrap gap-1.5 pb-2">
          {([['all', 'Semua'], ...Object.entries(ACH_CAT).map(([id, v]) => [id, v.label] as [string, string])] as [string, string][]).map(([id, label]) => {
            const on = cat === id;
            return (
              <button key={id} type="button" onClick={() => { game.audio.playUiClick(); setCat(id as 'all' | AchievementCategory); }}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[2px] border px-2.5 font-ui text-[12px] transition-colors duration-150 ease-telemetry ${on ? 'border-line-strong bg-elevated text-fg' : 'border-hairline text-fg-2 hover:text-fg'}`}>
                {id !== 'all' && <span className="h-1.5 w-1.5 rounded-full" style={{ background: ACH_CAT[id].color }} />}{label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5">
        {list.length === 0 ? (
          <p className="py-10 text-center text-[13px] text-fg-3">Tidak ada achievement pada filter ini.</p>
        ) : list.map((a) => <AchievementRow key={a.id} a={a} done={owned.includes(a.id)} claimed={owned.includes(a.id) && !isClaimable(save, a.id)} />)}
      </div>
    </Modal>
  );
}

/** satu nilai progres achievement menurut formatnya: hitungan · waktu m:ss · ×combo · S sektor · MK tier */
function achVal(n: number, f: AchievementProgress['fmt']): string {
  return f === 'time' ? fmtTime(n) : f === 'combo' ? `×${n}` : f === 'sector' ? `S${n}` : f === 'tier' ? (n > 0 ? romanTier(n) : '—') : fmt(n);
}

/** done = syarat terpenuhi · claimed = hadiahnya sudah dibayar lewat [Klaim]. Terbuka tapi belum diklaim → tombol [Klaim].
 *  Setiap baris diakhiri bar progres selebar baris penuh (sampai pojok kanan, seperti tab Kontrak) + `kini / target · cakupan`;
 *  yang sudah terbuka menampilkan bar penuh emerald seperti kontrak yang targetnya tercapai. */
function AchievementRow({ a, done, claimed }: { a: AchievementDefWithCheck; done: boolean; claimed: boolean }) {
  const save = useSave();
  const Icon = ACH_ICON[a.icon] ?? Trophy;
  const prog = a.progress(save);
  const pct = done ? 100 : achievementPct(prog);
  return (
    <div className="border-b border-hairline py-3 last:border-0">
      <div className="flex items-center gap-4">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[2px] ${done ? 'bg-elevated' : 'border border-hairline text-fg-3'}`} style={done ? { color: ACH_CAT[a.category].color } : undefined}>
          {done ? <Icon size={18} /> : <Lock size={14} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className={`font-ui text-[14px] font-medium ${done ? 'text-fg' : 'text-fg-2'}`}>{a.name}</span>
            {claimed && <span className="inline-flex items-center gap-1 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-perm"><Check size={12} />Diklaim</span>}
          </div>
          <div className="text-[12px] leading-snug text-fg-3">{a.desc}</div>
        </div>
        {done && !claimed ? (
          <ClaimButton
            reward={a.reward}
            onClaim={async () => {
              const res = await claimAchievementCloud(a.id);
              return res.reward;
            }}
            className="shrink-0"
          />
        ) : (
          <span className={`inline-flex shrink-0 items-center gap-1.5 font-mono text-[13px] ${claimed ? 'text-fg-3' : 'text-coin'}`} title={claimed ? 'Sudah diklaim' : undefined}><CoinIcon size={11} />+{fmt(a.reward)}</span>
        )}
      </div>
      <div className="mt-2.5 flex items-center gap-3">
        <ProgressBar pct={pct} color={done ? 'var(--sem-permanent)' : undefined} className="flex-1" />
        <span className={`shrink-0 whitespace-nowrap font-mono text-[12px] ${done ? 'text-perm' : 'text-fg-2'}`}>
          <span className={done ? 'text-perm' : 'text-fg'}>{achVal(prog.cur, prog.fmt)}</span> / {achVal(prog.target, prog.fmt)}
          <span className="ml-1.5 font-ui text-[11px] text-fg-3">· {prog.scope}</span>
        </span>
      </div>
    </div>
  );
}

// ── Katalog: BUFF | RINTANGAN | KONTROL + Inspektor Model 3D ────────────────
type CodexTab = 'buff' | 'hazard' | 'control';
type CodexDetailState = { key: string; list: string[] };
const HAZARD_KEYS: string[] = [...HAZARDS.map((h) => h.kind), ...BOSS_DEFS.map((b) => bossKey(b.id))];

export function CodexModal({ open, onClose, initialTab = 'buff' }: { open: boolean; onClose: () => void; initialTab?: CodexTab }) {
  const save = useSave();
  const [tab, setTab] = useState<CodexTab>(initialTab);
  const [detail, setDetail] = useState<CodexDetailState | null>(null);
  useEffect(() => { if (open) { setDetail(null); setTab(initialTab); } }, [open, initialTab]); // every visit starts at the list
  const openDetail = (key: string, list: string[]): void => setDetail({ key, list });
  // X / backdrop / Escape step back: from a detail page to the catalog list, from the list to the Hangar
  const close = (): void => { if (detail) setDetail(null); else onClose(); };
  const { found, total } = codexProgress(save.scannedObstacles, save.stats.bossVariantKills);
  const count = tab === 'buff' ? `${BUFFS.length} Buff` : tab === 'hazard' ? `${found} / ${total} Ditemukan` : 'Desktop · Sentuh';
  return (
    <Modal open={open} onClose={close} width={detail ? 'max-w-5xl' : 'max-w-4xl'} className={detail ? 'h-[calc(100dvh-16px)] sm:h-[min(92vh,720px)]' : ''}>
      <div className="flex h-14 shrink-0 items-center gap-4 border-b border-hairline pl-5 pr-3">
        <Tabs<CodexTab> value={tab} onChange={(t) => { setTab(t); setDetail(null); }} items={[{ value: 'buff', label: 'Buff' }, { value: 'hazard', label: 'Rintangan' }, { value: 'control', label: 'Kontrol' }]} />
        <span className="ml-auto hidden whitespace-nowrap font-mono text-[13px] text-fg-2 sm:inline">{count}</span>
        <IconButton label="Tutup" size={32} onClick={close}><X size={16} /></IconButton>
      </div>
      {detail ? (
        <CodexDetail id={detail.key} list={detail.list} onBack={() => setDetail(null)} onNavigate={(key) => setDetail({ key, list: detail.list })} />
      ) : tab === 'buff' ? (
        <BuffList onOpen={openDetail} />
      ) : tab === 'hazard' ? (
        <HazardList onOpen={openDetail} />
      ) : (
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-4"><ControlsTab /></div>
      )}
    </Modal>
  );
}

/** daftar buff: sub-filter tipis + baris hairline. Semua entri membuka Inspektor 3D (buff tidak pernah terkunci). */
function BuffList({ onOpen }: { onOpen: (key: string, list: string[]) => void }) {
  const [filter, setFilter] = useState<'all' | BuffCategory>('all');
  const list = BUFFS.filter((b) => filter === 'all' || b.category === filter);
  const tag = (b: (typeof BUFFS)[number]): string => b.category === 'permanent' ? `Maks ×${b.maxStack}` : b.duration ? `${b.duration}s` : CAT_LABEL[b.category];
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
      <div className="px-5 pt-2">
        <Tabs<'all' | BuffCategory> size="sm" value={filter} onChange={setFilter} items={[{ value: 'all', label: 'Semua' }, { value: 'permanent', label: 'Permanen' }, { value: 'temporary', label: 'Sementara' }, { value: 'situational', label: 'Situasional' }]} />
      </div>
      <div className="px-5 pb-3">
        {list.map((b) => (
          <button
            key={b.id} type="button"
            onClick={() => { game.audio.playUiClick(); onOpen(`buff:${b.id}`, BUFF_KEYS); }}
            className="group -mx-2 flex w-[calc(100%+16px)] cursor-pointer items-center gap-4 border-b border-hairline px-2 py-3 text-left transition-colors duration-150 ease-telemetry last:border-0 hover:bg-elevated/70"
          >
            <span className="relative shrink-0">
              <CodexThumb id={`buff:${b.id}`} size={48} className="rounded-[2px] border border-hairline bg-elevated" fallback={<span className="flex h-full w-full items-center justify-center"><BuffGlyph id={b.id} size={28} /></span>} />
              {/* bentuk + ikon + warna kategori (ramah buta warna) menempel di sudut foto */}
              <span className="absolute -bottom-1.5 -right-1.5 rounded-[2px] bg-surface leading-none"><BuffGlyph id={b.id} size={16} className="border-0 bg-transparent" /></span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-ui text-[14px] font-medium text-fg">{b.name}</span>
                <span className="font-mono text-[11px] text-fg-3">{tag(b)}</span>
              </span>
              <span className="block truncate text-[12.5px] text-fg-2">{b.desc}</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-fg-3 transition-colors group-hover:text-fg" />
          </button>
        ))}
      </div>
    </div>
  );
}

const HAZARD_ICON: Record<string, typeof Zap> = {
  rockL: Orbit, rockM: Circle, rockS: Sparkles, crystal: Sparkles, magma: Flame, iron: Shield, mine: Bomb,
  satellite: Satellite, gate: ScanLine, comet: Zap, drone: Radar, anomaly: Orbit,
};

/** Codex rintangan progresif: 12 rintangan + 4 bos. Ditemukan → nama + 1 baris deskripsi + Skor · Koin;
 *  belum ditemukan → siluet hologram redup + gembok + `???` + petunjuk. Kiat Tactical Scan hanya di Inspektor. */
export function HazardList({ onOpen }: { onOpen: (key: string, list: string[]) => void }) {
  const save = useSave();
  const knownOf = (key: string): boolean => codexKnown(save.scannedObstacles, save.stats.bossVariantKills, key);
  const entries = [
    ...HAZARDS.map((o) => ({ key: o.kind, name: o.name, desc: o.desc, danger: o.danger, score: o.score, coins: o.coins, hint: o.hint ?? 'Belum terdeteksi.', boss: false })),
    // a boss row shows what its top tier (MK-VI) is worth
    ...BOSS_DEFS.map((b, v) => ({ key: bossKey(b.id), name: b.name, desc: b.desc, danger: 3 as const, score: scoreFor(v, maxTierOf(v)), coins: coinsFor(v, maxTierOf(v))[1], hint: b.hint, boss: true })),
  ];
  const Fallback = ({ e, known }: { e: (typeof entries)[number]; known: boolean }) => {
    const Icon = e.boss ? Crown : (HAZARD_ICON[e.key] ?? Target);
    return <span className={`flex h-full w-full items-center justify-center bg-elevated ${known ? 'text-fg-2' : 'text-fg-3 opacity-60'}`}><Icon size={18} /></span>;
  };
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 pb-3 pt-2">
      {entries.map((e) => {
        const known = knownOf(e.key);
        return (
          <button
            key={e.key} type="button"
            onClick={() => { game.audio.playUiClick(); onOpen(e.key, HAZARD_KEYS); }}
            className={`group -mx-2 flex w-[calc(100%+16px)] cursor-pointer items-center gap-4 border-b border-hairline px-2 py-3 text-left transition-colors duration-150 ease-telemetry last:border-0 hover:bg-elevated/70 ${known ? '' : 'text-fg-3'}`}
          >
            <span className="relative shrink-0">
              <CodexThumb id={e.key} holo={!known} size={40} className="rounded-[2px] border border-hairline" fallback={<Fallback e={e} known={known} />} />
              {!known && <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-[2px] bg-surface text-fg-2"><Lock size={10} /></span>}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className={`font-ui text-[14px] font-medium ${known ? 'text-fg' : 'text-fg-3'}`}>{known ? e.name : '???'}</span>
                {known && <span className="font-mono text-[11px] text-fg-3">{e.score.toLocaleString('id-ID')} skor · {e.coins} koin{e.boss ? ' (maks)' : ''}</span>}
              </span>
              <span className={`block truncate text-[12.5px] ${known ? 'text-fg-2' : 'italic text-fg-3'}`}>{known ? e.desc : e.hint}</span>
            </span>
            {known ? (
              <span className="flex shrink-0 gap-[3px]" title={`Bahaya ${['', 'rendah', 'sedang', 'tinggi'][e.danger]}`}>
                {[1, 2, 3].map((i) => <span key={i} className="h-[6px] w-[6px] rounded-[1px]" style={{ background: i <= e.danger ? 'var(--sem-danger)' : 'var(--border-strong)' }} />)}
              </span>
            ) : (
              <span className="shrink-0 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">Terkunci</span>
            )}
            <ChevronRight size={16} className="shrink-0 text-fg-3 transition-colors group-hover:text-fg" />
          </button>
        );
      })}
      <p className="mt-3 flex items-start gap-2 text-[12px] leading-snug text-fg-3">
        <Radar size={13} className="mt-0.5 shrink-0 text-accent" />
        Temui rintangan di misi untuk membukanya (Data Scan +{SCAN_REWARD} koin per temuan baru). Kartu bos terbuka setelah variannya dikalahkan.
      </p>
    </div>
  );
}

export function ControlsTab() {
  const desktop: [string, ReactNode, string][] = [
    ['Gerak', <span className="flex flex-wrap gap-1"><KeyCap>W</KeyCap><KeyCap>A</KeyCap><KeyCap>S</KeyCap><KeyCap>D</KeyCap><span className="mx-0.5 self-center text-fg-3">/</span><KeyCap>↑</KeyCap><KeyCap>←</KeyCap><KeyCap>↓</KeyCap><KeyCap>→</KeyCap></span>, 'Geser pesawat'],
    ['Tembak', <span className="flex gap-1"><KeyCap>Space</KeyCap><span className="mx-0.5 self-center text-fg-3">/</span><KeyCap>Klik kiri</KeyCap></span>, 'Auto-Fire aktif secara default'],
    ['Skill Aktif', <span className="flex gap-1"><KeyCap>E</KeyCap><KeyCap>Q</KeyCap><span className="mx-0.5 self-center text-fg-3">/</span><KeyCap>Klik kanan</KeyCap></span>, 'Skill khas pesawat'],
    ['Dash', <KeyCap>Shift</KeyCap>, 'Micro-dodge + kebal singkat'],
    ['Pause', <span className="flex gap-1"><KeyCap>P</KeyCap><KeyCap>Esc</KeyCap></span>, 'Jeda misi'],
    ['Lewati Scan', <span className="flex gap-1"><KeyCap>Space</KeyCap><KeyCap>Enter</KeyCap></span>, 'Tutup Tactical Scan'],
  ];
  const touch: [string, ReactNode, string][] = [
    ['Gerak', <Cap>Joystick kiri</Cap>, 'Drag jempol di kiri layar'],
    ['Skill Aktif', <Cap>SKILL</Cap>, 'Tombol bulat kanan bawah'],
    ['Dash', <Cap>DASH</Cap>, 'Tombol bulat kanan bawah'],
    ['Pause', <Cap>Pause</Cap>, 'Di bawah bar Hull'],
    ['Hangar', <Cap>Drag · Scroll</Cap>, 'Putar pesawat 360° dan zoom'],
    ['Inspektor 3D', <Cap>Drag · Cubit</Cap>, 'Putar model Katalog dan zoom'],
  ];
  const Col = ({ title, rows }: { title: string; rows: [string, ReactNode, string][] }) => (
    <div>
      <h3 className="section-label mb-1">{title}</h3>
      {rows.map(([k, v, d]) => (
        <div key={k} className="flex items-center gap-4 border-b border-hairline py-3 last:border-0">
          <span className="w-[84px] shrink-0 text-[13px] text-fg-2">{k}</span>
          <span className="flex min-w-[150px] flex-wrap items-center gap-1">{v}</span>
          <span className="min-w-0 flex-1 text-[12px] leading-snug text-fg-3">{d}</span>
        </div>
      ))}
    </div>
  );
  return (
    <div className="grid gap-8 md:grid-cols-2 md:gap-10">
      <Col title="Desktop" rows={desktop} />
      <Col title="Sentuh / Hangar" rows={touch} />
    </div>
  );
}
function Cap({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-6 items-center rounded-[2px] border border-hairline bg-elevated px-2 font-ui text-[12px] text-fg-2">{children}</span>;
}

// ── Inspektor Model 3D ──────────────────────────────────────────────────────
const DANGER_LABEL = ['', 'Rendah', 'Sedang', 'Tinggi'];
const NAV = 'flex h-8 w-8 items-center justify-center';

/** baris kunci → nilai; `block` = nilai panjang (daftar) ditumpuk di bawah labelnya agar terbaca rapi */
function KV({ k, v, block = false }: { k: string; v: ReactNode; block?: boolean }) {
  return (
    <div className={`border-b border-hairline py-2.5 last:border-0 ${block ? 'flex flex-col gap-1' : 'flex items-center justify-between gap-4'}`}>
      <span className="text-[13px] text-fg-2">{k}</span>
      <span className={`font-mono text-[13px] text-fg ${block ? 'text-left leading-relaxed' : 'text-right'}`}>{v}</span>
    </div>
  );
}

function Tag({ color, children }: { color: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 font-display text-[12px] font-semibold uppercase tracking-[0.16em]" style={{ color }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />{children}
    </div>
  );
}

/** Halaman detail: model 3D langsung (hologram bila belum ditemukan) di kiri, data lengkap di kanan. */
function CodexDetail({ id, list, onBack, onNavigate }: { id: string; list: string[]; onBack: () => void; onNavigate: (key: string) => void }) {
  const save = useSave();
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => { rootRef.current?.scrollTo({ top: 0 }); }, [id]); // a new entry starts at the top on phones
  // MK tier of a boss entry on show (model + numbers). Every entry opens at MK-I; non-bosses ignore it.
  const [tier, setTier] = useState(1);
  useEffect(() => { setTier(1); }, [id]);
  const subject = codexSubjectOf(id);
  const n = list.length;
  const idx = Math.max(0, list.indexOf(id));
  const prev = n > 1 ? list[(idx - 1 + n) % n] : null;
  const next = n > 1 ? list[(idx + 1) % n] : null;
  if (!subject || subject.type === 'ship') return null; // ship pictures only serve the Armada list, never the catalogue
  const isBuff = subject.type === 'buff';
  const known = isBuff || codexKnown(save.scannedObstacles, save.stats.bossVariantKills, id);
  // boss page: the MK on show (clamped to the variant's own range) and which of its tiers are open — a page whose
  // tier has not been beaten yet is shown as a hologram with a lock, exactly like a boss that was never beaten
  const shownTier = subject.type === 'boss' ? Math.max(1, Math.min(maxTierOf(subject.variant), tier)) : 1;
  const tiersOpen = subject.type === 'boss' ? bossTiersKnown(save.stats, subject.variant) : [];
  const pageOpen = known && (subject.type !== 'boss' || tiersOpen[shownTier - 1] === true);
  const nav = (k: string): void => { game.audio.playUiClick(); onNavigate(k); };

  let tag: ReactNode, color = 'var(--sem-danger)', title: ReactNode, desc: ReactNode, rows: ReactNode, note: ReactNode;
  if (isBuff) {
    const b = BUFFS.find((x) => x.id === subject.id) ?? BUFFS[0];
    color = b.category === 'permanent' ? 'var(--sem-permanent)' : b.category === 'temporary' ? 'var(--sem-temp)' : b.category === 'situational' ? 'var(--sem-situational)' : 'var(--text-secondary)';
    tag = CAT_LABEL[b.category];
    title = b.name;
    desc = b.desc;
    rows = (
      <>
        <KV k="Kategori" v={CAT_LABEL[b.category]} />
        <KV k="Tumpukan" v={b.maxStack ? `Maks ×${b.maxStack}` : '—'} />
        <KV k="Durasi" v={b.duration ? `${b.duration} detik` : b.category === 'permanent' ? 'Sisa run' : b.category === 'instant' ? 'Instan' : 'Selama kondisi'} />
        <KV k="Cara Aktif" v={b.weight === 0 ? 'Otomatis · HP kritis' : 'Pickup di lintasan'} />
      </>
    );
    note = (
      <p className="text-[12.5px] leading-relaxed text-fg-3">
        {b.category === 'permanent' ? 'Berlaku sepanjang run dan bisa menumpuk. Di batas maksimum, pickup berikutnya berubah menjadi bonus koin atau HP.'
          : b.category === 'temporary' ? 'Berlaku selama durasinya — perhatikan tile lingkaran dan hitungan detiknya di kanan bawah HUD.'
          : b.category === 'situational' ? 'Siaga sampai kondisinya terpenuhi, lalu aktif sekali dan hilang.'
          : 'Langsung dipakai saat diambil.'}
      </p>
    );
  } else if (subject.type === 'boss') {
    const b = BOSS_DEFS[subject.variant];
    const sector = b.sector;
    const max = maxTierOf(subject.variant);           // this boss's own top tier (MK-VI for every boss)
    const t = shownTier;                               // tier on show
    // every MK page opens on its own: a tier is readable only once THAT tier has been beaten
    const tierOpen = tiersOpen[t - 1] === true;
    const nodes = WEAK_PER_TIER(t);
    const coins = coinsFor(subject.variant, t);
    tag = <>Bos · Sektor {sector} · {getSector(sector - 1).name}</>;
    if (known && tierOpen) {
      title = (
        <span className="flex flex-wrap items-baseline gap-x-3">
          {b.name}
          <span className="font-mono text-[15px] font-normal tracking-normal text-accent">{romanTier(t)}</span>
        </span>
      );
      desc = <>{b.desc}<span className="mt-1 block text-[12.5px] text-fg-3">{b.archetype}</span></>;
      rows = (
        <>
          <KV k="Rentang Tier" v={`${tierRangeLabel(subject.variant)} · maks. ${romanTier(max)}`} />
          <KV k="Titik Lemah" block v={<>{nodes} bola · {weakPointProgression(subject.variant)}</>} />
          <KV k="HP per Bola" v={`${nodeHpFor(subject.variant, t)} · total ${nodeHpFor(subject.variant, t) * nodes}`} />
          <KV k="Pola Serangan" block v={attacksForTier(subject.variant, t).join(' · ')} />
          <KV k="Skor" v={`+${scoreFor(subject.variant, t).toLocaleString('id-ID')}`} />
          <KV k="Hadiah" v={<span className="inline-flex items-center gap-1.5 text-coin"><CoinIcon size={11} />{coins[0]} – {coins[1]}</span>} />
          <KV k="Overdrive" v={`${overdriveTimerFor(subject.variant, t).toFixed(1).replace('.', ',')} s setelah muncul`} />
        </>
      );
      note = (
        <>
          <div className="font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-accent">Kiat Tactical Scan</div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-fg">{b.tip}</p>
          <p className="mt-3 text-[12.5px] leading-relaxed text-fg-3">Titik lemahnya adalah bola-bola menyala: hanya bola yang bisa dilukai — bidik bola, bola itulah yang hancur; bodi bos menyerap peluru tanpa damage. Hancurkan semua bola untuk menaklukkannya. Di bawah 50% HP ia marah (ENRAGE), dan saat timer habis ia masuk OVERDRIVE.</p>
          <p className="mt-2 text-[12.5px] leading-relaxed text-fg-3">
            {`Urutan bos selalu sama di setiap run: Bos 1 MK-I → Bos 2 MK-I → Bos 3 MK-I → Bos 4 MK-I, lalu naik satu tier: Bos 1 MK-II → Bos 2 MK-II → … sampai Bos 4 ${romanTier(max)}. Setiap bos berikutnya selalu lebih sulit dari bos sebelumnya (HP, kecepatan proyektil, dan timer overdrive naik satu per satu di setiap anak tangga). Setelah Bos 4 ${romanTier(max)} dikalahkan, ia terus kembali di tier itu.`}
            {' '}Setiap halaman tier di sini terbuka hanya setelah tier itu sendiri dikalahkan; run baru selalu dimulai dari MK-I.
          </p>
        </>
      );
    } else if (known) {
      // the variant has been beaten, but not at this tier: the page stays a locked hologram
      color = 'var(--text-muted)';
      title = (
        <span className="flex flex-wrap items-baseline gap-x-3">
          {b.name}
          <span className="inline-flex items-center gap-1.5 font-mono text-[15px] font-normal tracking-normal text-fg-3"><Lock size={13} />{romanTier(t)}</span>
        </span>
      );
      desc = <span className="italic text-fg-3">Data tier ini masih terkunci.</span>;
      rows = [1, 2, 3, 4].map((i) => <div key={i} className="flex items-center justify-between border-b border-hairline py-2.5 last:border-0"><span className="h-3 w-20 rounded-[2px] bg-elevated" /><span className="h-3 w-10 rounded-[2px] bg-elevated" /></div>);
      note = (
        <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-fg-2">
          <Lock size={14} className="mt-0.5 shrink-0 text-fg-3" />
          Kalahkan {b.name} {romanTier(t)} untuk membuka halaman ini. Mengalahkan {romanTier(Math.max(1, t - 1))} hanya membuka {romanTier(Math.max(1, t - 1))} — tier berikutnya harus dimenangkan sendiri.
        </p>
      );
    } else {
      title = '???';
      desc = <span className="italic text-fg-3">Petunjuk: {b.hint}</span>;
      rows = [1, 2, 3, 4].map((i) => <div key={i} className="flex items-center justify-between border-b border-hairline py-2.5 last:border-0"><span className="h-3 w-20 rounded-[2px] bg-elevated" /><span className="h-3 w-10 rounded-[2px] bg-elevated" /></div>);
      color = 'var(--text-muted)';
      tag = <>Bos · Belum dikalahkan</>;
      note = (
        <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-fg-2">
          <Lock size={14} className="mt-0.5 shrink-0 text-fg-3" />
          Data bos terbuka setelah varian ini dikalahkan minimal sekali — bertemu atau terscan saja belum cukup.
        </p>
      );
    }
  } else {
    const o = getObstacleDef(subject.kind);
    const sector = o.from ?? 1;
    const unbreakable = o.hp === 0;
    if (known) {
      color = 'var(--sem-danger)';
      tag = <>{subject.kind === 'drone' ? 'Musuh' : 'Rintangan'} · Sektor {sector} · {getSector(sector - 1).name}</>;
      title = o.name;
      desc = o.desc;
      rows = (
        <>
          <KV k="HP Dasar" v={unbreakable ? <span className="text-danger">Tidak bisa ditembak</span> : `${o.hp}`} />
          <KV k="Skor" v={o.score ? `+${o.score.toLocaleString('id-ID')}` : '—'} />
          <KV k="Drop Koin" v={o.coins ? <span className="inline-flex items-center gap-1.5 text-coin"><CoinIcon size={11} />{o.coins}</span> : '—'} />
          <KV k="Bahaya" v={<span className="inline-flex items-center gap-2"><span className="flex gap-[3px]">{[1, 2, 3].map((i) => <span key={i} className="h-[6px] w-[6px] rounded-[1px]" style={{ background: i <= o.danger ? 'var(--sem-danger)' : 'var(--border-strong)' }} />)}</span>{DANGER_LABEL[o.danger]}</span>} />
        </>
      );
      note = (
        <>
          <div className="font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-accent">Kiat Tactical Scan</div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-fg">{o.tip ?? 'Hindari atau hancurkan sebelum terlalu dekat.'}</p>
        </>
      );
    } else {
      color = 'var(--text-muted)';
      tag = <>Rintangan · Sektor {sector} · Data belum terscan</>;
      title = '???';
      desc = <span className="italic text-fg-3">Petunjuk: {o.hint ?? 'Belum terdeteksi.'}</span>;
      rows = [1, 2, 3, 4].map((i) => <div key={i} className="flex items-center justify-between border-b border-hairline py-2.5 last:border-0"><span className="h-3 w-20 rounded-[2px] bg-elevated" /><span className="h-3 w-10 rounded-[2px] bg-elevated" /></div>);
      note = (
        <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-fg-2">
          <Lock size={14} className="mt-0.5 shrink-0 text-fg-3" />
          Hologram ini bangkai data yang belum terscan. Temui rintangan tersebut di misi — Tactical Scan memberi <span className="font-mono text-coin">+{SCAN_REWARD} koin</span> dan membuka data lengkapnya.
        </p>
      );
    }
  }

  return (
    <div ref={rootRef} className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-hairline pl-4 pr-3">
        <GameButton variant="quiet" size="sm" onClick={() => { game.audio.playUiClick(); onBack(); }} icon={<ChevronLeft size={14} />}>Daftar</GameButton>
        <div className="flex items-center gap-1">
          <IconButton label="Entri sebelumnya" size={32} className={NAV} disabled={!prev} onClick={() => prev && nav(prev)}><ChevronLeft size={16} /></IconButton>
          <span className="min-w-[5ch] text-center font-mono text-[13px] text-fg-2">{idx + 1} / {n}</span>
          <IconButton label="Entri berikutnya" size={32} className={NAV} disabled={!next} onClick={() => next && nav(next)}><ChevronRight size={16} /></IconButton>
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[56%_44%]">
        <div className="p-3 lg:border-r lg:border-hairline lg:p-4">
          <CodexModel id={id} holo={!pageOpen} tier={shownTier} className="h-[280px] lg:h-full lg:min-h-[420px]">
            {/* pemilih tier MK: model menampilkan jumlah titik lemah tier yang dipilih (rentang mengikuti bos ini).
                Tiap tier dibuka oleh kemenangan pada tier itu sendiri — tier yang belum dikalahkan memakai gembok. */}
            {subject.type === 'boss' && known && (
              <div className="pointer-events-none absolute inset-x-0 bottom-14 z-10 flex justify-center px-3">
                <div className="scroll-thin pointer-events-auto max-w-full overflow-x-auto">
                  <Segmented<number>
                    value={shownTier}
                    options={Array.from({ length: maxTierOf(subject.variant) }, (_, i) => ({ value: i + 1, label: romanTier(i + 1), locked: !tiersOpen[i] }))}
                    onChange={setTier}
                    className="bg-surface/85 backdrop-blur-sm"
                  />
                </div>
              </div>
            )}
          </CodexModel>
        </div>
        <div className="flex min-h-0 flex-col px-5 pb-5 pt-4">
          <div className="animate-rise" key={id}>
            <Tag color={color}>{tag}</Tag>
            <h3 className="mt-2 font-display text-[26px] font-bold uppercase leading-none tracking-[0.04em] text-fg">{title}</h3>
            <div className="mt-2 text-[13px] leading-relaxed text-fg-2">{desc}</div>
            <div className="my-4 h-px bg-hairline" />
            <div>{rows}</div>
            <div className="my-4 h-px bg-hairline" />
            {note}
          </div>
          {/* strip thumbnail: lompat cepat antar item tanpa kembali ke daftar (gembok = terkunci) */}
          <div className="mt-auto pt-5">
            <div className="scroll-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {list.map((k, i) => {
                const kKnown = k.startsWith('buff:') || codexKnown(save.scannedObstacles, save.stats.bossVariantKills, k);
                const on = k === id;
                return (
                  <button key={k} type="button" title={`#${i + 1}`} aria-label={`Entri ${i + 1}`} onClick={() => nav(k)}
                    className={`relative flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[2px] border transition-colors duration-150 ease-telemetry ${on ? 'border-accent bg-elevated' : 'border-hairline bg-canvas/60 hover:border-line-strong'}`}>
                    <CodexThumb id={k} holo={!kKnown} size={34} className="rounded-[1px]" fallback={<span className="text-fg-3"><Hand size={14} /></span>} />
                    {!kKnown && <Lock size={10} className="absolute bottom-0.5 right-0.5 text-fg-2" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Riwayat Skor (Top 5) ────────────────────────────────────────────────────
const COLS = ['#', 'Pesawat', 'Wave / Sektor', 'Waktu', 'Bos', 'Tanggal', 'Skor'];

export function TopRunsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const save = useSave();
  const runs = save.topRuns;
  return (
    <Modal open={open} onClose={onClose} labelledBy="top-title" width="max-w-3xl">
      <ModalHeader id="top-title" title="Riwayat Skor" count="Top 5" onClose={onClose} />
      {runs.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <Trophy size={26} className="text-fg-3" />
          <p className="text-[14px] text-fg-2">Belum ada riwayat.</p>
          <p className="text-[12px] text-fg-3">Mainkan misi — 5 skor terbaikmu terekam di sini.</p>
        </div>
      ) : (
        <>
          {/* tabel hairline (≥ sm) */}
          <div className="scroll-thin hidden min-h-0 flex-1 overflow-auto px-5 pb-2 sm:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-hairline">
                  {COLS.map((c, i) => <th key={c} scope="col" className={`py-2.5 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-fg-3 ${i > 0 ? 'pl-4 text-right' : 'pr-4'}`}>{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {runs.map((t, i) => <TopRunRow key={`${t.timestamp}-${i}`} t={t} rank={i + 1} />)}
              </tbody>
            </table>
          </div>
          {/* daftar tumpuk (ponsel): tetap terbaca tanpa overflow horizontal */}
          <ul className="min-h-0 flex-1 px-5 sm:hidden">
            {runs.map((t, i) => (
              <li key={`${t.timestamp}-${i}`} className={`border-b border-hairline py-3 last:border-0 ${i === 0 ? 'bg-elevated/60' : ''}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-mono text-[12px] text-fg-3">#{i + 1}</span>
                  <span className="font-ui text-[13px] text-fg">{t.shipName}</span>
                  <span className={`font-mono text-[16px] font-medium ${i === 0 ? 'text-coin' : 'text-fg'}`}>{fmt(t.score)}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 font-mono text-[12px] text-fg-2">
                  <span>W{t.wave} · S{t.sector}</span><span>{fmtTime(t.durationSec)}</span><span>Bos {t.bossesDefeated}</span><span>{fmtDate(t.timestamp)}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="border-t border-hairline px-5 py-3 text-[12px] text-fg-3">Rekor tertinggi: <span className="ml-1 font-mono text-fg">{fmt(save.highScore)}</span></div>
    </Modal>
  );
}

function TopRunRow({ t, rank }: { t: TopRun; rank: number }) {
  const cell = 'py-3 pl-4 text-right font-mono text-[13px] text-fg-2';
  return (
    <tr className={`border-b border-hairline last:border-0 ${rank === 1 ? 'bg-elevated/60' : ''}`}>
      <td className="py-3 pr-4 font-mono text-[13px] text-fg-3">#{rank}</td>
      <td className="py-3 pl-4 text-right font-ui text-[13px] text-fg">{t.shipName}</td>
      <td className={cell}>W{t.wave} / S{t.sector}</td>
      <td className={cell}>{fmtTime(t.durationSec)}</td>
      <td className={cell}>{t.bossesDefeated}</td>
      <td className={cell}>{fmtDate(t.timestamp)}</td>
      <td className={`py-3 pl-4 text-right font-mono text-[16px] font-medium ${rank === 1 ? 'text-coin' : 'text-fg'}`}>{fmt(t.score)}</td>
    </tr>
  );
}
