"use client";

import { useEffect, useRef } from "react";
import { t } from "@/lib/i18n";
import type { Lang } from "@/lib/types";

/** Confronto delle voci: campioni registrati di Supertonic e voce del telefono. */
export default function VoiceLab({ lang, onStop, stopRef }: {
  lang: Lang;
  /** Ferma il racconto in corso. */
  onStop: () => void;
  /** Qui il genitore trova come fermare il campione. */
  stopRef: { current: () => void };
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stop = () => {
    onStop();
    audioRef.current?.pause();
    window.speechSynthesis?.cancel();
  };
  useEffect(() => {
    stopRef.current = () => audioRef.current?.pause();
    return () => {
      audioRef.current?.pause();
      window.speechSynthesis?.cancel();
    };
  }, [stopRef]);

  const sample = (voice: number) => {
    stop();
    audioRef.current = new Audio(`/voce/prova/${lang}-${voice}.mp3`);
    void audioRef.current.play();
  };
  const phone = () => {
    stop();
    const u = new SpeechSynthesisUtterance(t(lang, "debug.sample"));
    u.lang = { it: "it-IT", en: "en-GB", de: "de-DE" }[lang];
    window.speechSynthesis?.speak(u);
  };

  return (
    <div className="card">
      <div className="label">{t(lang, "debug.voices")}</div>
      <div className="chip-row">
        {Array.from({ length: 10 }, (_, i) => (
          <button key={i} className="chip" onClick={() => sample(i)}>
            {i + 1}{i === 0 ? ` · ${t(lang, "debug.current")}` : ""}
          </button>
        ))}
        <button className="chip" onClick={phone}>{t(lang, "debug.phone")}</button>
        <button className="chip" onClick={stop}>⏹ {t(lang, "debug.stop")}</button>
      </div>
    </div>
  );
}
