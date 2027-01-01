# NOVA VANGUARD — 3D Endless Space Shooter

Game arcade 3D berbasis web: **React 19 + TypeScript + Tailwind CSS v4 + Three.js + Firebase (Authentication, Firestore, Cloud Functions)**.

Model 3D, tekstur PBR prosedural, partikel GPU, bloom, skema senjata, dan efek suara Web Audio dibuat secara prosedural di kode, dipadukan dengan aset gambar lokal statis untuk logo dan avatar pilot (`public/assets/`).

---

## Cara Menjalankan

| Perintah | Fungsi |
| --- | --- |
| `npm install` | Pasang seluruh dependency frontend |
| `npm run dev` | Jalankan dev server Vite di `http://localhost:3000` |
| `npm run build` | Type check (`tsc --noEmit`) + build produksi (`dist/index.html`, single-file via `vite-plugin-singlefile`) |
| `npm run preview` | Pratinjau hasil build produksi secara lokal |
| `npm run typecheck` / `npm run lint` | Pemeriksaan tipe TypeScript ketat (`tsc --noEmit`) |
| `npm run emulators` | Jalankan Firebase Emulators lokal |
| `npm run emulators:export` | Jalankan emulator dengan ekspor/impor data di `./firebase-data` |
| `npm run functions:build` | Compile Cloud Functions di folder `functions/` (jalankan `npm install` di `functions/` terlebih dahulu) |

---

## Konfigurasi & Deploy Firebase

Panduan lengkap tersedia di `FIREBASE_SETUP.md` dan `FIREBASE_QUICKSTART.md`.

### Environment Variables (`.env.example`)
Salin `.env.example` menjadi `.env` (jangan pernah commit kredensial rahasia):

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_APP_CHECK_RECAPTCHA_SITE_KEY` *(opsional)*
- `VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN` *(opsional)*
- `VITE_USE_EMULATOR` *(opsional)*

Proyek juga menggunakan `firebase-applet-config.json` untuk konfigurasi default runtime applet.

### Skrip Deploy (`package.json`)
| Perintah | Fungsi |
| --- | --- |
| `npm run deploy:rules` | Deploy `firestore.rules` |
| `npm run deploy:indexes` | Deploy `firestore.indexes.json` |
| `npm run deploy:hosting` | Build + deploy Firebase Hosting |
| `npm run functions:deploy` | Build + deploy Cloud Functions |
| `npm run deploy:all` | Build frontend & functions + deploy seluruh layanan |

> **Catatan sebelum deploy manual ke domain custom / project sendiri:**
> 1. Pastikan `.firebaserc`, `firebase.json`, dan konfigurasi client (`firebase-applet-config.json` / `.env`) mengarah ke **project Firebase yang sama** (saat ini `.firebaserc` masih menunjuk `nova-vanguard-prod` sementara `firebase-applet-config.json` menunjuk `climbing-variety-zpnh2`).
> 2. Jika memakai database Firestore non-default, cantumkan field `"database"` di bagian `firestore` pada `firebase.json` agar deploy rules tidak mengarah ke `(default)`.
> 3. Tambahkan domain hosting Anda (mis. `nova-vanguard.web.app`) ke **Authentication → Authorized domains** di Firebase Console.
> 4. Jalankan `firebase login`, lalu `npm run deploy:hosting`.

---

## Kontrol

| Aksi | Desktop | Mobile |
| --- | --- | --- |
| Gerak | `WASD` / tombol panah | Joystick virtual di kiri layar (drag, *dead zone* 12%) |
| Tembak | `Space` / klik kiri (Auto-Fire aktif secara default) | Otomatis (Auto-Fire) |
| Skill Aktif | `E` / `Q` / klik kanan | Tombol **SKILL** |
| Dash / Roll | `Shift` | Tombol **DASH** |
| Pause | `P` / `Esc` | Tombol pause di kanan atas |
| Hangar | Drag mouse untuk memutar 360°, scroll untuk zoom | Drag / swipe |

---

## Fitur Utama

### Akun, Cloud Save & Leaderboard
- **Entry Gate** (`EntryGate.tsx`) dengan dukungan **Google Sign-In** dan **Guest (Anonymous)** melalui Firebase Authentication, plus alur pembuatan **Callsign** unik (`CallsignSetup.tsx`) dan **6 avatar pilot** (`public/assets/avatar/`).
- **Migrasi save lokal** (`src/lib/migration.ts`): progres lama di `localStorage` (`nova_vanguard_save_v1`) dapat dimigrasikan ke akun cloud tanpa menghilangkan koin, pesawat, warna, atau rekor.
- **Profil Pilot** (`Profile.tsx`) dengan snapshot armada 3D terbaru yang sinkron dengan Hangar, **Global Leaderboard Top 10** (`Leaderboard.tsx`), dan **Pengelolaan Akun** (`AccountModals.tsx`: tautkan akun Google, ganti callsign/avatar, hapus data akun).
- **Backend opsional Cloud Functions** (`functions/src/`): sesi run berbasis nonce (`startRun`, `submitRunCheckpoint`, `requestRevive`, `finalizeRun`), validasi anti-cheat (`validators.ts` + `balance.ts`), dan mutasi ekonomi (`purchaseShip`, `saveShipColors`, `selectShip`, `claimAchievement`, `claimContract`, `resetCodex`, `deleteAccountData`).

### Hangar 3D & Armada
- **Antarmuka "Tactical Aerospace Telemetry"** (lihat `DESIGN.md`): top bar tipis (koin, rekor, navigasi Achievement · Riwayat · Leaderboard · Profil · Katalog · Settings), daftar Armada ramping dengan **foto snapshot 3D terbaru tiap kapal** (berwarna sesuai cat pemain jika sudah dimiliki, hologram sian jika terkunci), viewport 3D dengan platform kalibrasi matte, panel kanan 3 tab `SPEK | CAT | KONTRAK`, dan footer CTA ber-chamfer. Responsif di bawah `1024px` (strip Armada + viewport atas + *bottom sheet*).
- **10 pesawat prosedural bersiluet unik** (9 simetris cermin kiri-kanan, **Phantom** sengaja asimetris) dengan bodi & fairing PBR, cockpit kaca, afterburner mengarah ke belakang (`+Z`), serta kustomisasi warna 3 zona (bodi / aksen / glow) dengan preset & picker HEX per pesawat.
- **Tab SPEK** memuat skema 2D prosedural persegi (`Schematics.tsx`) untuk masing-masing **Tipe Tembakan**, **Skill Aktif**, dan **Skill Pasif**.
- **10 senjata + 10 skill aktif + 10 skill pasif** berbeda (laser kembar, jarum tri-burst, flak plasma, beam termal menembus, cryo shard pecah, cakram ricochet, rudal homing, chain lightning, gelombang prism, Omega tri-mode).

### Musuh, Bos & Progresi
- **12 jenis rintangan/musuh** (meteor besar/sedang/kecil, geode kristal, magma dengan *chain reaction*, besi berzirah, ranjau proximity, satelit, laser gate, hyper-comet, drone formasi, anomali gravitasi) + **4 varian Bos**:
  - **Bastion Dreadnought** (Sektor 1)
  - **Tempest Weaver** (Sektor 2)
  - **Helios Colossus** (Sektor 3)
  - **Eclipse Leviathan** (Sektor 4)
- **Tangga Bos 24 pertarungan (urutan tetap):** Bos 1–4 **MK-I** muncul di masing-masing sektornya (±30 s setelah sektor dimasuki), dilanjutkan MK-II hingga **MK-VI** (±25 s setelah bos sebelumnya tumbang). HP per bola `20 → 45` (total `60 → 225`), proyektil `×1.0 → ×1.3`, overdrive `45 s → 28 s`, skor `5.000 → 25.000`, dan koin `100–250 → 400–900`.
- **Titik lemah berbentuk bola menyala** (hanya bola yang menerima damage; selalu berada di jangkauan tembakan lurus pada semua rasio layar), **ENRAGE** di bawah 50% HP, dan timer **OVERDRIVE**. Evolusi MK berlaku per run (run baru selalu mulai dari MK-I), sedangkan rekor seumur hidup (`bossVariantKills`, `bossTierKills`) tersimpan permanen.
- **4 sektor dengan transisi mulus:** Asteroid Belt → Ion Nebula → Solar Storm → Deep Void.
- **Event Gelombang** (mulai menit 2,5, tiap ±60–90 s): Hujan Meteor Diagonal, Koridor Ranjau, Sapuan Laser Kembar.

### Gameplay, HUD & Katalog
- **Buff 3 kategori** (Permanen / Sementara / Situasional) + *Repair Kit* & *Coin Cluster*, dengan batas keras stack (`MAX → +40 KOIN` / `MAX → +1 HP`).
- **Game feel:** hitbox adil, Near Miss (`+150` & combo), hitstop, screen shake, i-frames, vignette HP kritis, *damage telegraphing*, slow-mo saat hancur.
- **Reticle senjata adaptif** (`WeaponReticle.tsx` + `Volley.ts`): 10 desain sesuai parameter nyata senjata, 1 penanda per proyektil (tersinkron dengan Weapon Overclock), status sejajar amber, penanda kena `×`, dan toggle di Settings.
- **Tactical Scan & Codex:** slow-mo singkat + kotak lock sudut mengikuti radius proyeksi rintangan saat temuan pertama (+50 koin), *gating* intro & prioritas bos (`Spawner.holdNew`), dapat dimatikan atau direset dari Settings.
- **Katalog 3 tab** (`BUFF | RINTANGAN | KONTROL`) bergambar snapshot 3D asli dengan inspektor 3D interaktif (`Drag: Putar · Scroll/Pinch: Zoom`), pemilih tier bos MK-I–MK-VI yang terbuka per `bossTierKills`.
- **25 Achievement** (progres bar berbasis rekor per-run & akumulasi, klaim manual lewat tombol **Klaim**), **3 Kontrak Aktif** (klaim manual), **Riwayat Skor (Top 5)**, **Revive** (250 koin / *Emergency Revive* Omega), dan **Mission Debrief** lengkap.
- **Audio prosedural** Web Audio API (tembakan unik per pesawat, ledakan, koin berundak, pickup, skill, peringatan, ambien synth) + kontrol mute & volume.
- **Settings lengkap:** kualitas grafis, intensitas efek / bloom (Normal / Lembut / Mati), screen shake, auto-fire, sensitivitas, crosshair, Tactical Scan, reset data scan/codex, serta audio.

---

## Struktur Proyek

```text
public/
  assets/
    avatar/                6 aset avatar pilot (.webp)
    logo/                  Favicon (16/32/64) & logo Nova Vanguard (128/512, .png/.webp)
src/
  types.ts                 Definisi tipe game bersama
  types/
    firebase.ts            Tipe dokumen Firestore, RunStatus, validasi callsign & konstanta
  lib/
    firebase.ts            Inisialisasi Firebase App, Auth, Firestore, Functions & App Check
    api.ts                 Klien API (Firestore & panggilan Cloud Functions)
    errors.ts              Normalisasi pesan error Firebase/aplikasi
    migration.ts           Migrasi save localStorage ke akun cloud
  data/
    ships.ts               10 definisi pesawat (stat, senjata, skill, pasif, preset warna)
    buffs.ts               20 buff & pickup (kategori, durasi, stack, bobot drop)
    achievements.ts        25 achievement + evaluasi & progres bar
    obstacles.ts           Katalog rintangan (codex, tip Tactical Scan, statistik)
    bosses.ts              4 varian bos + tangga 24 pertarungan & skala kesulitan MK-I–MK-VI
    contracts.ts           Template, generator, evaluasi & klaim kontrak
    codex.ts               Daftar kunci Codex & helper progres tier bos
    sectors.ts             4 sektor (palet cahaya, nebula, warp)
  game/
    instance.ts            Singleton engine + store toast
    GameEngine.ts          Inti loop, renderer/bloom, kamera, hangar, launch, Tactical Scan & finalizeRun()
    Volley.ts              Sumber tunggal tata letak tembakan (dipakai senjata & reticle)
    WeaponReticle.ts       Reticle senjata adaptif pada canvas 2D overlay
    Combat.ts              Tabrakan, near-miss, buff, skill aktif, kerusakan & penghitung run
    Boss.ts                AI 4 varian bos, tier MK, ENRAGE, OVERDRIVE
    Spawner.ts             Wave director, kesulitan logaritmik, Event Gelombang & jadwal bos
    ShipFactory.ts         10 model pesawat prosedural (PBR, cockpit, afterburner) + drone
    ObstacleFactory.ts     Pabrik & pool 12 rintangan + 4 bos (tekstur PBR prosedural)
    ProjectileSystem.ts    Proyektil pemain & musuh (InstancedMesh)
    PickupSystem.ts        Koin (InstancedMesh) & pickup buff (pool)
    CodexGallery.ts        Renderer snapshot 3D latar belakang & viewer inspektor Katalog
    ParticleSystem.ts      Partikel GPU pooled (THREE.Points + shader)
    Environment.ts         Starfield, warp streaks, nebula, pencahayaan, transisi sektor & platform hangar
    Fx.ts                  Shockwave, beam, warning line, lightning, dome, vortex, afterimage
    AudioEngine.ts         Sintesis SFX & ambien (Web Audio API)
    TextureGenerator.ts    Tekstur kanvas prosedural PBR (batu, magma, logam, kristal, nebula, sprite)
    Save.ts                State profil & fallback/migrasi localStorage (nova_vanguard_save_v1)
    Input.ts, constants.ts
  ui/
    EntryGate.tsx          Gerbang masuk akun (Google / Guest)
    CallsignSetup.tsx      Pemilihan callsign unik & avatar pilot
    PilotAvatar.tsx        Komponen avatar pilot
    AccountModals.tsx      Modal manajemen akun (tautkan Google, edit profil, hapus data)
    Profile.tsx            Profil pilot + snapshot armada 3D
    Leaderboard.tsx        Global Leaderboard Top 10
    Hangar.tsx             Hangar 3D, daftar armada, tab SPEK / CAT / KONTRAK
    Hud.tsx                HUD gameplay, Tactical Scan callout & kontrol sentuh
    Screens.tsx            Pause, konfirmasi keluar/ulang, Revive, Mission Debrief
    Menus.tsx              Settings, Achievement, Katalog + Inspektor 3D, Riwayat Top 5
    Contracts.tsx          Tampilan & klaim kontrak aktif
    Schematics.tsx         Skema 2D prosedural (10 senjata + 10 skill + 10 pasif)
    CodexModel.tsx         Viewer 3D interaktif Katalog
    CodexThumb.tsx         Thumbnail snapshot 3D Katalog / Hangar / Profil
    primitives.tsx         Komponen UI dasar (tombol chamfer, tab, segmented, toggle, modal)
    icons.tsx              Ikon buff/achievement & glyph kategori
    CallsignSetupDemo.tsx, PilotAvatarDemo.tsx  (file demo internal, tidak dipakai di alur utama)
  App.tsx, main.tsx, index.css
functions/
  src/
    index.ts               Ekspor seluruh Cloud Functions
    auth.ts, authHandlers.ts  Validasi auth, rate limit & inisialisasi dokumen pemain
    balance.ts             Konstanta batas anti-cheat (sinkron dengan src/data/)
    validators.ts          Pipeline validasi run anti-cheat
    runSession.ts          startRun, submitRunCheckpoint, requestRevive, finalizeRun
    economy.ts             purchaseShip, saveShipColors, selectShip, claimAchievement, claimContract, resetCodex, deleteAccountData
tools/
  check-ladder.ts          Verifikasi progresi tangga 24 bos
  check-orb-reach.ts       Verifikasi jangkauan tembakan ke seluruh bola weak point bos
  sim-spawner.ts           Simulasi jadwal & kepadatan spawner
  verify-*.mjs             Skrip verifikasi bantu (skills, bosses, ladder, UI)
DESIGN.md                  Aturan desain UI (token warna, tipografi, bentuk, motion)
FIREBASE_SETUP.md          Panduan konfigurasi Firebase lengkap
FIREBASE_QUICKSTART.md     Panduan ringkas Firebase
security_spec.md           Spesifikasi keamanan Firestore & Cloud Functions
```

---

## Verifikasi & Pengujian

Perintah pengecekan yang tersedia di repositori:

```bash
npm run lint                         # Type check TypeScript (tsc --noEmit)
npm run build                        # Build produksi Vite + single-file
npx eslint firestore.rules           # Validasi aturan keamanan Firestore
npx tsx tools/check-ladder.ts        # Uji progresi 24 tahap bos
npx tsx tools/check-orb-reach.ts     # Uji jangkauan bola weak point di 96 kombinasi
npx tsx tools/sim-spawner.ts         # Simulasi spawner 210 pertarungan
```

---

## Catatan Teknis

- **Three.js r188:** `PCFSoftShadowMap` telah dihapus; engine memakai `PCFShadowMap` + `shadow.radius` untuk tepi bayangan lembut.
- **Perbaikan Geometri & Validasi Terbaru:**
  - Normal/winding badan pesawat (`LatheGeometry` & cermin) diperbaiki agar tidak tembus pandang dan kerucut afterburner selalu mengarah ke belakang (`+Z`).
  - Thumbnail armada di Hangar & Profil dirender ulang menggunakan desain 3D terbaru.
  - Validator anti-cheat di `functions/src/validators.ts` diperbaiki agar revive memakai saldo dompet dan run dengan drop koin terlewat / bos MK-I tidak terkena *false positive*, sementara batas atas anti-cheat tetap aktif.
  - `RunStatus` di `src/types/firebase.ts` diselaraskan dengan `'abandoned'` dari `functions/src/runSession.ts`.
- **Tipografi (`DESIGN.md`):** Barlow Condensed (display/CTA) · IBM Plex Sans (UI) · IBM Plex Mono (angka, `tabular-nums`), dimuat non-blocking dengan fallback font sistem.
- **Performa & Memori:** pixel ratio dibatasi `Math.min(devicePixelRatio, 2)` (rendah: 1, sedang: 1,5); kualitas *Rendah* menonaktifkan bloom & shadow; object pooling untuk rintangan, proyektil, koin, pickup, partikel & FX; semua geometri, material & tekstur di-`dispose()` saat teardown.
- **Snapshot 3D Katalog & Hangar:** dirender lewat renderer WebGL kecil sementara (WebP alpha) lalu disimpan sebagai data URL; konteks GL dilepas setelah antrean kosong dan otomatis mundur ke ikon bila WebGL tidak tersedia.
- **Sinkronisasi Frame:** timer UI, jendela intro Tactical Scan, slow-mo & hitstop memakai `realDelta` terpisah dari `timeScale`; proyeksi kotak lock scan dan reticle memakai `syncCameraMatrix()` agar presisi per frame.
- **Penyimpanan Lokal:** key `localStorage` tetap `nova_vanguard_save_v1` dan aman dimigrasikan ke akun Firebase saat masuk.
