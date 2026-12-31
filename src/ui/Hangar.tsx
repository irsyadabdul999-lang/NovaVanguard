import { useEffect, useState, type ReactNode } from 'react';
import { Award, Check, ChevronRight, Hand, History, Lock, BookOpen, Mouse, Settings, Trophy } from 'lucide-react';
import { SHIPS, getShip } from '../data/ships';
import type { ShipColorsTuple, ShipDef, ShipId } from '../types';
import { pendingClaims, saveStore, setShipColors, unlockShip, useSave } from '../game/Save';
import { game, pushToast } from '../game/instance';
import { codexThumbs, shipThumbKey } from '../game/CodexGallery';
import { CodexThumb } from './CodexThumb';
import { Brand, CoinIcon, fmt, GameButton, StageFrame, Tabs } from './primitives';
import { AchievementsModal, CodexModal, SettingsModal, TopRunsModal } from './Menus';
import { ContractsList } from './Contracts';
import { Schematic, type SchematicKind } from './Schematics';

const ZONE_LABEL = ['Bodi Utama', 'Aksen / Sayap', 'Glow Mesin & Laser'];
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
type PanelTab = 'spec' | 'paint' | 'contracts';
type ModalId = 'settings' | 'ach' | 'codex' | 'history';

const NAV: { id: ModalId; label: string; icon: typeof Settings }[] = [
  { id: 'ach', label: 'Achievement', icon: Award },
  { id: 'history', label: 'Riwayat', icon: History },
  { id: 'codex', label: 'Katalog', icon: BookOpen },
  { id: 'settings', label: 'Settings', icon: Settings },
];

// ── header ───────────────────────────────────────────────────────────────────
function CoinValue({ coins }: { coins: number }) {
  return (
    <span className="inline-flex items-center gap-2 font-mono text-[15px] text-fg" title="Saldo koin">
      <CoinIcon size={14} /><span className="text-coin">{fmt(coins)}</span>
    </span>
  );
}
function RecordValue({ score }: { score: number }) {
  return (
    <span className="inline-flex items-center gap-2 font-mono text-[15px] text-fg" title="Rekor tertinggi">
      <Trophy size={15} className="text-coin" />{fmt(score)}
    </span>
  );
}

/** Top bar tipis 1 baris (≥ lg): emblem + nama, lalu koin, rekor, sektor, dan 4 tombol navigasi sejajar. */
function DesktopHeader({ onOpen }: { onOpen: (m: ModalId) => void }) {
  const save = useSave();
  const waitingAch = pendingClaims(save).achievements.length;
  return (
    <header className="pointer-events-auto hidden h-14 shrink-0 items-center justify-between gap-4 border-b border-hairline bg-surface pl-4 pr-3 lg:flex">
      <Brand subtitle="3D Endless Space Shooter · Hangar" />
      <div className="flex items-center gap-4">
        <CoinValue coins={save.coins} />
        <RecordValue score={save.highScore} />
        <span className="hidden items-center gap-1.5 font-mono text-[13px] text-fg-2 xl:inline-flex" title="Sektor terbaik">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />S{save.bestSector}
        </span>
        <span className="h-6 w-px bg-hairline" />
        <nav className="flex items-center gap-1.5">
          {NAV.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => { game.audio.playUiClick(); onOpen(id); }}
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[2px] border border-hairline px-3 font-ui text-[13px] font-medium text-fg-2 transition-colors duration-150 ease-telemetry hover:border-line-strong hover:bg-elevated hover:text-fg active:bg-elevated"
            ><Icon size={15} />{label}{id === 'ach' && waitingAch > 0 && <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-coin" title={`${waitingAch} hadiah siap diklaim`} />}</button>
          ))}
        </nav>
      </div>
    </header>
  );
}

/** Header mobile/tablet (< lg): baris 1 brand + koin/rekor, baris 2 navigasi 4 tombol (target sentuh ≥ 44px). */
function MobileHeader({ onOpen }: { onOpen: (m: ModalId) => void }) {
  const save = useSave();
  const waitingAch = pendingClaims(save).achievements.length;
  return (
    <header className="pointer-events-auto shrink-0 border-b border-hairline bg-surface lg:hidden">
      <div className="flex h-12 items-center justify-between pl-3 pr-3">
        <Brand compact />
        <div className="flex items-center gap-4">
          <CoinValue coins={save.coins} />
          <span className="hidden items-center sm:inline-flex"><RecordValue score={save.highScore} /></span>
        </div>
      </div>
      <nav className="grid grid-cols-4 border-t border-hairline">
        {NAV.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => { game.audio.playUiClick(); onOpen(id); }}
            className="flex h-11 cursor-pointer items-center justify-center gap-2 font-ui text-[12px] font-medium text-fg-2 transition-colors active:bg-elevated"
          ><Icon size={16} className="hidden shrink-0 sm:block" /><span>{label}</span>{id === 'ach' && waitingAch > 0 && <span className="h-1.5 w-1.5 rounded-full bg-coin" title={`${waitingAch} hadiah siap diklaim`} />}</button>
        ))}
      </nav>
    </header>
  );
}

// ── Armada ──────────────────────────────────────────────────────────────────
/** Foto kapal di daftar Armada: snapshot model 3D yang sama dengan Katalog — kapal yang sudah dibeli tampil
 *  dengan warna cat pemain, yang belum sebagai hologram (material kapal terkunci di Hangar). */
function ShipThumb({ s, owned, colors, size }: { s: ShipDef; owned: boolean; colors: ShipColorsTuple; size: number }) {
  return (
    <CodexThumb
      id={owned ? shipThumbKey(s.id, colors) : shipThumbKey(s.id)} holo={!owned} size={size}
      className="rounded-[2px] border border-hairline bg-canvas/70"
      fallback={<span className="font-mono text-[9px] tracking-[0.06em] text-fg-3">{s.code}</span>}
    />
  );
}

function ArmadaRow({ s, index, owned, active, onClick, compact, colors }: { s: ShipDef; index: number; owned: boolean; active: boolean; onClick: () => void; compact?: boolean; colors: ShipColorsTuple }) {
  return (
    <button
      type="button" onClick={onClick} aria-current={active ? 'true' : undefined}
      className={`flex cursor-pointer items-center text-left transition-colors duration-150 ease-telemetry ${active ? 'bg-elevated' : 'hover:bg-elevated/60'} ${compact ? 'h-11 shrink-0 gap-2 rounded-[2px] border px-2' : 'h-[52px] w-full gap-2.5 border-b border-hairline px-3 last:border-0'} ${compact && active ? 'border-line-strong' : compact ? 'border-hairline' : ''}`}
    >
      <ShipThumb s={s} owned={owned} colors={colors} size={compact ? 30 : 40} />
      <span className={`shrink-0 font-mono text-[12px] ${active ? 'text-accent' : 'text-fg-3'}`}>{String(index + 1).padStart(2, '0')}</span>
      <span className={`min-w-0 flex-1 truncate font-ui text-[14px] ${active ? 'font-medium text-fg' : 'text-fg-2'}`}>{s.name}</span>
      {owned ? (
        <span className={`inline-flex shrink-0 items-center gap-1 text-perm ${active ? '' : 'text-fg-3'}`}>
          <Check size={14} />
          {!compact && active && <span className="font-display text-[11px] font-semibold uppercase tracking-[0.16em]">Dipilih</span>}
        </span>
      ) : (
        <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[12px] text-fg-2"><Lock size={12} className="text-fg-3" />{s.price.toLocaleString('id-ID')}</span>
      )}
    </button>
  );
}

// ── panel kanan: isi tab ────────────────────────────────────────────────────
function StatRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-[74px] shrink-0 text-[13px] text-fg-2">{label}</span>
      <span className="flex flex-1 gap-[3px]" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => <span key={i} className={`h-[7px] flex-1 rounded-[1px] ${i < value ? 'bg-accent' : 'bg-fg-3/25'}`} />)}
      </span>
      <span className="w-12 text-right font-mono text-[12px] text-fg-2">{value} / 10</span>
    </div>
  );
}

/** satu baris Spek: gambar skema 2D persegi (prosedural) di kiri, label + deskripsi di kolom sampingnya — teks
 *  SELALU sejajar dengan gambar dan turun ke bawah di sampingnya, tidak pernah melanjutkan baris di bawah gambar.
 *  Diukur 96px = modul skill HUD, jadi gambar skill digambar sekali dan dipakai di dua tempat. */
function SpecEntry({ label, name, desc, kind, id }: { label: string; name: string; desc: string; kind: SchematicKind; id: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <Schematic kind={kind} id={id} className="h-18 w-18 shrink-0 rounded-[2px] border border-hairline" />
      <div className="min-w-0 flex-1">
        <dt className="text-[13px] leading-snug text-fg-2"><span className="font-semibold text-fg">{label}</span> · {name}</dt>
        <dd className="mt-0.5 text-[12.5px] leading-snug text-fg-2">{desc}</dd>
      </div>
    </div>
  );
}

function SpecBody({ def }: { def: ShipDef }) {
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="font-mono text-[13px] text-accent">{def.code}</span>
        <span className="rounded-[2px] border border-hairline bg-elevated px-1.5 py-[3px] font-ui text-[11px] font-medium text-fg-2">{def.className}</span>
      </div>
      <h1 className="mt-1 font-display text-[30px] font-bold uppercase leading-none tracking-[0.03em] text-fg">{def.name}</h1>
      <p className="mt-1.5 text-[13px] leading-snug text-fg-2">{def.tagline}</p>
      <div className="mt-2.5 space-y-1.5">
        <StatRow label="Hull" value={def.stats.hull} />
        <StatRow label="Speed" value={def.stats.speed} />
        <StatRow label="Firepower" value={def.stats.firepower} />
        <StatRow label="Fire Rate" value={def.stats.fireRate} />
        <StatRow label="Handling" value={def.stats.handling} />
      </div>
      <div className="my-2.5 h-px bg-hairline" />
      <dl className="space-y-1.5">
        <SpecEntry label="Tipe Tembakan" name={def.weapon.name} desc={def.weapon.desc} kind="weapon" id={def.weapon.type} />
        <SpecEntry label="Skill Aktif" name={`${def.skill.name} (CD ${def.skill.cooldown}s)`} desc={def.skill.desc} kind="skill" id={def.skill.id} />
        <SpecEntry label="Skill Pasif" name={def.passive.name} desc={def.passive.desc} kind="passive" id={def.passive.id} />
      </dl>
    </>
  );
}

function Swatch({ color, className = '' }: { color: string; className?: string }) {
  return <span className={`inline-block shrink-0 rounded-[2px] border border-line-strong ${className}`} style={{ background: color }} />;
}

function PaintBody({ def, colors, hexText, setHexText, setColor, onPreset, onReset }: {
  def: ShipDef; colors: ShipColorsTuple; hexText: string[]; setHexText: (f: (h: string[]) => string[]) => void;
  setColor: (i: number, v: string) => void; onPreset: (p: ShipColorsTuple) => void; onReset: () => void;
}) {
  return (
    <>
      <div className="space-y-3">
        {ZONE_LABEL.map((label, i) => (
          <div key={label} className="flex items-center gap-3">
            <span className="w-[118px] shrink-0 text-[13px] text-fg-2">{label}</span>
            <label className="relative h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded-[2px] border border-line-strong" style={{ background: colors[i] }} title={label}>
              <input type="color" value={colors[i]} onChange={(e) => setColor(i, e.target.value)} aria-label={label} />
            </label>
            <input
              type="text" value={hexText[i]} maxLength={7} spellCheck={false} aria-label={`${label} (hex)`}
              onChange={(e) => { const v = e.target.value; setHexText((h) => { const n = [...h]; n[i] = v; return n; }); if (HEX_RE.test(v)) setColor(i, v); }}
              onBlur={() => setHexText((h) => { const n = [...h]; n[i] = colors[i]; return n; })}
              className="h-9 w-[96px] rounded-[2px] border border-hairline bg-elevated px-2 font-mono text-[12px] uppercase text-fg outline-none transition-colors focus:border-line-strong"
            />
          </div>
        ))}
      </div>
      {/* label di barisnya sendiri; ketiga preset (Set 1–3) rapi di baris berikutnya — tidak ada lagi yang sebaris dengan tulisan "Preset Palet" */}
      <div className="mt-5">
        <div className="text-[12px] text-fg-3">Preset Palet</div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
        {def.presets.map((p, idx) => (
          <button key={idx} type="button" onClick={() => onPreset(p)} title={`Preset ${idx + 1}`} aria-label={`Preset ${idx + 1}`}
            className="flex h-9 cursor-pointer items-center gap-[3px] rounded-[2px] border border-hairline px-1.5 transition-colors hover:border-line-strong hover:bg-elevated"
          >{p.map((c, j) => <Swatch key={j} color={c} className="h-5 w-5" />)}</button>
        ))}
        </div>
      </div>
      <button type="button" onClick={onReset} className="mt-3 inline-flex h-9 cursor-pointer items-center rounded-[2px] px-2 font-ui text-[13px] font-medium text-fg-2 transition-colors hover:bg-elevated hover:text-fg active:bg-elevated">
        Reset Warna
      </button>
    </>
  );
}

function PaintLocked({ def }: { def: ShipDef }) {
  return (
    <div className="pt-1">
      <Lock size={18} className="text-fg-3" />
      <p className="mt-3 text-[14px] leading-snug text-fg">Buka kapal ini untuk mengubah warna bodi, sayap, dan glow mesin.</p>
      <div className="mt-5 flex items-center gap-2">
        <span className="mr-1 text-[12px] text-fg-3">Warna default</span>
        {def.defaultColors.map((c, j) => <Swatch key={j} color={c} className="h-5 w-5" />)}
      </div>
    </div>
  );
}

/** angka kecil di tab Kontrak: jumlah kontrak yang hadiahnya siap diklaim (disorot koin) — bila tidak ada, jumlah slot aktif */
function PanelTabs({ tab, onChange, claimable, total, className = '' }: { tab: PanelTab; onChange: (t: PanelTab) => void; claimable: number; total: number; className?: string }) {
  return (
    <Tabs<PanelTab>
      value={tab} onChange={onChange} className={`shrink-0 ${className}`}
      items={[
        { value: 'spec', label: 'Spek' },
        { value: 'paint', label: 'Cat' },
        { value: 'contracts', label: (
          <span className="inline-flex items-center gap-1.5">Kontrak
            <span className={`font-mono text-[12px] tracking-normal ${claimable > 0 ? 'text-coin' : 'text-fg-3'}`} title={claimable > 0 ? `${claimable} kontrak siap diklaim` : `${total} kontrak aktif`}>{claimable > 0 ? claimable : total}</span>
          </span>
        ) },
      ]}
    />
  );
}

// ── Hangar ──────────────────────────────────────────────────────────────────
export function Hangar({ onLaunch, initialShip = null }: { onLaunch: (id: ShipId, colors: ShipColorsTuple) => void; initialShip?: ShipId | null }) {
  const save = useSave();
  const [selected, setSelected] = useState<ShipId>(() => initialShip ?? (save.unlocked.includes(save.selectedShip) ? save.selectedShip : 'vanguard'));
  const [modal, setModal] = useState<ModalId | null>(null);
  const [tab, setTab] = useState<PanelTab>('spec');
  const [hexText, setHexText] = useState<string[]>(['', '', '']);

  const def = getShip(selected);
  const locked = !save.unlocked.includes(selected);
  const colors = save.colors[selected];

  useEffect(() => {
    game.setHangarShip(selected, colors, locked);
    saveStore.update((d) => { if (d.unlocked.includes(selected)) d.selectedShip = selected; });
    setHexText([...colors]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, locked]);

  // Photograph every hazard / boss (the pictures also serve the Katalog) and every buff in the
  // background, one small frame at a time, so the Katalog is illustrated before it is ever opened.
  // Started a moment after the Hangar settles so the intro never stutters on weaker devices.
  useEffect(() => {
    codexThumbs.bind({ obstacles: game.obstacles, pickups: game.pickups });
    const t = window.setTimeout(() => codexThumbs.warm(), 1500);
    return () => window.clearTimeout(t);
  }, []);

  const setColor = (i: number, v: string): void => {
    if (!HEX_RE.test(v)) return;
    const c: ShipColorsTuple = [...colors] as ShipColorsTuple;
    c[i] = v.toLowerCase();
    setShipColors(selected, c);
    game.setHangarColors(c);
    setHexText((h) => { const n = [...h]; n[i] = c[i]; return n; });
  };
  const applyColors = (p: ShipColorsTuple): void => {
    setShipColors(selected, p);
    game.setHangarColors(p);
    setHexText([...p]);
    game.audio.playUiClick();
  };
  const pick = (id: ShipId): void => { game.audio.playUiClick(); setSelected(id); setTab('spec'); };

  const buy = (): void => {
    if (unlockShip(selected, def.price)) {
      game.setHangarLocked(false);
      game.audio.playVictory();
      pushToast(`${def.code} ${def.name} berhasil dibuka.`, 'ok', 'Pesawat baru');
    } else {
      game.audio.playUiClick();
      pushToast(`Koin kurang ${fmt(def.price - save.coins)}. Mainkan misi untuk mengumpulkan.`, 'warn');
    }
  };
  const launch = (): void => {
    if (locked) { pushToast('Buka pesawat ini terlebih dahulu.', 'warn'); return; }
    game.audio.playUiClick();
    onLaunch(selected, colors);
  };

  const missing = Math.max(0, def.price - save.coins);
  const affordable = save.coins >= def.price;
  // hadiah menunggu tombol [Klaim]: titik koin di navigasi Achievement & angka di tab Kontrak
  const waitingAch = pendingClaims(save).achievements.length;
  const waitingContracts = save.contracts.filter((c) => c.done).length;

  const footer = (size: 'lg'): ReactNode => (
    <>
      {locked && !affordable && (
        <div className="mb-2 flex items-center justify-between text-[12px] text-fg-2">
          <span>Kurang <span className="font-mono text-fg">{fmt(missing)}</span> koin</span>
          <span className="font-mono">{fmt(save.coins)} / {fmt(def.price)}</span>
        </div>
      )}
      {locked ? (
        <GameButton variant="cta" size={size} full icon={<Lock size={16} />} onClick={buy} disabled={!affordable}>Beli · {fmt(def.price)}</GameButton>
      ) : (
        <GameButton variant="cta" size={size} full onClick={launch}>Mulai Misi <ChevronRight size={16} /></GameButton>
      )}
    </>
  );

  const body: ReactNode = tab === 'spec' ? <SpecBody def={def} /> : tab === 'paint' ? (
    locked ? <PaintLocked def={def} /> : <PaintBody def={def} colors={colors} hexText={hexText} setHexText={setHexText} setColor={setColor} onPreset={applyColors} onReset={() => applyColors(def.defaultColors)} />
  ) : (
    <>
      <ContractsList />
      <p className="mt-3 text-[12px] text-fg-3">Progres kontrak dihitung setiap misi selesai. Capai target, lalu tekan [Klaim] untuk menerima koinnya — slot langsung diganti kontrak baru.</p>
    </>
  );

  const select = (s: ShipDef): void => pick(s.id);

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col">
      <DesktopHeader onOpen={setModal} />
      <MobileHeader onOpen={setModal} />

      {/* ── desktop (≥ lg): Armada | viewport 3D | panel 3 tab ── */}
      <div className="hidden min-h-0 flex-1 lg:flex">
        <aside className="pointer-events-auto flex w-[236px] shrink-0 flex-col border-r border-hairline bg-surface xl:w-[264px]">
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-hairline px-4">
            <span className="font-display text-[13px] font-semibold uppercase tracking-[0.18em] text-fg-2">Armada</span>
            <span className="font-mono text-[12px] text-fg-2">{save.unlocked.length} / {SHIPS.length}</span>
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
            {SHIPS.map((s, i) => <ArmadaRow key={s.id} s={s} index={i} owned={save.unlocked.includes(s.id)} active={s.id === selected} onClick={() => select(s)} colors={save.colors[s.id]} />)}
          </div>
        </aside>

        <div className="relative min-w-0 flex-1">
          <StageFrame inset={16} />
          <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center">
            <span className="inline-flex items-center gap-2 font-ui text-[11px] text-fg-3"><Mouse size={12} /> Drag untuk putar · Scroll untuk zoom</span>
          </div>
        </div>

        <aside className="pointer-events-auto flex w-[304px] shrink-0 flex-col border-l border-hairline bg-surface xl:w-[320px]">
          <PanelTabs tab={tab} onChange={setTab} claimable={waitingContracts} total={save.contracts.length} className="border-b border-hairline px-4" />
          {/* muat tanpa scroll pada desktop standar (≥ 1280×720); scroll hanya fallback di layar sangat pendek */}
          <div key={tab} className="scroll-thin animate-fade min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-3.5">{body}</div>
          <div className="shrink-0 border-t border-hairline px-4 py-4">{footer('lg')}</div>
        </aside>
      </div>

      {/* ── mobile / tablet (< lg): strip Armada → viewport 3D → bottom sheet ber-tab ── */}
      <div className="flex min-h-0 flex-1 flex-col lg:hidden">
        <div className="pointer-events-auto shrink-0 border-b border-hairline bg-surface">
          <div className="scroll-thin flex items-center gap-2 overflow-x-auto px-3 py-2">
            {SHIPS.map((s, i) => <ArmadaRow key={s.id} compact s={s} index={i} owned={save.unlocked.includes(s.id)} active={s.id === selected} onClick={() => select(s)} colors={save.colors[s.id]} />)}
          </div>
        </div>
        <div className="relative min-h-0 flex-1">
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <span className="inline-flex items-center gap-2 font-ui text-[11px] text-fg-3"><Hand size={12} /> Seret untuk memutar · cubit untuk zoom</span>
          </div>
        </div>
        <div className="pointer-events-auto flex max-h-[62%] shrink-0 flex-col border-t border-hairline bg-surface" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
          <PanelTabs tab={tab} onChange={setTab} claimable={waitingContracts} total={save.contracts.length} className="h-11 items-stretch border-b border-hairline px-4 [&>[role=tab]]:h-11" />
          <div key={tab} className="scroll-thin max-h-[24vh] min-h-[112px] overflow-y-auto px-4 pb-3 pt-3">{body}</div>
          <div className="px-4 pb-3 pt-1">{footer('lg')}</div>
        </div>
      </div>

      <SettingsModal open={modal === 'settings'} onClose={() => setModal(null)} />
      <AchievementsModal open={modal === 'ach'} onClose={() => setModal(null)} />
      <CodexModal open={modal === 'codex'} onClose={() => setModal(null)} />
      <TopRunsModal open={modal === 'history'} onClose={() => setModal(null)} />
    </div>
  );
}
