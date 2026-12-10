export type SceneGuest = {
  id: string;
  name: string;
  sweater: number;
  itemsCount: number;
  topWish?: string;
};

export type RoomScene = {
  setGuests(list: SceneGuest[], meId: string | null): void;
  setGuestPosition(id: string, x: number, z: number, face: number): void;
  setMoveInput(dx: number, dz: number): void;
  getMyPose(): { id: string; x: number; z: number; face: number } | null;
  setHighlightedGuest(id: string | null): void;
  burst(id: string): void;
  say(text: string, seconds?: number): void;
  hush(): void;
  refit(): void;
  dispose(): void;
};

export function createRoomScene(els: {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  labels: HTMLElement;
  bubble: HTMLElement;
  insets?: () => { top: number; bottom: number; right?: number };
  onSelectGuest?: (guestId: string) => void;
  onOpenWall?: (focusGuestId?: string) => void;
  onNearWallChange?: (near: boolean) => void;
  onTalkToSanta?: () => void;
  onNearSantaChange?: (near: boolean) => void;
}): RoomScene | null;
