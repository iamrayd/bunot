'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ChatPanel from '@/components/ChatPanel';
import HostPanel from '@/components/HostPanel';
import JoinPanel from '@/components/JoinPanel';
import MobileDPad from '@/components/MobileDPad';
import MusicPlayer from '@/components/MusicPlayer';
import MyWishlistDrawer from '@/components/MyWishlistDrawer';
import SceneCanvas from '@/components/SceneCanvas';
import SharePanel from '@/components/SharePanel';
import SoundToggle from '@/components/SoundToggle';
import WishlistWallModal from '@/components/WishlistWallModal';
import { api, ApiError, clearToken, copyText, loadToken, saveToken } from '@/lib/client';
import { play } from '@/lib/sound';
import type { RoomView } from '@/lib/types';
import type { RoomScene } from '@/scene/roomScene';

const POLL_MS = 4000;
const POS_EMIT_MS = 100;

/** "Christmas in 12 days, on Dec 25" from a yyyy-mm-dd date. Empty when missing or invalid. */
function dateLine(iso: string) {
  const day = new Date(iso + 'T00:00:00');
  if (!iso || Number.isNaN(day.getTime())) return '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const nice = day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (days > 1) return `Gathering in ${days} days, on ${nice}`;
  if (days === 1) return `Gathering tomorrow, ${nice}`;
  if (days === 0) return 'Gathering today';
  return `Gathering on ${nice}`;
}

function isTypingElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return (el as HTMLElement).isContentEditable;
}

export default function RoomClient({ code }: { code: string }) {
  const [scene, setScene] = useState<RoomScene | null>(null);
  const [view, setView] = useState<RoomView | null>(null);
  const [missing, setMissing] = useState<{ title: string; text: string } | null>(null);
  const [offline, setOffline] = useState(false);

  const [wallOpen, setWallOpen] = useState(false);
  const [focusGuestId, setFocusGuestId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [desktopMinimized, setDesktopMinimized] = useState(false);
  const [hostOpen, setHostOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [nearWall, setNearWall] = useState(false);

  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);

  const token = useRef<string | null>(null);
  const prev = useRef<RoomView | null>(null);
  const fails = useRef(0);
  const seat = useRef(0);
  const keysHeld = useRef<Set<string>>(new Set());
  const dpadVec = useRef<{ dx: number; dz: number }>({ dx: 0, dz: 0 });
  const channelRef = useRef<{ send: (msg: unknown) => Promise<unknown> } | null>(null);
  const lastEmitRef = useRef<{ t: number; x: number; z: number; face: number }>({ t: 0, x: 0, z: 0, face: 0 });

  const viewRef = useRef<RoomView | null>(null);
  viewRef.current = view;

  const refresh = useCallback(async () => {
    const asked = token.current;
    try {
      const { view: v } = await api.view(code, asked);
      if (token.current !== asked) return;
      fails.current = 0;
      setView(v);
      setMissing(null);
      setOffline(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setMissing({ title: 'Room not found', text: e.message });
      else if (e instanceof ApiError && e.status === 503) setMissing({ title: 'The room is not ready', text: e.message });
      else if (++fails.current >= 2) setOffline(true);
    }
  }, [code]);

  // Initial load + polling fallback
  useEffect(() => {
    token.current = loadToken(code);
    setLink(`${window.location.origin}/r/${code}`);
    refresh();
    const id = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
    const onShow = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onShow); };
  }, [code, refresh]);

  // Single Supabase Realtime channel for durable 'changed' refreshes + ephemeral 'pos' movement
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return;
    let stop = () => {};
    let cancelled = false;
    import('@supabase/supabase-js').then(({ createClient }) => {
      if (cancelled) return;
      const client = createClient(url, anon, { auth: { persistSession: false } });
      const channel = client
        .channel(`room:${code}`, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'changed' }, () => refresh())
        .on('broadcast', { event: 'pos' }, ({ payload }) => {
          if (!scene || !payload || typeof payload !== 'object') return;
          const p = payload as { id?: unknown; x?: unknown; z?: unknown; face?: unknown };
          if (typeof p.id !== 'string' || typeof p.x !== 'number' || typeof p.z !== 'number') return;
          const current = viewRef.current;
          if (!current || p.id === current.me?.id) return;
          if (!current.guests.some((g) => g.id === p.id)) return;
          const cx = Math.max(-10.5, Math.min(10.5, p.x));
          const cz = Math.max(-4.5, Math.min(8.5, p.z));
          const face = typeof p.face === 'number' && Number.isFinite(p.face) ? p.face : 0;
          scene.setGuestPosition(p.id, cx, cz, face);
        })
        .subscribe();
      channelRef.current = channel as unknown as { send: (msg: unknown) => Promise<unknown> };
      stop = () => {
        channelRef.current = null;
        client.removeChannel(channel);
      };
    }).catch(() => {});
    return () => { cancelled = true; stop(); };
  }, [code, refresh, scene]);

  // Sync guests & blackboard cards into the 3D scene
  useEffect(() => {
    if (!scene || !view) return;
    const meId = view.me?.id ?? null;
    scene.setGuests(
      view.guests.map((g) => ({
        id: g.id,
        name: g.name,
        sweater: g.sweater,
        itemsCount: g.items.length,
        topWish: g.items[0]?.title,
      })),
      meId
    );
    const before = prev.current;
    if (before && before !== view) {
      for (const g of view.guests) {
        if (g.id === meId) continue;
        const was = before.guests.find((x) => x.id === g.id);
        if (!was) {
          scene.say(`Welcome, ${g.name}!`, 2.2);
          play.sit();
        } else if (was.items.length !== g.items.length || JSON.stringify(was.items) !== JSON.stringify(g.items)) {
          scene.burst(g.id);
          scene.say(`${g.name} updated their wishlist!`, 2.2);
          play.reveal();
        }
      }
    }
    prev.current = view;
  }, [scene, view]);

  // Highlight selected guest in 3D while inspecting their wishlist
  useEffect(() => {
    scene?.setHighlightedGuest(wallOpen ? focusGuestId : null);
  }, [scene, wallOpen, focusGuestId]);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(id);
  }, [copied]);

  const openWall = useCallback((guestId?: string) => {
    setFocusGuestId(guestId ?? null);
    setWallOpen(true);
  }, []);

  const closeWall = useCallback(() => {
    setWallOpen(false);
    setFocusGuestId(null);
  }, []);

  const syncMoveVector = useCallback(() => {
    if (!scene) return;
    let dx = dpadVec.current.dx;
    let dz = dpadVec.current.dz;
    const k = keysHeld.current;
    if (k.has('a') || k.has('arrowleft')) dx -= 1;
    if (k.has('d') || k.has('arrowright')) dx += 1;
    if (k.has('w') || k.has('arrowup')) dz -= 1;
    if (k.has('s') || k.has('arrowdown')) dz += 1;
    scene.setMoveInput(dx, dz);
  }, [scene]);

  // Desktop WASD / Arrow walking + 'E' to open blackboard
  useEffect(() => {
    function clearKeys() {
      if (keysHeld.current.size > 0) {
        keysHeld.current.clear();
        syncMoveVector();
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (wallOpen) return;
      if (isTypingElement(document.activeElement)) return;
      const key = e.key.toLowerCase();
      if (key === 'e' && nearWall && viewRef.current) {
        e.preventDefault();
        openWall();
        return;
      }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
        if (key.startsWith('arrow')) e.preventDefault();
        if (!keysHeld.current.has(key)) {
          keysHeld.current.add(key);
          syncMoveVector();
        }
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      const key = e.key.toLowerCase();
      if (keysHeld.current.delete(key)) {
        syncMoveVector();
      }
    }
    const onVisibility = () => { if (document.hidden) clearKeys(); };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [syncMoveVector, wallOpen, nearWall, openWall]);

  // Clear movement input if modal opens
  useEffect(() => {
    if (wallOpen) {
      keysHeld.current.clear();
      dpadVec.current = { dx: 0, dz: 0 };
      scene?.setMoveInput(0, 0);
    }
  }, [wallOpen, scene]);

  // Throttled broadcast of signed-in player's walked position (ephemeral, zero DB writes)
  const me = view?.me ?? null;
  useEffect(() => {
    if (!scene || !me) return;
    const id = setInterval(() => {
      const ch = channelRef.current;
      if (!ch) return;
      const pose = scene.getMyPose();
      if (!pose) return;
      const prevPose = lastEmitRef.current;
      const moved = Math.hypot(pose.x - prevPose.x, pose.z - prevPose.z) > 0.04 || Math.abs(pose.face - prevPose.face) > 0.08;
      const now = Date.now();
      if (!moved || now - prevPose.t < POS_EMIT_MS) return;
      lastEmitRef.current = { t: now, x: pose.x, z: pose.z, face: pose.face };
      void ch.send({
        type: 'broadcast',
        event: 'pos',
        payload: { id: me.id, x: Number(pose.x.toFixed(2)), z: Number(pose.z.toFixed(2)), face: Number(pose.face.toFixed(2)) },
      }).catch(() => {});
    }, POS_EMIT_MS);
    return () => clearInterval(id);
  }, [scene, me]);

  // Refit scene when desktop panel minimizes/expands
  useEffect(() => {
    scene?.refit();
  }, [scene, desktopMinimized, panelOpen]);

  const total = view?.guests.length ?? 0;
  const postedCount = useMemo(() => view?.guests.filter((g) => g.items.length > 0).length ?? 0, [view]);
  const details = view ? [dateLine(view.exchangeDate), view.budget && `Budget ${view.budget}`].filter(Boolean) as string[] : [];

  const seatNow = seat.current;
  const applyView = (v: RoomView) => { if (seat.current === seatNow) setView(v); };

  function seated(t: string, v: RoomView) {
    seat.current += 1;
    token.current = t;
    saveToken(code, t);
    setHostOpen(false);
    setSwitching(false);
    setDesktopMinimized(false);
    setView(v);
  }

  function switchPerson() {
    seat.current += 1;
    clearToken(code);
    token.current = null;
    setHostOpen(false);
    setSwitching(false);
    setView((v) => (v ? { ...v, me: null } : v));
    refresh();
  }

  function onDpadMove(dx: number, dz: number) {
    dpadVec.current = { dx, dz };
    syncMoveVector();
  }

  const hideDpad = wallOpen || chatOpen || panelOpen || !!missing || !view;

  return (
    <main className="app room-app">
      <SceneCanvas
        onReady={setScene}
        onSelectGuest={(id) => openWall(id)}
        onOpenWall={(id) => openWall(id)}
        onNearWallChange={setNearWall}
      />

      <header className="top">
        <Link className="brand" href="/"><b>Bunot</b><span>christmas wish wall</span></Link>
        {offline && <div className="chip warn" role="status">Reconnecting…</div>}
        {view && (
          <button type="button" className="chip" onClick={async () => setCopied(await copyText(link))} title="Copy the room link">
            {copied ? <span>Link copied</span> : <><span>Room <code>{view.code}</code></span><span className="count">{total} guest{total === 1 ? '' : 's'}</span></>}
          </button>
        )}
        <SoundToggle />
        <MusicPlayer />
      </header>

      {/* Proximity hint when walking near the 3D Blackboard */}
      {view && nearWall && !wallOpen && (
        <button
          type="button"
          className="near-wall-pill"
          onClick={() => openWall()}
        >
          📌 At the Blackboard — Press <kbd>E</kbd> or tap to browse wishlists
        </button>
      )}

      {/* Desktop minimized restore pill */}
      {view && desktopMinimized && !missing && (
        <div className="desktop-mini-bar">
          <button type="button" className="btn big" onClick={() => openWall()}>
            📌 Open Wish Blackboard ({postedCount})
          </button>
          <button type="button" className="chip" onClick={() => setDesktopMinimized(false)}>
            {me ? `✏️ ${me.name}'s Wishlist` : '✨ Join / Post Wishlist'}
          </button>
        </div>
      )}

      {/* Main Side / Modal Panel: always visible on Desktop unless minimized; opens on demand on Mobile */}
      <section
        className={'panel' + (panelOpen || !!missing || !view ? ' mobile-open' : '') + (desktopMinimized && !missing ? ' desktop-hidden' : '')}
        aria-label="Room controls and wishlist"
      >
        {missing ? (
          <>
            <h1>{missing.title}</h1>
            <p>{missing.text}</p>
            <Link className="btn" href="/">Back to the start</Link>
          </>
        ) : !view ? (
          <><h1>Opening the lodge…</h1><p>Finding room {code}.</p></>
        ) : !me ? (
          <>
            <div className="panel-top-row">
              <span className="panel-badge">Lobby Open</span>
              <div className="panel-top-acts">
                <button type="button" className="mini desktop-only" onClick={() => setDesktopMinimized(true)}>Explore full room</button>
                <button type="button" className="mini mobile-only" onClick={() => setPanelOpen(false)}>✕ Close</button>
              </div>
            </div>
            <div className="wall-cta-box">
              <button type="button" className="btn big" style={{ width: '100%' }} onClick={() => openWall()}>
                📌 Open Wish Blackboard ({postedCount})
              </button>
              <p className="hint" style={{ textAlign: 'center' }}>
                Walk around with <strong>WASD</strong> or click anyone in the room to read their wishes!
              </p>
            </div>
            <hr className="panel-sep" />
            <JoinPanel code={code} view={view} onJoined={seated} onCancel={() => setPanelOpen(false)} />
          </>
        ) : hostOpen && me.isHost ? (
          <HostPanel code={code} link={link} view={view} token={token.current} onView={applyView} onClose={() => setHostOpen(false)} />
        ) : switching ? (
          <>
            <h1>Switch person?</h1>
            <p>This phone leaves {me.name}&apos;s seat so someone else can sign in. {me.name}&apos;s wishlist stays on the blackboard.</p>
            <div className="btns">
              <button className="btn" type="button" onClick={switchPerson}>Switch person</button>
              <button className="btn ghost" type="button" onClick={() => setSwitching(false)}>Stay as {me.name}</button>
            </div>
          </>
        ) : (
          <>
            <div className="panel-top-row">
              <span className="panel-badge">Hi, {me.name}!</span>
              <div className="panel-top-acts">
                <button type="button" className="mini desktop-only" onClick={() => setDesktopMinimized(true)}>Explore full room</button>
                <button type="button" className="mini mobile-only" onClick={() => setPanelOpen(false)}>✕ Close</button>
              </div>
            </div>
            <h1>{view.name}</h1>
            {details.length > 0 && <ul className="details" style={{ marginTop: 4 }}>{details.map((d) => <li key={d}>{d}</li>)}</ul>}

            <button
              type="button"
              className="btn big"
              style={{ width: '100%', marginTop: 10 }}
              onClick={() => openWall()}
            >
              📌 View Wish Blackboard ({postedCount})
            </button>
            <p className="hint" style={{ textAlign: 'center', marginBottom: 8 }}>
              Walk with <strong>WASD</strong> or click any figure/note in the lodge.
            </p>

            <MyWishlistDrawer
              key={me.id}
              code={code}
              token={token.current}
              items={me.items}
              onView={applyView}
              onSaved={() => {
                scene?.burst(me.id);
                scene?.say(`${me.name} pinned a wish!`, 2.2);
              }}
            />

            <div className="btns foot">
              <button className="btn ghost" type="button" onClick={() => setShowShare((s) => !s)}>
                {showShare ? 'Hide invite' : 'Invite family'}
              </button>
              {me.isHost && <button className="btn ghost" type="button" onClick={() => setHostOpen(true)}>Manage room</button>}
              <button className="btn ghost" type="button" onClick={() => setSwitching(true)}>Switch person</button>
            </div>
            {showShare && (
              <div style={{ marginTop: 10 }}>
                <SharePanel link={link} code={code} roomName={view.name} />
              </div>
            )}
          </>
        )}
      </section>

      {/* Mobile Bottom-Center Quick Action Pills (when drawer is closed) */}
      {view && !missing && !panelOpen && !wallOpen && (
        <div className="mobile-action-pills">
          <button type="button" className="mobile-pill gold" onClick={() => openWall()}>
            📌 Wall ({postedCount})
          </button>
          <button type="button" className="mobile-pill berry" onClick={() => setPanelOpen(true)}>
            {me ? `✏️ My List (${me.items.length})` : '✨ Post / Join'}
          </button>
        </div>
      )}

      {/* Lower-Left Room Chat */}
      {view && (
        <ChatPanel
          code={code}
          token={token.current}
          me={me}
          messages={view.messages ?? []}
          onView={applyView}
          onOpenChange={setChatOpen}
        />
      )}

      {/* Mobile Touch Walking Pad (Lower-Right) */}
      <MobileDPad onMove={onDpadMove} hidden={hideDpad} />

      {/* Full-Screen Blackboard Wishlist Wall Modal */}
      {wallOpen && view && (
        <WishlistWallModal
          view={view}
          focusGuestId={focusGuestId}
          onSelectGuest={(id) => setFocusGuestId(id)}
          onClose={closeWall}
          onEditMine={() => {
            setDesktopMinimized(false);
            setPanelOpen(true);
          }}
          onOpenJoin={() => {
            setDesktopMinimized(false);
            setPanelOpen(true);
          }}
        />
      )}
    </main>
  );
}
