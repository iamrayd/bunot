/**
 * Small synthesized sounds. No audio files.
 * Browsers only allow sound after a tap or key press, so `unlockSound` must run inside one first.
 */
type AudioCtor = typeof AudioContext;

let ctx: AudioContext | null = null;
let muted = false;

export function setMuted(next: boolean) { muted = next; }

export function unlockSound() {
  try {
    const Ctor: AudioCtor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch { /* no sound on this device */ }
}

const ready = () => (!muted && ctx && ctx.state === 'running' ? ctx : null);

/** A bell: one tone plus two quieter, shorter overtones. */
function bell(c: AudioContext, freq: number, delay: number, seconds: number, volume: number) {
  const t = c.currentTime + delay;
  for (const [mult, amp, len] of [[1, 1, 1], [2.76, 0.3, 0.5], [5.4, 0.1, 0.25]]) {
    const osc = c.createOscillator(), gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq * mult;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume * amp, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds * len);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + seconds * len + 0.05);
  }
}

function run(fn: (c: AudioContext) => void) {
  const c = ready();
  if (!c) return;
  try { fn(c); } catch { /* sound is never worth an error */ }
}

export const play = {
  /** Someone joined, or sound was turned on. */
  join: () => run((c) => bell(c, 1318.5, 0, 0.7, 0.06)),
};
