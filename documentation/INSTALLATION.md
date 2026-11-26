# Instalasi dan demonstrasi ECOBINSMART

## Demo lokal

1. Klik dua kali `Mulai Demo.bat`.
2. Browser membuka `http://127.0.0.1:8765/data/index.html?mode=demo`.
   Data contoh berlabel **DEMO**; bila telemetry Supabase aktif, nilai sensor
   asli ditandai terpisah.
3. Launcher hanya listen pada loopback komputer. Untuk kamera, gunakan hosting
   HTTPS atau localhost; jangan berharap kamera bekerja pada HTTP LAN.

## Supabase dan E-Piket

Selesaikan langkah pada [DATABASE.md](./DATABASE.md) dahulu: jalankan lima
migration berurutan, buat admin, siapkan akun/role, checklist, schedule, bucket,
dan credential sensor.

Untuk konfigurasi web lokal:

```powershell
Copy-Item .\data\supabase-config.example.js .\data\supabase-config.js
```

Isi project URL dan anon key Supabase. Config lokal diabaikan Git. Jangan pernah
memasukkan `service_role` ke file frontend.

Untuk deploy bundle publik ke GitHub Pages:

1. Isi `data/supabase-config.js` dengan URL + anon key publik.
2. Jalankan `.\tools\build-public-site.ps1`.
3. Deploy isi `public-site/`. Jika memakai repository Pages tersendiri di folder
   `public-site/`, tambahkan `data/supabase-config.js` secara eksplisit setelah
   memastikan isinya hanya konfigurasi publik. Jangan tambahkan `secrets.h`.

Monitor publik hanya membaca `sensor_readings`; ia menampilkan offline jika
tidak ada pembacaan baru selama 10 detik. E-Piket memerlukan akun Supabase
aktif dan role yang ditetapkan admin. Juri login memakai akun role `juri`;
`?mode=demo` adalah demonstrasi tanpa akun, bukan akun juri.

## Firmware ESP32

1. Gunakan Arduino IDE 2.3.x, board package **esp32 by Espressif Systems**,
   dan library ArduinoJson. WiFi, WebServer, LittleFS, HTTPClient, dan TLS client
   berasal dari board package.
2. Pastikan wiring HC-SR04 pada [WIRING.md](./WIRING.md); jalur ECHO 5V harus
   melewati pembagi tegangan sebelum GPIO ESP32.
3. Salin template lokal:

   ```powershell
   Copy-Item .\firmware\secrets.example.h .\firmware\secrets.h
   ```

4. Isi SSID/password Wi-Fi internet, Supabase URL, anon key publik, token device
   rahasia, dan root CA PEM TLS. Token device dibuat dan di-hash sesuai petunjuk
   [DATABASE.md](./DATABASE.md). Jangan commit `secrets.h`.
5. Pastikan sketch menunggu NTP dan mencetak `Supabase belum siap` jika TLS CA,
   waktu, atau token belum dikonfigurasi. Jangan mematikan pemeriksaan sertifikat.
6. Pilih ESP32-C3 SuperMini/port/partition yang sesuai lalu compile/upload.
   Buka Serial Monitor 115200 baud. AP lokal `ECOBINSMART` tetap menyediakan
   UI/API offline; upload sensor cloud memakai Wi-Fi station terpisah.
7. Pastikan Supabase menerima pembacaan baru tiap ~2 detik, dan monitor publik
   memperlihatkan jarak, persentase, serta waktu server.

Firmware cloud hanya mengirim sampel valid HC-SR04 melalui
`POST /rest/v1/rpc/publish_sensor_reading` dan TLS terverifikasi. Ia tidak lagi
login ke Firebase Identity Toolkit atau menulis Firebase `/tong`.

## Upload website ke LittleFS (opsional)

Firmware API lokal dapat menyajikan situs dari LittleFS. Salin file yang
diperlukan dari `data/` ke `firmware/data/`, lalu unggah memakai tool LittleFS
Arduino yang sesuai. Untuk website cloud/auth, perangkat klien tetap perlu
internet dan file config Supabase publik yang valid. Jangan salin file
`firmware/secrets.h` ke filesystem web.

## Checklist hardware cepat

- [ ] HC-SR04 terdeteksi, jarak berubah sesuai objek, dan persentase terkalibrasi.
- [ ] ECHO tidak terhubung langsung ke GPIO 3.3V.
- [ ] Buzzer dan alarm bekerja pada ambang yang diatur.
- [ ] Putuskan internet: UI lokal tetap hidup, monitor cloud berubah offline.
- [ ] Sensor tidak valid: firmware tidak mengirim nilai nol sebagai pengukuran.
- [ ] QR, kamera, submit siswa, dan review PJ diuji lewat HTTPS.
- [ ] Uji otorisasi juri, duplikasi, upload tanpa login, dan RLS mengikuti
  [EPIKET_SETUP.md](./EPIKET_SETUP.md).

AP lokal firmware lama tidak memakai autentikasi dan menyediakan endpoint
pengaturan yang hanya dimaksudkan untuk demo di jaringan tepercaya. Jangan
memaparkannya ke internet atau menyimpan data sensitif di perangkat.
