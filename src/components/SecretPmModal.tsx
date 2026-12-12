'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useDialog } from '@/lib/useDialog';
import type { PublicGuest, PublicPmThread, RoomView } from '@/lib/types';

export default function SecretPmModal({
  view,
  initialTargetGuestId,
  onSendPm,
  onClose,
}: {
  view: RoomView;
  initialTargetGuestId: string | null;
  onSendPm: (opts: { targetGuestId?: string; threadId?: string; text: string }) => Promise<string | void>;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  useDialog(root, onClose);

  const threads = view.pmThreads ?? [];
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [targetGuestId, setTargetGuestId] = useState<string | null>(initialTargetGuestId);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');

  // Sync initial selection when opened
  useEffect(() => {
    if (initialTargetGuestId) {
      const existing = threads.find((t) => t.isInitiator && t.peerId === initialTargetGuestId);
      if (existing) {
        setSelectedThreadId(existing.id);
        setTargetGuestId(null);
      } else {
        setSelectedThreadId(null);
        setTargetGuestId(initialTargetGuestId);
      }
    } else if (threads.length > 0 && !selectedThreadId) {
      setSelectedThreadId(threads[0].id);
    }
  }, [initialTargetGuestId, threads, selectedThreadId]);

  const activeThread: PublicPmThread | null = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) ?? null,
    [threads, selectedThreadId]
  );

  const targetGuest: PublicGuest | null = useMemo(
    () => (targetGuestId ? view.guests.find((g) => g.id === targetGuestId) ?? null : null),
    [targetGuestId, view.guests]
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [selectedThreadId, targetGuestId]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setErr('');
    try {
      const tid = await onSendPm({
        threadId: activeThread?.id,
        targetGuestId: activeThread ? undefined : (targetGuestId ?? undefined),
        text,
      });
      setDraft('');
      if (tid && !activeThread) {
        setSelectedThreadId(tid);
        setTargetGuestId(null);
      }
    } catch (error) {
      setErr((error as Error).message || 'Could not send message.');
    } finally {
      setSending(false);
    }
  }

  const activeHeaderLabel = activeThread
    ? activeThread.isInitiator
      ? `To ${activeThread.label} (anonymous)`
      : 'Secret message from ?'
    : targetGuest
    ? `Ask ${targetGuest.name} anonymously`
    : 'Secret Inbox';

  return (
    <div
      ref={root}
      className="pm-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Secret PM Inbox"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="pm-modal">
        {/* Left sidebar: conversation list */}
        <aside className="pm-sidebar" aria-label="Conversations">
          <div className="pm-sidebar-head">
            <span>Inbox</span>
            <button type="button" className="pm-close-mobile" onClick={onClose} aria-label="Close inbox">
              ✕
            </button>
          </div>
          <div className="pm-thread-list">
            {targetGuest && !activeThread && (
              <button
                type="button"
                className="pm-thread-item active"
                onClick={() => {
                  setSelectedThreadId(null);
                  setTargetGuestId(targetGuest.id);
                }}
              >
                <span className="pm-avatar">{targetGuest.name.slice(0, 1).toUpperCase()}</span>
                <span className="pm-thread-name">{targetGuest.name}</span>
              </button>
            )}
            {threads.length === 0 && !targetGuest && (
              <p className="pm-empty-threads">No secret PMs yet. View a wishlist and click PM to ask anonymously!</p>
            )}
            {threads.map((t) => (
              <button
                key={t.id}
                type="button"
                className={'pm-thread-item' + (selectedThreadId === t.id ? ' active' : '')}
                onClick={() => {
                  setSelectedThreadId(t.id);
                  setTargetGuestId(null);
                }}
              >
                <span className="pm-avatar">{t.avatarLabel}</span>
                <span className="pm-thread-name">{t.label}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* Right pane: messages + input */}
        <section className="pm-main">
          <div className="pm-main-head">
            <span>{activeHeaderLabel}</span>
            <button type="button" className="pm-close-btn" onClick={onClose} aria-label="Close inbox">
              ✕
            </button>
          </div>

          <div className="pm-messages">
            {!activeThread && !targetGuest ? (
              <div className="pm-placeholder">
                Select a conversation on the left, or open someone&apos;s wishlist and click <strong>PM</strong> to ask them anonymously.
              </div>
            ) : (
              <>
                {activeThread && activeThread.messages.length === 0 && (
                  <div className="pm-placeholder">Send an anonymous question below!</div>
                )}
                {!activeThread && targetGuest && (
                  <div className="pm-placeholder">
                    Ask <strong>{targetGuest.name}</strong> anything about their wishlist. They&apos;ll only see <strong>?</strong> as your name.
                  </div>
                )}
                {activeThread?.messages.map((m) => (
                  <div key={m.id} className={'pm-bubble-row ' + (m.fromMe ? 'me' : 'them')}>
                    <div className={'pm-bubble ' + (m.fromMe ? 'me' : 'them')}>
                      {m.text}
                    </div>
                  </div>
                ))}
                <div ref={endRef} />
              </>
            )}
          </div>

          {(activeThread || targetGuest) && (
            <form className="pm-compose" onSubmit={handleSend}>
              {err && <p className="pm-err">{err}</p>}
              <div className="pm-compose-row">
                <input
                  ref={inputRef}
                  type="text"
                  className="pm-input"
                  value={draft}
                  maxLength={240}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Write a secret message..."
                  disabled={sending}
                />
                <button
                  type="submit"
                  className="pm-send-btn"
                  disabled={sending || !draft.trim()}
                  aria-label="Send secret message"
                >
                  &gt;
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
