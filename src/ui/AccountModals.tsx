import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, Loader2, LogOut, RefreshCw, Trash2, X } from 'lucide-react';
import {
  GoogleAuthProvider,
  deleteUser,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { deleteAccountData } from '../lib/api';
import { mapFirebaseError } from '../lib/errors';
import { auth } from '../lib/firebase';
import { resetProgress } from '../game/Save';
import { game, pushToast } from '../game/instance';
import type { AccountType } from '../types/firebase';
import { GameButton, IconButton, Modal } from './primitives';

const LEGACY_SAVE_KEY = 'nova_vanguard_save_v1';

function clearLegacyLocalSave(): void {
  try {
    localStorage.removeItem(LEGACY_SAVE_KEY);
  } catch {
    // Ignore storage access errors in restricted iframes
  }
}

function createSelectAccountGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export function isAccountActionBlocked(): boolean {
  return game.mode !== 'hangar';
}

export function warnAccountActionBlocked(): void {
  pushToast('Akhiri misi terlebih dahulu sebelum mengelola akun.', 'warn', 'Aksi Diblokir');
}

function LockedModalHeader({
  id,
  title,
  busy,
  onClose,
}: {
  id: string;
  title: string;
  busy: boolean;
  onClose: () => void;
}) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-4 border-b border-hairline pl-5 pr-3">
      <h2 id={id} className="font-display text-[16px] font-semibold uppercase tracking-[0.18em] text-fg">
        {title}
      </h2>
      <IconButton
        label="Tutup"
        size={32}
        disabled={busy}
        onClick={onClose}
        silent
        className="ml-auto"
      >
        <X size={16} />
      </IconButton>
    </div>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2 rounded-chip border border-danger/50 bg-danger/10 px-3 py-2 text-[12.5px] leading-snug text-danger">
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function InfoNote({ icon, tone, children }: { icon: ReactNode; tone: 'coin' | 'neutral'; children: ReactNode }) {
  const cls =
    tone === 'coin'
      ? 'border-coin/40 bg-coin/10 text-fg-2'
      : 'border-hairline bg-elevated/45 text-fg-2';
  return (
    <div className={`flex items-start gap-2.5 rounded-chip border px-3.5 py-3 text-[13px] leading-relaxed ${cls}`}>
      <span className={`mt-0.5 shrink-0 ${tone === 'coin' ? 'text-coin' : 'text-fg-3'}`}>{icon}</span>
      <div>{children}</div>
    </div>
  );
}

// ── A. Konfirmasi Keluar Akun ───────────────────────────────────────────────

interface SignOutConfirmModalProps {
  open: boolean;
  accountType: AccountType;
  callsign: string;
  onClose: () => void;
  onConfirmSignOut: () => Promise<void> | void;
  onLinkGoogle?: () => void;
}

export function SignOutConfirmModal({
  open,
  accountType,
  callsign,
  onClose,
  onConfirmSignOut,
  onLinkGoogle,
}: SignOutConfirmModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setBusy(false);
      setError(null);
    }
  }, [open]);

  const handleClose = () => {
    if (busy) return;
    onClose();
  };

  const handleConfirm = async () => {
    if (busy) return;
    if (isAccountActionBlocked()) {
      warnAccountActionBlocked();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirmSignOut();
      onClose();
    } catch (err) {
      const mapped = mapFirebaseError(err);
      setError(mapped.message);
    } finally {
      setBusy(false);
    }
  };

  const isGuest = accountType === 'guest';

  return (
    <Modal open={open} onClose={handleClose} width="max-w-md" labelledBy="signout-modal-title">
      <LockedModalHeader
        id="signout-modal-title"
        title="Konfirmasi Keluar"
        busy={busy}
        onClose={handleClose}
      />

      <div className="space-y-4 p-5 sm:p-6">
        {isGuest ? (
          <InfoNote tone="coin" icon={<AlertTriangle size={16} />}>
            Keluar dari sesi <strong className="font-medium text-coin">Guest</strong> akan memutus akses ke progres dan callsign tamu ini kecuali ditautkan ke Google terlebih dahulu.
          </InfoNote>
        ) : (
          <p className="text-[13.5px] leading-relaxed text-fg-2">
            Keluar dari akun <strong className="font-mono font-medium text-fg">{callsign}</strong>? Progres, koin, kapal, dan skor tetap tersimpan aman di cloud.
          </p>
        )}

        {error && <ErrorBanner message={error} />}

        <div className="flex flex-col gap-2 pt-1">
          {isGuest && onLinkGoogle && (
            <GameButton
              variant="outline"
              size="md"
              upper={false}
              full
              disabled={busy}
              onClick={() => {
                if (busy) return;
                onClose();
                onLinkGoogle();
              }}
            >
              Hubungkan Google
            </GameButton>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <GameButton
              variant="quiet"
              size="md"
              upper={false}
              disabled={busy}
              onClick={handleClose}
              className="flex-1 sm:flex-none"
            >
              Batal
            </GameButton>
            <GameButton
              variant="danger"
              size="md"
              upper={false}
              disabled={busy}
              onClick={() => void handleConfirm()}
              icon={busy ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />}
              className="flex-1 sm:flex-none"
            >
              {busy ? 'Keluar...' : isGuest ? 'Tetap Keluar' : 'Keluar Akun'}
            </GameButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ── B. Switch Akun / Ganti Akun ─────────────────────────────────────────────

interface SwitchAccountModalProps {
  open: boolean;
  accountType: AccountType;
  callsign: string;
  onClose: () => void;
  onLinkGoogle?: () => void;
  onSwitched?: () => void;
}

export function SwitchAccountModal({
  open,
  accountType,
  callsign,
  onClose,
  onLinkGoogle,
  onSwitched,
}: SwitchAccountModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setBusy(false);
      setError(null);
    }
  }, [open]);

  const handleClose = () => {
    if (busy) return;
    onClose();
  };

  const handleSwitch = async () => {
    if (busy) return;
    if (isAccountActionBlocked()) {
      warnAccountActionBlocked();
      return;
    }

    const prevUid = auth.currentUser?.uid ?? null;
    setBusy(true);
    setError(null);
    try {
      const provider = createSelectAccountGoogleProvider();
      const result = await signInWithPopup(auth, provider);
      if (prevUid && result.user.uid === prevUid) {
        pushToast('Sudah menggunakan akun ini.', 'info', 'Akun');
        onClose();
        return;
      }
      // Different account selected: onAuthStateChanged in App.tsx performs full state cleanup and reload
      onClose();
      onSwitched?.();
      pushToast('Berhasil beralih akun. Memuat data pilot...', 'ok', 'Ganti Akun');
    } catch (err) {
      const mapped = mapFirebaseError(err);
      if (mapped.silent) {
        // Popup closed/cancelled — keep current session intact
        setError(null);
      } else {
        setError(mapped.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const isGuest = accountType === 'guest';

  return (
    <Modal open={open} onClose={handleClose} width="max-w-md" labelledBy="switch-modal-title">
      <LockedModalHeader
        id="switch-modal-title"
        title="Ganti Akun"
        busy={busy}
        onClose={handleClose}
      />

      <div className="space-y-4 p-5 sm:p-6">
        {isGuest ? (
          <InfoNote tone="coin" icon={<AlertTriangle size={16} />}>
            Progres <strong className="font-medium text-coin">Guest</strong> saat ini <strong className="text-fg">tidak otomatis berpindah</strong> ke akun Google tujuan. Jika ingin menyimpan progres ini, gunakan <strong className="text-fg">Hubungkan Google</strong>.
          </InfoNote>
        ) : (
          <p className="text-[13.5px] leading-relaxed text-fg-2">
            Kamu akan memilih akun Google lain. Progres akun <strong className="font-mono font-medium text-fg">{callsign}</strong> tetap tersimpan aman di cloud.
          </p>
        )}

        <p className="text-[12px] leading-snug text-fg-3">
          Sesi aktif tidak akan terputus jika jendela pemilihan akun Google ditutup.
        </p>

        {error && <ErrorBanner message={error} />}

        <div className="flex flex-col gap-2 pt-1">
          {isGuest && onLinkGoogle && (
            <GameButton
              variant="outline"
              size="md"
              upper={false}
              full
              disabled={busy}
              onClick={() => {
                if (busy) return;
                onClose();
                onLinkGoogle();
              }}
            >
              Hubungkan Google
            </GameButton>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <GameButton
              variant="quiet"
              size="md"
              upper={false}
              disabled={busy}
              onClick={handleClose}
              className="flex-1 sm:flex-none"
            >
              Batal
            </GameButton>
            <GameButton
              variant="outline"
              size="md"
              upper={false}
              disabled={busy}
              onClick={() => void handleSwitch()}
              icon={busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              className="flex-1 sm:flex-none"
            >
              {busy ? 'Membuka...' : isGuest ? 'Ganti ke Akun Google' : 'Pilih Akun Google'}
            </GameButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ── C. Hapus Akun Permanen ──────────────────────────────────────────────────

interface DeleteAccountModalProps {
  open: boolean;
  accountType: AccountType;
  callsign: string;
  onClose: () => void;
  onDeleted?: () => void;
}

export function DeleteAccountModal({
  open,
  accountType,
  callsign,
  onClose,
  onDeleted,
}: DeleteAccountModalProps) {
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [stepLabel, setStepLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setConfirmText('');
      setBusy(false);
      setStepLabel(null);
      setError(null);
    }
  }, [open]);

  const trimmed = confirmText.trim();
  const isConfirmed = trimmed === 'HAPUS' || (Boolean(callsign) && trimmed === callsign);

  const handleClose = () => {
    if (busy) return;
    onClose();
  };

  const handleDelete = async () => {
    if (busy || !isConfirmed) return;
    if (isAccountActionBlocked()) {
      warnAccountActionBlocked();
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      setError('Sesi akun tidak ditemukan. Silakan masuk kembali.');
      return;
    }

    setBusy(true);
    setError(null);

    const isGoogle =
      accountType === 'google' ||
      user.providerData.some((p) => p.providerId === 'google.com');

    try {
      // 1. Re-authentication (wajib untuk Google sebelum menghapus data apa pun)
      if (isGoogle) {
        setStepLabel('Memverifikasi ulang akun Google...');
        const provider = createSelectAccountGoogleProvider();
        const reauthCred = await reauthenticateWithPopup(user, provider);
        if (
          user.email &&
          reauthCred.user.email &&
          reauthCred.user.email.toLowerCase() !== user.email.toLowerCase()
        ) {
          setError('Email Google yang dipilih tidak cocok dengan akun yang sedang aktif. Penghapusan dibatalkan.');
          return;
        }
      }

      // 2. Hapus seluruh data dokumen backend (atomik writeBatch; lempar error jika gagal)
      setStepLabel('Menghapus data cloud...');
      await deleteAccountData();

      // 3. Hapus akun Firebase Auth PALING AKHIR
      setStepLabel('Menghapus akun...');
      try {
        await deleteUser(user);
      } catch (authErr) {
        const code = (authErr as { code?: string })?.code ?? '';
        if (code === 'auth/requires-recent-login') {
          if (isGoogle) {
            setError('Sesi login terlalu lama untuk menghapus akun Auth. Silakan verifikasi ulang lalu coba lagi.');
            return;
          }
          // Guest session cannot re-auth with Google; data is already gone so exit cleanly
          await signOut(auth).catch(() => {});
        } else {
          throw authErr;
        }
      }

      // 4. Bersihkan state lokal & cache lama, lalu kembali ke Gerbang Awal
      game.setRunSession(null);
      game.quitToHangar();
      resetProgress();
      clearLegacyLocalSave();
      onClose();
      onDeleted?.();
      pushToast('Akun dan seluruh data Nova Vanguard telah dihapus permanen.', 'ok', 'Akun Dihapus');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      const mapped = mapFirebaseError(err);
      if (mapped.silent) {
        setError('Verifikasi ulang dibatalkan. Tidak ada data yang dihapus.');
      } else if (code === 'auth/user-mismatch') {
        setError('Akun Google yang dipilih tidak cocok dengan akun yang sedang aktif. Penghapusan dibatalkan.');
      } else if (code === 'auth/requires-recent-login') {
        setError('Untuk keamanan, silakan verifikasi ulang akun Google kamu sebelum menghapus akun.');
      } else {
        setError(mapped.message);
      }
    } finally {
      setBusy(false);
      setStepLabel(null);
    }
  };

  return (
    <Modal open={open} onClose={handleClose} width="max-w-md" labelledBy="delete-modal-title">
      <LockedModalHeader
        id="delete-modal-title"
        title="Hapus Akun Permanen"
        busy={busy}
        onClose={handleClose}
      />

      <div className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
        <div className="flex items-start gap-2.5 text-[13px] leading-relaxed text-fg-2">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" />
          <p>
            Tindakan ini <strong className="font-medium text-danger">tidak dapat dibatalkan</strong>.
          </p>
        </div>

        <div className="space-y-3 border-y border-hairline py-3.5 text-[12.5px] leading-relaxed">
          <div>
            <div className="font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-danger">
              Akan Dihapus Permanen
            </div>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-fg-2">
              <li>Profil pilot, avatar, dan statistik tempur</li>
              <li>Callsign <span className="font-mono text-fg">{callsign}</span> dilepas agar dapat dipakai pemain lain</li>
              <li>Entri pada Leaderboard Global</li>
              <li>Seluruh progres cloud Nova Vanguard (koin, kapal, kontrak, Codex, achievement)</li>
            </ul>
          </div>

          <div className="border-t border-hairline pt-3">
            <div className="font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">
              Tetap Aman
            </div>
            <p className="mt-1 text-fg-2">
              {accountType === 'google'
                ? 'Akun Google pribadi kamu tidak ikut terhapus — hanya data permainan Nova Vanguard yang dihapus.'
                : 'Preferensi audio & grafis lokal pada perangkat ini tidak ikut terhapus.'}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="delete-confirm-input"
            className="block text-[12px] leading-snug text-fg-2"
          >
            Ketik <strong className="font-mono text-fg">HAPUS</strong> atau callsign{' '}
            <strong className="font-mono text-fg">{callsign}</strong> untuk mengonfirmasi:
          </label>
          <input
            id="delete-confirm-input"
            type="text"
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            value={confirmText}
            placeholder="HAPUS"
            onChange={(e) => setConfirmText(e.target.value)}
            className="h-10 w-full rounded-chip border border-line-strong bg-canvas px-3 font-mono text-[13px] text-fg placeholder:text-fg-3 focus:border-danger focus:outline-none disabled:opacity-60"
          />
        </div>

        {stepLabel && (
          <div className="flex items-center gap-2 font-mono text-[12px] text-fg-2">
            <Loader2 size={13} className="animate-spin text-accent" />
            <span>{stepLabel}</span>
          </div>
        )}

        {error && <ErrorBanner message={error} />}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <GameButton
            variant="quiet"
            size="md"
            upper={false}
            disabled={busy}
            onClick={handleClose}
            className="flex-1 sm:flex-none"
          >
            Batal
          </GameButton>
          <GameButton
            variant="danger"
            size="md"
            upper={false}
            disabled={!isConfirmed || busy}
            onClick={() => void handleDelete()}
            icon={busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            className="flex-1 sm:flex-none"
          >
            {busy ? 'Memproses...' : 'Hapus Permanen'}
          </GameButton>
        </div>
      </div>
    </Modal>
  );
}
