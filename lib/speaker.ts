import { splitSentences } from "./speech";
import type { Lang } from "./types";

export interface Synth {
  speak(u: SpeechSynthesisUtterance): void;
  cancel(): void;
}

export interface SayOptions {
  lang: Lang;
  rate: number;
  onEnd?: () => void;
}

interface Chunk { text: string; opts: SayOptions; last: boolean }

/**
 * Coda della voce, una frase alla volta. Un'indicazione passa davanti al resto
 * del racconto senza cancellarlo; pausa e ripresa ripartono dalla frase.
 */
export class Speaker {
  private queue: Chunk[] = [];
  private current: Chunk | null = null;
  private token = 0;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  paused = false;
  onChange?: () => void;

  constructor(
    private synth: Synth | null,
    private make: (text: string, opts: SayOptions) => SpeechSynthesisUtterance,
  ) {}

  get busy(): boolean {
    return this.current !== null || this.queue.length > 0;
  }

  /** Sostituisce tutto ciò che sta dicendo. */
  say(text: string, opts: SayOptions) {
    this.reset();
    if (!this.synth) { opts.onEnd?.(); return; }
    this.queue = this.chunks(text, opts);
    this.next();
  }

  /** Dopo la frase in corso, prima del resto. */
  announce(text: string, opts: SayOptions) {
    if (!this.synth) return;
    this.queue.unshift(...this.chunks(text, opts));
    if (!this.current) this.next();
  }

  pause() {
    if (!this.busy || this.paused) return;
    this.paused = true;
    if (this.current) this.queue.unshift(this.current);
    this.halt();
    this.onChange?.();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.next();
  }

  stop() {
    this.reset();
    this.onChange?.();
  }

  /** iOS: la prima voce deve partire da un tocco dell'utente. */
  unlock() {
    if (this.synth && !this.busy) this.synth.speak(this.make(" ", { lang: "en", rate: 1 }));
  }

  private chunks(text: string, opts: SayOptions): Chunk[] {
    const parts = splitSentences(text);
    return parts.map((p, i) => ({ text: p, opts, last: i === parts.length - 1 }));
  }

  private halt() {
    this.token += 1;
    this.current = null;
    if (this.watchdog) clearTimeout(this.watchdog);
    this.synth?.cancel();
  }

  private reset() {
    this.queue = [];
    this.paused = false;
    this.halt();
  }

  private next() {
    if (this.paused || !this.synth) return;
    const chunk = this.queue.shift() ?? null;
    this.current = chunk;
    if (chunk) {
      const token = ++this.token;
      const done = () => {
        if (token !== this.token) return;
        if (this.watchdog) clearTimeout(this.watchdog);
        this.current = null;
        if (chunk.last) chunk.opts.onEnd?.();
        this.next();
      };
      const u = this.make(chunk.text, chunk.opts);
      u.onend = done;
      u.onerror = done;
      // alcuni browser non chiamano mai onend
      this.watchdog = setTimeout(done, 5000 + (chunk.text.length * 120) / chunk.opts.rate);
      this.synth.speak(u);
    }
    this.onChange?.();
  }
}
