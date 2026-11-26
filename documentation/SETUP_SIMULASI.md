# Setup simulasi Supabase dan E-Piket

Panduan ini menyiapkan project untuk uji ramai di staging. File
`documentation/supabase_setup.sql` adalah bundle gabungan yang aman dijalankan
ulang; menjalankannya tidak menghapus data aplikasi. Jangan jalankan pengujian
serangan pada data produksi.

## 1. Jalankan SQL

1. Buka project Supabase yang URL-nya sudah terpasang di konfigurasi lokal.
2. Buka **SQL Editor → New query**.
3. Salin seluruh `documentation/supabase_setup.sql`, jalankan, lalu pastikan
   editor menampilkan sukses tanpa error. Bila gagal, jangan lanjut membuat
   akun; selesaikan error SQL terlebih dahulu.
4. Buka **Database → Tables** dan pastikan tabel `profiles`, `classes`,
   `class_members`, `piket_tasks`, `piket_submissions`, `piket_qr_tokens`,
   `audit_logs`, dan `sensor_readings` tersedia. Periksa `piket-photos` di
   **Storage** dan pastikan bucket berstatus private.

Bundle ini juga menyiapkan role `juri`, RLS, RPC, trigger profil/audit, serta
policy Storage. SQL Editor berjalan dengan hak istimewa; hasil query admin
tidak membuktikan bahwa RLS benar untuk sesi pengguna.

Jika project lama sudah memiliki profil dengan role warisan di luar
`admin`/`pj`/`siswa`/`juri`, bundle berhenti dengan error yang jelas alih-alih
mengubah hak akses diam-diam. Periksa dahulu:

```sql
select role::text, count(*)
from public.profiles
group by role::text
order by role::text;
```

Tentukan role baru yang tepat untuk setiap akun warisan, ubah secara eksplisit
di SQL Editor, lalu jalankan ulang bundle.

## 2. Atur Auth dan situs

1. Di **Authentication → Providers → Email**, aktifkan Email/Password.
2. Untuk simulasi malam ini, matikan **Confirm email**. Aktifkan kembali untuk
   penggunaan nyata dan uji alur konfirmasi email sebelum deploy produksi.
3. Di **Authentication → URL Configuration**, isi **Site URL** dengan URL
   situs yang akan dibuka, dan masukkan URL lokal/deploy aplikasi sebagai
   **Redirect URLs**. Contoh:
   - `http://localhost:8080/data/index.html`
   - `https://DOMAIN-DEPLOY/data/index.html`
4. Pastikan browser memuat konfigurasi lokal `data/supabase-config.js` yang
   berisi URL project dan publishable/anon key. Untuk bundle publik jalankan:

   ```powershell
   powershell.exe -ExecutionPolicy Bypass -File .\tools\build-public-site.ps1
   ```

   Jangan masukkan `service_role`, secret key, atau token device ke browser,
   bundle, maupun repository. `data/supabase-config.js` dan salinan di
   `public-site` diabaikan Git; `supabase-config.example.js` tetap template.
   Publishable key memang dapat dilihat pengguna, sehingga RLS wajib aktif.
5. Buka situs melalui HTTPS atau `localhost` agar kamera dapat digunakan.
   Beri izin kamera pada browser/perangkat yang akan scan QR atau mengambil
   foto.

Saat sesi akun aktif, aplikasi selalu mulai di Mode Live dan tidak otomatis
mengganti telemetry yang gagal dimuat dengan data demo. Demo hanya tampil jika
dipilih secara manual. Jika pembacaan sensor stale/offline, kapasitas tetap
ditampilkan sebagai `—` dan waktu penerimaan terakhir tetap terlihat bila pernah
ada pembacaan.

## 3. Buat akun awal dan tetapkan role

Daftarkan akun terpisah melalui form **Buat akun** di aplikasi. Dengan Confirm
email dimatikan, akun langsung muncul di **Authentication → Users**. Salin UUID
dari setiap akun; jangan memakai akun yang sama untuk beberapa role.

### Admin pertama

Jalankan di SQL Editor dengan UUID akun admin:

```sql
update public.profiles
set role = 'admin', status = 'active'
where id = 'UUID-AKUN-ADMIN';
```

Masuk kembali sebagai admin. Admin pertama ini menjadi operator untuk
mengaktifkan siswa, memasangkan roster, mengatur jadwal dan mengelola akun.

### PJ pertama

Setelah mendaftarkan akun PJ, tetapkan role dan keanggotaan kelas:

```sql
update public.profiles
set role = 'pj', status = 'active'
where id = 'UUID-AKUN-PJ';

insert into public.class_members(class_id, user_id, role)
values ('c0000000-0000-4000-8000-000000000003', 'UUID-AKUN-PJ', 'pj')
on conflict (class_id, user_id)
do update set role = excluded.role;
```

PJ hanya mengelola kelas yang dianggotainya. Jika memakai kelas lain, ganti ID
kelas pada SQL dan pastikan kelas/roster jadwal itu sudah dibuat.

### Juri pertama

Daftarkan akun khusus juri, lalu aktifkan role-nya:

```sql
update public.profiles
set role = 'juri', status = 'active'
where id = 'UUID-AKUN-JURI';
```

Juri mendapat akses baca lintas kelas melalui role pada `profiles`; jangan
memberi role admin atau memakai akun bersama. UI menampilkan **MODE JURI ·
READ-ONLY**, sedangkan RLS/RPC tetap menjadi pembatas sebenarnya.

### Siswa dan jadwal

1. Daftarkan siswa dengan akun masing-masing. Role awalnya `siswa` dan status
   `pending`.
2. Admin buka panel **E-Piket → Kelola akun**, aktifkan akun, lalu pasangkan
   profil ke nama/anggota roster yang benar.
3. Admin atur jadwal piket dan template checklist untuk kelas. Buat tugas
   hari uji dari template. Pastikan tanggal tugas sesuai waktu Jakarta.
4. Minta tiap orang masuk dari browser/perangkatnya sendiri. Jangan mengirim
   password atau QR melalui grup/chat.

## 4. Simulasi 10 orang bergantian

> **QR checkout pulang: BELUM SIAP DEMO.** QR yang ada hanya mengesahkan satu
> submit bukti; belum ada alur checkout terpisah atau pemeriksaan bahwa semua
> tugas siswa sudah disetujui. Jangan mempresentasikannya sebagai checkout.

Gunakan sepuluh akun: satu admin, satu PJ, satu juri, dan tujuh siswa. Siapkan
HP siswa dengan koneksi internet, izin kamera, serta jadwal dan roster yang
benar.

1. Admin membuat tugas hari itu. PJ masuk di perangkat yang akan menampilkan
   QR; juri masuk di perangkat lain dan pastikan label read-only terlihat.
2. Siswa pertama klaim tugas, cek seluruh checklist, ambil foto sebelum,
   lakukan tugas, ambil foto sesudah, lalu scan QR PJ yang sedang berlaku.
3. Kirim bukti. Pastikan waktu server dan status terkirim terlihat; PJ periksa
   foto dan setujui atau minta revisi dengan alasan.
4. Untuk setiap siswa berikutnya, PJ tampilkan QR terbaru sebelum scan.
   Token berlaku 40 detik dan hanya bisa dipakai sekali; QR berganti otomatis.
   Bila kedaluwarsa, buat/tunggu QR baru lalu scan kembali.
5. Minta siswa pertama mencoba submit kedua pada jadwal/tanggal yang sama:
   server harus menolak duplikat. Ulangi pergantian hingga tujuh siswa selesai.
6. Juri buka dashboard, piket, foto, jadwal, analitik dan audit log; semua
   kontrol tulis harus tidak tersedia atau ditolak server.
7. Matikan jaringan satu perangkat sebentar, pulihkan koneksi, lalu uji muat
   ulang. Pastikan kegagalan tidak ditampilkan sebagai submit sukses.

Satu QR hanya cukup untuk satu submit. Untuk tujuh siswa, PJ harus menyediakan
token terpisah untuk masing-masing siswa; jangan mengandalkan satu QR untuk
seluruh antrean.

## 5. Checklist keamanan dan error

- [ ] QR dipakai ulang oleh akun/tugas lain: RPC menolak `QR_ALREADY_USED`.
- [ ] QR dipakai setelah 40 detik: RPC menolak `QR_EXPIRED`; memundurkan jam
  perangkat tidak memperpanjang masa berlaku.
- [ ] Token acak atau token dari kelas lain: RPC menolak `QR_INVALID`.
- [ ] Upload foto ke bucket tanpa login: ditolak Storage.
- [ ] Siswa A meminta data profil, submission, atau foto siswa B: RLS tidak
  memberikan baris/objek.
- [ ] Siswa mencoba update role/status sendiri atau submit tanpa checklist,
  foto before/after, tugas yang sah, atau QR: ditolak server.
- [ ] Submit dua kali pada jadwal/tanggal yang sama, termasuk dari dua tab:
  hanya satu submit awal yang tercatat.
- [ ] Juri mencoba edit/hapus jadwal, role, submission, audit log, atau foto:
  operasi ditolak. Pastikan juri tetap dapat membaca semua data yang diizinkan.
- [ ] PJ mencoba membaca atau memverifikasi data/foto kelas lain: ditolak.
- [ ] Cabut izin kamera: tampilkan pesan izin/kamera yang jelas dan aplikasi
  tetap bisa digunakan setelah izin diberikan kembali.
- [ ] Putus internet saat login/upload: tampilkan pesan offline; upload gagal
  memiliki opsi retry dan tidak membuat submission sukses palsu.
- [ ] Biarkan sesi berakhir: tampilkan pesan sesi habis dan minta login ulang.
- [ ] Pastikan error QR kedaluwarsa, upload gagal, dan data kosong mudah
  dipahami; tidak ada exception JavaScript di console.

Gunakan akun Auth terpisah untuk tiap role saat menguji. Aksi dari SQL Editor,
anon key tanpa sesi, atau hanya menyembunyikan tombol di UI bukan pengganti
pengujian policy RLS.

## 6. Hubungkan ESP32 ke telemetry

Firmware `firmware/ECOBINSMART_ESP32.ino` sudah mengirim pembacaan HC-SR04
melalui RPC HTTPS `publish_sensor_reading`; tidak perlu menaruh service-role
key atau mengubah endpoint menjadi REST insert. Salin
`firmware/secrets.example.h` menjadi `firmware/secrets.h` lokal, lalu isi
hotspot Wi-Fi, Supabase URL, publishable/anon key, token device, dan root CA TLS
yang memvalidasi hostname Supabase. File `secrets.h` diabaikan Git.

Buat hash token device di database sesuai langkah di bagian **Token khusus
telemetry ESP32** pada `documentation/DATABASE.md`. Firmware menunggu sinkron
NTP dan CA TLS; tanpa itu publikasi gagal-aman. HC-SR04 memakai TRIG GPIO4 dan
ECHO GPIO5. Pasang pembagi tegangan ECHO 5V (1 kΩ seri dan 2 kΩ ke GND) sebelum
menyambungkan ke ESP32-C3. Jangan menonaktifkan verifikasi TLS.

## 7. Batas verifikasi

Konfigurasi dan bundle aplikasi dapat disiapkan lokal. Akses nyata multi-user,
RLS/Storage, kamera perangkat, email, Realtime, dan pembacaan telemetry ESP32
baru dapat dinyatakan teruji setelah SQL ini dijalankan, Auth disetel, akun
dibuat, dan perangkat ESP32 mengirim telemetry. Untuk wiring, TLS CA, serta
token perangkat ESP32, ikuti bagian **Token khusus telemetry ESP32** di
`documentation/DATABASE.md`.

Pada pemeriksaan browser terakhir, project Supabase yang dikonfigurasi
mengembalikan HTTP 404 karena `public.sensor_readings` tidak ditemukan pada
schema cache. Dashboard mempertahankan status `SENSOR OFFLINE` dan tidak
menampilkan kapasitas `0%`. Jalankan setup/migration yang sudah ditinjau pada
project yang benar, lalu uji ulang dengan pembacaan ESP32 baru sebelum
menyebut dashboard LIVE.
