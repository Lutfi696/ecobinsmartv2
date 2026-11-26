# Setup dan uji manual E-Piket

## Setup pertama

1. Ikuti urutan migration dan bootstrap admin pada [DATABASE.md](./DATABASE.md).
2. Salin `data/supabase-config.example.js` menjadi `data/supabase-config.js`;
   isi URL project dan anon key Supabase. Jangan pernah mengisi `service_role`.
3. Jalankan situs melalui HTTPS atau `localhost` (wajib untuk izin kamera).
   Pada Supabase Auth, daftarkan URL situs sebagai Site URL/redirect URL.
4. Daftarkan akun terpisah untuk admin, PJ, juri, dan siswa. Gunakan email
   konfirmasi dan password unik. Admin pertama dipromosikan dari SQL Editor;
   akun lainnya ditetapkan lewat UI admin atau SQL bootstrap di DATABASE.md.
5. Untuk siswa, admin memasangkan profil dengan nama roster. Atur jadwal
   mingguan di E-Piket sebagai admin.
6. Pastikan bucket `piket-photos` private. Jangan membuat bucket public atau
   memberi akses Storage pada `anon`.
7. Aktifkan Realtime pada `piket_tasks` dan `sensor_readings`; UI tetap polling
   jika Realtime tidak tersedia.
8. PJ membuka E-Piket dan membuat QR baru. Siswa terjadwal mengklaim tugas,
   mencentang semua checklist, mengambil foto sebelum dan sesudah, memindai QR
   PJ, lalu mengirim. PJ memeriksa bukti dan menyetujui atau meminta revisi.

## Alur dan batasan

- Kamera QR/foto membutuhkan HTTPS/localhost dan izin kamera. Foto menerima
  JPG/PNG/WebP maksimum 12 MB sebelum kompresi; hasil dikirim sebagai JPEG
  maksimum 145 KiB. Upload mencoba ulang sampai tiga kali.
- Token QR dibuat server, disimpan sebagai hash, berlaku 40 detik, diikat ke
  kelas, dan dikonsumsi dalam transaksi submit. Waktu expiry serta waktu submit
  berasal dari PostgreSQL, bukan jam perangkat.
- RPC submit mengulang validasi role/status, ownership, jadwal/tanggal,
  checklist, keberadaan/metadata file, batas satu submit per siswa per hari,
  dan QR belum kedaluwarsa/belum dipakai. UI bukan kontrol keamanan.
- Juri harus masuk memakai akun role `juri`; tombol demo publik tanpa login
  adalah simulasi yang berbeda dan seluruh datanya berlabel DEMO.
- Token device telemetry terpisah dari akun pengguna, anon key, dan service
  role. Perangkat hanya dapat menulis pembacaan sensor melalui RPC terbatas.

## Checklist pengujian normal

- [ ] Browser publik tanpa login menampilkan “menunggu sensor” bila belum ada
      telemetry; tidak menampilkan angka contoh sebagai sensor nyata.
- [ ] Setelah ESP32 tersambung dan mengirim telemetry, jarak, kapasitas, status,
      waktu server, grafik sesi, dan badge Supabase berubah dalam beberapa detik.
- [ ] ESP32 dihentikan atau kehilangan internet: data dianggap offline setelah
      10 detik dan tampilan tidak terus mengklaim online.
- [ ] Akun pending tidak dapat membaca/mengubah E-Piket sampai diaktifkan dan
      dipasangkan roster.
- [ ] Siswa terjadwal hanya melihat tugas sendiri/tugas tersedia hari itu.
      Siswa yang tidak terjadwal tidak bisa claim.
- [ ] Siswa mengambil dua foto (uji JPG, PNG, WebP), menuntaskan checklist,
      scan QR aktif dan submit; waktu submit berasal dari server.
- [ ] PJ hanya melihat data kelasnya, membuat QR baru, melihat foto signed URL,
      menyetujui bukti atau meminta revisi dengan alasan.
- [ ] Revisi memakai QR baru dan foto baru; revisi lama tetap tercatat.
- [ ] Admin dapat mengaktifkan/mematikan akun, mengubah role dan jadwal; aksi
      muncul di audit log.
- [ ] Juri melihat seluruh kelas, foto, jadwal, riwayat, analitik dan audit log,
      serta label `MODE JURI · READ-ONLY` yang terlihat jelas.
- [ ] Coba kamera ditolak, perangkat tanpa kamera, internet putus saat upload,
      sesi habis, tidak ada data, serta halaman dibuka melalui HTTPS di ponsel.

## Checklist pengujian serangan/otorisasi

Lakukan dengan akun uji dan jangan menghapus data produksi.

- [ ] **QR dipakai ulang:** submit pertama boleh sukses; pakai QR yang sama
      pada tugas/siswa lain. RPC harus menolak `QR_ALREADY_USED`.
- [ ] **QR kedaluwarsa:** buat QR, tunggu lebih dari 40 detik, lalu submit.
      Server harus menolak `QR_EXPIRED`, walaupun jam browser dimundurkan.
- [ ] **QR kelas lain / token acak:** submit harus ditolak `QR_INVALID`.
- [ ] **Upload tanpa login:** unggah langsung ke bucket melalui anon client.
      Storage harus menolak insert.
- [ ] **Baca foto siswa lain:** coba signed URL/path milik akun lain. Storage
      harus menolak baca untuk siswa.
- [ ] **Akses data siswa lain:** gunakan UUID siswa lain pada query profil,
      submission, task, claim, dan foto. RLS harus mengembalikan nol baris/
      unauthorized; jangan hanya mengandalkan filter UI.
- [ ] **Submit tanpa checklist/foto/QR:** panggil RPC langsung dengan checklist
      kurang, path palsu, atau token kosong; server harus menolak.
- [ ] **Submit duplikat:** submit dua task untuk siswa yang sama pada tanggal
      jadwal sama (termasuk dua tab secara bersamaan); hanya submit pertama yang
      boleh tercatat.
- [ ] **Role spoofing:** siswa mencoba update `profiles.role/status`,
      memanggil RPC admin/PJ, atau menambahkan dirinya ke class_members; server
      harus menolak.
- [ ] **Juri mencoba mengubah data:** coba update/delete task, jadwal, profil,
      audit log dan upload/delete foto via UI serta REST/RPC. Semua harus gagal.
- [ ] **PJ lintas kelas:** PJ mencoba membaca/menyetujui/mengunduh foto kelas
      lain; RLS/RPC harus menolak.
- [ ] **Telemetry:** anon tanpa device token tidak dapat publish; token salah
      ditolak, nilai sensor di luar rentang ditolak, dan request terlalu cepat
      mendapat `SENSOR_RATE_LIMITED`.

Catat hasil uji pada project Supabase staging. SQL Editor menggunakan role
istimewa dan tidak dapat membuktikan policy; uji akses harus memakai sesi Auth
masing-masing role atau JWT test yang valid.
