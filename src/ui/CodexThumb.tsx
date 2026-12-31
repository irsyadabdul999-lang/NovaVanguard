import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { codexThumbs } from '../game/CodexGallery';

/** Snapshot of a Codex model (hazard / `boss:<id>` / `buff:<id>`), photographed in the background from the
 *  real 3D model. Returns null until it is ready — callers show an icon fallback meanwhile. */
export function useCodexThumb(key: string | null, holo = false): string | null {
  const src = useSyncExternalStore(codexThumbs.subscribe, () => (key ? codexThumbs.get(key, holo) : null));
  useEffect(() => { if (key) codexThumbs.request(key, holo); }, [key, holo]);
  return src;
}

export function CodexThumb({ id, holo = false, size, className = '', fallback }: {
  id: string; holo?: boolean; size?: number | string; className?: string; fallback: ReactNode;
}) {
  const src = useCodexThumb(id, holo);
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden ${className}`}
      style={size !== undefined ? { width: size, height: size } : undefined}
    >
      {src ? <img src={src} alt="" draggable={false} className="pointer-events-none h-full w-full select-none object-contain" /> : fallback}
    </span>
  );
}
