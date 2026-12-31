import type { ObstacleDef } from '../types';

/**
 * Hazard catalogue. `tip` = one-sentence Tactical-Scan call-out, `hint` = what the
 * locked Codex entry reveals before discovery, `from` = sector where it first appears.
 * Bosses live in data/bosses.ts; the generic `boss` entry only holds reward numbers.
 */
export const OBSTACLES: ObstacleDef[] = [
  { kind: 'rockL', name: 'Meteor Batu Besar', desc: 'Pecah menjadi 2–3 serpihan kecil yang lebih cepat saat hancur.', hp: 4, score: 150, coins: 3, danger: 2, from: 1, hint: 'Bongkahan batu raksasa — sudah pasti kamu temui di Sektor 1.', tip: 'METEOR BESAR — pecah jadi serpihan cepat. Tembak dari jauh.' },
  { kind: 'rockM', name: 'Meteor Batu Sedang', desc: 'Rintangan standar — hancur dengan beberapa tembakan.', hp: 2, score: 100, coins: 2, danger: 1, from: 1, hint: 'Rintangan paling umum di Sabuk Asteroid.', tip: 'METEOR — hancur dengan beberapa tembakan atau hindari.' },
  { kind: 'rockS', name: 'Meteor Batu Kecil', desc: 'Cepat dan kecil, tapi tetap berbahaya bila menabrak.', hp: 1, score: 50, coins: 1, danger: 1, from: 1, hint: 'Serpihan kecil yang lincah.', tip: 'SERPIHAN — cepat dan kecil. Satu tembakan cukup.' },
  { kind: 'crystal', name: 'Crystal / Geode Meteor', desc: 'Berkilau emas. HP sedang, menjatuhkan banyak koin bonus.', hp: 3, score: 200, coins: 14, danger: 1, from: 1, hint: 'Sesuatu yang berkilau emas di antara batu.', tip: 'GEODE EMAS — hancurkan untuk hujan koin bonus!' },
  { kind: 'magma', name: 'Volatile Magma Meteor', desc: 'Retakan lava berpendar. Meledak dalam radius saat hancur — chain reaction!', hp: 2, score: 150, coins: 2, danger: 3, from: 1, hint: 'Batu dengan retakan menyala — jangan terlalu dekat.', tip: 'MAGMA — meledak saat hancur! Jaga jarak atau pakai untuk chain reaction.' },
  { kind: 'iron', name: 'Armored Iron Meteor', desc: 'Meteor logam berzirah dengan HP tinggi. Ricochet saat ditembak.', hp: 8, score: 250, coins: 3, danger: 2, from: 2, hint: 'Terdeteksi mulai Sektor 2.', tip: 'METAL BERZIRAH — tembakan biasa memantul. Butuh daya tembak besar.' },
  { kind: 'mine', name: 'Proximity Space Mine', desc: 'Ranjau berduri berlampu merah. Aktif & meledak saat pesawat mendekat — tembak dari jauh.', hp: 2, score: 120, coins: 2, danger: 3, from: 2, hint: 'Lampu merah berkedip di kegelapan.', tip: 'RANJAU PROXIMITY — menyala saat kamu mendekat. Tembak dari jauh!' },
  { kind: 'satellite', name: 'Derelict Satellite', desc: 'Rangka satelit raksasa berputar yang sulit dihancurkan. Bermanuverlah!', hp: 14, score: 300, coins: 4, danger: 2, from: 3, hint: 'Terdeteksi mulai Sektor 3.', tip: 'SATELIT USANG — hampir mustahil dihancurkan. Hindari!' },
  { kind: 'gate', name: 'Sweeping Laser Gate', desc: 'Dua pylon memancarkan laser setelah garis peringatan. Lewati celah yang aman.', hp: 0, score: 0, coins: 0, danger: 3, from: 2, hint: 'Terdeteksi mulai Sektor 2.', tip: 'LASER GATE — garis merah = peringatan. Cari celah aman sebelum menyala.' },
  { kind: 'comet', name: 'Hyper-Comet', desc: 'Komet biru-putih super cepat dengan garis peringatan di jalurnya sebelum melesat.', hp: 3, score: 300, coins: 4, danger: 3, from: 3, hint: 'Cahaya biru melesat dari depan.', tip: 'HYPER-COMET — melesat di garis biru. Hindari jalurnya atau tembak.' },
  { kind: 'drone', name: 'Rogue Hunter Drone', desc: 'Pesawat musuh kecil dalam formasi yang menembakkan plasma lambat. Bisa ditembak.', hp: 3, score: 150, coins: 3, danger: 2, from: 2, hint: 'Formasi kecil dengan mata merah.', tip: 'HUNTER DRONE — menembak plasma ke arahmu. Bisa ditembak (3 HP).' },
  { kind: 'anomaly', name: 'Gravity Anomaly', desc: 'Pusaran gravitasi ungu yang menarik pesawat, meteor kecil & membelokkan proyektil.', hp: 0, score: 0, coins: 0, danger: 2, from: 4, hint: 'Terdeteksi mulai Sektor 4.', tip: 'ANOMALI GRAVITASI — menarik pesawatmu. Melawan tarikannya!' },
  { kind: 'boss', name: 'Sector Boss', desc: 'Ancaman utama tiap sektor.', hp: 60, score: 5000, coins: 150, danger: 3, from: 1, hint: 'Muncul sebagai Ancaman Utama.', tip: '' },
];

export const OBSTACLE_MAP = Object.fromEntries(OBSTACLES.map((o) => [o.kind, o])) as Record<ObstacleDef['kind'], ObstacleDef>;
export const HAZARDS = OBSTACLES.filter((o) => o.kind !== 'boss');

export function getObstacleDef(kind: string): ObstacleDef {
  return OBSTACLE_MAP[kind as ObstacleDef['kind']] ?? OBSTACLES[1];
}
