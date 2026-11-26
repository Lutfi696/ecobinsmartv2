# Model data awal ECOBINSMART V3

## Sensor

- `/tong/cm`: jarak sensor dalam cm.
- `/tong/persen`: persentase 0-100.
- `/tong/penuh`: boolean.
- `/tong/ts`: timestamp server milidetik.
- `/tong/rssi`: kekuatan sinyal WiFi, opsional.
- `/tong/uptime`: uptime ESP32, opsional.
- `/device/status`: status nyata buzzer/perangkat.
- `/device/config`: kalibrasi jarak yang dibaca ESP32.
- `/device/commands`: perintah PJ untuk ESP32.

## Akun

- `/users/{uid}/email`
- `/users/{uid}/name`
- `/users/{uid}/role`: `siswa`, `pj`, `viewer`, atau `device`
- `/users/{uid}/status`: `pending`, `active`, atau `disabled`

## Piket

- `/class/X_PPLG_3/schedule/{day}`
- `/piket/dates/{YYYY-MM-DD}/tasks/{taskId}`
- `/notifications/{uid}/{notificationId}`
- `/audit/{auditId}`
- `/history/{sampleId}`
