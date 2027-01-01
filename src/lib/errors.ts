import { pushToast } from '../game/instance';

export interface MappedFirebaseError {
  code: string;
  message: string;
  silent?: boolean;
}

const ERROR_MESSAGES: Record<string, string> = {
  'unauthenticated': 'Sesi kamu telah berakhir. Silakan masuk kembali.',
  'permission-denied': 'Akses ditolak oleh server. Pastikan kamu sudah masuk dengan akun yang benar.',
  'resource-exhausted': 'Terlalu banyak permintaan. Mohon tunggu sebentar lalu coba lagi.',
  'failed-precondition': 'Operasi tidak dapat dilakukan saat ini. Muat ulang data lalu coba lagi.',
  'already-exists': 'Data sudah terdaftar. Coba gunakan nilai lain.',
  'not-found': 'Data tidak ditemukan di server.',
  'invalid-argument': 'Input tidak valid. Periksa kembali data yang dimasukkan.',
  'unavailable': 'Koneksi ke server gagal. Periksa jaringan internet kamu.',
  'deadline-exceeded': 'Permintaan terlalu lama. Silakan coba lagi.',
  'cancelled': 'Operasi dibatalkan.',
  'internal': 'Terjadi gangguan pada server. Coba beberapa saat lagi.',
  'auth/popup-closed-by-user': 'Login dibatalkan.',
  'auth/cancelled-popup-request': 'Permintaan login dibatalkan.',
  'auth/popup-blocked': 'Popup login diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.',
  'auth/credential-already-in-use': 'Akun Google ini sudah terhubung ke profil pilot lain.',
  'auth/email-already-in-use': 'Email Google ini sudah terhubung ke profil pilot lain.',
  'auth/provider-already-linked': 'Akun Google sudah tertaut. Lanjutkan pengaturan callsign.',
  'auth/unauthorized-domain': 'Domain situs ini belum terdaftar di Authorized domains Firebase Console.',
  'auth/account-exists-with-different-credential': 'Email ini sudah terdaftar dengan metode masuk berbeda.',
  'auth/network-request-failed': 'Koneksi jaringan gagal. Periksa internet kamu lalu coba lagi.',
  'auth/too-many-requests': 'Terlalu banyak percobaan login. Mohon tunggu sebentar.',
  'auth/operation-not-allowed': 'Login Guest (Anonymous Auth) belum diaktifkan di Firebase Console.',
  'auth/admin-restricted-operation': 'Login Guest (Anonymous Auth) dibatasi atau belum diaktifkan di Firebase Console.',
  'auth/requires-recent-login': 'Untuk keamanan, silakan keluar lalu masuk kembali sebelum melanjutkan.',
  'auth/user-disabled': 'Akun ini telah dinonaktifkan.',
};

function extractCode(err: unknown): string {
  if (!err || typeof err !== 'object') return 'unknown';
  const maybe = err as { code?: unknown; message?: unknown };
  if (typeof maybe.code === 'string') {
    return maybe.code.replace(/^functions\//, '');
  }
  if (typeof maybe.message === 'string') {
    const m = maybe.message.toLowerCase();
    if (m.includes('offline') || m.includes('unavailable')) return 'unavailable';
    if (m.includes('permission') || m.includes('insufficient')) return 'permission-denied';
    if (m.includes('callsign') || m.includes('already-exists')) return 'already-exists';
  }
  return 'unknown';
}

export function mapFirebaseError(err: unknown): MappedFirebaseError {
  const code = extractCode(err);
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return { code, message: ERROR_MESSAGES[code], silent: true };
  }
  if (ERROR_MESSAGES[code]) {
    return { code, message: ERROR_MESSAGES[code] };
  }
  if (err instanceof Error && err.message && !err.message.includes('FirebaseError')) {
    return { code, message: err.message };
  }
  return { code, message: 'Terjadi kesalahan saat menghubungi server. Coba lagi nanti.' };
}

export function showFirebaseErrorToast(err: unknown, fallbackTitle = 'Gagal'): MappedFirebaseError {
  const mapped = mapFirebaseError(err);
  if (!mapped.silent) {
    pushToast(mapped.message, 'warn', fallbackTitle, 4500);
  }
  return mapped;
}

export async function callFunction<T>(
  fn: () => Promise<T>,
  options?: { silent?: boolean; title?: string },
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!options?.silent) {
      showFirebaseErrorToast(err, options?.title ?? 'Koneksi Server');
    }
    throw err;
  }
}
