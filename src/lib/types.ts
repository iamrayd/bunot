export const SWEATERS = [0xc2283a, 0x2f7d57, 0xf2c14e, 0x4f86c6, 0x7b3f8c, 0xf3e2bd] as const;
export const MAX_GUESTS = 30;
export const MAX_NAME = 20;
export const MAX_WISHES = 10;
export const MAX_WISH_TITLE = 40;
export const MAX_WISH_NOTE = 60;
/** Wishes shown on one billboard page. */
export const WISHES_PER_PAGE = 5;

export type Wish = { title: string; note: string };

/** Stored guest. Never sent to a browser as is. */
export type Guest = {
  id: string;
  name: string;
  nameKey: string;
  sweater: number;
  pinSalt: string;
  pinHash: string;
  pinReset: boolean;
  tokenHashes: string[];
  fails: number;
  lockedUntil: number;
  joinedAt: number;
  /** Missing on rooms saved by the old picker app. */
  wishes?: Wish[];
};

export type Room = {
  code: string;
  name: string;
  hostId: string;
  createdAt: number;
  guests: Guest[];
};

export type PublicGuest = {
  id: string; name: string; sweater: number; isHost: boolean; pinReset: boolean;
  /** Empty unless the viewer is signed in to this room. */
  wishes: Wish[];
};

export type RoomView = {
  code: string;
  name: string;
  guests: PublicGuest[];
  me: null | { id: string; name: string; isHost: boolean };
};
