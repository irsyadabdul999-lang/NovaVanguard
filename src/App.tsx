import { Component, useCallback, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import {
  deleteUser,
  linkWithPopup,
  onAuthStateChanged,
  signInAnonymously,
  signInWithCredential,
  signInWithPopup,
  signOut,
  unlink,
  GoogleAuthProvider,
  type User,
} from 'firebase/auth';
import { AlertTriangle, RotateCcw, ShieldAlert, X } from 'lucide-react';
import type { AchievementDef, EngineMode, FloatText, HudSnapshot, RunStats, ScanInfo, ShipColorsTuple, ShipId } from './types';
import { ACHIEVEMENTS } from './data/achievements';
import type { DebriefMeta } from './game/GameEngine';
import { clearCloudState, hydrateSaveFromCloud, saveStore, useSave } from './game/Save';
import { dismissToast, game, pushToast, useToasts, type Toast } from './game/instance';
import {
  completeGoogleProfile,
  finalizeRun as finalizeRunCloud,
  initGuestProfile,
  loadPlayerDoc,
  reviveRun as reviveRunCloud,
  startRun as startRunCloud,
  upgradeGuestToGoogle,
} from './lib/api';
import { mapFirebaseError, showFirebaseErrorToast } from './lib/errors';
import { auth, googleProvider, testConnection } from './lib/firebase';
import type { AvatarId } from './types/firebase';
import { CallsignSetup } from './ui/CallsignSetup';
import { EntryGate } from './ui/EntryGate';
import { Hangar } from './ui/Hangar';
import { Hud, Overlays, type FlashKind } from './ui/Hud';
import { GameButton, Modal, ModalHeader, Emblem, fmt } from './ui/primitives';
import { Debrief, PauseMenu, ReviveOffer } from './ui/Screens';

const TOAST_COLOR: Record<Toast['kind'], string> = {
  ok: 'var(--sem-permanent)', warn: 'var(--sem-danger)', achievement: 'var(--sem-coin)', info: 'var(--accent-primary)',
};

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error): { error: Error | null } { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo): void { console.error('NOVA VANGUARD runtime error:', error, info); }
  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="panel w-full max-w-md p-6 text-center">
          <AlertTriangle size={32} className="mx-auto mb-3 text-coin" />
          <h1 className="font-display text-[20px] font-bold uppercase tracking-[0.14em] text-fg">Gangguan Sistem</h1>
          <p className="mt-2 text-[14px] leading-snug text-fg-2">Terjadi kesalahan saat menjalankan simulasi. Progresmu tersimpan aman di cloud.</p>
          <p className="mt-3 break-words rounded-[2px] border border-hairline bg-elevated p-2 font-mono text-[11px] text-danger">{this.state.error.message}</p>
          <button type="button" onClick={() => location.reload()}
            className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-[2px] border border-line-strong bg-elevated px-4 font-ui text-[13px] font-medium text-fg transition-colors hover:bg-accent hover:text-on-accent"
          ><RotateCcw size={15} /> Muat Ulang</button>
        </div>
      </div>
    );
  }
}

function ToastStack(): ReactNode {
  const toasts = useToasts();
  return (
    <div className="pointer-events-none fixed right-3 top-[4.5rem] z-[60] flex w-[min(92vw,340px)] flex-col gap-2 sm:right-4 sm:top-20">
      {toasts.map((t) => (
        <div key={t.id} className="panel animate-slide-in pointer-events-auto relative flex items-start gap-3 py-2.5 pl-4 pr-2">
          <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: TOAST_COLOR[t.kind] }} />
          <div className="min-w-0 flex-1">
            {t.title && <div className="font-display text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: TOAST_COLOR[t.kind] }}>{t.title}</div>}
            <div className="text-[13px] leading-snug text-fg">{t.msg}</div>
          </div>
          <button type="button" onClick={() => dismissToast(t.id)} aria-label="Tutup pesan" className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[2px] text-fg-3 transition-colors hover:bg-elevated hover:text-fg"><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}

type CallsignMode = 'new-google' | 'upgrade-guest' | null;

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const save = useSave();

  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [profileReady, setProfileReady] = useState(false);
  const [callsignMode, setCallsignMode] = useState<CallsignMode>(null);
  const [callsignBusy, setCallsignBusy] = useState(false);
  const [entryLoading, setEntryLoading] = useState<'google' | 'guest' | null>(null);
  const [entryError, setEntryError] = useState<string | null>(null);
  const [conflictCred, setConflictCred] = useState<ReturnType<typeof GoogleAuthProvider.credentialFromError>>(null);

  const [mode, setMode] = useState<EngineMode>('boot');
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [floats, setFloats] = useState<FloatText[]>([]);
  const [flash, setFlash] = useState<{ id: number; kind: FlashKind } | null>(null);
  const [debrief, setDebrief] = useState<{ run: RunStats; meta: DebriefMeta } | null>(null);
  const [revive, setRevive] = useState<number | null>(null);
  const [reviveBusy, setReviveBusy] = useState(false);
  const [reviveError, setReviveError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [scan, setScan] = useState<ScanInfo | null>(null);
  const [hangarFocus, setHangarFocus] = useState<ShipId | null>(null);
  const floatTimers = useRef<number[]>([]);
  const activeDebriefRunIdRef = useRef<string | null>(null);
  const pendingFinalizeRef = useRef<Promise<void> | null>(null);
  const restartingRef = useRef(false);
  const prevUidRef = useRef<string | null>(null);
  const toastedAchIdsRef = useRef<Set<string>>(new Set());

  const clearAccountLocalState = useCallback(() => {
    activeDebriefRunIdRef.current = null;
    pendingFinalizeRef.current = null;
    toastedAchIdsRef.current.clear();
    game.setRunSession(null);
    if (game.mode !== 'hangar' && game.mode !== 'boot') game.quitToHangar();
    clearCloudState();
    try {
      localStorage.removeItem('nova_vanguard_save_v1');
    } catch {
      // Ignore storage access errors in restricted iframes
    }
    setProfileReady(false);
    setCallsignMode(null);
  }, []);

  const syncHangarShip = useCallback(() => {
    const s = saveStore.get();
    const ship: ShipId = s.unlocked.includes(s.selectedShip) ? s.selectedShip : 'vanguard';
    game.showHangar(ship, s.colors[ship], !s.unlocked.includes(ship));
  }, []);

  // Verify Firestore reachability once on startup
  useEffect(() => {
    void testConnection();
  }, []);

  // Attach Three.js game engine
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    game.setCallbacks({
      onHud: setHud,
      onMode: setMode,
      onFloat: (f) => {
        setFloats((p) => [...p.slice(-14), f]);
        const t = window.setTimeout(() => setFloats((p) => p.filter((x) => x.id !== f.id)), 1200);
        floatTimers.current.push(t);
      },
      onFlash: (kind) => {
        const id = performance.now() + Math.random();
        setFlash({ id, kind });
        window.setTimeout(() => setFlash((f) => (f && f.id === id ? null : f)), 480);
      },
      onAchievement: (a: AchievementDef) => {
        toastedAchIdsRef.current.add(a.id);
        pushToast(`${a.name} terbuka · klaim +${fmt(a.reward)} koin`, 'achievement', 'Achievement');
      },
      onToast: (msg, kind) => pushToast(msg, kind ?? 'info'),
      onReviveOffer: (s) => {
        setRevive(s);
        setReviveError(null);
        setReviveBusy(false);
        setDebrief(null);
      },
      onDebrief: (run, meta) => {
        setRevive(null);
        setScan(null);
        setDebrief({ run, meta });

        const session = game.runSession;
        const trackedRunId = session?.runId ?? null;
        activeDebriefRunIdRef.current = trackedRunId;
        if (session) {
          game.setRunSession(null);
          const codexDiscovered = [...saveStore.get().scannedObstacles];
          const alreadyToasted = new Set([...(meta.toastedAchIds ?? []), ...toastedAchIdsRef.current]);
          const finalizeTask = finalizeRunCloud(session.runId, session.nonce, { ...run, codexDiscovered })
            .then(({ result, player }) => {
              const newlyUnlockedDefs = ACHIEVEMENTS.filter((a) => result.achievements.includes(a.id));
              if (!result.flagged) {
                for (const a of newlyUnlockedDefs) {
                  if (!alreadyToasted.has(a.id)) {
                    toastedAchIdsRef.current.add(a.id);
                    pushToast(`${a.name} terbuka · klaim +${fmt(a.reward)} koin`, 'achievement', 'Achievement');
                  }
                }
              }
              if (activeDebriefRunIdRef.current !== trackedRunId) return;
              setDebrief((prev) => {
                if (!prev) return prev;
                const mergedAchs = result.flagged
                  ? []
                  : [
                      ...prev.meta.newAchievements,
                      ...newlyUnlockedDefs.filter((a) => !prev.meta.newAchievements.some((x) => x.id === a.id)),
                    ];
                return {
                  ...prev,
                  meta: {
                    ...prev.meta,
                    verifying: false,
                    flagged: result.flagged,
                    isHighScore: result.flagged ? false : prev.meta.isHighScore,
                    isNewBestSector: result.flagged ? false : prev.meta.isNewBestSector,
                    coinsAfter: result.balance,
                    topRank: result.globalRank,
                    inTop10: result.inTop10,
                    contracts: player.contracts,
                    finishedContracts: result.flagged ? [] : prev.meta.finishedContracts,
                    newAchievements: mergedAchs,
                    verifyError: null,
                  },
                };
              });
            })
            .catch((err) => {
              if (activeDebriefRunIdRef.current !== trackedRunId) return;
              const mapped = mapFirebaseError(err);
              setDebrief((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  meta: {
                    ...prev.meta,
                    verifying: false,
                    verifyError: `Verifikasi server gagal: ${mapped.message}`,
                  },
                };
              });
            })
            .finally(() => {
              if (pendingFinalizeRef.current === finalizeTask) {
                pendingFinalizeRef.current = null;
              }
            });
          pendingFinalizeRef.current = finalizeTask;
        }
      },
      onScan: (s) => { flushSync(() => setScan(s)); },
    });
    game.attach(el);
    game.applySettings(saveStore.get().settings);
    game.showHangar('vanguard', saveStore.get().colors.vanguard, false);

    const noCtx = (e: MouseEvent): void => {
      if (game.mode !== 'hangar' && game.mode !== 'debrief') e.preventDefault();
    };
    window.addEventListener('contextmenu', noCtx);
    return () => {
      window.removeEventListener('contextmenu', noCtx);
      game.detach();
      floatTimers.current.forEach((t) => clearTimeout(t));
    };
  }, []);

  const loadProfileForUser = useCallback(async (user: User, announceGuest = false) => {
    setProfileLoading(true);
    setEntryError(null);
    try {
      const player = await loadPlayerDoc(user.uid);
      if (!player) {
        if (user.isAnonymous) {
          const guestDoc = await initGuestProfile();
          hydrateSaveFromCloud(guestDoc);
          setProfileReady(true);
          setCallsignMode(null);
          if (game.mode === 'hangar' || game.mode === 'boot') syncHangarShip();
          if (announceGuest) pushToast(`Selamat datang, ${guestDoc.displayName}.`, 'info', 'Sesi Guest');
        } else {
          // New Google user — ask for callsign before writing anything to Firestore
          setProfileReady(false);
          setCallsignMode('new-google');
        }
      } else if (
        player.accountType === 'guest' &&
        user.providerData.some((p) => p.providerId === 'google.com')
      ) {
        // Guest linked Google account but hasn't finished upgrading callsign
        hydrateSaveFromCloud(player);
        setProfileReady(true);
        setCallsignMode('upgrade-guest');
      } else {
        hydrateSaveFromCloud(player);
        setProfileReady(true);
        setCallsignMode(null);
        if (game.mode === 'hangar' || game.mode === 'boot') syncHangarShip();
      }
    } catch (err) {
      const mapped = mapFirebaseError(err);
      setEntryError(mapped.message);
      setProfileReady(false);
    } finally {
      setProfileLoading(false);
      setAuthReady(true);
    }
  }, [syncHangarShip]);

  // Firebase Auth Readiness Gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFbUser(user);
      if (!user) {
        prevUidRef.current = null;
        clearAccountLocalState();
        setAuthReady(true);
        return;
      }
      if (prevUidRef.current === user.uid) {
        return;
      }
      if (prevUidRef.current && prevUidRef.current !== user.uid) {
        clearAccountLocalState();
      }
      prevUidRef.current = user.uid;
      await loadProfileForUser(user, user.isAnonymous);
    });
    return () => unsub();
  }, [loadProfileForUser, clearAccountLocalState]);

  useEffect(() => { game.applySettings(save.settings); }, [save.settings]);
  useEffect(() => { if (mode === 'hangar') { setDebrief(null); setRevive(null); setFloats([]); setScan(null); } }, [mode]);
  useEffect(() => { if (mode !== 'playing') setScan(null); }, [mode]);

  // ── Auth Handlers ─────────────────────────────────────────────────────────
  const handleGoogleSignIn = useCallback(async () => {
    setEntryError(null);
    setEntryLoading('google');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const mapped = mapFirebaseError(err);
      if (!mapped.silent) setEntryError(mapped.message);
    } finally {
      setEntryLoading(null);
    }
  }, []);

  const handleGuestSignIn = useCallback(async () => {
    setEntryError(null);
    setEntryLoading('guest');
    try {
      await signInAnonymously(auth);
    } catch (err) {
      const mapped = mapFirebaseError(err);
      if (!mapped.silent) setEntryError(mapped.message);
    } finally {
      setEntryLoading(null);
    }
  }, []);

  const handleLinkGoogle = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    // Already linked via Google in Auth (e.g. previous upgrade dialog cancelled or reloaded)
    if (user.providerData.some((p) => p.providerId === 'google.com')) {
      setCallsignMode('upgrade-guest');
      return;
    }
    try {
      await linkWithPopup(user, googleProvider);
      setCallsignMode('upgrade-guest');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/provider-already-linked') {
        setCallsignMode('upgrade-guest');
        return;
      }
      if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
        const cred = GoogleAuthProvider.credentialFromError(err as Parameters<typeof GoogleAuthProvider.credentialFromError>[0]);
        if (cred) {
          setConflictCred(cred);
          return;
        }
        showFirebaseErrorToast(err, 'Akun Google Sudah Terdaftar');
        return;
      }
      showFirebaseErrorToast(err, 'Gagal Menghubungkan Google');
    }
  }, []);

  const handleSwitchToExistingGoogle = useCallback(async () => {
    if (!conflictCred) return;
    try {
      await signInWithCredential(auth, conflictCred);
      setConflictCred(null);
      pushToast('Beralih ke akun Google tersebut.', 'ok', 'Akun');
    } catch (err) {
      showFirebaseErrorToast(err, 'Gagal Beralih Akun');
    }
  }, [conflictCred]);

  const handleCallsignConfirm = useCallback(async (callsign: string, avatarId: AvatarId) => {
    setCallsignBusy(true);
    try {
      if (callsignMode === 'new-google') {
        const created = await completeGoogleProfile(callsign, avatarId);
        hydrateSaveFromCloud(created);
        setProfileReady(true);
        setCallsignMode(null);
        syncHangarShip();
        pushToast(`Selamat datang, ${created.displayName}!`, 'ok', 'Profil Aktif');
      } else if (callsignMode === 'upgrade-guest') {
        const updated = await upgradeGuestToGoogle(callsign, avatarId);
        hydrateSaveFromCloud(updated);
        setCallsignMode(null);
        pushToast(`Akun berhasil di-upgrade ke ${updated.displayName}.`, 'ok', 'Upgrade Berhasil');
      }
    } catch (err) {
      showFirebaseErrorToast(err, 'Gagal Menyimpan Callsign');
    } finally {
      setCallsignBusy(false);
    }
  }, [callsignMode, syncHangarShip]);

  const handleCallsignCancel = useCallback(async () => {
    const user = auth.currentUser;
    if (callsignMode === 'new-google') {
      try {
        if (user) {
          await deleteUser(user).catch(() => {});
          await signOut(auth).catch(() => {});
        }
      } finally {
        clearCloudState();
        setProfileReady(false);
        setCallsignMode(null);
      }
    } else if (callsignMode === 'upgrade-guest') {
      try {
        if (user && user.providerData.some((p) => p.providerId === 'google.com')) {
          await unlink(user, 'google.com').catch(() => {});
        }
      } finally {
        setCallsignMode(null);
        pushToast('Tautan Google dibatalkan. Kamu tetap bermain sebagai Guest.', 'info');
      }
    }
  }, [callsignMode]);

  const handleSignOut = useCallback(async () => {
    if (game.mode !== 'hangar' && game.mode !== 'boot') {
      pushToast('Akhiri misi terlebih dahulu sebelum keluar dari akun.', 'warn', 'Aksi Diblokir');
      return;
    }
    await signOut(auth);
    prevUidRef.current = null;
    clearAccountLocalState();
    pushToast('Berhasil keluar dari akun.', 'info');
  }, [clearAccountLocalState]);

  // ── Gameplay Handlers ─────────────────────────────────────────────────────
  const onLaunch = useCallback(async (id: ShipId, colors: ShipColorsTuple) => {
    if (launching) return;
    setLaunching(true);
    try {
      const session = await startRunCloud(id);
      game.setRunSession(session);
      game.launch(id, colors);
    } catch (err) {
      showFirebaseErrorToast(err, 'Gagal Memulai Misi');
    } finally {
      setLaunching(false);
    }
  }, [launching]);

  const toHangar = useCallback(async (focus?: ShipId) => {
    setHangarFocus(focus ?? null);
    game.quitToHangar();
    if (pendingFinalizeRef.current) {
      await pendingFinalizeRef.current;
    }
    const uid = auth.currentUser?.uid;
    if (uid) {
      try {
        const fresh = await loadPlayerDoc(uid);
        if (fresh) hydrateSaveFromCloud(fresh);
      } catch {
        // Keep current in-memory state if reload fails transiently
      }
    }
  }, []);

  const restart = useCallback(async () => {
    if (restartingRef.current) return;
    restartingRef.current = true;
    setRestarting(true);
    const shipId = game.r.shipId;
    try {
      if (pendingFinalizeRef.current) {
        await pendingFinalizeRef.current;
      }
      const session = await startRunCloud(shipId);
      activeDebriefRunIdRef.current = null;
      game.setRunSession(session);
      game.restart();
    } catch (err) {
      showFirebaseErrorToast(err, 'Gagal Mengulang Misi');
    } finally {
      restartingRef.current = false;
      setRestarting(false);
    }
  }, []);

  const resume = useCallback(() => { game.resume(); }, []);

  const doRevive = useCallback(async () => {
    if (reviveBusy || game.mode !== 'revive') return;
    const session = game.runSession;
    if (!session) {
      game.revive();
      return;
    }
    setReviveBusy(true);
    setReviveError(null);
    game.setRevivePending(true);
    try {
      await reviveRunCloud(session.runId, session.nonce);
      game.completePaidRevive();
    } catch (err) {
      const mapped = mapFirebaseError(err);
      setReviveError(mapped.message);
    } finally {
      game.setRevivePending(false);
      setReviveBusy(false);
    }
  }, [reviveBusy]);

  const endRun = useCallback(() => {
    if (reviveBusy) return;
    game.endRun();
  }, [reviveBusy]);
  const quitRun = useCallback(() => { game.abortRun('aborted'); }, []);
  const abortRestart = useCallback(() => { game.abortRun('restart'); }, []);

  const showEntryGate = authReady && !fbUser;
  const showProfileError = authReady && !!fbUser && !profileReady && callsignMode === null;
  const showHangar = authReady && fbUser && profileReady && mode === 'hangar';
  const inGame = mode === 'playing' || mode === 'launching' || mode === 'dying' || mode === 'revive';

  return (
    <ErrorBoundary>
      <div className="relative h-full w-full overflow-hidden bg-canvas text-fg">
        <div ref={host} className="absolute inset-0" />

        {(!authReady || (mode === 'boot' && !showEntryGate)) && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-canvas">
            <Emblem size={40} className="text-accent" />
            <div className="font-display text-[22px] font-bold uppercase tracking-[0.3em] text-fg">Nova Vanguard</div>
            <div className="h-[3px] w-40 overflow-hidden rounded-[1px] bg-fg-3/25"><div className="h-full w-1/2 animate-pulse-soft bg-accent" /></div>
            <div className="font-display text-[11px] font-semibold uppercase tracking-[0.24em] text-fg-3">Menginisialisasi sistem…</div>
          </div>
        )}

        {showEntryGate && (
          <EntryGate
            loading={entryLoading}
            error={entryError}
            onGoogleSignIn={() => void handleGoogleSignIn()}
            onGuestSignIn={() => void handleGuestSignIn()}
            onDismissError={() => setEntryError(null)}
          />
        )}

        {showProfileError && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-backdrop p-4">
            <div className="panel w-full max-w-md p-6 text-center">
              <AlertTriangle size={28} className="mx-auto mb-3 text-coin" />
              <h2 className="font-display text-[20px] font-bold uppercase tracking-[0.14em] text-fg">
                {profileLoading ? 'Memuat Profil…' : 'Gagal Memuat Profil'}
              </h2>
              <p className="mt-2 text-[13.5px] leading-snug text-fg-2">
                {profileLoading
                  ? 'Sedang menghubungkan ke data pilot di cloud.'
                  : (entryError ?? 'Koneksi ke server sedang terganggu. Silakan coba lagi.')}
              </p>
              {!profileLoading && (
                <div className="mt-5 flex justify-center gap-2">
                  <GameButton variant="cta" onClick={() => fbUser && void loadProfileForUser(fbUser, fbUser.isAnonymous)}>
                    Coba Lagi
                  </GameButton>
                  <GameButton variant="outline" upper={false} onClick={() => void handleSignOut().catch((err) => showFirebaseErrorToast(err, 'Gagal Keluar'))}>
                    Keluar
                  </GameButton>
                </div>
              )}
            </div>
          </div>
        )}

        {showHangar && (
          <Hangar
            onLaunch={(id, colors) => void onLaunch(id, colors)}
            initialShip={hangarFocus}
            launching={launching}
            onLinkGoogle={() => void handleLinkGoogle()}
            onSignOut={handleSignOut}
            onAccountDeleted={() => {
              prevUidRef.current = null;
              clearAccountLocalState();
            }}
          />
        )}

        {profileReady && inGame && hud && <Hud hud={hud} scan={scan} onPause={() => game.pause()} />}
        {profileReady && (inGame || mode === 'paused') && <Overlays floats={floats} flash={flash} lowHp={!!hud && hud.lowHp && mode === 'playing'} />}
        {profileReady && mode === 'paused' && <PauseMenu onResume={resume} onRestart={abortRestart} onQuit={quitRun} />}
        {profileReady && mode === 'revive' && (
          <ReviveOffer
            seconds={revive ?? 6}
            busy={reviveBusy}
            error={reviveError}
            onRevive={() => void doRevive()}
            onEnd={endRun}
          />
        )}
        {profileReady && mode === 'debrief' && debrief && (
          <Debrief
            run={debrief.run}
            meta={debrief.meta}
            restarting={restarting}
            onRetry={() => void restart()}
            onHangar={(focus) => void toHangar(focus)}
          />
        )}

        <CallsignSetup
          open={callsignMode !== null}
          mode={callsignMode ?? 'new-google'}
          initialAvatar={saveStore.getPlayerDoc()?.avatarId ?? 'alpha'}
          submitting={callsignBusy}
          onConfirm={handleCallsignConfirm}
          onCancel={() => void handleCallsignCancel()}
        />

        <Modal open={conflictCred !== null} onClose={() => setConflictCred(null)} width="max-w-md" labelledBy="conflict-title">
          <ModalHeader id="conflict-title" title="Akun Google Sudah Terdaftar" onClose={() => setConflictCred(null)} />
          <div className="space-y-4 p-6">
            <div className="flex items-start gap-3">
              <ShieldAlert size={20} className="mt-0.5 shrink-0 text-coin" />
              <p className="text-[13.5px] leading-relaxed text-fg-2">
                Akun Google ini sudah terhubung dengan profil pilot lain. Kamu dapat berpindah ke akun Google tersebut atau tetap menggunakan akun Guest saat ini.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <GameButton variant="cta" full onClick={() => void handleSwitchToExistingGoogle()}>
                Pindah ke Akun Google Tersebut
              </GameButton>
              <GameButton variant="outline" full upper={false} onClick={() => setConflictCred(null)}>
                Tetap di Akun Guest
              </GameButton>
            </div>
          </div>
        </Modal>

        <ToastStack />
      </div>
    </ErrorBoundary>
  );
}
