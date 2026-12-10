import type { Walk } from './presence';

const within = (n: unknown, min: number, max: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null);

/** Validates an untrusted walk and clamps it to the floor. */
export function parseWalk(raw: unknown): Walk | null {
  const w = (raw ?? {}) as Record<string, unknown>;
  const x = within(w.x, -4.6, 4.6), z = within(w.z, -3.5, 3.8), tx = within(w.tx, -4.6, 4.6), tz = within(w.tz, -3.5, 3.8);
  return x === null || z === null || tx === null || tz === null ? null : { x, z, tx, tz };
}

export function parseMove(raw: unknown): ({ id: string } & Walk) | null {
  const id = (raw as { id?: unknown } | null)?.id;
  const walk = parseWalk(raw);
  return walk && typeof id === 'string' && id.length > 0 && id.length <= 32 ? { id, ...walk } : null;
}
