import { distanceM } from "./geo";
import type { Lang, LatLng, TurnInstruction, WalkingRoute } from "./types";

/**
 * Percorso pedonale reale via OSRM pubblico (router.project-osrm.org, profilo foot
 * tramite routing.openstreetmap.de). Se la rete non risponde, stima in linea
 * d'aria con fattore strade 1.3, dichiarata come "stima".
 */
const OSRM_BASE = "https://routing.openstreetmap.de/routed-foot/route/v1/foot";

interface OsrmStep {
  name?: string;
  distance: number;
  maneuver: { type: string; modifier?: string; location: [number, number] };
}
interface OsrmRoute {
  distance: number;
  duration: number;
  geometry: { coordinates: [number, number][] };
  legs: { steps: OsrmStep[] }[];
}

export async function walkingRoute(points: LatLng[], lang: Lang = "en"): Promise<WalkingRoute> {
  if (points.length < 2) {
    return { distanceM: 0, durationMin: 0, geometry: points, turns: [], source: "stima" };
  }
  try {
    const coords = points.map((p) => `${p.lng},${p.lat}`).join(";");
    const url = `${OSRM_BASE}/${coords}?overview=full&geometries=geojson&steps=true`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`OSRM ${res.status}`);
    const json = (await res.json()) as { routes?: OsrmRoute[] };
    const route = json.routes?.[0];
    if (!route) throw new Error("OSRM: nessuna rotta");
    const geometry = route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
    const turns: TurnInstruction[] = [];
    for (const leg of route.legs) {
      for (const step of leg.steps) {
        const text = turnText(step, lang);
        if (!text) continue;
        turns.push({
          text,
          distanceM: Math.round(step.distance),
          lat: step.maneuver.location[1],
          lng: step.maneuver.location[0],
          maneuver: step.maneuver.modifier ?? step.maneuver.type,
        });
      }
    }
    return {
      distanceM: Math.round(route.distance),
      durationMin: Math.round(route.duration / 60),
      geometry,
      turns,
      source: "osrm",
    };
  } catch {
    return estimateRoute(points);
  }
}

export function estimateRoute(points: LatLng[]): WalkingRoute {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += distanceM(points[i - 1], points[i]) * 1.3;
  return {
    distanceM: Math.round(d),
    durationMin: Math.round(d / 75),
    geometry: points,
    turns: [],
    source: "stima",
  };
}

const MODIFIERS: Record<Lang, Record<string, string>> = {
  it: {
    left: "Gira a sinistra", right: "Gira a destra",
    "slight left": "Tieni la sinistra", "slight right": "Tieni la destra",
    "sharp left": "Svolta stretta a sinistra", "sharp right": "Svolta stretta a destra",
    straight: "Prosegui dritto", uturn: "Fai inversione",
  },
  en: {
    left: "Turn left", right: "Turn right",
    "slight left": "Keep left", "slight right": "Keep right",
    "sharp left": "Sharp left", "sharp right": "Sharp right",
    straight: "Go straight", uturn: "Make a U-turn",
  },
  de: {
    left: "Links abbiegen", right: "Rechts abbiegen",
    "slight left": "Links halten", "slight right": "Rechts halten",
    "sharp left": "Scharf links abbiegen", "sharp right": "Scharf rechts abbiegen",
    straight: "Geradeaus weiter", uturn: "Wenden",
  },
};

const TURN_WORDS: Record<Lang, { on: string; depart: string; arrive: string; roundabout: string; continueOn: string; proceedOn: string }> = {
  it: { on: " su ", depart: "Parti lungo ", arrive: "Sei arrivato", roundabout: "Alla rotonda", continueOn: "Continua su ", proceedOn: "Prosegui su " },
  en: { on: " onto ", depart: "Head along ", arrive: "You have arrived", roundabout: "At the roundabout", continueOn: "Continue on ", proceedOn: "Continue on " },
  de: { on: " in die ", depart: "Starte entlang ", arrive: "Du bist angekommen", roundabout: "Am Kreisverkehr", continueOn: "Weiter auf ", proceedOn: "Weiter auf " },
};

export function turnText(step: OsrmStep, lang: Lang = "en"): string | null {
  const { type, modifier } = step.maneuver;
  const street = step.name?.trim();
  const w = TURN_WORDS[lang];
  const onStreet = street ? `${w.on}${street}` : "";
  if (type === "depart") return street ? `${w.depart}${street}` : w.depart.trim();
  if (type === "arrive") return w.arrive;
  if (type === "roundabout" || type === "rotary") return street ? `${w.roundabout}${onStreet}` : w.roundabout;
  if (type === "continue" && (!modifier || modifier === "straight")) {
    return street ? `${w.continueOn}${street}` : null;
  }
  const base = modifier ? MODIFIERS[lang][modifier] : undefined;
  if (!base) return street ? `${w.proceedOn}${street}` : null;
  return `${base}${onStreet}`;
}
