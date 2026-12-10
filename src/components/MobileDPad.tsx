'use client';

import { useRef } from 'react';

type Props = {
  onMove: (dx: number, dz: number) => void;
  hidden?: boolean;
};

/**
 * Touch-friendly 4-way walking pad for mobile and tablet players.
 * Uses Pointer Events with pointer capture so sliding a thumb never drops input or scrolls the page.
 */
export default function MobileDPad({ onMove, hidden }: Props) {
  const activeVec = useRef<{ dx: number; dz: number }>({ dx: 0, dz: 0 });

  if (hidden) return null;

  function press(dx: number, dz: number) {
    return (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch { /* ignore */ }
      activeVec.current = { dx, dz };
      onMove(dx, dz);
    };
  }

  function release(e: React.PointerEvent<HTMLButtonElement>) {
    e.preventDefault();
    activeVec.current = { dx: 0, dz: 0 };
    onMove(0, 0);
  }

  return (
    <div className="dpad" role="group" aria-label="Walk controls">
      <div />
      <button
        type="button"
        className="dpad-btn"
        aria-label="Walk forward"
        onPointerDown={press(0, -1)}
        onPointerUp={release}
        onPointerCancel={release}
      >
        ▲
      </button>
      <div />
      <button
        type="button"
        className="dpad-btn"
        aria-label="Walk left"
        onPointerDown={press(-1, 0)}
        onPointerUp={release}
        onPointerCancel={release}
      >
        ◀
      </button>
      <div className="dpad-center" aria-hidden="true">WALK</div>
      <button
        type="button"
        className="dpad-btn"
        aria-label="Walk right"
        onPointerDown={press(1, 0)}
        onPointerUp={release}
        onPointerCancel={release}
      >
        ▶
      </button>
      <div />
      <button
        type="button"
        className="dpad-btn"
        aria-label="Walk backward"
        onPointerDown={press(0, 1)}
        onPointerUp={release}
        onPointerCancel={release}
      >
        ▼
      </button>
      <div />
    </div>
  );
}
