import type { CityId } from "./types";

const KEY = (city: CityId) => `gt.heard.${city}`;

export function loadHeard(city: CityId): Set<string> {
  try {
    const raw = localStorage.getItem(KEY(city));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function saveHeard(city: CityId, heard: Set<string>) {
  try {
    localStorage.setItem(KEY(city), JSON.stringify([...heard]));
  } catch { /* ignore */ }
}

export function resetHeard(city: CityId) {
  try {
    localStorage.removeItem(KEY(city));
  } catch { /* ignore */ }
}
