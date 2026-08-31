# gruegel-townhall

Control panel untuk trading bot (`gruegel-trader`). SPA murni:
Vite + React + TanStack Router (file-based) + TanStack Query, data & auth
lewat `supabase-js` di browser. Tidak ada SSR.

## Development

```sh
bun install
bun run dev
```

Butuh `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` (lihat `.env.example`).
Ada fallback hardcoded di `src/integrations/supabase/client.ts` sehingga tetap
jalan tanpa `.env` untuk dev.

## Deploy (Vercel)

- Framework preset: **Vite**. Build `vite build`, output `dist/`.
- `vercel.json` sudah mengatur SPA rewrite (`/(.*) -> /index.html`).
- Set env `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` di project Vercel.
  **Jangan** set service key di sini.

## Schema database

Dimiliki repo bot (`gruegel-trader/supabase/migrations/`). Lihat `supabase/README.md`.

## Struktur

```
src/
  main.tsx            entry SPA (createRoot + RouterProvider)
  router.tsx          getRouter() — QueryClient + createRouter
  routes/             file-based routing (TanStack Router)
    __root.tsx        shell: QueryClientProvider + HeadContent + Outlet
    auth.tsx          login (Supabase password auth)
    _authenticated/   route guard (beforeLoad cek session) + halaman panel
  components/          AppShell, EmergencyControls, CommandFeed, RevealPositions
  lib/panel.ts        tipe + query helper ke Supabase (nama field = schema bot)
```
