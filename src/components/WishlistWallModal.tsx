'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useDialog } from '@/lib/useDialog';
import { sanitizeHttpUrl } from '@/lib/url';
import type { PublicGuest, RoomView } from '@/lib/types';

function sweaterHex(num: number) {
  return '#' + (num || 0xc2283a).toString(16).padStart(6, '0');
}

type FilterMode = 'all' | 'posted';

export default function WishlistWallModal({
  view,
  focusGuestId,
  onSelectGuest,
  onClose,
  onEditMine,
  onOpenJoin,
}: {
  view: RoomView;
  focusGuestId: string | null;
  onSelectGuest: (id: string | null) => void;
  onClose: () => void;
  onEditMine: () => void;
  onOpenJoin: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');

  useDialog(root, () => {
    if (focusGuestId) onSelectGuest(null);
    else onClose();
  });

  useEffect(() => {
    closeBtn.current?.focus();
  }, [focusGuestId]);

  const focusedGuest = useMemo<PublicGuest | null>(() => {
    if (!focusGuestId) return null;
    return view.guests.find((g) => g.id === focusGuestId) ?? null;
  }, [focusGuestId, view.guests]);

  const postedTotal = useMemo(
    () => view.guests.filter((g) => g.items.length > 0).length,
    [view.guests]
  );

  const filteredGuests = useMemo(() => {
    const q = query.trim().toLowerCase();
    return view.guests.filter((g) => {
      if (filter === 'posted' && g.items.length === 0) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.items.some(
          (it) =>
            it.title.toLowerCase().includes(q) ||
            it.note.toLowerCase().includes(q)
        )
      );
    });
  }, [view.guests, filter, query]);

  return (
    <div
      ref={root}
      className="wall-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={focusedGuest ? `${focusedGuest.name}'s wishlist` : `${view.name} wishlist blackboard`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="blackboard-frame">
        {/* Top bar inside the blackboard */}
        <div className="bb-top">
          <div className="bb-actions-left">
            {focusedGuest ? (
              <button
                ref={closeBtn}
                type="button"
                className="bb-btn"
                onClick={() => onSelectGuest(null)}
              >
                ← All wishlists
              </button>
            ) : (
              <button
                ref={closeBtn}
                type="button"
                className="bb-btn"
                onClick={onClose}
              >
                ← Back to room
              </button>
            )}
          </div>

          <div className="bb-title-wrap">
            <span className="bb-eyebrow">{view.name}</span>
            <h2>{focusedGuest ? `${focusedGuest.name}'s Wish List` : 'Christmas Wish Blackboard'}</h2>
          </div>

          <div className="bb-actions-right">
            {view.me ? (
              <button type="button" className="bb-btn accent" onClick={() => { onClose(); onEditMine(); }}>
                ✏️ Edit mine
              </button>
            ) : (
              <button type="button" className="bb-btn accent" onClick={() => { onClose(); onOpenJoin(); }}>
                ✨ Post yours
              </button>
            )}
            {focusedGuest && (
              <button type="button" className="bb-btn" onClick={onClose} aria-label="Close blackboard">
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Focused Single-Guest Chalk Card View */}
        {focusedGuest ? (
          <div className="bb-single-wrap">
            <div className="bb-single-card">
              <div className="bb-pin" style={{ backgroundColor: sweaterHex(focusedGuest.sweater) }} aria-hidden="true" />
              <div className="bb-single-head">
                <span className="bb-dot" style={{ backgroundColor: sweaterHex(focusedGuest.sweater) }} aria-hidden="true" />
                <h3>{focusedGuest.name}</h3>
                {view.me?.id === focusedGuest.id && <span className="bb-you-tag">You</span>}
              </div>
              {focusedGuest.items.length === 0 ? (
                <div className="bb-empty-single">
                  <p>No wishes pinned yet — check back soon! 🎄</p>
                  {view.me?.id === focusedGuest.id && (
                    <button type="button" className="btn" onClick={() => { onClose(); onEditMine(); }}>
                      Pin your first wish
                    </button>
                  )}
                </div>
              ) : (
                <ul className="bb-wish-list">
                  {focusedGuest.items.map((item) => {
                    const safeLink = sanitizeHttpUrl(item.link);
                    return (
                      <li key={item.id} className="bb-wish-item">
                        <span className="bb-bullet" aria-hidden="true">✦</span>
                        <div className="bb-wish-body">
                          <div className="bb-wish-title">{item.title}</div>
                          {item.note && <div className="bb-wish-note">{item.note}</div>}
                          {safeLink.ok && safeLink.value && (
                            <a
                              className="bb-wish-link"
                              href={safeLink.value}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                            >
                              View link ↗
                            </a>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {view.budget && (
                <p className="bb-budget-hint">Room budget guide: {view.budget}</p>
              )}
            </div>
          </div>
        ) : (
          /* Full Lobby Blackboard Grid View */
          <>
            <div className="bb-toolbar">
              <div className="bb-filters" role="group" aria-label="Filter wishlists">
                <button
                  type="button"
                  className={'bb-chip' + (filter === 'all' ? ' active' : '')}
                  onClick={() => setFilter('all')}
                >
                  All guests ({view.guests.length})
                </button>
                <button
                  type="button"
                  className={'bb-chip' + (filter === 'posted' ? ' active' : '')}
                  onClick={() => setFilter('posted')}
                >
                  Posted wishlists ({postedTotal})
                </button>
              </div>
              <input
                type="search"
                className="bb-search"
                placeholder="Search name or gift…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search wishlists"
              />
            </div>

            <div className="bb-grid" role="list">
              {filteredGuests.length === 0 ? (
                <div className="bb-empty-grid">
                  <p>No matching guests or wishes found.</p>
                </div>
              ) : (
                filteredGuests.map((g, idx) => {
                  const isMine = view.me?.id === g.id;
                  return (
                    <article
                      key={g.id}
                      role="listitem"
                      className={'bb-card' + (isMine ? ' mine' : '')}
                      style={{ ['--tilt' as string]: `${idx % 2 === 0 ? '-0.8deg' : '0.8deg'}` }}
                    >
                      <button
                        type="button"
                        className="bb-card-hit"
                        onClick={() => onSelectGuest(g.id)}
                        aria-label={`Open ${g.name}'s wishlist`}
                      >
                        <div className="bb-pin" style={{ backgroundColor: sweaterHex(g.sweater) }} aria-hidden="true" />
                        <header className="bb-card-head">
                          <span className="bb-dot" style={{ backgroundColor: sweaterHex(g.sweater) }} aria-hidden="true" />
                          <strong>{g.name}{isMine ? ' (you)' : ''}</strong>
                          <span className="bb-count">
                            {g.items.length} {g.items.length === 1 ? 'item' : 'items'}
                          </span>
                        </header>
                        {g.items.length === 0 ? (
                          <p className="bb-card-empty">No wishes pinned yet.</p>
                        ) : (
                          <ul className="bb-card-items">
                            {g.items.slice(0, 4).map((it) => (
                              <li key={it.id}>
                                <span aria-hidden="true">✦</span>
                                <span>{it.title}</span>
                              </li>
                            ))}
                            {g.items.length > 4 && (
                              <li className="bb-more">+{g.items.length - 4} more…</li>
                            )}
                          </ul>
                        )}
                        <span className="bb-card-cta">Tap to view full card →</span>
                      </button>
                    </article>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* Decorative Chalk Tray at the bottom of the blackboard */}
        <div className="bb-chalk-tray" aria-hidden="true">
          <span className="chalk white" />
          <span className="chalk gold" />
          <span className="chalk berry" />
          <span className="chalk-eraser" />
        </div>
      </div>
    </div>
  );
}
