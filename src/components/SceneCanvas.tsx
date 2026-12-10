'use client';

import { useEffect, useRef, useState } from 'react';
import { createRoomScene, type RoomScene } from '@/scene/roomScene';

type Props = {
  onReady: (scene: RoomScene | null) => void;
  onSelectGuest?: (guestId: string) => void;
  onOpenWall?: (focusGuestId?: string) => void;
  onNearWallChange?: (near: boolean) => void;
  onTalkToSanta?: () => void;
  onNearSantaChange?: (near: boolean) => void;
};

/** Mounts the 3D walkable lodge behind the UI. Must sit inside a positioned, sized parent (.app). */
export default function SceneCanvas({ onReady, onSelectGuest, onOpenWall, onNearWallChange, onTalkToSanta, onNearSantaChange }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  const cbRef = useRef({ onSelectGuest, onOpenWall, onNearWallChange, onTalkToSanta, onNearSantaChange });
  cbRef.current = { onSelectGuest, onOpenWall, onNearWallChange, onTalkToSanta, onNearSantaChange };

  useEffect(() => {
    const c = canvas.current!;
    const root = c.parentElement!;
    // The top bar and optional right/bottom panel float over the room.
    const insets = () => {
      const r = root.getBoundingClientRect();
      const top = root.querySelector('.top')?.getBoundingClientRect();
      const panelEl = root.querySelector('.panel');
      const panel = panelEl ? panelEl.getBoundingClientRect() : null;
      const panelVisible = !!panel && panel.width > 0 && panel.height > 0;
      return {
        top: top ? top.bottom - r.top : 0,
        bottom: panelVisible && window.innerWidth < 900 ? r.bottom - panel.top : 0,
        right: panelVisible && window.innerWidth >= 900 ? r.right - panel.left : 0,
      };
    };
    const scene = createRoomScene({
      root,
      canvas: c,
      labels: labels.current!,
      bubble: bubble.current!,
      insets,
      onSelectGuest: (id) => cbRef.current.onSelectGuest?.(id),
      onOpenWall: (id) => cbRef.current.onOpenWall?.(id),
      onNearWallChange: (near) => cbRef.current.onNearWallChange?.(near),
      onTalkToSanta: () => cbRef.current.onTalkToSanta?.(),
      onNearSantaChange: (near) => cbRef.current.onNearSantaChange?.(near),
    });
    if (!scene) { setFailed(true); return; }
    const ro = new ResizeObserver(() => scene.refit());
    ro.observe(root);
    root.querySelectorAll('.top, .panel').forEach((el) => ro.observe(el));
    onReady(scene);
    return () => { ro.disconnect(); onReady(null); scene.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <canvas ref={canvas} className="scene" aria-label="Cozy 3D Christmas lodge with a wishlist blackboard, Christmas tree, fireplace, and walking guests" />
      <div className="vignette" aria-hidden="true" />
      <div ref={labels} className="labels" aria-hidden="true" />
      <div ref={bubble} className="bubble" aria-hidden="true" />
      {failed && <p className="fallback">Your browser could not draw the 3D room. You can still browse and post on the Wishlist Wall.</p>}
    </>
  );
}
