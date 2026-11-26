# Supabase: database, E-Piket, dan dukungan telemetry

> Catatan V2: frontend Smart Trash Monitor saat ini membaca sensor live dari Firebase Realtime Database melalui `data/firebase.js`. Tabel `public.sensor_readings` dan RPC publisher pada migration lama adalah dukungan/arsitektur Supabase yang terpisah; jangan mengubah firmware atau memindahkan sumber sensor ke Supabase tanpa keputusan eksplisit.

Untuk instalasi satu kali melalui SQL Editor, jalankan seluruh
`documentation/supabase_setup.sql`. File tersebut menggabungkan migration
berurutan di bawah dan mengganti policy yang dikenal sebelum membuat ulang
definisinya; aman dijalankan kembali tanpa menghapus data aplikasi. Untuk
workflow migration, jalankan file secara berurutan seperti biasa.

## Migrations

Jalankan berurutan pada project Supabase yang benar, melalui SQL Editor atau
`supabase db push`:

1. `supabase/migrations/202611240001_v4_foundation.sql`
2. `supabase/migrations/202611240002_core_piket.sql`
3. `supabase/migrations/202611240003_piket_workflows.sql`
4. `supabase/migrations/202611240004_add_juri_role.sql`
5. `supabase/migrations/202611240005_epiket_security_and_sensor.sql`

Jalankan migration 004 sebagai langkah terpisah dan tunggu sukses sebelum
menjalankan 005. Migration tersebut menambahkan role enum `juri`.
Migration menyiapkan tabel, indeks, trigger audit, bucket private
`piket-photos`, policy RLS, RPC QR/checklist, dan tabel telemetry sensor.
Semua tabel aplikasi dan `storage.objects` dilindungi RLS. Tabel telemetry
hanya berisi pengukuran sensor non-pribadi dan memang dapat dibaca publik.

Jika `supabase_realtime` belum tersedia/aktif, aktifkan Realtime untuk
`public.sensor_readings` dan `public.piket_tasks` di Dashboard Supabase.
Monitor sensor tetap mempunyai polling fallback.

## File konfigurasi

Salin template lalu isi URL dan **anon/public key** saja:

```powershell
Copy-Item .\data\supabase-config.example.js .\data\supabase-config.js
```

`data/supabase-config.js`, `.env`, dan `firmware/secrets.h` diabaikan Git.
Untuk hosting statis, file konfigurasi browser harus tersedia saat deploy;
anon key memang public, tetapi jangan pernah memasukkan `service_role` key atau
token device di file web. Jika memakai GitHub Pages, hanya force-add file web
setelah memeriksa bahwa isinya URL dan anon key publik saja.

## Akun email lama (legacy; tidak digunakan untuk login NIS V2)

1. Aktifkan provider Email/Password di **Authentication → Providers**.
2. Daftarkan akun admin awal melalui form aplikasi, kemudian konfirmasi email
   bila konfirmasi diaktifkan.
3. Di **Authentication → Users**, salin UUID akun. Jalankan SQL berikut di
   SQL Editor (akses tepercaya; SQL Editor tidak menguji RLS):

   ```sql
   update public.profiles
   set role = 'admin', status = 'active'
   where id = 'UUID-AKUN-AUTH';
   ```

4. Masuk dengan akun itu. Admin dapat mengaktifkan siswa, menetapkan role
   `pj`/`juri`, dan mengatur jadwal mingguan di E-Piket. Buat akun PJ dan juri
   tersendiri; jangan berbagi akun.
5. Siswa mendaftar sendiri dengan role default `siswa` dan status `pending`.
   Admin memasangkan nama roster sebelum akun dapat mengakses kelas.

Untuk provisioning awal PJ/juri langsung dari SQL Editor, setelah akun Auth
dibuat gunakan (ganti UUID dan nama kelas jika berbeda):

```sql
update public.profiles
set role = 'pj', status = 'active'
where id = 'UUID-AKUN-PJ';

insert into public.class_members(class_id, user_id, role)
values ('c0000000-0000-4000-8000-000000000003', 'UUID-AKUN-PJ', 'pj')
on conflict (class_id, user_id) do update set role = excluded.role;

update public.profiles
set role = 'juri', status = 'active'
where id = 'UUID-AKUN-JURI';

insert into public.class_members(class_id, user_id, role)
values ('c0000000-0000-4000-8000-000000000003', 'UUID-AKUN-JURI', 'juri')
on conflict (class_id, user_id) do update set role = excluded.role;
```

Gunakan UI admin untuk provisioning rutin. Trigger membatasi perubahan profil
dan mencatat perubahan pada audit log.

## Token khusus telemetry ESP32

Token ini hanya mengizinkan RPC memasukkan pengukuran sensor dengan validasi
rentang dan pembatasan laju. Jangan gunakan anon key sebagai token perangkat.

1. Buat token 32 byte secara lokal di PowerShell:

   ```powershell
   $bytes = New-Object byte[] 32
   $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
   $rng.GetBytes($bytes)
   [BitConverter]::ToString($bytes).Replace("-", "").ToLower()
   ```

2. Simpan hasilnya sementara dengan aman. Di SQL Editor, buat hash token
   (jangan menaruh token mentah ke dalam file migration):

   ```sql
   insert into public.sensor_device_credentials(device_name, token_hash)
   values ('ESP32-HCSR04-01', digest('TEMPEL_TOKEN_LOKAL_DI_SINI', 'sha256'));
   ```

3. Isi token yang sama hanya ke `SUPABASE_DEVICE_TOKEN` pada file lokal
   `firmware/secrets.h`. Firmware memakai HTTPS terverifikasi, anon key, dan
   RPC `publish_sensor_reading`; tidak memakai `service_role`.
4. Hapus token dari clipboard/riwayat yang tidak dipercaya. Bila bocor,
   nonaktifkan row credential di SQL Editor dan buat token baru.

Firmware berhenti publish bila TLS CA belum diisi atau waktu belum tersinkron
NTP. Isi `SUPABASE_CA_CERT` pada file lokal dengan root CA PEM yang memvalidasi
hostname project Supabase. Jangan mengganti TLS verification dengan
`setInsecure()`.

## Batas akses server

- `siswa`: hanya profil dan roster miliknya, tugas milik sendiri dan tugas
  tersedia saat terjadwal; submit butuh checklist aktif lengkap, dua foto,
  serta QR server sekali pakai yang belum kedaluwarsa. Satu submit awal per
  user/tanggal jadwal.
- `pj`: melihat data kelas yang menjadi anggota PJ, menerbitkan QR 40 detik
  untuk validasi submit, serta memeriksa/meminta revisi melalui RPC. QR belum
  menjadi checkout pulang dan belum menolak checkout saat ada tugas pending.
- `admin`: mengelola akun, role, kelas, roster, jadwal, dan tugas.
- `juri`: baca seluruh data piket lintas kelas, foto, jadwal, analitik dan audit
  log. Tidak memiliki policy atau grant untuk menulis; UI read-only hanya
  lapisan kenyamanan, RLS/grant yang menolak perubahan.
- Audit log hanya dapat dibaca admin/juri. User tidak dapat insert, update,
  atau delete log secara langsung.
- Bukti ada di bucket private. Siswa hanya dapat upload/baca bukti miliknya;
  PJ kelas, admin, dan juri dapat membaca sesuai cakupan role. Link foto
  bertanda tangan berumur lima menit.
- Browser hanya menggunakan anon key. RLS dan RPC memeriksa role dari tabel
  `profiles`; role tidak berasal dari input browser.

## Status verifikasi

Migration dan source code disiapkan untuk deployment; keberhasilan operasi
Supabase perlu diverifikasi setelah SQL dijalankan pada project tujuan.
Ikuti checklist manual di `documentation/EPIKET_SETUP.md`, terutama uji lintas
dua akun dan upaya akses tanpa login.


## Akun siswa V2: login dengan NIS

Setelah migrations 001–005 selesai, jalankan migration tambahan berurutan:
`supabase/migrations/202611260001_student_nis_accounts.sql`,
`supabase/migrations/202611260002_v3_announcements_notifications.sql`, lalu
`supabase/migrations/202611260003_service_role_provisioning_grants.sql` dan
`supabase/migrations/202611260004_class_schedule_visibility.sql`.
Migration 003 memberi hak minimum untuk provisioning lokal; RLS tetap aktif.
Migration 004 membuat roster dan jadwal mingguan terlihat oleh semua anggota
kelas aktif tanpa membuka data NIS.

Kemudian ikuti `database/README.md` untuk mengisi environment lokal dan menjalankan
`node tools/provision-students.mjs`. Script menggunakan Supabase Auth Admin API
melalui service-role key yang hanya berada di terminal lokal; jangan pernah
menaruh key tersebut di browser, firmware, GitHub, atau Vercel.

Akun baru memakai alias email internal `nis-<NIS>@login.ecobinsmart.invalid`
untuk kompatibilitas Supabase Auth. Siswa tidak mengetik email; form login
menerima NIS. Password awal yang sama hanya berlaku untuk akun baru dan harus
diganti saat login pertama melalui Edge Function
`change-initial-password`. Deploy Edge Function tersebut:

```powershell
supabase functions deploy change-initial-password
```

Nama siswa dikunci untuk siswa. Admin mengubah nama melalui RPC
`admin_update_student_name`; penetapan role PJ dilakukan dengan role database
`pj` dan fungsi admin yang sudah tersedia. File `database/siswa.json` berisi
data pribadi dan tidak boleh masuk Git atau bundle publik.
