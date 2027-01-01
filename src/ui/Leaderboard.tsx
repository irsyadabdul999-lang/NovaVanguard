import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trophy, WifiOff } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { fetchLeaderboard, getGlobalRank } from '../lib/api';
import { auth, db } from '../lib/firebase';
import type { LeaderboardEntry } from '../types/firebase';
import { getShip } from '../data/ships';
import { PilotAvatar } from './PilotAvatar';
import { IconButton, Modal, fmt, fmtTime } from './primitives';

interface LeaderboardModalProps {
  open: boolean;
  onClose: () => void;
  onSelectPilot?: (uid: string) => void;
}

export function LeaderboardModal({ open, onClose, onSelectPilot }: LeaderboardModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [topEntries, setTopEntries] = useState<LeaderboardEntry[]>([]);
  const [userRank, setUserRank] = useState<number | null>(null);
  const [userEntry, setUserEntry] = useState<LeaderboardEntry | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const entries = await fetchLeaderboard();
      setTopEntries(entries);

      const currentUid = auth.currentUser?.uid;
      if (currentUid) {
        const idx = entries.findIndex((e) => e.uid === currentUid);
        if (idx !== -1) {
          setUserRank(idx + 1);
          setUserEntry(null);
        } else {
          const mySnap = await getDoc(doc(db, 'leaderboard', currentUid));
          if (mySnap.exists()) {
            const mine = mySnap.data() as LeaderboardEntry;
            setUserEntry(mine);
            const rank = await getGlobalRank(mine.score);
            setUserRank(rank);
          } else {
            setUserEntry(null);
            setUserRank(null);
          }
        }
      } else {
        setUserEntry(null);
        setUserRank(null);
      }
    } catch (err) {
      console.error('[Leaderboard] Failed to load:', err);
      setError('Gagal memuat leaderboard global. Periksa koneksi lalu coba muat ulang.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void loadData();
  }, [open, loadData]);

  return (
    <Modal open={open} onClose={onClose} labelledBy="leaderboard-title" width="max-w-5xl">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-hairline pl-5 pr-3">
        <Trophy size={16} className="shrink-0 text-coin" />
        <h2
          id="leaderboard-title"
          className="font-display text-[16px] font-semibold uppercase tracking-[0.18em] text-fg"
        >
          Leaderboard Global — Top 10 Pilot
        </h2>
        <div className="ml-auto flex items-center gap-1.5">
          <IconButton label="Muat ulang leaderboard" size={32} disabled={loading} onClick={() => void loadData()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </IconButton>
          <IconButton label="Tutup" size={32} onClick={onClose} silent>
            <span className="font-mono text-[14px] leading-none">✕</span>
          </IconButton>
        </div>
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-4">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="text-center">
              <Trophy size={32} className="mx-auto mb-3 animate-pulse text-accent" />
              <p className="text-[13px] text-fg-2">Memuat leaderboard global...</p>
            </div>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <WifiOff size={32} className="mb-3 text-danger" />
            <p className="max-w-sm text-[13px] text-fg-2">{error}</p>
            <button
              type="button"
              onClick={() => void loadData()}
              className="mt-4 inline-flex h-9 cursor-pointer items-center gap-2 rounded-chip border border-line-strong bg-elevated px-4 font-ui text-[13px] font-medium text-fg transition-colors hover:border-accent"
            >
              <RefreshCw size={14} /> Muat Ulang
            </button>
          </div>
        ) : topEntries.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <div className="text-center">
              <Trophy size={32} className="mx-auto mb-3 text-fg-3" />
              <p className="text-[13px] text-fg-2">Belum ada skor di leaderboard global.</p>
              <p className="mt-1 text-[12px] text-fg-3">Terbang sekarang dan jadilah pilot pertama di Top 10!</p>
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead>
                  <tr className="border-b border-hairline text-left">
                    <th className="w-12 pb-2 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">#</th>
                    <th className="pb-2 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">Pilot</th>
                    <th className="pb-2 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">Pesawat</th>
                    <th className="pb-2 text-right font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">Sektor/Wave</th>
                    <th className="pb-2 text-right font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">Waktu</th>
                    <th className="pb-2 text-right font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">Skor</th>
                  </tr>
                </thead>
                <tbody>
                  {topEntries.map((entry, index) => (
                    <LeaderboardRow
                      key={entry.uid}
                      entry={entry}
                      rank={index + 1}
                      isCurrentUser={entry.uid === auth.currentUser?.uid}
                      onSelect={onSelectPilot}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            {userEntry && userRank && userRank > 10 && (
              <div className="mt-6 border-t border-hairline pt-4">
                <p className="mb-2 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-fg-3">
                  Peringkat Kamu
                </p>
                <div className="overflow-x-auto rounded-chip border border-hairline bg-elevated/60">
                  <table className="w-full min-w-[640px]">
                    <tbody>
                      <LeaderboardRow
                        entry={userEntry}
                        rank={userRank}
                        isCurrentUser={true}
                        onSelect={onSelectPilot}
                      />
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <p className="mt-4 text-[11.5px] text-fg-3">
              Klik baris pilot untuk melihat profil publiknya.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

interface LeaderboardRowProps {
  entry: LeaderboardEntry;
  rank: number;
  isCurrentUser: boolean;
  onSelect?: (uid: string) => void;
}

function LeaderboardRow({ entry, rank, isCurrentUser, onSelect }: LeaderboardRowProps) {
  const ship = getShip(entry.shipId);
  const rankColor = rank === 1 ? '#f59e0b' : rank === 2 ? '#94a3b8' : rank === 3 ? '#d97706' : '';
  const isGuest = entry.accountType === 'guest';

  return (
    <tr
      onClick={() => onSelect?.(entry.uid)}
      className={`border-b border-hairline transition-colors last:border-0 ${
        onSelect ? 'cursor-pointer hover:bg-elevated/70' : ''
      } ${isCurrentUser ? 'bg-elevated/55' : ''}`}
    >
      <td className="py-3 pl-2 pr-3">
        <span
          className="inline-flex h-8 w-8 items-center justify-center rounded-chip border font-display text-[14px] font-bold tabular-nums"
          style={
            rankColor
              ? { borderColor: rankColor, color: rankColor, backgroundColor: `${rankColor}18` }
              : { borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }
          }
        >
          {rank}
        </span>
      </td>

      <td className="py-3 pr-4">
        <div className="flex items-center gap-2.5">
          <PilotAvatar avatarId={entry.avatarId} size={24} className="shrink-0" />
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-ui text-[14px] font-medium text-fg">
              {entry.displayName}
              {isCurrentUser && (
                <span className="ml-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
                  (Kamu)
                </span>
              )}
            </span>
            {isGuest && (
              <span className="inline-flex items-center rounded-chip border border-coin/45 bg-coin/10 px-1.5 py-0.5 font-display text-[10px] font-semibold uppercase tracking-[0.12em] text-coin">
                Guest
              </span>
            )}
          </div>
        </div>
      </td>

      <td className="py-3 pr-4">
        <div className="flex flex-col leading-tight">
          <span className="font-ui text-[13px] font-medium text-fg">{ship.name}</span>
          <span className="font-mono text-[11px] text-fg-3">{ship.code}</span>
        </div>
      </td>

      <td className="py-3 pr-4 text-right font-mono text-[13px] text-fg tabular-nums">
        S{entry.sector} / W{entry.wave}
      </td>

      <td className="py-3 pr-4 text-right font-mono text-[13px] text-fg tabular-nums">
        {fmtTime(entry.timeSec)}
      </td>

      <td className="py-3 pr-2 text-right font-mono text-[15px] font-semibold text-accent tabular-nums">
        {fmt(entry.score)}
      </td>
    </tr>
  );
}
