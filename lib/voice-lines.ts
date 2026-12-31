import { curatedNarration } from "./ai";
import { CITY_IDS, localizedCatalog } from "./catalog";
import { t } from "./i18n";
import { kidsFor } from "./kids";
import { splitSentences } from "./speech";
import type { Narration } from "./types";
import type { KidsContent } from "./kids";
import type { Lang } from "./types";

/** Il testo che l'app legge per un luogo: racconto, cosa guardare e, per i bambini, il quiz. */
export function spokenText(narration: Narration, kid: KidsContent | undefined): string {
  const quiz = kid ? ` ${t(narration.lang, "kids.quiz")}: ${kid.quiz.q} ${kid.quiz.options.join(". ")}.` : "";
  return `${narration.text} ${narration.look}${quiz}`;
}

/** Tutte le frasi dei racconti curati, come le riceve la voce. */
export function curatedLines(): { lang: Lang; text: string }[] {
  const lines = new Map<string, { lang: Lang; text: string }>();
  for (const city of CITY_IDS) {
    for (const lang of ["it", "en", "de"] as Lang[]) {
      for (const sight of localizedCatalog(city, lang).sights) {
        for (const audience of ["adulto", "bambini"] as const) {
          const kid = audience === "bambini" ? kidsFor(city, sight.id, lang) : undefined;
          for (const part of splitSentences(spokenText(curatedNarration(sight, lang, audience), kid))) {
            const text = part.trim();
            if (text) lines.set(`${lang}|${text}`, { lang, text });
          }
        }
      }
    }
  }
  return [...lines.values()];
}
