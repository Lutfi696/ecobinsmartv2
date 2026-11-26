-- Contoh seed hanya untuk project demo; jangan jalankan sebagai data produksi.
insert into public.classes(name, join_code)
values ('X PPLG-3', 'GANTI_KODE_KELAS')
on conflict do nothing;
