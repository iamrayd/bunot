'use client';

import { useState } from 'react';
import SharePanel from '@/components/SharePanel';
import { api, saveRoomKey } from '@/lib/client';
import { MAX_ROOM_PASSWORD, type RoomView } from '@/lib/types';

type Props = { code: string; link: string; view: RoomView; token: string | null; onView: (v: RoomView) => void; onClose: () => void };

/** The host's guest list & room settings: who is in the room, room password controls, PIN resets, and removals. */
export default function HostPanel({ code, link, view, token, onView, onClose }: Props) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState('');
  const [pwDraft, setPwDraft] = useState('');

  async function act(body: Parameters<typeof api.act>[2]) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api.act(code, token, body);
      if (body.type === 'setPassword') {
        saveRoomKey(code, res.roomKey);
        setPwDraft('');
        setNotice(body.password ? 'Room password updated!' : 'Room password removed — room is now open.');
      }
      onView(res.view);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false); setConfirmRemove('');
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    const clean = pwDraft.trim();
    if (!clean) {
      setError('Enter a password or click Remove password.');
      return;
    }
    await act({ type: 'setPassword', password: clean });
  }

  const postedCount = view.guests.filter((g) => g.items.length > 0).length;
  return (
    <>
      <h1>Manage room</h1>
      <p>{postedCount} of {view.guests.length} guest{view.guests.length === 1 ? '' : 's'} have pinned wishlists on the blackboard.</p>
      <SharePanel link={link} code={code} roomName={view.name} />

      <form className="host-pw-box" onSubmit={savePassword} noValidate>
        <div className="host-pw-head">
          <strong>{view.hasPassword ? '🔒 Room password is ON' : '🔓 Open room (no password)'}</strong>
        </div>
        <div className="inline">
          <input
            type="password"
            maxLength={MAX_ROOM_PASSWORD}
            autoComplete="new-password"
            placeholder={view.hasPassword ? 'Enter new password…' : 'Set a room password…'}
            value={pwDraft}
            onChange={(e) => setPwDraft(e.target.value)}
            disabled={busy}
            aria-label="Room password"
          />
          <button className="btn ghost" type="submit" disabled={busy || !pwDraft.trim()}>
            {view.hasPassword ? 'Change' : 'Set'}
          </button>
        </div>
        {view.hasPassword && (
          <button
            type="button"
            className="mini"
            disabled={busy}
            onClick={() => act({ type: 'setPassword', password: '' })}
            style={{ marginTop: 4 }}
          >
            Remove room password
          </button>
        )}
      </form>

      <ul className="guestlist">
        {view.guests.map((g) => (
          <li key={g.id}>
            <span className="who">{g.name}{g.isHost ? ' (host)' : ''}</span>
            <span className={'pill' + (g.items.length > 0 ? ' done' : '')}>
              {g.pinReset ? 'New password pending' : g.items.length > 0 ? `${g.items.length} wish${g.items.length === 1 ? '' : 'es'}` : 'No wishes yet'}
            </span>
            {!g.isHost && (
              <span className="acts">
                {!g.pinReset && <button className="mini" type="button" disabled={busy} onClick={() => act({ type: 'resetPin', guestId: g.id })}>Reset password</button>}
                {confirmRemove === g.id
                  ? <button className="mini" type="button" disabled={busy} onClick={() => act({ type: 'remove', guestId: g.id })}>Yes, remove</button>
                  : <button className="mini" type="button" onClick={() => setConfirmRemove(g.id)}>Remove</button>}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="error" role="alert">{error}</p>
      {notice && !error && <p className="wish-ok" role="status">{notice}</p>}
      <div className="btns"><button className="btn ghost" type="button" onClick={onClose}>Back to lodge</button></div>
      <p className="note">Anyone with the room code (and password, if set) can walk around and view the blackboard.</p>
    </>
  );
}
