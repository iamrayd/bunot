'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import { api } from '@/lib/client';
import { MAX_WISHES, MAX_WISH_NOTE, MAX_WISH_TITLE, type RoomView, type Wish } from '@/lib/types';

type Props = { code: string; token: string | null; saved: Wish[]; draft: Wish[] | null; setDraft: Dispatch<SetStateAction<Wish[] | null>>; onView: (v: RoomView) => void };

const blank = { title: '', note: '' };

export default function WishlistEditor({ code, token, saved, draft, setDraft, onView }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rows = draft ?? (saved.length ? saved : [blank]);
  const edit = (i: number, patch: Partial<Wish>) => setDraft(rows.map((w, n) => (n === i ? { ...w, ...patch } : w)));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !draft) return;
    const wishes = draft.map((w) => ({ title: w.title.trim(), note: w.note.trim() })).filter((w) => w.title || w.note);
    if (wishes.some((w) => !w.title)) { setError('Every note needs a wish name next to it.'); return; }
    setBusy(true); setError('');
    try {
      onView((await api.act(code, token, { type: 'setWishes', wishes })).view);
      setDraft((now) => (now === draft ? null : now));
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }

  return (
    <form className="wishes" onSubmit={save} noValidate>
      {rows.map((w, i) => (
        <div className="wishrow" key={i}>
          <div>
            <input type="text" maxLength={MAX_WISH_TITLE} aria-label={`Wish ${i + 1}`} placeholder="Wish" value={w.title} onChange={(e) => edit(i, { title: e.target.value })} />
            <input type="text" maxLength={MAX_WISH_NOTE} aria-label={`Note for wish ${i + 1}`} placeholder="Note (optional)" value={w.note} onChange={(e) => edit(i, { note: e.target.value })} />
          </div>
          <button type="button" className="mini" aria-label={`Remove wish ${i + 1}`} onClick={() => setDraft(rows.filter((_, n) => n !== i))}>Remove</button>
        </div>
      ))}
      <p className="error" role="alert">{error}</p>
      <div className="btns">
        <button className="btn ghost" type="button" disabled={rows.length >= MAX_WISHES} onClick={() => setDraft([...rows, blank])}>Add a wish</button>
        <button className="btn" type="submit" disabled={busy || !draft}>{busy ? 'Saving…' : draft ? 'Save' : 'Saved'}</button>
      </div>
    </form>
  );
}
