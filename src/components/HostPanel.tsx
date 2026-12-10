'use client';

import { useState } from 'react';
import SharePanel from '@/components/SharePanel';
import { api } from '@/lib/client';
import { type RoomView } from '@/lib/types';

type Props = { code: string; link: string; view: RoomView; token: string | null; onView: (v: RoomView) => void; onClose: () => void };

/** The host's guest list: who is here and the fixes a host can make. */
export default function HostPanel({ code, link, view, token, onView, onClose }: Props) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState('');

  async function act(body: Parameters<typeof api.act>[2]) {
    if (busy) return;
    setBusy(true); setError('');
    try { onView((await api.act(code, token, body)).view); } catch (e) { setError((e as Error).message); }
    setBusy(false); setConfirmRemove('');
  }

  return (
    <>
      <h1>Manage guests</h1>
      <SharePanel link={link} code={code} roomName={view.name} />
      <ul className="guestlist">
        {view.guests.map((g) => (
          <li key={g.id}>
            <span className="who">{g.name}{g.isHost ? ' (host)' : ''}</span>
            <span className="pill">{g.pinReset ? 'New PIN pending' : `${g.wishes.length} wishes`}</span>
            {!g.isHost && (
              <span className="acts">
                {!g.pinReset && <button className="mini" type="button" disabled={busy} onClick={() => act({ type: 'resetPin', guestId: g.id })}>Reset PIN</button>}
                {(confirmRemove === g.id
                  ? <button className="mini" type="button" disabled={busy} onClick={() => act({ type: 'remove', guestId: g.id })}>Yes, remove</button>
                  : <button className="mini" type="button" onClick={() => setConfirmRemove(g.id)}>Remove</button>)}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="error" role="alert">{error}</p>
      <div className="btns"><button className="btn ghost" type="button" onClick={onClose}>Back to my wishlist</button></div>
    </>
  );
}
