import monaco from "@/data/missions/monaco.json";
import type { KVStore } from "./ai";
import type { CityId, Lang } from "./types";

export interface Mission { id: string; sight: string; title: string; text: string }

export function missionsFor(city: CityId, lang: Lang): Mission[] {
  if (city !== "monaco") return [];
  return monaco.map((m) => ({ id: m.id, sight: m.sight, ...m[lang] }));
}

export interface Game {
  players: string[];
  done: Record<string, { first: string; others: string[] }>;
}

const KEY = "incuffia.missions";
const FIRST_POINTS = 10;
const OTHER_POINTS = 5;
const MAX_PLAYERS = 6;

export const emptyGame = (): Game => ({ players: [], done: {} });

export function addPlayer(game: Game, raw: string): Game {
  const name = raw.trim().slice(0, 20);
  const taken = game.players.some((p) => p.toLowerCase() === name.toLowerCase());
  if (!name || taken || game.players.length >= MAX_PLAYERS) return game;
  return { ...game, players: [...game.players, name] };
}

export function removePlayer(game: Game, name: string): Game {
  return { ...game, players: game.players.filter((p) => p !== name) };
}

export function award(game: Game, id: string, first: string, others: string[]): Game {
  if (game.done[id] || !game.players.includes(first)) return game;
  const rest = others.filter((p) => p !== first && game.players.includes(p));
  return { ...game, done: { ...game.done, [id]: { first, others: rest } } };
}

export function undo(game: Game, id: string): Game {
  const done = { ...game.done };
  delete done[id];
  return { ...game, done };
}

export function scores(game: Game) {
  const all = Object.values(game.done);
  return game.players
    .map((name) => {
      const firsts = all.filter((d) => d.first === name).length;
      const followed = all.filter((d) => d.others.includes(name)).length;
      return { name, points: firsts * FIRST_POINTS + followed * OTHER_POINTS, firsts };
    })
    .sort((a, b) => b.points - a.points);
}

export function loadGame(store: KVStore): Game {
  try {
    const g = JSON.parse(store.getItem(KEY) ?? "null") as Game | null;
    if (g && Array.isArray(g.players) && g.done && typeof g.done === "object") return g;
  } catch {
    // salvataggio illeggibile: si riparte
  }
  return emptyGame();
}

export function saveGame(store: KVStore, game: Game) {
  try {
    store.setItem(KEY, JSON.stringify(game));
  } catch {
    // memoria piena o bloccata: la partita resta in pagina
  }
}
