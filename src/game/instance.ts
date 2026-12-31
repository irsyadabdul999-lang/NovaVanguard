import { GameEngine } from './GameEngine';
import { useSyncExternalStore } from 'react';

/** Single engine instance for the whole app (renderer, scene, audio, loop). */
export const game = new GameEngine();

// QA / diagnostics handle (read-only use; not part of gameplay)
if (typeof window !== 'undefined') (window as unknown as { __nv?: GameEngine }).__nv = game;

// ── toast store ────────────────────────────────────────────────────────────
export type ToastKind = 'info' | 'ok' | 'warn' | 'achievement';
export interface Toast { id: number; msg: string; kind: ToastKind; title?: string }
let toasts: Toast[] = [];
let seq = 1;
const listeners = new Set<() => void>();
const emit = (): void => listeners.forEach((l) => l());

export function pushToast(msg: string, kind: ToastKind = 'info', title?: string, ms = 3200): void {
  const t: Toast = { id: seq++, msg, kind, title };
  toasts = [...toasts.slice(-3), t];
  emit();
  window.setTimeout(() => { toasts = toasts.filter((x) => x.id !== t.id); emit(); }, ms);
}
export function dismissToast(id: number): void {
  toasts = toasts.filter((x) => x.id !== id);
  emit();
}
export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (cb) => { const l = () => cb(); listeners.add(l); return () => { listeners.delete(l); }; },
    () => toasts,
    () => toasts,
  );
}
