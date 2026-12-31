import { Speaker } from "./speaker";
import type { Lang } from "./types";

const LOCALE: Record<Lang, string> = { it: "it-IT", en: "en-GB", de: "de-DE" };

/** Voce del telefono (speechSynthesis) con coda; vedi speaker.ts. */
export function browserSpeaker(): Speaker {
  const synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
  return new Speaker(synth, (text, opts) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LOCALE[opts.lang];
    u.rate = opts.rate;
    const voice = pickVoice(opts.lang);
    if (voice) u.voice = voice;
    return u;
  });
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
