import { checkPin, hashPin, hashToken, newId, newToken, roomAccessKey } from './auth';
import {
  MAX_GUESTS,
  MAX_ITEM_NOTE,
  MAX_ITEM_TITLE,
  MAX_NAME,
  MAX_ROOM_PASSWORD,
  MAX_WISH_ITEMS,
  SWEATERS,
  type ChatMessage,
  type Guest,
  type PublicPmThread,
  type Room,
  type RoomView,
  type WishItem,
} from './types';
import { sanitizeHttpUrl } from './url';

export class RoomError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** What a rule returns: the room to save (if it changed), a result, and optionally an error to raise after saving. */
export type Outcome<T> = { room?: Room; result?: T; error?: RoomError };

const MAX_FAILS = 5;
const LOCKOUT_MS = 5 * 60 * 1000;

const clean = (raw: unknown, max: number) => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, max).trim();

function validName(raw: unknown) {
  const name = clean(raw, MAX_NAME);
  if (!name) throw new RoomError(400, 'Type your name so everyone knows whose wishlist it is.');
  return name;
}
function validPin(raw: unknown) {
  const pin = String(raw ?? '').trim().slice(0, 32);
  if (pin.length < 4) throw new RoomError(400, 'Your password needs at least 4 characters.');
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
    id: newId(),
    name,
    nameKey: name.toLowerCase(),
    sweater,
    pinSalt: salt,
    pinHash: hash,
    pinReset: false,
    tokenHashes: [hashToken(token)],
    fails: 0,
    lockedUntil: 0,
    joinedAt: now,
    items: [],
  };
  return { guest, token };
}

/** Normalizes legacy single-string wishes and ensures safe WishItem arrays. */
export function normalizeItems(guest: Pick<Guest, 'items' | 'wish' | 'joinedAt'>): WishItem[] {
  if (Array.isArray(guest.items)) {
    return guest.items
      .map((it) => {
        const title = clean(it?.title, MAX_ITEM_TITLE);
        if (!title) return null;
        const urlCheck = sanitizeHttpUrl(it?.link ?? '');
        return {
          id: typeof it?.id === 'string' && it.id ? it.id : 'item',
          title,
          note: clean(it?.note ?? '', MAX_ITEM_NOTE),
          link: urlCheck.ok ? urlCheck.value : '',
          updatedAt: typeof it?.updatedAt === 'number' ? it.updatedAt : (guest.joinedAt || 0),
        };
      })
      .filter((x): x is WishItem => x !== null)
      .slice(0, MAX_WISH_ITEMS);
  }
  const legacy = clean(guest.wish ?? '', MAX_ITEM_TITLE);
  if (legacy) {
    return [{ id: 'legacy', title: legacy, note: '', link: '', updatedAt: guest.joinedAt || 0 }];
  }
  return [];
}

export type JoinInput = { name?: unknown; pin?: unknown; sweater?: unknown; roomPassword?: unknown };
export type CreateInput = JoinInput & { roomName?: unknown; exchangeDate?: unknown; budget?: unknown };

function cleanPassword(raw: unknown) {
  return String(raw ?? '').trim().slice(0, MAX_ROOM_PASSWORD);
}

export function hasRoomAccess(room: Room, meId: string | null, roomKey: string | null | undefined): boolean {
  if (!room.passwordHash) return true;
  if (meId && room.guests.some((g) => g.id === meId)) return true;
  if (!roomKey) return false;
  return roomKey === roomAccessKey(room.code, room.passwordHash);
}

export function verifyRoomPassword(room: Room, rawPassword: unknown): string {
  if (!room.passwordHash || !room.passwordSalt) return '';
  const pw = cleanPassword(rawPassword);
  if (!pw || !checkPin(pw, room.passwordSalt, room.passwordHash)) {
    throw new RoomError(401, 'Incorrect room password.');
  }
  return roomAccessKey(room.code, room.passwordHash);
}

export function createRoom(code: string, input: CreateInput, now: number) {
  const roomName = clean(input.roomName, 40);
  if (!roomName) throw new RoomError(400, 'Give the room a name, like "Reyes family Christmas".');
  const exchangeDate = clean(input.exchangeDate, 10);
  if (exchangeDate && !/^\d{4}-\d{2}-\d{2}$/.test(exchangeDate)) throw new RoomError(400, 'Pick a valid Christmas date.');
  const { guest, token } = makeGuest(validName(input.name), validPin(input.pin), validSweater(input.sweater), now);
  const pw = cleanPassword(input.roomPassword);
  const pwHash = pw ? hashPin(pw) : null;
  const room: Room = {
    code,
    name: roomName,
    exchangeDate,
    budget: clean(input.budget, 20),
    hostId: guest.id,
    createdAt: now,
    guests: [guest],
    messages: [],
    ...(pwHash ? { passwordSalt: pwHash.salt, passwordHash: pwHash.hash } : {}),
  };
  const roomKey = pwHash ? roomAccessKey(code, pwHash.hash) : null;
  return { room, token, roomKey };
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
export function joinOrLogin(room: Room, input: JoinInput, now: number, roomKey?: string | null): Outcome<{ token: string; guestId: string; roomKey: string | null }> {
  if (room.passwordHash && !hasRoomAccess(room, null, roomKey)) {
    verifyRoomPassword(room, input.roomPassword);
  }
  const derivedKey = room.passwordHash ? roomAccessKey(room.code, room.passwordHash) : null;
  const name = validName(input.name);
  const pin = validPin(input.pin);
  const existing = room.guests.find((g) => g.nameKey === name.toLowerCase());

  if (existing) {
    if (existing.pinReset) {
      const { salt, hash } = hashPin(pin);
      Object.assign(existing, { pinSalt: salt, pinHash: hash, pinReset: false });
      return { room, result: { token: signIn(existing), guestId: existing.id, roomKey: derivedKey } };
    }
    if (existing.lockedUntil > now) {
      const mins = Math.ceil((existing.lockedUntil - now) / 60000);
      return { error: new RoomError(429, `Too many wrong PINs for this name. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`) };
    }
    if (!checkPin(pin, existing.pinSalt, existing.pinHash)) {
      existing.fails += 1;
      if (existing.fails >= MAX_FAILS) { existing.fails = 0; existing.lockedUntil = now + LOCKOUT_MS; }
      return { room, error: new RoomError(401, `"${existing.name}" is already in this room. If that is you, enter your password. If not, use a different name.`) };
    }
    return { room, result: { token: signIn(existing), guestId: existing.id, roomKey: derivedKey } };
  }

  if (room.guests.length >= MAX_GUESTS) throw new RoomError(403, `This room is full (${MAX_GUESTS} guests).`);
  const { guest, token } = makeGuest(name, pin, validSweater(input.sweater), now);
  room.guests.push(guest);
  return { room, result: { token, guestId: guest.id, roomKey: derivedKey } };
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

/** Host can set, change, or clear (empty string) the room password after creation. */
export function setRoomPassword(room: Room, actorId: string, rawPassword: unknown): Outcome<string | null> {
  requireHost(room, actorId);
  const pw = cleanPassword(rawPassword);
  if (!pw) {
    delete room.passwordSalt;
    delete room.passwordHash;
    return { room, result: null };
  }
  const { salt, hash } = hashPin(pw);
  room.passwordSalt = salt;
  room.passwordHash = hash;
  return { room, result: roomAccessKey(room.code, hash) };
}

/** Allows a signed-in guest to leave the room. Transfers host if the host leaves while others remain. */
export function leaveRoom(room: Room, actorId: string): Outcome<null> {
  const g = requireGuest(room, actorId);
  if (g.items && g.items.length > 0) {
    // Keep the guest and their wishlist on the blackboard; just sign out this device.
    g.tokenHashes = [];
    return { room, result: null };
  }
  const remaining = room.guests.filter((x) => x.id !== g.id);
  if (g.id === room.hostId && remaining.length > 0) {
    room.hostId = remaining[0].id;
  }
  room.guests = remaining;
  return { room, result: null };
}

/** A signed-in guest replaces their structured wishlist items posted to the room wall. */
export function setWishlist(room: Room, actorId: string, rawItems: unknown, now = Date.now()): Outcome<WishItem[]> {
  const g = requireGuest(room, actorId);
  if (!Array.isArray(rawItems)) throw new RoomError(400, 'Wishlist items must be a list.');
  if (rawItems.length > MAX_WISH_ITEMS) {
    throw new RoomError(400, `You can pin up to ${MAX_WISH_ITEMS} items on your wishlist.`);
  }

  const next: WishItem[] = rawItems.map((entry, idx) => {
    const item = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const title = clean(item.title, MAX_ITEM_TITLE);
    if (!title) throw new RoomError(400, `Item #${idx + 1} needs a title.`);
    const note = clean(item.note ?? '', MAX_ITEM_NOTE);
    const linkCheck = sanitizeHttpUrl(item.link ?? '');
    if (!linkCheck.ok) throw new RoomError(400, linkCheck.error);
    const id = typeof item.id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(item.id) ? item.id : newId();
    return {
      id,
      title,
      note,
      link: linkCheck.value,
      updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : now,
    };
  });

  g.items = next;
  delete g.wish;
  return { room, result: next };
}

/** A signed-in guest posts a message to the room chat. Keeps the last 60 messages. */
export function addMessage(room: Room, actorId: string, rawText: unknown, now = Date.now()): Outcome<ChatMessage> {
  const g = requireGuest(room, actorId);
  const text = clean(rawText, 140);
  if (!text) throw new RoomError(400, 'Type a message to send.');
  const msg: ChatMessage = {
    id: newId(),
    senderId: g.id,
    senderName: g.name,
    senderSweater: g.sweater,
    text,
    createdAt: now,
  };
  room.messages = (room.messages || []).concat(msg).slice(-60);
  return { room, result: msg };
}

export function publicView(room: Room, meId: string | null, roomKey?: string | null): RoomView {
  const hasPassword = !!room.passwordHash;
  const unlocked = hasRoomAccess(room, meId, roomKey);
  if (!unlocked) {
    return {
      code: room.code,
      name: room.name,
      exchangeDate: room.exchangeDate,
      budget: room.budget,
      hasPassword: true,
      lockedOut: true,
      guests: [],
      messages: [],
      me: null,
    };
  }
  const me = room.guests.find((g) => g.id === meId) ?? null;
  const guests = room.guests.map((g) => ({
    id: g.id,
    name: g.name,
    sweater: g.sweater,
    isHost: g.id === room.hostId,
    pinReset: g.pinReset,
    items: normalizeItems(g),
  }));
  const mePublic = me ? guests.find((g) => g.id === me.id) ?? null : null;
  const pmThreads: PublicPmThread[] = me
    ? (room.pmThreads ?? [])
        .filter((t) => t.initiatorId === me.id || t.recipientId === me.id)
        .map((t) => {
          const isInitiator = t.initiatorId === me.id;
          const recipient = guests.find((g) => g.id === t.recipientId);
          const label = isInitiator ? (recipient?.name ?? 'Guest') : '?';
          const avatarLabel = isInitiator ? label.slice(0, 1).toUpperCase() : '?';
          return {
            id: t.id,
            peerId: isInitiator ? t.recipientId : null,
            label,
            avatarLabel,
            isInitiator,
            updatedAt: t.updatedAt,
            messages: t.messages.map((m) => ({
              id: m.id,
              fromMe: m.senderId === me.id,
              text: m.text,
              createdAt: m.createdAt,
            })),
          };
        })
        .sort((a, b) => b.updatedAt - a.updatedAt)
    : [];

  return {
    code: room.code,
    name: room.name,
    exchangeDate: room.exchangeDate,
    budget: room.budget,
    hasPassword,
    guests,
    messages: room.messages ?? [],
    pmThreads,
    me: mePublic ? {
      id: mePublic.id,
      name: mePublic.name,
      sweater: mePublic.sweater,
      isHost: mePublic.isHost,
      items: mePublic.items,
    } : null,
  };
}

export function heartWishlist(room: Room, me: Guest, targetGuestId: string): void {
  const target = room.guests.find((g) => g.id === targetGuestId);
  if (!target) throw new Error('Guest not found.');
  if (target.id === me.id) throw new Error('You cannot heart your own wishlist.');
  room.messages = room.messages ?? [];
  room.messages.push({
    id: newId(),
    senderId: 'system',
    senderName: 'Wishlist',
    senderSweater: 0xf2c14e,
    text: `Someone is interested in ${target.name}'s wishlist!`,
    createdAt: Date.now(),
  });
  if (room.messages.length > 80) {
    room.messages = room.messages.slice(-80);
  }
}

export function sendPm(
  room: Room,
  me: Guest,
  opts: { targetGuestId?: string; threadId?: string; text: string }
): string {
  const text = (opts.text ?? '').trim().slice(0, 240);
  if (!text) throw new Error('Message cannot be empty.');
  room.pmThreads = room.pmThreads ?? [];

  let thread = opts.threadId
    ? room.pmThreads.find((t) => t.id === opts.threadId && (t.initiatorId === me.id || t.recipientId === me.id))
    : undefined;

  if (!thread) {
    if (!opts.targetGuestId) throw new Error('Recipient not found.');
    if (opts.targetGuestId === me.id) throw new Error('You cannot PM yourself.');
    const target = room.guests.find((g) => g.id === opts.targetGuestId);
    if (!target) throw new Error('Recipient not found.');
    thread = room.pmThreads.find(
      (t) => t.initiatorId === me.id && t.recipientId === target.id
    );
    if (!thread) {
      thread = {
        id: newId(),
        initiatorId: me.id,
        recipientId: target.id,
        updatedAt: Date.now(),
        messages: [],
      };
      room.pmThreads.push(thread);
    }
  }

  const now = Date.now();
  thread.messages.push({
    id: newId(),
    senderId: me.id,
    text,
    createdAt: now,
  });
  if (thread.messages.length > 80) {
    thread.messages = thread.messages.slice(-80);
  }
  thread.updatedAt = now;
  return thread.id;
}
