// A struck coin rings. Four partials of a small disc, plus a thud from the press.
let ctx: AudioContext | null = null;
export let muted = localStorage.getItem('twain.mute') === '1';
export const toggleMute = () => { muted = !muted; localStorage.setItem('twain.mute', muted ? '1' : '0'); return muted; };

function ring(freqs: number[], length: number, gain: number) {
  const t = ctx!.currentTime;
  freqs.forEach((f, i) => {
    const o = ctx!.createOscillator(), g = ctx!.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain / (i + 1), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length / (1 + i * 0.5));
    o.connect(g).connect(ctx!.destination);
    o.start(t);
    o.stop(t + length);
  });
}
export function play(kind: 'strike' | 'split') {
  if (muted) return;
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    if (kind === 'split') return ring([1480, 2310, 5200], 0.35, 0.05);
    ring([2637, 5380, 7900, 10900], 1.5, 0.07);
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.22);
  } catch { /* no audio here; the strike still happens */ }
}
