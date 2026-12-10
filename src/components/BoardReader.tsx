'use client';

import { useEffect } from 'react';
import type { PublicGuest, Wish } from '@/lib/types';

type Props = { people: PublicGuest[]; person: PublicGuest; wishes: Wish[]; page: number; pages: number; visible: boolean;
  onPick: (id: string) => void; onPage: (n: number) => void; onClose: () => void };

export default function BoardReader({ people, person, wishes, page, pages, visible, onPick, onPage, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <section className="reader" aria-label="Wishlist billboard">
      <div className="names" role="group" aria-label="Whose wishlist">
        {people.map((g) => <button key={g.id} type="button" aria-pressed={g.id === person.id} onClick={() => onPick(g.id)}>{g.name}</button>)}
      </div>
      <div className={visible ? 'boardtext' : 'sr'} aria-live="polite">
        <h2>{person.name}&apos;s wishlist</h2>
        {wishes.length ? <ul>{wishes.map((w, i) => <li key={i}><b>{w.title}</b> {w.note}</li>)}</ul> : <p>No wishes yet.</p>}
      </div>
      <div className="pager">
        <button type="button" className="btn ghost" disabled={page <= 0} onClick={() => onPage(page - 1)}>Previous</button>
        <span>{page + 1} / {pages}</span>
        <button type="button" className="btn ghost" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Next</button>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
    </section>
  );
}
