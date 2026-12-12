export const SWEATERS = [0xc2283a, 0x2f7d57, 0xf2c14e, 0x4f86c6, 0x7b3f8c, 0xf3e2bd] as const;
export const MAX_GUESTS = 30;
export const MAX_NAME = 20;
export const MAX_WISH_ITEMS = 12;
export const MAX_ITEM_TITLE = 60;
export const MAX_ITEM_NOTE = 120;
export const MAX_ROOM_PASSWORD = 32;
export { MAX_ITEM_LINK } from './url';

export type WishItem = {
  id: string;
  title: string;
  note: string;
  link: string;
  updatedAt: number;
};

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
  /** Structured wishlist items posted to the room blackboard. */
  items?: WishItem[];
  /** Legacy fields preserved only so older stored rooms deserialize cleanly. */
  pick?: string | null;
  wish?: string;
};

export type ChatMessage = {
  id: string;
  senderId: string;
  senderName: string;
  senderSweater: number;
  text: string;
  createdAt: number;
};

export type PmMessage = {
  id: string;
  senderId: string;
  text: string;
  createdAt: number;
};

export type PmThread = {
  id: string;
  initiatorId: string;
  recipientId: string;
  updatedAt: number;
  messages: PmMessage[];
};

export type PublicPmMessage = {
  id: string;
  fromMe: boolean;
  text: string;
  createdAt: number;
};

export type PublicPmThread = {
  id: string;
  /** Only populated when `isInitiator` is true; null for the recipient so the sender stays anonymous. */
  peerId: string | null;
  label: string;
  avatarLabel: string;
  isInitiator: boolean;
  updatedAt: number;
  messages: PublicPmMessage[];
};

export type Room = {
  code: string;
  name: string;
  exchangeDate: string;
  budget: string;
  hostId: string;
  createdAt: number;
  guests: Guest[];
  messages?: ChatMessage[];
  pmThreads?: PmThread[];
  passwordSalt?: string;
  passwordHash?: string;
  /** Legacy field ignored in wishlist-wall mode. */
  locked?: boolean;
};

export type PublicGuest = {
  id: string;
  name: string;
  sweater: number;
  isHost: boolean;
  pinReset: boolean;
  items: WishItem[];
};

export type RoomSummary = {
  code: string;
  name: string;
  guestCount: number;
  maxGuests: number;
  wishCount: number;
  hostName: string;
  hasPassword: boolean;
};

export type RoomView = {
  code: string;
  name: string;
  exchangeDate: string;
  budget: string;
  hasPassword: boolean;
  lockedOut?: boolean;
  guests: PublicGuest[];
  messages: ChatMessage[];
  pmThreads?: PublicPmThread[];
  me: null | {
    id: string;
    name: string;
    sweater: number;
    isHost: boolean;
    items: WishItem[];
  };
};
