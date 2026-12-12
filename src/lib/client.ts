import type { RoomSummary, RoomView, WishItem } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(path: string, init: { method?: string; body?: unknown; token?: string | null; roomKey?: string | null } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? 'GET',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
        ...(init.roomKey ? { 'x-room-key': init.roomKey } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'Something went wrong. Try again.');
  return data as T;
}

export type Identity = { name: string; pin: string; sweater: number };

export const api = {
  list: () => call<{ rooms: RoomSummary[] }>('/api/rooms'),
  create: (body: Identity & { roomName: string; exchangeDate: string; budget: string; roomPassword?: string }) =>
    call<{ token: string; roomKey?: string | null; view: RoomView }>('/api/rooms', { method: 'POST', body }),
  view: (code: string, token: string | null) =>
    call<{ view: RoomView }>(`/api/rooms/${code}`, { token, roomKey: loadRoomKey(code) }),
  verifyPassword: (code: string, token: string | null, password: string) =>
    call<{ roomKey: string; view: RoomView }>(`/api/rooms/${code}`, { method: 'POST', token, body: { type: 'verifyPassword', password } }),
  join: (code: string, body: Identity & { roomPassword?: string }) =>
    call<{ token: string; roomKey?: string | null; view: RoomView }>(`/api/rooms/${code}`, { method: 'POST', roomKey: loadRoomKey(code), body: { type: 'join', ...body } }),
  act: (code: string, token: string | null, body: { type: 'remove' | 'resetPin' | 'setWishlist' | 'chat' | 'leave' | 'setPassword' | 'heartWishlist' | 'sendPm'; guestId?: string; threadId?: string; items?: WishItem[]; text?: string; password?: string }) =>
    call<{ roomKey?: string | null; threadId?: string; view: RoomView }>(`/api/rooms/${code}`, { method: 'POST', token, roomKey: loadRoomKey(code), body }),
};

const key = (code: string) => `bunot:${code}`;
export function loadToken(code: string) { try { return localStorage.getItem(key(code)); } catch { return null; } }
export function saveToken(code: string, token: string) { try { localStorage.setItem(key(code), token); } catch { /* private mode */ } }
export function clearToken(code: string) { try { localStorage.removeItem(key(code)); } catch { /* private mode */ } }

const rkey = (code: string) => `bunot:rkey:${code.toUpperCase()}`;
export function loadRoomKey(code: string) { try { return localStorage.getItem(rkey(code)); } catch { return null; } }
export function saveRoomKey(code: string, rk: string | null | undefined) {
  try {
    if (rk) localStorage.setItem(rkey(code), rk);
    else localStorage.removeItem(rkey(code));
  } catch { /* private mode */ }
}
export function clearRoomKey(code: string) { try { localStorage.removeItem(rkey(code)); } catch { /* private mode */ } }

const PROFILE_KEY = 'bunot:profile';
export function loadProfile(): Identity | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<Identity>;
    if (typeof p.name === 'string' && p.name.trim() && typeof p.pin === 'string' && p.pin.trim().length >= 4) {
      return { name: p.name.trim(), pin: p.pin, sweater: typeof p.sweater === 'number' ? p.sweater : 0x2f7d57 };
    }
    return null;
  } catch {
    return null;
  }
}
export function saveProfile(id: Identity) {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(id)); } catch { /* private mode */ }
}

const MUTE_KEY = 'bunot:muted';
export function loadMuted() { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } }
export function saveMuted(muted: boolean) { try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* private mode */ } }

const MUSIC_MUTE_KEY = 'bunot:music-muted';
export function loadMusicMuted() { try { return localStorage.getItem(MUSIC_MUTE_KEY) === '1'; } catch { return false; } }
export function saveMusicMuted(muted: boolean) { try { localStorage.setItem(MUSIC_MUTE_KEY, muted ? '1' : '0'); } catch { /* private mode */ } }

const MUSIC_VOL_KEY = 'bunot:music-volume';
export function loadMusicVolume() { try { const v = localStorage.getItem(MUSIC_VOL_KEY); return v !== null ? parseFloat(v) : 0.4; } catch { return 0.4; } }
export function saveMusicVolume(vol: number) { try { localStorage.setItem(MUSIC_VOL_KEY, String(vol)); } catch { /* private mode */ } }

/** Copies text. Falls back to a hidden text box where the clipboard API is blocked (plain http on a home network). */
export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* try the old way */ }
  try {
    const box = document.createElement('textarea');
    box.value = text;
    box.setAttribute('readonly', '');
    box.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0';
    document.body.appendChild(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  } catch { return false; }
}

export const cleanCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
