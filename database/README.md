# Data Siswa ECOBINSMART (privat)

Folder ini menyimpan roster siswa dan alat provisioning akun.

## File
- `siswa.json`: data nama, NIS, kelas, gender, dan alias nama roster lama. File ini **lokal/pribadi** dan dikecualikan dari Git melalui `.gitignore`.
- `siswa.example.json`: contoh struktur tanpa data siswa asli.
- Script pembuat akun: `../tools/provision-students.mjs`.

## Aturan akun
- Login siswa memakai NIS + password.
- Semua akun BARU dibuat dengan password awal yang sama dari environment variable `INITIAL_STUDENT_PASSWORD`.
- Password awal tidak ditulis ke JSON, SQL migration, source frontend, atau log.
- Setiap akun baru ditandai `must_change_password=true`; siswa wajib mengganti password saat login pertama.
- NIS dan gender disimpan di tabel privat `public.student_accounts`.
- Nama resmi siswa berasal dari `public.profiles.display_name` dan roster piket. Siswa tidak boleh mengubah nama sendiri.
- Admin utama awal: Daffa Lutfi Azhar, NIS `262710389`. Akun ini dibuat sebagai role `admin`.
- Role PJ di database adalah `pj` (bukan `pj_piket`). RPC `admin_set_member_role` yang sudah ada dapat menetapkan role ini; panel pengaturan admin V2 untuk mengelolanya secara visual masih perlu diselesaikan.

## Penting tentang privasi
Daftar NIS dan nama siswa merupakan data pribadi. Jangan:
- commit `database/siswa.json` ke GitHub;
- salin data roster ke JavaScript frontend atau bundle `public-site`;
- menaruh service-role key atau password awal di repository;
- membagikan roster ke pihak luar tanpa izin sekolah.

Builder `tools/build-public-site.mjs` hanya menyalin daftar file aplikasi yang diizinkan dan tidak menyalin folder `database/` ke website publik.

## Persiapan Supabase
1. Pastikan migration lama `202611240001` sampai `202611240005` sudah diterapkan.
2. Terapkan `supabase/migrations/202611260001_student_nis_accounts.sql`.
3. Terapkan `supabase/migrations/202611260002_v3_announcements_notifications.sql`.
4. Terapkan `supabase/migrations/202611260003_service_role_provisioning_grants.sql`. Migration ini memberi hak minimum untuk provisioning melalui service-role; RLS tetap aktif.
5. Terapkan `supabase/migrations/202611260004_class_schedule_visibility.sql`. Migration ini membuat roster dan jadwal mingguan terlihat oleh semua anggota aktif kelas.
6. Deploy Edge Function untuk perubahan password:
   ```powershell
   supabase functions deploy change-initial-password
   ```
7. Siapkan environment di PowerShell (isi URL dan key dari Supabase sendiri; jangan kirim ke chat):
   ```powershell
   $env:SUPABASE_URL = "https://PROJECT_REF.supabase.co"
   $env:SUPABASE_SERVICE_ROLE_KEY = "ISI_SERVICE_ROLE_KEY_DI_TERMINAL_LOKAL"
   $env:INITIAL_STUDENT_PASSWORD = "PILIH_PASSWORD_SEMENTARA_MINIMAL_10_KARAKTER"
   ```
   `SUPABASE_SERVICE_ROLE_KEY` adalah secret berbahaya. Jangan commit, jangan tempel ke frontend, dan hapus dari environment setelah provisioning selesai.
8. Jalankan dari root folder project `kokulikuler`:
   ```powershell
   node .\tools\provision-students.mjs
   ```

Script membuat akun Auth dengan alias email internal `nis-<NIS>@login.ecobinsmart.invalid` agar Supabase Auth password dapat digunakan tanpa meminta email pribadi siswa. Siswa tetap mengetik NIS pada layar login. Alias ini bukan kotak email dan tidak digunakan untuk pengiriman email/reset email.

Catatan: password sementara belum ditetapkan di file; admin harus memilihnya saat setup. Script aman dijalankan ulang: akun Auth yang sudah ada tidak di-reset password-nya. Akun baru menerima password awal bersama dan wajib menggantinya saat login pertama. Periksa hasil provisioning dan satu akun siswa sebelum membagikan kredensial.
