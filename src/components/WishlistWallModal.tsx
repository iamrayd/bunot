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
  onHeartGuest,
  onPmGuest,
  onRemoveGuest,
}: {
  view: RoomView;
  focusGuestId: string | null;
  onSelectGuest: (id: string | null) => void;
  onClose: () => void;
  onEditMine: () => void;
  onOpenJoin: () => void;
  onHeartGuest: (guest: PublicGuest) => Promise<void>;
  onPmGuest: (guest: PublicGuest) => void;
  onRemoveGuest?: (guest: PublicGuest) => Promise<void>;
}) {
  const root = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [heartBusy, setHeartBusy] = useState(false);
  const [heartedIds, setHeartedIds] = useState<Record<string, boolean>>({});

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
            <span className="bb-eyebrow">✦ {focusedGuest ? 'WISHLIST' : view.name} ✦</span>
            <h2 className={focusedGuest ? 'bb-chalk-heading' : undefined}>
              {focusedGuest ? (
                <>
                  <svg className="bb-chalk-rays" viewBox="0 0 28 24" width="22" height="19" fill="none" stroke="#f2c14e" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                    <path d="M24 5L14 2M24 12L10 12M24 19L15 22" />
                  </svg>
                  <span>{focusedGuest.name}&apos;s Wish List</span>
                  <svg className="bb-chalk-heart" viewBox="0 0 26 24" width="22" height="20" fill="none" stroke="#eb737b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M13 21s-9-5.6-9-11.5A5 5 0 0 1 13 6a5 5 0 0 1 9 3.5C22 15.4 13 21 13 21z" />
                  </svg>
                </>
              ) : (
                'Christmas Wish Blackboard'
              )}
            </h2>
          </div>

          <div className="bb-actions-right">
            {focusedGuest && (
              <button type="button" className="bb-btn" onClick={onClose} aria-label="Close blackboard">
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Focused Single-Guest Pinned Lined Paper View */}
        {focusedGuest ? (
          <div className="bb-single-wrap">
            <div className="bb-notepad">
              {/* Red pushpin at top-center */}
              <svg className="bb-pushpin" viewBox="0 0 40 44" width="36" height="40" aria-hidden="true">
                <ellipse cx="22" cy="39" rx="7" ry="2.5" fill="rgba(42,20,24,0.22)" />
                <path d="M20 23 L20 38" stroke="#8a7f78" strokeWidth="3" strokeLinecap="round" />
                <ellipse cx="20" cy="18" rx="11" ry="6" fill="#c9353c" />
                <path d="M13 17 L15 7 L26 8 L27 17 Z" fill="#e0484e" />
                <ellipse cx="20.5" cy="7" rx="8.5" ry="4.5" fill="#f06469" />
                <ellipse cx="18" cy="6" rx="3.5" ry="1.5" fill="rgba(255,255,255,0.45)" />
              </svg>

              {/* Coral heart doodle on top-right of the paper */}
              <svg className="bb-paper-doodle" viewBox="0 0 48 36" width="42" height="32" fill="none" stroke="#e97972" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M16 26s-10-6.5-10-13a5.5 5.5 0 0 1 10-3.2A5.5 5.5 0 0 1 26 13c0 6.5-10 13-10 13z" />
                <path d="M33 9l7-4M35 16h9M33 23l7 4" />
              </svg>

              {/* Name written directly on the paper */}
              <div className="bb-notepad-head">
                <span className="bb-dot" style={{ backgroundColor: sweaterHex(focusedGuest.sweater) }} aria-hidden="true" />
                <h3>{focusedGuest.name}&apos;s Wish List</h3>
                {view.me?.id === focusedGuest.id ? (
                  <span className="bb-you-tag">You</span>
                ) : (
                  <div className="bb-wish-actions">
                    <button
                      type="button"
                      className={'bb-wish-action-btn heart' + (heartedIds[focusedGuest.id] ? ' hearted' : '')}
                      disabled={heartBusy}
                      title="Show interest in this wishlist"
                      onClick={async () => {
                        if (!view.me) {
                          onClose();
                          onOpenJoin();
                          return;
                        }
                        setHeartBusy(true);
                        try {
                          await onHeartGuest(focusedGuest);
                          setHeartedIds((prev) => ({ ...prev, [focusedGuest.id]: true }));
                        } finally {
                          setHeartBusy(false);
                        }
                      }}
                    >
                      {heartedIds[focusedGuest.id] ? '♥' : '♡'}
                    </button>
                    <button
                      type="button"
                      className="bb-wish-action-btn pm"
                      title="Send anonymous PM"
                      onClick={() => {
                        if (!view.me) {
                          onClose();
                          onOpenJoin();
                          return;
                        }
                        onPmGuest(focusedGuest);
                      }}
                    >
                      ✉ PM
                    </button>
                    {view.me?.isHost && onRemoveGuest && (
                      <button
                        type="button"
                        className="bb-wish-action-btn"
                        title="Remove wishlist (Host only)"
                        onClick={async () => {
                          await onRemoveGuest(focusedGuest);
                          onSelectGuest(null);
                        }}
                      >
                        🗑 Remove
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Ruled lines with coral bullet dots */}
              <ul className="bb-notepad-lines" aria-label={`${focusedGuest.name}'s wishlist items`}>
                {Array.from({ length: Math.max(5, focusedGuest.items.length) }, (_, idx) => {
                  const item = focusedGuest.items[idx];
                  if (!item) {
                    return (
                      <li key={`empty-${idx}`} className="bb-notepad-line empty" aria-hidden="true">
                        <span className="bb-coral-dot" />
                        <span className="bb-line-text" />
                      </li>
                    );
                  }
                  const safeLink = sanitizeHttpUrl(item.link);
                  return (
                    <li key={item.id} className="bb-notepad-line">
                      <span className="bb-coral-dot" aria-hidden="true" />
                      <div className="bb-line-text">
                        <span className="bb-line-title">{item.title}</span>
                        {item.note && <span className="bb-line-note"> — {item.note}</span>}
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

              {focusedGuest.items.length === 0 && (
                <p className="bb-notepad-empty-hint">
                  No wishes written yet — check back soon! 🎄
                </p>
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
