import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { ActiveContract } from '../types';
import { pendingClaims, useSave } from '../game/Save';
import { claimContract as claimContractCloud } from '../lib/api';
import { showFirebaseErrorToast } from '../lib/errors';
import { game, pushToast } from '../game/instance';
import { clampPct, CoinIcon, fmt, GameButton, ProgressBar } from './primitives';

export function ClaimButton({
  reward,
  onClaim,
  label = 'Klaim',
  size = 'sm',
  disabled = false,
  className = '',
}: {
  reward: number;
  onClaim: () => Promise<number | null> | number | null;
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);

  const click = async (): Promise<void> => {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const paid = await onClaim();
      if (paid === null || paid === 0) return;
      game.audio.playVictory();
      pushToast(`+${fmt(paid)} koin diklaim.`, 'ok', 'Hadiah diklaim');
    } catch (err) {
      showFirebaseErrorToast(err, 'Gagal Klaim Hadiah');
    } finally {
      setBusy(false);
    }
  };

  return (
    <GameButton
      variant="cta-outline"
      size={size}
      disabled={busy || disabled}
      className={className}
      onClick={() => void click()}
    >
      {busy ? <Loader2 size={12} className="animate-spin" /> : <CoinIcon size={12} />}
      {busy ? 'Memproses...' : `${label} +${fmt(reward)}`}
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
          <ClaimButton
            reward={c.reward}
            onClaim={async () => {
              const res = await claimContractCloud(c.uid);
              return res.reward;
            }}
            className="shrink-0"
          />
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[13px] text-coin">
            <CoinIcon size={11} />+{fmt(c.reward)}
          </span>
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
