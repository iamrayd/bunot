'use client';

import { useEffect, useRef, useState } from 'react';
import { createRoomScene, type RoomScene } from '@/scene/roomScene';
import type { Walk } from '@/lib/presence';

type Props = { onReady: (s: RoomScene | null) => void; onFail?: () => void; onBoard?: () => void; onWalk?: (w: Walk) => void };

export default function SceneCanvas(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(props);
  useEffect(() => { latest.current = props; });

  useEffect(() => {
    const c = canvas.current!, root = c.parentElement!;
    const sheet = root.querySelector<HTMLElement>('.sheet');
    const insets = () => {
      const r = root.getBoundingClientRect();
      const top = root.querySelector('.top')?.getBoundingClientRect();
      const s = sheet?.getBoundingClientRect();
      const side = !s || (!!sheet!.querySelector('.panel:not([hidden])') && s.width < r.width * 0.45);
      return { top: top ? top.bottom - r.top : 0, bottom: side ? 0 : Math.max(0, r.bottom - s.top) };
    };
    let scene: RoomScene | null = null;
    try {
      scene = createRoomScene({ root, canvas: c, labels: labels.current!, insets,
        onBoard: () => latest.current.onBoard?.(), onWalk: (w) => latest.current.onWalk?.(w) });
    } catch (e) { console.error(e); }
    if (!scene) { setFailed(true); latest.current.onFail?.(); return; }
    const made = scene;
    const ro = new ResizeObserver(() => made.refit());
    root.querySelectorAll('.top, .sheet').forEach((el) => ro.observe(el));
    latest.current.onReady(made);
    return () => { ro.disconnect(); latest.current.onReady(null); made.dispose(); };
  }, []);

  return (
    <>
      <canvas ref={canvas} className="scene" aria-label="Christmas room with a wishlist billboard" />
      <div ref={labels} className="labels" aria-hidden="true" />
      {failed && <p className="fallback">Your browser could not draw the 3D room. Wishlists still work.</p>}
    </>
  );
}
