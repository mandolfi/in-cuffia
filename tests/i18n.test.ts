import { describe, expect, it } from "vitest";
import { CATALOGS, localizedCatalog } from "@/lib/catalog";
import { DEFAULT_LANG, STRINGS, t, themeLabel } from "@/lib/i18n";
import { turnText } from "@/lib/routing";
import { relativeDirection } from "@/lib/geo";
import type { Lang } from "@/lib/types";

describe("i18n UI", () => {
  it("default English, chiavi identiche in en/it/de, nessuna stringa vuota", () => {
    expect(DEFAULT_LANG).toBe("en");
    const keys = Object.keys(STRINGS.en).sort();
    for (const lang of ["it", "de"] as Lang[]) {
      expect(Object.keys(STRINGS[lang]).sort()).toEqual(keys);
    }
    for (const lang of ["en", "it", "de"] as Lang[]) {
      for (const [k, v] of Object.entries(STRINGS[lang])) {
        expect(v.trim().length, `${lang}:${k}`).toBeGreaterThan(0);
      }
    }
  });

  it("interpolazione parametri e temi localizzati", () => {
    expect(t("en", "city.progress", { city: "Munich", heard: 3, total: 36 })).toContain("3/36");
    expect(themeLabel("de", "berlino", "storia")).toContain("Mauer");
    expect(themeLabel("en", "monaco", "birra")).toContain("Beer");
    expect(themeLabel("it", "monaco", "verde")).toBe("Verde e Isar");
  });

  it("svolte e direzioni nelle tre lingue", () => {
    const step = { distance: 10, name: "Leopoldstraße", maneuver: { type: "turn", modifier: "right", location: [11.58, 48.15] as [number, number] } };
    expect(turnText(step, "en")).toBe("Turn right onto Leopoldstraße");
    expect(turnText(step, "it")).toBe("Gira a destra su Leopoldstraße");
    expect(turnText(step, "de")).toBe("Rechts abbiegen in die Leopoldstraße");
    expect(relativeDirection(0, 90, "en")).toBe("on your right");
    expect(relativeDirection(0, 90, "de")).toBe("rechts von dir");
  });
});

describe("racconti curati multilingua", () => {
  it("ogni luogo ha short/story/look in en e de, diversi dall'italiano, date preservate", () => {
    for (const city of ["monaco", "berlino"] as const) {
      const itCat = CATALOGS[city];
      for (const lang of ["en", "de"] as Lang[]) {
        const cat = localizedCatalog(city, lang);
        expect(cat.sights).toHaveLength(itCat.sights.length);
        cat.sights.forEach((s, i) => {
          const orig = itCat.sights[i];
          expect(s.id).toBe(orig.id);
          expect(s.story.length).toBeGreaterThan(200);
          expect(s.look.length).toBeGreaterThan(15);
          expect(s.short.length).toBeGreaterThan(10);
          expect(s.story).not.toBe(orig.story);
          const years = orig.story.match(/\b(1[0-9]{3}|20[0-9]{2})\b/g) ?? [];
          for (const y of years) expect(s.story, `${city}/${lang}/${s.id} anno ${y}`).toContain(y);
        });
      }
    }
  });
});
