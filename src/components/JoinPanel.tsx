'use client';

import { useState } from 'react';
import IdentityFields from '@/components/IdentityFields';
import { api, type Identity } from '@/lib/client';
import { SWEATERS, type RoomView } from '@/lib/types';

/** Sit down as a new guest to post a wishlist, or return to a seat with the same name and PIN. */
export default function JoinPanel({
  code,
  view,
  onJoined,
  onCancel,
}: {
  code: string;
  view: RoomView;
  onJoined: (token: string, view: RoomView) => void;
  onCancel?: () => void;
}) {
  const [who, setWho] = useState<Identity>({ name: '', pin: '', sweater: SWEATERS[1] });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!who.name.trim()) { setError('Type your name so everyone knows whose wishlist it is.'); return; }
    if (!/^\d{4}$/.test(who.pin)) { setError('Your PIN needs exactly 4 digits.'); return; }
    setBusy(true); setError('');
    try {
      const { token, view: v } = await api.join(code, who);
      onJoined(token, v);
    } catch (err) {
      setError((err as Error).message); setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <h1>Join {view.name}</h1>
      <p>Sign in with your name and a 4-digit PIN to walk around as yourself and pin your wishlist on the blackboard.</p>
      <IdentityFields idPrefix="join" value={who} onChange={setWho} />
      <p className="error" role="alert">{error}</p>
      <div className="btns">
        <button className="btn" type="submit" disabled={busy} style={{ flex: 1 }}>
          {busy ? 'Joining lodge…' : 'Join & post wishlist'}
        </button>
        {onCancel && (
          <button className="btn ghost" type="button" onClick={onCancel}>
            Keep browsing
          </button>
        )}
      </div>
      <p className="note">Already joined? Enter the same name and PIN to edit your wishlist on any phone.</p>
    </form>
  );
}
