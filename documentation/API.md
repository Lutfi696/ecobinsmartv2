# ECOBINSMART API

## Telemetry cloud Supabase

ESP32 mempublikasikan hanya sampel HC-SR04 valid melalui:

```text
POST https://PROJECT_REF.supabase.co/rest/v1/rpc/publish_sensor_reading
apikey: SUPABASE_ANON_KEY
Authorization: Bearer SUPABASE_ANON_KEY
Content-Type: application/json
```

Body berisi `p_device_token`, `p_distance_cm`, `p_fill_percent`,
`p_device_uptime_seconds`, dan `p_rssi`. Token device diperiksa dengan hash
server-side, nilai direntangkan ke batas sensor, dan publikasi dibatasi laju.
Waktu penyimpanan `created_at` berasal dari PostgreSQL. Token device disimpan
hanya di `firmware/secrets.h`; anon key memang publik. Jangan gunakan
`service_role`.

Website membaca baris terbaru dari `public.sensor_readings` (select publik
terbatas pada tabel telemetry) dan subscribe Realtime, dengan polling fallback
5 detik. Status menjadi offline setelah 10 detik tanpa sampel baru. Tidak ada
nilai demo yang digunakan sebagai fallback pada monitor publik.

## REST lokal firmware

Semua endpoint lokal di bawah terimplementasi di
`firmware/ECOBINSMART_ESP32.ino`, dilayani pada `http://192.168.4.1`. API lokal
tidak memakai autentikasi dan hanya boleh digunakan pada jaringan demo tepercaya.

## Endpoint

| Method | Path | Perilaku |
|---|---|---|
| GET | `/api/status` | Status server/AP, alamat IP, jumlah klien, dan `storageStatus` (`littlefs` atau `volatile`). `deviceStatus: online` artinya API AP aktif, bukan jaminan sensor aktif. |
| GET | `/api/sensor` | Jarak, persentase estimasi, status HC-SR04, jumlah pembacaan gagal. Field sensor bernilai `null` bila tidak ada sampel valid/fresh. |
| GET | `/api/history` | Sampel sensor RAM dan log pengosongan LittleFS. |
| GET / POST | `/api/settings` | Baca/simpan kalibrasi, batas alarm, pola, cooldown, dan enable alarm. Nilai divalidasi firmware. |
| POST | `/api/settings/reset` | Reset konfigurasi ke nilai firmware awal. |
| POST | `/api/alarm/test` | Menjadwalkan empat fase buzzer singkat; `409` jika alarm dinonaktifkan. |
| POST | `/api/alarm/enable` | Body `{"enabled":true}` atau `false`. |
| POST | `/api/trash/empty` | Mencatat kapasitas sebelum dan menunggu sensor mengukur <=15%; tidak menganggap tempat sampah kosong otomatis. |
| GET / POST | `/api/piket` | Baca/update checklist atau simpan catatan umum maksimal 160 karakter. |
| GET | `/api/notifications` | Baca notifikasi perangkat yang masih berada di RAM. |
| POST | `/api/notifications/read` | Body `{"id":123}` untuk menandai notifikasi terbaca. |

Contoh respons sensor lokal saat tersedia:

```json
{
  "sensorConnected": true,
  "distance": 18.5,
  "fillPercentage": 46,
  "status": "AMAN",
  "failedReadings": 0,
  "timestamp": 123456
}
```

`timestamp` di atas adalah uptime milidetik sejak boot, bukan Unix time. Telemetry
cloud memakai timestamp server Postgres. Bila sensor invalid, `sensorConnected`
false, `distance` dan `fillPercentage` null, serta pesan `error` tersedia.

## HTTP status dan kegagalan

- `400`: JSON/parameter tidak valid.
- `404`: route atau item tidak dikenal.
- `409`: prasyarat perangkat/sensor tidak terpenuhi.
- `507`: operasi yang perlu dipersistenkan ditolak karena LittleFS tidak tersedia/gagal menulis.
- Frontend menampilkan status disconnected dan tidak mengubah data sensor menjadi nilai demo.
- CORS/authentication tidak disediakan karena browser dan API dilayani dari perangkat yang sama. AP terbuka tidak cocok untuk data rahasia.

## Perhitungan dan status

`fillPercentage = clamp(((emptyDistance - distance) / (emptyDistance - fullDistance)) * 100, 0, 100)`

- 0–49% AMAN
- 50–74% SEDANG
- 75–88% HAMPIR PENUH
- 89–100% PENUH

Alarm memiliki cooldown dan hysteresis 5 poin di bawah batas hampir penuh. Satu rangkaian beep berlangsung singkat; alarm tidak menyala terus menerus. Demo slider browser tidak memanggil endpoint API.
