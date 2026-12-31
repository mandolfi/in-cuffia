import type { CityId } from "./types";

/**
 * Musica di sottofondo generativa (WebAudio, nessun file, nessun copyright).
 * Ambient quieto tra una spiegazione e l'altra:
 * - Monaco: calda/acustica (triangolare, pentatonica maggiore, pad lenti)
 * - Berlino: elettronica ambient (sinusoidale + armoniche, minore, pulsazioni morbide)
 * Ducking: si abbassa prima/durante voce e svolte, risale dopo.
 * Parte solo da gesto utente (avvio tour); stop completo a fine tour.
 */

export type MusicStyle = "city" | "ambient";
export interface MusicPrefs {
  enabled: boolean;
  volume: number; // 0..1 (mappato su gain molto basso)
  style: MusicStyle;
}

export const DEFAULT_MUSIC: MusicPrefs = { enabled: true, volume: 0.35, style: "city" };
const MUSIC_KEY = "gt.music";

export function loadMusicPrefs(store: { getItem(k: string): string | null }): MusicPrefs {
  try {
    const raw = store.getItem(MUSIC_KEY);
    if (raw) return { ...DEFAULT_MUSIC, ...(JSON.parse(raw) as Partial<MusicPrefs>) };
  } catch { /* ignore */ }
  return { ...DEFAULT_MUSIC };
}

export function saveMusicPrefs(store: { setItem(k: string, v: string): void }, prefs: MusicPrefs) {
  try {
    store.setItem(MUSIC_KEY, JSON.stringify(prefs));
  } catch { /* ignore */ }
}

const MAX_GAIN = 0.12; // sempre quieta
const DUCK_GAIN = 0.012;

interface CityVoice {
  scale: number[]; // frequenze Hz
  padWave: OscillatorType;
  noteWave: OscillatorType;
  padEverySec: number;
  noteChance: number;
}

const VOICES: Record<CityId | "ambient", CityVoice> = {
  monaco: {
    // Do maggiore pentatonico, registro medio-caldo
    scale: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25],
    padWave: "triangle",
    noteWave: "sine",
    padEverySec: 9,
    noteChance: 0.55,
  },
  berlino: {
    // La minore pentatonico, più elettronico
    scale: [220.0, 261.63, 293.66, 329.63, 392.0, 440.0],
    padWave: "sine",
    noteWave: "triangle",
    padEverySec: 7,
    noteChance: 0.7,
  },
  ambient: {
    scale: [246.94, 293.66, 370.0, 440.0, 493.88],
    padWave: "sine",
    noteWave: "sine",
    padEverySec: 10,
    noteChance: 0.45,
  },
};

type CtxFactory = () => AudioContext;

export class AmbientMusic {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nodes = new Set<OscillatorNode>();
  private prefs: MusicPrefs = { ...DEFAULT_MUSIC };
  private city: CityId = "monaco";
  private ducked = false;
  private step = 0;
  running = false;

  constructor(private factory: CtxFactory = () => new AudioContext()) {}

  private targetGain(): number {
    if (!this.prefs.enabled) return 0;
    return this.ducked ? DUCK_GAIN * this.prefs.volume : MAX_GAIN * this.prefs.volume;
  }

  private ramp(seconds: number) {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(this.targetGain(), now + seconds);
  }

  start(city: CityId, prefs: MusicPrefs) {
    this.city = city;
    this.prefs = prefs;
    if (!prefs.enabled) return;
    if (!this.ctx) {
      this.ctx = this.factory();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = city === "berlino" ? 1600 : 1200;
      this.master.connect(filter);
      filter.connect(this.ctx.destination);
    }
    void this.ctx.resume();
    this.running = true;
    this.ducked = false;
    this.ramp(2.5); // fade-in nelle pause di cammino
    if (!this.timer) {
      this.schedule();
      this.timer = setInterval(() => this.schedule(), 1000);
    }
  }

  /** Abbassa prima/durante la voce. */
  duck() {
    this.ducked = true;
    this.ramp(0.35);
  }

  /** Risale dopo la voce. */
  unduck() {
    this.ducked = false;
    if (this.running) this.ramp(1.8);
  }

  setPrefs(prefs: MusicPrefs) {
    const wasOff = !this.prefs.enabled;
    this.prefs = prefs;
    if (!prefs.enabled) {
      this.ramp(0.4);
      return;
    }
    if (wasOff && this.ctx && !this.running) {
      const ducked = this.ducked;
      this.start(this.city, prefs);
      if (ducked) this.duck();
      return;
    }
    if (this.running) this.ramp(0.6);
  }

  /** Pausa (tour in pausa): silenzio senza distruggere il contesto. */
  pause() {
    if (!this.ctx) return;
    this.ramp(0.5);
    const ctx = this.ctx;
    setTimeout(() => { if (!this.running) void ctx.suspend(); }, 600);
    this.running = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  /** Fine tour: ferma tutto, nessun oscillatore/timer zombie. */
  stop() {
    this.running = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.ctx && this.master) {
      const ctx = this.ctx;
      this.master.gain.cancelScheduledValues(ctx.currentTime);
      this.master.gain.setValueAtTime(this.master.gain.value, ctx.currentTime);
      this.master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.6);
      const nodes = [...this.nodes];
      setTimeout(() => {
        nodes.forEach((n) => { try { n.stop(); } catch { /* già fermo */ } });
        void ctx.close().catch(() => undefined);
      }, 700);
    }
    this.nodes.clear();
    this.ctx = null;
    this.master = null;
  }

  private voice(): CityVoice {
    return VOICES[this.prefs.style === "city" ? this.city : "ambient"];
  }

  private schedule() {
    if (!this.ctx || !this.master || !this.running || !this.prefs.enabled) return;
    const v = this.voice();
    this.step += 1;
    // pad lento ogni padEverySec
    if (this.step % v.padEverySec === 1) {
      const root = v.scale[Math.floor(Math.random() * 3)];
      [root / 2, root, root * 1.5].forEach((freq) => this.tone(freq, v.padWave, v.padEverySec + 2, 0.16));
    }
    // note sparse
    if (Math.random() < v.noteChance) {
      const freq = v.scale[Math.floor(Math.random() * v.scale.length)] * (Math.random() < 0.3 ? 2 : 1);
      this.tone(freq, v.noteWave, 2.8, 0.22);
    }
    if (this.city === "berlino" && this.prefs.style === "city" && this.step % 2 === 0) {
      // pulsazione elettronica morbida, quasi un respiro
      this.tone(110, "sine", 0.9, 0.1);
    }
  }

  private tone(freq: number, wave: OscillatorType, seconds: number, level: number) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.value = freq;
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(level, now + Math.min(1.2, seconds / 3));
    gain.gain.linearRampToValueAtTime(0, now + seconds);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + seconds + 0.1);
    this.nodes.add(osc);
    osc.onended = () => this.nodes.delete(osc);
  }
}
