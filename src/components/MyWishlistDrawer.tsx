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

type DraftRow = {
  id: string;
  title: string;
  note: string;
  link: string;
  updatedAt: number;
  showExtra?: boolean;
};

function makeEmptyRow(): DraftRow {
  return {
    id: `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: '',
    note: '',
    link: '',
    updatedAt: Date.now(),
    showExtra: false,
  };
}

function buildRows(items: WishItem[]): DraftRow[] {
  const mapped: DraftRow[] = items.map((it) => ({
    id: it.id,
    title: it.title,
    note: it.note,
    link: it.link,
    updatedAt: it.updatedAt,
    showExtra: false,
  }));
  // Always show at least 3 pill slots (or 1 spare '+' slot after existing items, up to MAX_WISH_ITEMS)
  if (mapped.length < 3) {
    while (mapped.length < 3) mapped.push(makeEmptyRow());
  } else if (mapped.length < MAX_WISH_ITEMS) {
    mapped.push(makeEmptyRow());
  }
  return mapped;
}

/**
 * Simple pill-row wishlist editor:
 * stacked '+' pill inputs and a single centered "That's all!" submit pill at the bottom.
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
  const [rows, setRows] = useState<DraftRow[]>(() => buildRows(items));
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(items));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const incoming = JSON.stringify(items);
    if (incoming !== savedJson) {
      setSavedJson(incoming);
      setRows(buildRows(items));
    }
  }, [items, savedJson]);

  function updateRow(idx: number, patch: Partial<DraftRow>) {
    setError('');
    setRows((prev) => {
      const next = prev.map((r, i) => (i === idx ? { ...r, ...patch } : r));
      // Auto-append a fresh '+' pill when the user starts typing in the last row (up to MAX_WISH_ITEMS)
      const last = next[next.length - 1];
      if (last && last.title.trim() && next.length < MAX_WISH_ITEMS) {
        next.push(makeEmptyRow());
      }
      return next;
    });
  }

  function clearOrRemoveRow(idx: number) {
    setError('');
    setRows((prev) => {
      if (prev.length <= 3) {
        return prev.map((r, i) => (i === idx ? { ...makeEmptyRow(), id: r.id } : r));
      }
      const next = prev.filter((_, i) => i !== idx);
      while (next.length < 3) next.push(makeEmptyRow());
      return next;
    });
  }

  async function handleDone(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !token) return;

    const nonEmpty = rows.filter((r) => r.title.replace(/\s+/g, ' ').trim().length > 0);
    const cleaned: WishItem[] = [];

    for (const r of nonEmpty) {
      const cleanTitle = r.title.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_TITLE);
      const cleanNote = r.note.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM_NOTE);
      const urlCheck = sanitizeHttpUrl(r.link);
      if (!urlCheck.ok) {
        setError(`"${cleanTitle}": ${urlCheck.error}`);
        return;
      }
      cleaned.push({
        id: r.id,
        title: cleanTitle,
        note: cleanNote,
        link: urlCheck.value,
        updatedAt: Date.now(),
      });
    }

    setBusy(true);
    setError('');
    try {
      const { view } = await api.act(code, token, { type: 'setWishlist', items: cleaned });
      const synced = view.me?.items ?? cleaned;
      setSavedJson(JSON.stringify(synced));
      setRows(buildRows(synced));
      onView(view);
      onSaved?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="pill-wish-form" onSubmit={handleDone} noValidate>
      <div className="pill-wish-list">
        {rows.map((row, idx) => {
          const filled = row.title.trim().length > 0;
          return (
            <div key={row.id} className="pill-wish-group">
              <div className={'pill-wish-row' + (filled ? ' filled' : '')}>
                <span className="pill-plus" aria-hidden="true">
                  {filled ? '✦' : '+'}
                </span>
                <input
                  type="text"
                  maxLength={MAX_ITEM_TITLE}
                  placeholder={idx === 0 ? 'Add a Christmas wish…' : 'Add another wish…'}
                  value={row.title}
                  onChange={(e) => updateRow(idx, { title: e.target.value })}
                  disabled={busy}
                  aria-label={`Wish item ${idx + 1}`}
                />
                {filled && (
                  <button
                    type="button"
                    className={'pill-icon-btn' + (row.showExtra || row.note || row.link ? ' active' : '')}
                    onClick={() => updateRow(idx, { showExtra: !row.showExtra })}
                    title="Add note or link (optional)"
                    aria-label="Add optional note or link"
                  >
                    🔗
                  </button>
                )}
                {(filled || rows.length > 3) && (
                  <button
                    type="button"
                    className="pill-icon-btn remove"
                    onClick={() => clearOrRemoveRow(idx)}
                    disabled={busy}
                    title="Clear item"
                    aria-label={`Remove wish item ${idx + 1}`}
                  >
                    ✕
                  </button>
                )}
              </div>

              {row.showExtra && (
                <div className="pill-wish-extra">
                  <input
                    type="text"
                    maxLength={MAX_ITEM_NOTE}
                    placeholder="Size / color / note (optional)"
                    value={row.note}
                    onChange={(e) => updateRow(idx, { note: e.target.value })}
                    disabled={busy}
                    aria-label={`Note for wish ${idx + 1}`}
                  />
                  <input
                    type="text"
                    maxLength={MAX_ITEM_LINK}
                    placeholder="https://store-link (optional)"
                    value={row.link}
                    onChange={(e) => updateRow(idx, { link: e.target.value })}
                    disabled={busy}
                    aria-label={`Link for wish ${idx + 1}`}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="error" role="alert" style={{ textAlign: 'center', marginTop: 8 }}>{error}</p>

      <div className="pill-wish-submit-wrap">
        <button type="submit" className="btn big pill-thats-all" disabled={busy}>
          {busy ? 'Pinning…' : "That's all!"}
        </button>
      </div>
    </form>
  );
}
