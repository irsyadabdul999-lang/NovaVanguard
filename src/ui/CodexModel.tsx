import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Hand, RotateCcw, ScanLine } from 'lucide-react';
import { CodexViewer, type GallerySources } from '../game/CodexGallery';
import { game } from '../game/instance';
import { useCodexThumb } from './CodexThumb';
import { IconButton, StageFrame } from './primitives';

/** Model 3D langsung entri Katalog di atas cincin turntable: drag = putar, wheel / pinch = zoom (kontrol Hangar),
 *  diam = putar pelan. `holo` menampilkan hologram kapal terkunci untuk rintangan yang belum ditemukan.
 *  `tier` = tier MK bos yang ditampilkan (jumlah titik lemahnya mengikuti tier; bukan bos: abaikan).
 *  Bila WebGL tidak tersedia, mundur ke gambar snapshot, lalu ke ikon. */
export function CodexModel({ id, holo, tier = 1, className = '', children }: { id: string; holo: boolean; tier?: number; className?: string; children?: ReactNode }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<CodexViewer | null>(null);
  const [live, setLive] = useState(false);   // viewer created
  const [failed, setFailed] = useState(false); // WebGL unavailable → picture fallback
  const sources = useRef<GallerySources>({ obstacles: game.obstacles, pickups: game.pickups }).current;
  const picture = useCodexThumb(failed ? id : null, holo);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let viewer: CodexViewer | null = null;
    try {
      viewer = new CodexViewer(host, sources);
      viewerRef.current = viewer;
      setLive(true);
    } catch (err) {
      console.warn('[Codex] 3D viewer unavailable on this device — showing the picture instead', err);
      setFailed(true);
      return;
    }
    return () => { viewer?.dispose(); viewerRef.current = null; setLive(false); };
  }, [sources]);

  useEffect(() => { viewerRef.current?.show(id, holo, tier); }, [id, holo, tier]);

  return (
    <div className={`relative overflow-hidden rounded-panel border border-hairline bg-canvas ${className}`}>
      {/* panggung terbuka: bingkai calibration ticks redup di 4 sudut */}
      <StageFrame inset={12} />
      <div ref={hostRef} className="absolute inset-0" style={{ cursor: 'grab' }} />
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center">
          {picture ? <img src={picture} alt="" draggable={false} className="h-full w-full object-contain p-6" /> : <ScanLine size={40} className="animate-pulse-soft text-accent/70" />}
        </div>
      )}
      {holo && <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-[2px] border border-accent/40 bg-surface px-2 py-1 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Hologram</span>}
      {children}
      {/* kontrol — tidak pernah mengganggu drag: berada di lapisan atas dan menghentikan pointer event-nya sendiri */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 p-3">
        <span className="inline-flex items-center gap-1.5 font-ui text-[11px] text-fg-3">
          <Hand size={12} /> <span className="sm:hidden">Drag: putar · Cubit: zoom</span><span className="hidden sm:inline">Drag: Putar · Scroll: Zoom</span>
        </span>
        {live && (
          <IconButton
            label="Kembalikan kamera ke posisi awal" size={32} silent
            onClick={() => { game.audio.playUiClick(); viewerRef.current?.reset(); }}
            className="pointer-events-auto border-line-strong bg-surface"
          ><RotateCcw size={14} /></IconButton>
        )}
      </div>
    </div>
  );
}
