import { checkPin, hashPin, hashToken, newId, newToken } from './auth';
import { MAX_GUESTS, MAX_NAME, MAX_WISHES, MAX_WISH_NOTE, MAX_WISH_TITLE, SWEATERS, type Guest, type Room, type RoomView, type Wish } from './types';

export class RoomError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** What a rule returns: the room to save (if it changed), a result, and optionally an error to raise after saving. */
export type Outcome<T> = { room?: Room; result?: T; error?: RoomError };

const MAX_FAILS = 5;
const LOCKOUT_MS = 5 * 60 * 1000;

const text = (raw: unknown) => (typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '');
/** Collapses whitespace and caps length without leaving half an emoji. */
const clean = (raw: unknown, max: number) => text(raw).replace(/\s+/g, ' ').trim().slice(0, max).replace(/[\uD800-\uDBFF]$/, '').trim();

function validName(raw: unknown) {
  const name = clean(raw, MAX_NAME);
  if (!name) throw new RoomError(400, 'Type your name so Santa knows who you are.');
  return name;
}
function validPin(raw: unknown) {
  const pin = text(raw);
  if (!/^\d{4}$/.test(pin)) throw new RoomError(400, 'Your PIN needs exactly 4 digits.');
  return pin;
}
function validSweater(raw: unknown) {
  const n = Number(raw);
  return (SWEATERS as readonly number[]).includes(n) ? n : SWEATERS[0];
}

function makeGuest(name: string, pin: string, sweater: number, now: number) {
  const { salt, hash } = hashPin(pin);
  const token = newToken();
  const guest: Guest = {
    id: newId(), name, nameKey: name.toLowerCase(), sweater, pinSalt: salt, pinHash: hash, pinReset: false,
    tokenHashes: [hashToken(token)], fails: 0, lockedUntil: 0, joinedAt: now, wishes: [],
  };
  return { guest, token };
}

export type JoinInput = { name?: unknown; pin?: unknown; sweater?: unknown };
export type CreateInput = JoinInput & { roomName?: unknown };

export function createRoom(code: string, input: CreateInput, now: number) {
  const roomName = clean(input.roomName, 40);
  if (!roomName) throw new RoomError(400, 'Give the room a name, like "Team Christmas party".');
  const { guest, token } = makeGuest(validName(input.name), validPin(input.pin), validSweater(input.sweater), now);
  const room: Room = {
    code, name: roomName, hostId: guest.id, createdAt: now, guests: [guest],
  };
  return { room, token };
}

export function findByToken(room: Room, token: string | null | undefined) {
  if (!token) return null;
  const h = hashToken(token);
  return room.guests.find((g) => g.tokenHashes.includes(h)) ?? null;
}

function signIn(guest: Guest) {
  const token = newToken();
  guest.tokenHashes = [...guest.tokenHashes, hashToken(token)].slice(-5);
  guest.fails = 0;
  guest.lockedUntil = 0;
  return token;
}

/** New name: join as a new guest. Existing name: sign back in with its PIN. */
export function joinOrLogin(room: Room, input: JoinInput, now: number): Outcome<{ token: string; guestId: string }> {
  const name = validName(input.name);
  const pin = validPin(input.pin);
  const existing = room.guests.find((g) => g.nameKey === name.toLowerCase());

  if (existing) {
    if (existing.pinReset) {
      const { salt, hash } = hashPin(pin);
      Object.assign(existing, { pinSalt: salt, pinHash: hash, pinReset: false });
      return { room, result: { token: signIn(existing), guestId: existing.id } };
    }
    if (existing.lockedUntil > now) {
      const mins = Math.ceil((existing.lockedUntil - now) / 60000);
      return { error: new RoomError(429, `Too many wrong PINs for this name. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`) };
    }
    if (!checkPin(pin, existing.pinSalt, existing.pinHash)) {
      existing.fails += 1;
      if (existing.fails >= MAX_FAILS) { existing.fails = 0; existing.lockedUntil = now + LOCKOUT_MS; }
      return { room, error: new RoomError(401, `"${existing.name}" is already in this room. If that is you, enter your PIN. If not, use a different name.`) };
    }
    return { room, result: { token: signIn(existing), guestId: existing.id } };
  }

  if (room.guests.length >= MAX_GUESTS) throw new RoomError(403, `This room is full (${MAX_GUESTS} guests).`);
  const { guest, token } = makeGuest(name, pin, validSweater(input.sweater), now);
  room.guests.push(guest);
  return { room, result: { token, guestId: guest.id } };
}

function requireHost(room: Room, actorId: string) {
  if (room.hostId !== actorId) throw new RoomError(403, 'Only the host can do that.');
}
function requireGuest(room: Room, id: unknown) {
  const g = room.guests.find((x) => x.id === id);
  if (!g) throw new RoomError(404, 'That guest is not in this room.');
  return g;
}

export function removeGuest(room: Room, actorId: string, guestId: unknown): Outcome<null> {
  requireHost(room, actorId);
  const g = requireGuest(room, guestId);
  if (g.id === room.hostId) throw new RoomError(409, 'The host cannot be removed.');
  room.guests = room.guests.filter((x) => x.id !== g.id);
  return { room, result: null };
}

export function resetPin(room: Room, actorId: string, guestId: unknown): Outcome<null> {
  requireHost(room, actorId);
  const g = requireGuest(room, guestId);
  Object.assign(g, { pinReset: true, tokenHashes: [], fails: 0, lockedUntil: 0 });
  return { room, result: null };
}

/** A guest replaces their own wishlist. `raw` is untrusted. */
export function setWishes(room: Room, actorId: string, raw: unknown): Outcome<null> {
  const guest = requireGuest(room, actorId);
  if (!Array.isArray(raw)) throw new RoomError(400, 'Send your wishlist as a list.');
  const wishes: Wish[] = raw
    .map((w) => ({ title: clean(w?.title, MAX_WISH_TITLE), note: clean(w?.note, MAX_WISH_NOTE) }))
    .filter((w) => w.title);
  if (wishes.length > MAX_WISHES) throw new RoomError(400, `A wishlist holds at most ${MAX_WISHES} wishes.`);
  guest.wishes = wishes;
  return { room, result: null };
}

export function publicView(room: Room, meId: string | null): RoomView {
  const me = room.guests.find((g) => g.id === meId) ?? null;
  return {
    code: room.code, name: room.name,
    guests: room.guests.map((g) => ({
      id: g.id, name: g.name, sweater: g.sweater, isHost: g.id === room.hostId, pinReset: g.pinReset,
      wishes: me ? (g.wishes ?? []).map(({ title, note }) => ({ title, note })) : [],
    })),
    me: me ? { id: me.id, name: me.name, isHost: me.id === room.hostId } : null,
  };
}
