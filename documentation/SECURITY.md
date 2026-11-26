# Keamanan ECOBINSMART

## Supabase

- `profiles.role` dan `profiles.status` menjadi sumber otorisasi server-side.
  Migration menerapkan RLS pada tabel aplikasi, RPC memeriksa role/status,
  dan Storage bucket tetap private.
- Frontend menggunakan Supabase anon key, yang memang public. Jangan pernah
  memakai `service_role` di browser atau firmware.
- Role `juri` hanya mempunyai policy/grant baca untuk dataset yang diperlukan.
  Audit log hanya dapat dibaca admin/juri; penulisan dilakukan oleh trigger/RPC.
- E-Piket: token QR 256-bit disimpan dalam bentuk hash dan berlaku 40 detik.
  Submit mengunci token dan memvalidasi checklist, foto, jadwal, role, serta
  duplikasi dalam transaksi Postgres.
- Signed URL foto hanya dibuat setelah Storage RLS mengizinkan pembaca dan
  berumur lima menit. Jangan mengubah bucket menjadi public.

## Telemetry perangkat

- Baris sensor publik hanya berisi jarak, persentase, indikator penuh,
  uptime, RSSI, dan waktu server; tidak menyimpan data pengguna.
- ESP32 memakai anon key bersama token device acak yang terpisah. Database
  hanya menyimpan hash token; RPC hanya mengizinkan telemetry valid dan
  membatasi laju. Batasi/rotasi token device jika firmware hilang.
- TLS harus memvalidasi root CA. Firmware menolak publish ketika root CA atau
  waktu NTP belum siap; jangan memakai `setInsecure()`.
- `firmware/secrets.h`, `data/supabase-config.js`, `.env`, dan konfigurasi
  hosting lokal diabaikan Git. File contoh tidak berisi kredensial aktif.

## Perangkat lokal

Access point `ECOBINSMART` dan endpoint REST firmware lama tidak memakai
autentikasi. Gunakan hanya untuk demonstrasi di jaringan lokal tepercaya;
jangan buka port ke internet atau menyimpan data sensitif di ESP32. Pengamanan
E-Piket RLS tidak mengotorisasi endpoint AP lokal tersebut.

## Waktu

Keputusan QR, tanggal piket, submit, audit, dan telemetry memakai waktu server
PostgreSQL. Jam browser hanya dipakai untuk tampilan countdown; countdown tidak
menjadi dasar keputusan server.
