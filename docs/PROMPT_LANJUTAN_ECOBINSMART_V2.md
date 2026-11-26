# PROMPT LANJUTAN — ECOBINSMART V2

Kamu melanjutkan project ECOBINSMART yang sudah ada. Baca dulu `docs/AI_HANDOFF_ECOBINSMART_V2.md`, `database/README.md`, `documentation/DATABASE.md`, serta file sumber yang disebut di handoff. Jangan mulai dari nol.

TUGAS UTAMA:
1. Audit dan sempurnakan seluruh website dengan desain Sky Blue: background langit biru dan awan berlapis, sidebar/navbar modern, dashboard colorful, responsif, dan ringan.
2. Sempurnakan login NIS + password bawaan. NIS tidak boleh bisa diganti siswa.
3. Akun siswa dibuat admin dari roster. Password awal sama hanya untuk provisioning pertama, tidak boleh ditaruh di source/roster; setiap akun baru wajib ganti password saat login pertama.
4. Nama siswa terkunci dan hanya admin yang boleh mengubahnya. Pastikan aturan ini ditegakkan di database/RLS/RPC, bukan hanya menyembunyikan tombol UI.
5. Admin utama adalah Daffa Lutfi Azhar (NIS 262710389). Semua siswa lain role awal `siswa`. Role PJ memakai enum database `pj`, dapat diatur admin di panel pengaturan.
6. Pertahankan Firebase untuk data Smart Trash Monitor, Supabase untuk Auth/E-Piket, upload foto private, RLS, dan firmware ESP32.
7. Pertahankan root project `kokulikuler`, Vercel Root Directory `kokulikuler`, dan domain `ecobinsmart.vercel.app`.

KONTEKS PENTING:
- File daftar siswa sebenarnya `database/siswa.json` dan sengaja di-ignore Git; jangan menyalin file itu ke `public-site` atau commit ke GitHub.
- Migration baru: `supabase/migrations/202611260001_student_nis_accounts.sql`.
- Provisioning: `tools/provision-students.mjs`; service-role key hanya boleh dipakai lokal/server-side.
- Ada roster lama yang dipakai jadwal mingguan. Gunakan `legacy_roster_name` pada JSON untuk mempertahankan ID roster ketika nama lama diubah menjadi nama lengkap.
- Supabase Auth email alias internal hanya mekanisme teknis; siswa mengetik NIS di UI dan tidak perlu email pribadi.
- Jangan hard-code password bersama. Minta admin memasukkannya melalui environment variable yang aman.
- `pj_piket` dalam percakapan berarti `pj` di enum database.

ALUR KERJA:
A. Review perubahan yang ada dan temukan bug sebelum mengedit.
B. Pastikan migration 006 valid dan aman.
C. Jalankan static checks.
D. Periksa tampilan semua halaman di desktop dan HP.
E. Perbaiki UI admin agar dapat mengelola siswa, reset password, mengganti nama (admin only), dan menetapkan PJ.
F. Uji dengan akun peran berbeda dan buktikan RLS.
G. Jalankan builder `node tools/build-public-site.mjs`.
H. Laporkan apa yang sudah diuji dan apa yang perlu admin jalankan.

BATASAN:
- Jangan mengubah firmware, wiring, GPIO, atau kontrak data Firebase.
- Jangan menghapus fitur E-Piket yang sudah ada.
- Jangan mengganti domain, Root Directory, atau membuat project Vercel baru.
- Jangan menggunakan Supabase service-role key di browser.
- Jangan membuat daftar NIS/nama siswa menjadi data publik.
- Jangan mengklaim test production sukses tanpa benar-benar menguji.
- Buat migration baru, jangan edit ulang migration lama.
- Backup sebelum perubahan besar.

Mulai dengan ringkasan pemahaman singkat dan daftar file yang akan diubah. Lanjutkan pekerjaan langsung dan hasilkan project yang bisa diunduh, bukan hanya memberi saran.
