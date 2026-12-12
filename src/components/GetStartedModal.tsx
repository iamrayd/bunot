'use client';

import { useRef, useState } from 'react';
import { useDialog } from '@/lib/useDialog';

const STEPS = [
  {
    badge: 'Step 1 of 4',
    icon: '🪪',
    image: '/tutorial/step1.png',
    title: 'Enter your Name & User ID',
    body: 'Start by picking your name, a 4-digit User ID (PIN), and your sweater color. Your User ID works like your password — enter the same Name and User ID on any phone or computer to open your account.',
  },
  {
    badge: 'Step 2 of 4',
    icon: '🏠',
    image: '/tutorial/step2.png',
    title: 'Browse Rooms or Start Your Own',
    body: 'Check the Lobby to see available rooms, join with a room code, or create your own room. Hosts can also add an optional room password before or after creating a room.',
  },
  {
    badge: 'Step 3 of 4',
    icon: '🎅',
    image: '/tutorial/step3.png',
    title: 'Talk to Santa',
    body: 'Once you step into the lodge, walk up to Santa by the fireplace (or click him) to write your Christmas wishlist and pin it to the blackboard.',
  },
  {
    badge: 'Step 4 of 4',
    icon: '📌',
    image: '/tutorial/step4.png',
    title: 'Check the Blackboard & Secret PMs',
    body: 'Open the Blackboard to browse everyone’s wishlists. Tap ♥ to let the room know someone is interested, or tap ✉ PM to ask them questions anonymously!',
  },
] as const;

export default function GetStartedModal({ onClose }: { onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  useDialog(root, onClose);

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  return (
    <div
      ref={root}
      className="tutorial-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="How Secret Santa works"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tutorial-card">
        <div className="tutorial-top">
          <span className="tutorial-badge">{current.badge}</span>
          <button type="button" className="tutorial-skip" onClick={onClose}>
            Skip
          </button>
        </div>

        {current.image ? (
          <img className="tutorial-img" src={current.image} alt={current.title} />
        ) : (
          <div className="tutorial-icon" aria-hidden="true">
            {current.icon}
          </div>
        )}
        <h2 className="tutorial-title">{current.title}</h2>
        <p className="tutorial-body">{current.body}</p>

        <div className="tutorial-dots" aria-hidden="true">
          {STEPS.map((s, i) => (
            <button
              key={s.title}
              type="button"
              className={'tutorial-dot' + (i === step ? ' active' : '')}
              onClick={() => setStep(i)}
              aria-label={`Go to step ${i + 1}`}
            />
          ))}
        </div>

        <div className="tutorial-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={step === 0}
          >
            Back
          </button>
          {isLast ? (
            <button type="button" className="btn" onClick={onClose}>
              Get Started
            </button>
          ) : (
            <button type="button" className="btn" onClick={() => setStep((s) => s + 1)}>
              Next
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
