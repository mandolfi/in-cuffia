import type { Lang } from "./types";

const LOCALE: Record<Lang, string> = { it: "it-IT", en: "en-GB", de: "de-DE" };

export interface SpeakOptions {
  lang: Lang;
  rate: number;
  onStart?: () => void;
  onEnd?: () => void;
}

/** Voce del telefono (speechSynthesis). Ritorna false se non disponibile. */
export function speak(text: string, opts: SpeakOptions): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  window.speechSynthesis.cancel();
  const chunks = splitSentences(text);
  chunks.forEach((chunk, i) => {
    const u = new SpeechSynthesisUtterance(chunk);
    u.lang = LOCALE[opts.lang];
    u.rate = opts.rate;
    const voice = pickVoice(opts.lang);
    if (voice) u.voice = voice;
    if (i === 0 && opts.onStart) u.onstart = opts.onStart;
    if (i === chunks.length - 1 && opts.onEnd) u.onend = opts.onEnd;
    window.speechSynthesis.speak(u);
  });
  return true;
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

export function pauseSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.pause();
}

export function resumeSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.resume();
}

function pickVoice(lang: Lang): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang.toLowerCase().startsWith(lang) && v.localService) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(lang)) ??
    null
  );
}

export function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]+["»)]?\s*/g);
  if (!parts) return [text];
  const out: string[] = [];
  let buf = "";
  for (const p of parts) {
    if ((buf + p).length > 220 && buf) {
      out.push(buf.trim());
      buf = p;
    } else {
      buf += p;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out.length ? out : [text];
}
