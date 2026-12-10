import type { Walk } from './presence';

export const STALE_MS = 15_000;

type Entry = { walk: Walk; at: number };
const g = globalThis as unknown as { __bunotWalks?: Map<string, Map<string, Entry>> };

/** Stores `id`'s walk (if any) and returns the fresh walks of the room's other members. */
export function exchange(code: string, id: string, walk: Walk | null, members: Set<string>, now: number) {
  const rooms = (g.__bunotWalks ??= new Map());
  const room = rooms.get(code) ?? new Map<string, Entry>();
  rooms.set(code, room);
  if (walk) room.set(id, { walk, at: now });
  const moves: ({ id: string } & Walk)[] = [];
  for (const [other, entry] of room) {
    if (now - entry.at > STALE_MS || !members.has(other)) room.delete(other);
    else if (other !== id) moves.push({ id: other, ...entry.walk });
  }
  return moves;
}
