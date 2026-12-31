// Shared world constants & tiny math helpers (no Three.js dependency for tree-shaking friendliness)
export const BOUND_X = 15;        // play-area half width  (x)
export const BOUND_Y = 7;         // play-area half height (y)
export const SPAWN_Z = -210;     // where obstacles are born
export const DESPAWN_Z = 16;     // where obstacles die
export const BASE_SPEED = 24;    // world scroll units / second at start
export const MAX_SPEED = 46;    // world scroll at late game
export const DT_MAX = 0.05;     // clamped deltaTime
export const HUD_HZ = 12;        // HUD update throttle

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** frame-rate independent exponential smoothing */
export const damp = (a: number, b: number, lambda: number, dt: number): number => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const rand = (a: number, b: number): number => a + Math.random() * (b - a);
export const randInt = (a: number, b: number): number => Math.floor(rand(a, b + 1));
export const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
export const dist2 = (ax: number, ay: number, bx: number, by: number): number => Math.hypot(ax - bx, ay - by);
export const angleLerp = (a: number, b: number, t: number): number => {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};
export const formatTime = (s: number): string => {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
};
export const formatNumber = (n: number): string => Math.floor(n).toLocaleString('id-ID');
