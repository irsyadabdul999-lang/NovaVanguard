/**
 * PilotAvatar — Tactical Aerospace Telemetry pilot avatar portraits
 *
 * 6 unique helmet designs served from /assets/avatar/:
 * - alpha   : Cyan HUD visor with wing fins
 * - bravo   : Amber tactical visor
 * - charlie : Emerald recon visor with side antennae
 * - delta   : Violet heavy armored respirator helmet
 * - echo    : Crimson targeting visor
 * - foxtrot : Commander winged crest with cyan panoramic visor
 */

export type AvatarId = 'alpha' | 'bravo' | 'charlie' | 'delta' | 'echo' | 'foxtrot';

export const AVATAR_IDS: AvatarId[] = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];

const AVATAR_SRC: Record<AvatarId, string> = {
  alpha: '/assets/avatar/alpha_13e1cffd.webp',
  bravo: '/assets/avatar/bravo_13534272.webp',
  charlie: '/assets/avatar/charlie_cfa0d826.webp',
  delta: '/assets/avatar/delta_e619e9e6.webp',
  echo: '/assets/avatar/echo_963f7071.webp',
  foxtrot: '/assets/avatar/foxtrot_015afd67.webp',
};

interface PilotAvatarProps {
  avatarId: AvatarId;
  size: 24 | 48 | 96;
  className?: string;
}

export function PilotAvatar({ avatarId, size, className = '' }: PilotAvatarProps) {
  const safeId: AvatarId = AVATAR_SRC[avatarId] ? avatarId : 'alpha';
  return (
    <img
      src={AVATAR_SRC[safeId]}
      alt={`Pilot ${safeId}`}
      width={size}
      height={size}
      draggable={false}
      decoding="async"
      className={`inline-block shrink-0 select-none object-contain ${className}`}
    />
  );
}
