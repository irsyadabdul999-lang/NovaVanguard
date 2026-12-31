import { type ButtonHTMLAttributes, type ReactNode, useEffect } from 'react';
import { Lock, X } from 'lucide-react';
import { game } from '../game/instance';

// ── format angka (id-ID: 49.820 · 4:12 · 30 Des) ─────────────────────────────
export function fmt(n: number): string { return Math.floor(n).toLocaleString('id-ID'); }
export function fmtTime(s: number): string {
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}
export function fmtDate(ts: number): string {
  return new Date(ts).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}
/** rasio 0..1 → persen 0..100. Tidak pernah melewati 100 (progress bar unlock, kontrak, dsb.) */
export function clampPct(ratio: number): number {
  return Number.isFinite(ratio) ? Math.min(100, Math.max(0, ratio * 100)) : 0;
}

// ── tombol ───────────────────────────────────────────────────────────────────
type Variant = 'cta' | 'cta-outline' | 'outline' | 'danger' | 'quiet';
type Size = 'sm' | 'md' | 'lg';
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  full?: boolean;
  /** tanpa suara UI (mis. tombol di dalam HUD yang sudah bersuara sendiri) */
  silent?: boolean;
  /** label huruf besar + font display (default). `false` = Title case + font UI (tombol sekunder: Batal, Salin) */
  upper?: boolean;
}
const SIZE: Record<Size, string> = {
  sm: 'h-8 gap-1.5 px-3 text-[13px]', md: 'h-11 gap-2 px-5 text-[15px]', lg: 'h-12 gap-2.5 px-6 text-[16px]',
};
const FACE_UPPER = 'font-display font-semibold uppercase tracking-[0.14em]';
const FACE_PLAIN = 'font-ui font-medium tracking-normal';
const SKIN: Record<Variant, string> = {
  cta: 'cta bg-accent text-on-accent hover:bg-accent-hover active:bg-accent',
  'cta-outline': 'cta cta-outline text-coin',
  outline: 'rounded-chip border border-line-strong bg-transparent text-fg hover:bg-elevated hover:text-fg active:bg-elevated',
  danger: 'rounded-chip border border-danger/60 bg-transparent text-danger hover:bg-danger/10 active:bg-danger/15',
  quiet: 'rounded-chip bg-transparent text-fg-2 hover:bg-elevated hover:text-fg active:bg-elevated',
};

export function GameButton({ variant = 'cta', size = 'md', icon, full, silent, upper = true, className = '', children, onClick, type = 'button', ...rest }: BtnProps) {
  const chamfer = variant === 'cta' || variant === 'cta-outline';
  const face = `${upper ? FACE_UPPER : FACE_PLAIN} ${SIZE[size]}`;
  return (
    <button
      type={type} {...rest}
      onClick={(e) => { if (!silent) game.audio.playUiClick(); onClick?.(e); }}
      onMouseEnter={() => { if (!silent) game.audio.playUiHover(); }}
      className={`inline-flex cursor-pointer items-center justify-center whitespace-nowrap transition-[background-color,color,border-color] duration-150 ease-telemetry disabled:cursor-not-allowed disabled:opacity-45 ${face} ${SKIN[variant]} ${full ? 'w-full' : ''} ${className}`}
    >
      {chamfer
        ? <>{variant === 'cta-outline' && <span className="cta-fill" aria-hidden="true" />}<span className="cta-label">{icon}{children}</span></>
        : <>{icon}{children}</>}
    </button>
  );
}

export function IconButton({ label, children, onClick, active = false, size = 36, className = '', silent = false, disabled = false }: {
  label: string; children: ReactNode; onClick: () => void; active?: boolean; size?: number; className?: string; silent?: boolean; disabled?: boolean;
}) {
  return (
    <button
      type="button" title={label} aria-label={label} aria-pressed={active} disabled={disabled}
      onClick={() => { if (!silent) game.audio.playUiClick(); onClick(); }}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-chip border border-hairline text-fg-2 transition-colors duration-150 ease-telemetry hover:border-line-strong hover:bg-elevated hover:text-fg active:bg-elevated disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-hairline disabled:hover:bg-transparent disabled:hover:text-fg-2 ${active ? 'border-line-strong bg-elevated text-fg' : ''} ${className}`}
      style={{ width: size, height: size }}
    >
      {children}
    </button>
  );
}

/** tombol teks sekunder (Salin, Reset Warna, Ke Hangar →) */
export function TextButton({ onClick, icon, className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: ReactNode }) {
  return (
    <button type="button" {...rest}
      onClick={(e) => { game.audio.playUiClick(); onClick?.(e); }}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-chip font-ui text-[13px] font-medium text-fg-2 transition-colors duration-150 ease-telemetry hover:bg-elevated hover:text-fg active:bg-elevated ${className}`}
    >{icon}{children}</button>
  );
}

// ── tab underline ────────────────────────────────────────────────────────────
export function Tabs<T extends string>({ value, onChange, items, className = '', size = 'md' }: {
  value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[]; className?: string; size?: 'sm' | 'md';
}) {
  return (
    <div role="tablist" className={`flex items-center gap-5 ${className}`}>
      {items.map((it) => {
        const on = it.value === value;
        return (
          <button
            key={it.value} type="button" role="tab" aria-selected={on}
            onClick={() => { if (!on) { game.audio.playUiClick(); onChange(it.value); } }}
            className={`-mb-px flex cursor-pointer items-center gap-1.5 border-b-2 transition-colors duration-150 ease-telemetry ${
              on ? 'border-accent text-fg' : 'border-transparent text-fg-3 hover:text-fg-2'
            } ${size === 'sm' ? 'h-9 font-ui text-[13px] font-medium' : 'h-12 font-display text-[15px] font-semibold uppercase tracking-[0.1em]'}`}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, className = '' }: {
  value: T; options: { value: T; label: string; /** the option exists but its content is still locked (small lock glyph, muted) */ locked?: boolean }[];
  onChange: (v: T) => void; className?: string;
}) {
  return (
    <div role="radiogroup" className={`inline-flex rounded-chip border border-hairline bg-canvas/70 p-[2px] ${className}`}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)} type="button" role="radio" aria-checked={on} aria-label={o.locked ? `${o.label} (terkunci)` : undefined}
            onClick={() => { if (!on) { game.audio.playUiClick(); onChange(o.value); } }}
            className={`inline-flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[2px] px-3 font-ui text-[13px] transition-colors duration-150 ease-telemetry ${
              on ? 'bg-elevated font-medium text-fg shadow-[inset_0_0_0_1px_var(--border-strong)]' : o.locked ? 'text-fg-3/80 hover:text-fg-2' : 'text-fg-3 hover:text-fg-2'
            }`}
          >{o.locked && <Lock size={11} className={on ? 'text-fg-2' : 'opacity-80'} aria-hidden="true" />}{o.label}</button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; /** hanya aria-label (nama baris sudah tercetak di sampingnya) */ label?: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label}
      onClick={() => { game.audio.playUiClick(); onChange(!checked); }}
      className="inline-flex h-9 cursor-pointer items-center"
    >
      <span className={`relative inline-block h-5 w-9 rounded-chip border transition-colors duration-150 ease-telemetry ${checked ? 'border-accent bg-accent' : 'border-line-strong bg-elevated'}`}>
        <span className={`absolute top-[2px] h-[14px] w-[14px] rounded-[2px] transition-transform duration-150 ease-telemetry ${checked ? 'translate-x-[18px] bg-on-accent' : 'translate-x-[2px] bg-fg-2'}`} />
      </span>
    </button>
  );
}

export function Slider({ value, min, max, step, onChange, label }: {
  value: number; min: number; max: number; step: number; onChange: (v: number) => void; label?: string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      style={{ ['--pct' as string]: `${pct}%` }} />
  );
}

// ── modal ────────────────────────────────────────────────────────────────────
export function Modal({ open, onClose, children, width = 'max-w-2xl', className = '', labelledBy }: {
  open: boolean; onClose: () => void; children: ReactNode; width?: string; className?: string; labelledBy?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => { if (e.code === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-2 sm:p-6"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby={labelledBy}
        className={`panel animate-rise flex max-h-[calc(100dvh-16px)] w-full flex-col overflow-hidden sm:max-h-[92vh] ${width} ${className}`}
      >{children}</div>
    </div>
  );
}

export function ModalHeader({ title, count, onClose, id }: { title: string; count?: ReactNode; onClose: () => void; id?: string }) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-4 border-b border-hairline pl-5 pr-3">
      <h2 id={id} className="font-display text-[16px] font-semibold uppercase tracking-[0.18em] text-fg">{title}</h2>
      {count && <span className="ml-auto font-mono text-[13px] text-fg-2">{count}</span>}
      <IconButton label="Tutup" size={32} onClick={onClose} silent className="ml-auto"><X size={16} /></IconButton>
    </div>
  );
}

// ── elemen kecil ─────────────────────────────────────────────────────────────
export function KeyCap({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-[2px] border border-line-strong bg-elevated px-1.5 font-mono text-[11px] font-medium leading-none text-fg shadow-[inset_0_-1px_0_rgba(0,0,0,0.55)]">
      {children}
    </kbd>
  );
}

export function CoinIcon({ size = 14, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`relative inline-block shrink-0 rounded-full bg-coin ${className}`} style={{ width: size, height: size }} aria-hidden="true">
      <span className="absolute inset-[24%] rounded-full border border-on-accent/40" />
    </span>
  );
}

export function ProgressBar({ pct, color = 'var(--accent-primary)', className = '' }: { pct: number; color?: string; className?: string }) {
  const w = Math.min(100, Math.max(0, pct));
  return (
    <div className={`h-1 overflow-hidden rounded-[1px] bg-fg-3/25 ${className}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(w)}>
      <div className="h-full transition-[width] duration-300 ease-telemetry" style={{ width: `${w}%`, background: color }} />
    </div>
  );
}

/** emblem compass NOVA VANGUARD */
export function Emblem({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} fill="none" stroke="currentColor" strokeWidth={1.4} aria-hidden="true">
      <circle cx="12" cy="12" r="9.2" strokeOpacity={0.45} />
      <path d="M12 3.5 L13.9 10.1 L20.5 12 L13.9 13.9 L12 20.5 L10.1 13.9 L3.5 12 L10.1 10.1 Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function Brand({ subtitle, compact = false, className = '' }: { subtitle?: string; compact?: boolean; className?: string }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <Emblem size={compact ? 22 : 26} className="shrink-0 text-accent" />
      <div className="leading-none">
        <div className="whitespace-nowrap font-display text-[16px] font-bold uppercase leading-none tracking-[0.14em] text-fg sm:text-[18px]">Nova Vanguard</div>
        {subtitle && !compact && <div className="mt-1 whitespace-nowrap font-display text-[11px] font-semibold uppercase tracking-[0.18em] text-fg-3">{subtitle}</div>}
      </div>
    </div>
  );
}

/** Corner calibration ticks 1px — hanya untuk bingkai viewport model 3D (Hangar & Inspektor) */
export function StageFrame({ className = '', inset = 0 }: { className?: string; inset?: number }) {
  const corner = 'pointer-events-none absolute h-3 w-3 border-accent/45';
  const mid = 'pointer-events-none absolute bg-accent/35';
  return (
    <div className={`pointer-events-none absolute ${className}`} style={{ inset }} aria-hidden="true">
      <span className={`${corner} left-0 top-0 border-l border-t`} />
      <span className={`${corner} right-0 top-0 border-r border-t`} />
      <span className={`${corner} bottom-0 left-0 border-b border-l`} />
      <span className={`${corner} bottom-0 right-0 border-b border-r`} />
      <span className={`${mid} left-1/2 top-0 h-2 w-px -translate-x-1/2`} />
      <span className={`${mid} bottom-0 left-1/2 h-2 w-px -translate-x-1/2`} />
      <span className={`${mid} left-0 top-1/2 h-px w-2 -translate-y-1/2`} />
      <span className={`${mid} right-0 top-1/2 h-px w-2 -translate-y-1/2`} />
    </div>
  );
}
