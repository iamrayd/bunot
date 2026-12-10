'use client';

import { useEffect, useRef, useState } from 'react';
import JoinPanel from '@/components/JoinPanel';
import MyWishlistDrawer from '@/components/MyWishlistDrawer';
import { useDialog } from '@/lib/useDialog';
import type { RoomView } from '@/lib/types';

type SantaStep = 'menu' | 'join' | 'edit';

/**
 * Interactive Santa dialog: walk up to Santa (or tap him) to make a new wishlist
 * or change an existing wishlist. Santa listens and pins it onto the blackboard.
 */
export default function SantaModal({
  code,
  token,
  view,
  initialStep,
  onJoined,
  onView,
  onSaved,
  onOpenBlackboard,
  onClose,
}: {
  code: string;
  token: string | null;
  view: RoomView;
  initialStep?: SantaStep;
  onJoined: (t: string, v: RoomView) => void;
  onView: (v: RoomView) => void;
  onSaved: () => void;
  onOpenBlackboard: () => void;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const [step, setStep] = useState<SantaStep>(initialStep ?? 'menu');

  useDialog(root, () => {
    if (step !== 'menu') setStep('menu');
    else onClose();
  });

  useEffect(() => {
    closeBtn.current?.focus();
  }, [step]);

  const me = view.me;
  const hasWishlist = !!me && me.items.length > 0;

  return (
    <div
      ref={root}
      className="wall-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Talk to Santa"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="santa-dialog">
        <div className="santa-dialog-top">
          {step !== 'menu' ? (
            <button
              ref={closeBtn}
              type="button"
              className="btn ghost"
              onClick={() => setStep('menu')}
            >
              ← Back to Santa
            </button>
          ) : (
            <span className="santa-badge">🎅 Santa&apos;s Armchair</span>
          )}
          <button
            ref={step === 'menu' ? closeBtn : undefined}
            type="button"
            className="btn ghost"
            onClick={onClose}
            aria-label="Close Santa dialog"
          >
            ✕ Close
          </button>
        </div>

        {step === 'join' && !me ? (
          <div className="santa-dialog-body">
            <JoinPanel
              code={code}
              view={view}
              onJoined={(t, v) => {
                onJoined(t, v);
                setStep('menu');
              }}
              onCancel={() => setStep('menu')}
            />
          </div>
        ) : step === 'edit' && me ? (
          <div className="santa-dialog-body">
            <div className="santa-listening">
              <span className="santa-avatar" aria-hidden="true">🎅</span>
              <div>
                <strong>Santa is listening, {me.name}!</strong>
                <p>Add or update your wishes below and I&apos;ll pin them onto the blackboard for everyone to see.</p>
              </div>
            </div>
            <MyWishlistDrawer
              code={code}
              token={token}
              items={me.items}
              onView={onView}
              onSaved={onSaved}
            />
            <div className="btns" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn big"
                style={{ flex: 1 }}
                onClick={() => {
                  onClose();
                  onOpenBlackboard();
                }}
              >
                📌 View on Blackboard
              </button>
            </div>
          </div>
        ) : (
          <div className="santa-dialog-body santa-menu">
            <div className="santa-hero" aria-hidden="true">🎅</div>
            <h2>
              {me
                ? `Ho ho ho, ${me.name}!`
                : 'Ho ho ho! Tell Santa your wishes'}
            </h2>
            <p>
              {me
                ? hasWishlist
                  ? `I have ${me.items.length} wish${me.items.length === 1 ? '' : 'es'} from you on the blackboard. Want to update your list?`
                  : "I'm all ears! Ready to make your Christmas wishlist so everyone in the room can see it?"
                : 'Sign in with your name and 4-digit PIN so I can listen to your wishlist and pin it on the blackboard.'}
            </p>

            <div className="santa-options">
              {!me ? (
                <button
                  type="button"
                  className="btn big"
                  onClick={() => setStep('join')}
                >
                  ✨ Sign in &amp; tell Santa
                </button>
              ) : hasWishlist ? (
                <button
                  type="button"
                  className="btn big"
                  onClick={() => setStep('edit')}
                >
                  ✏️ Change my wishlist ({me.items.length})
                </button>
              ) : (
                <button
                  type="button"
                  className="btn big"
                  onClick={() => setStep('edit')}
                >
                  🎁 Make a wishlist
                </button>
              )}

              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  onClose();
                  onOpenBlackboard();
                }}
              >
                📌 View the Blackboard
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
