# Deploy ECOBINSMART public site

Bundle statis untuk publik ada di `public-site/`. Bundle menampilkan sensor
Supabase terbaru tanpa login, tetapi E-Piket tetap memerlukan akun role dan RLS.

## Build bundle

1. Selesaikan Supabase sesuai [DATABASE.md](./DATABASE.md).
2. Salin file config contoh dan isi URL + anon key publik:

   ```powershell
   Copy-Item .\data\supabase-config.example.js .\data\supabase-config.js
   ```

3. Jalankan:

   ```powershell
   .\tools\build-public-site.ps1
   ```

   Script hanya menyalin file aplikasi yang dibutuhkan ke `public-site/` dan
   menolak config placeholder atau `service_role`.

4. Periksa file hasil build. `public-site/data/supabase-config.js` diabaikan
   Git; sediakan saat deploy. Untuk GitHub Pages statis, file ini boleh
   dimasukkan hanya karena memuat URL dan anon key publik, bukan secret:

   ```powershell
   git add -f data/supabase-config.js
   ```

   Jalankan perintah itu dari repository deploy `public-site/` setelah build,
   bukan dari root proyek. Jangan pernah force-add `firmware/secrets.h`,
   `.env`, device token, atau `service_role`.

## GitHub Pages

1. Buat repository deploy terpisah untuk isi `public-site/`; hindari menerbitkan
   seluruh repository sumber yang berisi roster dan SQL.
2. Dari `public-site/`, commit bundle hasil build setelah memeriksa status dan
   isi konfigurasi. Aktifkan **Settings → Pages → Deploy from a branch** pada
   branch `main`, folder `/(root)`.
3. Tambahkan URL HTTPS final ke **Supabase Authentication → URL Configuration**
   (Site URL dan redirect allowlist).
4. Buka URL HTTPS. Monitor harus menunjukkan offline sampai ESP32 mengirim
   telemetri segar; setelah konek, UI memperbarui melalui Realtime dan polling
   fallback.

## Aman sebelum publish

- `service_role` key tidak pernah digunakan browser/firmware. Config browser
  hanya menggunakan anon key dan seluruh tabel privat dilindungi RLS.
- Device token hanya ada di ESP32 `secrets.h`; database menyimpan hash.
- Bucket bukti tidak publik. Foto hanya diakses melalui URL bertanda tangan
  setelah pemeriksaan RLS.
- Jangan menaruh identitas siswa atau token dalam nama URL/parameter.
- Kamera/QR memerlukan HTTPS. Jangan mengaktifkan HTTP publik untuk E-Piket.

Ikuti [EPIKET_SETUP.md](./EPIKET_SETUP.md) untuk uji normal dan upaya serangan
sebelum mengundang pengguna.
