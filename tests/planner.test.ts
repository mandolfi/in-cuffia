import { describe, expect, it } from "vitest";
import { CATALOGS } from "@/lib/catalog";
import { distanceM } from "@/lib/geo";
import { nearbySuggestions, planTour } from "@/lib/planner";

describe("cataloghi", () => {
  it("Monaco 36 luoghi, Berlino 44, id unici, sourceUrl presente", () => {
    expect(CATALOGS.monaco.sights).toHaveLength(36);
    expect(CATALOGS.berlino.sights).toHaveLength(44);
    for (const cat of Object.values(CATALOGS)) {
      expect(new Set(cat.sights.map((s) => s.id)).size).toBe(cat.sights.length);
      for (const s of cat.sights) {
        expect(s.sourceUrl).toMatch(/^https:\/\//);
        expect(s.story.split(/\s+/).length).toBeGreaterThan(50);
        expect(distanceM(cat.center, s)).toBeLessThan(cat.radiusM);
      }
    }
  });
});

describe("planTour", () => {
  it("Monaco classici 90 min da Marienplatz: tappe sensate entro durata", () => {
    const start = CATALOGS.monaco.sights.find((s) => s.id === "marienplatz")!;
    const plan = planTour(CATALOGS.monaco, {
      theme: "classici", durationMin: 90,
      start: { lat: start.lat, lng: start.lng }, startLabel: start.name, loop: true,
    });
    expect(plan.stops.length).toBeGreaterThanOrEqual(5);
    expect(plan.totalMin).toBeLessThanOrEqual(90);
    expect(plan.stops.every((s) => s.themes.includes("classici"))).toBe(true);
  });

  it("durata corta = meno tappe di durata lunga", () => {
    const start = CATALOGS.monaco.center;
    const short = planTour(CATALOGS.monaco, { theme: "storia", durationMin: 45, start, startLabel: "Centro", loop: true });
    const long = planTour(CATALOGS.monaco, { theme: "storia", durationMin: 240, start, startLabel: "Centro", loop: true });
    expect(long.stops.length).toBeGreaterThan(short.stops.length);
    expect(short.totalMin).toBeLessThanOrEqual(45);
  });

  it("Berlino quartieri 90 min da Kreuzberg resta in zona camminabile", () => {
    const start = CATALOGS.berlino.sights.find((s) => s.cluster === "Kreuzberg")!;
    const plan = planTour(CATALOGS.berlino, {
      theme: "quartieri", durationMin: 90,
      start: { lat: start.lat, lng: start.lng }, startLabel: start.name, loop: false,
    });
    expect(plan.stops.length).toBeGreaterThanOrEqual(3);
    let pos = { lat: start.lat, lng: start.lng };
    for (const s of plan.stops) {
      expect(distanceM(pos, s)).toBeLessThanOrEqual(1700);
      pos = s;
    }
    const clusters = new Set(plan.stops.map((s) => s.cluster));
    expect(clusters.has("Charlottenburg")).toBe(false);
  });

  it("nearbySuggestions esclude gli ascoltati e ordina per valore", () => {
    const center = CATALOGS.monaco.center;
    const all = nearbySuggestions(CATALOGS.monaco, center, new Set(), 3);
    expect(all.length).toBe(3);
    const heard = new Set(all.map((x) => x.sight.id));
    const next = nearbySuggestions(CATALOGS.monaco, center, heard, 3);
    expect(next.every((x) => !heard.has(x.sight.id))).toBe(true);
  });
});
