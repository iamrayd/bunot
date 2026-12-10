'use client';

import { useState } from 'react';
import IdentityFields from '@/components/IdentityFields';
import { api, type Identity } from '@/lib/client';
import { SWEATERS, type RoomView } from '@/lib/types';

/** Sit down as a new guest, or return to a seat with the same name and PIN. */
export default function JoinPanel({ code, onJoined }: { code: string; onJoined: (token: string, view: RoomView) => void }) {
  const [who, setWho] = useState<Identity>({ name: '', pin: '', sweater: SWEATERS[1] });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!who.name.trim()) { setError('Type your name so everyone knows who you are.'); return; }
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
      <p>Already joined? The same name and PIN bring you back.</p>
      <IdentityFields idPrefix="join" value={who} onChange={setWho} />
      <p className="error" role="alert">{error}</p>
      <button className="btn" type="submit" disabled={busy}>{busy ? 'Finding your seat…' : 'Join the room'}</button>
      <p className="note">Choose a PIN you will remember. Your name and PIN open your seat on any phone.</p>
    </form>
  );
}
