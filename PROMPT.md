# MASTER PROMPT — INTEGRASI FIREBASE, AKUN GOOGLE/GUEST, LEADERBOARD GLOBAL, PROFIL & ANTI-CHEAT BACKEND (NOVA VANGUARD)

Kamu akan mengintegrasikan backend **Firebase (Auth + Firestore + Cloud Functions v2 + App Check)**, sistem akun **Google & Guest**, **Global Leaderboard Top 10**, **Profil Pilot (Publik & Pribadi)**, dan **Anti-Cheat backend-authoritative** ke proyek **NOVA VANGUARD** yang sudah ada.

> **Referensi Visual:** Jika ada 5 gambar mockup terlampir (Gerbang Awal, Update Top Bar Hangar, Leaderboard Global, Profil Pilot & Akun, Daftar Callsign), gunakan sebagai acuan visual komponen **BARU** tersebut dengan **2 koreksi wajib terhadap teks di gambar**:
> 1. Pada Gerbang Awal, **JANGAN** tulis `"DATA DISIMPAN LOKAL"` di opsi Guest — progres Guest tetap tersimpan di Firebase (Anonymous Auth + Firestore) agar bisa masuk Leaderboard dan di-upgrade ke Google. Tulis jujur: *"Tersimpan di cloud sesi ini · Bisa masuk Leaderboard · Dapat dihubungkan ke Google"*.
> 2. Pada Leaderboard, **JANGAN** buat tab `"MUSIM INI"` — hanya ada **1 tabel Global Top 10 All-Time**.

---

## 0. LANGKAH PERTAMA (WAJIB SEBELUM MENGEDIT KODE)
Baca dan pahami kode existing agar tidak ada asumsi salah atau regresi:
- `package.json`, `vite.config.ts`, `tsconfig.json`, `DESIGN.md`, `src/index.css`
- `src/App.tsx`, `src/types.ts`, `src/game/Save.ts`, `src/game/GameEngine.ts`, `src/game/Combat.ts`, `src/game/Spawner.ts`, `src/game/Boss.ts`, `src/game/PickupSystem.ts`
- `src/data/*` (`ships.ts`, `obstacles.ts`, `bosses.ts`, `buffs.ts`, `achievements.ts`, `contracts.ts`, `sectors.ts`, `codex.ts`)
- `src/ui/*` (`Hangar.tsx`, `Menus.tsx`, `Screens.tsx`, `Hud.tsx`, `primitives.tsx`, `icons.tsx`)
- `tools/*` (`sim-spawner.ts`, `check-ladder.ts`, dll. — gunakan untuk memverifikasi batas matematis anti-cheat dari angka asli game).

Jika ada perbedaan kecil nama tipe/field warna kapal/contract/achievement antara prompt ini dengan file asli, **ikuti struktur data yang ada di repo** dan sesuaikan layer backendnya.

---

## 1. ATURAN KERAS (JANGAN DILANGGAR)
1. **PRESERVASI DESAIN EXISTING (DIFF-ONLY!):** Di repo ini sudah ada sistem desain `DESIGN.md` **beserta modifikasi desain kustom milik pemilik proyek** di luar prompt lama. **JANGAN merombak ulang, mereset, atau menulis ulang struktur desain Hangar, Gameplay HUD, Pause, Katalog/Inspektor 3D, Achievement, Setting, atau komponen lain yang tidak diminta.** Untuk layar lama, lakukan **hanya penambahan, penghapusan, atau penggantian (diff)** yang tertulis di Bagian 4.
2. **JANGAN rusak logika gameplay:** 10 pesawat & warna kustom, fisika, 4 bos + reset `MK-I` per run, Adaptive Weapon Reticle, Intro Gating 10s + Tactical Scan, Wave Events, 25 Achievement, Active Contracts, Codex 3D Inspector, AudioEngine, Bloom, dan Pause `finalizeRun()` wajib tetap bekerja mulus.
3. **Cek build `vite.config.ts`:** Jika memakai plugin single-file inline HTML, sesuaikan konfigurasi bila diperlukan agar bundel Firebase SDK & code-splitting berjalan normal tanpa error build.
4. **Backend-Authoritative penuh:** Koin, pembelian kapal, kepemilikan kapal, warna kustom, revive (250 koin), achievement, kontrak, statistik profil, username, dan penulisan leaderboard **WAJIB** ditentukan & divalidasi oleh **Cloud Functions + Firestore Security Rules**. **`localStorage` turun pangkat menjadi preferensi lokal non-sensitif saja** (audio/mute, kualitas grafis, bloom, camera shake, crosshair, tactical scan, auto-fire, sensitivitas). **JANGAN auto-migrasi** koin/highScore/unlockedShips dari `localStorage` lama ke akun cloud baru (tutup celah manipulasi `localStorage`).
5. **Hapus total fitur `Riwayat Skor`:** Hapus UI modal/tabel riwayat lokal, tombolnya di Hangar, tipe/helper riwayat di `Save.ts`, dan semua referensinya. **Jangan sisipkan daftar "Run Terakhir" di Profil.**
6. **Tidak ada login Email & Password.** Hanya **Google** dan **Guest (Anonymous)**. Jangan tampilkan email asli secara publik, nama asli Google, atau foto profil Google di mana pun.
7. **Tanpa placeholder / TODO / stub.**

---

## 2. ALUR AKUN & OTENTIKASI (FIREBASE AUTH)

### A. Gerbang Masuk Awal (Entry Gate)
Saat web dibuka:
- Jika **belum ada sesi Auth (`currentUser === null`)** → **langsung tampilkan layar Gerbang Awal** (2 pilihan: `MASUK DENGAN GOOGLE` dan `MAIN SEBAGAI GUEST`). Jangan auto-login Guest diam-diam.
- Jika **sudah ada sesi Auth** → cek dokumen `players/{uid}`:
  - **Kasus 1:** Dokumen tidak ada (mis. user login Google lalu menutup tab di layar Callsign) → **langsung arahkan ke layar `Daftar Callsign Pilot`**, bukan ke Hangar.
  - **Kasus 2:** Dokumen ada, `accountType === 'guest'`, **TETAPI** `auth.currentUser.providerData` sudah memiliki `'google.com'` (artinya user sempat *link* akun Google lalu menutup tab sebelum selesai isi Callsign) → **langsung arahkan ke layar `Daftar Callsign Pilot` (mode upgrade)** sampai tuntas.
  - **Kasus 3:** Normal → muat state cloud dari `players/{uid}` dan masuk Hangar.

### B. Akun Guest (Anonymous Auth)
- Klik `MAIN SEBAGAI GUEST` → `signInAnonymously(auth)` → panggil Cloud Function `initGuestProfile()` (idempotent).
- Server membuat `players/{uid}` & `public_profiles/{uid}` secara atomik dengan:
  - `accountType: 'guest'`, `nameLocked: true`
  - `displayName: 'guest_' + kodeAcak` (6 karakter alfanumerik huruf kecil unik, direservasi di `usernames/{lower}`)
  - `avatarId` default dari 6 avatar SVG bawaan, ekonomi & kapal awal standar (`VX-01`).
- Guest **bisa masuk Global Top 10 Leaderboard** (dengan badge mikro `GUEST`), **tidak bisa ganti nama**, tetapi **bisa memilih 1 dari 6 avatar SVG bawaan**.

### C. Login Google Baru — TANPA Dokumen DB Prematur!
- Klik `MASUK DENGAN GOOGLE` → `signInWithPopup(auth, googleProvider)` (tangani popup ditutup/dibatalkan dengan tenang).
- Cek `players/{uid}`:
  - **Sudah ada:** muat data & masuk Hangar.
  - **Belum ada:** **KRUSIAL — JANGAN membuat dokumen apa pun di `players`, `public_profiles`, `usernames`, atau `leaderboard`.** Arahkan ke layar **`Daftar Callsign Pilot`**.
- **Aturan layar `Daftar Callsign Pilot`:**
  - Input callsign: `3–16 karakter`, hanya huruf/angka/underscore (`/^[a-zA-Z0-9_]{3,16}$/`), **unik case-insensitive** (`displayNameLower`), **tolak awalan `guest_`** (case-insensitive) agar tidak menyamar jadi Guest, plus filter kata kasar dasar yang mudah diperluas.
  - Cek ketersediaan real-time (debounce ~400ms via `getDoc` tunggal ke `usernames/{lower}` — `allow list: if false`!).
  - **`KONFIRMASI CALLSIGN`** → panggil Cloud Function `completeGoogleProfile({ callsign, avatarId })` yang secara atomik mereservasi `usernames/{lower}` dan membuat `players/{uid}` (`accountType: 'google'`, `nameLocked: false`) + `public_profiles/{uid}`.
  - **`BATAL & KELUAR`**:
    - Untuk login Google baru: panggil `auth.currentUser.delete()` lalu `signOut(auth)` agar entri Auth sementara pun ikut bersih (fallback `signOut(auth)` jika gagal/requires-recent-login), lalu kembali ke Gerbang Awal. Database tetap **0 record**.
    - Untuk tab ditutup paksa sebelum konfirmasi: dokumen DB tetap **0 record**; saat buka web lagi akan otomatis diarahkan ulang ke `Daftar Callsign Pilot`.

### D. Upgrade Akun Guest → Google (UID & Dokumen Tetap Sama!)
- Di **Profil Pribadi Guest**, klik **`HUBUNGKAN AKUN GOOGLE`**.
- Jalankan **`linkWithPopup(auth.currentUser, googleProvider)`** → **`uid` tidak berubah**.
- **Tangani `auth/credential-already-in-use`:** Tampilkan modal konfirmasi matte dengan 2 pilihan jelas: **`Pindah ke Akun Google Tersebut`** (peringatkan progres Guest saat ini ditinggalkan, lalu `signInWithCredential` dengan credential dari error) vs **`Tetap di Akun Guest`**.
- Setelah `linkWithPopup` sukses: **JANGAN** ubah `accountType` di DB dulu. Langsung arahkan ke layar **`Daftar Callsign Pilot` (mode upgrade)**.
  - Jika klik **`BATAL & KELUAR`**: jalankan `unlink(auth.currentUser, 'google.com')` agar user tetap bersih di akun Guest-nya, lalu kembali ke Profil/Hangar. *(Jika tab ditutup paksa, Kasus 2 pada poin A akan mengarahkannya kembali ke layar Callsign saat dibuka lagi.)*
  - Jika klik **`KONFIRMASI CALLSIGN`**: panggil Cloud Function `upgradeGuestToGoogle({ callsign, avatarId? })` yang memverifikasi token user memiliki provider `google.com`, lalu dalam **1 transaksi atomik**:
    1. Memastikan `players/{uid}` masih `accountType === 'guest'` dan `usernames/{newLower}` belum terpakai.
    2. Menghapus reservasi lama `usernames/{oldGuestLower}` & mereservasi `usernames/{newLower}`.
    3. Mengubah dokumen `players/{uid}` **yang sama** menjadi `accountType: 'google'`, `nameLocked: false`, `displayName`, `displayNameLower`, `emailMasked` (hanya di private doc!). Seluruh koin, kapal, warna, achievement, kontrak, codex, dan statistik tetap utuh 100%.
    4. Memperbarui `public_profiles/{uid}` (`accountType: 'google'`, `displayName`).
    5. Jika `leaderboard/{uid}` ada, **langsung perbarui `displayName` dan `accountType: 'google'`** di leaderboard.

### E. Ganti Nama Kapanpun (Khusus Google) & Ganti Avatar
- **`renamePilot({ newCallsign })`**: verifikasi `accountType === 'google'` & `!nameLocked`, validasi aturan callsign (unik, bukan `guest_`), cooldown anti-spam ringan saja (mis. 5 detik), lalu transaksi atomik memindahkan reservasi `usernames`, update `players/{uid}`, `public_profiles/{uid}`, dan `leaderboard/{uid}`.
- **`updateAvatar({ avatarId })`**: validasi `avatarId` ada di whitelist 6 avatar SVG bawaan, update `players/{uid}`, `public_profiles/{uid}`, dan `leaderboard/{uid}`. Tersedia untuk Google & Guest.

### F. Keluar (Sign Out)
- Di Profil Pribadi akun Google: tombol **`Keluar`** → `signOut(auth)` → bersihkan state in-memory → kembali ke Gerbang Awal.
- Untuk Guest: **jangan** taruh tombol logout tanpa peringatan di sebelah tombol upgrade; fokuskan CTA pada `HUBUNGKAN AKUN GOOGLE`.

---

## 3. ARSITEKTUR FIRESTORE & SECURITY RULES

Buat `firestore.rules`, `firestore.indexes.json`, dan `firebase.json`:

1. **`players/{uid}`** *(PRIVATE — `allow read: if request.auth != null && request.auth.uid == uid; allow write: if false;`)*
   - `uid`, `accountType` (`'guest' | 'google'`), `displayName`, `displayNameLower`, `nameLocked`, `avatarId`, `emailMasked?`
   - `coins`, `unlockedShips`, `selectedShipId`, `shipColors`
   - `highScore`, `bestSector`, `bestWave`, `bestTimeSec`, `bestRunShipId`
   - `totalRuns`, `totalBossesDefeated`, `totalCoinsEarned`, `shipRunCounts`, `shipBestScores`
   - `achievements`, `contracts`, `codexDiscovered` (sesuaikan bentuk dengan `Save.ts` & `src/data/*`)
   - `lastRenameAt?`, `createdAt`, `updatedAt`
2. **`public_profiles/{uid}`** *(PUBLIC — `allow read: if request.auth != null; allow write: if false;`)*
   - **Tanpa email, tanpa saldo koin, tanpa data rate limit!**
   - `uid`, `accountType`, `displayName`, `avatarId`, `createdAt`
   - `highScore`, `bestSector`, `bestWave`, `bestTimeSec`, `totalRuns`, `totalBossesDefeated`, `totalCoinsEarned`
   - `featuredShip`: `{ shipId, colors, runsCount, usagePercent, bestScore }` (pesawat paling sering dipakai; fallback ke `bestRunShipId` / `selectedShipId`)
   - `counts`: `{ shipsUnlocked, codexDiscovered, achievementsUnlocked }`
3. **`leaderboard/{uid}`** *(PUBLIC — `allow read: if request.auth != null; allow write: if false;`)*
   - 1 dokumen per pemain (skor tertinggi sepanjang masa). Index: `score DESC, updatedAt ASC`.
   - `uid`, `displayName`, `accountType`, `avatarId`, `score`, `shipId`, `sector`, `wave`, `timeSec`, `bossesDefeated`, `updatedAt`
   - Rank pemain di luar Top 10 dihitung hemat lewat `getCountFromServer(query(col, where('score', '>', myScore))) + 1`.
4. **`usernames/{displayNameLower}`** *(`allow get: if request.auth != null; allow list: if false; allow write: if false;`)*
   - `{ uid, accountType, createdAt }`
5. **`runs/{runId}`**, **`suspicious_runs/{runId}`**, **`rate_limits/{uid}`** *(`allow read, write: if false;` — Admin SDK / Cloud Functions only).*
6. Default fallback: `match /{document=**} { allow read, write: if false; }`.

---

## 4. PERUBAHAN UI/UX (HANYA YANG DITAMBAH / DIHAPUS / DIGANTI)

Gunakan token warna, font (`Barlow Condensed`, `IBM Plex Sans`, `IBM Plex Mono tabular-nums`), hairline `1px`, dan tombol signature chamfer `45°` yang **sudah ada** di `DESIGN.md` & `src/index.css`. **JANGAN** menambah *glassmorphism*, *neon glow*, atau *nested cards*.

### A. Layar EXISTING — Hanya Diff Terbatas
1. **Hangar (`src/ui/Hangar.tsx`):**
   - **HAPUS:** tombol `Riwayat` beserta handler/modalnya.
   - **GANTI hanya kelompok tombol navigasi kanan Top Bar** menjadi berurutan:
     `[Leaderboard]  [Achievement]  [Katalog]  |  [ikon Settings saja]  [Pill Profil: Avatar SVG kecil + Callsign + titik status emerald (Google) / amber (Guest)]`
     *(Tooltip `Settings` pada ikon gir; di layar sempit rapikan agar tidak overflow.)*
   - **JANGAN UBAH:** viewport 3D tengah, sidebar kiri `ARMADA`, panel kanan 3 tab (`Spek`, `Cat`, `Kontrak`), CTA `MULAI MISI`, maupun penyesuaian desain kustom milik user. Hanya sambungkan aksi `BELI`, `Simpan Warna` (`Cat`), dan `MULAI MISI` ke Cloud Function dengan state loading/disabled yang rapi.
2. **Gameplay (`src/ui/Hud.tsx`) & Pause (`src/ui/Menus.tsx`):**
   - **JANGAN UBAH** tata letak visual existing.
   - Sambungkan siklus sesi ke `startRun`, checkpoint periodik ringan (~15s / event penting), dan `finalizeRun` (termasuk dari Pause → Akhiri/Ulangi).
3. **Ringkasan Progres & Revive (`src/ui/Screens.tsx` / `src/ui/Menus.tsx`):**
   - **HAPUS:** badge/label `TOP 5 #X` lokal.
   - **TAMBAH/GANTI:**
     - Status verifikasi singkat saat `finalizeRun` berjalan (`Memverifikasi skor...`), lalu tampilkan hasil server (saldo tervalidasi, pencapaian baru, badge `#X GLOBAL` / `MASUK TOP 10` jika masuk peringkat). Jika server menandai run anomali, tampilkan pesan netral (`Skor tidak dapat diverifikasi oleh server`).
     - Tombol `REVIVE` memanggil `reviveRun({ runId, nonce })` di server terlebih dahulu sebelum memulihkan HP (tampilkan loading & cegah double-click).
4. **Pengaturan (`Setting`):**
   - Pastikan toggle/slider preferensi tetap di `localStorage`.
   - `Reset Data Scan / Codex` → panggil Cloud Function `resetCodex()` (koin/kapal/rekor/leaderboard tetap utuh).
   - `Hapus Seluruh Progres` (tetap konfirmasi ganda) → panggil Cloud Function `deleteAccountData()` lalu kembali ke Gerbang Awal.
5. **`DESIGN.md`:** **Tambahkan** seksi singkat untuk komponen baru (Entry Gate, Callsign Setup, Leaderboard, Profil, Pilot Avatar) — **jangan timpa** bagian token/aturan kustom yang sudah ada.

### B. Layar & Komponen BARU
1. **`src/ui/PilotAvatar.tsx` (6 Avatar SVG Orisinal):**
   - Buat 6 ikon/emblem helm & insignia pilot taktis gaya *Tactical Aerospace Telemetry* (monokrom slate + aksen ice-cyan redup, tajam di ukuran kecil 24px maupun besar 96px). Tidak ada upload foto & tidak memakai foto Google.
2. **Gerbang Awal (`EntryGate`):**
   - Panel matte terpusat di atas canvas/starfield tenang (dengan pesawat 3D redup di belakang).
   - Judul `NOVA VANGUARD`, tombol chamfer ice-cyan **`MASUK DENGAN GOOGLE`**, tombol outlined **`MAIN SEBAGAI GUEST`**.
   - Keterangan jujur & singkat untuk masing-masing opsi (ingat koreksi mockup: Guest disimpan di cloud sesi & bisa masuk Leaderboard + bisa dihubungkan ke Google).
3. **Daftar Callsign Pilot (`CallsignSetupModal` / screen):**
   - Dipakai untuk **Google baru** maupun **upgrade Guest → Google**.
   - Input callsign monospace uppercase/case-preserved, status cek ketersediaan real-time (loading / tersedia emerald / terpakai atau invalid coral), daftar aturan singkat (`3–16 karakter · Huruf, angka, underscore · Unik · Tanpa awalan guest_`), tombol chamfer **`KONFIRMASI CALLSIGN`**, tombol outlined **`BATAL & KELUAR`**, dan catatan jelas: *"Jika Anda keluar sekarang, pendaftaran akun tidak akan disimpan ke database."*
4. **Leaderboard Global Top 10 (`LeaderboardModal` — menggantikan Riwayat):**
   - Header: **`LEADERBOARD GLOBAL — TOP 10 PILOT`** (tanpa tab `"MUSIM INI"`).
   - Tabel hairline bersih rata kanan pada angka: `#` | `Pilot` (avatar SVG + callsign + badge mikro `GUEST` bila guest) | `Pesawat Andalan` | `Sektor / Wave` | `Waktu` | `Skor Akhir`.
   - Warna angka rank tipis untuk `#1` (emas redup), `#2` (perak), `#3` (perunggu).
   - Highlight `--bg-elevated` pada baris milik pemain sendiri (`(KAMU)`). Jika rank di luar Top 10 (dan `highScore > 0`), sematkan **1 baris ringkas** di bawah tabel menampilkan rank global pemain (`#47 · ...`).
   - **Klik baris pilot mana saja → buka `ProfileModal` mode Publik.**
   - Tangani state *loading*, *kosong*, dan *offline/error* + tombol refresh.
5. **Profil Pilot & Akun (`ProfileModal` — 2 Mode):**
   - **Mode Publik** (klik orang lain dari Leaderboard):
     - Kolom kiri: Avatar besar, Callsign, badge `GOOGLE` atau `GUEST`, rank global (`#X Global` / `—`), bulan/tahun bergabung. **Jangan tampilkan email, picker avatar, form ganti nama, atau tombol akun.**
     - Kolom kanan:
       - **Statistik Tempur** (hairline, tanpa nested cards): `Skor Tertinggi`, `Sektor / Wave Terbaik`, `Total Misi`, `Bos Dikalahkan`, `Koin Dikumpulkan`. *(Catatan: hanya tampilkan `Akurasi Tembakan` jika `GameEngine.ts`/`Combat.ts` memang mencatat tembakan/hit — kalau belum, jangan tampilkan angka palsu!)*
       - **Pesawat Andalan:** render thumbnail/siluet kapal + kode/nama + **3 swatch warna kustom pesawat tersebut** + jumlah misi/persentase & skor terbaik dengan pesawat itu.
       - **Progres Koleksi:** 3 bar tipis (`Armada X/10`, `Codex Rintangan X/16`, `Achievement X/25`).
   - **Mode Pribadi** (klik pill Profil sendiri di Hangar):
     - Semua isi Mode Publik + **Pemilih 6 Avatar Pilot** (klik → `updateAvatar`) + **Seksi `STATUS AKUN`**:
       - *Guest:* penjelasan singkat manfaat linking + tombol chamfer **`HUBUNGKAN AKUN GOOGLE`** + input ganti callsign dalam state terkunci/disabled (*"Ganti Callsign hanya tersedia untuk Akun Google"*).
       - *Google:* `emailMasked` (hanya pemilik sendiri yang lihat), input **Ganti Callsign** + cek unik real-time + tombol `Simpan`, serta tombol outlined **`Keluar`**.
     - **Tanpa** daftar Riwayat / Run Terakhir.
6. **Penanganan Error Koneksi / Offline:** Tampilkan banner/toast tipis ramah ketika panggilan Cloud Function gagal/jaringan putus dan blokir duplikat submit saat loading.

---

## 5. ANTI-CHEAT BACKEND-AUTHORITATIVE (YANG HARUS & JANGAN DIBUAT)

### A. WAJIB DIIMPLEMENTASIKAN (Cloud Functions v2, `functions/src/`)
1. **Single source of truth balance (`functions/src/balance.ts`):** Turunkan seluruh batas validasi dari konstanta nyata di `src/data/*` + `Spawner.ts` + `Boss.ts` (dan uji terhadap skrip di `tools/`). **Jangan hardcode tebakan sembarangan.**
2. **Firebase App Check:** Aktifkan di `src/lib/firebase.ts` (reCAPTCHA v3 untuk prod + debug token untuk local dev). Pada Cloud Functions, siapkan flag `ENFORCE_APP_CHECK` (via env/config) agar mudah diaktifkan penuh di produksi tanpa memblokir testing emulator.
3. **Alur Sesi Run Ber-Token & Idempotent:**
   - **`startRun({ shipId, gameVersion })`:** cek `shipId` ada di `unlockedShips`, cek rate limit per `uid` (mis. maks 20 `startRun`/jam), tutup sesi `'active'` lama jika ada, buat `runs/{runId}` (`status: 'active'`, `serverStartedAt`, `nonce` kriptografis), kembalikan `{ runId, nonce, serverStartedAt }`.
   - **`submitRunCheckpoint({ runId, nonce, seq, snapshot })`:** kirim tiap ~15 detik dan pada event penting (bos kalah / ganti sektor). Simpan array ringkas (dibatasi mis. maks 60 snapshot) untuk mencegah lonjakan skor instan di akhir run. Verifikasi `uid`, `nonce`, `status === 'active'`, `seq` naik monoton. Toleransi jika 1–2 checkpoint hilang karena sinyal jelek.
   - **`reviveRun({ runId, nonce })`:** transaksi atomik — pastikan `status === 'active'`, `!reviveUsed`, `coins >= 250`, potong 250 koin di server, tandai `reviveUsed: true`.
   - **`finalizeRun({ runId, nonce, summary, endReason })`:** transaksi atomik idempotent (`status === 'active'` → `'finalized'` atau `'flagged'`, tolak submit kedua kalinya → cegah *replay attack*). Validasi:
     - Semua angka wajib *finite*, integer/non-negatif (`NaN`/`Infinity` langsung tolak).
     - **Waktu server vs client (PENTING — JANGAN salah tuduh pemain yang Pause!):** Hitung `serverDuration = (serverNow - serverStartedAt) / 1000`. Hanya curigai jika `summary.timeSec > serverDuration + 5` (speedhack / manipulasi jam). Jika `serverDuration` jauh lebih besar dari `summary.timeSec`, **itu wajar** (karena game bisa di-pause lama!).
     - **Konsistensi matematis berdasarkan `src/data/*`:**
       - `kills` per detik vs batas spawn maksimum `Spawner.ts`.
       - `bossesDefeated` vs timeline spawn bos nyata (termasuk faktor Wave/Sektor).
       - `score` vs ceiling teoritis dari kombinasi kill/bos/wave/combo/buff selama `timeSec` (beri margin aman agar pemain jago tidak terkena *false positive*).
       - Breakdown `coins` masuk akal terhadap jumlah kill/meteor/crystal/bos/sektor; **bonus kontrak & achievement dihitung ulang di server** (jangan percaya angka bonus dari client!).
       - `wave`/`sector` konsisten dengan waktu & definisi `sectors.ts`.
       - Stack/durasi buff dalam batas `src/data/buffs.ts`.
       - Konsistensi progresi terhadap checkpoint (jika `timeSec >= 30` dan checkpoint tersedia: skor/kill/wave tidak boleh meloncat tidak masuk akal di detik terakhir).
     - **Keputusan:**
       - **Valid:** dalam transaksi atomik update `coins`, `achievements`, `contracts`, `codexDiscovered`, `highScore`, `bestSector`, statistik profil, `public_profiles/{uid}`, dan `leaderboard/{uid}` (bila skor > skor leaderboard sebelumnya).
       - **Mencurigakan:** set `runs/{runId}.status = 'flagged'`, simpan bukti lengkap ke `suspicious_runs/{runId}` (`reviewStatus: 'pending'`, `reasons[]`, `claimedSummary`, `checkpoints`, `serverDuration`), **JANGAN** update leaderboard dan **JANGAN** beri koin anomali.
4. **Rate Limit per `uid`:** Gunakan `rate_limits/{uid}` (maks ~20 `startRun`/jam, ~25 `finalizeRun`/jam, cooldown singkat antar start).
5. **Semua Mutasi Ekonomi di Server:** `purchaseShip({ shipId })`, `saveShipColors({ shipId, colors })`, `selectShip({ shipId })`, `resetCodex()`, `deleteAccountData()`. Validasi format hex `#RRGGBB` dan kepemilikan kapal di setiap endpoint.

### B. DAFTAR YANG **JANGAN** DIIMPLEMENTASIKAN (DITOLAK)
- ❌ **`ObfuscatedScore` (`* 0.618 / 0.382`)** — rawan floating-point drift; gunakan integer biasa di client.
- ❌ **Checksum / hash buatan browser sendiri** (`overallChecksum` tanpa kunci rahasia server).
- ❌ **Aturan bot berbasis `nearMiss === 0`, `idleTime === 0`, `inputVariability`, atau `perfectCircles`** (*false positive* tinggi).
- ❌ **Blokir ketat per IP & device fingerprinting** (merusak akses pemain satu Wi-Fi sekolah/kampus/warnet).
- ❌ **Phase 3 over-engineering:** ML detection, Admin Dashboard UI kustom, atau Appeal UI (peninjauan `suspicious_runs` cukup lewat Firebase Console).
- ❌ **Auto-migrasi data `localStorage` lama** ke akun cloud.

---

## 6. DELIVERABLES & VERIFIKASI AKHIR
1. Buat & lengkapi:
   - `firebase.json`, `.firebaserc` (placeholder `<FIREBASE_PROJECT_ID>`), `firestore.rules`, `firestore.indexes.json`
   - `functions/` (TypeScript Cloud Functions v2 terstruktur: `index.ts`, `balance.ts`, `validators.ts`, `auth.ts`, `economy.ts`, `runs.ts`, dll.)
   - `.env.example` (semua variabel `VITE_FIREBASE_*`, `VITE_FIREBASE_RECAPTCHA_SITE_KEY`, `VITE_USE_EMULATOR`)
   - `src/lib/firebase.ts`, `src/lib/api.ts`, `src/ui/PilotAvatar.tsx`, serta komponen UI baru (`EntryGate`, `CallsignSetupModal`, `LeaderboardModal`, `ProfileModal`)
   - `FIREBASE_SETUP.md` (panduan singkat Bahasa Indonesia: buat project Firebase, aktifkan Google & Anonymous Auth, tambah Authorized Domains, buat Firestore, info upgrade Blaze + budget alert untuk Cloud Functions, aktifkan App Check reCAPTCHA v3, perintah deploy rules/indexes/functions, dan cara menjalankan emulator lokal).
2. Pastikan **`npm run build`** (frontend) dan **`npm --prefix functions run build`** (backend) lulus tanpa error TypeScript maupun Vite, serta cek skrip verifikasi di `tools/` masih lulus.
3. Di akhir, berikan ringkasan perubahan per file plus checklist skenario pengujian manual yang harus dicoba user di emulator/Firebase (login Google batal/tutup di layar Callsign = 0 doc DB, Guest main → masuk Leaderboard → upgrade Google → nama & data langsung ikut berubah di Leaderboard, `credential-already-in-use`, rename Google, beli kapal, revive 250 koin, pause lama tidak kena flag, replay `finalizeRun` ditolak, edit `localStorage` tidak mengubah koin/skor, skor palsu masuk `suspicious_runs`).