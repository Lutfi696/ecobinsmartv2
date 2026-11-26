# Wiring ECOBINSMART

## Perangkat

- ESP32-C3 SuperMini
- HC-SR04
- Passive buzzer module KY-006
- Powerbank USB yang sesuai
- Resistor pembagi tegangan ECHO: 1 kOhm dan 2 kOhm

## Pin firmware

| Modul | Pin ESP32-C3 |
|---|---|
| HC-SR04 TRIG | GPIO4 |
| HC-SR04 ECHO | GPIO5 melalui pembagi tegangan |
| KY-006 Signal / S | GPIO6 |
| Semua GND | GND bersama |

GPIO dapat disesuaikan pada konstanta di bagian atas firmware. Hindari mengubahnya ke pin boot/USB yang digunakan oleh varian board.

## HC-SR04 ECHO (wajib)

HC-SR04 umumnya memberi sinyal ECHO 5V, sementara GPIO ESP32-C3 hanya 3,3V. **Jangan hubungkan ECHO langsung ke GPIO.**

```text
HC-SR04 ECHO ----[ 1 kOhm ]----+---- ESP32 GPIO5
                               |
                            [ 2 kOhm ]
                               |
                              GND
```

TRIG ke GPIO4, VCC sensor ke rail 5V yang memadai, dan GND sensor/ESP32 harus tersambung bersama. Powerbank USB memberi daya ke board; periksa output 5V dan arus yang dibutuhkan modul.

## Passive buzzer

Hubungkan pin signal KY-006 ke GPIO6 dan ground ke GND bersama. Jika menggunakan buzzer tanpa modul, gunakan rangkaian driver yang sesuai; jangan menarik arus buzzer besar langsung dari GPIO. Nada buzzer dihasilkan ESP32, bukan browser.

## Peringatan keselamatan

Matikan daya sebelum mengubah kabel. Pastikan tegangan sensor dan logic ECHO, polaritas, dan GND benar sebelum memasang ESP32. Pinout clone SuperMini dapat berbeda; verifikasi label board dan skematik modul.
