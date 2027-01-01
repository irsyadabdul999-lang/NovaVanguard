import { AlertTriangle, ShieldCheck, UserRound } from 'lucide-react';
import { Emblem, GameButton } from './primitives';

interface EntryGateProps {
  loading: 'google' | 'guest' | null;
  error: string | null;
  onGoogleSignIn: () => void;
  onGuestSignIn: () => void;
  onDismissError?: () => void;
}

export function EntryGate({
  loading,
  error,
  onGoogleSignIn,
  onGuestSignIn,
  onDismissError,
}: EntryGateProps) {
  const busy = loading !== null;

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-canvas/55 p-4 backdrop-blur-[2px]">
      <div className="panel animate-rise relative w-full max-w-[440px] px-7 py-8 sm:px-8 sm:py-9">
        <div className="flex flex-col items-center text-center">
          <Emblem size={42} className="text-accent" />
          <h1 className="mt-4 font-display text-[36px] font-bold uppercase leading-none tracking-[0.16em] text-fg sm:text-[42px]">
            Nova Vanguard
          </h1>
          <p className="mt-2 font-display text-[12px] font-semibold uppercase tracking-[0.22em] text-accent">
            Tactical Aerospace Telemetry
          </p>
          <p className="mt-3 max-w-[34ch] text-[13px] leading-relaxed text-fg-2">
            Masuk untuk menyimpan progres armada, pencapaian, kontrak, dan peringkat global di cloud.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-chip border border-danger/55 bg-danger/10 px-3.5 py-2.5 text-left"
          >
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" />
            <div className="min-w-0 flex-1 text-[12.5px] leading-snug text-fg">
              {error}
            </div>
            {onDismissError && (
              <button
                type="button"
                onClick={onDismissError}
                className="shrink-0 cursor-pointer font-mono text-[11px] uppercase text-fg-3 hover:text-fg"
              >
                Tutup
              </button>
            )}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3">
          <GameButton
            variant="cta"
            size="lg"
            full
            disabled={busy}
            onClick={onGoogleSignIn}
            icon={<ShieldCheck size={17} />}
          >
            {loading === 'google' ? 'Menghubungkan Google...' : 'Masuk dengan Google'}
          </GameButton>

          <GameButton
            variant="outline"
            size="lg"
            full
            disabled={busy}
            onClick={onGuestSignIn}
            icon={<UserRound size={17} />}
          >
            {loading === 'guest' ? 'Menyiapkan Sesi Guest...' : 'Main sebagai Guest'}
          </GameButton>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-2.5 border-t border-hairline pt-4 text-left text-[12px] leading-snug text-fg-3">
          <div className="flex items-start gap-2">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-permanent" />
            <span>
              <strong className="font-medium text-fg-2">Akun Google:</strong> pilih callsign unik, sinkron lintas perangkat, dan progres permanen.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-coin" />
            <span>
              <strong className="font-medium text-fg-2">Guest:</strong> langsung terbang dengan callsign acak. Dapat dihubungkan ke Google kapan saja tanpa kehilangan progres.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
