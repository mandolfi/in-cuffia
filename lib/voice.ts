import type { Synth } from "./speaker";
import type { Lang } from "./types";

/** Nome del file di una frase registrata: dipende da lingua e testo, così un testo cambiato non suona vecchio. */
export function clipPath(lang: Lang, text: string): string {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (const ch of `${lang}|${text}`) {
    const c = ch.codePointAt(0)!;
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
  }
  return `/voce/${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}.mp3`;
}

export interface ClipPlayer {
  /** Si risolve a fine file; fallisce se il file non si può suonare. */
  play(url: string, rate: number): Promise<void>;
  stop(): void;
  unlock(): void;
}

/** Suona le frasi registrate; per le altre (AI, svolte) usa la voce del telefono. */
export class RecordedSynth implements Synth {
  private token = 0;

  constructor(private device: Synth | null, private player: ClipPlayer) {}

  speak(u: SpeechSynthesisUtterance) {
    const text = u.text.trim();
    if (!text) {
      this.player.unlock();
      this.device?.speak(u);
      return;
    }
    const token = ++this.token;
    this.player.play(clipPath(u.lang.slice(0, 2) as Lang, text), u.rate).then(
      () => { if (token === this.token) u.onend?.({} as SpeechSynthesisEvent); },
      () => {
        if (token !== this.token) return;
        if (this.device) this.device.speak(u);
        else u.onerror?.({} as SpeechSynthesisErrorEvent);
      },
    );
  }

  cancel() {
    this.token += 1;
    this.player.stop();
    this.device?.cancel();
  }
}

const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";

/** Un solo elemento audio, sbloccato dal primo tocco (serve su iPhone). */
export function browserPlayer(): ClipPlayer {
  const audio = new Audio();
  let generation = 0;
  let url = "";
  return {
    async play(path, rate) {
      const mine = ++generation;
      const res = await fetch(path, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) throw new Error(`clip ${res.status}`);
      const blob = await res.blob();
      // fermata nel frattempo: resta in sospeso, nessuno la aspetta più
      if (mine !== generation) return new Promise<void>(() => {});
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      audio.src = url;
      audio.playbackRate = rate;
      return new Promise<void>((resolve, reject) => {
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error("clip"));
        audio.play().catch(reject);
      });
    },
    stop() {
      generation += 1;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    },
    unlock() {
      audio.src = SILENCE;
      void audio.play().catch(() => {});
    },
  };
}
