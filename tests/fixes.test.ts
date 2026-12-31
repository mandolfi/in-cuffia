import { describe, expect, it, vi } from "vitest";
import { CATALOGS } from "@/lib/catalog";
import { DEFAULT_PREFS, curatedNarration, generateNarration, loadUsage, memoryStore, providerErrorMessage } from "@/lib/ai";
import { AmbientMusic, DEFAULT_MUSIC } from "@/lib/ambient";
import { kidsFor } from "@/lib/kids";
import { planWithinTime } from "@/lib/planner";
import { RouteFollower } from "@/lib/follow";
import { Speaker, type Synth } from "@/lib/speaker";
import { STOP_MIN } from "@/lib/planner";
import type { Lang, WalkingRoute } from "@/lib/types";

const sight = CATALOGS.monaco.sights[0];

function fakeSynth() {
  const said: { text: string; onend?: () => void }[] = [];
  const synth: Synth = { speak: (u) => void said.push(u as never), cancel: () => void 0 };
  const speaker = new Speaker(synth, (text) => ({ text }) as never);
  return { said, speaker, finish: () => said.at(-1)!.onend?.() };
}
const opts = { lang: "en" as Lang, rate: 1 };

describe("coda voce", () => {
  it("un'indicazione non cancella il racconto: passa dopo la frase in corso", () => {
    const { said, speaker, finish } = fakeSynth();
    const long = "Primo. " + "x".repeat(230) + ". Terzo.";
    const done = vi.fn();
    speaker.say(long, { ...opts, onEnd: done });
    speaker.announce("Turn left.", opts);
    expect(speaker.busy).toBe(true);
    for (let i = 0; i < 8 && speaker.busy; i++) finish();
    expect(said.map((u) => u.text)[1]).toBe("Turn left.");
    expect(said.length).toBeGreaterThan(2);
    expect(done).toHaveBeenCalledTimes(1);
    expect(speaker.busy).toBe(false);
  });

  it("say sostituisce (riascolta), stop svuota, pausa e ripresa ripartono dalla frase", () => {
    const { said, speaker, finish } = fakeSynth();
    speaker.say("Uno.", opts);
    speaker.say("Due.", opts);
    expect(said.at(-1)!.text).toBe("Due.");
    speaker.pause();
    speaker.resume();
    expect(said.at(-1)!.text).toBe("Due.");
    finish();
    expect(speaker.busy).toBe(false);
    speaker.say("Tre.", opts);
    speaker.stop();
    expect(speaker.busy).toBe(false);
  });
});

describe("svolte lungo il percorso", () => {
  const P = (lng: number) => ({ lat: 48.1, lng });
  const route: WalkingRoute = {
    distanceM: 900, durationMin: 12, source: "osrm",
    geometry: [P(11.570), P(11.574), P(11.578), P(11.570)],
    turns: [0, 1, 2, 3].map((i) => ({ ...P([11.570, 11.574, 11.578, 11.570][i]), text: `T${i}`, distanceM: 0, maneuver: "left" })),
  };

  it("annuncia una svolta alla volta e non mostra quelle superate, anche su un anello", () => {
    const f = new RouteFollower(route);
    const a = f.update(P(11.570));
    expect(a.announce.map((t) => t.text)).toEqual(["T0"]);
    const b = f.update(P(11.5744));
    expect(b.next?.turn.text).toBe("T2");
    const c = f.update(P(11.5776));
    expect(c.announce.map((t) => t.text)).toEqual(["T2"]);
    expect(f.update(P(11.5776)).announce).toEqual([]);
  });
});

describe("durata del giro", () => {
  it("ricalcola finché il percorso vero sta nel tempo scelto", async () => {
    const router = async (pts: { lat: number; lng: number }[]): Promise<WalkingRoute> => ({
      distanceM: pts.length * 500, durationMin: pts.length * 7, geometry: pts, turns: [], source: "osrm",
    });
    const start = CATALOGS.monaco.sights.find((s) => s.id === "marienplatz")!;
    const { plan } = await planWithinTime(CATALOGS.monaco,
      { theme: "classici", durationMin: 90, start, startLabel: "M", loop: true }, router);
    expect(plan.totalMin).toBeLessThanOrEqual(99);
    expect(plan.totalMin).toBe((plan.stops.length + 2) * 7 + plan.stops.length * STOP_MIN);
  });
});

describe("AI", () => {
  const prefs = { ...DEFAULT_PREFS, enabled: true, dailyCap: 1 };
  const reply = () => new Response(JSON.stringify({ choices: [{ message: { content: "no" } }], usage: { total_tokens: 9 } }));

  it("una risposta scartata conta nel tetto giornaliero", async () => {
    const store = memoryStore();
    const fetchFn = vi.fn(async () => reply());
    const call = () => generateNarration({ sight, cityLabel: "M", prefs, apiKey: "k", store, fetchFn });
    await expect(call()).rejects.toThrow();
    await expect(call()).rejects.toThrow(/cap/i);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(loadUsage(store).count).toBe(1);
  });

  it("OpenAI riceve max_completion_tokens senza temperature; la richiesta ha un limite di tempo", async () => {
    const fetchFn = vi.fn(async (_u: string, _i?: RequestInit) => reply());
    await generateNarration({ sight, cityLabel: "M", prefs: { ...prefs, provider: "openai" }, apiKey: "k", store: memoryStore(), fetchFn: fetchFn as never }).catch(() => 0);
    const init = fetchFn.mock.calls[0][1]!;
    const body = JSON.parse(init.body as string);
    expect(body.max_completion_tokens).toBeGreaterThan(0);
    expect(body).not.toHaveProperty("max_tokens");
    expect(body).not.toHaveProperty("temperature");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("errori provider nella lingua dell'app", () => {
    expect(providerErrorMessage(401, "x", "en")).toMatch(/Invalid key/);
    expect(providerErrorMessage(429, "x", "de")).toMatch(/Limit/);
  });
});

describe("musica", () => {
  it("riattivata dopo il muto torna a suonare", () => {
    const gains: number[] = [];
    const param = () => ({ value: 0, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime(v: number) { gains.push(v); } });
    const node = () => ({ connect() {}, gain: param(), frequency: param(), start() {}, stop() {}, type: "" });
    const ctx = { currentTime: 0, destination: {}, createGain: node, createOscillator: node, createBiquadFilter: node, resume: async () => {}, suspend: async () => {}, close: async () => {} };
    const m = new AmbientMusic(() => ctx as never);
    m.start("monaco", DEFAULT_MUSIC);
    m.setPrefs({ ...DEFAULT_MUSIC, enabled: false });
    m.pause();
    gains.length = 0;
    m.setPrefs(DEFAULT_MUSIC);
    expect(Math.max(...gains)).toBeGreaterThan(0.03);
    m.stop();
  });
});

describe("versione bambini", () => {
  it("ogni luogo di Monaco ha racconto, sfida e quiz in tre lingue", () => {
    for (const lang of ["it", "en", "de"] as Lang[]) {
      for (const s of CATALOGS.monaco.sights) {
        const k = kidsFor("monaco", s.id, lang)!;
        expect(k, `${lang}/${s.id}`).toBeTruthy();
        expect(k.story.split(/\s+/).length, `${lang}/${s.id}`).toBeGreaterThan(20);
        expect(k.find.length).toBeGreaterThan(10);
        expect(k.quiz.options).toHaveLength(3);
        expect(new Set(k.quiz.options).size).toBe(3);
        expect([0, 1, 2]).toContain(k.quiz.answer);
      }
    }
  });
  it("nessun anno inventato rispetto ai fatti curati", () => {
    for (const s of CATALOGS.monaco.sights) {
      for (const lang of ["it", "en", "de"] as Lang[]) {
        const k = kidsFor("monaco", s.id, lang)!;
        const facts = `${s.story} ${s.look} ${s.short} ${s.name}`;
        const years = `${k.story} ${k.find} ${k.quiz.q} ${k.quiz.options[k.quiz.answer]}`.match(/\b(1\d{3}|20\d{2})\b/g) ?? [];
        for (const y of years) expect(facts, `${lang}/${s.id}/${y}`).toContain(y);
      }
    }
  });
  it("il racconto curato segue il pubblico", () => {
    const kid = curatedNarration(sight, "it", "bambini");
    expect(kid.text).toBe(kidsFor("monaco", sight.id, "it")!.story);
    expect(curatedNarration(sight, "it").text).toBe(sight.story);
  });
});
