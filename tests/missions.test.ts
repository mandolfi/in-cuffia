import { describe, expect, it } from "vitest";
import { CATALOGS } from "@/lib/catalog";
import { addPlayer, award, emptyGame, loadGame, missionsFor, saveGame, scores, undo } from "@/lib/missions";

const two = () => addPlayer(addPlayer(emptyGame(), "Anna"), "Luca");

describe("missioni", () => {
  it("chi trova per primo prende 10 punti, gli altri 5", () => {
    const g = award(two(), "drago", "Luca", ["Anna"]);
    expect(scores(g)).toEqual([{ name: "Luca", points: 10, firsts: 1 }, { name: "Anna", points: 5, firsts: 0 }]);
  });

  it("una missione fatta non si può riassegnare, ma si può annullare", () => {
    const g = award(two(), "drago", "Luca", []);
    expect(award(g, "drago", "Anna", [])).toBe(g);
    expect(scores(undo(g, "drago")).every((s) => s.points === 0)).toBe(true);
  });

  it("il primo deve essere un giocatore e non conta due volte", () => {
    const g = two();
    expect(award(g, "drago", "Zio", [])).toBe(g);
    expect(scores(award(g, "drago", "Anna", ["Anna", "Zio"]))[0]).toEqual({ name: "Anna", points: 10, firsts: 1 });
  });

  it("nomi puliti, senza doppioni, al massimo sei", () => {
    let g = addPlayer(addPlayer(emptyGame(), "  Anna "), "anna");
    expect(g.players).toEqual(["Anna"]);
    for (const n of ["", "b", "c", "d", "e", "f", "g"]) g = addPlayer(g, n);
    expect(g.players).toHaveLength(6);
  });

  it("la partita si salva; dati rotti danno una partita vuota", () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    saveGame(store, award(two(), "drago", "Anna", []));
    expect(loadGame(store).done.drago.first).toBe("Anna");
    for (const bad of ["{", "null", '{"players":1}']) {
      data.set([...data.keys()][0], bad);
      expect(loadGame(store)).toEqual(emptyGame());
    }
  });

  it("ogni missione punta a un luogo di Monaco e ha i testi nelle tre lingue", () => {
    const ids = new Set(CATALOGS.monaco.sights.map((s) => s.id));
    for (const lang of ["it", "en", "de"] as const) {
      const list = missionsFor("monaco", lang);
      expect(list.length).toBeGreaterThanOrEqual(10);
      for (const m of list) {
        expect(ids.has(m.sight), m.sight).toBe(true);
        expect(m.title && m.text).toBeTruthy();
      }
    }
    expect(missionsFor("berlino", "it")).toEqual([]);
  });
});
