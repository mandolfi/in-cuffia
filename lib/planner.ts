import { distanceM } from "./geo";
import type { Catalog, LatLng, Sight, TourPlan, WalkingRoute } from "./types";

export const WALK_M_PER_MIN = 75; // 4.5 km/h
export const STOP_MIN = 2; // racconto ~45-60s + pausa per guardare
const ROAD_FACTOR = 1.3; // le strade allungano la linea d'aria

export interface PlanOptions {
  theme: string;
  durationMin: number;
  start: LatLng;
  startLabel: string;
  loop: boolean;
  excludeIds?: Set<string>;
}

/**
 * Sceglie e ordina le tappe per durata/tema restando in zone camminabili.
 * Greedy: a ogni passo vince il luogo con miglior rapporto priorità/distanza,
 * con penalità per cambio zona (importante a Berlino) e tetto sulla tratta.
 * Nessuna AI: algoritmo deterministico sul catalogo curato.
 */
export function planTour(catalog: Catalog, opts: PlanOptions): TourPlan {
  const { theme, durationMin, start, loop } = opts;
  const maxLegM = durationMin >= 180 ? 2600 : durationMin >= 120 ? 2000 : 1600;
  const pool = catalog.sights.filter(
    (s) => s.themes.includes(theme) && !opts.excludeIds?.has(s.id),
  );
  const candidates = pool.length >= 3 ? pool : catalog.sights.filter((s) => !opts.excludeIds?.has(s.id));

  const stops: Sight[] = [];
  const used = new Set<string>();
  let pos: LatLng = start;
  let walkM = 0;
  let currentCluster = nearestCluster(candidates, start);

  const budgetOk = (extraWalkM: number, extraStops: number, from: LatLng) => {
    const back = loop ? distanceM(from, start) : 0;
    const total =
      ((walkM + extraWalkM + back) * ROAD_FACTOR) / WALK_M_PER_MIN + (stops.length + extraStops) * STOP_MIN;
    return total <= durationMin;
  };

  while (true) {
    let best: Sight | null = null;
    let bestScore = -Infinity;
    let bestDist = 0;
    for (const s of candidates) {
      if (used.has(s.id)) continue;
      const d = distanceM(pos, s);
      if (stops.length > 0 && d > maxLegM) continue;
      if (!budgetOk(d, 1, s)) continue;
      const clusterPenalty = s.cluster && currentCluster && s.cluster !== currentCluster ? 350 : 0;
      // priorità 2..5: vale ~450 m di cammino per punto
      const score = s.priority * 450 - d - clusterPenalty;
      if (score > bestScore) {
        bestScore = score;
        best = s;
        bestDist = d;
      }
    }
    if (!best) break;
    stops.push(best);
    used.add(best.id);
    walkM += bestDist;
    pos = best;
    if (best.cluster) currentCluster = best.cluster;
    if (stops.length >= 18) break;
  }

  const backM = loop && stops.length ? distanceM(pos, start) : 0;
  const totalWalkM = (walkM + backM) * ROAD_FACTOR;
  return {
    city: catalog.city,
    theme,
    durationMin,
    start,
    startLabel: opts.startLabel,
    stops,
    walkKm: Math.round((totalWalkM / 1000) * 10) / 10,
    totalMin: Math.round(totalWalkM / WALK_M_PER_MIN + stops.length * STOP_MIN),
    loop,
  };
}

function nearestCluster(sights: Sight[], from: LatLng): string {
  let best = "";
  let bestD = Infinity;
  for (const s of sights) {
    const d = distanceM(from, s);
    if (d < bestD) {
      bestD = d;
      best = s.cluster;
    }
  }
  return best;
}

/** Luoghi vicini non ancora ascoltati, ordinati per "vale la deviazione". */
export function nearbySuggestions(
  catalog: Catalog,
  pos: LatLng,
  heardIds: Set<string>,
  limit = 3,
): { sight: Sight; distanceM: number }[] {
  return catalog.sights
    .filter((s) => !heardIds.has(s.id))
    .map((s) => ({ sight: s, distanceM: distanceM(pos, s) }))
    .filter((x) => x.distanceM <= 2500)
    .sort((a, b) => b.sight.priority * 450 - b.distanceM - (a.sight.priority * 450 - a.distanceM))
    .slice(0, limit);
}

/** Pianifica, chiede il percorso vero e toglie tappe finché sta (circa) nel tempo scelto. */
export async function planWithinTime(
  catalog: Catalog,
  opts: PlanOptions,
  router: (points: LatLng[]) => Promise<WalkingRoute>,
): Promise<{ plan: TourPlan; route: WalkingRoute }> {
  let budget = opts.durationMin;
  for (let attempt = 0; ; attempt++) {
    const plan = planTour(catalog, { ...opts, durationMin: budget });
    const points = [opts.start, ...plan.stops, ...(opts.loop ? [opts.start] : [])]
      .map((p) => ({ lat: p.lat, lng: p.lng }));
    const route = await router(points);
    const totalMin = route.durationMin + plan.stops.length * STOP_MIN;
    if (totalMin <= opts.durationMin * 1.1 || plan.stops.length <= 1 || attempt >= 7) {
      return {
        plan: { ...plan, durationMin: opts.durationMin, walkKm: Math.round(route.distanceM / 100) / 10, totalMin },
        route,
      };
    }
    budget = Math.floor(budget * Math.min(0.92, opts.durationMin / totalMin));
  }
}
