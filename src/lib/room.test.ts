import { describe, expect, it } from 'vitest';
import { addMessage, createRoom, findByToken, joinOrLogin, leaveRoom, normalizeItems, publicView, removeGuest, resetPin, RoomError, setRoomPassword, setWishlist, verifyRoomPassword } from './room';
import { MAX_WISH_ITEMS, type Room } from './types';
import { sanitizeHttpUrl } from './url';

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

describe('create and join', () => {
  it('creates a room whose first guest is the host', () => {
    const { room, tokens } = roomWith(['Aira']);
    expect(room.hostId).toBe(room.guests[0].id);
    expect(findByToken(room, tokens.Aira)!.name).toBe('Aira');
    expect(findByToken(room, 'nope')).toBeNull();
  });

  it('rejects bad names and PINs', () => {
    const { room } = roomWith(['Aira']);
    expect(status(() => joinOrLogin(room, { name: '   ', pin: '1234' }, NOW))).toBe(400);
    expect(status(() => joinOrLogin(room, { name: 'Bea', pin: '12a4' }, NOW))).toBe(400);
    expect(status(() => createRoom('X', { roomName: '', name: 'A', pin: '1234' }, NOW))).toBe(400);
  });

  it('caps names at 20 characters and falls back to a valid sweater', () => {
    const { room } = roomWith(['Aira']);
    joinOrLogin(room, { name: 'Maria Cristina Dela Cruz', pin: '1234', sweater: 42 }, NOW);
    expect(room.guests[1].name).toBe('Maria Cristina Dela');
    joinOrLogin(room, { name: 'Lola Concepcion', pin: '1234' }, NOW);
    expect(room.guests[2].name).toBe('Lola Concepcion');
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

  it('never leaks secrets in publicView, while exposing wishlists to anyone with the room code', () => {
    const { room } = roomWith(['Aira', 'Bea']);
    setWishlist(room, idOf(room, 'Bea'), [{ id: 'w1', title: 'Warm socks', note: 'Size 8', link: 'https://example.com', updatedAt: NOW }], NOW);
    const anonView = publicView(room, null);
    const json = JSON.stringify(anonView);
    expect(json).not.toMatch(/pinHash|pinSalt|tokenHashes/);
    expect(anonView.me).toBeNull();
    expect(anonView.guests.find((g) => g.name === 'Bea')!.items).toHaveLength(1);
    expect(anonView.guests.find((g) => g.name === 'Bea')!.items[0].title).toBe('Warm socks');
  });
});

describe('wishlists & url safety', () => {
  it('lets a guest set, update, and clear structured wishlist items', () => {
    const { room } = roomWith(['Aira', 'Bea']);
    setWishlist(room, idOf(room, 'Bea'), [
      { id: 'i1', title: '  Cozy   socks  ', note: '  Size   8 ', link: 'example.com/socks', updatedAt: NOW },
    ], NOW);
    const view = publicView(room, idOf(room, 'Bea'));
    expect(view.me!.items).toHaveLength(1);
    expect(view.me!.items[0].title).toBe('Cozy socks');
    expect(view.me!.items[0].note).toBe('Size 8');
    expect(view.me!.items[0].link).toBe('https://example.com/socks');

    setWishlist(room, idOf(room, 'Bea'), [], NOW);
    expect(publicView(room, idOf(room, 'Bea')).me!.items).toEqual([]);
    expect(status(() => setWishlist(room, 'nobody', [], NOW))).toBe(404);
  });

  it('enforces item cap and rejects invalid or unsafe URLs', () => {
    const { room } = roomWith(['Aira']);
    const tooMany = Array.from({ length: MAX_WISH_ITEMS + 1 }, (_, i) => ({ title: `Item ${i}`, note: '', link: '' }));
    expect(status(() => setWishlist(room, idOf(room, 'Aira'), tooMany, NOW))).toBe(400);
    expect(status(() => setWishlist(room, idOf(room, 'Aira'), [{ title: 'Gift', link: 'javascript:alert(1)' }], NOW))).toBe(400);
    expect(status(() => setWishlist(room, idOf(room, 'Aira'), [{ title: 'Gift', link: 'data:text/html,hi' }], NOW))).toBe(400);
    expect(sanitizeHttpUrl('https://shop.example.com/item?id=1').ok).toBe(true);
    expect(sanitizeHttpUrl('javascript:alert(1)').ok).toBe(false);
  });

  it('normalizes legacy single-string wishes and allows joining legacy locked rooms', () => {
    const { room } = roomWith(['Aira', 'Bea']);
    room.locked = true;
    delete room.guests[1].items;
    room.guests[1].wish = 'Vintage mug';
    expect(normalizeItems(room.guests[1])[0].title).toBe('Vintage mug');
    expect(publicView(room, idOf(room, 'Aira')).guests[1].items[0].title).toBe('Vintage mug');
    expect(joinOrLogin(room, { name: 'Carla', pin: '3333' }, NOW).result).toBeTruthy();
  });
});

describe('host controls & chat', () => {
  it('allows only host to remove guests and reset PINs, never removing the host', () => {
    const { room, tokens } = roomWith(['Aira', 'Bea', 'Carla']);
    expect(status(() => removeGuest(room, room.hostId, room.hostId))).toBe(409);
    expect(status(() => removeGuest(room, idOf(room, 'Bea'), idOf(room, 'Carla')))).toBe(403);
    removeGuest(room, room.hostId, idOf(room, 'Carla'));
    expect(room.guests.map((g) => g.name)).toEqual(['Aira', 'Bea']);

    resetPin(room, room.hostId, idOf(room, 'Bea'));
    expect(findByToken(room, tokens.Bea)).toBeNull();
    expect(joinOrLogin(room, { name: 'Bea', pin: '9999' }, NOW).result).toBeTruthy();
  });

  it('posts chat messages and caps history at 60', () => {
    const { room } = roomWith(['Aira', 'Bea']);
    for (let i = 0; i < 65; i++) addMessage(room, idOf(room, 'Bea'), `Message ${i}`, NOW + i);
    const view = publicView(room, null);
    expect(view.messages).toHaveLength(60);
    expect(view.messages[0].text).toBe('Message 5');
    expect(view.messages[59].text).toBe('Message 64');
  });

  it('removes a guest on leave and transfers host if the host leaves', () => {
    const { room } = roomWith(['Aira', 'Bea', 'Carla']);
    leaveRoom(room, idOf(room, 'Carla'));
    expect(room.guests.map((g) => g.name)).toEqual(['Aira', 'Bea']);
    leaveRoom(room, room.hostId);
    expect(room.guests.map((g) => g.name)).toEqual(['Bea']);
    expect(room.hostId).toBe(idOf(room, 'Bea'));
  });

  it('supports setting, verifying, changing, and removing room passwords', () => {
    const { room, roomKey } = createRoom('PWROOM', { roomName: 'Secret', name: 'Host', pin: '1111', roomPassword: 'santa' }, NOW);
    expect(roomKey).toBeTruthy();
    expect(publicView(room, null).lockedOut).toBe(true);
    expect(publicView(room, null).guests).toEqual([]);
    expect(publicView(room, null, roomKey).lockedOut).toBeUndefined();
    expect(status(() => verifyRoomPassword(room, 'wrong'))).toBe(401);
    const verifiedKey = verifyRoomPassword(room, 'santa');
    expect(verifiedKey).toBe(roomKey);

    const nextKey = setRoomPassword(room, room.hostId, 'rudolph').result!;
    expect(nextKey).not.toBe(roomKey);
    expect(publicView(room, null, roomKey).lockedOut).toBe(true);
    expect(publicView(room, null, nextKey).lockedOut).toBeUndefined();

    setRoomPassword(room, room.hostId, '');
    expect(publicView(room, null).hasPassword).toBe(false);
    expect(publicView(room, null).lockedOut).toBeUndefined();
  });
});
