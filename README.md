# ECOBINSMART — Smart Classroom Waste Management

ECOBINSMART menggunakan ESP32-C3/HC-SR04 untuk pengukuran sensor. Smart Trash Monitor membaca telemetry live dari Firebase Realtime Database, sedangkan Supabase (Auth, Postgres, Storage, Realtime) mendukung akun dan workflow E-Piket. Dashboard lokal ESP32 tetap tersedia saat internet tidak ada.

## Jalankan

- **Perangkat lokal:** sambungkan ke Wi-Fi `ECOBINSMART`, lalu buka
  `http://192.168.4.1`.
- **Demo lokal:** jalankan `Mulai Demo.bat`; buka
  `http://127.0.0.1:8765/data/index.html?mode=demo`. Data contoh diberi label
  **DEMO** dan tidak pernah dianggap sebagai bacaan sensor asli.
- **Monitor publik:** deploy bundle `public-site/` melalui
  `tools/build-public-site.ps1`. Halaman memakai Supabase telemetry live tanpa
  autentikasi untuk data sensor non-pribadi; E-Piket memerlukan akun Supabase.
- **E-Piket:** siswa masuk menggunakan NIS dan password akun yang disiapkan admin. Role siswa/PJ/admin/juri dicek oleh PostgreSQL RLS/RPC, bukan hanya oleh UI.
- **Akun siswa V2:** lihat `database/README.md`. Roster asli `database/siswa.json` bersifat privat dan tidak boleh di-commit atau di-deploy.

## Setup Supabase dan deployment

1. Ikuti langkah Supabase, migrations berurutan, pembuatan akun admin/PJ/juri,
   dan konfigurasi token ESP32 di [DATABASE.md](./documentation/DATABASE.md).
2. Salin `data/supabase-config.example.js` menjadi
   `data/supabase-config.js`, lalu isi URL dan anon key saja.
3. Install dependensi animasi lokal lalu generate bundle publik:

   ```powershell
   npm.cmd install
   node .\tools\build-public-site.mjs
   ```

4. Untuk Vercel, import repository dengan root directory project, framework
   **Other**, dan tambahkan environment variables `SUPABASE_URL` serta
   `SUPABASE_ANON_KEY` untuk Preview dan Production. `vercel.json` menjalankan
   builder Node tanpa framework tambahan; deploy output berasal dari
   `public-site/`. Jangan set service-role key, password, atau token device.
5. Firebase Realtime Database digunakan oleh `data/firebase.js` untuk pembacaan sensor. Endpoint Firebase bersifat read-only dari website; jangan memasukkan credential rahasia atau membuka izin tulis publik.
6. Untuk test browser, gunakan HTTPS atau `localhost` agar kamera dapat dipakai.

Jika project Supabase belum dikonfigurasi, sinkronkan source bundle tanpa
menyalin file config placeholder menggunakan
`node .\tools\build-public-site.mjs --allow-unconfigured`. Bundle hasilnya belum dapat
membaca telemetry; setelah mengisi config publik, jalankan builder normal lagi
agar file config dimuat di bundle.

Pengujian manual normal dan serangan tersedia di
[EPIKET_SETUP.md](./documentation/EPIKET_SETUP.md).

## Struktur

- `data/`: aplikasi browser, auth Supabase, telemetry live, QR/piket, UI.
- `assets/vendor/`: SDK, GSAP, Motion, Lenis, dan library QR yang dibundel
  lokal beserta lisensinya; tidak ada dependensi CDN saat runtime.
- `supabase/migrations/`: SQL lengkap schema, RLS, RPC, Storage, audit, dan
  telemetry untuk dijalankan di SQL Editor.
- `firmware/ECOBINSMART_ESP32.ino`: access point/API lokal, HC-SR04, buzzer,
  dan publisher telemetry HTTPS ke Supabase.
- `documentation/`: skema/setup, uji manual, wiring, dan kontrak API.

## Keamanan

- Frontend menggunakan anon key + RLS. `service_role` tidak boleh ditempatkan
  pada browser, firmware, atau repository.
- `data/supabase-config.js`, `.env`, dan `firmware/secrets.h` diabaikan Git;
  contoh konfigurasi yang aman tersedia di file `*.example.*`.
- Bucket foto E-Piket private. QR divalidasi dan dikonsumsi server dalam satu
  transaksi; checklist, foto, jadwal, role, dan duplikasi juga divalidasi server.
- Telemetry publik hanya memuat pengukuran sensor; RPC tulis memerlukan token
  device terpisah yang disimpan sebagai hash di database.
- ESP32 memakai verifikasi TLS. Isi root CA Supabase di `secrets.h`; firmware
  tidak publish jika sertifikat/time sync belum tersedia.

## Batasan

- Persentase adalah estimasi ketinggian dari HC-SR04, bukan berat/volume.
- Data sensor publik tersedia saat perangkat online; tanpa telemetry baru,
  situs menampilkan offline dan tidak menggunakan angka contoh.
- AP lokal ESP32 lama tetap untuk demonstrasi jaringan kelas. Jangan gunakan AP
  terbuka tersebut untuk informasi sensitif atau kendali perangkat melalui
  jaringan tak tepercaya.

## ECOBINSMART V2

- Panduan kelanjutan lintas AI/model: [docs/AI_HANDOFF_ECOBINSMART_V2.md](./docs/AI_HANDOFF_ECOBINSMART_V2.md).
- Prompt siap pakai untuk sesi AI berikutnya: [docs/PROMPT_LANJUTAN_ECOBINSMART_V2.md](./docs/PROMPT_LANJUTAN_ECOBINSMART_V2.md).
- Setup akun NIS dan provisioning privat: [database/README.md](./database/README.md).
