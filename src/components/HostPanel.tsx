'use client';

import { useState } from 'react';
import SharePanel from '@/components/SharePanel';
import { api } from '@/lib/client';
import type { RoomView } from '@/lib/types';

type Props = { code: string; link: string; view: RoomView; token: string | null; onView: (v: RoomView) => void; onClose: () => void };

/** The host's guest list: who is in the room, how many wishes they pinned, PIN resets, and removals. */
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

  const postedCount = view.guests.filter((g) => g.items.length > 0).length;
  return (
    <>
      <h1>Manage room</h1>
      <p>{postedCount} of {view.guests.length} guest{view.guests.length === 1 ? '' : 's'} have pinned wishlists on the blackboard.</p>
      <SharePanel link={link} code={code} roomName={view.name} />
      <ul className="guestlist">
        {view.guests.map((g) => (
          <li key={g.id}>
            <span className="who">{g.name}{g.isHost ? ' (host)' : ''}</span>
            <span className={'pill' + (g.items.length > 0 ? ' done' : '')}>
              {g.pinReset ? 'New PIN pending' : g.items.length > 0 ? `${g.items.length} wish${g.items.length === 1 ? '' : 'es'}` : 'No wishes yet'}
            </span>
            {!g.isHost && (
              <span className="acts">
                {!g.pinReset && <button className="mini" type="button" disabled={busy} onClick={() => act({ type: 'resetPin', guestId: g.id })}>Reset PIN</button>}
                {confirmRemove === g.id
                  ? <button className="mini" type="button" disabled={busy} onClick={() => act({ type: 'remove', guestId: g.id })}>Yes, remove</button>
                  : <button className="mini" type="button" onClick={() => setConfirmRemove(g.id)}>Remove</button>}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="error" role="alert">{error}</p>
      <div className="btns"><button className="btn ghost" type="button" onClick={onClose}>Back to lodge</button></div>
      <p className="note">Anyone with the room code can walk around and view the blackboard. Use Reset PIN if a guest forgets their PIN.</p>
    </>
  );
}
