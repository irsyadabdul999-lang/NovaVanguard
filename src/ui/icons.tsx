import type { ReactNode } from 'react';
import {
  AlertTriangle, Award, BatteryCharging, Bolt, Bomb, BookOpen, Bot, ChevronRight, Coins, Crown, Crosshair,
  FastForward, Flame, Gauge, Ghost, Heart, Hexagon, Hourglass, Layers, Magnet, Orbit, Package, Radio, Rocket,
  ScanLine, Shield, ShieldCheck, Skull, Snowflake, Sparkles, Star, Sun, Swords, Target, Timer, Undo2, Wind,
  Wrench, Zap, type LucideIcon,
} from 'lucide-react';
import { getBuff } from '../data/buffs';
import type { BuffId, PickupKind, SkillId } from '../types';

// ── peta ikon (dipakai bersama oleh HUD, Katalog, Achievement) ───────────────
export const BUFF_ICON: Record<BuffId, LucideIcon> = {
  weaponLevel: ChevronRight, hullUp: Heart, magnet: Magnet, bounty: Coins, wingman: Bot, cooling: Snowflake,
  rapidFire: FastForward, hyperBeam: ScanLine, doubleScore: Star, chronoSlow: Hourglass, megaMagnet: Radio, ramShield: ShieldCheck,
  aegisBubble: Shield, comboFury: Flame, reflective: Undo2, overcharge: BatteryCharging, lastStand: AlertTriangle, goldenAura: Sparkles,
  repair: Wrench, coinCache: Package,
};
export const ACH_ICON: Record<string, LucideIcon> = {
  crosshair: Crosshair, meteor: Orbit, timer: Timer, skull: Skull, rocket: Target, zap: Zap, wind: Wind, shield: Shield,
  sparkles: Sparkles, crown: Crown, flame: Flame, ghost: Ghost, layers: Layers, hexagon: Hexagon, sun: Sun, bolt: Bolt,
  award: Award, swords: Swords, book: BookOpen, radio: Radio, gauge: Gauge,
};
export const CAT_LABEL: Record<PickupKind, string> = { permanent: 'Permanen', temporary: 'Sementara', situational: 'Situasional', instant: 'Instan' };
/** warna kategori sebagai token CSS (bukan hex lepas) */
export const CAT_VAR: Record<PickupKind, string> = {
  permanent: 'var(--sem-permanent)', temporary: 'var(--sem-temp)', situational: 'var(--sem-situational)', instant: 'var(--text-secondary)',
};
export const ACH_CAT: Record<string, { label: string; color: string }> = {
  skill: { label: 'Skill', color: 'var(--accent-primary)' },
  mechanic: { label: 'Mekanik', color: 'var(--sem-situational)' },
  fleet: { label: 'Armada', color: 'var(--sem-permanent)' },
  progress: { label: 'Progresi', color: 'var(--sem-coin)' },
};

/** nama pendek skill untuk modul radial HUD (bukan nama super panjang) */
export const SHORT_SKILL: Record<SkillId, string> = {
  overdriveBarrage: 'Overdrive', phaseDash: 'Phase Dash', aegisDome: 'Aegis Dome', solarFlare: 'Solar Flare',
  absoluteZero: 'Absolute Zero', supernova: 'Supernova', ghostProtocol: 'Ghost', empStorm: 'EMP Storm',
  singularity: 'Singularity', orbitalJudgement: 'Orbital',
};

/** Bentuk geometris kategori buff (ramah buta warna):
 *  Permanen = persegi · Sementara = lingkaran · Situasional = belah ketupat · Instan = persegi putus-putus */
export function Shape({ category, size = 28, children, className = '', dim = false }: {
  category: PickupKind; size?: number; children: ReactNode; className?: string; dim?: boolean;
}) {
  const c = CAT_VAR[category];
  const base = `inline-flex shrink-0 items-center justify-center ${dim ? 'opacity-70' : ''} ${className}`;
  if (category === 'situational') {
    return (
      <span className={`${base} rotate-45 rounded-[2px] border`} style={{ width: size * 0.82, height: size * 0.82, borderColor: c, color: c, background: `color-mix(in srgb, ${c} 16%, transparent)` }}>
        <span className="-rotate-45">{children}</span>
      </span>
    );
  }
  return (
    <span
      className={`${base} border ${category === 'temporary' ? 'rounded-full' : 'rounded-[2px]'} ${category === 'instant' ? 'border-dashed' : ''}`}
      style={{ width: size, height: size, borderColor: c, color: c, background: `color-mix(in srgb, ${c} 16%, transparent)` }}
    >
      {children}
    </span>
  );
}

/** Glyph buff: bentuk kategori + ikon buff + warna */
export function BuffGlyph({ id, size = 28, className = '' }: { id: BuffId; size?: number; className?: string }) {
  const b = getBuff(id);
  const Icon = BUFF_ICON[id] ?? Zap;
  return (
    <Shape category={b.category} size={size} className={className}>
      <Icon size={size * 0.52} />
    </Shape>
  );
}
