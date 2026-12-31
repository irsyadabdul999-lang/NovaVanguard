import type { BuffDef, BuffId } from '../types';

export const BUFFS: BuffDef[] = [
  // ── PERMANEN (hijau emerald) ──────────────────────────────────────────────
  { id: 'weaponLevel', name: 'Weapon Overclock', category: 'permanent', color: '#10B981', desc: 'Menambah proyektil / lebar tembakan atau damage secara permanen selama run (maks Lv.5).', maxStack: 5, weight: 10 },
  { id: 'hullUp', name: 'Hull Integrity', category: 'permanent', color: '#10B981', desc: 'Menambah 1 batas HP maksimal & memulihkan 1 HP.', maxStack: 4, weight: 8 },
  { id: 'magnet', name: 'Core Magnetizer', category: 'permanent', color: '#10B981', desc: 'Memperluas radius hisap koin & buff secara permanen di run ini.', maxStack: 3, weight: 8 },
  { id: 'bounty', name: 'Bounty Module', category: 'permanent', color: '#10B981', desc: 'Meningkatkan perolehan koin +20% per stack.', maxStack: 4, weight: 7 },
  { id: 'wingman', name: 'Wingman Drone', category: 'permanent', color: '#10B981', desc: 'Menambah 1 drone mini yang ikut menembak otomatis (maks 3 drone total, termasuk drone bawaan kapal).', maxStack: 3, weight: 4 },
  { id: 'cooling', name: 'Cooling Capacitor', category: 'permanent', color: '#10B981', desc: 'Memangkas cooldown Skill Aktif 10% per stack (maks −50%).', maxStack: 5, weight: 7 },

  // ── SEMENTARA (cyan / amber) ─────────────────────────────────────────────
  { id: 'rapidFire', name: 'Rapid Fire', category: 'temporary', color: '#38BDF8', desc: 'Kecepatan tembak 2× lipat selama 8 detik.', duration: 8, weight: 10 },
  { id: 'hyperBeam', name: 'Piercing Hyper-Beam', category: 'temporary', color: '#38BDF8', desc: 'Semua tembakan menembus barisan meteor selama 7 detik.', duration: 7, weight: 8 },
  { id: 'doubleScore', name: 'Double Score Frenzy', category: 'temporary', color: '#F59E0B', desc: 'Pengali skor ×2 selama 10 detik.', duration: 10, weight: 9 },
  { id: 'chronoSlow', name: 'Chrono Slow', category: 'temporary', color: '#38BDF8', desc: 'Memperlambat waktu semua rintangan & proyektil musuh selama 6 detik.', duration: 6, weight: 7 },
  { id: 'megaMagnet', name: 'Mega Coin Magnet', category: 'temporary', color: '#F59E0B', desc: 'Menyedot seluruh koin di layar ke arah pesawat selama 10 detik.', duration: 10, weight: 6 },
  { id: 'ramShield', name: 'Nova Shield Ramming', category: 'temporary', color: '#38BDF8', desc: 'Kebal total selama 5 detik — menabrak meteor langsung menghancurkannya jadi skor.', duration: 5, weight: 5 },

  // ── SITUASIONAL (ungu) ────────────────────────────────────────────────────
  { id: 'aegisBubble', name: 'Aegis Bubble Shield', category: 'situational', color: '#A855F7', desc: 'Aktif terus sampai menyerap 1× serangan/tabrakan, lalu pecah dengan efek kaca energi.', weight: 7 },
  { id: 'comboFury', name: 'Combo Fury', category: 'situational', color: '#A855F7', desc: '+35% damage selama kill streak tidak terputus lebih dari 4 detik. Hilang jika combo putus.', weight: 7 },
  { id: 'reflective', name: 'Reflective Hull', category: 'situational', color: '#A855F7', desc: 'Memantulkan 1 proyektil musuh kembali sebagai damage besar, lalu hilang.', weight: 6 },
  { id: 'overcharge', name: 'Overcharge Shot', category: 'situational', color: '#A855F7', desc: 'Menyimpan energi di moncong kapal — tembakan besar berikutnya menjadi peluru raksasa berdaya ledak tinggi, lalu hilang.', weight: 6 },
  { id: 'lastStand', name: 'Last Stand Protocol', category: 'situational', color: '#A855F7', desc: 'Aktif otomatis saat HP kritis (<30%): +40% fire rate & speed. Hilang saat HP pulih.', weight: 0 },
  { id: 'goldenAura', name: 'Golden Aura', category: 'situational', color: '#A855F7', desc: 'Meningkatkan koin drop ×2 sampai pemain terkena damage.', weight: 6 },

  // ── INSTAN ────────────────────────────────────────────────────────────────
  { id: 'repair', name: 'Repair Kit', category: 'instant', color: '#10B981', desc: 'Memulihkan +1 HP secara instan.', weight: 6 },
  { id: 'coinCache', name: 'Coin Cluster', category: 'instant', color: '#FBBF24', desc: 'Treasure crate berisi 10–30 koin.', weight: 8 },
];

export const BUFF_MAP = Object.fromEntries(BUFFS.map((b) => [b.id, b])) as Record<BuffId, BuffDef>;

export function getBuff(id: BuffId): BuffDef {
  return BUFF_MAP[id] ?? BUFFS[0];
}

export const CATEGORY_COLOR: Record<string, string> = {
  permanent: '#10B981',
  temporary: '#38BDF8',
  situational: '#A855F7',
  instant: '#FBBF24',
};
