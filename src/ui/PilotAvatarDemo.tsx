/**
 * Demo component showcasing all PilotAvatar designs
 * This can be imported into your UI to test the avatars
 */

import { PilotAvatar, AVATAR_IDS, type AvatarId } from './PilotAvatar';

export function PilotAvatarDemo() {
  const sizes = [24, 48, 96] as const;
  
  return (
    <div className="p-8 space-y-8">
      <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-fg">
        Pilot Avatar Gallery
      </h1>
      
      {/* All avatars at different sizes */}
      {sizes.map((size) => (
        <div key={size} className="space-y-4">
          <h2 className="font-display text-lg font-semibold uppercase tracking-wide text-fg-2">
            Size: {size}px
          </h2>
          <div className="flex flex-wrap gap-6 items-center">
            {AVATAR_IDS.map((avatarId) => (
              <div key={avatarId} className="flex flex-col items-center gap-2">
                <PilotAvatar avatarId={avatarId} size={size} />
                <span className="font-mono text-xs text-fg-3 uppercase">
                  {avatarId}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
      
      {/* Usage examples */}
      <div className="mt-12 space-y-4">
        <h2 className="font-display text-lg font-semibold uppercase tracking-wide text-fg-2">
          Usage Examples
        </h2>
        
        {/* Profile card example */}
        <div className="inline-flex items-center gap-3 rounded-lg border border-line-strong bg-elevated p-4">
          <PilotAvatar avatarId="alpha" size={48} />
          <div>
            <div className="font-display text-sm font-semibold uppercase tracking-wider text-fg">
              Pilot Alpha-7
            </div>
            <div className="font-ui text-xs text-fg-2">
              Tactical Squadron Leader
            </div>
          </div>
        </div>
        
        {/* List example */}
        <div className="space-y-2">
          {AVATAR_IDS.slice(0, 3).map((avatarId, i) => (
            <div
              key={avatarId}
              className="flex items-center gap-3 rounded border border-hairline bg-canvas/50 p-3"
            >
              <PilotAvatar avatarId={avatarId} size={24} />
              <span className="font-ui text-sm text-fg">
                Pilot {avatarId.toUpperCase()}-{i + 1}
              </span>
              <span className="ml-auto font-mono text-xs text-fg-3">
                ACTIVE
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
