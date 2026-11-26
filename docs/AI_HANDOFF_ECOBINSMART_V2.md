# AI HANDOFF — ECOBINSMART V2

Dokumen ini adalah sumber konteks utama jika pekerjaan dilanjutkan di chat baru atau model AI lain.
Baca dokumen ini sebelum mengedit file. Jangan membuat ulang proyek dari nol.

## 1. Tujuan V2
Bangun ECOBINSMART V2 sebagai sistem pengelolaan kebersihan sekolah yang menggabungkan:
1. Smart Trash Monitor — ESP32-C3 + HC-SR04 + buzzer + Firebase Realtime Database, ditampilkan di website.
2. E-Piket — login akun siswa, pembagian/claim tugas, upload bukti, pemeriksaan oleh PJ, dan pengelolaan admin memakai Supabase.
3. Website — satu pusat akses dengan tampilan Sky Blue: langit biru, awan bergerak berlapis, kartu dashboard colorful, navbar modern, dan tampilan responsif.

Jangan mereduksi produk menjadi website game atau hanya tempat sampah pintar. Nilai pembeda utama adalah integrasi hardware + dashboard monitoring + workflow E-Piket.

## 2. Struktur dan deployment yang benar
Repository GitHub: `Lutfi696/ecobinsmart`.
Root Directory Vercel yang harus dipertahankan: `kokulikuler`.
Dalam ZIP GitHub yang diberikan, folder proyek utama adalah `ecobinsmart-main/kokulikuler/`. Buka folder `kokulikuler/` tersebut sebagai root project di VS Code.

File utama:
- `index.html`: shell halaman utama dan mount point.
- `data/index.html`: markup aplikasi dan layar login.
- `data/app.js`: navigasi, render halaman, auth guard, dashboard, integrasi UI.
- `data/style.css`: semua gaya visual.
- `data/firebase.js`: pembacaan Firebase Realtime Database untuk Smart Trash Monitor.
- `data/three-bg.js`: canvas background awan Sky Blue (2.5D ringan; bukan WebGL).
- `data/supabase-auth.js`: wrapper Supabase Auth.
- `data/supabase-piket.js`: workflow E-Piket.
- `tools/build-public-site.mjs`: builder file yang akan disalin ke `public-site/`.
- `public-site/`: output statis Vercel; hasilkan lewat builder, jangan edit manual.
- `firmware/ECOBINSMART_ESP32.ino`: firmware ESP32; jangan ubah tanpa instruksi terpisah.
- `supabase/migrations/`: skema database dan keamanan.

Vercel build menggunakan `node tools/build-public-site.mjs` dengan output `public-site`. Jangan ubah nama project/domain atau Root Directory. Domain lama `ecobinsmart.vercel.app` harus tetap digunakan.

## 3. Keadaan project pada ZIP ini
- Project sudah menggunakan Firebase di frontend untuk pembacaan sensor; pertahankan kontrak data yang sudah berfungsi.
- E-Piket memakai Supabase Auth, PostgreSQL, Storage private, RLS, dan RPC.
- `profiles.role` saat ini menggunakan enum: `admin`, `pj`, `siswa`, `juri`.
- Role UI yang mungkin disebut `pj_piket` harus dipetakan ke role database `pj`.
- Kelas target sudah dibuat oleh migration lama: ID `c0000000-0000-4000-8000-000000000003`, nama `X PPLG-3`.
- Migration lama membuat roster singkat dan `weekly_duty_schedule`. Jangan menghapus/mengganti ID roster secara membabi buta; `database/siswa.json` menyediakan `legacy_roster_name` untuk memperbarui nama menjadi nama lengkap sambil mempertahankan relasi jadwal.
- Proyek sebelumnya menggunakan login Supabase dengan email. V2 mengubah UX menjadi NIS. Aliases Auth internal dipakai karena Supabase Auth `signInWithPassword` standar menggunakan email/password.
- File `data/supabase-config.js` berisi Supabase URL dan publishable/anon key; key tersebut bukan service-role. Jangan pernah menambah service-role key ke frontend.

## 4. Ketentuan akun siswa
Sumber roster privat: `database/siswa.json` (sudah diisi 38 siswa sesuai daftar dari pemilik project). File ini dikecualikan Git oleh `.gitignore` karena berisi NIS dan nama siswa.

Ketentuan:
- Siswa login dengan NIS + password.
- Semua akun yang BARU diprovision mendapat password awal bersama dari `INITIAL_STUDENT_PASSWORD`.
- Password awal tidak boleh ditulis di file roster, SQL, JavaScript, GitHub, atau website.
- Setelah login pertama, layar wajib mengganti password pribadi (minimal 10 karakter). Profil memiliki `must_change_password`.
- Sesudah password pribadi tersimpan, aplikasi memanggil Edge Function tepercaya `change-initial-password` untuk mengubah Auth password dan menurunkan flag `must_change_password`.
- Nama siswa tidak dapat diedit siswa; hanya admin lewat RPC `admin_update_student_name`.
- Admin utama: Daffa Lutfi Azhar (NIS `262710389`) dengan role `admin`.
- Semua siswa lain dimulai dengan role `siswa`.
- Admin dapat mengubah anggota menjadi PJ. Role database adalah `pj`.
- Reset password siswa dilakukan oleh admin dengan proses tepercaya; jangan pakai email-reset karena siswa tidak memakai email pribadi.
- Jika provisioning dijalankan ulang, script menjaga password akun yang sudah ada (tidak mengatur ulang). Hanya akun yang baru dibuat menerima password awal bersama.

Implementasi file:
- `database/siswa.json`: roster privat lokal.
- `supabase/migrations/202611260001_student_nis_accounts.sql`: tabel NIS privat, kunci edit nama, RPC admin ganti nama dan meminta ganti password.
- `tools/provision-students.mjs`: membuat akun Auth dan memasangkan roster/class member. Gunakan service-role key hanya dari environment lokal yang aman.
- `supabase/functions/change-initial-password/index.ts`: mengubah password awal dengan service-role di server-side; bukan di browser.

## 5. Keamanan wajib
- Tidak ada `service_role`, secret, password awal, token Firebase/ESP32, atau password siswa di frontend.
- `student_accounts.nis` hanya dapat dibaca pemilik akun dan admin melalui RLS.
- Nama resmi (`profiles.display_name` dan `roster_members.display_name`) hanya dapat diubah admin.
- Role/status/kelas tidak boleh bisa diubah oleh siswa lewat browser.
- Foto E-Piket tetap berada di bucket private.
- Jangan menonaktifkan RLS, jangan membuat bucket foto public, jangan hard-code admin role di UI tanpa validasi server.
- NIS dan nama adalah data pribadi siswa; roster tidak boleh masuk ke `public-site/` atau commit Git.

## 6. Desain Sky Blue
Target visual:
- Dasar langit biru muda, gradasi biru-putih.
- Awan putih berlapis bergerak pelan dengan efek kedalaman/parallax.
- Sidebar/nav biru, navbar kaca putih transparan.
- Dashboard berupa kartu putih semi-transparan dengan warna aksen cyan, biru, hijau.
- Sudut lembut, bayangan halus, ikon konsisten, teks mudah dibaca.
- Mobile first dan tetap responsif.
- Animasi harus ringan: `prefers-reduced-motion`, perangkat lemah, dan layar kecil harus ditangani.
- Hindari menyalin aset/brand kelompok lain. Buat identitas ECOBINSMART sendiri.

Versi ZIP ini sudah memasang dasar tema Sky Blue di `data/style.css` dan awan canvas ringan di `data/three-bg.js`. AI lanjutan perlu memeriksa visual di browser, memperbaiki kontras/spacing, lalu menyempurnakan dashboard dan navbar untuk semua halaman.

## 7. Integrasi login yang sudah disiapkan
Versi ini telah menyiapkan:
- Form login menampilkan NIS, bukan email.
- `EcoSupabase.signInNis(nis,password)` mengubah NIS ke alias internal `nis-<NIS>@login.ecobinsmart.invalid`.
- `getProfile()` mengambil `must_change_password`.
- Jika flag tersebut true, auth guard menampilkan layar wajib ganti password.
- Frontend memanggil Edge Function `change-initial-password`; function memvalidasi JWT aktif, mengubah password Auth menggunakan service-role di server-side, lalu menurunkan flag. Tidak ada RPC publik untuk melewati proses tersebut.
- Tombol lupa password mengarahkan siswa ke admin.

Penting: fitur baru tersebut baru benar-benar berjalan setelah migration 006 dijalankan dan akun dibuat dengan `tools/provision-students.mjs`. Jangan mengklaim login NIS sudah live sebelum kedua langkah itu selesai.

## 8. Langkah aktivasi akun
1. Backup Supabase project dan repository.
2. Pastikan migrations 001–005 sudah diterapkan.
3. Jalankan SQL migration 006 melalui Supabase SQL Editor atau migration workflow.
4. Deploy Edge Function: `supabase functions deploy change-initial-password`.
5. Atur environment lokal untuk script provisioning:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `INITIAL_STUDENT_PASSWORD` (sementara, sama untuk akun baru)
   - opsional `CLASS_ID`, `ADMIN_NIS`
6. Jalankan `node tools/provision-students.mjs` dari root `kokulikuler`.
7. Periksa jumlah akun Auth, table `student_accounts`, profiles, class_members, role Admin Daffa, dan relasi roster ke jadwal piket.
8. Uji login NIS siswa; pastikan pertama kali diminta mengganti password.
9. Uji setelah ganti password, nama tidak bisa diedit siswa, dan admin dapat mengubah nama/role.
10. Uji akun PJ, siswa, admin, dan juri secara terpisah.
11. Jalankan `node tools/build-public-site.mjs`, periksa output `public-site/`, uji lokal.
12. Baru deploy ke Vercel. Pertahankan domain dan Root Directory lama.

## 9. Status implementasi dan pekerjaan lanjutan
Sudah dipasang di source ZIP ini:
- dasar tema Sky Blue dan animasi awan canvas ringan;
- form login NIS;
- gate ganti password awal;
- wrapper Supabase untuk login NIS dan pemanggilan Edge Function;
- migration identitas NIS dan proteksi nama;
- script provisioning 38 akun;
- dokumen handoff dan prompt sesi lanjutan.

Belum dapat dibuktikan tanpa Supabase project dan akun nyata:
- migration 006 sudah berhasil dijalankan;
- Edge Function sudah di-deploy;
- 38 akun sudah dibuat;
- login NIS dan ganti password sudah berfungsi di production;
- nama/role benar-benar lolos uji RLS pada dua akun berbeda.

Pekerjaan UI lanjutan yang harus dibuat:
- panel admin untuk daftar/cari siswa, ubah nama melalui RPC admin, reset password melalui proses aman, aktif/nonaktif akun, dan mengatur role `pj`;
- dashboard Sky Blue disempurnakan dengan screenshot/test desktop dan HP;
- uji end-to-end seluruh fitur E-Piket dan sensor Firebase.

## 10. Hal yang jangan dilakukan
- Jangan mengganti firmware/Firebase flow yang sudah berfungsi.
- Jangan menghapus migration lama atau mengedit history migration lama; buat migration baru.
- Jangan mengubah Root Directory Vercel.
- Jangan deploy `database/siswa.json`.
- Jangan commit `.env`, service-role key, atau data roster.
- Jangan menghapus project Vercel/domain lama.
- Jangan membuat ulang database E-Piket atau menghapus data production.
- Jangan membuat semua siswa sebagai admin/PJ.
- Jangan membuat nama siswa editable oleh akun siswa.

## 11. Uji sebelum menyatakan selesai
- `node --check data/app.js`
- `node --check data/supabase-auth.js`
- `node --check data/three-bg.js`
- `node --check tools/provision-students.mjs`
- jalankan builder statis
- periksa halaman login NIS dan forced password change
- uji RLS antar dua akun siswa
- uji nama hanya bisa diubah admin
- verifikasi roster jadwal tetap terhubung
- uji Firebase live, E-Piket submit foto dan approval
- uji di HP
- pastikan root `public-site` tidak berisi `database/siswa.json`

## 12. Status yang harus dilaporkan
AI berikutnya wajib memisahkan:
- yang sudah diubah di source;
- yang sudah diuji lokal;
- yang perlu dijalankan di Supabase;
- yang perlu diuji di Vercel/HP;
- yang belum bisa dibuktikan tanpa kredensial atau perangkat.
Jangan menyebut login NIS atau dashboard baru “production-ready” hanya karena file sudah diedit.
