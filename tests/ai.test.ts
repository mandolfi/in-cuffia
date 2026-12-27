import { describe, expect, it, vi } from "vitest";
import { CATALOGS } from "@/lib/catalog";
import {
  DEFAULT_PREFS, buildPrompt, cacheKey, generateNarration, loadKey, loadUsage,
  maskKey, memoryStore, parseNarration, removeKey, saveKey, validateNarration,
} from "@/lib/ai";
import type { AiPrefs } from "@/lib/types";

const sight = CATALOGS.monaco.sights.find((s) => s.id === "marienplatz")!;
const prefs: AiPrefs = { ...DEFAULT_PREFS, enabled: true, provider: "openrouter", lang: "it" };

function mockFetch(text: string, usage = { total_tokens: 321, cost: 0.0004 }) {
  return vi.fn(async () =>
    new Response(
      JSON.stringify({ choices: [{ message: { content: text } }], usage }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );
}

const GOOD = JSON.stringify({
  narration:
    "Sei in Marienplatz, la piazza principale di Monaco dal 1158, e tutto intorno a te ruota intorno a questo spazio. " +
    "Il grande palazzo neogotico è il municipio nuovo, dove il comune si è trasferito nel 1874. " +
    "Sulla torre il carillon muove le sue figure meccaniche a orari fissi, e la gente si ferma col naso all'insù. " +
    "Al centro, la colonna con la Madonna dorata dà il nome alla piazza.",
  look: "Guarda la facciata del municipio e cerca le statue dei duchi bavaresi.",
});

describe("prompt grounding", () => {
  it("include fatti, divieto di inventare, lingua e lunghezza", () => {
    const { system, user } = buildPrompt(sight, "Monaco di Baviera", { ...prefs, lang: "de", length: "lunga", audience: "bambini" }, false);
    expect(system).toContain("SOLO i fatti forniti");
    expect(user).toContain(sight.story);
    expect(user).toContain("Deutsch");
    expect(user).toContain("260 parole");
    expect(user).toContain("bambini");
  });

  it("validateNarration rifiuta anni inventati", () => {
    expect(validateNarration("Costruita nel 1492 e poi nel 1158, questa piazza è antica e piena di storia da raccontare a chi passa di qui ogni giorno.", sight)).toBe(false);
    expect(validateNarration(JSON.parse(GOOD).narration, sight)).toBe(true);
  });

  it("parseNarration gestisce JSON e testo libero", () => {
    expect(parseNarration(GOOD)?.look).toContain("municipio");
    expect(parseNarration("x".repeat(150))?.narration).toHaveLength(150);
    expect(parseNarration("{}")).toBeNull();
  });
});

describe("chiave BYOK solo sul dispositivo", () => {
  it("salva in local o session, maschera, rimuove", () => {
    const local = memoryStore();
    const session = memoryStore();
    saveKey(local, session, "openai", "sk-test-1234567890", true);
    expect(loadKey(local, session, "openai")).toBe("sk-test-1234567890");
    expect(session.getItem("gt.ai.key.openai")).toBeNull();
    saveKey(local, session, "openai", "sk-session-abcdef", false);
    expect(local.getItem("gt.ai.key.openai")).toBeNull();
    expect(loadKey(local, session, "openai")).toBe("sk-session-abcdef");
    expect(maskKey("sk-test-1234567890")).not.toContain("test-1234");
    removeKey(local, session, "openai");
    expect(loadKey(local, session, "openai")).toBeNull();
  });
});

describe("generateNarration con mock provider", () => {
  it("genera, mette in cache privata e non ripaga la seconda volta", async () => {
    const store = memoryStore();
    const fetchFn = mockFetch(GOOD);
    const first = await generateNarration({
      sight, cityLabel: "Monaco di Baviera", prefs, apiKey: "sk-or-test", store,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(first.narration.origin).toBe("ai");
    expect(first.tokens).toBe(321);
    const second = await generateNarration({
      sight, cityLabel: "Monaco di Baviera", prefs, apiKey: "sk-or-test", store,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(second.fromCache).toBe(true);
    expect(second.narration.origin).toBe("cache");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    // la chiave non finisce nello store della cache/usage
    const dump = JSON.stringify(store.getItem("gt.ai.cache.v1")) + JSON.stringify(loadUsage(store));
    expect(dump).not.toContain("sk-or-test");
  });

  it("chiama il provider giusto con la chiave utente, mai un nostro server", async () => {
    const store = memoryStore();
    const fetchFn = mockFetch(GOOD);
    await generateNarration({
      sight, cityLabel: "Monaco di Baviera", prefs, apiKey: "sk-or-test", store,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-or-test");
  });

  it("senza chiave o AI spenta: errore chiaro, nessuna chiamata", async () => {
    const store = memoryStore();
    const fetchFn = mockFetch(GOOD);
    await expect(generateNarration({
      sight, cityLabel: "Monaco", prefs, apiKey: null, store,
      fetchFn: fetchFn as unknown as typeof fetch,
    })).rejects.toThrow(/chiave/);
    await expect(generateNarration({
      sight, cityLabel: "Monaco", prefs: { ...prefs, enabled: false }, apiKey: "k", store,
      fetchFn: fetchFn as unknown as typeof fetch,
    })).rejects.toThrow(/disattivata/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("tetto giornaliero blocca oltre il limite", async () => {
    const store = memoryStore();
    const fetchFn = mockFetch(GOOD);
    const capped = { ...prefs, dailyCap: 1 };
    await generateNarration({
      sight, cityLabel: "Monaco", prefs: capped, apiKey: "k", store,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const other = CATALOGS.monaco.sights.find((s) => s.id === "frauenkirche")!;
    await expect(generateNarration({
      sight: other, cityLabel: "Monaco", prefs: capped, apiKey: "k", store,
      fetchFn: fetchFn as unknown as typeof fetch,
    })).rejects.toThrow(/Tetto giornaliero/);
    expect(loadUsage(store).count).toBe(1);
  });

  it("output con fatti inventati viene rifiutato (fallback curato a carico UI)", async () => {
    const store = memoryStore();
    const bad = JSON.stringify({
      narration: "Nel 1492 qui sbarcò un re venuto dal mare e fondò la piazza con una grande festa che durò quaranta giorni e quaranta notti intere.",
      look: "Guarda il mare.",
    });
    await expect(generateNarration({
      sight, cityLabel: "Monaco", prefs, apiKey: "k", store,
      fetchFn: mockFetch(bad) as unknown as typeof fetch,
    })).rejects.toThrow(/non valido/);
  });

  it("cacheKey cambia con lingua/lunghezza/pubblico", () => {
    const a = cacheKey(sight, prefs, false);
    expect(cacheKey(sight, { ...prefs, lang: "en" }, false)).not.toBe(a);
    expect(cacheKey(sight, { ...prefs, audience: "bambini" }, false)).not.toBe(a);
    expect(cacheKey(sight, prefs, true)).not.toBe(a);
  });
});
