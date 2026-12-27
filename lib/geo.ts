import type { Lang, LatLng } from "./types";

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function bearingDeg(a: LatLng, b: LatLng): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Relative direction, given current heading (deg, 0=N). */
export function relativeDirection(headingDeg: number | null, targetBearing: number, lang: Lang = "en"): string {
  const words: Record<Lang, { dirs: string[]; ahead: string; diagR: string; right: string; backR: string; diagL: string; left: string; backL: string; behind: string }> = {
    it: { dirs: ["a nord", "a nord-est", "a est", "a sud-est", "a sud", "a sud-ovest", "a ovest", "a nord-ovest"], ahead: "dritto davanti a te", diagR: "alla tua destra, in diagonale", right: "alla tua destra", backR: "dietro di te, a destra", diagL: "alla tua sinistra, in diagonale", left: "alla tua sinistra", backL: "dietro di te, a sinistra", behind: "dietro di te" },
    en: { dirs: ["to the north", "to the north-east", "to the east", "to the south-east", "to the south", "to the south-west", "to the west", "to the north-west"], ahead: "straight ahead of you", diagR: "diagonally to your right", right: "on your right", backR: "behind you, to the right", diagL: "diagonally to your left", left: "on your left", backL: "behind you, to the left", behind: "behind you" },
    de: { dirs: ["nach Norden", "nach Nordosten", "nach Osten", "nach Südosten", "nach Süden", "nach Südwesten", "nach Westen", "nach Nordwesten"], ahead: "geradeaus vor dir", diagR: "schräg rechts von dir", right: "rechts von dir", backR: "hinter dir, rechts", diagL: "schräg links von dir", left: "links von dir", backL: "hinter dir, links", behind: "hinter dir" },
  };
  const w = words[lang];
  if (headingDeg === null || Number.isNaN(headingDeg)) {
    return w.dirs[Math.round(targetBearing / 45) % 8];
  }
  const diff = ((targetBearing - headingDeg + 540) % 360) - 180;
  if (Math.abs(diff) <= 25) return w.ahead;
  if (diff > 25 && diff <= 70) return w.diagR;
  if (diff > 70 && diff <= 115) return w.right;
  if (diff > 115 && diff < 155) return w.backR;
  if (diff < -25 && diff >= -70) return w.diagL;
  if (diff < -70 && diff >= -115) return w.left;
  if (diff < -115 && diff > -155) return w.backL;
  return w.behind;
}

export function formatDistance(m: number): string {
  if (m < 950) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

export function interpolate(a: LatLng, b: LatLng, t: number): LatLng {
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

/** Point at distance d (meters) along a polyline; returns point + heading. */
export function pointAlongPath(path: LatLng[], d: number): { pos: LatLng; heading: number } {
  if (path.length === 0) return { pos: { lat: 0, lng: 0 }, heading: 0 };
  if (path.length === 1) return { pos: path[0], heading: 0 };
  let acc = 0;
  for (let i = 1; i < path.length; i++) {
    const seg = distanceM(path[i - 1], path[i]);
    if (acc + seg >= d) {
      const t = seg === 0 ? 0 : (d - acc) / seg;
      return { pos: interpolate(path[i - 1], path[i], t), heading: bearingDeg(path[i - 1], path[i]) };
    }
    acc += seg;
  }
  const last = path[path.length - 1];
  return { pos: last, heading: bearingDeg(path[path.length - 2], last) };
}

export function pathLengthM(path: LatLng[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += distanceM(path[i - 1], path[i]);
  return total;
}
