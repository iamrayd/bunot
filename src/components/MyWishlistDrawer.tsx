'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import {
  MAX_ITEM_LINK,
  MAX_ITEM_NOTE,
  MAX_ITEM_TITLE,
  MAX_WISH_ITEMS,
  type RoomView,
  type WishItem,
} from '@/lib/types';
import { sanitizeHttpUrl } from '@/lib/url';

/**
 * Lets a signed-in guest build, edit, remove, and pin structured Christmas wishlist items
 * onto the room's blackboard.
 */
export default function MyWishlistDrawer({
  code,
  token,
  items,
  onView,
  onSaved,
}: {
  code: string;
  token: string | null;
  items: WishItem[];
  onView: (v: RoomView) => void;
  onSaved?: () => void;
}) {
  const [draft, setDraft] = useState<WishItem[]>(items);
  const [saved, setSaved] = useState<WishItem[]>(items);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Follow changes made from another device unless the user has unsaved edits here.
  useEffect(() => {
    const incomingJson = JSON.stringify(items);
    const savedJson = JSON.stringify(saved);
    if (incomingJson === savedJson) return;
    if (JSON.stringify(draft) === savedJson) {
      setDraft(items);
    }
    setSaved(items);
  }, [items, saved, draft]);

  async function persist(nextList: WishItem[], successLabel: string) {
    if (busy || !token) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { view } = await api.act(code, token, { type: 'setWishlist', items: nextList });
      const synced = view.me?.items ?? nextList;
      setSaved(synced);
      setDraft(synced);
      onView(view);
      setNotice(successLabel);
      onSaved?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitItem(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = title.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_TITLE);
    const cleanNote = note.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_NOTE);
    if (!cleanTitle) {
      setError('Give your wish item a name (e.g. Cozy wool socks).');
      return;
    }
    const urlCheck = sanitizeHttpUrl(link);
    if (!urlCheck.ok) {
      setError(urlCheck.error);
      return;
    }

    if (!editingId && draft.length >= MAX_WISH_ITEMS) {
      setError(`You can pin up to ${MAX_WISH_ITEMS} items on your wishlist.`);
      return;
    }

    const nextList = editingId
      ? draft.map((it) =>
          it.id === editingId
            ? { ...it, title: cleanTitle, note: cleanNote, link: urlCheck.value, updatedAt: Date.now() }
            : it
        )
      : [
          ...draft,
          {
            id: `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            title: cleanTitle,
            note: cleanNote,
            link: urlCheck.value,
            updatedAt: Date.now(),
          },
        ];

    setTitle('');
    setNote('');
    setLink('');
    setEditingId(null);
    await persist(nextList, editingId ? 'Updated on the blackboard!' : 'Pinned to the blackboard!');
  }

  function startEdit(it: WishItem) {
    setEditingId(it.id);
    setTitle(it.title);
    setNote(it.note);
    setLink(it.link);
    setError('');
    setNotice('');
  }

  function cancelEdit() {
    setEditingId(null);
    setTitle('');
    setNote('');
    setLink('');
    setError('');
  }

  async function removeItem(id: string) {
    if (editingId === id) cancelEdit();
    const nextList = draft.filter((it) => it.id !== id);
    await persist(nextList, 'Removed from your wishlist.');
  }

  return (
    <div className="my-wish">
      <div className="my-wish-head">
        <strong>My Christmas Wishlist</strong>
        <span className="pill">{draft.length}/{MAX_WISH_ITEMS}</span>
      </div>

      <form className="my-wish-form" onSubmit={handleSubmitItem} noValidate>
        <div className="field">
          <label htmlFor="wish-title">{editingId ? 'Edit gift item' : 'Add a gift idea'}</label>
          <input
            id="wish-title"
            type="text"
            maxLength={MAX_ITEM_TITLE}
            placeholder="e.g. Matcha whisk set or Cozy hoodie"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="wish-note">Size / color <span className="opt">optional</span></label>
            <input
              id="wish-note"
              type="text"
              maxLength={MAX_ITEM_NOTE}
              placeholder="e.g. Size M, sage green"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={busy}
            />
          </div>
          <div className="field">
            <label htmlFor="wish-link">Link <span className="opt">optional</span></label>
            <input
              id="wish-link"
              type="text"
              maxLength={MAX_ITEM_LINK}
              placeholder="https://..."
              value={link}
              onChange={(e) => setLink(e.target.value)}
              disabled={busy}
            />
          </div>
        </div>
        <p className="error" role="alert">{error}</p>
        {notice && !error && <p className="wish-ok" role="status">{notice}</p>}
        <div className="btns" style={{ marginTop: 4 }}>
          <button
            className="btn"
            type="submit"
            disabled={busy || (!editingId && draft.length >= MAX_WISH_ITEMS)}
            style={{ flex: 1 }}
          >
            {busy ? 'Pinning…' : editingId ? 'Save changes' : '+ Pin to blackboard'}
          </button>
          {editingId && (
            <button className="btn ghost" type="button" onClick={cancelEdit} disabled={busy}>
              Cancel
            </button>
          )}
        </div>
      </form>

      {draft.length > 0 ? (
        <ul className="my-wish-items">
          {draft.map((it) => {
            const safe = sanitizeHttpUrl(it.link);
            return (
              <li key={it.id} className="my-wish-row">
                <div className="my-wish-info">
                  <strong>✦ {it.title}</strong>
                  {it.note && <small>{it.note}</small>}
                  {safe.ok && safe.value && <small className="my-wish-url">{safe.value}</small>}
                </div>
                <div className="my-wish-acts">
                  <button type="button" className="mini" onClick={() => startEdit(it)} disabled={busy}>Edit</button>
                  <button type="button" className="mini" onClick={() => removeItem(it.id)} disabled={busy}>Remove</button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="hint">Nothing pinned yet. Add an item above so everyone in the room knows what you want!</p>
      )}
    </div>
  );
}
