import { NextResponse } from 'next/server';
import { addMessage, findByToken, joinOrLogin, leaveRoom, publicView, removeGuest, resetPin, RoomError, setWishlist } from '@/lib/room';
import { getRoom, mutate } from '@/lib/store';
import { bearer, fail } from '@/lib/respond';
import type { Room } from '@/lib/types';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ code: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const room = await getRoom((await params).code);
    return NextResponse.json({ view: publicView(room, findByToken(room, bearer(req))?.id ?? null) });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request, { params }: Ctx) {
  try {
    const { code } = await params;
    const body = await req.json().catch(() => ({}));
    const token = bearer(req);

    if (body.type === 'join') {
      const { room, result } = await mutate(code, (r) => joinOrLogin(r, body, Date.now()));
      return NextResponse.json({ token: result.token, view: publicView(room, result.guestId) });
    }

    /** Every other action needs a signed-in guest. The actor is resolved inside the rule so it sees fresh state. */
    const actor = (room: Room) => {
      const me = findByToken(room, token);
      if (!me) throw new RoomError(401, 'Sign in to this room again with your name and PIN.');
      return me.id;
    };
    let meId = '';
    const run = <T,>(rule: (room: Room, id: string) => { room?: Room; result?: T; error?: RoomError }) =>
      mutate(code, (r) => { meId = actor(r); return rule(r, meId); });

    switch (body.type) {
      case 'remove': { const { room } = await run((r, id) => removeGuest(r, id, body.guestId)); return NextResponse.json({ view: publicView(room, meId) }); }
      case 'resetPin': { const { room } = await run((r, id) => resetPin(r, id, body.guestId)); return NextResponse.json({ view: publicView(room, meId) }); }
      case 'setWishlist': { const { room } = await run((r, id) => setWishlist(r, id, body.items, Date.now())); return NextResponse.json({ view: publicView(room, meId) }); }
      case 'chat': { const { room } = await run((r, id) => addMessage(r, id, body.text, Date.now())); return NextResponse.json({ view: publicView(room, meId) }); }
      case 'leave': { const { room } = await run((r, id) => leaveRoom(r, id)); return NextResponse.json({ view: publicView(room, null) }); }
      default: throw new RoomError(400, 'Unknown action.');
    }
  } catch (e) {
    return fail(e);
  }
}
