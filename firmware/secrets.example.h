#pragma once

// Salin file ini menjadi secrets.h. Jangan commit secrets.h.
#define WIFI_SSID "NAMA_HOTSPOT"
#define WIFI_PASSWORD "PASSWORD_WIFI"
#define SUPABASE_URL "https://PROJECT_REF.supabase.co"
#define SUPABASE_ANON_KEY "REPLACE_WITH_SUPABASE_ANON_KEY"
#define SUPABASE_DEVICE_TOKEN "REPLACE_WITH_RANDOM_64_HEX_DEVICE_TOKEN"

// Isi dengan root CA PEM yang memvalidasi endpoint TLS Supabase.
// Jangan memakai setInsecure(); koneksi cloud gagal-aman bila CA belum diisi.
#define SUPABASE_CA_CERT ""
