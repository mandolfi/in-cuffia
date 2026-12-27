import { describe, expect, it } from "vitest";
import { bearingDeg, distanceM, pointAlongPath, relativeDirection } from "@/lib/geo";
import { estimateRoute, turnText } from "@/lib/routing";
import { splitSentences } from "@/lib/speech";

describe("geo", () => {
  it("distanza Marienplatz-Frauenkirche plausibile", () => {
    const d = distanceM({ lat: 48.1373, lng: 11.5755 }, { lat: 48.13861, lng: 11.57389 });
    expect(d).toBeGreaterThan(150);
    expect(d).toBeLessThan(250);
  });
  it("direzione relativa in italiano", () => {
    expect(relativeDirection(0, 90, "it")).toBe("alla tua destra");
    expect(relativeDirection(0, 270, "it")).toBe("alla tua sinistra");
    expect(relativeDirection(90, 90, "it")).toBe("dritto davanti a te");
    expect(relativeDirection(null, 0, "it")).toBe("a nord");
    expect(bearingDeg({ lat: 48, lng: 11 }, { lat: 49, lng: 11 })).toBeCloseTo(0, 0);
  });
  it("pointAlongPath interpola e dà heading", () => {
    const path = [{ lat: 48.13, lng: 11.57 }, { lat: 48.14, lng: 11.57 }];
    const mid = pointAlongPath(path, distanceM(path[0], path[1]) / 2);
    expect(mid.pos.lat).toBeCloseTo(48.135, 3);
    expect(mid.heading).toBeCloseTo(0, 0);
  });
});

describe("routing", () => {
  it("turnText traduce le manovre OSRM", () => {
    expect(turnText({ distance: 10, name: "Sendlinger Straße", maneuver: { type: "turn", modifier: "right", location: [11.57, 48.13] } }, "it"))
      .toBe("Gira a destra su Sendlinger Straße");
    expect(turnText({ distance: 10, name: "Kaufingerstraße", maneuver: { type: "turn", modifier: "left", location: [11.57, 48.13] } }, "it"))
      .toBe("Gira a sinistra su Kaufingerstraße");
    expect(turnText({ distance: 0, maneuver: { type: "arrive", location: [11.57, 48.13] } }, "it")).toBe("Sei arrivato");
  });
  it("estimateRoute dichiara la stima", () => {
    const r = estimateRoute([{ lat: 48.13, lng: 11.57 }, { lat: 48.14, lng: 11.58 }]);
    expect(r.source).toBe("stima");
    expect(r.distanceM).toBeGreaterThan(1000);
  });
});

describe("speech", () => {
  it("splitSentences spezza in frasi leggibili", () => {
    const chunks = splitSentences("Prima frase. Seconda frase! Terza?");
    expect(chunks.join(" ")).toContain("Prima frase.");
    expect(chunks.length).toBeGreaterThanOrEqual(1);
  });
});
