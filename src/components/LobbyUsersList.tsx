'use client';

import { useState } from 'react';
import type { PublicGuest } from '@/lib/types';

function sweaterHex(num: number) {
  return '#' + (num || 0xc2283a).toString(16).padStart(6, '0');
}

/**
 * Translucent, low-opacity lobby player list pinned to the top-left under the brand.
 * Clicking a guest opens their wishlist paper on the blackboard.
 */
export default function LobbyUsersList({
  guests,
  myId,
  onSelectGuest,
  onRequestLeave,
}: {
  guests: PublicGuest[];
  myId: string | null;
  onSelectGuest: (guestId: string) => void;
  onRequestLeave: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <aside className={'lobby-users' + (collapsed ? ' collapsed' : '')} aria-label="People in this room">
      <div className="lobby-users-head">
        <button
          type="button"
          className="lobby-users-toggle"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          title={collapsed ? 'Show lobby list' : 'Minimize lobby list'}
        >
          <span>People ({guests.length})</span>
          <span className="lobby-chevron" aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
        </button>
      </div>

      {!collapsed && (
        <>
          <ul className="lobby-users-list">
            {guests.map((g) => {
              const isMe = g.id === myId;
              return (
                <li key={g.id}>
                  <button
                    type="button"
                    className={'lobby-user-row' + (isMe ? ' me' : '')}
                    onClick={() => onSelectGuest(g.id)}
                    title={`View ${g.name}'s wishlist`}
                  >
                    <span
                      className="lobby-user-dot"
                      style={{ backgroundColor: sweaterHex(g.sweater) }}
                      aria-hidden="true"
                    />
                    <span className="lobby-user-name">
                      {g.name}
                      {isMe ? ' (you)' : ''}
                    </span>
                    {g.isHost && <span className="lobby-host-tag" title="Host">★</span>}
                    {g.items.length > 0 && (
                      <span className="lobby-wish-count" title={`${g.items.length} wish${g.items.length === 1 ? '' : 'es'}`}>
                        {g.items.length}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="lobby-users-foot">
            <button
              type="button"
              className="lobby-leave-btn"
              onClick={onRequestLeave}
            >
              Leave room
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
