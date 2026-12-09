// The table's sounds (Godot SoundBank.cs). The recorded ones are Kenney CC0 takes in assets/free/kenney/audio: each
// play picks a take at random, never the one that sound played last, at a slightly varied pitch, so repeated moves
// don't sound looped. The three musical cues (a turn starting, victory, defeat) are synthesized marimba notes, ported
// from SoundBank.cs. Everything plays through Web Audio once the first pointer or key press unlocks it; with no Web
// Audio at all (node, jsdom) every call is a silent no-op.

/** Every sound: the six recorded table sounds, and the three synthesized cues. */
export type SoundId = 'place' | 'dice' | 'knock' | 'click' | 'hit' | 'wood' | 'turn' | 'victory' | 'defeat';
export type RecordedId = 'place' | 'dice' | 'knock' | 'click' | 'hit' | 'wood';

/** Where the recorded takes are served (copied from godot/assets/free/kenney/audio by scripts/copy-assets.mjs). */
export const SOUND_DIR = 'assets/free/kenney/audio/';

const takes = (name: string): string[] => [0, 1, 2, 3, 4].map((i) => `${name}_${String(i).padStart(3, '0')}`);

/**
 * The takes of each recorded sound, how loud it plays (dB) and how far its pitch may wander (SoundBank.Recorded).
 * place is Godot's Step, knock its Block and wood its Destroy.
 */
export const RECORDED: Readonly<Record<RecordedId, { readonly files: readonly string[]; readonly db: number; readonly pitch: number }>> = {
  click: { files: ['click_002', 'click_003', 'click_004', 'click_005'], db: -9, pitch: 0.06 },
  place: { files: ['chip-lay-1', 'chip-lay-2', 'chip-lay-3'], db: -4, pitch: 0.08 },
  dice: { files: ['die-throw-1', 'die-throw-2', 'die-throw-3', 'die-throw-4'], db: -5, pitch: 0.05 },
  hit: { files: takes('impactWood_medium'), db: -2, pitch: 0.06 },
  knock: { files: takes('impactSoft_medium'), db: -1, pitch: 0.06 },
  wood: { files: takes('impactWood_heavy'), db: 0, pitch: 0.05 },
};

/** At most this many sounds at once (SoundBank.PoolSize); the oldest stops for a new one. */
const POOL_SIZE = 12;
/** The synthesized cues' sample rate (SoundBank.MixRate). */
const MIX_RATE = 22050;
/** The peak every synthesized sound is normalized to. */
const PEAK = 0.45;

/** A random take of `count`, never `last` when there is a choice (SoundBank.Play). */
export function pickTake(count: number, last: number, random: () => number): number {
  if (count <= 1) return 0;
  let take = Math.floor(random() * (count - (last >= 0 ? 1 : 0)));
  if (last >= 0 && take >= last) take++;
  return take;
}

const samples = (seconds: number): number => Math.trunc(seconds * MIX_RATE);

/** A small seeded generator for the mallet knock's noise (each note its own, as Godot seeds by frequency). */
function noise(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** A marimba-like note: a wooden bar struck by a soft mallet (SoundBank.AddNote). */
function addNote(b: Float32Array, freq: number, start: number, length: number, gain: number): void {
  const rng = noise(Math.trunc(freq));
  const s0 = samples(start), n = samples(length);
  const decay = 5 / length;
  let lp = 0;
  for (let i = 0; i < n && s0 + i < b.length; i++) {
    const t = i / MIX_RATE;
    const attack = Math.min(1, t / 0.003);
    const tail = Math.min(1, (n - i) / samples(0.02));
    const tone = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * decay)
      + 0.22 * Math.sin(2 * Math.PI * freq * 3.98 * t) * Math.exp(-t * decay * 5)
      + 0.06 * Math.sin(2 * Math.PI * freq * 9.9 * t) * Math.exp(-t * decay * 12);
    lp += 0.3 * (rng() * 2 - 1 - lp);
    const knock = 0.25 * lp * Math.exp(-t * 300);
    b[s0 + i]! += gain * attack * tail * (tone + knock);
  }
}

function phrase(notes: readonly number[], gap: number, length: number): Float32Array {
  const b = new Float32Array(samples(length));
  notes.forEach((f, k) => {
    const start = k * gap;
    addNote(b, f, start, k === notes.length - 1 ? length - start : gap * 2.2, 1);
  });
  return b;
}

/** The three cues, faded in and out and normalized (SoundBank.Synthesize). */
export function synthesize(id: 'turn' | 'victory' | 'defeat'): Float32Array {
  let b: Float32Array;
  if (id === 'turn') {
    // A soft two-note call, rising a fifth.
    b = new Float32Array(samples(0.6));
    addNote(b, 440.0, 0, 0.5, 0.7);
    addNote(b, 659.25, 0.11, 0.49, 0.7);
  } else if (id === 'victory') b = phrase([392.0, 493.88, 587.33, 783.99], 0.14, 1.3);
  else b = phrase([392.0, 311.13, 261.63], 0.22, 1.3);
  const fin = Math.min(samples(0.002), b.length), fout = Math.min(samples(0.03), b.length);
  for (let i = 0; i < fin; i++) b[i]! *= i / fin;
  for (let i = 0; i < fout; i++) b[b.length - 1 - i]! *= i / fout;
  let max = 0;
  for (const x of b) max = Math.max(max, Math.abs(x));
  if (max > 0) for (let i = 0; i < b.length; i++) b[i]! *= PEAK / max;
  return b;
}

type AudioContextLike = AudioContext;

function audioContextClass(): (new () => AudioContextLike) | null {
  const g = globalThis as unknown as { AudioContext?: new () => AudioContextLike; webkitAudioContext?: new () => AudioContextLike };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

/**
 * The sound bank. `volume` (0..1) scales everything and acts on the next sound; `muted` silences it. Call `unlock()`
 * from a user gesture, or `listen()` once to unlock on the first pointer or key press anywhere.
 */
export class SoundBank {
  private ctx: AudioContextLike | null = null;
  private master: GainNode | null = null;
  private readonly buffers = new Map<SoundId, AudioBuffer[]>();
  private loading: Promise<void> | null = null;
  private readonly lastTake = new Map<SoundId, number>();
  private readonly playing: AudioBufferSourceNode[] = [];
  private _volume = 1;
  private _muted = false;
  private unlisten: (() => void) | null = null;

  constructor(private readonly base = `${import.meta.env.BASE_URL}${SOUND_DIR}`, private readonly random: () => number = Math.random) {}

  get volume(): number { return this._volume; }
  set volume(v: number) {
    this._volume = Math.min(1, Math.max(0, v));
    this.applyMaster();
  }

  get muted(): boolean { return this._muted; }
  set muted(m: boolean) {
    this._muted = m;
    this.applyMaster();
  }

  /** Unlocks audio on the first pointer press or key press in the page (browsers start audio only from a gesture). */
  listen(target: EventTarget | null = typeof window === 'undefined' ? null : window): void {
    if (target === null || this.unlisten !== null) return;
    const go = (): void => { this.unlock(); };
    const opts = { capture: true } as const;
    target.addEventListener('pointerdown', go, opts);
    target.addEventListener('keydown', go, opts);
    this.unlisten = () => {
      target.removeEventListener('pointerdown', go, opts);
      target.removeEventListener('keydown', go, opts);
    };
  }

  /** Makes (or resumes) the audio context and starts loading the takes. Safe to call often; a no-op without Web Audio. */
  unlock(): void {
    try {
      if (this.ctx === null) {
        const Ctx = audioContextClass();
        if (Ctx === null) return;
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        this.applyMaster();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      this.loading ??= this.load(this.ctx);
    } catch (e) {
      console.warn('Sound is unavailable:', e);
    }
  }

  /** Plays a sound at `volume` (0..1, on top of the bank's own volume). Never throws; silent until unlocked and loaded. */
  play(id: SoundId, volume = 1): void {
    const ctx = this.ctx, master = this.master;
    if (ctx === null || master === null || this._muted || ctx.state !== 'running') return;
    const list = this.buffers.get(id);
    if (list === undefined || list.length === 0) return;
    try {
      const take = pickTake(list.length, this.lastTake.get(id) ?? -1, this.random);
      this.lastTake.set(id, take);
      const rec = id in RECORDED ? RECORDED[id as RecordedId] : null;
      const source = ctx.createBufferSource();
      source.buffer = list[take]!;
      source.playbackRate.value = 1 + (rec?.pitch ?? 0) * (this.random() * 2 - 1);
      const gain = ctx.createGain();
      gain.gain.value = Math.pow(10, (rec?.db ?? 0) / 20) * Math.min(1, Math.max(0, volume));
      source.connect(gain).connect(master);
      if (this.playing.length >= POOL_SIZE) this.playing.shift()?.stop();
      this.playing.push(source);
      source.onended = () => {
        const i = this.playing.indexOf(source);
        if (i >= 0) this.playing.splice(i, 1);
        gain.disconnect();
      };
      source.start();
    } catch (e) {
      console.warn(`Could not play ${id}:`, e);
    }
  }

  dispose(): void {
    this.unlisten?.();
    this.unlisten = null;
    for (const s of this.playing) { try { s.stop(); } catch { /* already stopped */ } }
    this.playing.length = 0;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.master = null;
    this.buffers.clear();
    this.loading = null;
  }

  private applyMaster(): void {
    if (this.master !== null) this.master.gain.value = this._muted ? 0 : this._volume;
  }

  /** Fetches and decodes every take (a take that fails is reported and skipped), and synthesizes the cues. */
  private async load(ctx: AudioContextLike): Promise<void> {
    for (const id of ['turn', 'victory', 'defeat'] as const) {
      const data = synthesize(id);
      const buf = ctx.createBuffer(1, data.length, MIX_RATE);
      buf.getChannelData(0).set(data);
      this.buffers.set(id, [buf]);
    }
    await Promise.all((Object.keys(RECORDED) as RecordedId[]).map(async (id) => {
      const loaded = await Promise.all(RECORDED[id].files.map(async (f) => {
        try {
          const res = await fetch(`${this.base}${f}.ogg`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return await ctx.decodeAudioData(await res.arrayBuffer());
        } catch (e) {
          console.warn(`Missing sound ${this.base}${f}.ogg:`, e);
          return null;
        }
      }));
      if (this.ctx === ctx) this.buffers.set(id, loaded.filter((b): b is AudioBuffer => b !== null));
    }));
  }
}

/** The app's one sound bank. */
export const soundBank = new SoundBank();
