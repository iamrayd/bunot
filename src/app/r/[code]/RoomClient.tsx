'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import BoardReader from '@/components/BoardReader';
import HostPanel from '@/components/HostPanel';
import JoinPanel from '@/components/JoinPanel';
import SceneCanvas from '@/components/SceneCanvas';
import SharePanel from '@/components/SharePanel';
import SoundToggle from '@/components/SoundToggle';
import WishlistEditor from '@/components/WishlistEditor';
import { api, ApiError, clearToken, loadToken, saveToken } from '@/lib/client';
import { connectPresence, type Walk } from '@/lib/presence';
import { WISHES_PER_PAGE, type RoomView, type Wish } from '@/lib/types';
import type { RoomScene } from '@/scene/roomScene';

export default function RoomClient({ code }: { code: string }) {
  const [scene, setScene] = useState<RoomScene | null>(null);
  const [noScene, setNoScene] = useState(false);
  const [view, setView] = useState<RoomView | null>(null);
  const [missing, setMissing] = useState('');
  const [open, setOpen] = useState(true);
  const [manage, setManage] = useState(false);
  const [reader, setReader] = useState<{ id: string; page: number } | null>(null);
  const [draft, setDraft] = useState<Wish[] | null>(null);
  const token = useRef<string | null>(null);
  /** Bumped on every seat change or save, so older answers are dropped. */
  const version = useRef(0);
  const presence = useRef<ReturnType<typeof connectPresence> | null>(null);
  const moves = useRef(new Map<string, Walk>());
  const sceneNow = useRef<RoomScene | null>(null);
  const placed = useRef<{ scene: RoomScene | null; ids: Set<string> }>({ scene: null, ids: new Set() });

  const me = view?.me ?? null;
  const meId = me?.id ?? null;
  const person = reader && me ? view?.guests.find((g) => g.id === reader.id) ?? view?.guests.find((g) => g.id === me.id) : undefined;
  const pages = Math.max(1, Math.ceil((person?.wishes.length ?? 0) / WISHES_PER_PAGE));
  const page = Math.min(reader?.page ?? 0, pages - 1);
  const shown = person?.wishes.slice(page * WISHES_PER_PAGE, (page + 1) * WISHES_PER_PAGE) ?? [];

  const refresh = useCallback(async () => {
    const asked = version.current;
    try {
      const { view: v } = await api.view(code, token.current);
      if (version.current !== asked) return;
      setView(v); setMissing('');
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 503)) setMissing(e.message);
    }
  }, [code]);

  useEffect(() => {
    token.current = loadToken(code);
    refresh();
    const id = setInterval(() => { if (!document.hidden) refresh(); }, 4000);
    return () => clearInterval(id);
  }, [code, refresh]);

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return;
    let stop = () => {};
    let cancelled = false;
    import('@supabase/supabase-js').then(({ createClient }) => {
      if (cancelled) return;
      const client = createClient(url, anon, { auth: { persistSession: false } });
      const channel = client.channel(`room:${code}`).on('broadcast', { event: 'changed' }, () => refresh()).subscribe();
      stop = () => { client.removeChannel(channel); };
    }).catch(() => {});
    return () => { cancelled = true; stop(); };
  }, [code, refresh]);

  useEffect(() => {
    setDraft(null); setReader(null); setManage(false);
    if (!meId || !token.current) { setOpen(true); return; }
    const conn = connectPresence({ code, token: token.current, meId,
      onMove: (id, walk) => { moves.current.set(id, walk); sceneNow.current?.moveGuest(id, walk); } });
    presence.current = conn;
    return () => { presence.current = null; conn.close(); };
  }, [code, meId]);

  useEffect(() => {
    sceneNow.current = scene;
    if (!scene || !view) return;
    if (placed.current.scene !== scene) placed.current = { scene, ids: new Set() };
    scene.setGuests(view.guests.map(({ id, name, sweater }) => ({ id, name, sweater })), meId);
    // Send newly placed guests to where they last reported being.
    for (const g of view.guests) {
      const walk = moves.current.get(g.id);
      if (walk && g.id !== meId && !placed.current.ids.has(g.id)) scene.moveGuest(g.id, walk);
    }
    placed.current.ids = new Set(view.guests.map((g) => g.id));
  }, [scene, view, meId]);

  const boardKey = JSON.stringify(person
    ? { open: true, title: `${person.name}'s wishlist`, wishes: shown, footer: shown.length ? `Page ${page + 1} of ${pages}` : 'No wishes yet' }
    : { open: false, title: 'Wishlists', subtitle: me ? 'Tap to read' : 'Join to read them' });
  useEffect(() => { scene?.setBoard(JSON.parse(boardKey)); }, [scene, boardKey]);

  const applyView = (v: RoomView) => { version.current += 1; setView(v); };
  const closeReader = useCallback(() => setReader(null), []);

  function openReader() {
    if (!view) return;
    if (!me) { setOpen(true); alert('Join the room first to read the wishlists.'); return; }
    const first = view.guests.find((g) => g.id !== me.id && g.wishes.length) ?? view.guests[0];
    setReader((r) => r ?? { id: first.id, page: 0 });
  }
  function switchPerson() {
    if (draft && !confirm('Your unsaved wishes will be lost. Switch person?')) return;
    clearToken(code); token.current = null; version.current += 1;
    setView((v) => (v ? { ...v, me: null, guests: v.guests.map((g) => ({ ...g, wishes: [] })) } : v));
    refresh();
  }

  const link = typeof window === 'undefined' ? '' : `${window.location.origin}/r/${code}`;
  const showPanel = !person && (open || !view);

  return (
    <main className="app">
      <SceneCanvas onReady={setScene} onFail={() => setNoScene(true)} onBoard={openReader} onWalk={(w) => presence.current?.send(w)} />
      <header className="top">
        <Link className="brand" href="/"><b>Bunot</b><span>wishlist room</span></Link>
        {view && <div className="chip"><span>Room <code>{view.code}</code></span><span className="count">{view.guests.length} guest{view.guests.length === 1 ? '' : 's'}</span></div>}
        <SoundToggle />
      </header>

      <div className="sheet">
        {person && view && (
          <BoardReader people={view.guests} person={person} wishes={shown} page={page} pages={pages} visible={noScene}
            onPick={(id) => setReader({ id, page: 0 })} onPage={(n) => setReader({ id: person.id, page: n })} onClose={closeReader} />
        )}
        {!person && !showPanel && (
          <div className="dock">
            <button type="button" className="btn" onClick={() => setOpen(true)}>{me ? `My wishlist${draft ? ' (unsaved)' : ''}` : 'Join the room'}</button>
            {me && <button type="button" className="btn" onClick={openReader}>Read wishlists</button>}
          </div>
        )}
        <section className="panel" hidden={!showPanel}>
          {view && <button type="button" className="mini" onClick={() => setOpen(false)}>Hide panel</button>}
          {missing ? (
            <><h1>Room unavailable</h1><p>{missing}</p><Link className="btn" href="/">Back to the start</Link></>
          ) : !view ? (
            <h1>Opening the door…</h1>
          ) : !me ? (
            <><h1>Join {view.name}</h1><JoinPanel code={code} onJoined={(t, v) => { token.current = t; saveToken(code, t); applyView(v); }} /></>
          ) : manage && me.isHost ? (
            <HostPanel code={code} link={link} view={view} token={token.current} onView={applyView} onClose={() => setManage(false)} />
          ) : (
            <>
              <h1>My wishlist</h1>
              <button className="btn" type="button" onClick={openReader}>Read wishlists</button>
              <WishlistEditor key={me.id} code={code} token={token.current} saved={view.guests.find((g) => g.id === me.id)?.wishes ?? []}
                draft={draft} setDraft={setDraft} onView={applyView} />
              <SharePanel link={link} code={code} roomName={view.name} />
              <div className="btns foot">
                {me.isHost && <button className="btn ghost" type="button" onClick={() => setManage(true)}>Manage guests</button>}
                <button className="btn ghost" type="button" onClick={switchPerson}>Not {me.name}? Switch person</button>
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
