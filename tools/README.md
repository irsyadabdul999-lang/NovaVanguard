# Alat verifikasi (opsional — tidak dibutuhkan untuk bermain)

| Skrip | Kegunaan | Menjalankan |
| --- | --- | --- |
| `sim-spawner.ts` | Simulasi headless jadwal bos (tanpa WebGL): 24 pertarungan selalu datang dalam urutan tetap (Bos 1 MK-I → Bos 2 MK-I → Bos 3 MK-I → Bos 4 MK-I → Bos 1 MK-II → … → Bos 4 MK-VI, lalu Bos 4 MK-VI lagi) untuk pertarungan cepat/lambat/acak, dan tidak ada rintangan jenis baru yang diperkenalkan saat bos bertarung / ±6 s sebelum bos muncul. | `npx esbuild tools/sim-spawner.ts --bundle --platform=node --format=esm --outfile=/tmp/sim.mjs && node /tmp/sim.mjs` |
| `check-ladder.ts` | Tabel kesulitan 24 anak tangga di atas kertas: urutannya, lalu HP, kecepatan proyektil, timer overdrive, pool serangan, skor & koin harus bergerak searah di setiap anak tangga. | `npx esbuild tools/check-ladder.ts --bundle --platform=node --format=esm --outfile=/tmp/ladder.mjs && node /tmp/ladder.mjs` |
| `check-orb-reach.ts` | Pemeriksaan analitik: untuk 4 bos × 6 tier × 4 bentuk layar, setiap bola titik lemah berada di dalam jangkauan tembakan lurus sepanjang satu siklus ayunan penuh. | `npx esbuild tools/check-orb-reach.ts --bundle --platform=node --format=esm --outfile=/tmp/reach.mjs && node /tmp/reach.mjs` |
| `verify-v2-ui.mjs` | Membuka build di Chromium headless: halaman tier bos di Katalog (terbuka vs bergembok). | `python3 -m http.server 8766` dari root proyek, lalu `node tools/verify-v2-ui.mjs` (butuh paket `playwright` + Chromium) |
| `verify-v2-bosses.mjs [lebar tinggi] [tier]` | Memanggil setiap bos di tier tertentu dari jalur spawn game, memotret dari kamera pemain, mengukur jangkauan setiap bola. | `node tools/verify-v2-bosses.mjs 1440 900 1,4,6` |
| `verify-v2-ladder.mjs` | Uji end-to-end di engine sungguhan: urutan call-out Tactical Scan di awal run, lalu seluruh tangga 24 pertarungan sampai Bos 4 MK-VI (dan repeating-nya), profil yang tersimpan, dan halaman Katalog yang terbuka. | `node tools/verify-v2-ladder.mjs` |
| `verify-skills.mjs` | Audit skill ke-10 pesawat di engine sungguhan: saat diam 8 detik tanpa input tidak ada skill yang menyala sendiri (tanpa ledakan, hitstop, atau teks skill), satu pemanggilan `triggerSkill()` = satu aktivasi dan cooldown langsung memblokir, dan medan Absolute Zero Frostbite meledak menjadi tepat satu Frost Nova saat berakhir. | `python3 -m http.server 8766` dari root proyek, lalu `node tools/verify-skills.mjs` (alamat build bisa diganti lewat `BASE=`) |

Tangkapan layar ditulis ke `/tmp/render`. Renderer headless berjalan beberapa frame per detik, jadi uji browser memakan waktu beberapa menit.
