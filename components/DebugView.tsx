"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { distanceM, formatDistance } from "@/lib/geo";
import { cityLabel, t } from "@/lib/i18n";
import { kidsFor } from "@/lib/kids";
import { curatedNarration } from "@/lib/ai";
import { browserSpeaker } from "@/lib/speech";
import type { Speaker } from "@/lib/speaker";
import { spokenText } from "@/lib/voice-lines";
import VoiceLab from "./VoiceLab";
import type { Catalog, CityId, Lang, LatLng, Sight } from "@/lib/types";

const MapView = dynamic(() => import("./MapView"), { ssr: false });
const NONE: never[] = [];
const NO_IDS = new Set<string>();

/** Clicca un punto: vedi e ascolta cosa partirebbe lì (racconti curati), senza GPS. */
export default function DebugView({ lang, city, setCity, catalog }: { lang: Lang; city: CityId; setCity: (c: CityId) => void; catalog: Catalog }) {
  const [point, setPoint] = useState<LatLng | null>(null);
  const speakerRef = useRef<Speaker | null>(null);
  const stopSample = useRef(() => {});
  useEffect(() => () => speakerRef.current?.stop(), []);
  const listen = (s: Sight, audience: "adulto" | "bambini") => {
    const speaker = (speakerRef.current ??= browserSpeaker());
    stopSample.current();
    speaker.stop();
    speaker.unlock();
    const kid = audience === "bambini" ? kidsFor(city, s.id, lang) : undefined;
    speaker.say(spokenText(curatedNarration(s, lang, audience), kid), { lang, rate: 1 });
  };
  const ranked = point
    ? catalog.sights.map((s) => ({ s, d: distanceM(point, s) })).sort((a, b) => a.d - b.d)
    : [];
  const here = ranked.filter((x) => x.d <= x.s.radiusM);
  const near = ranked.filter((x) => x.d > x.s.radiusM).slice(0, 5);

  const texts = (s: Sight) => {
    const kid = kidsFor(city, s.id, lang);
    return (
      <>
        <p><strong>{t(lang, "settings.audience.adult")}:</strong> {s.story}</p>
        <p className="look">👀 {s.look}</p>
        <button className="btn small soft" onClick={() => listen(s, "adulto")}>▶ {t(lang, "debug.listen")}</button>
        {kid ? (
          <div className="warn">
            <p><strong>{t(lang, "settings.audience.kids")}:</strong> {kid.story}</p>
            <p>🔎 {kid.find}</p>
            <p>❓ {kid.quiz.q}</p>
            <ul>
              {kid.quiz.options.map((o, i) => <li key={o}>{o}{i === kid.quiz.answer ? " ✓" : ""}</li>)}
            </ul>
            <button className="btn small soft" onClick={() => listen(s, "bambini")}>▶ {t(lang, "debug.listen")}</button>
          </div>
        ) : <p className="hint">{t(lang, "kids.none")}</p>}
      </>
    );
  };

  return (
    <section>
      <h2 className="section-title">{t(lang, "debug.title")}</h2>
      <p className="section-sub">{t(lang, "debug.body")}</p>
      <VoiceLab lang={lang} stopRef={stopSample} onStop={() => speakerRef.current?.stop()} />
      <div className="chip-row">
        {(["monaco", "berlino"] as CityId[]).map((c) => (
          <button key={c} className="chip" aria-pressed={city === c} onClick={() => { setCity(c); setPoint(null); }}>{cityLabel(lang, c)}</button>
        ))}
      </div>
      <MapView
        key={city} center={catalog.center} stops={NONE} doneIds={NO_IDS} route={NONE}
        userPos={point} circles={catalog.sights} keepView onPick={setPoint} label={t(lang, "map.label")}
      />
      {point && (
        <>
          <div className="card">
            <div className="label">{t(lang, "debug.here")} · {point.lat.toFixed(5)}, {point.lng.toFixed(5)}</div>
            {here.length === 0 && <p className="hint">{t(lang, "debug.none")}</p>}
            {here.map(({ s, d }, i) => (
              <article key={s.id}>
                <h4>{i + 1}. {s.name} ({formatDistance(d)})</h4>
                {texts(s)}
              </article>
            ))}
          </div>
          <div className="card">
            <div className="label">{t(lang, "debug.near")}</div>
            {near.map(({ s, d }) => (
              <details key={s.id} className="how">
                <summary>{s.name} · {formatDistance(d)}</summary>
                {texts(s)}
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
