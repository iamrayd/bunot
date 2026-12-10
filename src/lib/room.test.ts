import { describe, expect, it } from 'vitest';
import { createRoom, findByToken, joinOrLogin, publicView, removeGuest, resetPin, RoomError, setWishes } from './room';
import { MAX_GUESTS, type Room } from './types';

const NOW = 1_800_000_000_000;

function roomWith(names: string[]) {
  const { room, token } = createRoom('TEST01', { roomName: 'Party', name: names[0], pin: '1111', sweater: 0x2f7d57 }, NOW);
  const tokens: Record<string, string> = { [names[0]]: token };
  for (const name of names.slice(1)) {
    const out = joinOrLogin(room, { name, pin: '2222' }, NOW);
    tokens[name] = out.result!.token;
  }
  return { room, tokens };
}
const idOf = (room: Room, name: string) => room.guests.find((g) => g.name === name)!.id;
const status = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as RoomError).status; } return 0; };
const wishesOf = (room: Room, name: string) => publicView(room, idOf(room, name)).guests.find((g) => g.name === name)!.wishes;

describe('create and join', () => {
  it('creates a room whose first guest is the host with an empty list', () => {
    const { room, tokens } = roomWith(['Aira']);
    expect(room.hostId).toBe(room.guests[0].id);
    expect(room.guests[0].wishes).toEqual([]);
    expect(findByToken(room, tokens.Aira)!.name).toBe('Aira');
    expect(findByToken(room, 'nope')).toBeNull();
    expect(Object.keys(room).sort()).toEqual(['code', 'createdAt', 'guests', 'hostId', 'name']);
  });

  it('rejects bad names, PINs and room names', () => {
    const { room } = roomWith(['Aira']);
    expect(status(() => joinOrLogin(room, { name: '   ', pin: '1234' }, NOW))).toBe(400);
    expect(status(() => joinOrLogin(room, { name: { toString: 1 }, pin: '1234' }, NOW))).toBe(400);
    expect(status(() => joinOrLogin(room, { name: 'Bea', pin: '12a4' }, NOW))).toBe(400);
    expect(status(() => joinOrLogin(room, { name: 'Bea', pin: { toString: 1 } }, NOW))).toBe(400);
    expect(status(() => createRoom('X', { roomName: '', name: 'A', pin: '1234' }, NOW))).toBe(400);
  });

  it('caps names at 20 characters and falls back to a valid sweater', () => {
    const { room } = roomWith(['Aira']);
    joinOrLogin(room, { name: 'Maria Cristina Dela Cruz', pin: '1234', sweater: 42 }, NOW);
    expect(room.guests[1].name).toBe('Maria Cristina Dela');
    expect(room.guests[1].sweater).toBe(0xc2283a);
  });

  it('signs an existing name back in with the right PIN, ignoring case', () => {
    const { room } = roomWith(['Aira', 'Bea']);
    const out = joinOrLogin(room, { name: 'bea', pin: '2222' }, NOW);
    expect(out.error).toBeUndefined();
    expect(room.guests).toHaveLength(2);
    expect(findByToken(room, out.result!.token)!.name).toBe('Bea');
  });

  it('refuses a taken name with the wrong PIN and locks it after 5 tries', () => {
    const { room } = roomWith(['Aira', 'Bea']);
    for (let i = 0; i < 5; i++) expect(joinOrLogin(room, { name: 'Bea', pin: '0000' }, NOW).error!.status).toBe(401);
    expect(joinOrLogin(room, { name: 'Bea', pin: '2222' }, NOW).error!.status).toBe(429);
    expect(joinOrLogin(room, { name: 'Bea', pin: '2222' }, NOW + 5 * 60 * 1000 + 1).error).toBeUndefined();
  });

  it('holds at most 30 guests', () => {
    const { room } = roomWith(Array.from({ length: MAX_GUESTS }, (_, i) => 'g' + i));
    expect(status(() => joinOrLogin(room, { name: 'Late', pin: '1234' }, NOW))).toBe(403);
    expect(joinOrLogin(room, { name: 'g1', pin: '2222' }, NOW).result).toBeTruthy();
  });
});

describe('wishes', () => {
  it('collapses whitespace, caps lengths and drops entries without a title', () => {
    const { room } = roomWith(['Aira', 'Bea']);
    setWishes(room, idOf(room, 'Bea'), [
      { title: '  Warm \n  socks ', note: ' size\t\t8 ' },
      { title: '   ', note: 'orphan note' },
      { title: 'x'.repeat(200), note: 'y'.repeat(200), extra: 'no' },
      { title: 'Mug' },
      null, 'text', 7, { title: { toString: 1 } },
    ]);
    expect(wishesOf(room, 'Bea')).toEqual([
      { title: 'Warm socks', note: 'size 8' },
      { title: 'x'.repeat(40), note: 'y'.repeat(60) },
      { title: 'Mug', note: '' },
    ]);
    setWishes(room, idOf(room, 'Bea'), []);
    expect(wishesOf(room, 'Bea')).toEqual([]);
  });

  it('never cuts an emoji in half', () => {
    const { room } = roomWith(['Aira']);
    setWishes(room, room.hostId, [{ title: 'a'.repeat(39) + '🎁', note: '' }]);
    expect(wishesOf(room, 'Aira')[0].title).toBe('a'.repeat(39));
  });

  it('rejects a non-list, more than 10 wishes, and unknown guests', () => {
    const { room } = roomWith(['Aira']);
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ title: 'w' + i, note: '' }));
    for (const bad of [undefined, null, 'socks', { length: 1 }]) expect(status(() => setWishes(room, room.hostId, bad))).toBe(400);
    expect(status(() => setWishes(room, room.hostId, many(11)))).toBe(400);
    setWishes(room, room.hostId, many(10));
    expect(wishesOf(room, 'Aira')).toHaveLength(10);
    expect(status(() => setWishes(room, 'nobody', []))).toBe(404);
  });

  it('shows wishes only to signed-in guests and never leaks secrets', () => {
    const { room } = roomWith(['Aira', 'Bea']);
    setWishes(room, idOf(room, 'Bea'), [{ title: 'Secret kite', note: '' }]);
    expect(publicView(room, idOf(room, 'Aira')).guests[1].wishes).toEqual([{ title: 'Secret kite', note: '' }]);
    for (const meId of [null, 'stranger']) {
      const view = publicView(room, meId);
      expect(view.me).toBeNull();
      expect(view.guests.map((g) => g.wishes)).toEqual([[], []]);
      expect(JSON.stringify(view)).not.toMatch(/Secret kite/);
    }
    expect(JSON.stringify(publicView(room, room.hostId))).not.toMatch(/pin(Hash|Salt)|token|fails|lockedUntil|nameKey/i);
  });

  it('treats guests saved by the old app as having no wishes, without leaking old fields', () => {
    const { room } = roomWith(['Aira', 'Bea']);
    for (const g of room.guests) { delete g.wishes; Object.assign(g, { pick: 'zzz', wish: 'old hint' }); }
    const view = publicView(room, room.hostId);
    expect(view.guests.map((g) => g.wishes)).toEqual([[], []]);
    expect(JSON.stringify(view)).not.toMatch(/old hint|zzz/);
  });
});

describe('host controls', () => {
  it('removes guests, never the host, and only for the host', () => {
    const { room, tokens } = roomWith(['Aira', 'Bea', 'Carla']);
    expect(status(() => removeGuest(room, room.hostId, room.hostId))).toBe(409);
    expect(status(() => removeGuest(room, idOf(room, 'Bea'), idOf(room, 'Carla')))).toBe(403);
    expect(status(() => removeGuest(room, room.hostId, 'nobody'))).toBe(404);
    removeGuest(room, room.hostId, idOf(room, 'Carla'));
    expect(room.guests.map((g) => g.name)).toEqual(['Aira', 'Bea']);
    expect(findByToken(room, tokens.Carla)).toBeNull();
  });

  it('PIN reset signs the guest out and lets them set a new PIN', () => {
    const { room, tokens } = roomWith(['Aira', 'Bea']);
    expect(status(() => resetPin(room, idOf(room, 'Bea'), room.hostId))).toBe(403);
    resetPin(room, room.hostId, idOf(room, 'Bea'));
    expect(findByToken(room, tokens.Bea)).toBeNull();
    expect(joinOrLogin(room, { name: 'Bea', pin: '9999' }, NOW).result).toBeTruthy();
    expect(joinOrLogin(room, { name: 'Bea', pin: '2222' }, NOW).error!.status).toBe(401);
    expect(joinOrLogin(room, { name: 'Bea', pin: '9999' }, NOW).result).toBeTruthy();
  });
});
