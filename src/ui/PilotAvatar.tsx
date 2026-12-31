/**
 * PilotAvatar — Tactical Aerospace Telemetry pilot avatar designs
 * 
 * 6 unique helmet/insignia designs for pilot identification:
 * - Alpha: Classic visor helmet with central sensor array
 * - Bravo: Angular tactical helmet with side vents
 * - Charlie: Rounded dome with communication antennae
 * - Delta: Heavy armor plating with reinforced visor
 * - Echo: Streamlined aerodynamic design with sensor band
 * - Foxtrot: Elite commander helmet with crown insignia
 */

export type AvatarId = 'alpha' | 'bravo' | 'charlie' | 'delta' | 'echo' | 'foxtrot';

export const AVATAR_IDS: AvatarId[] = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];

interface PilotAvatarProps {
  avatarId: AvatarId;
  size: 24 | 48 | 96;
  className?: string;
}

const BASE_COLOR = '#7C8C9F'; // slate
const ACCENT_COLOR = '#73B3CE'; // ice-cyan

export function PilotAvatar({ avatarId, size, className = '' }: PilotAvatarProps) {
  const scale = size / 96; // normalize to 96px design
  
  return (
    <svg
      viewBox="0 0 96 96"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${className}`}
      aria-label={`Pilot ${avatarId}`}
      role="img"
    >
      {avatarId === 'alpha' && <AlphaDesign />}
      {avatarId === 'bravo' && <BravoDesign />}
      {avatarId === 'charlie' && <CharlieDesign />}
      {avatarId === 'delta' && <DeltaDesign />}
      {avatarId === 'echo' && <EchoDesign />}
      {avatarId === 'foxtrot' && <FoxtrotDesign />}
    </svg>
  );
}

/** Alpha: Classic visor helmet with central sensor array */
function AlphaDesign() {
  return (
    <g>
      {/* Helmet base */}
      <circle cx="48" cy="48" r="38" fill={BASE_COLOR} opacity={0.2} />
      <circle cx="48" cy="48" r="38" fill="none" stroke={BASE_COLOR} strokeWidth="2.5" />
      
      {/* Upper helmet structure */}
      <path
        d="M 20 40 Q 20 20 48 20 Q 76 20 76 40 L 76 50 Q 76 54 72 54 L 24 54 Q 20 54 20 50 Z"
        fill={BASE_COLOR}
        stroke={BASE_COLOR}
        strokeWidth="2"
      />
      
      {/* Central visor */}
      <ellipse cx="48" cy="45" rx="22" ry="12" fill={ACCENT_COLOR} opacity={0.6} />
      <ellipse cx="48" cy="45" rx="22" ry="12" fill="none" stroke={ACCENT_COLOR} strokeWidth="2" />
      
      {/* Sensor array - three dots */}
      <circle cx="38" cy="45" r="2" fill={ACCENT_COLOR} />
      <circle cx="48" cy="45" r="2.5" fill={ACCENT_COLOR} />
      <circle cx="58" cy="45" r="2" fill={ACCENT_COLOR} />
      
      {/* Side vents */}
      <line x1="22" y1="48" x2="28" y2="48" stroke={ACCENT_COLOR} strokeWidth="1.5" opacity={0.7} />
      <line x1="22" y1="52" x2="28" y2="52" stroke={ACCENT_COLOR} strokeWidth="1.5" opacity={0.7} />
      <line x1="68" y1="48" x2="74" y2="48" stroke={ACCENT_COLOR} strokeWidth="1.5" opacity={0.7} />
      <line x1="68" y1="52" x2="74" y2="52" stroke={ACCENT_COLOR} strokeWidth="1.5" opacity={0.7} />
      
      {/* Lower jaw guard */}
      <path
        d="M 30 56 L 30 68 Q 30 72 34 72 L 62 72 Q 66 72 66 68 L 66 56"
        fill={BASE_COLOR}
        opacity={0.4}
        stroke={BASE_COLOR}
        strokeWidth="2"
      />
      
      {/* Chin detail */}
      <rect x="44" y="62" width="8" height="6" rx="1" fill={ACCENT_COLOR} opacity={0.5} />
    </g>
  );
}

/** Bravo: Angular tactical helmet with side vents */
function BravoDesign() {
  return (
    <g>
      {/* Helmet base */}
      <circle cx="48" cy="48" r="38" fill={BASE_COLOR} opacity={0.2} />
      <circle cx="48" cy="48" r="38" fill="none" stroke={BASE_COLOR} strokeWidth="2.5" />
      
      {/* Angular helmet top */}
      <path
        d="M 48 15 L 32 28 L 28 42 L 28 50 L 68 50 L 68 42 L 64 28 Z"
        fill={BASE_COLOR}
        stroke={BASE_COLOR}
        strokeWidth="2"
      />
      
      {/* Angular visor - hexagonal shape */}
      <path
        d="M 32 40 L 38 34 L 58 34 L 64 40 L 64 48 L 32 48 Z"
        fill={ACCENT_COLOR}
        opacity={0.6}
        stroke={ACCENT_COLOR}
        strokeWidth="2"
      />
      
      {/* Tactical HUD elements */}
      <line x1="36" y1="41" x2="42" y2="41" stroke={ACCENT_COLOR} strokeWidth="1.5" />
      <line x1="54" y1="41" x2="60" y2="41" stroke={ACCENT_COLOR} strokeWidth="1.5" />
      <circle cx="48" cy="41" r="1.5" fill={ACCENT_COLOR} />
      
      {/* Side vent plates */}
      <g opacity={0.8}>
        <rect x="18" y="45" width="8" height="2" fill={ACCENT_COLOR} />
        <rect x="18" y="49" width="8" height="2" fill={ACCENT_COLOR} />
        <rect x="18" y="53" width="8" height="2" fill={ACCENT_COLOR} />
        <rect x="70" y="45" width="8" height="2" fill={ACCENT_COLOR} />
        <rect x="70" y="49" width="8" height="2" fill={ACCENT_COLOR} />
        <rect x="70" y="53" width="8" height="2" fill={ACCENT_COLOR} />
      </g>
      
      {/* Lower armor plates */}
      <path
        d="M 32 52 L 32 66 L 38 72 L 58 72 L 64 66 L 64 52"
        fill={BASE_COLOR}
        opacity={0.4}
        stroke={BASE_COLOR}
        strokeWidth="2"
      />
      
      {/* Breath filter */}
      <rect x="42" y="58" width="12" height="8" rx="2" fill={ACCENT_COLOR} opacity={0.6} />
      <line x1="44" y1="62" x2="52" y2="62" stroke={BASE_COLOR} strokeWidth="1" />
    </g>
  );
}

/** Charlie: Rounded dome with communication antennae */
function CharlieDesign() {
  return (
    <g>
      {/* Helmet base */}
      <circle cx="48" cy="48" r="38" fill={BASE_COLOR} opacity={0.2} />
      <circle cx="48" cy="48" r="38" fill="none" stroke={BASE_COLOR} strokeWidth="2.5" />
      
      {/* Rounded dome top */}
      <ellipse cx="48" cy="38" rx="26" ry="20" fill={BASE_COLOR} stroke={BASE_COLOR} strokeWidth="2" />
      
      {/* Large round visor */}
      <circle cx="48" cy="46" r="18" fill={ACCENT_COLOR} opacity={0.6} />
      <circle cx="48" cy="46" r="18" fill="none" stroke={ACCENT_COLOR} strokeWidth="2.5" />
      
      {/* Inner visor reflection */}
      <ellipse cx="44" cy="42" rx="6" ry="8" fill={ACCENT_COLOR} opacity={0.3} />
      
      {/* Visor detail rings */}
      <circle cx="48" cy="46" r="12" fill="none" stroke={ACCENT_COLOR} strokeWidth="1" opacity={0.5} />
      <circle cx="48" cy="46" r="6" fill="none" stroke={ACCENT_COLOR} strokeWidth="1" opacity={0.5} />
      
      {/* Communication antennae - left */}
      <line x1="20" y1="38" x2="16" y2="30" stroke={ACCENT_COLOR} strokeWidth="2" />
      <circle cx="16" cy="28" r="2" fill={ACCENT_COLOR} />
      <line x1="20" y1="44" x2="14" y2="44" stroke={ACCENT_COLOR} strokeWidth="1.5" opacity={0.7} />
      
      {/* Communication antennae - right */}
      <line x1="76" y1="38" x2="80" y2="30" stroke={ACCENT_COLOR} strokeWidth="2" />
      <circle cx="80" cy="28" r="2" fill={ACCENT_COLOR} />
      <line x1="76" y1="44" x2="82" y2="44" stroke={ACCENT_COLOR} strokeWidth="1.5" opacity={0.7} />
      
      {/* Lower collar */}
      <ellipse cx="48" cy="68" rx="20" ry="8" fill={BASE_COLOR} opacity={0.4} />
      <ellipse cx="48" cy="68" rx="20" ry="8" fill="none" stroke={BASE_COLOR} strokeWidth="2" />
      
      {/* Collar details */}
      <rect x="46" y="64" width="4" height="8" fill={ACCENT_COLOR} opacity={0.5} />
    </g>
  );
}

/** Delta: Heavy armor plating with reinforced visor */
function DeltaDesign() {
  return (
    <g>
      {/* Helmet base */}
      <circle cx="48" cy="48" r="38" fill={BASE_COLOR} opacity={0.2} />
      <circle cx="48" cy="48" r="38" fill="none" stroke={BASE_COLOR} strokeWidth="2.5" />
      
      {/* Heavy armor top - angular plates */}
      <path
        d="M 48 18 L 38 24 L 32 32 L 28 44 L 68 44 L 64 32 L 58 24 Z"
        fill={BASE_COLOR}
        stroke={BASE_COLOR}
        strokeWidth="2.5"
        strokeLinejoin="bevel"
      />
      
      {/* Reinforced visor - narrow slit */}
      <rect x="30" y="40" width="36" height="10" rx="2" fill={ACCENT_COLOR} opacity={0.7} stroke={ACCENT_COLOR} strokeWidth="2" />
      
      {/* Visor segments */}
      <line x1="40" y1="40" x2="40" y2="50" stroke={BASE_COLOR} strokeWidth="1.5" opacity={0.5} />
      <line x1="48" y1="40" x2="48" y2="50" stroke={BASE_COLOR} strokeWidth="1.5" opacity={0.5} />
      <line x1="56" y1="40" x2="56" y2="50" stroke={BASE_COLOR} strokeWidth="1.5" opacity={0.5} />
      
      {/* Heavy side armor plates */}
      <rect x="18" y="38" width="8" height="18" rx="1" fill={BASE_COLOR} stroke={BASE_COLOR} strokeWidth="2" />
      <rect x="70" y="38" width="8" height="18" rx="1" fill={BASE_COLOR} stroke={BASE_COLOR} strokeWidth="2" />
      
      {/* Armor rivets */}
      <circle cx="22" cy="42" r="1.5" fill={ACCENT_COLOR} />
      <circle cx="22" cy="48" r="1.5" fill={ACCENT_COLOR} />
      <circle cx="22" cy="54" r="1.5" fill={ACCENT_COLOR} />
      <circle cx="74" cy="42" r="1.5" fill={ACCENT_COLOR} />
      <circle cx="74" cy="48" r="1.5" fill={ACCENT_COLOR} />
      <circle cx="74" cy="54" r="1.5" fill={ACCENT_COLOR} />
      
      {/* Lower jaw armor - heavy plated */}
      <path
        d="M 28 52 L 28 64 L 34 72 L 62 72 L 68 64 L 68 52"
        fill={BASE_COLOR}
        opacity={0.5}
        stroke={BASE_COLOR}
        strokeWidth="2.5"
        strokeLinejoin="bevel"
      />
      
      {/* Chin plate segments */}
      <rect x="38" y="58" width="8" height="10" fill={ACCENT_COLOR} opacity={0.4} />
      <rect x="50" y="58" width="8" height="10" fill={ACCENT_COLOR} opacity={0.4} />
    </g>
  );
}

/** Echo: Streamlined aerodynamic design with sensor band */
function EchoDesign() {
  return (
    <g>
      {/* Helmet base */}
      <circle cx="48" cy="48" r="38" fill={BASE_COLOR} opacity={0.2} />
      <circle cx="48" cy="48" r="38" fill="none" stroke={BASE_COLOR} strokeWidth="2.5" />
      
      {/* Aerodynamic helmet shape */}
      <ellipse cx="48" cy="40" rx="28" ry="24" fill={BASE_COLOR} stroke={BASE_COLOR} strokeWidth="2" />
      
      {/* Swept-back crest */}
      <path
        d="M 48 18 Q 52 20 54 26 L 56 32"
        fill="none"
        stroke={ACCENT_COLOR}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M 48 18 Q 44 20 42 26 L 40 32"
        fill="none"
        stroke={ACCENT_COLOR}
        strokeWidth="2"
        strokeLinecap="round"
      />
      
      {/* Horizontal sensor band */}
      <rect x="24" y="42" width="48" height="8" rx="4" fill={ACCENT_COLOR} opacity={0.7} stroke={ACCENT_COLOR} strokeWidth="2" />
      
      {/* Sensor elements in band */}
      <circle cx="32" cy="46" r="2" fill={ACCENT_COLOR} />
      <circle cx="40" cy="46" r="2" fill={ACCENT_COLOR} />
      <circle cx="48" cy="46" r="2" fill={ACCENT_COLOR} />
      <circle cx="56" cy="46" r="2" fill={ACCENT_COLOR} />
      <circle cx="64" cy="46" r="2" fill={ACCENT_COLOR} />
      
      {/* Scan lines */}
      <line x1="26" y1="46" x2="70" y2="46" stroke={BASE_COLOR} strokeWidth="0.5" opacity={0.5} />
      
      {/* Side fins - aerodynamic */}
      <path
        d="M 20 44 Q 16 46 18 50 L 22 50 Z"
        fill={ACCENT_COLOR}
        opacity={0.6}
        stroke={ACCENT_COLOR}
        strokeWidth="1.5"
      />
      <path
        d="M 76 44 Q 80 46 78 50 L 74 50 Z"
        fill={ACCENT_COLOR}
        opacity={0.6}
        stroke={ACCENT_COLOR}
        strokeWidth="1.5"
      />
      
      {/* Lower streamlined section */}
      <path
        d="M 32 52 Q 32 58 36 64 L 48 70 L 60 64 Q 64 58 64 52"
        fill={BASE_COLOR}
        opacity={0.4}
        stroke={BASE_COLOR}
        strokeWidth="2"
      />
      
      {/* Central vent */}
      <ellipse cx="48" cy="60" rx="8" ry="4" fill={ACCENT_COLOR} opacity={0.5} />
      <line x1="42" y1="60" x2="54" y2="60" stroke={ACCENT_COLOR} strokeWidth="1" />
    </g>
  );
}

/** Foxtrot: Elite commander helmet with crown insignia */
function FoxtrotDesign() {
  return (
    <g>
      {/* Helmet base */}
      <circle cx="48" cy="48" r="38" fill={BASE_COLOR} opacity={0.2} />
      <circle cx="48" cy="48" r="38" fill="none" stroke={BASE_COLOR} strokeWidth="2.5" />
      
      {/* Commander crest - crown shape */}
      <path
        d="M 32 28 L 36 22 L 40 28 L 44 20 L 48 16 L 52 20 L 56 28 L 60 22 L 64 28 L 64 34 L 32 34 Z"
        fill={ACCENT_COLOR}
        opacity={0.6}
        stroke={ACCENT_COLOR}
        strokeWidth="2"
      />
      
      {/* Crown jewels */}
      <circle cx="36" cy="22" r="1.5" fill={ACCENT_COLOR} />
      <circle cx="48" cy="16" r="2" fill={ACCENT_COLOR} />
      <circle cx="60" cy="22" r="1.5" fill={ACCENT_COLOR} />
      
      {/* Elite visor - wide panoramic */}
      <path
        d="M 28 40 Q 28 36 32 36 L 64 36 Q 68 36 68 40 L 68 48 Q 68 50 66 50 L 30 50 Q 28 50 28 48 Z"
        fill={ACCENT_COLOR}
        opacity={0.7}
        stroke={ACCENT_COLOR}
        strokeWidth="2"
      />
      
      {/* HUD targeting reticle */}
      <circle cx="48" cy="43" r="6" fill="none" stroke={ACCENT_COLOR} strokeWidth="1" opacity={0.6} />
      <line x1="48" y1="37" x2="48" y2="40" stroke={ACCENT_COLOR} strokeWidth="1" opacity={0.6} />
      <line x1="48" y1="46" x2="48" y2="49" stroke={ACCENT_COLOR} strokeWidth="1" opacity={0.6} />
      <line x1="42" y1="43" x2="45" y2="43" stroke={ACCENT_COLOR} strokeWidth="1" opacity={0.6} />
      <line x1="51" y1="43" x2="54" y2="43" stroke={ACCENT_COLOR} strokeWidth="1" opacity={0.6} />
      
      {/* Rank insignia - side chevrons */}
      <g opacity={0.8}>
        <path d="M 22 46 L 26 43 L 26 45 L 22 48 Z" fill={ACCENT_COLOR} />
        <path d="M 22 50 L 26 47 L 26 49 L 22 52 Z" fill={ACCENT_COLOR} />
        <path d="M 22 54 L 26 51 L 26 53 L 22 56 Z" fill={ACCENT_COLOR} />
        
        <path d="M 74 46 L 70 43 L 70 45 L 74 48 Z" fill={ACCENT_COLOR} />
        <path d="M 74 50 L 70 47 L 70 49 L 74 52 Z" fill={ACCENT_COLOR} />
        <path d="M 74 54 L 70 51 L 70 53 L 74 56 Z" fill={ACCENT_COLOR} />
      </g>
      
      {/* Commander jaw guard */}
      <path
        d="M 32 52 L 32 64 Q 32 68 36 70 L 60 70 Q 64 68 64 64 L 64 52"
        fill={BASE_COLOR}
        opacity={0.5}
        stroke={BASE_COLOR}
        strokeWidth="2"
      />
      
      {/* Elite badge */}
      <rect x="44" y="58" width="8" height="8" rx="1" fill={ACCENT_COLOR} opacity={0.6} />
      <circle cx="48" cy="62" r="2" fill={BASE_COLOR} />
    </g>
  );
}
