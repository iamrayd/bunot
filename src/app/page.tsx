'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import SceneCanvas from '@/components/SceneCanvas';
import GetStartedModal from '@/components/GetStartedModal';
import IdentityFields from '@/components/IdentityFields';
import SoundToggle from '@/components/SoundToggle';
import MusicPlayer from '@/components/MusicPlayer';
import { api, cleanCode, loadProfile, saveProfile, saveRoomKey, saveToken, type Identity } from '@/lib/client';
import { MAX_ROOM_PASSWORD, SWEATERS, type RoomSummary } from '@/lib/types';

type Tab = 'lobby' | 'create' | 'join';

export default function Landing() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [profileSet, setProfileSet] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('lobby');
  const [who, setWho] = useState<Identity>({ name: '', pin: '', sweater: SWEATERS[1] });
  const [roomName, setRoomName] = useState('');
  const [exchangeDate, setExchangeDate] = useState('');
  const [budget, setBudget] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [roomsError, setRoomsError] = useState('');

  useEffect(() => {
    try {
      if (!localStorage.getItem('bunot:seen-tutorial')) {
        setTutorialOpen(true);
      }
    } catch {}
  }, []);

  const fetchRooms = useCallback(async () => {
    setLoadingRooms(true);
    setRoomsError('');
    try {
      const { rooms: list } = await api.list();
      setRooms(list);
    } catch (err) {
      setRoomsError((err as Error).message || 'Could not load rooms.');
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    const saved = loadProfile();
    if (saved) {
      setWho(saved);
      setProfileSet(true);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (profileSet && tab === 'lobby') {
      void fetchRooms();
    }
  }, [profileSet, tab, fetchRooms]);

  function show(next: Tab) { setTab(next); setError(''); }
  function onTabKey(e: React.KeyboardEvent) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const order: Tab[] = ['lobby', 'create', 'join'];
    const i = order.indexOf(tab);
    const next = order[(i + (e.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
    show(next);
    document.getElementById(`tab-${next}`)?.focus();
  }

  function saveIdentity(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = who.name.trim();
    if (!cleanName) { setError('Type your name so everyone knows whose wishlist it is.'); return; }
    if (!/^\d{4}$/.test(who.pin)) { setError('Your User ID needs exactly 4 digits.'); return; }
    const nextWho = { ...who, name: cleanName };
    setWho(nextWho);
    saveProfile(nextWho);
    setError('');
    setProfileSet(true);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!roomName.trim()) { setError('Give the room a name, like "Reyes family Christmas".'); return; }
    setBusy(true); setError('');
    try {
      const { token, roomKey, view } = await api.create({ ...who, roomName, exchangeDate, budget, roomPassword });
      saveToken(view.code, token);
      saveRoomKey(view.code, roomKey);
      router.push(`/r/${view.code}`);
    } catch (err) {
      setError((err as Error).message); setBusy(false);
    }
  }

  function join(e: React.FormEvent) {
    e.preventDefault();
    if (code.length !== 6) { setError('A room code has 6 letters and numbers.'); return; }
    router.push(`/r/${code}`);
  }

  const sweaterHex = `#${(who.sweater || SWEATERS[1]).toString(16).padStart(6, '0')}`;

  return (
    <main className="app">
      <SceneCanvas onReady={(s) => s?.say('Ho ho ho! Pin your wishes on the wall!', 4)} />
      <header className="top">
        <div className="brand"><b>Secret Santa</b><span>christmas wish wall</span></div>
        <button type="button" className="chip" onClick={() => setTutorialOpen(true)}>
          ? How it works
        </button>
        <SoundToggle />
        <MusicPlayer />
      </header>
      {tutorialOpen && (
        <GetStartedModal
          onClose={() => {
            setTutorialOpen(false);
            try { localStorage.setItem('bunot:seen-tutorial', '1'); } catch {}
          }}
        />
      )}
      <section className="panel">
        <h1>Christmas wish wall by the fire</h1>

        {!ready ? (
          <p>Warming up the lodge…</p>
        ) : !profileSet ? (
          <form onSubmit={saveIdentity} noValidate>
            <p>First, create your name and 4-digit User ID so your wishlist stays yours across devices.</p>
            <IdentityFields idPrefix="intro" value={who} onChange={setWho} />
            <p className="error" role="alert">{error}</p>
            <button className="btn" type="submit">Continue</button>
            <p className="note">Use the same Name and User ID on any phone or computer to open your account.</p>
          </form>
        ) : (
          <>
            <div className="profile-chip-bar">
              <span className="profile-chip-who">
                <span className="lobby-user-dot" style={{ backgroundColor: sweaterHex }} aria-hidden="true" />
                <span>Hi, <strong>{who.name}</strong></span>
                <span className="profile-uid">ID: {who.pin}</span>
              </span>
              <button type="button" className="mini" onClick={() => { setError(''); setProfileSet(false); }}>
                Edit
              </button>
            </div>

            <div className="tabs" role="tablist" aria-label="Lobby, start, or join" onKeyDown={onTabKey}>
              <button type="button" role="tab" id="tab-lobby" aria-controls="pane-lobby" aria-selected={tab === 'lobby'} tabIndex={tab === 'lobby' ? 0 : -1} onClick={() => show('lobby')}>Lobby</button>
              <button type="button" role="tab" id="tab-create" aria-controls="pane-create" aria-selected={tab === 'create'} tabIndex={tab === 'create' ? 0 : -1} onClick={() => show('create')}>Start room</button>
              <button type="button" role="tab" id="tab-join" aria-controls="pane-join" aria-selected={tab === 'join'} tabIndex={tab === 'join' ? 0 : -1} onClick={() => show('join')}>Code</button>
            </div>

            {tab === 'lobby' ? (
              <div id="pane-lobby" role="tabpanel" aria-labelledby="tab-lobby" className="room-lobby">
                <div className="room-lobby-head">
                  <span>Available rooms ({rooms.length})</span>
                  <button type="button" className="mini" onClick={fetchRooms} disabled={loadingRooms}>
                    {loadingRooms ? 'Refreshing…' : '↻ Refresh'}
                  </button>
                </div>

                {roomsError && <p className="error" role="alert">{roomsError}</p>}

                {loadingRooms && rooms.length === 0 ? (
                  <p className="hint">Looking for active rooms…</p>
                ) : rooms.length === 0 ? (
                  <div className="room-lobby-empty">
                    <p>No rooms open right now.</p>
                    <button type="button" className="btn" onClick={() => show('create')}>Start the first room</button>
                  </div>
                ) : (
                  <ul className="room-lobby-list">
                    {rooms.map((r) => (
                      <li key={r.code} className="room-lobby-card">
                        <div className="room-lobby-info">
                          <strong>{r.hasPassword ? '🔒 ' : ''}{r.name}</strong>
                          <small>
                            Host: {r.hostName} · <code>{r.code}</code>
                          </small>
                          <div className="room-lobby-badges">
                            <span>👥 {r.guestCount}/{r.maxGuests}</span>
                            <span>📌 {r.wishCount} wishlist{r.wishCount === 1 ? '' : 's'}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn room-lobby-enter"
                          onClick={() => router.push(`/r/${r.code}`)}
                        >
                          Enter
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : tab === 'create' ? (
              <form id="pane-create" role="tabpanel" aria-labelledby="tab-create" onSubmit={create} noValidate>
                <div className="field">
                  <label htmlFor="room-name">Room name</label>
                  <input id="room-name" type="text" maxLength={40} placeholder="e.g. Reyes family Christmas" value={roomName} onChange={(e) => setRoomName(e.target.value)} />
                </div>
                <div className="row">
                  <div className="field">
                    <label htmlFor="room-date">Christmas date <span className="opt">optional</span></label>
                    <input id="room-date" type="date" value={exchangeDate} onChange={(e) => setExchangeDate(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="room-budget">Budget idea <span className="opt">optional</span></label>
                    <input id="room-budget" type="text" maxLength={20} placeholder="e.g. ₱500" value={budget} onChange={(e) => setBudget(e.target.value)} />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="room-password">Room password <span className="opt">optional</span></label>
                  <input id="room-password" type="password" maxLength={MAX_ROOM_PASSWORD} autoComplete="new-password" placeholder="Leave blank for open room" value={roomPassword} onChange={(e) => setRoomPassword(e.target.value)} />
                </div>
                <p className="error" role="alert">{error}</p>
                <button className="btn" type="submit" disabled={busy}>{busy ? 'Opening the lodge…' : 'Start the room'}</button>
                <p className="note">Anyone with the room code can walk around and view wishlists right away.</p>
              </form>
            ) : (
              <form id="pane-join" role="tabpanel" aria-labelledby="tab-join" onSubmit={join} noValidate>
                <div className="field">
                  <label htmlFor="join-code">Room code</label>
                  <input id="join-code" className="code" type="text" maxLength={6} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABC123"
                    value={code} onChange={(e) => setCode(cleanCode(e.target.value))} />
                </div>
                <p className="error" role="alert">{error}</p>
                <button className="btn" type="submit">Enter the lodge</button>
                <p className="note">Ask your host for the 6-character code, or pick a room from the Lobby tab.</p>
              </form>
            )}
          </>
        )}
      </section>
    </main>
  );
}
