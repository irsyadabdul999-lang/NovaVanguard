# NOVA VANGUARD — Design System
## "Tactical Aerospace Telemetry"

Sumber aturan desain tunggal untuk seluruh antarmuka NOVA VANGUARD. Setiap nilai di bawah
diterjemahkan 1:1 ke CSS custom properties di `src/index.css` (`:root` + blok `@theme` Tailwind).
**Tidak ada nilai hex lepas di komponen** — komponen hanya memakai token (`bg-surface`,
`text-fg-2`, `border-hairline`, `text-coin`, …).

Karakter: instrumen kokpit/hangar aerospace — **matte & presisi**, tenang, lega, kontras jelas.
Satu titik keberanian visual (chamfer CTA), sisanya polos, datar, dan lapang.

---

## 1. Prinsip

1. **Tenang sebelum dekoratif.** Ruang kosong dan garis `1px` memisahkan konten, bukan kotak.
2. **Satu aksen.** Ice-cyan desaturasi untuk fokus/tab/CTA. Warna semantik dipakai hanya untuk
   makna (koin, status, bahaya, kategori buff), tidak pernah sebagai dekorasi.
3. **Angka adalah telemetri.** Semua angka `IBM Plex Mono` + `tabular-nums` agar tidak bergoyang.
4. **Hierarki lewat skala, bukan kotak.** Skor hero jauh lebih besar dari meta; judul kapal
   kontras dari tagline. Tidak menumpuk kotak ber-border.
5. **Ketenangan layar aksi.** HUD gameplay ~80% bebas; maksimal ±3 titik fokus kognitif.
6. **Case disiplin.** Hanya *label instrumen* pendek (≤ 3 kata: `ARMADA`, `HULL`, `WAVE`, nama tab,
   label CTA, badge status) yang ditulis HURUF BESAR ber-*tracking*. Nama (kapal, buff, achievement)
   Title case. Semua deskripsi/hint/toast Sentence case — **jangan semua teks ALL CAPS**.
7. **Ramah buta warna.** Kategori buff dibedakan dengan **bentuk + ikon + warna**, bukan warna saja.

---

## 2. Token

### A. Palet warna (matte, terkalibrasi — bukan `#000` / `#fff` murni)

| Token | Nilai | Dipakai untuk |
| --- | --- | --- |
| `--bg-canvas` | `#0A1019` | Latar utama viewport (boot, backdrop) |
| `--bg-surface` | `#0F1622` | Panel matte utama: header, sidebar Armada, panel kanan, modal |
| `--bg-surface-alpha` | `rgba(15, 22, 34, 0.88)` | Panel HUD / callout ringan di atas canvas 3D (tanpa blur) |
| `--bg-elevated` | `#16202F` | Baris aktif/hover, segmented aktif, input field, tombol outline hover |
| `--bg-backdrop` | `rgba(8, 13, 21, 0.84)` | Dim overlay di belakang modal (tanpa blur) |
| `--border-hairline` | `rgba(148, 169, 194, 0.16)` | Garis pemisah `1px` utama |
| `--border-strong` | `rgba(148, 169, 194, 0.30)` | Border tombol outlined, focus ring, thumb scrollbar |
| `--text-primary` | `#E6EDF5` | Teks utama (off-white) |
| `--text-secondary` | `#9AA8B8` | Label sekunder, deskripsi singkat |
| `--text-muted` | `#7C8C9F` | Caption, hint, tab non-aktif |
| `--accent-primary` | `#73B3CE` | Tab aktif, CTA utama, highlight fokus (ice-cyan desaturasi) |
| `--accent-primary-hover` | `#88C2DA` | Hover CTA |
| `--accent-on-primary` | `#0B131D` | Teks gelap di atas tombol ice-cyan |
| `--sem-coin` | `#E0A93E` | **Khusus**: ikon/angka koin, badge `REKOR BARU`, highlight skor pecah rekor |
| `--sem-permanent` | `#3BB28F` | Centang kapal yang sudah dibuka + label `DIPILIH` di Hangar, bar Hull, kategori Permanen, progres unlock siap |
| `--sem-temp` | `#73B3CE` | Kategori buff Sementara |
| `--sem-situational` | `#9B82CF` | Kategori buff Situasional |
| `--sem-danger` | `#D95864` | Musuh/ancaman, HP rendah, tombol destruktif |

Pemakaian semantik yang **tidak boleh**: warna aksen/semantik sebagai gradient heading, latar panel
bergradien, `box-shadow`/`text-shadow` berwarna (neon), atau border sisi tebal berwarna.

### B. Tipografi

| Peran | Font | Weight | Catatan |
| --- | --- | --- | --- |
| Display — judul kapal, header, label instrumen, CTA | **Barlow Condensed** | `600`, `700` | Huruf besar + tracking `0.08–0.18em` hanya untuk label pendek |
| UI — body, label, nama, tombol sekunder | **IBM Plex Sans** | `400`, `500`, `600` | Title/Sentence case |
| Angka — skor, koin, harga, wave, timer, stat, rank, hex | **IBM Plex Mono** | `400`, `500` | Wajib `font-variant-numeric: tabular-nums` |

Import Google Fonts non-blocking dengan fallback sistem bersih (`Arial Narrow` untuk display,
system-ui untuk UI, ui-monospace untuk angka). Skala ukuran (desktop):

- Skor hero debrief `56–72px` · judul kapal `34px` · skor HUD `34px` · judul modal `16–28px`
- Label instrumen `12px` (tracking `0.18em`) · body `14px` · deskripsi `13px` · caption `12px` · hint `11px`

### C. Bentuk, elemen signature, dan motion

- **Radius tajam:** `2px` (chip, tombol, input, badge, tab) dan `4px` (panel, modal). Tidak ada
  kartu membulat `12–24px`.
- **Signature (dipakai sekali):** chamfer sudut `45°` via `clip-path: polygon(...)` **hanya** pada
  tombol CTA utama (`MULAI MISI`, `BELI`, `MAIN LAGI`, `LANJUTKAN`, `REVIVE`, `Akhiri & Simpan`)
  dan tombol **`KLAIM +N`** (varian outline amber ber-chamfer — satu-satunya jalan hadiah kontrak /
  achievement masuk ke saldo, jadi ia harus menonjol dari baris di sekitarnya). Elemen lain polos dan datar.
- **Dekorasi mikro:** *corner calibration ticks* `1px` (ice-cyan sangat redup) **hanya** pada bingkai
  viewport model 3D (Hangar & Inspektor 3D) dan pada sudut kotak kunci Tactical Scan.
- **Motion:** `150–220ms`, kurva `cubic-bezier(0.16, 1, 0.3, 1)`, **hanya** `transform` & `opacity`.
  Tanpa bounce/elastic/scale-pop. Wajib menghormati `prefers-reduced-motion: reduce`.

### D. Ikon & angka

- Ikon: `lucide-react`, stroke `1.5–2`, ukuran `12–20px`, warna mengikuti teks.
- Koin: lingkaran amber solid dengan cincin dalam gelap (tanpa glow). Rekor: piala amber + angka mono.
- Angka format `id-ID` (`49.820`), waktu `m:ss` (`4:12`), persentase progress **selalu di-clamp 0–100**.

---

## 3. Larangan keras (Anti-Slop Audit Checklist)

Hasil akhir **tidak boleh** mengandung satu pun pola berikut:

- ❌ *Glassmorphism*: panel `backdrop-blur`, transparansi mengambang, gradien kaca.
- ❌ *Neon glow*: `box-shadow` / `text-shadow` / `drop-shadow` berwarna pada panel, kartu, tombol, teks UI.
- ❌ *Gradient text* (`background-clip: text`) atau latar panel bergradien.
- ❌ *Nested cards*: kotak ber-border di dalam kotak ber-border di dalam panel. Pisahkan konten
  dengan **ruang kosong + garis `1px` hairline**.
- ❌ *Side-stripe* `border-left/right` tebal berwarna (`>2px`). Baris aktif = fill `--bg-elevated`
  + teks tegas + indikator tipis `1–2px`.
- ❌ *Eyebrow label* klise (`// SYSTEM READY`, `TARGET LOCK · DATA SCAN`), duplikasi header
  (`MISI DIJEDA` + `PAUSE`), paragraf penjelas panjang di layar aksi cepat.
- ❌ Warna saja untuk kategori buff — wajib bentuk geometris + ikon + warna.
- ❌ Nilai hex/rgb baru di komponen (semua lewat token). ❌ `#000`/`#fff` murni.

---

## 4. Pola komponen

| Komponen | Aturan |
| --- | --- |
| **Header layar** | 1 baris `56px`, `bg-surface`, `border-b hairline`. Kiri: emblem + `NOVA VANGUARD` + subtitle tipis. Kanan: koin, rekor, lalu navigasi rapi (ikon + label Title case). |
| **Panel** | `bg-surface` + `border hairline` + radius `4px`. Di dalamnya hanya hairline, tanpa kotak. |
| **Baris daftar** | Dipisah `border-b hairline`; aktif = `bg-elevated`. Tinggi `44–48px` (sentuh ≥ `44px`). |
| **Tab** | Teks + underline `2px` ice-cyan untuk aktif; non-aktif `--text-muted`. |
| **Segmented** | Wadah `border hairline`, segmen aktif `bg-elevated` + ring `1px --border-strong`. |
| **Toggle / Slider** | Datar: track `3px`, kotak knob `2px` radius; tanpa glow. |
| **Tombol** | `cta` (chamfer ice-cyan, teks gelap) · `outline` (hairline kuat, hover `bg-elevated`) · `quiet` (teks) · `danger` (outline coral). Fokus: ring `1px --border-strong`. |
| **Keycap** | Kotak datar `2px` radius, `border-strong`, `bg-elevated`, mono `11px`. Pengecualian HUD: keycap `E` modul skill memakai glyph display bold `17px` `--text-primary` (warna judul `DIJEDA`) — mono kecil terbaca samar di atas kotak gelap. |
| **Progress bar** | Track `4px` `--text-muted/25`, fill warna semantik, lebar selalu ≤ `100%`. |
| **Foto tile (Armada, Katalog, kartu Scan)** | Snapshot model 3D sungguhan (`CodexGallery`) di tile `bg-canvas/70` + `border hairline`, radius `2px`; belum siap → kode singkat mono sebagai pengganti. Belum dimiliki / belum ditemukan = hologram sian. |
| **Skema 2D (tab SPEK, modul skill HUD)** | Gambar prosedural **persegi** `Schematics.tsx` (kanvas 1 unit = 1/52 sisi): tile `bg-surface` + dot-grid redup, garis `1–1.5px` satu aksen per elemen, label mono ≤ `7px` hanya sebagai detail. Bukan ikon, bukan emoji. Tab SPEK: persegi `72px` di kiri, label + deskripsi di kolom sampingnya (teks turun ke bawah di samping gambar, tidak pernah di bawahnya). Di HUD gambar skill yang sama dipotong lingkaran (lingkaran dalam persegi), **keycap `E` selalu di tengah** di atas bantalan `bg-canvas/75`; isi utama gambar skill diletakkan di cincin 12–25 unit agar tidak tertutup bantalan. |
| **Hadiah menunggu** | Baris terbuka-belum-diklaim menampilkan `KLAIM +N`; setelah diklaim → label `DIKLAIM` (emerald) + nominal redup. Titik koin `6px` di navigasi Achievement & angka amber di tab Kontrak bila ada yang menunggu. |
| **Stat bar** | 10 segmen tipis `7px` (isi `--accent-primary`, kosong `--text-muted/25`) + `X / 10` mono. |
| **Buff tile (HUD)** | Permanen = **persegi** emerald + badge `×3` · Sementara = **lingkaran** ice-cyan + arc timer + `5s` · Situasional = **belah ketupat** violet. |
| **Modal** | Backdrop `--bg-backdrop` tanpa blur; panel matte; masuk `opacity + translateY(8px)` 200ms. Escape menutup. |
| **Toast / banner** | Strip matte tipis + hairline `1px` + titik aksen kecil `6px`; tidak menghalangi tengah layar. |

---

## 5. Ringkasan per layar

- **Hangar 3D** — Top bar tipis · Armada ramping (`X / 10`, baris hairline dengan foto kapal 40px — berwarna / hologram:
  centang emerald = sudah dibeli, gembok + harga = terkunci; baris yang sedang dipilih menampilkan centang + label `DIPILIH`)
  · viewport tengah ≥ 55% (cincin kalibrasi gelap, corner ticks redup, hint kecil) · panel kanan
  3 tab tanpa scroll (`SPEK` | `CAT` | `KONTRAK`) + footer CTA pinned. Tab SPEK: tiap baris = **gambar skema persegi 72px di kiri,
  label + deskripsi di kolom sampingnya** — teks selalu sejajar dengan gambar dan turun ke bawah di sampingnya, tidak pernah
  melanjutkan baris di bawah gambar. Kapal terkunci: `Cat` menampilkan
  blok status tenang, bukan picker mati. Koin cukup → `BELI · [harga]`; kurang → `Kurang N koin` + tombol disabled.
- **Gameplay HUD** — Kiri-atas: `HULL` + segmen (emerald → amber → coral), strip shield tanpa teks,
  tombol ikon Pause/Mute. Tengah-atas: skor besar (amber saat melewati rekor), badge hanya `HAMPIR REKOR`
  / `REKOR BARU`, meta `×4 · W4 · NEBULA · 4:12`, bar bos + timer `OVERDRIVE`, banner event.
  Kanan-atas: koin run. Kiri-bawah: radial skill + keycap `E` + `SHIFT` dash. Kanan-bawah: strip ikon buff.
- **Tactical Scan** — corner bracket `1px` ice-cyan pada rintangan, garis putus-putus `1px` ke kartu matte
  yang di-clamp di tepi layar terlapang. Isi: judul, 1 kalimat, `LEWATI`.
- **Pause** — backdrop tenang, satu judul `DIJEDA`, strip 3 metrik, 4 aksi (Lanjutkan = chamfer),
  kontrak di blok samping (lebar) / lipatan (sempit), hint kaki.
- **Konfirmasi keluar** — judul pertanyaan, 1 baris metrik `662 koin · Skor 41.529 · Disimpan otomatis`,
  catatan `Tanpa penawaran Revive.`, `Batal` + `Akhiri & Simpan` (chamfer outline amber).
- **Revive** — `Lanjutkan misi?`, `250 koin · Pulih 50% HP + shockwave`, bar countdown tipis, `REVIVE` + `AKHIRI MISI`.
- **Ringkasan Progres** — 1 panel: header 1 baris → skor hero amber → baris koin + breakdown → strip 6 metrik
  (hairline vertikal) → baris unlock kapal berikutnya (bar ter-clamp `Math.min(100, …)`, teks
  `Siap dibuka · saldo / harga`) → achievement/kontrak baru (bila ada) → footer `MAIN LAGI`, `KE HANGAR`, `Salin`.
- **Katalog** — modal terpadu 3 tab (`BUFF` | `RINTANGAN` | `KONTROL`) + Inspektor 3D (`Drag: Putar · Scroll: Zoom`),
  2 kolom `56 / 44` dengan garis vertikal `1px`, 4 baris key-value, strip thumbnail.
  Bos: segmen MK-I–MK-VI; tier yang belum dikalahkan memakai gembok (`Lock 11px`, teks redup) dan halamannya hologram +
  `Data tier ini masih terkunci` + satu kalimat cara membuka — komposisi yang sama dengan bos yang belum pernah dikalahkan.
- **Achievement** — daftar baris hairline: ikon status, judul + syarat, reward amber / tombol `KLAIM +N`, centang
  emerald, lalu **setiap baris** ditutup bar progres selebar baris penuh sampai pojok kanan + `kini / target · cakupan`
  (komposisi sama dengan tab Kontrak: bar fleksibel, angka di kanan). Cakupan: `Akumulasi` (menumpuk antar-run),
  `Rekor` (nilai terbaik dalam satu run — `stats.runRecords` — atau tertinggi yang pernah dicapai), `Saat ini` (kondisi
  save). Titik awal bukan progres: combo mulai dari ×1 dan sektor dari S1, jadi `×1 / ×10` dan `S1 / S4` tampil dengan bar
  kosong; pesawat yang sudah dimiliki dihitung (`1 / 10 · Saat ini`). Terbuka → bar penuh emerald seperti kontrak yang
  targetnya tercapai. Filter `Semua · Terbuka · Terkunci` + chip **kategori tema** (Skill · Mekanik · Armada · Progresi).
  Chip "Progresi" = tema perjalanan (kontak pertama, wave, bos, sektor, MK, Codex), bukan "punya bar" — Kolektor ada di Armada.
- **Entry Gate** — Panel matte terpusat di atas canvas 3D Hangar: emblem + `NOVA VANGUARD` (`Barlow Condensed 700`), tombol CTA chamfer ice-cyan `MASUK DENGAN GOOGLE`, tombol outlined `MAIN SEBAGAI GUEST`, serta deskripsi singkat status akun. Menampilkan banner coral saat gagal dan menangani penutupan popup tanpa error.
- **Callsign Setup** — Modal dua mode (`new-google` dan `upgrade-guest`) dengan input monospace `3–16` karakter (`[a-zA-Z0-9_]`, tanpa awalan `guest_`), pengecekan ketersediaan debounce `400ms`, indikator centang emerald / error coral, pemilih 6 avatar pilot, dan peringatan pembatalan (nol record tersimpan saat dibatalkan).
- **Leaderboard Global** — Menggantikan Riwayat Top 5: header `LEADERBOARD GLOBAL — TOP 10 PILOT`, tabel hairline (`# | Pilot | Pesawat | Sektor/Wave | Waktu | Skor`), warna peringkat `#1` gold (`#f59e0b`), `#2` silver (`#94a3b8`), `#3` bronze (`#d97706`), highlight baris `(KAMU)`, badge `GUEST`, baris peringkat global via `getCountFromServer` bila di luar Top 10, tombol muat ulang, dan klik baris untuk membuka Profil Publik.
- **Profile Modal** — Dua mode (`public` | `private`): kolom kiri (avatar `96px`, callsign, badge `GOOGLE`/`GUEST`, peringkat global, bulan bergabung), kolom kanan (`Statistik Tempur`, `Pesawat Andalan` dengan swatch warna kustom, `Progres Koleksi` 3 bar: Armada `X/10`, Codex `X/16`, Achievement `X/25`). Mode `private` menambahkan pemilih 6 avatar dan seksi `STATUS AKUN` (Guest: tombol `Hubungkan Akun Google`; Google: email ter-mask + ganti callsign + `Keluar`).
- **Pilot Avatar** — 6 ikon helm/insignia SVG prosedural (`alpha`, `bravo`, `charlie`, `delta`, `echo`, `foxtrot`) dalam palet slate (`#7C8C9F`) + aksen ice-cyan (`#73B3CE`) pada ukuran `24px` (Profile Pill & Leaderboard), `48px` (picker), dan `96px` (Profile Modal).
- **Pengaturan** — 4 seksi (`Audio`, `Visual & Efek`, `Gameplay & Kontrol`, `Data Save`). Dua aksi
  destruktif pada baris terpisah, tombol outlined amber / coral, konfirmasi ganda. Preferensi audio, grafis, dan kontrol tetap tersimpan lokal (`nova_vanguard_preferences`), sementara progres akun dikelola di Firestore.

Responsif: `< 1024px` Hangar memakai viewport 3D atas (±45–50%) + *bottom sheet* ber-tab; HUD sentuh
menyesuaikan tepi aman (joystick kiri, `SKILL`/`DASH` kanan, strip buff di atasnya); modal menjadi
sheet penuh tanpa overflow horizontal.
