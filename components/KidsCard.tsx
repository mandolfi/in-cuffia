"use client";

import { useState } from "react";
import { t } from "@/lib/i18n";
import { kidsFor } from "@/lib/kids";
import type { Audience, CityId, Lang } from "@/lib/types";

export function AudienceToggle({ lang, audience, onChange }: { lang: Lang; audience: Audience; onChange: (a: Audience) => void }) {
  return (
    <div className="chip-row" role="group" aria-label={t(lang, "settings.audience")} style={{ marginTop: 14 }}>
      {([["adulto", "settings.audience.adult"], ["bambini", "settings.audience.kids"]] as const).map(([v, label]) => (
        <button key={v} className="chip" aria-pressed={audience === v} onClick={() => onChange(v)}>{t(lang, label)}</button>
      ))}
    </div>
  );
}

/** Gioco per i bambini: caccia alla cosa e quiz, con caramella dai genitori. */
export default function KidsCard({ lang, city, id, sweets, onSweet }: { lang: Lang; city: CityId; id: string; sweets: number; onSweet: () => void }) {
  const kid = kidsFor(city, id, lang);
  const [found, setFound] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  if (!kid) return <p className="hint">{t(lang, "kids.none")}</p>;
  const right = picked === kid.quiz.answer;
  return (
    <div className="warn">
      <strong>🔎 {t(lang, "kids.find")}</strong>
      <p>{kid.find}</p>
      <button className="btn small" disabled={found} onClick={() => { setFound(true); onSweet(); }}>{t(lang, "kids.found")}</button>
      <p><strong>❓ {kid.quiz.q}</strong></p>
      <div className="chip-row">
        {kid.quiz.options.map((o, i) => (
          <button
            key={o} className="chip" aria-pressed={picked === i} disabled={right}
            onClick={() => { setPicked(i); if (i === kid.quiz.answer) onSweet(); }}
          >
            {o}
          </button>
        ))}
      </div>
      {picked !== null && <p role="status">{t(lang, right ? "kids.right" : "kids.wrong")}</p>}
      <p className="hint">🍬 {t(lang, "kids.sweets", { n: sweets })}</p>
    </div>
  );
}
