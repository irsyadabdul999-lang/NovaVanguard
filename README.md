# NOVA VANGUARD — 3D Endless Space Shooter

Game arcade 3D lengkap dalam satu web app: React + TypeScript + Tailwind CSS + Three.js.
Seluruh aset dibuat secara prosedural (model 3D, tekstur PBR, partikel, bloom, efek suara Web Audio) —
**tanpa file eksternal** (.glb/.obj/.hdr/.mp3/.wav), sehingga tidak ada broken link / 404.

## Cara Menjalankan

| Cara | Langkah |
| --- | --- |
| **Langsung (tanpa server)** | Buka file `NOVA-VANGUARD.html` di browser modern (Chrome / Edge / Firefox / Safari). Build single-file: seluruh JS & CSS tertanam di dalamnya. |
| **Development** | `npm install` lalu `npm run dev` → buka alamat yang tercetak (default `http://localhost:5173`). |
| **Build ulang** | `npm run build` → menghasilkan `dist/index.html` (satu file, siap dipublish ke hosting statis mana pun). |

`npm run typecheck` menjalankan pemeriksaan tipe TypeScript ketat (`tsc --noEmit`).

## Kontrol

| Aksi | Desktop | Mobile |
| --- | --- | --- |
| Gerak | `WASD` / tombol panah | Joystick virtual di kiri layar (drag) |
| Tembak | `Space` / klik kiri (Auto-Fire aktif secara default) | Otomatis (Auto-Fire) |
| Skill Aktif | `E` / `Q` / klik kanan | Tombol **SKILL** |
| Dash / Roll | `Shift` | Tombol **DASH** |
| Pause | `P` / `Esc` | Tombol pause di kanan atas |
| Hangar | Drag mouse untuk memutar 360°, scroll untuk zoom | Drag / swipe |

## Fitur

- **Hangar 3D interaktif** (antarmuka "Tactical Aerospace Telemetry" — lihat `DESIGN.md`: top bar tipis dengan koin/rekor + navigasi Achievement · Riwayat · Katalog · Settings, daftar Armada ramping dengan **foto setiap kapal** (snapshot model 3D yang sama dengan Katalog: berwarna sesuai cat pemain jika sudah dibeli, hologram sian jika terkunci), viewport 3D ≥ 55% dengan corner calibration ticks, panel kanan 3 tab `SPEK | CAT | KONTRAK` (tab SPEK memuat **gambar skema 2D prosedural persegi** untuk Tipe Tembakan / Skill Aktif / Skill Pasif — `Schematics.tsx`: gambar `72px` di kiri, label + deskripsi di kolom sampingnya — teks selalu sejajar dengan gambar dan turun ke bawah di sampingnya, tidak pernah di bawah gambar; muat tanpa scroll pada 1440×900 untuk semua kapal) + footer CTA ber-chamfer; di bawah 1024 px menjadi strip Armada + viewport atas + *bottom sheet* ber-tab) dengan platform kalibrasi matte, 10 pesawat bersiluet unik — sembilan simetris cermin kiri-kanan,
  Phantom (HP 2) sengaja asimetris (hologram untuk yang terkunci + harga koin);
  kustomisasi warna 3 zona (bodi / aksen / glow) dengan preset & picker HEX yang tersimpan per pesawat.
- **10 senjata + 10 skill aktif + 10 skill pasif** yang berbeda (laser kembar, jarum tri-burst, flak, beam termal menembus,
  cryo shard pecah, cakram ricochet, rudal homing, chain lightning, gelombang prism, Omega tri-mode, dsb.).
- **13 jenis rintangan/musuh**: meteor (besar/sedang/kecil), geode kristal, magma (chain reaction), besi berzirah, ranjau proximity,
  satelit, laser gate, hyper-comet, drone formasi, anomali gravitasi — plus **4 varian Bos**, satu per sektor: **Bastion Dreadnought**
  (laser terarah, meriam ganda, mortir), **Tempest Weaver** (sapuan beam, cross laser, spiral), **Helios Colossus** (kolom thermal,
  dash, ring), **Eclipse Leviathan** (drone pendamping, tarikan gravitasi). **Keempat bos memiliki rentang tier yang
  sama, MK-I sampai MK-VI** — tier yang lebih tinggi menambah weak point (3 → 4 di MK-II/III → 5 di MK-IV–VI) & pola
  serangan; **ENRAGE** di bawah 50% HP, dan **timer OVERDRIVE** yang terlihat di HUD — bos tidak pernah kabur, ia hanya
  makin ganas sampai dihancurkan. **Titik lemah = bola-bola menyala, tiap bola dengan HP-nya sendiri:** hanya bola yang
  bisa dilukai (bodi/zirah menyerap peluru tanpa damage), dan bola yang ditembak itulah yang hancur; bar HP bos tetap
  satu baris (jumlah HP semua bola) dan bos tumbang saat bola terakhirnya hancur. Semua slot bola berada di sisi depan
  model dan ayunan bos **dipangkas agar setiap bola selalu berada di dalam jangkauan tembakan lurus dari tepi area main**
  di rasio layar apa pun — tidak ada bola yang hanya bisa dilukai senjata homing. Gerak bos kontinu: fase sway hanya
  maju saat *hold*, jadi setelah sebuah serangan (atau saat ENRAGE / OVERDRIVE mengubah kecepatan) bos melanjutkan dari
  posisinya — tanpa "blink"; lunge dash Helios (telegraf 0,6 s) kembali dengan glide mulus. **Tangga bos (urutan
  tetap, 24 pertarungan):** Bos 1 MK-I → Bos 2 MK-I → Bos 3 MK-I → Bos 4 MK-I → Bos 1 MK-II → Bos 2 MK-II → … →
  Bos 4 MK-VI. Empat pertarungan pertama masuk lewat sektornya (±30 s setelah sektor dimasuki: Bastion ≈30 s,
  Tempest ≈90 s, Helios ≈150 s, Leviathan ≈210 s) dan slot itu **tetap ditunggu** sampai bosnya benar-benar muncul;
  dari Bos 1 MK-II setiap pertarungan berikutnya dimulai ±25 s setelah bos sebelumnya hancur. Anak tangga dihitung
  dari bos yang dikalahkan pada run itu, jadi seorang bos tidak pernah muncul sebelum bos di depannya dikalahkan.
  **Setiap anak tangga lebih sulit dari di bawahnya** — HP per bola 20 → 45 (total 60 → 225), kecepatan proyektil
  ×1,0 → ×1,3, timer overdrive 45 → 28 s, pool serangan melebar di MK-II/III, skor 5.000 → 25.000 dan koin
  100–250 → 400–900 — semuanya naik satu per satu di setiap anak tangga (`src/data/bosses.ts`). Setelah Bos 4 MK-VI
  dikalahkan ia terus kembali di MK-VI; tarikan gravitasinya berakhir bersama serangannya. Evolusi tier hanya
  berlaku **di dalam satu run** (dihitung dari bos yang sudah dikalahkan pada run itu); setiap run baru — dari Hangar
  maupun **MAIN LAGI** dari Debrief — selalu dimulai dari **MK-I**, sementara rekor seumur hidup (total bos, Top 5,
  achievement MK-II/III, kontrak, Codex) tersimpan permanen. **Katalog** bos punya pemilih tier (segmen MK di bawah
  model 3D, MK-I–MK-VI) untuk melihat jumlah titik lemah, HP, pola serangan, skor & hadiah tiap versi MK — **tiap
  halaman tier terbuka hanya setelah tier itu sendiri dikalahkan** (`stats.bossTierKills`): mengalahkan MK-I membuka
  MK-I saja, MK-II tampil sebagai hologram bergembok sampai MK-II dimenangkan; toast `Data Katalog terbuka: <bos>
  <MK>` muncul saat tier baru pertama kali ditaklukkan.
- **Event Gelombang** (mulai menit 2.5, tiap ±60–90 s, 15–20 s, banner tipis `EVENT:`): Hujan Meteor Diagonal, Koridor Ranjau
  (1–2 jalur aman), Sapuan Laser Kembar. Kesulitan terus naik (logaritmik) dengan **lantai timer spawn & batas jumlah** sehingga layar
  tidak pernah dibanjiri rintangan walau bermain 10+ menit.
- **Buff 3 kategori** (Permanen / Sementara / Situasional) + Repair Kit & Coin Cluster.
- **Game feel**: hitbox adil, Near Miss (+150 & combo), hitstop, screen shake, i-frames 1,5 s, vignette merah HP kritis, damage telegraphing, slow-motion saat hancur.
- **4 sektor** yang bertransisi mulus (Asteroid Belt → Ion Nebula → Solar Storm → Deep Void) dengan warna kabut, cahaya, nebula & kecepatan warp berbeda.
- Skor, combo ×1→×10, koin, **25 achievement** (toast real-time + SFX; di daftar Achievement setiap baris menampilkan bar selebar baris penuh sampai pojok kanan + `kini / target · cakupan` seperti tab Kontrak — syarat per-run memakai **rekor** (nilai terbaik dalam satu run, `stats.runRecords`), terbuka → bar penuh emerald; hadiah koinnya **tidak** dibayar otomatis — diklaim lewat tombol **Klaim** di modal Achievement atau di baris Ringkasan Progres), revive (250 koin / Emergency Revive Omega),
  Mission Debrief / Ringkasan Progres (satu panel matte: skor hero, rincian koin run + baris achievement / kontrak yang terbuka run itu beserta tombol **[Klaim]**, biaya revive, strip 6 metrik, progres unlock pesawat berikutnya dengan bar ter-clamp ≤ 100% dan tautan `Ke Hangar →`, tombol `Salin`). **Mengakhiri misi dari Pause** ("Kembali ke Hangar" /
  "Ulangi Misi") meminta konfirmasi lalu menyimpan progres persis seperti misi selesai — tanpa penawaran revive dan tanpa simpan ganda.
- **Reticle senjata adaptif** (10 desain, satu per pesawat): bentuk dan posisinya dihitung dari parameter senjata sungguhan (offset muzzle,
  sudut sebar, jangkauan homing, jarak ricochet, jangkauan chain, lebar beam) dengan proyeksi `Vector3.project(camera)` tiap titik
  tembak terhadap rintangan yang bisa ditembak. Cyan `#7dd3fc` saat kosong → amber `#FBBF24` (≈100 ms) saat ada target sejajar di jalur
  tembak; feedback tipis saat menembak; **penanda kena `×`** (≈110 ms, pooled) di titik tabrakan sebenarnya. Penanda jalur
  berukuran jelas (ring + titik tengah + halo, garis 1,5 px) dan berskala dengan tinggi layar (1,0 pada 800 px → 1,35 pada 1080p). **Satu penanda per proyektil**:
  layout tembakan (`Volley.ts`) dipakai bersama oleh `fireProjectiles()` dan reticle, sehingga Weapon Overclock menambah proyektil *dan* penanda dengan jumlah yang sama
  (mis. VX-01: 2 titik → 3 → … → 6); penanda menyusut otomatis pada tembakan rapat. Wingman Drone tidak menambah penanda. Digambar di canvas 2D overlay (`pointer-events: none`, tanpa re-render React),
  mengikuti toggle **Tampilkan Crosshair**, dan otomatis mengikuti ukuran layar.
- **Penanda rekor**: HUD tidak lagi menampilkan rekor lama selama bermain; badge tipis `HAMPIR REKOR` muncul saat ≥ 85% rekor dan `REKOR BARU` (chime sintetis, skor berubah amber) begitu dilewati; rekor lama tetap terlihat di Hangar dan Ringkasan Progres.
- **Tactical Scan**: saat rintangan/bos varian baru muncul pertama kali, slow-mo singkat (waktu nyata ≤2,2 s, kamera tidak bergeser),
  kotak lock sudut — selalu tepat pada posisi rintangannya dan **berukuran mengikuti rintangan** (radius visualnya
  yang diproyeksikan ke layar: minimum 44 px untuk yang kecil, membesar saat rintangan mendekat; bos ≈ 230 px) — corner bracket
  `1px` ice-cyan, garis putus-putus ke kartu matte ringkas (judul rintangan + satu kalimat kiat) yang di-clamp di tepi layar
  sisi terlapang (menjauh dari HUD atas, modul skill kiri-bawah, dan strip buff kanan-bawah), tombol **LEWATI** / `Space` / `Enter`.
  **Gating intro 10 s**: mulai dari lama jendela intro 4 s di awal run, selama 10 s setelah sebuah call-out ditutup, selama call-out
  berjalan, dan selama ada rintangan baru yang sedang menuju scan-nya, *Spawner* **tidak mengeluarkan rintangan yang belum pernah
  ditemukan** — slotnya diganti rintangan yang sudah dikenal di sektor/gelombang itu, sehingga rintangan baru hanya muncul pada slot yang
  bisa langsung di-scan saat kemunculan pertamanya (timer realDelta, berhenti saat pause, tidak terpengaruh slow-mo). **Bos dan
  rintangan baru tidak pernah berebut scan:** jenis rintangan yang belum ditemukan tidak diperkenalkan selama bos sedang
  bertarung maupun dalam ±6 detik sebelum bos muncul (`Spawner.holdNew`) — slotnya diisi rintangan yang sudah dikenal —
  jadi call-out rintangan baru tidak pernah terlewati karena scan bos. Bila rintangan baru sudah datang lebih dulu lalu bos
  muncul, keduanya tetap ada: rintangan yang sudah menunggu tetap di-scan lebih dulu, bos langsung menyusul. Jadwal bos
  tidak pernah tertahan dan scan bos boleh langsung memotong jendela intro; scan biasa ditunda sebentar (≤0,4 s) bila
  tabrakan mengancam.
  `timeScale` naik mulus (0,5–0,8 s) ke target aktif setelah slow-mo tanpa menimpa slow-mo lain. Di desktop kartunya **menempel di tepi layar
  pada sisi rintangan itu** (garis pemimpin pendek; berpindah ke tepi sebelahnya bila kotak kunci akan tertutup); di layar sentuh/portrait kartu tetap di samping reticle.
  Temuan pertama tersimpan permanen (Codex) dan memberi **Data Scan +50 koin**. Bisa dimatikan / direset di Settings (Tactical Scan OFF
  mematikan gating; Reset Data Scan juga menghapus daftar temuan dan mereset jendela intro).
- Pause (satu judul `DIJEDA`, strip metrik Skor · Wave · Koin, aksi ramping, kontrak di blok samping / lipatan) → Settings: panel dengan header (X) dan tombol Selesai tetap terlihat di layar mana pun, isi baris menggulir
  (dulu panel bisa melewati tinggi layar sehingga tombolnya tak terjangkau). Bar HP HUD memakai HP pesawat yang dipilih sejak
  frame pertama animasi *launch*.
- Kontrol sentuh: joystick kiri memakai *dead zone* 12% (jempol diam tidak menggeser pesawat) dan sumbunya di-reset saat HUD
  dibongkar / pause / run baru — tidak ada lagi pesawat yang "terseret" karena sumbu nyangkut.
- **Katalog terpadu 3 tab** (`BUFF | RINTANGAN | KONTROL`) + Inspektor Model 3D interaktif (`Drag: Putar · Scroll: Zoom`, paginasi, strip thumbnail). **Katalog bergambar** (12 rintangan + 4 bos + 20 buff): tiap entri menampilkan snapshot model 3D aslinya (dirender di latar belakang
  dari kode yang sama dengan game — tanpa file gambar). **Klik entri → halaman detail** di dalam popup Katalog (X / klik latar / Escape dari halaman detail kembali ke daftar
  katalog, bukan ke Hangar): model 3D interaktif
  di platform hologram (**drag untuk memutar, scroll / pinch untuk zoom**, tombol reset) + data lengkap (bahaya, ketahanan, skor/koin,
  sektor, kiat) dan navigasi ◀ ▶ antar entri. Rintangan/bos yang belum ditemukan tetap bisa dibuka tapi tampil sebagai **hologram
  wireframe sian** (material yang sama dengan pesawat yang belum dibeli) + petunjuk saja. Codex tetap progresif: `X / Y Ditemukan`.
  Aturan pembukaan: rintangan terbuka lewat Tactical Scan pertamanya, sedangkan **kartu bos hanya terbuka setelah variannya
  dikalahkan minimal sekali** (rekor seumur hidup `bossVariantKills`) — bertemu, terscan, atau kalah menghadapinya belum membuka.
  **Halaman tier bos dibuka per tier** (`bossTierKills`): segmen MK yang belum dikalahkan memakai gembok, dan memilihnya
  menampilkan hologram + `Data tier ini masih terkunci` + cara membukanya (lihat bagian bos).
- **3 Kontrak Aktif** (akumulasi / per-run, termasuk target pesawat tertentu). Progres dihitung saat misi berakhir; kontrak yang targetnya tercapai menunggu
  tombol **[Klaim]** (tab Kontrak Hangar, blok Pause, atau baris Ringkasan Progres) — koin baru masuk saat diklik, slot lalu terisi kontrak baru. Angka di tab Kontrak
  dan titik koin di navigasi Achievement menunjukkan hadiah yang menunggu.
- **Riwayat Skor (Top 5)** dari Top Bar Hangar (skor, wave, sektor, pesawat, durasi, bos, tanggal) + penanda saat run masuk Top 5.
- Settings baru: **Intensitas Efek / Bloom** (Normal / Lembut / Mati, langsung diterapkan), Tampilkan Crosshair, Tactical Scan,
  reset data scan/codex saja. Batas keras buff permanen (Overclock Lv5, Hull +4, Cooling −50%, Magnet 3, Bounty 4, Wingman 3 drone
  total) — buff yang sudah maksimal berubah jadi `MAX → +40 KOIN` / `MAX → +1 HP`.
- **Audio prosedural** Web Audio: tembakan unik per pesawat, ledakan, denting koin berundak, pickup per kategori, skill, peringatan, ambien synth — dengan mute & volume slider.
- **Penyimpanan** `localStorage`: koin, pesawat, warna, high score, sektor terbaik, achievement, pengaturan (kualitas grafis, shake, auto-fire, sensitivitas, audio).

## Struktur

```
src/
  types.ts                 Definisi tipe bersama
  data/
    ships.ts              10 definisi pesawat (stat, senjata, skill, pasif, preset warna)
    buffs.ts              Buff & pickup (kategori, durasi, stack, bobot drop)
    achievements.ts        25 Achievement + fungsi pengecekan (skill / mekanik / armada / progresi) + progres bar tiap achievement
    obstacles.ts           Katalog rintangan (codex, tip Tactical Scan, statistik dasar)
    bosses.ts              4 varian bos + tangga 24 pertarungan (urutan tetap) + skala kesulitan per anak tangga (HP bola, kecepatan proyektil, timer overdrive, skor, koin, serangan)
    contracts.ts           Template & generator kontrak, nilai metrik per run, klaim manual (claimContract)
    codex.ts               Daftar kunci Codex + migrasi temuan untuk save lama
    sectors.ts             4 sektor (palet cahaya, nebula, warp)
  game/
    instance.ts           Singleton engine + store toast
    GameEngine.ts         Inti: renderer, composer/bloom, loop (realDelta vs timeScale), kamera chase, hangar, launch, HUD snapshot,
                          Tactical Scan (jendela intro + antrean scan, prioritas bos), rekor, finalizeRun() (satu sumber kebenaran akhir run, idempoten)
    Volley.ts              Layout satu tembakan (muzzle, offset, kecepatan) — sumber tunggal bagi fireProjectiles() dan reticle
    WeaponReticle.ts       Reticle senjata adaptif per pesawat: satu penanda per proyektil, proyeksi jalur tembak ke layar, status sejajar, penanda kena (canvas 2D overlay)
    Combat.ts              Tabrakan, near-miss, buff (batas keras + konversi MAX), skill aktif, kerusakan & penghancuran, penghitung run
    Boss.ts                AI 4 varian bos + tier MK, ENRAGE, OVERDRIVE (semua serangan bertelegraph)
    Spawner.ts             Wave director: kesulitan logaritmik, lantai timer (komet ≥3.5 s, gate ≥5.5 s…), batas jumlah, Event Gelombang,
                          tangga bos 24 pertarungan urut tetap (slot 4 sektor selalu ditunggu; sisanya ±25 s setelah bos sebelumnya),
                          gating intro + `holdNew`: rintangan belum ditemukan ditahan selama
                          jendela intro maupun saat bos bertarung / ±6 s sebelum bos muncul
    ShipFactory.ts         10 pesawat prosedural (lathe, extrude, cockpit kaca, thruster, animasi) + drone
    ObstacleFactory.ts     Pabrik & pool 13 jenis rintangan (tekstur PBR prosedural)
    ProjectileSystem.ts    Proyektil pemain & musuh (InstancedMesh)
    PickupSystem.ts        Koin (InstancedMesh) & pickup buff (pool)
    CodexGallery.ts        Galeri Katalog: model pratinjau + hologram (material pesawat terkunci), potret mini di latar belakang
                           (satu frame kecil tiap ~90 ms, konteks GL dilepas saat selesai), viewer turntable 3D untuk halaman detail
    ParticleSystem.ts      Partikel GPU (THREE.Points + shader, pooled)
    Environment.ts         Starfield, warp streaks, nebula, pencahayaan, transisi sektor, platform hangar
    Fx.ts                  Shockwave, beam, warning line, lightning, dome, vortex, afterimage
    AudioEngine.ts         Sintesis SFX & ambien (Web Audio API)
    TextureGenerator.ts    Tekstur kanvas prosedural (batu, magma, logam, nebula, hex, koin, sprite)
    Input.ts, constants.ts
    Save.ts                Profil pemain (localStorage) + **migrasi save lama**: field baru diberi default aman, koin/pesawat/warna/rekor
                           tidak pernah dihapus (save lama tanpa `bossTierKills` dianggap telah mengalahkan MK-I tiap variannya);
                           rekor tier per bos (`bossTierKills`) ditulis saat run selesai; temuan Codex untuk pemain lama
                           diisi berdasarkan sektor terbaik; `stats.runRecords`
                           (rekor terbaik dalam satu run per metrik, bar `Rekor` achievement per-run) ditulis saat run selesai
  ui/                      Komponen React sesuai DESIGN.md: primitives.tsx (tombol chamfer CTA, tab, segmented, toggle, modal), icons.tsx
                           (ikon buff/achievement + glyph bentuk kategori), Hangar.tsx, Hud.tsx (HUD + scan callout + kontrol sentuh),
                           Screens.tsx (Pause, konfirmasi, Revive, Debrief), Menus.tsx (Settings, Achievement, Katalog +
                           Inspektor 3D dengan tier terkunci per MK, Top 5), Contracts.tsx, Schematics.tsx (gambar skema 2D persegi: 10 senjata + 10 skill + 10 pasif,
                           dipakai tab SPEK & modul skill HUD), CodexModel.tsx, CodexThumb.tsx
  App.tsx, main.tsx, index.css
DESIGN.md                  Sumber aturan desain (token warna, tipografi, bentuk, motion, larangan anti-slop)
```

## Catatan Teknis

- Three.js r188: `PCFSoftShadowMap` sudah dihapus di versi ini — engine memakai `PCFShadowMap` + `shadow.radius` untuk tepi bayangan lembut.
- Tipografi (DESIGN.md): Barlow Condensed (display/CTA) · IBM Plex Sans (UI) · IBM Plex Mono (semua angka, `tabular-nums`). Font Google dimuat **non-blocking**; bila jaringan tidak tersedia, fallback font sistem dipakai tanpa menghambat render.
- Pixel ratio dibatasi `Math.min(devicePixelRatio, 2)` (rendah: 1, sedang: 1,5). Kualitas "Rendah" menonaktifkan bloom & shadow untuk perangkat lemah.
- Gambar mini Katalog dirender dari model sungguhan dengan renderer WebGL kecil sementara (alpha, 192 px, WebP) lalu disimpan sebagai data URL;
  konteks GL-nya dilepas begitu antrean kosong. Bila WebGL tidak tersedia, UI mundur ke ikon/gambar statis tanpa error.
- Semua geometri/material/tekstur di-`dispose()` saat teardown; rintangan, proyektil, koin, pickup, partikel & FX memakai object pooling
  (partikel mendaur ulang yang tertua saat pool penuh; garis peringatan dibatasi 6, ring 10).
- Timer UI (kadensi HUD, jendela intro Tactical Scan, durasi slow-mo, hitstop) memakai **realDelta** (waktu nyata), terpisah dari `timeScale` gameplay.
- Proyeksi layar (`project()`, kotak lock scan, reticle senjata) memakai matriks kamera frame yang sedang dirender (`syncCameraMatrix()`
  dipanggil sebelum proyeksi — renderer sendiri baru memutakhirkannya di `render()`), dan kotak lock dipindah dengan `flushSync` agar
  tidak tertinggal satu frame dari kanvas WebGL. HUD juga dipancarkan begitu animasi luncur dimulai, sehingga hull yang tampil
  selalu milik pesawat yang baru dipilih (bukan snapshot run sebelumnya).
- Key `localStorage` tetap `nova_vanguard_save_v1`; loader menggabungkan payload lama field-per-field.
