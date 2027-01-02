import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Link2, Loader2, LogOut, RefreshCw, ShieldCheck, UserRound,
} from 'lucide-react';
import { ACHIEVEMENTS } from '../data/achievements';
import { CODEX_TOTAL } from '../data/codex';
import { SHIPS, getShip } from '../data/ships';
import {
  checkCallsignAvailable,
  fetchPublicProfile,
  getGlobalRank,
  renamePilot,
  updateAvatar,
  validateCallsignFormat,
} from '../lib/api';
import { showFirebaseErrorToast } from '../lib/errors';
import { auth } from '../lib/firebase';
import { pushToast } from '../game/instance';
import { shipThumbKey } from '../game/CodexGallery';
import type { CloudPlayerDoc } from '../game/Save';
import type { ShipColorsTuple } from '../types';
import type { AvatarId, PublicProfileDocument } from '../types/firebase';
import {
  DeleteAccountModal,
  SignOutConfirmModal,
  SwitchAccountModal,
  isAccountActionBlocked,
  warnAccountActionBlocked,
} from './AccountModals';
import { CodexThumb } from './CodexThumb';
import { DestructiveRow } from './Menus';
import { AVATAR_IDS, PilotAvatar } from './PilotAvatar';
import { GameButton, Modal, ModalHeader, ProgressBar, clampPct, fmt, fmtTime } from './primitives';

interface ProfileModalProps {
  open: boolean;
  mode: 'public' | 'private';
  /** UID for public profile view */
  targetUid: string | null;
  /** Current player doc (used in private mode) */
  playerDoc?: CloudPlayerDoc | null;
  /** Trigger Google account linking for guest accounts */
  onLinkGoogle?: () => void;
  /** Sign out handler */
  onSignOut?: () => Promise<void> | void;
  /** Callback after account deletion completes */
  onAccountDeleted?: () => void;
  onClose: () => void;
}

function fmtJoinMonth(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  } catch {
    return '—';
  }
}

type RenameState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'valid' }
  | { status: 'error'; message: string };

export function ProfileModal({
  open,
  mode,
  targetUid,
  playerDoc,
  onLinkGoogle,
  onSignOut,
  onAccountDeleted,
  onClose,
}: ProfileModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicProfileDocument | null>(null);
  const [rank, setRank] = useState<number | null>(null);
  const [avatarBusy, setAvatarBusy] = useState<AvatarId | null>(null);

  const [newName, setNewName] = useState('');
  const [renameState, setRenameState] = useState<RenameState>({ status: 'idle' });
  const [renaming, setRenaming] = useState(false);
  const [accountModal, setAccountModal] = useState<'signout' | 'switch' | 'delete' | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    if (!open) setAccountModal(null);
  }, [open]);

  const openAccountModal = (kind: 'signout' | 'switch' | 'delete') => {
    if (isAccountActionBlocked()) {
      warnAccountActionBlocked();
      return;
    }
    setAccountModal(kind);
  };

  const safeClose = () => {
    if (accountModal !== null) return;
    onClose();
  };

  const effectiveUid = mode === 'private' ? (playerDoc?.uid ?? auth.currentUser?.uid ?? null) : targetUid;

  useEffect(() => {
    if (!open || !effectiveUid) return;
    let alive = true;
    setLoading(true);
    setError(null);
    setRank(null);
    setProfile((prev) => (prev && prev.uid === effectiveUid ? prev : null));

    (async () => {
      try {
        const pub = await fetchPublicProfile(effectiveUid);
        if (!alive) return;
        setProfile(pub);
        const bestScore = mode === 'private' ? (playerDoc?.highScore ?? pub?.highScore ?? 0) : (pub?.highScore ?? 0);
        if (bestScore > 0) {
          const r = await getGlobalRank(bestScore);
          if (alive) setRank(r);
        }
      } catch (err) {
        if (!alive) return;
        console.error('[ProfileModal] Failed to load profile:', err);
        setError('Gagal memuat profil pilot.');
      } finally {
        if (alive) setLoading(false);
      }
    })();

    return () => { alive = false; };
  }, [open, effectiveUid, mode, playerDoc?.highScore, playerDoc?.displayName, playerDoc?.avatarId]);

  useEffect(() => {
    if (open && mode === 'private' && playerDoc) {
      setNewName(playerDoc.displayName);
      setRenameState({ status: 'idle' });
    }
  }, [open, mode, playerDoc?.displayName]);

  useEffect(() => {
    if (!open || mode !== 'private' || !playerDoc || playerDoc.accountType === 'guest') return;
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const trimmed = newName.trim();
    if (!trimmed || trimmed === playerDoc.displayName) {
      setRenameState({ status: 'idle' });
      return;
    }

    const fmtCheck = validateCallsignFormat(trimmed, false);
    if (!fmtCheck.valid) {
      setRenameState({ status: 'error', message: fmtCheck.reason ?? 'Callsign tidak valid.' });
      return;
    }

    setRenameState({ status: 'checking' });
    const myReq = ++reqIdRef.current;

    debounceRef.current = setTimeout(async () => {
      try {
        const res = await checkCallsignAvailable(trimmed, playerDoc.uid);
        if (myReq !== reqIdRef.current) return;
        setRenameState(
          res.available
            ? { status: 'valid' }
            : { status: 'error', message: res.reason ?? 'Callsign sudah dipakai.' },
        );
      } catch {
        if (myReq !== reqIdRef.current) return;
        setRenameState({ status: 'error', message: 'Gagal memeriksa ketersediaan.' });
      }
    }, 400);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [newName, open, mode, playerDoc]);

  const handleAvatarSelect = async (id: AvatarId) => {
    if (mode !== 'private' || !playerDoc || playerDoc.avatarId === id || avatarBusy) return;
    setAvatarBusy(id);
    try {
      await updateAvatar(id);
      setProfile((prev) => (prev ? { ...prev, avatarId: id } : prev));
      pushToast('Avatar pilot diperbarui.', 'ok', 'Profil');
    } catch (err) {
      showFirebaseErrorToast(err, 'Gagal Ubah Avatar');
    } finally {
      setAvatarBusy(null);
    }
  };

  const handleRenameSubmit = async () => {
    if (mode !== 'private' || !playerDoc || playerDoc.accountType === 'guest') return;
    const trimmed = newName.trim();
    if (renameState.status !== 'valid' || !trimmed) return;
    setRenaming(true);
    try {
      const updated = await renamePilot(trimmed);
      setProfile((prev) => (prev ? { ...prev, displayName: updated.displayName } : prev));
      setRenameState({ status: 'idle' });
      pushToast(`Callsign diubah menjadi ${updated.displayName}.`, 'ok', 'Profil');
    } catch (err) {
      showFirebaseErrorToast(err, 'Gagal Ubah Callsign');
    } finally {
      setRenaming(false);
    }
  };

  // Merge private player doc over public profile for immediate reactivity
  const displayName = mode === 'private' ? (playerDoc?.displayName ?? profile?.displayName ?? '—') : (profile?.displayName ?? '—');
  const avatarId: AvatarId = mode === 'private' ? (playerDoc?.avatarId ?? profile?.avatarId ?? 'alpha') : (profile?.avatarId ?? 'alpha');
  const accountType = mode === 'private' ? (playerDoc?.accountType ?? profile?.accountType ?? 'guest') : (profile?.accountType ?? 'guest');
  const createdAt = mode === 'private' ? (playerDoc?.createdAt ?? profile?.createdAt ?? Date.now()) : (profile?.createdAt ?? Date.now());
  const highScore = mode === 'private' ? (playerDoc?.highScore ?? profile?.highScore ?? 0) : (profile?.highScore ?? 0);
  const bestSector = mode === 'private' ? (playerDoc?.bestSector ?? profile?.bestSector ?? 1) : (profile?.bestSector ?? 1);
  const bestWave = mode === 'private' ? (playerDoc?.bestWave ?? profile?.bestWave ?? 0) : (profile?.bestWave ?? 0);
  const bestTimeSec = mode === 'private' ? (playerDoc?.bestTimeSec ?? profile?.bestTimeSec ?? 0) : (profile?.bestTimeSec ?? 0);
  const totalRuns = mode === 'private' ? (playerDoc?.totalRuns ?? profile?.totalRuns ?? 0) : (profile?.totalRuns ?? 0);
  const totalBosses = mode === 'private' ? (playerDoc?.totalBossesDefeated ?? profile?.totalBossesDefeated ?? 0) : (profile?.totalBossesDefeated ?? 0);
  const totalCoinsEarned = mode === 'private' ? (playerDoc?.totalCoinsEarned ?? profile?.totalCoinsEarned ?? 0) : (profile?.totalCoinsEarned ?? 0);

  const shipsUnlocked = mode === 'private' ? (playerDoc?.unlockedShips?.length ?? 1) : (profile?.counts?.shipsUnlocked ?? 1);
  const codexFound = mode === 'private' ? (playerDoc?.codexDiscovered?.length ?? 0) : (profile?.counts?.codexDiscovered ?? 0);
  const achUnlocked = mode === 'private' ? (playerDoc?.achievements?.length ?? 0) : (profile?.counts?.achievementsUnlocked ?? 0);

  const featured = profile?.featuredShip;
  const featuredShip = featured ? getShip(featured.shipId) : getShip(playerDoc?.selectedShipId ?? 'vanguard');
  const rawFeaturedColors = featured?.colors ?? playerDoc?.shipColors?.[featuredShip.id] ?? featuredShip.defaultColors;
  const featuredColors: ShipColorsTuple =
    Array.isArray(rawFeaturedColors) &&
    rawFeaturedColors.length === 3 &&
    rawFeaturedColors.every((c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))
      ? (rawFeaturedColors as ShipColorsTuple)
      : featuredShip.defaultColors;

  return (
    <>
    <Modal open={open} onClose={safeClose} width="max-w-3xl" labelledBy="profile-modal-title">
      <ModalHeader
        id="profile-modal-title"
        title={mode === 'private' ? 'Profil Pilot & Akun' : 'Profil Pilot Publik'}
        onClose={safeClose}
      />

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
        {loading && !profile && mode === 'public' ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Loader2 size={28} className="animate-spin text-accent" />
            <p className="mt-3 text-[13px] text-fg-2">Memuat profil pilot...</p>
          </div>
        ) : error && mode === 'public' ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <AlertTriangle size={28} className="text-danger" />
            <p className="mt-3 text-[13px] text-fg-2">{error}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-[220px_1fr]">
            {/* Left Identity Column */}
            <div className="flex flex-col items-center rounded-chip border border-hairline bg-elevated/45 p-5 text-center">
              <div className="rounded-chip border border-line-strong bg-canvas/70 p-2">
                <PilotAvatar avatarId={avatarId} size={96} />
              </div>

              <div className="mt-4 break-all font-display text-[22px] font-bold uppercase leading-tight tracking-[0.08em] text-fg">
                {displayName}
              </div>

              <div className="mt-2">
                {accountType === 'google' ? (
                  <span className="inline-flex items-center gap-1 rounded-chip border border-permanent/50 bg-permanent/10 px-2 py-0.5 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-permanent">
                    <ShieldCheck size={11} /> Google
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-chip border border-coin/50 bg-coin/10 px-2 py-0.5 font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-coin">
                    <UserRound size={11} /> Guest
                  </span>
                )}
              </div>

              <div className="mt-5 w-full space-y-2.5 border-t border-hairline pt-4 text-left text-[12px]">
                <div className="flex items-center justify-between">
                  <span className="text-fg-3">Peringkat Global</span>
                  <span className="font-mono font-medium text-accent tabular-nums">
                    {rank ? `#${rank}` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-fg-3">Bergabung</span>
                  <span className="font-mono text-fg-2">{fmtJoinMonth(createdAt)}</span>
                </div>
              </div>
            </div>

            {/* Right Stats & Account Column */}
            <div className="flex flex-col gap-5">
              {/* Combat Stats */}
              <section>
                <h3 className="mb-2.5 font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-fg-3">
                  Statistik Tempur
                </h3>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  <StatTile label="Skor Terbaik" value={fmt(highScore)} accent />
                  <StatTile label="Sektor / Wave" value={`S${bestSector} / W${bestWave || 1}`} />
                  <StatTile label="Waktu Terbaik" value={fmtTime(bestTimeSec)} />
                  <StatTile label="Total Misi" value={fmt(totalRuns)} />
                  <StatTile label="Bos Dikalahkan" value={fmt(totalBosses)} />
                  <StatTile label="Koin Terkumpul" value={fmt(totalCoinsEarned)} coin />
                </div>
              </section>

              {/* Featured Ship */}
              <section className="rounded-chip border border-hairline bg-elevated/40 p-3.5">
                <div className="flex items-center gap-3">
                  <CodexThumb
                    id={shipThumbKey(featuredShip.id, featuredColors)}
                    size={64}
                    className="rounded-[2px] border border-hairline bg-canvas/70"
                    fallback={<span className="font-mono text-[10px] tracking-[0.06em] text-fg-3">{featuredShip.code}</span>}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">
                      Pesawat Andalan
                    </div>
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-display text-[16px] font-bold uppercase tracking-[0.06em] text-fg">
                        {featuredShip.name}
                      </span>
                      <span className="font-mono text-[11px] text-fg-3">{featuredShip.code}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1" title="Skema warna pesawat">
                    {featuredColors.map((hex, i) => (
                      <span
                        key={i}
                        className="h-3.5 w-3.5 rounded-[2px] border border-white/20"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 border-t border-hairline pt-2 font-mono text-[11.5px] text-fg-2 tabular-nums">
                  {mode === 'private' && loading && !profile ? (
                    <span className="text-fg-3">Memuat statistik pesawat...</span>
                  ) : (
                    <>
                      <span>Pemakaian: {featured?.usagePercent ?? 0}% ({featured?.runsCount ?? 0} misi)</span>
                      <span>Rekor: {fmt(featured?.bestScore ?? 0)}</span>
                    </>
                  )}
                </div>
              </section>

              {/* Collection Progress */}
              <section>
                <h3 className="mb-2.5 font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-fg-3">
                  Progres Koleksi
                </h3>
                <div className="space-y-3 rounded-chip border border-hairline bg-elevated/35 p-3.5">
                  <CollectionBar label="Armada Pesawat" cur={shipsUnlocked} total={SHIPS.length} color="var(--accent-primary)" />
                  <CollectionBar label="Codex Rintangan & Bos" cur={codexFound} total={CODEX_TOTAL} color="var(--sem-permanent)" />
                  <CollectionBar label="Achievement" cur={achUnlocked} total={ACHIEVEMENTS.length} color="var(--sem-coin)" />
                </div>
              </section>

              {/* Private Account Controls */}
              {mode === 'private' && playerDoc && (
                <>
                  <section>
                    <h3 className="mb-2.5 font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-fg-3">
                      Pilih Avatar Pilot
                    </h3>
                    <div className="grid grid-cols-6 gap-2">
                      {AVATAR_IDS.map((id) => {
                        const active = playerDoc.avatarId === id;
                        const busy = avatarBusy === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            disabled={avatarBusy !== null}
                            onClick={() => void handleAvatarSelect(id)}
                            aria-label={`Pilih avatar ${id}`}
                            aria-pressed={active}
                            className={`relative flex cursor-pointer items-center justify-center rounded-chip border p-1.5 transition-colors disabled:opacity-60 ${
                              active
                                ? 'border-accent bg-accent/15'
                                : 'border-hairline bg-elevated hover:border-line-strong hover:bg-canvas'
                            }`}
                          >
                            <PilotAvatar avatarId={id} size={48} className="h-9 w-9" />
                            {busy && (
                              <span className="absolute inset-0 flex items-center justify-center rounded-chip bg-canvas/70">
                                <Loader2 size={14} className="animate-spin text-accent" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section className="rounded-chip border border-hairline bg-elevated/40 p-4">
                    <h3 className="font-display text-[12px] font-semibold uppercase tracking-[0.16em] text-fg-3">
                      Status Akun
                    </h3>

                    {playerDoc.accountType === 'guest' ? (
                      <div className="mt-3 space-y-3">
                        <p className="text-[12.5px] leading-relaxed text-fg-2">
                          Kamu sedang bermain sebagai <strong className="text-coin">Guest</strong>. Progres tersimpan di cloud pada perangkat ini, namun callsign tidak dapat diganti sebelum dihubungkan ke Google.
                        </p>
                        <div className="flex flex-col gap-2">
                          <label className="text-[11px] font-medium uppercase tracking-[0.12em] text-fg-3">
                            Callsign (Terkunci untuk Guest)
                          </label>
                          <input
                            type="text"
                            value={playerDoc.displayName}
                            disabled
                            className="h-10 rounded-chip border border-hairline bg-canvas/60 px-3 font-mono text-[13px] text-fg-3"
                          />
                        </div>
                        <div className="flex flex-col gap-2 pt-1">
                          {onLinkGoogle && (
                            <GameButton
                              variant="cta"
                              size="md"
                              full
                              onClick={() => {
                                onClose();
                                onLinkGoogle();
                              }}
                              icon={<Link2 size={15} />}
                            >
                              Hubungkan Akun Google
                            </GameButton>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            <GameButton
                              variant="outline"
                              size="md"
                              upper={false}
                              onClick={() => openAccountModal('switch')}
                              icon={<RefreshCw size={14} />}
                              className="flex-1"
                            >
                              Ganti Akun
                            </GameButton>
                            {onSignOut && (
                              <GameButton
                                variant="outline"
                                size="md"
                                upper={false}
                                onClick={() => openAccountModal('signout')}
                                icon={<LogOut size={14} />}
                                className="flex-1"
                              >
                                Keluar
                              </GameButton>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 space-y-3">
                        {playerDoc.emailMasked && (
                          <div className="text-[12px] text-fg-2">
                            Email tertaut:{' '}
                            <span className="font-mono text-fg">{playerDoc.emailMasked}</span>
                          </div>
                        )}
                        <div className="flex flex-col gap-1.5">
                          <label
                            htmlFor="profile-rename-input"
                            className="text-[11px] font-medium uppercase tracking-[0.12em] text-fg-3"
                          >
                            Ganti Callsign
                          </label>
                          <div className="flex gap-2">
                            <input
                              id="profile-rename-input"
                              type="text"
                              maxLength={16}
                              value={newName}
                              disabled={renaming}
                              onChange={(e) => setNewName(e.target.value)}
                              className="h-10 min-w-0 flex-1 rounded-chip border border-line-strong bg-canvas px-3 font-mono text-[13px] text-fg focus:border-accent focus:outline-none disabled:opacity-60"
                            />
                            <GameButton
                              variant="cta"
                              size="md"
                              disabled={renameState.status !== 'valid' || renaming}
                              onClick={() => void handleRenameSubmit()}
                            >
                              {renaming ? 'Menyimpan...' : 'Simpan'}
                            </GameButton>
                          </div>
                          <div className="min-h-[16px] font-mono text-[11.5px]">
                            {renameState.status === 'checking' && (
                              <span className="inline-flex items-center gap-1 text-fg-2">
                                <Loader2 size={12} className="animate-spin text-accent" /> Memeriksa...
                              </span>
                            )}
                            {renameState.status === 'valid' && (
                              <span className="inline-flex items-center gap-1 text-permanent">
                                <CheckCircle2 size={12} /> Callsign tersedia
                              </span>
                            )}
                            {renameState.status === 'error' && (
                              <span className="inline-flex items-center gap-1 text-danger">
                                <AlertTriangle size={12} /> {renameState.message}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
                          <GameButton
                            variant="outline"
                            size="sm"
                            upper={false}
                            onClick={() => openAccountModal('switch')}
                            icon={<RefreshCw size={14} />}
                          >
                            Ganti Akun
                          </GameButton>
                          {onSignOut && (
                            <GameButton
                              variant="outline"
                              size="sm"
                              upper={false}
                              onClick={() => openAccountModal('signout')}
                              icon={<LogOut size={14} />}
                            >
                              Keluar dari Akun
                            </GameButton>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="mt-4 border-t border-hairline pt-4">
                      <DestructiveRow
                        title="Hapus Akun Permanen"
                        desc="Menghapus profil pilot, callsign, peringkat Leaderboard, dan seluruh progres cloud."
                        confirmLabel="Hapus"
                        tone="danger"
                        confirming={false}
                        onAsk={() => openAccountModal('delete')}
                        onCancel={() => {}}
                        onConfirm={() => {}}
                      />
                    </div>
                  </section>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>

    {mode === 'private' && playerDoc && (
      <>
        {onSignOut && (
          <SignOutConfirmModal
            open={open && accountModal === 'signout'}
            accountType={playerDoc.accountType}
            callsign={playerDoc.displayName}
            onClose={() => setAccountModal(null)}
            onConfirmSignOut={onSignOut}
            onLinkGoogle={onLinkGoogle}
          />
        )}
        <SwitchAccountModal
          open={open && accountModal === 'switch'}
          accountType={playerDoc.accountType}
          callsign={playerDoc.displayName}
          onClose={() => setAccountModal(null)}
          onLinkGoogle={onLinkGoogle}
          onSwitched={() => {
            setAccountModal(null);
            onClose();
          }}
        />
        <DeleteAccountModal
          open={open && accountModal === 'delete'}
          accountType={playerDoc.accountType}
          callsign={playerDoc.displayName}
          onClose={() => setAccountModal(null)}
          onDeleted={() => {
            setAccountModal(null);
            onClose();
            onAccountDeleted?.();
          }}
        />
      </>
    )}
    </>
  );
}

function StatTile({ label, value, accent, coin }: { label: string; value: string; accent?: boolean; coin?: boolean }) {
  return (
    <div className="rounded-chip border border-hairline bg-elevated/45 px-3 py-2.5">
      <div className="text-[11px] text-fg-3">{label}</div>
      <div
        className={`mt-0.5 font-mono text-[16px] font-medium tabular-nums ${
          accent ? 'text-accent' : coin ? 'text-coin' : 'text-fg'
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function CollectionBar({ label, cur, total, color }: { label: string; cur: number; total: number; color: string }) {
  const safeCur = Math.min(total, Math.max(0, cur));
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[12px]">
        <span className="text-fg-2">{label}</span>
        <span className="font-mono text-fg tabular-nums">
          {safeCur} / {total}
        </span>
      </div>
      <ProgressBar pct={clampPct(safeCur / Math.max(1, total))} color={color} />
    </div>
  );
}
