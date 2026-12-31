import { clamp } from './constants';

export type Action = 'skill' | 'dash' | 'pause' | 'fireStart' | 'fireStop' | 'confirm';

/**
 * Unified input: keyboard (WASD / arrows / space / E,Q / shift / P, Esc),
 * mouse on the canvas (left = fire, right = skill), touch axis injected by UI.
 */
export class Input {
  private keys = new Set<string>();
  private queue: Action[] = [];
  private mouseFire = false;
  private touchAxis = { x: 0, y: 0 };
  private touchFire = false;
  /** when true, game keys prevent default (no page scroll) */
  capture = false;
  private target: HTMLElement | null = null;
  private onKey = (e: KeyboardEvent, down: boolean): void => {
    const code = e.code;
    const gameKey =
      code === 'Space' || code.startsWith('Arrow') || code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
      code === 'KeyE' || code === 'KeyQ' || code === 'KeyP' || code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Escape' ||
      code === 'Enter' || code === 'NumpadEnter';
    if (this.capture && gameKey && code !== 'Escape' && code !== 'KeyP') {
      // allow pause keys to reach browser (Esc) but still track them
      e.preventDefault();
    }
    if (e.repeat) return;
    if (down) {
      this.keys.add(code);
      if (code === 'KeyE' || code === 'KeyQ') this.queue.push('skill');
      if (code === 'ShiftLeft' || code === 'ShiftRight') this.queue.push('dash');
      if (code === 'KeyP' || code === 'Escape') this.queue.push('pause');
      if (code === 'Space') this.queue.push('fireStart');
      if (code === 'Space' || code === 'Enter' || code === 'NumpadEnter') this.queue.push('confirm'); // Tactical Scan skip
    } else {
      this.keys.delete(code);
      if (code === 'Space') this.queue.push('fireStop');
    }
  };
  private onKeyDown = (e: KeyboardEvent): void => this.onKey(e, true);
  private onKeyUp = (e: KeyboardEvent): void => this.onKey(e, false);
  private onMouse = (e: MouseEvent, down: boolean): void => {
    if (!this.capture) return;
    if (e.button === 0) {
      this.mouseFire = down;
      this.queue.push(down ? 'fireStart' : 'fireStop');
    } else if (e.button === 2 && down) {
      this.queue.push('skill');
    }
  };
  private onPointerDown = (e: MouseEvent): void => this.onMouse(e, true);
  private onPointerUp = (e: MouseEvent): void => this.onMouse(e, false);
  private onBlur = (): void => {
    this.keys.clear();
    this.mouseFire = false;
    this.touchFire = false;
  };
  private onContext = (e: Event): void => {
    if (this.capture) e.preventDefault();
  };

  attach(target: HTMLElement): void {
    this.target = target;
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    target.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
    target.addEventListener('contextmenu', this.onContext);
  }

  detach(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.target?.removeEventListener('pointerdown', this.onPointerDown);
    this.target?.removeEventListener('contextmenu', this.onContext);
    this.target = null;
    this.keys.clear();
  }

  getAxis(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    const tx = this.touchAxis.x;
    const ty = this.touchAxis.y;
    if (tx !== 0 || ty !== 0) return { x: clamp(tx, -1, 1), y: clamp(ty, -1, 1) };
    return { x, y };
  }

  /** virtual-stick axis; a small dead zone keeps a resting thumb from nudging the ship sideways */
  setTouchAxis(x: number, y: number): void {
    const dz = 0.12;
    this.touchAxis.x = Math.abs(x) < dz ? 0 : Math.sign(x) * Math.min(1, (Math.abs(x) - dz) / (1 - dz));
    this.touchAxis.y = Math.abs(y) < dz ? 0 : Math.sign(y) * Math.min(1, (Math.abs(y) - dz) / (1 - dz));
  }

  setTouchFire(on: boolean): void {
    this.touchFire = on;
  }

  /** true while any "fire" source is held (space / mouse / touch) */
  fireHeld(): boolean {
    return this.keys.has('Space') || this.mouseFire || this.touchFire;
  }

  consume(): Action | null {
    return this.queue.shift() ?? null;
  }

  clearQueue(): void {
    this.queue.length = 0;
  }
}
