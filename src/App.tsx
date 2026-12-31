import { Component, useCallback, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { AlertTriangle, RotateCcw, X } from 'lucide-react';
import type { AchievementDef, EngineMode, FloatText, HudSnapshot, ScanInfo, ShipColorsTuple, ShipId } from './types';
import type { DebriefMeta } from './game/GameEngine';
import { useSave } from './game/Save';
import { dismissToast, game, pushToast, useToasts, type Toast } from './game/instance';
import { Hangar } from './ui/Hangar';
import { Hud, Overlays, type FlashKind } from './ui/Hud';
import { Debrief, PauseMenu, ReviveOffer } from './ui/Screens';
import { Emblem, fmt } from './ui/primitives';

const TOAST_COLOR: Record<Toast['kind'], string> = {
  ok: 'var(--sem-permanent)', warn: 'var(--sem-danger)', achievement: 'var(--sem-coin)', info: 'var(--accent-primary)',
};

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error): { error: Error | null } { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo): void { console.error('NOVA VANGUARD runtime error:', error, info); }
  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="panel w-full max-w-md p-6 text-center">
          <AlertTriangle size={32} className="mx-auto mb-3 text-coin" />
          <h1 className="font-display text-[20px] font-bold uppercase tracking-[0.14em] text-fg">Gangguan Sistem</h1>
          <p className="mt-2 text-[14px] leading-snug text-fg-2">Terjadi kesalahan saat menjalankan simulasi. Progresmu tersimpan aman.</p>
          <p className="mt-3 break-words rounded-[2px] border border-hairline bg-elevated p-2 font-mono text-[11px] text-danger">{this.state.error.message}</p>
          <button type="button" onClick={() => location.reload()}
            className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-[2px] border border-line-strong bg-elevated px-4 font-ui text-[13px] font-medium text-fg transition-colors hover:bg-accent hover:text-on-accent"
          ><RotateCcw size={15} /> Muat Ulang</button>
        </div>
      </div>
    );
  }
}

/** strip matte tipis + hairline + titik aksen — achievement toast & pesan sistem */
function ToastStack(): ReactNode {
  const toasts = useToasts();
  return (
    <div className="pointer-events-none fixed right-3 top-[4.5rem] z-[60] flex w-[min(92vw,340px)] flex-col gap-2 sm:right-4 sm:top-20">
      {toasts.map((t) => (
        <div key={t.id} className="panel animate-slide-in pointer-events-auto relative flex items-start gap-3 py-2.5 pl-4 pr-2">
          <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: TOAST_COLOR[t.kind] }} />
          <div className="min-w-0 flex-1">
            {t.title && <div className="font-display text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: TOAST_COLOR[t.kind] }}>{t.title}</div>}
            <div className="text-[13px] leading-snug text-fg">{t.msg}</div>
          </div>
          <button type="button" onClick={() => dismissToast(t.id)} aria-label="Tutup pesan" className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[2px] text-fg-3 transition-colors hover:bg-elevated hover:text-fg"><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const save = useSave();
  const [mode, setMode] = useState<EngineMode>('boot');
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [floats, setFloats] = useState<FloatText[]>([]);
  const [flash, setFlash] = useState<{ id: number; kind: FlashKind } | null>(null);
  const [debrief, setDebrief] = useState<{ run: Parameters<typeof Debrief>[0]['run']; meta: DebriefMeta } | null>(null);
  const [revive, setRevive] = useState<number | null>(null);
  const [scan, setScan] = useState<ScanInfo | null>(null);
  /** kapal yang ditampilkan Hangar saat berikutnya dibuka (dari “Ke Hangar →” di Ringkasan Progres) */
  const [hangarFocus, setHangarFocus] = useState<ShipId | null>(null);
  const floatTimers = useRef<number[]>([]);

  const onLaunch = useCallback((id: ShipId, colors: ShipColorsTuple) => { game.launch(id, colors); }, []);
  const toHangar = useCallback((focus?: ShipId) => { setHangarFocus(focus ?? null); game.quitToHangar(); }, []);
  const restart = useCallback(() => { game.restart(); }, []);
  const resume = useCallback(() => { game.resume(); }, []);
  const doRevive = useCallback(() => { game.revive(); }, []);
  const endRun = useCallback(() => { game.endRun(); }, []);
  const quitRun = useCallback(() => { game.abortRun('aborted'); }, []);
  const abortRestart = useCallback(() => { game.abortRun('restart'); }, []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    game.setCallbacks({
      onHud: setHud,
      onMode: setMode,
      onFloat: (f) => {
        setFloats((p) => [...p.slice(-14), f]);
        const t = window.setTimeout(() => setFloats((p) => p.filter((x) => x.id !== f.id)), 1200);
        floatTimers.current.push(t);
      },
      onFlash: (kind) => {
        const id = performance.now() + Math.random();
        setFlash({ id, kind });
        window.setTimeout(() => setFlash((f) => (f && f.id === id ? null : f)), 480);
      },
      onAchievement: (a: AchievementDef) => { pushToast(`${a.name} terbuka · klaim +${fmt(a.reward)} koin`, 'achievement', 'Achievement'); },
      onToast: (msg, kind) => pushToast(msg, kind ?? 'info'),
      onReviveOffer: (s) => { setRevive(s); setDebrief(null); },
      onDebrief: (run, meta) => { setRevive(null); setScan(null); setDebrief({ run, meta }); },
      // flushSync: the lock box must sit where the engine projects it *this* frame (a deferred render would lag the WebGL frame)
      onScan: (s) => { flushSync(() => setScan(s)); },
    });
    game.attach(el);
    game.applySettings(save.settings);
    const ship: ShipId = save.unlocked.includes(save.selectedShip) ? save.selectedShip : 'vanguard';
    game.showHangar(ship, save.colors[ship], !save.unlocked.includes(ship));
    const noCtx = (e: MouseEvent): void => { if (game.mode !== 'hangar' && game.mode !== 'debrief') e.preventDefault(); };
    window.addEventListener('contextmenu', noCtx);
    return () => {
      window.removeEventListener('contextmenu', noCtx);
      game.detach();
      floatTimers.current.forEach((t) => clearTimeout(t));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { game.applySettings(save.settings); }, [save.settings]);
  useEffect(() => { if (mode === 'hangar') { setDebrief(null); setRevive(null); setFloats([]); setScan(null); } }, [mode]);
  useEffect(() => { if (mode !== 'playing') setScan(null); }, [mode]);

  const inGame = mode === 'playing' || mode === 'launching' || mode === 'dying' || mode === 'revive';

  return (
    <ErrorBoundary>
      <div className="relative h-full w-full overflow-hidden bg-canvas text-fg">
        <div ref={host} className="absolute inset-0" />
        {mode === 'boot' && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-canvas">
            <Emblem size={40} className="text-accent" />
            <div className="font-display text-[22px] font-bold uppercase tracking-[0.3em] text-fg">Nova Vanguard</div>
            <div className="h-[3px] w-40 overflow-hidden rounded-[1px] bg-fg-3/25"><div className="h-full w-1/2 animate-pulse-soft bg-accent" /></div>
            <div className="font-display text-[11px] font-semibold uppercase tracking-[0.24em] text-fg-3">Menginisialisasi sistem…</div>
          </div>
        )}
        {mode === 'hangar' && <Hangar onLaunch={onLaunch} initialShip={hangarFocus} />}
        {inGame && hud && <Hud hud={hud} scan={scan} onPause={() => game.pause()} />}
        {(inGame || mode === 'paused') && <Overlays floats={floats} flash={flash} lowHp={!!hud && hud.lowHp && mode === 'playing'} />}
        {mode === 'paused' && <PauseMenu onResume={resume} onRestart={abortRestart} onQuit={quitRun} />}
        {mode === 'revive' && <ReviveOffer seconds={revive ?? 6} onRevive={doRevive} onEnd={endRun} />}
        {mode === 'debrief' && debrief && <Debrief run={debrief.run} meta={debrief.meta} onRetry={restart} onHangar={toHangar} />}
        <ToastStack />
      </div>
    </ErrorBoundary>
  );
}
