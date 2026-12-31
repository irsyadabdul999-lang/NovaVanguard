/**
 * CallsignSetup — Modal for callsign creation and guest account upgrade
 * 
 * Two modes:
 * - 'new-google': First-time setup for new Google accounts
 * - 'upgrade-guest': Guest upgrading to permanent Google account
 * 
 * Features:
 * - Monospace callsign input with 400ms debounced validation
 * - Real-time uniqueness check against Firestore usernames collection
 * - 3-16 chars alphanumeric + underscore, no "guest_" prefix
 * - Avatar picker showing all 6 pilot avatars
 * - Confirm and cancel actions with appropriate warnings
 */

import { useState, useEffect, useRef } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { AlertTriangle } from 'lucide-react';
import { db } from '../lib/firebase';
import { Modal, ModalHeader, GameButton } from './primitives';
import { PilotAvatar, AVATAR_IDS, type AvatarId } from './PilotAvatar';
import { CALLSIGN_REGEX, RESERVED_PREFIX } from '../types/firebase';

type SetupMode = 'new-google' | 'upgrade-guest';

type ValidationState = 
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'valid' }
  | { status: 'error'; message: string };

interface CallsignSetupProps {
  /** Whether modal is open */
  open: boolean;
  
  /** Setup mode: new Google account or guest upgrade */
  mode: SetupMode;
  
  /** Initial callsign (pre-filled for guest upgrade) */
  initialCallsign?: string;
  
  /** Initial avatar selection */
  initialAvatar?: AvatarId;
  
  /** Called when user confirms callsign and avatar */
  onConfirm: (callsign: string, avatarId: AvatarId) => void;
  
  /** Called when user cancels (warning for upgrade mode) */
  onCancel: () => void;
}

export function CallsignSetup({
  open,
  mode,
  initialCallsign = '',
  initialAvatar = 'alpha',
  onConfirm,
  onCancel,
}: CallsignSetupProps) {
  const [callsign, setCallsign] = useState(initialCallsign);
  const [avatarId, setAvatarId] = useState<AvatarId>(initialAvatar);
  const [validation, setValidation] = useState<ValidationState>({ status: 'idle' });
  const [showCancelWarning, setShowCancelWarning] = useState(false);
  
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastCheckedRef = useRef<string>('');

  // Reset state when modal opens
  useEffect(() => {
    if (open) {
      setCallsign(initialCallsign);
      setAvatarId(initialAvatar);
      setValidation({ status: 'idle' });
      setShowCancelWarning(false);
      lastCheckedRef.current = '';
    }
  }, [open, initialCallsign, initialAvatar]);

  // Debounced validation on callsign change
  useEffect(() => {
    if (!open) return;

    // Clear previous timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    // Don't validate if empty or unchanged
    if (!callsign || callsign === lastCheckedRef.current) {
      if (!callsign) {
        setValidation({ status: 'idle' });
      }
      return;
    }

    // Show checking state immediately
    setValidation({ status: 'checking' });

    // Debounce validation by 400ms
    debounceTimerRef.current = setTimeout(() => {
      validateCallsign(callsign);
    }, 400);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [callsign, open]);

  /**
   * Validate callsign format and uniqueness
   */
  async function validateCallsign(value: string): Promise<void> {
    lastCheckedRef.current = value;

    // Length check
    if (value.length < 3) {
      setValidation({ status: 'error', message: 'Minimal 3 karakter' });
      return;
    }
    if (value.length > 16) {
      setValidation({ status: 'error', message: 'Maksimal 16 karakter' });
      return;
    }

    // Format check
    if (!CALLSIGN_REGEX.test(value)) {
      setValidation({ 
        status: 'error', 
        message: 'Hanya huruf, angka, dan garis bawah (_)' 
      });
      return;
    }

    // Reserved prefix check
    if (value.toLowerCase().startsWith(RESERVED_PREFIX)) {
      setValidation({ 
        status: 'error', 
        message: 'Awalan "guest_" tidak diperbolehkan' 
      });
      return;
    }

    // Uniqueness check
    try {
      const normalizedCallsign = value.toLowerCase();
      const usernameRef = doc(db, 'usernames', normalizedCallsign);
      const usernameSnap = await getDoc(usernameRef);

      if (usernameSnap.exists()) {
        setValidation({ status: 'error', message: 'Callsign sudah digunakan' });
      } else {
        setValidation({ status: 'valid' });
      }
    } catch (error) {
      console.error('[CallsignSetup] Error checking callsign uniqueness:', error);
      setValidation({ 
        status: 'error', 
        message: 'Gagal memeriksa ketersediaan' 
      });
    }
  }

  /**
   * Handle confirm button click
   */
  function handleConfirm(): void {
    if (validation.status === 'valid') {
      onConfirm(callsign, avatarId);
    }
  }

  /**
   * Handle cancel button click
   */
  function handleCancel(): void {
    if (mode === 'upgrade-guest' && !showCancelWarning) {
      // Show warning first for guest upgrade
      setShowCancelWarning(true);
    } else {
      // Proceed with cancel
      onCancel();
    }
  }

  /**
   * Get modal title based on mode
   */
  const modalTitle = mode === 'new-google' 
    ? 'Daftar Callsign Pilot' 
    : 'Upgrade ke Akun Google';

  /**
   * Get subtitle instruction based on mode
   */
  const subtitle = mode === 'new-google'
    ? 'Pilih callsign dan avatar untuk profil pilot Anda'
    : 'Konfirmasi callsign dan avatar sebelum upgrade akun';

  /**
   * Check if confirm button should be enabled
   */
  const canConfirm = validation.status === 'valid';

  /**
   * Get validation indicator
   */
  function getValidationIndicator(): React.ReactNode {
    if (validation.status === 'idle') return null;
    if (validation.status === 'checking') {
      return (
        <span className="text-[13px] text-fg-3 font-mono">
          Memeriksa ketersediaan...
        </span>
      );
    }
    if (validation.status === 'valid') {
      return (
        <span className="text-[13px] text-green-500 font-mono">
          ✓ Callsign tersedia
        </span>
      );
    }
    if (validation.status === 'error') {
      return (
        <span className="text-[13px] text-danger font-mono">
          ✗ {validation.message}
        </span>
      );
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleCancel}
      width="max-w-md"
      labelledBy="callsign-setup-title"
    >
      <ModalHeader
        title={modalTitle}
        onClose={handleCancel}
        id="callsign-setup-title"
      />

      <div className="flex flex-col gap-6 p-6">
        {/* Subtitle */}
        <p className="text-[14px] text-fg-2 leading-relaxed">
          {subtitle}
        </p>

        {/* Callsign Input */}
        <div className="flex flex-col gap-2">
          <label
            htmlFor="callsign-input"
            className="font-display text-[13px] font-semibold uppercase tracking-[0.14em] text-fg"
          >
            Callsign
          </label>
          <input
            id="callsign-input"
            type="text"
            value={callsign}
            onChange={(e) => setCallsign(e.target.value)}
            placeholder="pilot_name"
            maxLength={16}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            className="h-11 rounded-chip border border-line-strong bg-elevated px-4 font-mono text-[15px] text-fg transition-colors duration-150 placeholder:text-fg-3/60 focus:border-accent focus:outline-none"
          />
          
          {/* Validation indicator */}
          <div className="min-h-[20px]">
            {getValidationIndicator()}
          </div>

          {/* Character count */}
          <div className="flex justify-between text-[12px] text-fg-3 font-mono">
            <span>3-16 karakter: huruf, angka, garis bawah</span>
            <span>{callsign.length}/16</span>
          </div>
        </div>

        {/* Avatar Picker */}
        <div className="flex flex-col gap-3">
          <label className="font-display text-[13px] font-semibold uppercase tracking-[0.14em] text-fg">
            Avatar Pilot
          </label>
          <div className="grid grid-cols-6 gap-2">
            {AVATAR_IDS.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setAvatarId(id)}
                className={`flex items-center justify-center rounded-chip border-2 p-2 transition-all duration-150 ${
                  avatarId === id
                    ? 'border-accent bg-accent/10 shadow-[0_0_12px_rgba(115,179,206,0.3)]'
                    : 'border-hairline bg-elevated hover:border-line-strong hover:bg-canvas'
                }`}
                aria-label={`Avatar ${id}`}
                aria-pressed={avatarId === id}
              >
                <PilotAvatar avatarId={id} size={48} />
              </button>
            ))}
          </div>
        </div>

        {/* Cancel Warning (upgrade mode only) */}
        {showCancelWarning && mode === 'upgrade-guest' && (
          <div className="flex items-start gap-3 rounded-chip border border-danger/60 bg-danger/5 p-4">
            <AlertTriangle size={20} className="shrink-0 text-danger mt-0.5" />
            <div className="flex flex-col gap-2">
              <p className="font-ui text-[14px] font-medium text-danger">
                Batalkan Upgrade?
              </p>
              <p className="font-ui text-[13px] text-fg-2 leading-relaxed">
                Jika Anda keluar sekarang, akun guest tidak akan di-upgrade dan Anda akan logout.
              </p>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col gap-2">
          <GameButton
            variant="cta"
            size="lg"
            full
            disabled={!canConfirm}
            onClick={handleConfirm}
          >
            Konfirmasi Callsign
          </GameButton>
          
          <GameButton
            variant={showCancelWarning ? 'danger' : 'outline'}
            size="md"
            full
            upper={false}
            onClick={handleCancel}
          >
            {showCancelWarning ? 'Ya, Batalkan & Keluar' : 'Batal & Keluar'}
          </GameButton>
        </div>
      </div>
    </Modal>
  );
}
