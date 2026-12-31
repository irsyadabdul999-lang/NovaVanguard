/**
 * CallsignSetupDemo — Example usage of CallsignSetup modal
 * 
 * This file demonstrates how to use the CallsignSetup component
 * in both modes: new-google and upgrade-guest
 */

import { useState } from 'react';
import { CallsignSetup } from './CallsignSetup';
import { GameButton } from './primitives';
import type { AvatarId } from './PilotAvatar';

export function CallsignSetupDemo() {
  const [showNewGoogle, setShowNewGoogle] = useState(false);
  const [showUpgradeGuest, setShowUpgradeGuest] = useState(false);

  function handleNewGoogleConfirm(callsign: string, avatarId: AvatarId): void {
    console.log('[Demo] New Google account confirmed:', { callsign, avatarId });
    // Here you would call your Firebase function to create the account
    // Example: await createGoogleAccount(callsign, avatarId);
    setShowNewGoogle(false);
  }

  function handleUpgradeGuestConfirm(callsign: string, avatarId: AvatarId): void {
    console.log('[Demo] Guest upgrade confirmed:', { callsign, avatarId });
    // Here you would call your Firebase function to upgrade the guest account
    // Example: await upgradeGuestToGoogle(callsign, avatarId);
    setShowUpgradeGuest(false);
  }

  function handleNewGoogleCancel(): void {
    console.log('[Demo] New Google account setup cancelled');
    // User cancelled setup, you might want to sign them out
    // Example: await auth.signOut();
    setShowNewGoogle(false);
  }

  function handleUpgradeGuestCancel(): void {
    console.log('[Demo] Guest upgrade cancelled');
    // User cancelled upgrade, they remain as guest
    setShowUpgradeGuest(false);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="flex flex-col gap-4 w-full max-w-md">
        <h1 className="font-display text-[24px] font-bold uppercase tracking-[0.14em] text-fg text-center mb-4">
          Callsign Setup Demo
        </h1>

        <GameButton
          variant="cta"
          size="lg"
          full
          onClick={() => setShowNewGoogle(true)}
        >
          New Google Account Setup
        </GameButton>

        <GameButton
          variant="cta-outline"
          size="lg"
          full
          onClick={() => setShowUpgradeGuest(true)}
        >
          Upgrade Guest Account
        </GameButton>

        {/* New Google Account Modal */}
        <CallsignSetup
          open={showNewGoogle}
          mode="new-google"
          onConfirm={handleNewGoogleConfirm}
          onCancel={handleNewGoogleCancel}
        />

        {/* Upgrade Guest Modal */}
        <CallsignSetup
          open={showUpgradeGuest}
          mode="upgrade-guest"
          initialCallsign="guest_12345"
          initialAvatar="bravo"
          onConfirm={handleUpgradeGuestConfirm}
          onCancel={handleUpgradeGuestCancel}
        />

        <div className="mt-8 p-4 rounded-chip border border-hairline bg-elevated">
          <h2 className="font-display text-[14px] font-semibold uppercase tracking-[0.14em] text-fg mb-3">
            Usage Notes
          </h2>
          <ul className="space-y-2 text-[13px] text-fg-2 font-ui">
            <li>• <strong>new-google</strong>: First-time setup for new Google accounts</li>
            <li>• <strong>upgrade-guest</strong>: Pre-fills callsign, shows warning on cancel</li>
            <li>• Real-time validation with 400ms debounce</li>
            <li>• Checks uniqueness against Firestore usernames collection</li>
            <li>• 3-16 chars: alphanumeric + underscore only</li>
            <li>• "guest_" prefix is reserved and blocked</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
