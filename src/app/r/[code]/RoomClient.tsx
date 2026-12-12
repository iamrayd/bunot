'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ChatPanel from '@/components/ChatPanel';
import GetStartedModal from '@/components/GetStartedModal';
import HostPanel from '@/components/HostPanel';
import JoinPanel from '@/components/JoinPanel';
import LobbyUsersList from '@/components/LobbyUsersList';
import MusicPlayer from '@/components/MusicPlayer';
import SantaModal from '@/components/SantaModal';
import SceneCanvas from '@/components/SceneCanvas';
import SecretPmModal from '@/components/SecretPmModal';
import SharePanel from '@/components/SharePanel';
import SoundToggle from '@/components/SoundToggle';
import TouchJoystick from '@/components/TouchJoystick';
import WishlistWallModal from '@/components/WishlistWallModal';
import { api, ApiError, clearRoomKey, clearToken, copyText, loadProfile, loadToken, saveRoomKey, saveToken } from '@/lib/client';
import { play } from '@/lib/sound';
import { MAX_ROOM_PASSWORD, type RoomView } from '@/lib/types';
import type { RoomScene } from '@/scene/roomScene';

const POLL_MS = 4000;
const POS_EMIT_MS = 100;

/** "Gathering in 12 days, on Dec 25" from a yyyy-mm-dd date. Empty when missing or invalid. */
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
  const router = useRouter();
  const [scene, setScene] = useState<RoomScene | null>(null);
  const [view, setView] = useState<RoomView | null>(null);
  const [missing, setMissing] = useState<{ title: string; text: string } | null>(null);
  const [offline, setOffline] = useState(false);

  const [wallOpen, setWallOpen] = useState(false);
  const [focusGuestId, setFocusGuestId] = useState<string | null>(null);
  const [santaOpen, setSantaOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState('');
  const [roomPwDraft, setRoomPwDraft] = useState('');
  const [unlockingRoom, setUnlockingRoom] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [pmOpen, setPmOpen] = useState(false);
  const [pmTargetGuestId, setPmTargetGuestId] = useState<string | null>(null);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const autoJoinTried = useRef(false);
  const [pmSeenAt, setPmSeenAt] = useState<number>(0);
  const [pmToast, setPmToast] = useState(false);
  const prevUnreadRef = useRef(0);

  useEffect(() => {
    try {
      if (!localStorage.getItem('bunot:seen-tutorial')) {
        setTutorialOpen(true);
      }
    } catch {}
  }, []);
  const [panelOpen, setPanelOpen] = useState(false);
  const [desktopMinimized, setDesktopMinimized] = useState(false);
  const [hostOpen, setHostOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [nearWall, setNearWall] = useState(false);
  const [nearSanta, setNearSanta] = useState(false);

  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);

  const token = useRef<string | null>(null);
  const prev = useRef<RoomView | null>(null);
  const fails = useRef(0);
  const seat = useRef(0);
  const keysHeld = useRef<Set<string>>(new Set());
  const joystickVec = useRef<{ dx: number; dz: number }>({ dx: 0, dz: 0 });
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
          scene.say(`${g.name} pinned a wishlist!`, 2.2);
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
    setSantaOpen(false);
    setFocusGuestId(guestId ?? null);
    setWallOpen(true);
  }, []);

  const closeWall = useCallback(() => {
    setWallOpen(false);
    setFocusGuestId(null);
  }, []);

  const openSanta = useCallback(() => {
    setWallOpen(false);
    setSantaOpen(true);
  }, []);

  const syncMoveVector = useCallback(() => {
    if (!scene) return;
    let dx = joystickVec.current.dx;
    let dz = joystickVec.current.dz;
    const k = keysHeld.current;
    if (k.has('a') || k.has('arrowleft')) dx -= 1;
    if (k.has('d') || k.has('arrowright')) dx += 1;
    if (k.has('w') || k.has('arrowup')) dz -= 1;
    if (k.has('s') || k.has('arrowdown')) dz += 1;
    scene.setMoveInput(dx, dz);
  }, [scene]);

  // Desktop WASD / Arrow walking + 'E' to talk to Santa or open Blackboard
  useEffect(() => {
    function clearKeys() {
      if (keysHeld.current.size > 0) {
        keysHeld.current.clear();
        syncMoveVector();
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (wallOpen || santaOpen) return;
      if (isTypingElement(document.activeElement)) return;
      const key = e.key.toLowerCase();
      if (key === 'e' && viewRef.current) {
        if (nearSanta) {
          e.preventDefault();
          openSanta();
          return;
        }
        if (nearWall) {
          e.preventDefault();
          openWall();
          return;
        }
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
  }, [syncMoveVector, wallOpen, santaOpen, nearWall, nearSanta, openWall, openSanta]);

  // Clear movement input when any overlay opens
  useEffect(() => {
    if (wallOpen || santaOpen || leaveConfirmOpen) {
      keysHeld.current.clear();
      joystickVec.current = { dx: 0, dz: 0 };
      scene?.setMoveInput(0, 0);
    }
  }, [wallOpen, santaOpen, leaveConfirmOpen, scene]);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(`bunot:pm-seen:${code}`) || '0');
      if (saved) setPmSeenAt(saved);
    } catch {}
  }, [code]);

  const unreadPmCount = useMemo(() => {
    if (!view?.pmThreads) return 0;
    let count = 0;
    for (const t of view.pmThreads) {
      for (const m of t.messages) {
        if (!m.fromMe && m.createdAt > pmSeenAt) count += 1;
      }
    }
    return count;
  }, [view?.pmThreads, pmSeenAt]);

  useEffect(() => {
    if (pmOpen) {
      const now = Date.now();
      setPmSeenAt(now);
      setPmToast(false);
      prevUnreadRef.current = 0;
      try { localStorage.setItem(`bunot:pm-seen:${code}`, String(now)); } catch {}
      return;
    }
    if (unreadPmCount > prevUnreadRef.current) {
      setPmToast(true);
      play.reveal();
    }
    prevUnreadRef.current = unreadPmCount;
  }, [unreadPmCount, pmOpen, code]);

  // Auto-join room when already signed in on the Lobby (profile in localStorage)
  useEffect(() => {
    if (!view || view.lockedOut || view.me || autoJoinTried.current) return;
    const profile = loadProfile();
    if (!profile) return;
    autoJoinTried.current = true;
    api.join(code, profile)
      .then((joined) => seated(joined.token, joined.view))
      .catch(() => { /* Fall back to JoinPanel if auto-join fails */ });
  }, [view, code]);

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

  // Refit scene when desktop panel minimizes/expands (wait 1 frame for display:none layout)
  useEffect(() => {
    if (!scene) return;
    const id = requestAnimationFrame(() => scene.refit());
    return () => cancelAnimationFrame(id);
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

  function onJoystickMove(dx: number, dz: number) {
    joystickVec.current = { dx, dz };
    syncMoveVector();
  }

  async function confirmLeaveRoom() {
    if (leaving) return;
    setLeaving(true);
    setLeaveError('');
    try {
      if (token.current) {
        await api.act(code, token.current, { type: 'leave' });
      }
      clearToken(code);
      clearRoomKey(code);
      token.current = null;
      router.push('/');
    } catch (e) {
      setLeaveError((e as Error).message || 'Could not leave room.');
      setLeaving(false);
    }
  }

  const isLockedOut = !!view?.lockedOut;
  const hideJoystick = isLockedOut || !me || wallOpen || santaOpen || pmOpen || leaveConfirmOpen || chatOpen || panelOpen || !!missing || !view;
  const hasWishlist = !!me && me.items.length > 0;

  async function unlockWithPassword(e: React.FormEvent) {
    e.preventDefault();
    if (unlockingRoom) return;
    if (!roomPwDraft.trim()) {
      setUnlockError('Enter the room password.');
      return;
    }
    setUnlockingRoom(true);
    setUnlockError('');
    try {
      const res = await api.verifyPassword(code, token.current, roomPwDraft.trim());
      saveRoomKey(code, res.roomKey);
      setRoomPwDraft('');
      const profile = loadProfile();
      if (profile && !res.view.me) {
        try {
          const joined = await api.join(code, profile);
          seated(joined.token, joined.view);
          return;
        } catch {
          // Fall back to showing the join form if auto-join fails (e.g. wrong PIN for existing name)
        }
      }
      setView(res.view);
    } catch (err) {
      setUnlockError((err as Error).message);
    } finally {
      setUnlockingRoom(false);
    }
  }

  return (
    <main className="app room-app">
      {!isLockedOut && !!me && (
        <SceneCanvas
          onReady={setScene}
          onSelectGuest={(id) => openWall(id)}
          onOpenWall={(id) => openWall(id)}
          onNearWallChange={setNearWall}
          onTalkToSanta={openSanta}
          onNearSantaChange={setNearSanta}
        />
      )}

      <header className="top">
        <Link className="brand" href="/" onClick={() => clearRoomKey(code)}><b>Secret Santa</b><span>christmas wish wall</span></Link>
        {offline && <div className="chip warn" role="status">Reconnecting…</div>}
        {view && (
          <button type="button" className="chip" onClick={async () => setCopied(await copyText(link))} title="Copy the room link">
            {copied ? <span>Link copied</span> : <><span>Room <code>{view.code}</code></span><span className="count">{total} guest{total === 1 ? '' : 's'}</span></>}
          </button>
        )}
        <SoundToggle />
        <MusicPlayer />
        {me && !isLockedOut && (
          <button
            type="button"
            className={'chip inbox-btn' + (unreadPmCount > 0 ? ' has-unread' : '')}
            onClick={() => {
              setPmTargetGuestId(null);
              setPmOpen(true);
            }}
            title="Secret PM Inbox"
            aria-label="Open Secret PM Inbox"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
              <polyline points="22,6 12,13 2,6" />
            </svg>
            {unreadPmCount > 0 ? (
              <span className="inbox-badge">{unreadPmCount}</span>
            ) : (view?.pmThreads?.length ?? 0) > 0 ? (
              <span className="count">{view?.pmThreads?.length}</span>
            ) : null}
          </button>
        )}
      </header>
      {pmToast && !pmOpen && me && !isLockedOut && (
        <button
          type="button"
          className="pm-toast"
          onClick={() => {
            setPmTargetGuestId(null);
            setPmOpen(true);
          }}
        >
          ✉ New secret PM! Tap to view
        </button>
      )}

      {/* Top-Left Translucent Lobby Users List */}
      {view && !missing && !isLockedOut && !!me && (
        <LobbyUsersList
          guests={view.guests}
          myId={me?.id ?? null}
          onSelectGuest={(id) => openWall(id)}
          onRequestLeave={() => {
            setLeaveError('');
            setLeaveConfirmOpen(true);
          }}
        />
      )}

      {/* Proximity hint when walking near Santa or the 3D Blackboard */}
      {view && !wallOpen && !santaOpen && nearSanta ? (
        <button type="button" className="near-wall-pill" onClick={openSanta}>
          🎅 Near Santa — Press <kbd>E</kbd> or tap to talk
        </button>
      ) : view && !wallOpen && !santaOpen && nearWall ? (
        <button type="button" className="near-wall-pill" onClick={() => openWall()}>
          📌 At the Blackboard — Press <kbd>E</kbd> or tap to view wishlists
        </button>
      ) : null}

      {/* Desktop minimized restore pill */}
      {view && desktopMinimized && !missing && (
        <div className="desktop-mini-bar">
          <button type="button" className="btn big" onClick={() => openWall()}>
            📌 View Blackboard ({postedCount})
          </button>
          <button type="button" className="btn" onClick={openSanta}>
            🎅 {me ? (hasWishlist ? 'Change my wishlist' : 'Make a wishlist') : 'Talk to Santa'}
          </button>
          <button type="button" className="chip" onClick={() => setDesktopMinimized(false)}>
            Room panel
          </button>
        </div>
      )}

      {/* Main Side / Modal Panel: visible on Desktop unless minimized; opens on demand on Mobile/Tablet */}
      <section
        className={'panel' + (panelOpen || !!missing || !view || isLockedOut || !me ? ' mobile-open' : '') + (desktopMinimized && !missing && !isLockedOut && !!me ? ' desktop-hidden' : '')}
        aria-label="Room controls"
      >
        {missing ? (
          <>
            <h1>{missing.title}</h1>
            <p>{missing.text}</p>
            <Link className="btn" href="/">Back to the start</Link>
          </>
        ) : !view ? (
          <><h1>Opening the lodge…</h1><p>Finding room {code}.</p></>
        ) : isLockedOut ? (
          <form onSubmit={unlockWithPassword} noValidate>
            <h1>🔒 Password required</h1>
            <p><strong>{view.name}</strong> is protected by a room password. Enter it to step inside and see the wishlists.</p>
            <div className="field">
              <label htmlFor="unlock-room-pw">Room password</label>
              <input
                id="unlock-room-pw"
                type="password"
                maxLength={MAX_ROOM_PASSWORD}
                autoComplete="current-password"
                placeholder="Enter room password"
                value={roomPwDraft}
                onChange={(e) => setRoomPwDraft(e.target.value)}
                disabled={unlockingRoom}
              />
            </div>
            <p className="error" role="alert">{unlockError}</p>
            <div className="btns">
              <button className="btn" type="submit" disabled={unlockingRoom} style={{ flex: 1 }}>
                {unlockingRoom ? 'Unlocking…' : 'Enter room'}
              </button>
              <Link className="btn ghost" href="/">Back</Link>
            </div>
          </form>
        ) : !me ? (
          <JoinPanel code={code} view={view} onJoined={seated} onCancel={() => { clearRoomKey(code); router.push('/'); }} />
        ) : hostOpen && me.isHost ? (
          <HostPanel code={code} link={link} view={view} token={token.current} onView={applyView} onClose={() => setHostOpen(false)} />
        ) : switching ? (
          <>
            <h1>Switch person?</h1>
            <p>This device leaves {me.name}&apos;s seat so someone else can sign in. {me.name}&apos;s wishlist stays on the blackboard.</p>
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

            <div className="btns" style={{ flexDirection: 'column', marginTop: 12 }}>
              <button
                type="button"
                className="btn big"
                onClick={openSanta}
              >
                🎅 {hasWishlist ? `Change my wishlist (${me.items.length})` : 'Make a wishlist'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => openWall()}
              >
                📌 View Blackboard ({postedCount})
              </button>
            </div>
            <p className="hint" style={{ textAlign: 'center', marginTop: 8 }}>
              Walk with <strong>WASD</strong> and talk to <strong>Santa</strong> by the fireplace, or click any figure/card in the lodge.
            </p>

            <div className="btns foot">
              <button className="btn ghost" type="button" onClick={() => setShowShare((s) => !s)}>
                {showShare ? 'Hide invite' : 'Invite family'}
              </button>
              {me.isHost && <button className="btn ghost" type="button" onClick={() => setHostOpen(true)}>Manage room</button>}
              <button className="btn ghost" type="button" onClick={() => setSwitching(true)}>Switch person</button>
              <button className="btn ghost" type="button" onClick={() => { setLeaveError(''); setLeaveConfirmOpen(true); }}>Leave room</button>
            </div>
            {showShare && (
              <div style={{ marginTop: 10 }}>
                <SharePanel link={link} code={code} roomName={view.name} />
              </div>
            )}
          </>
        )}
      </section>

      {/* Mobile / Tablet Bottom-Center Quick Action Pills */}
      {view && !missing && !isLockedOut && !panelOpen && !wallOpen && !santaOpen && (
        <div className="mobile-action-pills">
          <button type="button" className="mobile-pill gold" onClick={() => openWall()}>
            📌 Blackboard ({postedCount})
          </button>
          <button type="button" className="mobile-pill berry" onClick={openSanta}>
            🎅 {me ? (hasWishlist ? 'Change List' : 'Make List') : 'Santa'}
          </button>
          <button type="button" className="mobile-pill dark" onClick={() => setPanelOpen(true)} aria-label="Room menu">
            ☰
          </button>
        </div>
      )}

      {/* Lower-Left Room Chat */}
      {view && !isLockedOut && !!me && (
        <ChatPanel
          code={code}
          token={token.current}
          me={me}
          messages={view.messages ?? []}
          onView={applyView}
          onOpenChange={setChatOpen}
        />
      )}

      {/* Mobile / Tablet Virtual Analog Joystick (Lower-Right) */}
      <TouchJoystick onMove={onJoystickMove} hidden={hideJoystick} />

      {/* Santa Interaction Modal (Make or Change Wishlist) */}
      {santaOpen && view && (
        <SantaModal
          code={code}
          token={token.current}
          view={view}
          onJoined={seated}
          onView={applyView}
          onSaved={() => {
            if (view.me) scene?.burst(view.me.id);
            scene?.say(`${view.me?.name ?? 'Guest'} told Santa a wish!`, 2.4);
            play.reveal();
          }}
          onOpenBlackboard={() => openWall()}
          onClose={() => setSantaOpen(false)}
        />
      )}

      {/* Full-Screen Blackboard Wishlist Wall Modal (Viewing Everyone's Wishlists) */}
      {wallOpen && view && (
        <WishlistWallModal
          view={view}
          focusGuestId={focusGuestId}
          onSelectGuest={(id) => setFocusGuestId(id)}
          onClose={closeWall}
          onEditMine={openSanta}
          onOpenJoin={openSanta}
          onHeartGuest={async (guest) => {
            if (!token.current) return;
            const res = await api.act(code, token.current, { type: 'heartWishlist', guestId: guest.id });
            applyView(res.view);
          }}
          onPmGuest={(guest) => {
            closeWall();
            setPmTargetGuestId(guest.id);
            setPmOpen(true);
          }}
        />
      )}

      {/* Secret PM Inbox Modal */}
      {pmOpen && view && me && (
        <SecretPmModal
          view={view}
          initialTargetGuestId={pmTargetGuestId}
          onSendPm={async (opts) => {
            if (!token.current) return;
            const res = await api.act(code, token.current, {
              type: 'sendPm',
              guestId: opts.targetGuestId,
              threadId: opts.threadId,
              text: opts.text,
            }) as { view: RoomView; threadId?: string };
            applyView(res.view);
            return res.threadId;
          }}
          onClose={() => {
            setPmOpen(false);
            setPmTargetGuestId(null);
          }}
        />
      )}

      {/* Get Started Tutorial Modal (on first visit via invite link / QR) */}
      {tutorialOpen && (
        <GetStartedModal
          onClose={() => {
            setTutorialOpen(false);
            try { localStorage.setItem('bunot:seen-tutorial', '1'); } catch {}
          }}
        />
      )}

      {/* Leave Room Confirmation Modal */}
      {leaveConfirmOpen && (
        <div
          className="wall-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Leave room confirmation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !leaving) setLeaveConfirmOpen(false);
          }}
        >
          <div className="leave-dialog">
            <h2>Are you sure you want to leave?</h2>
            <p>
              {me
                ? me.isHost && total > 1
                  ? 'You will leave this room, your wishlist will be removed from the blackboard, and host controls will pass to the next guest.'
                  : 'You will be removed from this room and your wishlist will be taken down from the blackboard.'
                : 'You will return to the Bunot home screen.'}
            </p>
            <p className="error" role="alert">{leaveError}</p>
            <div className="btns" style={{ justifyContent: 'center', marginTop: 14 }}>
              <button
                type="button"
                className="btn ghost"
                disabled={leaving}
                onClick={() => setLeaveConfirmOpen(false)}
              >
                Stay in room
              </button>
              <button
                type="button"
                className="btn"
                disabled={leaving}
                onClick={confirmLeaveRoom}
              >
                {leaving ? 'Leaving…' : 'Yes, leave'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
