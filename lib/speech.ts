import { Speaker } from "./speaker";
import { RecordedSynth, browserPlayer } from "./voice";
import type { Lang } from "./types";

const LOCALE: Record<Lang, string> = { it: "it-IT", en: "en-GB", de: "de-DE" };

/** Voce registrata con ripiego sulla voce del telefono, con coda; vedi voice.ts e speaker.ts. */
export function browserSpeaker(): Speaker {
  const inBrowser = typeof window !== "undefined";
  const device = inBrowser && "speechSynthesis" in window ? window.speechSynthesis : null;
  const synth = inBrowser ? new RecordedSynth(device, browserPlayer()) : null;
  return new Speaker(synth, (text, opts) => {
    if (!device) return { text, lang: LOCALE[opts.lang], rate: opts.rate } as SpeechSynthesisUtterance;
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
  // si taglia solo dove dopo la punteggiatura c'è uno spazio: "3.5" resta intero
  const parts = text.trim().split(/(?<=[.!?]["»”“)]?)\s+/);
  const out: string[] = [];
  let buf = "";
  for (const p of parts) {
    const joined = buf ? `${buf} ${p}` : p;
    if (joined.length > 220 && buf) {
      out.push(buf);
      buf = p;
    } else {
      buf = joined;
    }
  }
  out.push(buf);
  return out;
}
