import { NextResponse } from 'next/server';
import { addMessage, findByToken, heartWishlist, joinOrLogin, leaveRoom, publicView, removeGuest, resetPin, RoomError, sendPm, setRoomPassword, setWishlist, verifyRoomPassword } from '@/lib/room';
import { getRoom, mutate } from '@/lib/store';
import { bearer, fail } from '@/lib/respond';
import type { Room } from '@/lib/types';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ code: string }> };

const getRoomKey = (req: Request) => req.headers.get('x-room-key') || null;

export async function GET(req: Request, { params }: Ctx) {
  try {
    const room = await getRoom((await params).code);
    const me = findByToken(room, bearer(req));
    return NextResponse.json({ view: publicView(room, me?.id ?? null, getRoomKey(req)) });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request, { params }: Ctx) {
  try {
    const { code } = await params;
    const body = await req.json().catch(() => ({}));
    const token = bearer(req);
    const roomKeyHeader = getRoomKey(req);

    if (body.type === 'verifyPassword') {
      const room = await getRoom(code);
      const roomKey = verifyRoomPassword(room, body.password);
      const me = findByToken(room, token);
      return NextResponse.json({ roomKey, view: publicView(room, me?.id ?? null, roomKey) });
    }

    if (body.type === 'join') {
      const { room, result } = await mutate(code, (r) => joinOrLogin(r, body, Date.now(), roomKeyHeader));
      return NextResponse.json({
        token: result.token,
        roomKey: result.roomKey,
        view: publicView(room, result.guestId, result.roomKey ?? roomKeyHeader),
      });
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
      case 'remove': { const { room } = await run((r, id) => removeGuest(r, id, body.guestId)); return NextResponse.json({ view: publicView(room, meId, roomKeyHeader) }); }
      case 'resetPin': { const { room } = await run((r, id) => resetPin(r, id, body.guestId)); return NextResponse.json({ view: publicView(room, meId, roomKeyHeader) }); }
      case 'setPassword': {
        const { room, result: newKey } = await run((r, id) => setRoomPassword(r, id, body.password));
        return NextResponse.json({ roomKey: newKey, view: publicView(room, meId, newKey) });
      }
      case 'setWishlist': { const { room } = await run((r, id) => setWishlist(r, id, body.items, Date.now())); return NextResponse.json({ view: publicView(room, meId, roomKeyHeader) }); }
      case 'chat': { const { room } = await run((r, id) => addMessage(r, id, body.text, Date.now())); return NextResponse.json({ view: publicView(room, meId, roomKeyHeader) }); }
      case 'heartWishlist': {
        const { room } = await run((r, id) => {
          const me = r.guests.find((g) => g.id === id)!;
          heartWishlist(r, me, body.guestId);
          return { room: r };
        });
        return NextResponse.json({ view: publicView(room, meId, roomKeyHeader) });
      }
      case 'sendPm': {
        const { room, result: threadId } = await run((r, id) => {
          const me = r.guests.find((g) => g.id === id)!;
          const tid = sendPm(r, me, { targetGuestId: body.guestId, threadId: body.threadId, text: body.text });
          return { room: r, result: tid };
        });
        return NextResponse.json({ threadId, view: publicView(room, meId, roomKeyHeader) });
      }
      case 'leave': { const { room } = await run((r, id) => leaveRoom(r, id)); return NextResponse.json({ view: publicView(room, null, roomKeyHeader) }); }
      default: throw new RoomError(400, 'Unknown action.');
    }
  } catch (e) {
    return fail(e);
  }
}
