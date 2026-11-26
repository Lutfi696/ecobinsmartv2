# ECOBINSMART V4 — Rencana implementasi

## Status yang benar (24 November 2026)

Supabase URL/anon key publik telah diisi dari konfigurasi yang diberikan user.
Migrations dan UI E-Piket telah ditulis lokal, tetapi belum diterapkan atau diuji
ke database online. Status ini bukan klaim siap produksi.

## Fase 1: Foundation — kode tersedia, belum tervalidasi database

- Schema profil, role, kelas, membership, notifikasi, audit log.
- RLS awal dan hardening status active/admin.
- Konfigurasi Supabase lokal, SDK vendor, serta dokumentasi.

## Fase 2: Auth dan E-Piket — UI/RPC ditulis, belum tervalidasi database

- Login/session guard, menu berbasis role.
- Jadwal X PPLG-3, admin approval dan pemasangan roster.
- Klaim tugas atomik, bukti foto private, review/revisi, overdue, utang.
- Realtime task dengan polling fallback.

## Yang harus diuji sebelum dinyatakan selesai

1. Terapkan tiga migration berurutan pada project yang benar.
2. Bootstrap akun admin dan tes login/session/logout.
3. Uji akses RLS untuk anon, pending, siswa, PJ, dan admin.
4. Uji persetujuan akun, link roster unik, role, klaim bersamaan, foto,
   review/revisi, overdue, dan audit.
5. Uji tampilan desktop/390px dan realtime/polling pada dua browser.

## Belum dikerjakan

- QR checkout, attendance/substitusi, IoT cloud, dashboard multi-role penuh.
- Keuangan, inventaris, notifikasi lintas modul, produktivitas, dan fitur V4 lain.
- Deployment/redirect produksi dan pengujian end-to-end.
- Firmware Firebase/AP lama masih terpisah; tidak ada klaim integrasi cloud device V4.

## Keputusan teknis

- Vanilla JavaScript dipertahankan karena sudah berjalan baik.
- Firebase RTDB lama tetap berjalan pada fase migrasi dan tidak akan ditimpa.
- Supabase menjadi target cloud V4.
- Service role dan credential rahasia tidak boleh masuk browser atau firmware.
