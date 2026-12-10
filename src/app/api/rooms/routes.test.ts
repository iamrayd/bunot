import { describe, expect, it } from 'vitest';
import { POST as create } from './route';
import { GET, POST as act } from './[code]/route';
import { POST as presence } from './[code]/presence/route';

const req = (body?: unknown, token?: string) =>
  new Request('http://test/', {
    method: body === undefined ? 'GET' : 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const at = (code: string) => ({ params: Promise.resolve({ code }) });

describe('room routes', () => {
  it('creates, joins, saves wishes and shares walks', async () => {
    const host = await (await create(req({ roomName: 'Party', name: 'Aira', pin: '1111' }))).json();
    const code: string = host.view.code;
    const bea = await (await act(req({ type: 'join', name: 'Bea', pin: '2222' }), at(code))).json();

    const saved = await (await act(req({ type: 'setWishes', wishes: [{ title: 'Kite', note: '' }] }, bea.token), at(code))).json();
    expect(saved.view.guests[1].wishes).toEqual([{ title: 'Kite', note: '' }]);
    const anon = await (await GET(req(), at(code))).json();
    expect(anon.view.guests[1].wishes).toEqual([]);

    expect((await act(req({ type: 'setWishes', wishes: [] }), at(code))).status).toBe(401);
    expect((await act(req({ type: 'lock' }, host.token), at(code))).status).toBe(400);
    expect((await act(req(null), at(code))).status).toBe(400);
    expect((await create(req(null))).status).toBe(400);

    const walk = { x: 0, z: 0, tx: 9, tz: 1 };
    expect((await presence(req(walk), at(code))).status).toBe(401);
    expect((await presence(req(walk, 'wrong'), at(code))).status).toBe(401);
    expect((await presence(req({ x: 'a' }, bea.token), at(code))).status).toBe(400);
    expect(await (await presence(req(walk, bea.token), at(code))).json()).toEqual({ moves: [] });
    expect(await (await presence(req({}, host.token), at(code.toLowerCase()))).json()).toEqual({ moves: [{ id: bea.view.me.id, x: 0, z: 0, tx: 4.6, tz: 1 }] });

    await act(req({ type: 'remove', guestId: bea.view.me.id }, host.token), at(code));
    expect(await (await presence(req({}, host.token), at(code))).json()).toEqual({ moves: [] });
    expect((await presence(req(walk, bea.token), at(code))).status).toBe(401);
  });
});
