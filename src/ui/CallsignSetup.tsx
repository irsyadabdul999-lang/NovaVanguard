import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { checkCallsignAvailable, validateCallsignFormat } from '../lib/api';
import { auth } from '../lib/firebase';
import { Modal, ModalHeader, GameButton } from './primitives';
import { PilotAvatar, AVATAR_IDS, type AvatarId } from './PilotAvatar';

type SetupMode = 'new-google' | 'upgrade-guest';

type ValidationState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'valid' }
  | { status: 'error'; message: string };

interface CallsignSetupProps {
  open: boolean;
  mode: SetupMode;
  initialCallsign?: string;
  initialAvatar?: AvatarId;
  submitting?: boolean;
  onConfirm: (callsign: string, avatarId: AvatarId) => Promise<void> | void;
  onCancel: () => void;
}

export function CallsignSetup({
  open,
  mode,
  initialCallsign = '',
  initialAvatar = 'alpha',
  submitting = false,
  onConfirm,
  onCancel,
}: CallsignSetupProps) {
  const [callsign, setCallsign] = useState(initialCallsign);
  const [avatarId, setAvatarId] = useState<AvatarId>(initialAvatar);
  const [validation, setValidation] = useState<ValidationState>({ status: 'idle' });
  const [showCancelWarning, setShowCancelWarning] = useState(false);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    if (open) {
      setCallsign(initialCallsign);
      setAvatarId(initialAvatar);
      setValidation({ status: 'idle' });
      setShowCancelWarning(false);
    }
  }, [open, initialCallsign, initialAvatar]);

  useEffect(() => {
    if (!open) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    const trimmed = callsign.trim();
    if (!trimmed) {
      setValidation({ status: 'idle' });
      return;
    }

    const fmt = validateCallsignFormat(trimmed, false);
    if (!fmt.valid) {
      setValidation({ status: 'error', message: fmt.reason ?? 'Callsign tidak valid.' });
      return;
    }

    setValidation({ status: 'checking' });
    const myReq = ++reqIdRef.current;

    debounceTimerRef.current = setTimeout(async () => {
      try {
        const res = await checkCallsignAvailable(trimmed, auth.currentUser?.uid);
        if (myReq !== reqIdRef.current) return;
        if (res.available) {
          setValidation({ status: 'valid' });
        } else {
          setValidation({ status: 'error', message: res.reason ?? 'Callsign sudah dipakai.' });
        }
      } catch {
        if (myReq !== reqIdRef.current) return;
        setValidation({ status: 'error', message: 'Gagal memeriksa ketersediaan.' });
      }
    }, 400);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [callsign, open]);

  const canConfirm = validation.status === 'valid' && !submitting;

  function handleConfirm(): void {
    if (!canConfirm) return;
    void onConfirm(callsign.trim(), avatarId);
  }

  function handleCancel(): void {
    if (submitting) return;
    if (!showCancelWarning) {
      setShowCancelWarning(true);
    } else {
      onCancel();
    }
  }

  const modalTitle = mode === 'new-google'
    ? 'Daftar Callsign Pilot'
    : 'Upgrade ke Akun Google';

  const subtitle = mode === 'new-google'
    ? 'Pilih callsign unik dan avatar pilot. Tidak ada data disimpan sebelum kamu menekan Konfirmasi.'
    : 'Tetapkan callsign permanen dan avatar untuk akun Google yang baru dihubungkan. Seluruh progres Guest tetap aman.';

  function renderValidation(): ReactNode {
    if (validation.status === 'idle') {
      return <span className="font-mono text-[12px] text-fg-3">3–16 karakter: huruf, angka, underscore (_).</span>;
    }
    if (validation.status === 'checking') {
      return (
        <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-fg-2">
          <Loader2 size={13} className="animate-spin text-accent" /> Memeriksa ketersediaan...
        </span>
      );
    }
    if (validation.status === 'valid') {
      return (
        <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-permanent">
          <CheckCircle2 size={13} /> Callsign tersedia
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-danger">
        <AlertTriangle size={13} /> {validation.message}
      </span>
    );
  }

  return (
    <Modal open={open} onClose={handleCancel} width="max-w-md" labelledBy="callsign-setup-title">
      <ModalHeader title={modalTitle} onClose={handleCancel} id="callsign-setup-title" />

      <div className="scroll-thin flex flex-col gap-5 overflow-y-auto p-6">
        <p className="text-[13.5px] leading-relaxed text-fg-2">{subtitle}</p>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="callsign-input"
              className="font-display text-[13px] font-semibold uppercase tracking-[0.14em] text-fg"
            >
              Callsign
            </label>
            <span className="font-mono text-[12px] text-fg-3 tabular-nums">{callsign.length}/16</span>
          </div>
          <input
            id="callsign-input"
            type="text"
            value={callsign}
            disabled={submitting}
            onChange={(e) => {
              setCallsign(e.target.value);
              if (showCancelWarning) setShowCancelWarning(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canConfirm) handleConfirm();
            }}
            placeholder="Vanguard_01"
            maxLength={16}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            className="h-11 rounded-chip border border-line-strong bg-elevated px-4 font-mono text-[15px] text-fg transition-colors placeholder:text-fg-3/60 focus:border-accent focus:outline-none disabled:opacity-60"
          />
          <div className="min-h-[18px]">{renderValidation()}</div>
          <p className="text-[11.5px] text-fg-3">
            Tidak boleh diawali <span className="font-mono text-fg-2">guest_</span> (dicadangkan untuk akun tamu).
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <span className="font-display text-[13px] font-semibold uppercase tracking-[0.14em] text-fg">
            Avatar Pilot
          </span>
          <div className="grid grid-cols-6 gap-2">
            {AVATAR_IDS.map((id) => {
              const active = avatarId === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={submitting}
                  onClick={() => setAvatarId(id)}
                  aria-label={`Avatar ${id}`}
                  aria-pressed={active}
                  className={`flex cursor-pointer items-center justify-center rounded-chip border p-1.5 transition-colors ${
                    active
                      ? 'border-accent bg-accent/15'
                      : 'border-hairline bg-elevated hover:border-line-strong hover:bg-canvas'
                  }`}
                >
                  <PilotAvatar avatarId={id} size={48} className="h-10 w-10" />
                </button>
              );
            })}
          </div>
        </div>

        {showCancelWarning && (
          <div className="flex items-start gap-2.5 rounded-chip border border-danger/55 bg-danger/10 p-3.5">
            <AlertTriangle size={17} className="mt-0.5 shrink-0 text-danger" />
            <div className="flex flex-col gap-1">
              <p className="font-ui text-[13px] font-medium text-danger">
                {mode === 'new-google' ? 'Batalkan pendaftaran?' : 'Batalkan upgrade akun?'}
              </p>
              <p className="text-[12px] leading-snug text-fg-2">
                {mode === 'new-google'
                  ? 'Tidak ada profil yang akan dibuat di database. Kamu akan dikembalikan ke Gerbang Awal.'
                  : 'Tautan Google akan dilepas dan akunmu tetap sebagai Guest dengan seluruh progres aman.'}
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2 pt-1">
          <GameButton
            variant="cta"
            size="lg"
            full
            disabled={!canConfirm}
            onClick={handleConfirm}
          >
            {submitting ? 'Menyimpan...' : mode === 'new-google' ? 'Konfirmasi & Masuk Hangar' : 'Simpan & Upgrade Akun'}
          </GameButton>

          <GameButton
            variant={showCancelWarning ? 'danger' : 'outline'}
            size="md"
            full
            upper={false}
            disabled={submitting}
            onClick={handleCancel}
          >
            {showCancelWarning
              ? mode === 'new-google' ? 'Ya, Batalkan & Keluar' : 'Ya, Tetap sebagai Guest'
              : 'Batal'}
          </GameButton>
        </div>
      </div>
    </Modal>
  );
}
