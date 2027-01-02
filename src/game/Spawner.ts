import type { ObstacleKind } from '../types';
import { getSector } from '../data/sectors';
import { BOSS_DEFS, ladderRungFor, type LadderRung } from '../data/bosses';
import { rand, randInt, pick, clamp } from './constants';
import type { GameEngine } from './GameEngine';
import { isScanned } from './Save';

export type WaveEventKind = 'meteorShower' | 'minefield' | 'twinSweep';
export interface WaveEvent { kind: WaveEventKind; name: string; remaining: number; total: number }

/** hard limits that keep the screen readable in long runs */
export const CAPS = {
  comet: 2,      // max Hyper-Comets on screen
  gate: 1,       // max Laser Gates (2 only during the Twin Laser Sweep event)
  mine: 4,
  drone: 6,      // incl. boss escorts (≈ 2 formations)
  total: 60,
};

const EVENT_NAMES: Record<WaveEventKind, string> = {
  meteorShower: 'Hujan Meteor Diagonal',
  minefield: 'Koridor Ranjau',
  twinSweep: 'Sapuan Laser Kembar',
};

/**
 * Wave director: decides what spawns and when.
 * Difficulty keeps rising (logarithmically) but every timer has a floor and every hazard a cap,
 * so nothing ever floods the screen — even in 10+ minute runs.
 */
export class Spawner {
  /** seconds into a sector before the ladder's first four fights arrive (sectors last 60 s, so there is room for the fight) */
  private static readonly BOSS_ENTRY = 30;
  /** minimum pause after a boss is destroyed before the next fight of the ladder shows up */
  private static readonly BOSS_BREATHER = 25;
  /** no NEW hazard kind is introduced this close to a boss launch (or while a boss is in play): a fresh hazard needs
   *  ≈ 2.5 s to reach scan range, and a boss arriving inside that window would take the scan slot — the hazard's
   *  call-out would then be skipped until its next appearance */
  private static readonly NEW_HAZARD_BOSS_HOLD = 6;
  private timer = 1.2;
  private gateTimer = 26;
  private cometTimer = 22;
  private droneTimer = 48;
  private anomalyTimer = 105;
  private bossAlive = false;
  private bossBreather = 0; // game time before which no boss spawns after the previous one was destroyed
  private quietUntil = 0; // no spawns (after boss / big events)
  // wave events
  private eventTimer = 150;  // first event at 2.5 min
  private event: WaveEvent | null = null;
  private eventTick = 0;
  private eventStep = 0;
  private safeLanes: number[] = [];
  private showerDir = 1;
  private showerX = 0;

  constructor(private engine: GameEngine) {}

  reset(): void {
    this.timer = 1.2;
    this.gateTimer = 26;
    this.cometTimer = 22;
    this.droneTimer = 72; // first Rogue Hunter Drones appear at ~72 s
    this.anomalyTimer = 105;
    this.bossAlive = false;
    this.bossBreather = 0;
    this.quietUntil = 0;
    this.eventTimer = 150;
    this.event = null;
    this.eventTick = 0;
    this.eventStep = 0;
  }

  /** difficulty 1 → ~2.9 at 5 min → ~3.6 at 10 min (keeps rising, never explodes) */
  static difficulty(t: number): number {
    return 1 + 1.15 * Math.log1p(t / 70);
  }

  /** seconds between regular spawns (floor 0.18 s) */
  static interval(t: number): number {
    return clamp(0.9 - 0.22 * Math.log1p(t / 60), 0.18, 0.9);
  }

  /** obstacle HP multiplier: 1 → ~2.1 at 5 min → ~2.35 at 10 min */
  static hpMult(t: number): number {
    return 1 + 0.6 * Math.log1p(t / 80);
  }

  /** enemy projectile speed multiplier (soft cap ~1.9) */
  static enemySpeed(t: number): number {
    return 1 + 0.3 * Math.log1p(t / 120);
  }

  /** world scroll speed with a soft cap at MAX_SPEED */
  static worldSpeed(t: number): number {
    return 24 + 22 * (1 - Math.exp(-t / 140));
  }

  static waveOf(t: number): number {
    return 1 + Math.floor(t / 20);
  }

  static sectorOf(t: number): number {
    return clamp(1 + Math.floor(t / 60), 1, 4);
  }

  get currentEvent(): WaveEvent | null { return this.event; }

  private launch(rung: LadderRung, t: number): void {
    const e = this.engine;
    this.bossAlive = true;
    e.spawnBoss({ variant: rung.variant, tier: rung.tier, rematch: rung.rematch });
    this.quietUntil = t + 3;
    if (this.event) this.endEvent(false);
  }

  // ── intro gating ──────────────────────────────────────────────────────────
  // After a Tactical Scan the engine holds new hazards back for a while (GameEngine.introGating). While
  // that window is open every slot that would introduce an unseen kind is swapped for a known hazard, so
  // the arena stays full and nothing new is wasted on a moment that cannot be scanned. The first slot
  // after the window closes introduces the new hazard and it is scanned on that very first appearance.

  /** known stand-ins, in order of preference. Rocks stand in for each other; specials fall back to a rock. */
  private static readonly STAND_IN: Record<ObstacleKind, ObstacleKind[]> = {
    rockL: ['rockM', 'rockS'], rockM: ['rockL', 'rockS'], rockS: ['rockM', 'rockL'],
    crystal: ['rockM', 'rockL', 'rockS'], magma: ['rockM', 'rockL', 'rockS'], iron: ['rockL', 'rockM', 'rockS'],
    mine: ['rockS', 'rockM'], satellite: ['rockL', 'rockM'], gate: ['rockM', 'rockL'], comet: ['rockS', 'rockM'],
    drone: ['rockM', 'rockS'], anomaly: ['rockM', 'rockL'], boss: ['rockM'],
  };

  /** the kind to actually spawn: unchanged when seen (or no window is open); otherwise the first known
   *  stand-in. A profile with nothing scanned yet gets the kind itself — there is no stand-in and the
   *  very first scan must have something to scan. */
  /** game time at which the ladder's next fight starts if the arena stays free (a boss already in play → now).
   *  Mirrors the launch rule in update(): the first four rungs belong to their sectors — BOSS_ENTRY s into sectors
   *  1–4 — and that slot stays open until the fight has actually happened; every later rung starts once the breather
   *  after the previous win is over. */
  private nextBossAt(t: number): number {
    const e = this.engine;
    if (e.bossActive || this.bossAlive) return t;
    return this.dueAt(ladderRungFor(e.r.bossVariantsKilled));
  }

  private dueAt(rung: LadderRung): number {
    return rung.step < BOSS_DEFS.length ? Math.max(this.bossBreather, rung.step * 60 + Spawner.BOSS_ENTRY) : this.bossBreather;
  }

  /** no unseen hazard kind may be introduced right now: during the intro window after a call-out (engine), while a
   *  boss is in play, or in the seconds just before a boss launch. A hazard introduced inside that window would be
   *  skipped by the boss's scan (the boss takes the scan slot) and its call-out would only show on its next appearance. */
  private get holdNew(): boolean {
    const t = this.engine.time;
    return this.engine.introGating || this.nextBossAt(t) - t < Spawner.NEW_HAZARD_BOSS_HOLD;
  }

  private gate(kind: ObstacleKind): ObstacleKind {
    if (!this.holdNew || isScanned(kind)) return kind;
    for (const k of Spawner.STAND_IN[kind]) if (isScanned(k)) return k;
    return kind;
  }

  /** A special (gate / comet / drones / anomaly) that is still unseen while the window is open: fill its slot
   *  with known rocks and retry the special shortly after the window closes. Returns true when held. */
  private holdSpecial(kind: ObstacleKind, x: number, y: number): boolean {
    if (!this.holdNew || isScanned(kind)) return false;
    const fill = this.gate(kind);
    for (let i = 0; i < 2; i++) this.engine.spawnObstacle(fill, x + (i - 0.5) * 2.6, y + (i - 0.5) * 1.3, -214, { vz: 4 });
    return true;
  }

  /** retry timer for a held special: as soon as gating has opened again (+ a beat), never later than normal */
  private introRetry(normal: number): number {
    if (this.engine.introGating) return Math.min(normal, this.engine.introHorizon + rand(0.8, 1.6));
    // held for a boss: its launch time is known, the length of the fight is not — look again a little later
    const wait = this.nextBossAt(this.engine.time) - this.engine.time;
    return wait > 0 ? Math.min(normal, wait + rand(0.8, 1.6)) : Math.min(normal, Spawner.NEW_HAZARD_BOSS_HOLD + rand(2, 4));
  }

  private count(kind: ObstacleKind): number { return this.engine.obstacles.countKind(kind); }
  private get totalActive(): number { return this.engine.obstacles.activeList.size; }

  update(dt: number): void {
    const e = this.engine;
    const t = e.time;
    const diff = Spawner.difficulty(t);
    const sector = getSector(Spawner.sectorOf(t) - 1);

    // ── wave events (never during a boss fight) ─────────────────────────────
    this.updateEvent(dt, diff);

    // ── bosses: the ladder ───────────────────────────────────────────────────
    //  One fixed order of 24 fights (data/bosses.ts): Bos 1 MK-I → Bos 2 MK-I → Bos 3 MK-I → Bos 4 MK-I →
    //  Bos 1 MK-II → Bos 2 MK-II → … → Bos 4 MK-VI. The rung a run is on is one per boss already beaten in this run
    //  (r.bossVariantsKilled), so a boss can never show up before the fight before it has been won — whatever the
    //  player does, every run meets the bosses in the same order.
    //  The first four rungs belong to their sectors: BOSS_ENTRY s after the sector is entered (Bastion ≈ 30 s ·
    //  Tempest ≈ 90 s · Helios ≈ 150 s · Leviathan ≈ 210 s), and a slot that passes while another boss is in play
    //  stays open until the fight has happened. From Bos 1 MK-II on, every rung starts BOSS_BREATHER s after the
    //  previous boss was destroyed. A run that has cleared the ladder keeps repeating its top rung (Bos 4 MK-VI).
    if (!e.bossActive && this.bossAlive) {
      // the boss was destroyed → a breather before the next rung
      this.bossAlive = false;
      this.bossBreather = t + Spawner.BOSS_BREATHER;
      this.quietUntil = Math.max(this.quietUntil, t + 2);
    }
    const next = ladderRungFor(e.r.bossVariantsKilled);
    if (!this.bossAlive && !e.bossActive && t >= this.dueAt(next)) this.launch(next, t);
    // (specials whose kind is still unseen are held back during an intro window — see holdSpecial)
    this.gateTimer -= dt;
    if (this.gateTimer <= 0) {
      this.gateTimer = Math.max(5.5, rand(17, 23) - diff * 2.4);
      // max 1 gate at a time; a second one only as part of the Twin Laser Sweep event
      if (this.count('gate') === 0 && !e.bossActive && this.event?.kind !== 'twinSweep') {
        if (this.holdSpecial('gate', rand(-e.boundX * 0.6, e.boundX * 0.6), rand(-e.boundY * 0.6, e.boundY * 0.6))) this.gateTimer = this.introRetry(this.gateTimer);
        else this.spawnGate();
      }
    }
    this.cometTimer -= dt;
    if (this.cometTimer <= 0) {
      this.cometTimer = Math.max(3.5, rand(11, 15) - diff * 1.6);
      if (this.count('comet') < CAPS.comet && !e.bossActive) {
        const x = rand(-e.boundX, e.boundX), y = rand(-e.boundY, e.boundY);
        if (this.holdSpecial('comet', x, y)) this.cometTimer = this.introRetry(this.cometTimer); else e.spawnComet(x, y);
      }
    }
    this.droneTimer -= dt;
    if (this.droneTimer <= 0) {
      this.droneTimer = Math.max(24, rand(32, 44) - diff * 3.2);
      if (this.count('drone') <= CAPS.drone - 2 && !e.bossActive && this.totalActive < CAPS.total) {
        if (this.holdSpecial('drone', rand(-e.boundX * 0.6, e.boundX * 0.6), rand(-e.boundY * 0.5, e.boundY * 0.5))) this.droneTimer = this.introRetry(this.droneTimer);
        else this.spawnDrones(randInt(2, 3));
      }
    }
    this.anomalyTimer -= dt;
    if (this.anomalyTimer <= 0) {
      this.anomalyTimer = Math.max(20, rand(28, 38) - diff * 1.5);
      if (this.count('anomaly') < 1 && !e.bossActive) {
        const x = rand(-e.boundX * 0.7, e.boundX * 0.7), y = rand(-e.boundY * 0.7, e.boundY * 0.7);
        if (this.holdSpecial('anomaly', x, y)) this.anomalyTimer = this.introRetry(this.anomalyTimer); else e.spawnAnomaly(x, y);
      }
    }

    // ── regular rocks ───────────────────────────────────────────────────────
    this.timer -= dt;
    if (this.timer > 0 || t < this.quietUntil) return;
    const inEvent = !!this.event;
    this.timer = Spawner.interval(t) * rand(0.7, 1.25) * (inEvent ? 1.8 : 1);
    if (this.totalActive >= CAPS.total) return;

    const bx = e.boundX;
    const by = e.boundY;
    const speedBonus = Math.min(16, (t / 240) * 8); // extra forward speed later (capped)

    if (t < 30) {
      // friendly opening: scattered rocks
      const kind: ObstacleKind = this.gate(pick(['rockS', 'rockM', 'rockM', 'rockL']));
      e.spawnObstacle(kind, rand(-bx - 2, bx + 2), rand(-by, by), -210, { vz: speedBonus });
      if (t > 18 && Math.random() < 0.35) e.spawnObstacle(this.gate('rockS'), rand(-bx - 2, bx + 2), rand(-by, by), -215, { vz: speedBonus + 6 });
      return;
    }

    // weighted table — "armored" hazards (iron / mine / drone-era) get a larger share as difficulty rises
    const armored = diff * 0.9;
    let table: [ObstacleKind, number][] = [
      ['rockM', 10], ['rockS', 7 - Math.min(3, diff * 0.5)], ['rockL', 5 + diff * 0.8],
      ['crystal', 4.5], ['magma', t > 35 ? 3 + diff * 0.5 : 0], ['iron', t > 45 ? 2.5 + armored : 0],
      ['mine', t > 40 && this.count('mine') < CAPS.mine ? 3 + armored : 0], ['satellite', t > 60 ? 1.6 + diff * 0.3 : 0],
    ];
    for (const k of sector.hazardBias) {
      const entry = table.find((x) => x[0] === k);
      if (entry) entry[1] += 2.2;
    }
    // intro window open, or a boss in play / about to arrive: unseen kinds leave the draw as long as a known kind remains
    if (this.holdNew) {
      const known = table.filter(([k]) => isScanned(k));
      if (known.length > 0) table = known;
    }
    const total = table.reduce((a, b) => a + b[1], 0);
    let r = Math.random() * total;
    let kind: ObstacleKind = 'rockM';
    for (const [k, w] of table) { r -= w; if (r <= 0) { kind = k; break; } }

    // structured density: walls / streams / clusters get more likely, never more than ~70%
    const pattern = Math.random();
    const pWall = Math.min(0.26, 0.2 + (diff - 1) * 0.03);
    const pStream = Math.min(0.18, 0.15 + (diff - 1) * 0.015);
    const pCluster = Math.min(0.14, 0.1 + (diff - 1) * 0.02);
    if (pattern < pWall && t > 40) {
      this.spawnWall(kind, speedBonus, diff > 2.4 && Math.random() < 0.35);
    } else if (pattern < pWall + pStream && t > 50) {
      // diagonal stream of small rocks (longer streams later)
      const sx = rand(-bx, bx), sy = rand(-by, by);
      const n = diff > 2.5 ? 6 : 4;
      for (let i = 0; i < n; i++) e.spawnObstacle(this.gate('rockS'), sx + i * 1.6 * (Math.random() < 0.5 ? 1 : -1), sy, -210 - i * 7, { vz: speedBonus + 4 });
    } else if (pattern < pWall + pStream + pCluster && t > 60) {
      // cluster: big + satellites
      const cx = rand(-bx + 2, bx - 2), cy = rand(-by + 1.5, by - 1.5);
      e.spawnObstacle(this.gate('rockL'), cx, cy, -210, { vz: speedBonus });
      for (let i = 0; i < 3; i++) e.spawnObstacle(this.gate('rockS'), cx + rand(-3, 3), cy + rand(-2.5, 2.5), -210 + rand(-4, 4), { vz: speedBonus + rand(0, 4) });
    } else if (pattern < pWall + pStream + pCluster + 0.08 && t > 90 && kind !== 'satellite' && kind !== 'iron') {
      // moving block: three rocks drifting sideways in formation
      const cx = rand(-bx * 0.6, bx * 0.6), cy = rand(-by * 0.6, by * 0.6);
      const vx = (Math.random() < 0.5 ? 1 : -1) * (2 + diff * 0.8);
      for (let i = 0; i < 3; i++) e.spawnObstacle(this.gate(kind === 'rockL' ? 'rockM' : kind), cx + (i - 1) * 2.2, cy, -210 - Math.abs(i - 1) * 3, { vz: speedBonus, vx });
    } else {
      e.spawnObstacle(kind, rand(-bx - 2, bx + 2), rand(-by, by), -210, { vz: speedBonus });
      if (Math.random() < 0.3 + diff * 0.06) e.spawnObstacle(this.gate(pick(['rockS', 'rockM'])), rand(-bx - 2, bx + 2), rand(-by, by), -215, { vz: speedBonus });
    }
  }

  // ── Wave events ────────────────────────────────────────────────────────────
  private updateEvent(dt: number, diff: number): void {
    const e = this.engine;
    const t = e.time;
    if (this.event) {
      const ev = this.event;
      ev.remaining -= dt;
      this.eventTick -= dt;
      switch (ev.kind) {
        case 'meteorShower': if (this.eventTick <= 0) { this.eventTick = Math.max(0.22, 0.38 - diff * 0.02); this.stepShower(diff); } break;
        case 'minefield': if (this.eventTick <= 0) { this.eventTick = 1.1; this.stepMinefield(); } break;
        case 'twinSweep': if (this.eventTick <= 0) { this.eventTick = 6.2; this.stepTwinSweep(); } break;
      }
      if (ev.remaining <= 0) this.endEvent(true);
      return;
    }
    this.eventTimer -= dt;
    if (this.eventTimer > 0 || t < 150) return;
    // never start an event while a boss is alive or the next fight of the ladder is about to start
    if (e.bossActive || this.nextBossAt(t) - t < 12) { this.eventTimer = 10; return; }
    this.startEvent(pick(['meteorShower', 'minefield', 'twinSweep'] as WaveEventKind[]));
  }

  private startEvent(kind: WaveEventKind): void {
    const e = this.engine;
    const duration = rand(15, 20);
    this.event = { kind, name: EVENT_NAMES[kind], remaining: duration, total: duration };
    this.eventTimer = rand(60, 90);
    this.eventTick = 0.5;
    this.eventStep = 0;
    this.showerDir = Math.random() < 0.5 ? 1 : -1;
    this.showerX = rand(-e.boundX, e.boundX);
    this.pickLanes();
    e.audio.playEventSting();
    e.callbacks?.onToast(`EVENT: ${EVENT_NAMES[kind]}!`, 'warn');
    e.callbacks?.onFlash('near');
  }

  private endEvent(completed: boolean): void {
    if (!this.event) return;
    if (completed) {
      this.engine.r.eventsSurvived++;
      this.engine.callbacks?.onToast('Event selesai — bertahan!', 'ok');
      this.engine.addScore(500);
    }
    this.event = null;
  }

  /** Minefield Corridor keeps 1–2 safe lanes open between the mine rows */
  private pickLanes(): void {
    const n = Math.random() < 0.6 ? 2 : 1;
    const lanes = [0, 1, 2, 3, 4, 5];
    this.safeLanes = [];
    for (let i = 0; i < n; i++) this.safeLanes.push(lanes.splice(Math.floor(Math.random() * lanes.length), 1)[0]);
  }

  private stepShower(diff: number): void {
    const e = this.engine;
    const bx = e.boundX, by = e.boundY;
    this.eventStep++;
    this.showerX += this.showerDir * 2.6;
    if (this.showerX > bx + 4) this.showerDir = -1;
    if (this.showerX < -bx - 4) this.showerDir = 1;
    // diagonal: rocks march sideways while approaching, two lines per step at higher difficulty
    const kind: ObstacleKind = this.gate(diff > 2.2 && Math.random() < 0.25 ? 'iron' : Math.random() < 0.3 ? 'rockM' : 'rockS');
    // every rock drifts sideways while approaching → the shower reads as a diagonal rain
    const y = rand(-by, by);
    e.spawnObstacle(kind, this.showerX, y, -212, { vz: 12 + diff * 2, vx: this.showerDir * 5 });
    if (diff > 1.8) e.spawnObstacle(this.gate('rockS'), -this.showerX * 0.8, clamp(-y + 1, -by, by), -216, { vz: 12, vx: -this.showerDir * 5 });
  }

  private stepMinefield(): void {
    const e = this.engine;
    if (this.count('mine') + 4 > CAPS.mine + 2) return; // corridor rows may exceed the cap a little, never more
    const bx = e.boundX;
    if (this.eventStep % 4 === 3) this.pickLanes(); // lanes shift mid-event (telegraphed by the new row)
    this.eventStep++;
    // intro window with mines still unseen: the corridor is lined with known rocks (same rows, same safe lanes)
    const kind: ObstacleKind = this.gate('mine');
    let placed = 0;
    for (let i = 0; i < 6; i++) {
      if (this.safeLanes.includes(i)) continue;
      const x = -bx * 0.83 + i * (bx * 0.33);
      if (kind === 'mine' && this.count('mine') >= CAPS.mine + 2) break;
      if (kind !== 'mine' && placed >= 3) break; // rock rows stay lighter than mine rows
      const m = e.spawnObstacle(kind, x + rand(-0.4, 0.4), rand(-1, 1), -214, { vz: 4 });
      placed++;
      if (kind === 'mine') m.hp = Math.max(1, m.hp - 1); // event mines are slightly softer
    }
  }

  private stepTwinSweep(): void {
    this.eventStep++;
    if (this.eventStep > 3) return; // never more than the synced pair on screen
    if (this.holdNew && !isScanned('gate')) { this.sweepStandIn(); return; } // lasers still unseen (or a boss in play) → rock bars, same lanes
    if (this.count('gate') > 0) return;
    // two gates at once: one horizontal, one vertical, crossing off-centre (safe cells remain at the corners)
    this.spawnGate('h');
    this.spawnGate('v');
  }

  /** Twin Laser Sweep while the laser gate is still held back: two rock bars along the same h / v lanes,
   *  each with one gap (the corner cells stay open like the real event's safe cells) */
  private sweepStandIn(): void {
    const e = this.engine;
    const fill = this.gate('gate');
    const bx = e.boundX, by = e.boundY;
    const y = rand(-by * 0.7, by * 0.7), x0 = rand(-bx, bx * 0.4);
    const x = rand(-bx * 0.8, bx * 0.8), y0 = rand(-by, by * 0.4);
    const gapH = randInt(0, 3), gapV = randInt(0, 3);
    for (let i = 0; i < 4; i++) {
      if (i !== gapH) e.spawnObstacle(fill, x0 + 2.5 + i * 3.2, y, -212, { vz: 4 });
      if (i !== gapV) e.spawnObstacle(fill, x, y0 + 1.5 + i * 2.6, -214, { vz: 4 });
    }
  }

  private spawnWall(kind: ObstacleKind, speedBonus: number, double: boolean): void {
    const e = this.engine;
    const horizontal = Math.random() < 0.7;
    const gap = randInt(0, 3);
    const by = e.boundY;
    const bx = e.boundX;
    if (horizontal) {
      // 4 segments across x, one missing
      const xs = [-bx * 0.75, -bx * 0.25, bx * 0.25, bx * 0.75];
      const y = rand(-by * 0.5, by * 0.5);
      xs.forEach((x, i) => { if (i !== gap) this.engine.spawnObstacle(this.gate(kind === 'iron' ? 'rockM' : kind), x, y, -210, { vz: speedBonus }); });
      if (double) {
        const gap2 = (gap + randInt(1, 3)) % 4;
        xs.forEach((x, i) => { if (i !== gap2) this.engine.spawnObstacle(this.gate('rockM'), x, -y, -232, { vz: speedBonus }); });
      }
    } else {
      const ys = [-by * 0.7, -by * 0.23, by * 0.23, by * 0.7];
      const x = rand(-bx * 0.6, bx * 0.6);
      ys.forEach((yy, i) => { if (i !== gap) this.engine.spawnObstacle(this.gate(kind === 'satellite' ? 'rockM' : kind), x, yy, -210, { vz: speedBonus }); });
    }
  }

  private spawnGate(force?: 'h' | 'v'): void {
    const e = this.engine;
    const bx = e.boundX, by = e.boundY;
    const orientation = force ?? pick(['h', 'v', 'd', 'h', 'd']);
    let ax = 0, ay = 0, bx2 = 0, by2 = 0;
    if (orientation === 'h') {
      const y = rand(-by * 0.7, by * 0.7);
      const x0 = rand(-bx, bx * 0.4);
      ax = x0; ay = y; bx2 = Math.min(bx, x0 + rand(9, 16)); by2 = y;
    } else if (orientation === 'v') {
      const x = rand(-bx * 0.8, bx * 0.8);
      const y0 = rand(-by, by * 0.4);
      ax = x; ay = y0; bx2 = x; by2 = Math.min(by, y0 + rand(6, 10));
    } else {
      const x0 = rand(-bx, 0), y0 = rand(-by, 0);
      ax = x0; ay = y0; bx2 = Math.min(bx, x0 + rand(8, 13)); by2 = Math.min(by, y0 + rand(4, 7));
    }
    e.spawnGate(ax, ay, bx2, by2);
  }

  private spawnDrones(count: number): void {
    const e = this.engine;
    const cx = rand(-e.boundX * 0.6, e.boundX * 0.6);
    const cy = rand(-e.boundY * 0.5, e.boundY * 0.5);
    const formation = Math.random() < 0.5 ? 'v' : 'line';
    for (let i = 0; i < count; i++) {
      const off = i - (count - 1) / 2;
      const x = cx + off * 2.6;
      const y = formation === 'v' ? cy + Math.abs(off) * 1.6 : cy;
      e.spawnDrone(x, clamp(y, -e.boundY, e.boundY), -150 - Math.abs(off) * 4, off);
    }
  }
}
