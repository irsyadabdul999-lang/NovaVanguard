import type { ActiveContract } from '../types';
import { claimContract, pendingClaims, useSave } from '../game/Save';
import { game, pushToast } from '../game/instance';
import { clampPct, CoinIcon, fmt, GameButton, ProgressBar } from './primitives';

/** Tombol "Klaim": satu-satunya jalan hadiah kontrak / achievement masuk ke saldo. Dipakai tab Kontrak,
 *  blok Pause, modal Achievement, dan baris Ringkasan Progres. */
export function ClaimButton({ reward, onClaim, label = 'Klaim', size = 'sm', className = '' }: {
  reward: number; onClaim: () => number | null; /** teks sebelum jumlah koin */ label?: string; size?: 'sm' | 'md' | 'lg'; className?: string;
}) {
  const click = (): void => {
    const paid = onClaim();
    if (paid === null || paid === 0) return;
    game.audio.playVictory();
    pushToast(`+${fmt(paid)} koin diklaim.`, 'ok', 'Hadiah diklaim');
  };
  return (
    <GameButton variant="cta-outline" size={size} className={className} onClick={click}>
      <CoinIcon size={12} />{label} +{fmt(reward)}
    </GameButton>
  );
}

function ContractRow({ c, last }: { c: ActiveContract; last: boolean }) {
  const done = c.done;
  return (
    <div className={`py-3 ${last ? 'pb-0' : 'border-b border-hairline'}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 text-[13px] leading-snug text-fg">{c.title}</span>
        {done ? (
          <ClaimButton reward={c.reward} onClaim={() => claimContract(c.uid)?.reward ?? null} className="shrink-0" />
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[13px] text-coin"><CoinIcon size={11} />+{fmt(c.reward)}</span>
        )}
      </div>
      {done ? (
        <div className="mt-2 flex items-center gap-2 font-mono text-[12px] text-perm">
          <ProgressBar pct={100} color="var(--sem-permanent)" className="flex-1" />
          <span>Target tercapai · hadiah siap diklaim</span>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-3">
          <ProgressBar pct={clampPct(c.progress / Math.max(1, c.target))} className="flex-1" />
          <span className="shrink-0 whitespace-nowrap font-mono text-[12px] text-fg-2">
            {fmt(c.progress)} / {fmt(c.target)}
            <span className="ml-1.5 font-ui text-[11px] text-fg-3">· {c.cumulative ? 'Akumulasi' : 'Per run'}</span>
          </span>
        </div>
      )}
    </div>
  );
}

/** Daftar 3 kontrak aktif — dipakai tab Kontrak (Hangar), blok samping Pause, dan Debrief. Baris dipisah hairline.
 *  Kontrak yang targetnya tercapai menampilkan tombol [Klaim]; slotnya baru diganti kontrak baru setelah diklaim. */
export function ContractsList({ className = '' }: { className?: string }) {
  const save = useSave();
  const list = save.contracts;
  if (list.length === 0) return <p className={`py-3 text-[13px] text-fg-3 ${className}`}>Misi baru sedang disiapkan…</p>;
  return (
    <div className={className}>
      {list.map((c, i) => <ContractRow key={c.uid} c={c} last={i === list.length - 1} />)}
    </div>
  );
}

export function ContractsPanel({ title = 'Kontrak Aktif', className = '' }: { title?: string; className?: string }) {
  const save = useSave();
  const { contracts: ready } = pendingClaims(save);
  return (
    <div className={className}>
      <div className="flex items-center justify-between">
        <span className="section-label">{title}</span>
        <span className={`font-mono text-[12px] ${ready.length > 0 ? 'text-coin' : 'text-fg-3'}`}>
          {ready.length > 0 ? `${ready.length} siap diklaim` : `${save.contracts.length} / 3`}
        </span>
      </div>
      <div className="mt-2"><ContractsList /></div>
    </div>
  );
}
