import { NextResponse } from 'next/server';
import { findByToken, RoomError } from '@/lib/room';
import { getRoom } from '@/lib/store';
import { bearer, fail, readBody } from '@/lib/respond';
import { exchange } from '@/lib/presenceMemory';
import { parseWalk } from '@/lib/presenceWalk';

export const dynamic = 'force-dynamic';

/** Live walking for local runs without Supabase. An empty body only reads. */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const room = await getRoom((await params).code);
    const me = findByToken(room, bearer(req));
    if (!me) throw new RoomError(401, 'Sign in to this room again with your name and PIN.');
    const body = await readBody(req);
    const walk = parseWalk(body);
    if (!walk && Object.keys(body).length) throw new RoomError(400, 'That position is not valid.');
    return NextResponse.json({ moves: exchange(room.code, me.id, walk, new Set(room.guests.map((g) => g.id)), Date.now()) });
  } catch (e) {
    return fail(e);
  }
}
