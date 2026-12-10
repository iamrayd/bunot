import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectPresence, type Walk } from './presence';
import { exchange, STALE_MS } from './presenceMemory';
import { parseMove, parseWalk } from './presenceWalk';

const walk: Walk = { x: 0, z: 0, tx: 1, tz: 2 };

describe('validation', () => {
  it('keeps only the four finite numbers, clamped to the floor', () => {
    expect(parseWalk({ ...walk, junk: 1 })).toEqual(walk);
    expect(parseWalk({ x: -99, z: -99, tx: 99, tz: 99 })).toEqual({ x: -4.6, z: -3.5, tx: 4.6, tz: 3.8 });
  });

  it('rejects anything else', () => {
    for (const bad of [null, undefined, 'walk', 3, [], {}, { ...walk, x: '1' }, { ...walk, z: NaN }, { ...walk, tx: Infinity }, { x: 0, z: 0, tx: 0 }]) {
      expect(parseWalk(bad)).toBeNull();
    }
  });

  it('needs a short string id on a move', () => {
    expect(parseMove({ id: 'abc', ...walk })).toEqual({ id: 'abc', ...walk });
    for (const id of [undefined, 7, '', 'x'.repeat(33)]) expect(parseMove({ ...walk, id })).toBeNull();
  });
});

describe('server memory', () => {
  const members = new Set(['a', 'b']);

  it('returns other guests, expires stale entries and forgets removed guests', () => {
    expect(exchange('ROOM1', 'a', walk, members, 1000)).toEqual([]);
    expect(exchange('ROOM1', 'b', null, members, 1001)).toEqual([{ id: 'a', ...walk }]);
    expect(exchange('ROOM2', 'b', null, members, 1002)).toEqual([]);
    expect(exchange('ROOM1', 'b', null, members, 1000 + STALE_MS + 1)).toEqual([]);
    exchange('ROOM1', 'a', walk, members, 50_000);
    expect(exchange('ROOM1', 'b', null, new Set(['b']), 50_001)).toEqual([]);
  });
});

describe('polling without Supabase', () => {
  let replies: unknown[] = [];
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ moves: replies }), { status: 200 }));
  const sent = () => JSON.parse(String(fetchMock.mock.calls.at(-1)![1].body));

  beforeEach(() => { vi.useFakeTimers(); fetchMock.mockClear(); replies = []; vi.stubGlobal('fetch', fetchMock); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('posts the last walk with the token, then settles it at the target', async () => {
    const p = connectPresence({ code: 'ROOM1', token: 't', meId: 'me', onMove: () => {} });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/rooms/ROOM1/presence');
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer t' });
    expect(sent()).toEqual({});
    p.send(walk);
    await vi.advanceTimersByTimeAsync(600);
    expect(sent()).toEqual(walk);
    await vi.advanceTimersByTimeAsync(6000);
    expect(sent()).toEqual({ x: 1, z: 2, tx: 1, tz: 2 });
    p.close();
    const calls = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it('reports valid moves of others once, and repeats only settled ones', async () => {
    const onMove = vi.fn();
    replies = [{ id: 'bo', ...walk }, { id: 'me', ...walk }, { id: 'bad', x: 'no' }];
    const p = connectPresence({ code: 'ROOM1', token: 't', meId: 'me', onMove });
    await vi.advanceTimersByTimeAsync(6000);
    expect(onMove.mock.calls).toEqual([['bo', walk]]);
    onMove.mockClear();
    replies = [{ id: 'bo', x: 1, z: 2, tx: 1, tz: 2 }];
    await vi.advanceTimersByTimeAsync(600);
    expect(onMove).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(6000);
    expect(onMove.mock.calls.length).toBeGreaterThan(1);
    expect(onMove.mock.calls.length).toBeLessThanOrEqual(3);
    p.close();
  });

  it('stays quiet while the tab is hidden and stops after a sign-out', async () => {
    const doc = { hidden: true };
    vi.stubGlobal('document', doc);
    const p = connectPresence({ code: 'ROOM1', token: 't', meId: 'me', onMove: () => {} });
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockImplementationOnce(async () => new Response('{}', { status: 401 }));
    doc.hidden = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    p.close();
  });
});
