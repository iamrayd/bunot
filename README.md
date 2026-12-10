# Bunot

A shared 3D Christmas room. Everyone writes a wishlist (up to 10 wishes), walks around, and reads the others on a billboard.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. Without Supabase settings, rooms live in memory and vanish when the server restarts. That is fine for trying it out.

```bash
npm test        # unit tests for the room rules
npm run build   # production build
```

## Deploy

### 1. Supabase

1. Create a project at https://supabase.com.
2. Open **SQL Editor**, paste [supabase/schema.sql](supabase/schema.sql), and run it.
3. Open **Project Settings > API** and copy the project URL, the `anon` key, and the `service_role` key.

### 2. Vercel

1. Import this repository at https://vercel.com/new.
2. Add these environment variables (see [.env.example](.env.example)):

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | `service_role` key. Secret, server only. |
| `NEXT_PUBLIC_SUPABASE_URL` | project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `anon` key |

3. Deploy.

The two `NEXT_PUBLIC_` values are required in production for live walking.

## Privacy model

Anyone with the link can join. Only signed-in guests receive wishes. A PIN protects editing your own seat. PIN and token hashes never reach a browser.

## Layout

- `src/lib/room.ts` room rules (pure, unit tested)
- `src/lib/store.ts` storage with compare-and-swap, Supabase or in-memory
- `src/app/api/rooms` the two API routes
- `src/scene/roomScene.js` the 3D room (Three.js)
- `src/app/page.tsx` landing, `src/app/r/[code]` the room
- `src/components` panels: join, host, share and QR, wishlist editor, billboard bar
- `src/lib/sound.ts` synthesized sounds (no audio files)
- `src/app/opengraph-image.tsx` the preview card chat apps show for a shared link
