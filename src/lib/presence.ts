import { parseMove } from './presenceWalk';

export type Walk = { x: number; z: number; tx: number; tz: number };

const POLL_MS = 600;
const RESEND_MS = 3000;
/** A walk this old has finished, so it is re-sent as standing at its target. */
const SETTLE_MS = 5000;

const hidden = () => typeof document !== 'undefined' && document.hidden;

export function connectPresence(o: { code: string; token: string; meId: string; onMove: (id: string, walk: Walk) => void }): { send(walk: Walk): void; close(): void } {
  let last: Walk | null = null;
  let lastAt = 0;
  let closed = false;
  const seen = new Map<string, { key: string; at: number }>();

  const current = (): Walk | null =>
    last && Date.now() - lastAt >= SETTLE_MS ? { x: last.tx, z: last.tz, tx: last.tx, tz: last.tz } : last;

  /** Skips repeats, which would pull a walking guest back. Standing repeats pass now and then for late scenes. */
  const receive = (raw: unknown) => {
    const move = parseMove(raw);
    if (closed || !move || move.id === o.meId) return;
    const { id, ...walk } = move;
    const key = JSON.stringify(walk);
    const prev = seen.get(id);
    const standing = walk.x === walk.tx && walk.z === walk.tz;
    if (prev?.key === key && !(standing && Date.now() - prev.at >= RESEND_MS)) return;
    seen.set(id, { key, at: Date.now() });
    o.onMove(id, walk);
  };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let publish = () => {};
  let stop = () => {};

  if (url && anon) {
    let timer: ReturnType<typeof setInterval> | undefined;
    import('@supabase/supabase-js').then(({ createClient }) => {
      if (closed) return;
      const client = createClient(url, anon, { auth: { persistSession: false } });
      let ready = false;
      const channel = client.channel(`walk:${o.code}`)
        .on('broadcast', { event: 'walk' }, ({ payload }) => receive(payload));
      publish = () => {
        const walk = current();
        if (ready && walk && !hidden()) void channel.send({ type: 'broadcast', event: 'walk', payload: { id: o.meId, ...walk } });
      };
      channel.subscribe((status) => { ready = status === 'SUBSCRIBED'; publish(); });
      timer = setInterval(publish, RESEND_MS);
      stop = () => { clearInterval(timer); void client.removeChannel(channel); };
    }).catch(() => { /* walking stays local */ });
  } else {
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!hidden()) {
        try {
          const res = await fetch(`/api/rooms/${o.code}/presence`, {
            method: 'POST', cache: 'no-store',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${o.token}` },
            body: JSON.stringify(current() ?? {}),
          });
          if (res.status === 401 || res.status === 404) return;
          const data = await res.json();
          if (Array.isArray(data.moves)) data.moves.forEach(receive);
        } catch { /* try again */ }
      }
      if (!closed) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, 0);
    stop = () => clearTimeout(timer);
  }

  return {
    send(walk) { last = walk; lastAt = Date.now(); publish(); },
    close() { closed = true; stop(); },
  };
}
