import berlino from "@/data/berlino.json";
import monaco from "@/data/monaco.json";
import berlinoDe from "@/data/i18n/berlino.de.json";
import berlinoEn from "@/data/i18n/berlino.en.json";
import monacoDe from "@/data/i18n/monaco.de.json";
import monacoEn from "@/data/i18n/monaco.en.json";
import type { Catalog, CityId, Lang } from "./types";

export const CATALOGS: Record<CityId, Catalog> = {
  monaco: monaco as Catalog,
  berlino: berlino as Catalog,
};

export const CITY_IDS: CityId[] = ["monaco", "berlino"];

type SightText = { short: string; story: string; look: string };
const TRANSLATIONS: Record<CityId, Partial<Record<Lang, Record<string, SightText>>>> = {
  monaco: {
    en: monacoEn as Record<string, SightText>,
    de: monacoDe as Record<string, SightText>,
  },
  berlino: {
    en: berlinoEn as Record<string, SightText>,
    de: berlinoDe as Record<string, SightText>,
  },
};

/** Catalogo con racconti nella lingua scelta (fallback italiano). */
export function localizedCatalog(city: CityId, lang: Lang): Catalog {
  const base = CATALOGS[city];
  if (lang === "it") return base;
  const tr = TRANSLATIONS[city][lang] ?? {};
  return {
    ...base,
    sights: base.sights.map((s) => {
      const t = tr[s.id];
      return t ? { ...s, short: t.short, story: t.story, look: t.look } : s;
    }),
  };
}
