export type CityId = "monaco" | "berlino";
export type Lang = "it" | "en" | "de";
export type LengthPref = "breve" | "normale" | "lunga";
export type Audience = "adulto" | "bambini";
export type StylePref = "classico" | "curioso" | "essenziale";

export interface Sight {
  id: string;
  city: CityId;
  cluster: string;
  name: string;
  lat: number;
  lng: number;
  themes: string[];
  priority: number;
  radiusM: number;
  short: string;
  story: string;
  look: string;
  sourceUrl: string;
}

export interface Theme { id: string; label: string; hint: string }

export interface Catalog {
  city: CityId;
  cityLabel: string;
  center: { lat: number; lng: number };
  radiusM: number;
  sights: Sight[];
  themes: Theme[];
}

export interface LatLng { lat: number; lng: number }

export interface TurnInstruction {
  text: string;
  distanceM: number;
  lat: number;
  lng: number;
  maneuver: string;
}

export interface WalkingRoute {
  distanceM: number;
  durationMin: number;
  geometry: LatLng[];
  turns: TurnInstruction[];
  source: "osrm" | "stima";
}

export interface TourPlan {
  city: CityId;
  theme: string;
  durationMin: number;
  start: LatLng;
  startLabel: string;
  stops: Sight[];
  walkKm: number;
  totalMin: number;
  loop: boolean;
}

export interface AiPrefs {
  enabled: boolean;
  provider: string;
  model: string;
  lang: Lang;
  length: LengthPref;
  audience: Audience;
  style: StylePref;
  dailyCap: number;
  shareGenerated: boolean;
}

export interface Narration {
  text: string;
  look: string;
  origin: "curato" | "ai" | "cache";
  lang: Lang;
}
