'use client';

import { useRef, useState } from 'react';

type Props = {
  onMove: (dx: number, dz: number) => void;
  hidden?: boolean;
};

const MAX_RADIUS = 34;
const DEADZONE = 0.14;

/**
 * Virtual analog joystick for mobile, tablet, and iPad players.
 * Supports 360-degree walking via Pointer Events with pointer capture.
 */
export default function TouchJoystick({ onMove, hidden }: Props) {
  const baseRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [active, setActive] = useState(false);

  if (hidden) return null;

  function updateFromPointer(clientX: number, clientY: number) {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      dx = (dx / dist) * MAX_RADIUS;
      dy = (dy / dist) * MAX_RADIUS;
    }
    setOffset({ x: dx, y: dy });

    const normX = dx / MAX_RADIUS;
    const normZ = dy / MAX_RADIUS;
    const mag = Math.hypot(normX, normZ);
    if (mag < DEADZONE) {
      onMove(0, 0);
    } else {
      onMove(normX, normZ);
    }
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    pointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch { /* ignore */ }
    setActive(true);
    updateFromPointer(e.clientX, e.clientY);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateFromPointer(e.clientX, e.clientY);
  }

  function handlePointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    if (pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    pointerIdRef.current = null;
    setActive(false);
    setOffset({ x: 0, y: 0 });
    onMove(0, 0);
  }

  return (
    <div
      ref={baseRef}
      className={'joystick' + (active ? ' active' : '')}
      role="application"
      aria-label="Walk joystick"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    >
      <span className="joystick-dir n" aria-hidden="true">▲</span>
      <span className="joystick-dir s" aria-hidden="true">▼</span>
      <span className="joystick-dir w" aria-hidden="true">◀</span>
      <span className="joystick-dir e" aria-hidden="true">▶</span>
      <div
        className="joystick-knob"
        style={{
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
        aria-hidden="true"
      />
    </div>
  );
}
