/**
 * Leaderboard Modal - Global Top 10 Pilot Rankings
 * 
 * Requirements:
 * - Header: "LEADERBOARD GLOBAL — TOP 10 PILOT"
 * - Query Firestore leaderboard collection: orderBy('score', 'desc'), limit(10)
 * - Table columns: # | Pilot | Pesawat Andalan | Sektor/Wave | Waktu | Skor
 * - Pilot column: avatar (24px) + callsign + GUEST badge (if accountType === 'guest')
 * - Rank colors: #1 gold (#f59e0b), #2 silver (#94a3b8), #3 bronze (#d97706)
 * - Highlight current user with "(KAMU)" suffix
 * - Show global rank if current user is not in Top 10
 */

import { useEffect, useState } from 'react';
import { X, Trophy } from 'lucide-react';
import { collection, query, orderBy, limit, getDocs, where } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import type { LeaderboardEntry } from '../types/firebase';
import { PilotAvatar } from './PilotAvatar';
import { getShip } from '../data/ships';
import { Modal, ModalHeader, IconButton, fmt, fmtTime } from './primitives';
import { game } from '../game/instance';

interface LeaderboardModalProps {
  open: boolean;
  onClose: () => void;
}

export function LeaderboardModal({ open, onClose }: LeaderboardModalProps) {
  const [loading, setLoading] = useState(true);
  const [topEntries, setTopEntries] = useState<LeaderboardEntry[]>([]);
  const [userRank, setUserRank] = useState<number | null>(null);
  const [userEntry, setUserEntry] = useState<LeaderboardEntry | null>(null);

  useEffect(() => {
    if (!open) return;

    const fetchLeaderboard = async () => {
      setLoading(true);
      try {
        // Query top 10 from leaderboard collection
        const q = query(
          collection(db, 'leaderboard'),
          orderBy('score', 'desc'),
          limit(10)
        );
        
        const snapshot = await getDocs(q);
        const entries: LeaderboardEntry[] = [];
        
        snapshot.forEach((doc) => {
          entries.push(doc.data() as LeaderboardEntry);
        });
        
        setTopEntries(entries);

        // Check if current user is in top 10
        const currentUid = auth.currentUser?.uid;
        if (currentUid) {
          const userInTop10 = entries.findIndex(e => e.uid === currentUid);
          
          if (userInTop10 !== -1) {
            // User is in top 10
            setUserRank(userInTop10 + 1);
            setUserEntry(null);
          } else {
            // User is not in top 10 - fetch their rank
            await fetchUserRank(currentUid, entries[9]?.score ?? 0);
          }
        }
      } catch (error) {
        console.error('[Leaderboard] Error fetching leaderboard:', error);
      } finally {
        setLoading(false);
      }
    };

    // Fetch user's rank if not in top 10
    const fetchUserRank = async (uid: string, minTop10Score: number) => {
      try {
        // Get user's leaderboard entry
        const userQuery = query(
          collection(db, 'leaderboard'),
          where('uid', '==', uid),
          limit(1)
        );
        
        const userSnapshot = await getDocs(userQuery);
        
        if (!userSnapshot.empty) {
          const userDoc = userSnapshot.docs[0];
          const userData = userDoc.data() as LeaderboardEntry;
          setUserEntry(userData);

          // Count how many entries have higher scores to determine rank
          const rankQuery = query(
            collection(db, 'leaderboard'),
            where('score', '>', userData.score)
          );
          
          const rankSnapshot = await getDocs(rankQuery);
          setUserRank(rankSnapshot.size + 1);
        } else {
          setUserRank(null);
          setUserEntry(null);
        }
      } catch (error) {
        console.error('[Leaderboard] Error fetching user rank:', error);
        setUserRank(null);
        setUserEntry(null);
      }
    };

    fetchLeaderboard();
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} labelledBy="leaderboard-title" width="max-w-5xl">
      <ModalHeader id="leaderboard-title" title="Leaderboard Global — Top 10 Pilot" onClose={onClose} />
      
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-4">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="text-center">
              <Trophy size={32} className="mx-auto mb-3 animate-pulse text-accent" />
              <p className="text-[13px] text-fg-2">Memuat leaderboard...</p>
            </div>
          </div>
        ) : topEntries.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <div className="text-center">
              <Trophy size={32} className="mx-auto mb-3 text-fg-3" />
              <p className="text-[13px] text-fg-2">Belum ada entri leaderboard.</p>
              <p className="mt-1 text-[12px] text-fg-3">Jadilah yang pertama!</p>
            </div>
          </div>
        ) : (
          <>
            {/* Leaderboard Table */}
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-hairline text-left">
                    <th className="w-12 pb-2 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">#</th>
                    <th className="pb-2 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">Pilot</th>
                    <th className="pb-2 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-fg-3">Pesawat Andalan</th>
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
                    />
                  ))}
                </tbody>
              </table>
            </div>

            {/* User's rank if not in Top 10 */}
            {userEntry && userRank && userRank > 10 && (
              <div className="mt-6 border-t border-hairline pt-4">
                <p className="mb-2 font-ui text-[12px] font-medium text-fg-2">Peringkat Kamu</p>
                <div className="rounded-[2px] border border-hairline bg-elevated/50">
                  <table className="w-full">
                    <tbody>
                      <LeaderboardRow
                        entry={userEntry}
                        rank={userRank}
                        isCurrentUser={true}
                      />
                    </tbody>
                  </table>
                </div>
              </div>
            )}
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
}

function LeaderboardRow({ entry, rank, isCurrentUser }: LeaderboardRowProps) {
  const ship = getShip(entry.shipId);
  
  // Rank colors
  const getRankColor = (rank: number): string => {
    if (rank === 1) return '#f59e0b'; // gold
    if (rank === 2) return '#94a3b8'; // silver
    if (rank === 3) return '#d97706'; // bronze
    return '';
  };

  const rankColor = getRankColor(rank);
  const isGuest = entry.accountType === 'guest';

  return (
    <tr className={`border-b border-hairline last:border-0 ${isCurrentUser ? 'bg-accent/5' : ''}`}>
      {/* Rank */}
      <td className="py-3 pr-4">
        <span
          className="inline-flex h-8 w-8 items-center justify-center rounded-[2px] border font-display text-[14px] font-bold"
          style={
            rankColor
              ? { borderColor: rankColor, color: rankColor, backgroundColor: `${rankColor}15` }
              : { borderColor: 'var(--border-hairline)', color: 'var(--text-fg-2)' }
          }
        >
          {rank}
        </span>
      </td>

      {/* Pilot */}
      <td className="py-3 pr-4">
        <div className="flex items-center gap-2.5">
          <PilotAvatar avatarId={entry.avatarId} size={24} className="shrink-0" />
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-ui text-[14px] font-medium text-fg">
              {entry.displayName}
              {isCurrentUser && <span className="ml-1.5 text-accent">(KAMU)</span>}
            </span>
            {isGuest && (
              <span className="inline-flex items-center gap-1 rounded-[2px] border border-fg-3/40 bg-fg-3/10 px-1.5 py-0.5 font-display text-[10px] font-semibold uppercase tracking-[0.12em] text-fg-3">
                Guest
              </span>
            )}
          </div>
        </div>
      </td>

      {/* Ship */}
      <td className="py-3 pr-4">
        <div className="flex flex-col">
          <span className="font-ui text-[13px] font-medium text-fg">{ship.name}</span>
          <span className="font-mono text-[11px] text-fg-3">{ship.code}</span>
        </div>
      </td>

      {/* Sector/Wave */}
      <td className="py-3 pr-4 text-right">
        <span className="font-mono text-[13px] text-fg">
          S{entry.sector} / W{entry.wave}
        </span>
      </td>

      {/* Time */}
      <td className="py-3 pr-4 text-right">
        <span className="font-mono text-[13px] text-fg">{fmtTime(entry.timeSec)}</span>
      </td>

      {/* Score */}
      <td className="py-3 text-right">
        <span className="font-mono text-[15px] font-semibold text-accent">{fmt(entry.score)}</span>
      </td>
    </tr>
  );
}
