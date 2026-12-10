import type { Wish } from '@/lib/types';
import type { Walk } from '@/lib/presence';

export type SceneGuest = { id: string; name: string; sweater: number };

export type BoardContent =
  /** The sign as seen from the room. The camera stays on the room. */
  | { open: false; title: string; subtitle: string }
  /** The camera zooms to the billboard. `wishes` holds one page. */
  | { open: true; title: string; wishes: Wish[]; footer: string };

export type RoomScene = {
  /** Sync the people standing in the room. `meId` is the one this browser controls. */
  setGuests(list: SceneGuest[], meId: string | null): void;
  /** Another guest reported where they are and where they are heading. Ignored for `meId` and unknown ids. */
  moveGuest(id: string, walk: Walk): void;
  setBoard(content: BoardContent): void;
  /** Re-frame the camera, e.g. after the UI covering the room changed size. */
  refit(): void;
  dispose(): void;
};

export function createRoomScene(els: {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  /** Container for the name labels. */
  labels: HTMLElement;
  /** Pixels of the root covered by UI at the top and bottom. */
  insets?: () => { top: number; bottom: number };
  /** The player reached or tapped the billboard (immediately when there is no `meId`). */
  onBoard?: () => void;
  /** The player's own walk changed. Throttled to at most about 5 per second while walking. */
  onWalk?: (walk: Walk) => void;
}): RoomScene | null;
