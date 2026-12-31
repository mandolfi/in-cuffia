import { distanceM, interpolate } from "./geo";
import type { LatLng, TurnInstruction, WalkingRoute } from "./types";

/** Segue la posizione lungo il percorso: quale svolta viene dopo, quale annunciare. */
export class RouteFollower {
  private readonly cum: number[] = [0];
  private readonly at: number[] = [];
  private progress = 0;
  private announced = new Set<number>();

  constructor(private route: WalkingRoute) {
    const g = route.geometry;
    for (let i = 1; i < g.length; i++) this.cum.push(this.cum[i - 1] + distanceM(g[i - 1], g[i]));
    let from = 0;
    for (const turn of route.turns) {
      from = this.project(turn, from, Infinity).along;
      this.at.push(from);
    }
  }

  /** Punto del percorso più vicino nell'intervallo; a parità vince il primo (percorsi ad anello). */
  private project(p: LatLng, from: number, to: number): { along: number; off: number } {
    const g = this.route.geometry;
    let best = { along: from, off: Infinity };
    for (let i = 1; i < g.length; i++) {
      if (this.cum[i] < from || this.cum[i - 1] > to) continue;
      const len = this.cum[i] - this.cum[i - 1];
      const k = Math.cos((p.lat * Math.PI) / 180);
      const dx = (g[i].lng - g[i - 1].lng) * k;
      const dy = g[i].lat - g[i - 1].lat;
      const t = dx || dy ? ((p.lng - g[i - 1].lng) * k * dx + (p.lat - g[i - 1].lat) * dy) / (dx * dx + dy * dy) : 0;
      const min = len ? Math.max(0, (from - this.cum[i - 1]) / len) : 0;
      const max = len ? Math.min(1, (to - this.cum[i - 1]) / len) : 1;
      const tc = Math.min(max, Math.max(min, t));
      const off = distanceM(p, interpolate(g[i - 1], g[i], tc));
      if (off < best.off - 1) best = { along: this.cum[i - 1] + tc * len, off };
    }
    return best;
  }

  update(pos: LatLng): { next: { turn: TurnInstruction; d: number } | null; announce: TurnInstruction[] } {
    let hit = this.project(pos, Math.max(0, this.progress - 40), this.progress + 250);
    if (hit.off > 60) hit = this.project(pos, Math.max(0, this.progress - 40), Infinity);
    if (hit.off <= 60) this.progress = hit.along;
    const i = this.at.findIndex((a) => a > this.progress - 12);
    if (i < 0) return { next: null, announce: [] };
    const turn = this.route.turns[i];
    const announce: TurnInstruction[] = [];
    if (this.at[i] - this.progress <= 55 && distanceM(pos, turn) <= 70 && !this.announced.has(i)) {
      this.announced.add(i);
      announce.push(turn);
    }
    return { next: { turn, d: distanceM(pos, turn) }, announce };
  }
}
