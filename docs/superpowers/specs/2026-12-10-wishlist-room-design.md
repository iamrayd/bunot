# Wishlist room

Bunot stops being a secret gift picker. It becomes a shared 3D Christmas room where everyone writes a wishlist and reads the others on a billboard.

The visual reference is `2026-12-10-wishlist-room-mockup.html` (same folder). Port its room, characters, billboard and walking.

## Flow

1. The host creates a room (room name, own name, 4-digit PIN, hoodie color) and shares the link, share sheet or QR code.
2. A guest joins with name, PIN and hoodie color. At most 30 guests. The same name and PIN sign back in.
3. Each guest edits their own wishlist: at most 10 wishes, each a title (40 characters) and an optional note (60 characters).
4. Every joined guest stands in the room with a name label. Guests see each other walk.
5. Walking to or tapping the billboard (or pressing "Read wishlists") opens it. The reader picks a name; the billboard shows that list, 5 wishes per page.

The host can remove a guest and reset a PIN. There is no lock, draw, jar, exchange date or budget.

## Privacy

Anyone with the link can join. Only signed-in guests receive wishes. A PIN protects editing your own seat. PIN hashes and token hashes never reach a browser.

## Data

Contracts: `src/lib/types.ts` (data and views) and `src/scene/roomScene.d.ts` (3D scene). The Supabase table is unchanged. Rooms saved by the old app may lack `wishes`; treat that as an empty list.

API: `POST /api/rooms` creates. `GET /api/rooms/[code]` returns `{ view }`. `POST /api/rooms/[code]` takes `type` of `join`, `remove`, `resetPin` or `setWishes` (`{ wishes: Wish[] }`).

## Live walking

`src/lib/presence.ts` exports:

```ts
export type Walk = { x: number; z: number; tx: number; tz: number };
export function connectPresence(o: { code: string; token: string; meId: string; onMove: (id: string, walk: Walk) => void }): { send(walk: Walk): void; close(): void };
```

- With `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Supabase Realtime broadcast on channel `walk:CODE`.
- Without them: `POST /api/rooms/[code]/presence` with a bearer token and a `Walk` body stores it in server memory and returns `{ moves: ({ id } & Walk)[] }`. Poll about every 600 ms. This is for local runs only.
- Re-send the last walk every few seconds so newcomers see positions. Stop sending while the tab is hidden. Coordinates are validated and clamped.
- A guest who has not sent a position stands at a default spot.

## Testing

Unit tests for room rules and presence validation. `npm test` and `npm run build` pass. Two browser windows for live walking.
