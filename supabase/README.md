# Supabase — townhall tidak memiliki schema

Schema database (tabel, view, RLS, function) **dimiliki oleh repo bot**
(`gruegel-trader/supabase/migrations/`). Bot dan townhall memakai project
Supabase yang sama (`rrdxwgkevwrnywlfddcp`).

Migration lama buatan Lovable di folder ini sudah dihapus karena salah:
memakai `id uuid` sementara schema live memakai `id text`
(mis. `crypto-indodax`, `crypto-indodax-rsi`), lengkap dengan seed data
palsu yang tidak pernah ada di database live.

Kalau butuh perubahan schema, buat migration di repo bot, lalu jalankan di
Supabase SQL editor. Townhall hanya membaca/menulis lewat `supabase-js`
dengan anon key + RLS.
