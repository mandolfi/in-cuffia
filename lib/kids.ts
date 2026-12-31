import de from "@/data/kids/monaco.de.json";
import en from "@/data/kids/monaco.en.json";
import it from "@/data/kids/monaco.it.json";
import type { CityId, Lang } from "./types";

/** Contenuti per bambini: [racconto, cerca, domanda, opzione0, opzione1, opzione2, indice giusto]. */
type Row = (string | number)[];
const DATA: Partial<Record<CityId, Record<Lang, Record<string, Row>>>> = {
  monaco: { it, en, de },
};

export interface KidsContent {
  story: string;
  find: string;
  quiz: { q: string; options: string[]; answer: number };
}

export function kidsFor(city: CityId, id: string, lang: Lang): KidsContent | undefined {
  const row = DATA[city]?.[lang][id];
  if (!row) return undefined;
  const [story, find, q, a, b, c, right] = row as [string, string, string, string, string, string, number];
  // ruota le opzioni in base al luogo, così la risposta giusta non è sempre nello stesso posto
  const shift = [...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 3;
  const options = [a, b, c].map((_, i, all) => all[(i + shift) % 3]);
  return { story, find, quiz: { q, options, answer: (right - shift + 3) % 3 } };
}
