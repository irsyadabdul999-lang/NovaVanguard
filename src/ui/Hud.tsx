import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import { Gauge, Pause, Volume2, VolumeX, Zap } from 'lucide-react';
import type { ActiveBuffView, FloatText, HudSnapshot, ScanInfo } from '../types';
import { game } from '../game/instance';
import { GameEngine } from '../game/GameEngine';
import { useSave, updateSettings } from '../game/Save';
import { CoinIcon, fmt, fmtTime, GameButton, KeyCap, IconButton } from './primitives';
import { BUFF_ICON, SHORT_SKILL } from './icons';
import { CodexThumb } from './CodexThumb';
import { Schematic } from './Schematics';
import type { SkillId } from '../types';

export type FlashKind = 'near' | 'hit' | 'heal' | 'skill' | 'boss';
const FLASH_CLASS: Record<FlashKind, string> = { near: 'flash-near', hit: 'flash-hit', heal: 'flash-heal', skill: 'flash-skill', boss: 'flash-boss' };
const C = { accent: 'var(--accent-primary)', coin: 'var(--sem-coin)', perm: 'var(--sem-permanent)', temp: 'var(--sem-temp)', sit: 'var(--sem-situational)', danger: 'var(--sem-danger)', fg: 'var(--text-primary)', muted: 'var(--text-muted)' };

export const isTouchDevice = (): boolean => typeof window !== 'undefined' && (('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || window.matchMedia('(pointer: coarse)').matches);

// ── overlays: floating texts, flashes, vignette ─────────────────────────────
export function Overlays({ floats, flash, lowHp }: { floats: FloatText[]; flash: { id: number; kind: FlashKind } | null; lowHp: boolean }) {
  return (
    <>
      {lowHp && <div className="vignette-red pointer-events-none absolute inset-0 z-10" />}
      <div className="vignette-soft pointer-events-none absolute inset-0 z-[5]" />
      {flash && <div key={flash.id} className={`${FLASH_CLASS[flash.kind]} pointer-events-none absolute inset-0 z-10 animate-flash`} />}
      {floats.map((f) => (
        <div key={f.id}
          className={`pointer-events-none absolute z-20 animate-float-up whitespace-nowrap font-display font-bold uppercase drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${f.size === 'lg' ? 'text-xl sm:text-2xl tracking-[0.12em]' : f.size === 'sm' ? 'text-xs tracking-[0.08em]' : 'text-sm tracking-[0.1em]'}`}
          style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, color: f.color }}
        >{f.text}</div>
      ))}
    </>
  );
}

// ── adaptive weapon reticle ───────────────────────────────────────────────
/** A transparent 2D canvas on top of the WebGL viewport. The engine owns the drawing (WeaponReticle: the
 *  ship's own reticle shape traced along its real projectile paths + micro hit-marks) — React only mounts
 *  the canvas, so nothing re-renders per frame. Pointer events pass straight through to the controls. */
function ReticleLayer() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    game.setReticleCanvas(c);
    return () => game.setReticleCanvas(null);
  }, []);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 z-[6] h-full w-full" aria-hidden="true" />;
}

// ── Tactical Scan call-out ─────────────────────────────────────────────────
/** Corner bracket `1px` ice-cyan yang mengunci proyeksi 2D rintangan, garis putus-putus `1px` ke kartu matte
 *  (snapshot model rintangan dari Katalog + judul + satu kalimat + [LEWATI], Space / Enter setelah guard singkat).
 *  Ukuran kartu yang sebenarnya dilaporkan ke engine agar penempatannya menghindari HUD, pesawat, dan kontrol sentuh. */
export function ScanCallout({ scan }: { scan: ScanInfo | null }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(96);
  const [vp, setVp] = useState(() => ({ vw: window.innerWidth, vh: window.innerHeight }));
  useEffect(() => {
    const onResize = (): void => setVp({ vw: window.innerWidth, vh: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  // report the real card size (text wraps / animates) so the engine keeps it clear of the reticle, HUD and ship
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    game.reportScanCardSize(el.offsetWidth, el.offsetHeight); // offset* ignore the rise-in transform
    setCardH(el.offsetHeight);
  }, [!!scan, scan?.key, vp.vw, vp.vh]);
  if (!scan) return null;
  const { vw, vh } = vp;
  const px = scan.x * vw, py = scan.y * vh;
  const narrow = vw < 640;
  const cardW = narrow ? Math.min(300, vw * 0.78) : 352;
  const cx = scan.cardX * vw, cy = scan.cardY * vh;
  const size = Math.max(44, scan.size ?? 48);
  const cardLeft = Math.min(Math.max(cx - cardW / 2, 8), vw - cardW - 8);
  const cardTop = Math.min(Math.max(cy - cardH / 2, 8), vh - cardH - 8);
  // garis pemimpin: dari tepi kotak kunci ke tepi kartu yang menghadapnya
  const right = cardLeft > px; // kartu di kanan rintangan
  let sx: number, sy: number, ex: number, ey: number;
  if (!narrow) {
    sx = px + (right ? size / 2 + 4 : -(size / 2 + 4)); sy = py;
    ex = right ? cardLeft : cardLeft + cardW; ey = Math.min(Math.max(py, cardTop + 12), cardTop + cardH - 12);
  } else {
    const above = cardTop + cardH < py; // kartu di atas rintangan
    sx = Math.min(Math.max(px, cardLeft + 12), cardLeft + cardW - 12); sy = py + (above ? -(size / 2 + 4) : size / 2 + 4);
    ex = sx; ey = above ? cardTop + cardH : cardTop;
  }
  const corner = 'pointer-events-none absolute h-3.5 w-3.5 border-accent';
  return (
    <div className="pointer-events-none absolute inset-0 z-[40]"> {/* above the touch-control layer (z-30) so [Lewati] is tappable on phones */}
      <svg className="absolute inset-0 h-full w-full">
        <line x1={sx} y1={sy} x2={ex} y2={ey} stroke={C.accent} strokeWidth={1} strokeOpacity={0.8} strokeDasharray="4 3" />
      </svg>
      {/* lock box: centred on the hazard, sized to it */}
      <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: px, top: py, width: size, height: size }}>
        <span className={`${corner} left-0 top-0 border-l border-t`} />
        <span className={`${corner} right-0 top-0 border-r border-t`} />
        <span className={`${corner} bottom-0 right-0 border-b border-r`} />
        <span className={`${corner} bottom-0 left-0 border-b border-l`} />
      </div>
      <div ref={cardRef} className="hud-panel pointer-events-auto absolute animate-rise" style={{ left: cardLeft, top: cardTop, width: cardW }}>
        <div className="flex items-stretch gap-3 px-4 pb-3 pt-3">
          {/* foto rintangan: snapshot model 3D yang sama dengan Katalog (kunci = jenis rintangan / boss:<varian>) */}
          <CodexThumb id={scan.key} size={narrow ? 64 : 92} className="shrink-0 self-center rounded-[2px] border border-hairline bg-canvas/60" fallback={<span className="font-mono text-[10px] tracking-[0.1em] text-fg-3">SCAN</span>} />
          <div className="min-w-0 flex-1">
            <div className="font-display text-[17px] font-semibold uppercase leading-tight tracking-[0.06em] text-fg">{scan.title}</div>
            <p className="mt-1 text-[13px] leading-snug text-fg-2">{scan.tip}</p>
            <div className="mt-2 flex justify-end">
              <GameButton variant="outline" size="sm" silent disabled={!scan.canSkip} onClick={() => game.skipScan()} className="disabled:opacity-35">Lewati</GameButton>
            </div>
          </div>
        </div>
        {/* hairline hitung mundur: kapan call-out menutup sendiri */}
        <div className="absolute inset-x-0 bottom-0 h-px bg-fg-3/30"><div className="h-full bg-accent" style={{ width: `${Math.min(100, (scan.remaining / GameEngine.SCAN_DURATION) * 100)}%` }} /></div>
      </div>
    </div>
  );
}

/** keycap skill di HUD: huruf `E` memakai glyph display bold `--text-primary` (warna yang sama dengan judul `DIJEDA`),
 *  bukan mono `11px` tipis — di atas kotak `bg-elevated` yang gelap huruf mono kecil terbaca samar. */
function SkillKey() {
  return (
    <kbd className="relative inline-flex h-6 w-6 items-center justify-center rounded-[2px] border border-line-strong bg-elevated font-display text-[17px] font-bold leading-none text-fg shadow-[inset_0_-1px_0_rgba(0,0,0,0.55)]">E</kbd>
  );
}

// ── radial cooldown ────────────────────────────────────────────────────────
/** Modul skill kiri-bawah: gambar skema skill yang sama dengan tab Spek (dipotong lingkaran), cincin cooldown,
 *  dan keycap [E] di tengah di atas bantalan gelap agar selalu terbaca jelas. Gambar redup selama cooldown
 *  dan menyala penuh saat skill siap. */
function SkillModule({ ratio, active, ready, name, skillId }: { ratio: number; active: boolean; ready: boolean; name: string; skillId: SkillId }) {
  const size = 76, r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const off = c * (1 - Math.max(0, Math.min(1, ratio)));
  const color = active ? C.fg : C.accent;
  const lit = ready || active;
  return (
    <div className="flex flex-col items-center gap-1.5" title={`${name}${ready ? ' — siap (E)' : ''}`}>
      <div className="relative" style={{ width: size, height: size }}>
        <div className="absolute inset-[4px] overflow-hidden rounded-full border border-hairline bg-surface-alpha">
          <Schematic kind="skill" id={skillId} className={`absolute inset-0 transition-opacity duration-300 ease-telemetry ${lit ? 'opacity-100' : 'opacity-50'}`} />
          <div className="absolute inset-0 bg-canvas/50 transition-opacity duration-300 ease-telemetry" style={{ opacity: lit ? 0 : 1 }} />
        </div>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border-hairline)" strokeWidth={1} />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={2} strokeLinecap="butt" strokeDasharray={c} strokeDashoffset={off} style={{ transition: 'stroke-dashoffset 80ms linear' }} />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="absolute h-8 w-8 rounded-full bg-canvas/75" aria-hidden="true" />
          <SkillKey />
        </div>
      </div>
      <span className="hud-label max-w-[104px] truncate text-center">{name}</span>
    </div>
  );
}

// ── buff tiles: bentuk + ikon + warna ──────────────────────────────────────
type Buff = ActiveBuffView;
function PermTile({ b }: { b: Buff }) {
  const Icon = BUFF_ICON[b.id] ?? Zap;
  return (
    <div title={`${b.name}${b.stacks > 1 ? ` ×${b.stacks}` : ''} · Permanen`} className="relative flex h-11 w-11 items-center justify-center rounded-[2px] border border-perm/70 bg-perm/15 text-perm">
      <Icon size={16} />
      {b.stacks > 1 && <span className="absolute -bottom-1.5 -right-1.5 rounded-[2px] bg-surface px-1 font-mono text-[10px] leading-4 text-perm">×{b.stacks}</span>}
    </div>
  );
}
function TempTile({ b }: { b: Buff }) {
  const Icon = BUFF_ICON[b.id] ?? Zap;
  const size = 44, r = size / 2 - 2.5;
  const c = 2 * Math.PI * r;
  const pct = b.total > 0 ? Math.max(0, Math.min(1, b.remaining / b.total)) : 1;
  return (
    <div title={`${b.name} · ${Math.ceil(b.remaining)}s`} className="relative flex h-11 w-11 items-center justify-center rounded-full border border-temp/70 bg-temp/15 text-temp">
      <svg width={size} height={size} className="pointer-events-none absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={C.temp} strokeWidth={2} strokeDasharray={c} strokeDashoffset={c * (1 - pct)} style={{ transition: 'stroke-dashoffset 100ms linear' }} />
      </svg>
      <Icon size={15} />
      <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-[2px] bg-surface px-1 font-mono text-[10px] leading-4 text-temp">{Math.ceil(b.remaining)}s</span>
    </div>
  );
}
function SitTile({ b }: { b: Buff }) {
  const Icon = BUFF_ICON[b.id] ?? Zap;
  return (
    <div title={`${b.name} · Situasional`} className="flex h-11 w-11 items-center justify-center">
      <span className="flex h-[30px] w-[30px] rotate-45 items-center justify-center rounded-[2px] border border-sit bg-sit/20 text-sit">
        <span className="-rotate-45"><Icon size={14} /></span>
      </span>
    </div>
  );
}
function BuffStrip({ buffs, touch }: { buffs: Buff[]; touch: boolean }) {
  if (buffs.length === 0) return null;
  return (
    <div className={`absolute right-4 flex max-w-[256px] flex-wrap items-end justify-end gap-x-2 gap-y-2.5 ${touch ? 'bottom-[13.5rem] right-6' : 'bottom-4'}`}>
      {buffs.map((b) => b.category === 'permanent' ? <PermTile key={b.id} b={b} /> : b.category === 'temporary' ? <TempTile key={b.id} b={b} /> : <SitTile key={b.id} b={b} />)}
    </div>
  );
}

// ── main HUD ───────────────────────────────────────────────────────────────
export function Hud({ hud, scan, onPause }: { hud: HudSnapshot; scan: ScanInfo | null; onPause: () => void }) {
  const save = useSave();
  const touch = useRef(isTouchDevice()).current;
  useEffect(() => { game.setTouchLayout(touch); }, [touch]); // the scan card keeps clear of the touch controls
  const shortSkill = SHORT_SKILL[game.shipDef.skill.id] ?? hud.skillName;
  const hpPct = (hud.hp / hud.maxHp) * 100;
  const hpColor = hpPct > 50 ? C.perm : hpPct > 30 ? C.coin : C.danger;
  const skillDur = Math.max(0.01, hud.skillActiveMax || game.shipDef.skill.duration);
  const skillRatio = hud.skillActive > 0 ? Math.min(1, hud.skillActive / skillDur) : 1 - hud.skillCd / Math.max(0.01, hud.skillCdMax);
  const dashRatio = 1 - hud.dashCd / hud.dashCdMax;
  const boss = hud.boss;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none">
      <ReticleLayer />
      <ScanCallout scan={scan} />

      {/* kiri-atas: hull + shield + tombol ikon */}
      <div className="absolute left-4 top-4 flex flex-col gap-2">
        <div className="hud-panel w-[180px] px-3 pb-2.5 pt-2.5 sm:w-[212px]">
          <div className="flex items-center justify-between">
            <span className="hud-label">Hull</span>
            <span className="font-mono text-[12px]" style={{ color: hpColor }}>{Math.max(0, hud.hp)} / {hud.maxHp}</span>
          </div>
          <div className="mt-2 flex gap-[3px]">
            {Array.from({ length: hud.maxHp }).map((_, i) => (
              <span key={i} className="h-[7px] flex-1 rounded-[1px] bg-fg-3/25">
                {i < hud.hp && <span className="block h-full rounded-[1px] transition-colors duration-300" style={{ background: hpColor }} />}
              </span>
            ))}
          </div>
          {/* strip shield tipis: terisi / kosong, tanpa teks */}
          <div className="mt-1.5 h-[3px] w-full rounded-[1px] bg-fg-3/25" title="Perisai mini">
            {hud.shield > 0 && <span className="block h-full w-full rounded-[1px] bg-temp" />}
          </div>
        </div>
        <div className="pointer-events-auto flex gap-1.5">
          <IconButton label="Pause (P / Esc)" size={36} onClick={onPause}><Pause size={16} /></IconButton>
          <IconButton label={save.settings.muted ? 'Bunyikan (Unmute)' : 'Bisukan (Mute)'} size={36} onClick={() => updateSettings({ muted: !save.settings.muted })}>
            {save.settings.muted ? <VolumeX size={16} className="text-danger" /> : <Volume2 size={16} />}
          </IconButton>
        </div>
      </div>

      {/* tengah-atas: skor → badge rekor (hanya bila relevan) → meta → event → bos.
          Layar sempit: blok skor turun di bawah baris Hull/koin agar tidak bertumpuk */}
      <div className="absolute left-1/2 top-[6.5rem] flex -translate-x-1/2 flex-col items-center sm:top-3">
        <div className={`font-mono text-[34px] font-medium leading-none ${hud.record.broken ? 'text-coin' : 'text-fg'}`}>{fmt(hud.score)}</div>
        {hud.record.broken && <span className="mt-2 rounded-[2px] border border-coin/60 bg-coin/15 px-2 py-0.5 font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-coin">Rekor Baru</span>}
        {!hud.record.broken && hud.record.near && <span className="mt-2 rounded-[2px] border border-line-strong bg-surface-alpha px-2 py-0.5 font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-coin">Hampir Rekor</span>}
        <div className="mt-2 flex items-center gap-2 font-mono text-[12px] text-fg-2">
          {hud.combo >= 2 && (
            <>
              <span className="flex flex-col items-center leading-none">
                <span className="text-accent">×{hud.combo}</span>
                <span className="mt-1 block h-[2px] w-7 bg-fg-3/25"><span className="block h-full bg-accent" style={{ width: `${hud.comboProgress * 100}%` }} /></span>
              </span>
              <span className="text-fg-3">·</span>
            </>
          )}
          <span>W{hud.wave}</span><span className="text-fg-3">·</span>
          <span className="hidden font-ui text-[11px] font-medium uppercase tracking-[0.14em] sm:inline">{hud.sectorName}</span>
          <span className="sm:hidden">S{hud.sector}</span><span className="text-fg-3">·</span>
          <span>{fmtTime(hud.time)}</span>
        </div>
        {hud.event && (
          <div className="hud-panel relative mt-3 flex w-[300px] items-center gap-2.5 px-3 py-1.5 sm:w-[360px]">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />
            <span className="min-w-0 flex-1 truncate font-ui text-[12px] font-medium text-fg">{hud.event.name}</span>
            <span className="font-mono text-[12px] text-danger">{Math.ceil(hud.event.remaining)}s</span>
            <span className="absolute inset-x-0 bottom-0 h-px bg-fg-3/30"><span className="block h-full bg-danger" style={{ width: `${(1 - hud.event.remaining / Math.max(0.1, hud.event.total)) * 100}%` }} /></span>
          </div>
        )}
        {boss && (
          <div className="mt-3 w-[320px] sm:w-[420px]">
            <div className="flex items-center justify-between font-display text-[12px] font-semibold uppercase tracking-[0.16em]">
              <span className="truncate text-fg">{boss.name}<span className="text-fg-2"> · {boss.variant}</span>{boss.enraged && !boss.overdrive && <span className="ml-2 animate-pulse-soft text-danger">Enraged</span>}</span>
              <span className="shrink-0 font-mono text-[12px] tracking-normal text-fg-2">{Math.max(0, Math.round((boss.hp / boss.maxHp) * 100))}%</span>
            </div>
            <div className="mt-1.5 h-[6px] w-full rounded-[1px] bg-fg-3/25">
              <div className="h-full rounded-[1px] bg-danger transition-[width] duration-200 ease-telemetry" style={{ width: `${Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100))}%` }} />
            </div>
            <div className="mt-1.5 flex items-center gap-2 font-mono text-[11px]">
              {boss.overdrive ? (
                <span className="font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-danger">Overdrive</span>
              ) : (
                <><span className="font-ui text-[11px] text-fg-3">Overdrive dalam</span><span className={boss.timer < 10 ? 'text-danger' : 'text-fg-2'}>{boss.timer.toFixed(0)}s</span></>
              )}
              <span className="h-[2px] flex-1 rounded-[1px] bg-fg-3/25"><span className="block h-full rounded-[1px] bg-danger/80" style={{ width: `${boss.overdrive ? 100 : Math.min(100, (boss.timer / Math.max(1, boss.timerMax)) * 100)}%` }} /></span>
            </div>
          </div>
        )}
      </div>

      {/* kanan-atas: koin run ini */}
      <div className="absolute right-4 top-4 flex items-center gap-2">
        <CoinIcon size={16} />
        <span className="font-mono text-[20px] text-coin">{fmt(hud.coins)}</span>
      </div>

      {/* kiri-bawah (desktop): skill radial + keycap E, dash keycap SHIFT */}
      {!touch && (
        <div className="absolute bottom-4 left-4 flex items-end gap-4">
          <SkillModule ratio={skillRatio} active={hud.skillActive > 0} ready={hud.skillCd <= 0} name={shortSkill} skillId={game.shipDef.skill.id} />
          <div className="mb-[30px] flex flex-col items-start gap-1.5">
            <div className="flex items-center gap-2"><KeyCap>Shift</KeyCap><span className="hud-label">Dash</span></div>
            <span className="block h-[2px] w-[76px] rounded-[1px] bg-fg-3/25"><span className="block h-full rounded-[1px] bg-accent" style={{ width: `${Math.max(0, Math.min(100, dashRatio * 100))}%` }} /></span>
          </div>
        </div>
      )}

      {/* kanan-bawah: strip ikon buff (persegi / lingkaran / belah ketupat) */}
      <BuffStrip buffs={hud.buffs} touch={touch} />

      {/* umpan balik warp: garis kecepatan di tepi layar (aksen via token, bukan hex lepas) */}
      {hud.speedLine > 0.3 && <div className="pointer-events-none absolute inset-0" style={{ boxShadow: `inset 0 0 ${80 * hud.speedLine}px color-mix(in srgb, var(--accent-primary) ${Math.round(30 * hud.speedLine)}%, transparent)` }} />}
      {touch && <TouchControls skillRatio={skillRatio} dashRatio={dashRatio} skillReady={hud.skillCd <= 0} skillActive={hud.skillActive > 0} />}
    </div>
  );
}

// ── touch controls: left joystick, right skill/dash ─────────────────────────
function TouchControls({ skillRatio, dashRatio, skillReady, skillActive }: { skillRatio: number; dashRatio: number; skillReady: boolean; skillActive: boolean }) {
  const zone = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const idRef = useRef<number | null>(null);
  const R = 48;
  const origin = useRef<{ ox: number; oy: number } | null>(null);
  const start = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (idRef.current !== null) return;
    e.preventDefault();
    idRef.current = e.pointerId;
    const rect = zone.current!.getBoundingClientRect();
    const o = { ox: e.clientX - rect.left, oy: e.clientY - rect.top };
    origin.current = o;
    setKnob({ x: o.ox, y: o.oy, ...o });
    try { zone.current!.setPointerCapture(e.pointerId); } catch { /* synthetic / already released pointer */ }
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const o = origin.current;
    if (idRef.current !== e.pointerId || !o) return;
    const rect = zone.current!.getBoundingClientRect();
    let dx = e.clientX - rect.left - o.ox, dy = e.clientY - rect.top - o.oy;
    const l = Math.hypot(dx, dy);
    if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; }
    game.setTouchAxis(dx / R, -dy / R);
    setKnob({ x: o.ox + dx, y: o.oy + dy, ox: o.ox, oy: o.oy });
  };
  const end = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (idRef.current !== e.pointerId) return;
    idRef.current = null;
    origin.current = null;
    setKnob(null);
    game.setTouchAxis(0, 0);
  };
  // unmount (pause, death, revive): the stick is gone — release the axis too, or the ship would keep drifting
  useEffect(() => { game.setTouchFire(true); return () => { game.setTouchFire(false); game.setTouchAxis(0, 0); }; }, []);
  return (
    <div className="absolute inset-0 z-30">
      <div ref={zone} className="pointer-events-auto absolute bottom-0 left-0 h-[62%] w-[55%] touch-none" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        <div className="absolute bottom-8 left-6 h-32 w-32 rounded-full border border-line-strong bg-surface-alpha" />
        {knob && <div className="absolute h-16 w-16 rounded-full border border-accent bg-accent/25" style={{ left: knob.x - 32, top: knob.y - 32 }} />}
      </div>
      <div className="pointer-events-auto absolute bottom-8 right-6 flex flex-col items-center gap-3">
        <TouchAction color={C.sit} label="DASH" size={60} ratio={dashRatio} onTap={() => game.triggerDash()}><Gauge size={20} /></TouchAction>
        <TouchAction color={C.accent} label="SKILL" size={88} ratio={skillRatio} ready={skillReady} active={skillActive} onTap={() => game.triggerSkill()}><Zap size={26} /></TouchAction>
      </div>
    </div>
  );
}

function TouchAction({ children, color, label, size, onTap, ratio = 1, ready = true, active = false }: { children: ReactNode; color: string; label: string; size: number; onTap: () => void; ratio?: number; ready?: boolean; active?: boolean }) {
  const [pressed, setPressed] = useState(false);
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const off = c * (1 - Math.max(0, Math.min(1, ratio)));
  return (
    <button
      type="button"
      onPointerDown={(e) => { e.preventDefault(); setPressed(true); onTap(); }}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      aria-label={label}
      className={`relative flex touch-none cursor-pointer flex-col items-center justify-center rounded-full border transition-colors duration-150 ease-telemetry ${pressed ? 'brightness-125' : ''}`}
      style={{ width: size, height: size, borderColor: color, background: 'var(--bg-surface-alpha)', color }}
    >
      <svg width={size} height={size} className="pointer-events-none absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={active ? C.fg : color} strokeWidth={2.5} strokeLinecap="butt" strokeDasharray={c} strokeDashoffset={off} style={{ opacity: ready || active ? 0.4 : 0.95, transition: 'stroke-dashoffset 90ms linear' }} />
      </svg>
      {children}
      <span className="mt-0.5 font-display text-[11px] font-semibold uppercase tracking-[0.14em]">{label}</span>
    </button>
  );
}
