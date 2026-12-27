import type { AiPrefs, Lang, Narration, Sight } from "./types";

/**
 * BYOK: ogni utente usa la SUA chiave AI e paga il suo provider.
 * La chiave vive solo sul dispositivo (localStorage o sessionStorage),
 * le chiamate partono dal browser dritte al provider. Il nostro server
 * non vede mai la chiave: questa libreria gira solo lato client.
 * Ricerca provider/CORS: docs/research-byok-providers.md
 */

export interface ProviderDef {
  id: string;
  label: string;
  defaultModel: string;
  keyHint: string;
  note: Record<Lang, string>;
}

export const PROVIDERS: ProviderDef[] = [
  {
    id: "openrouter",
    label: "OpenRouter",
    defaultModel: "anthropic/claude-haiku-5.5",
    keyHint: "sk-or-…",
    note: { it: "Pensato per il BYOK: una chiave, tanti modelli.", en: "Built for BYOK: one key, many models.", de: "Für BYOK gebaut: ein Schlüssel, viele Modelle." },
  },
  {
    id: "openai",
    label: "OpenAI",
    defaultModel: "gpt-6-luna",
    keyHint: "sk-…",
    note: { it: "Chiamata diretta dal browser con la tua chiave.", en: "Direct browser call with your key.", de: "Direkter Browser-Aufruf mit deinem Schlüssel." },
  },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    defaultModel: "claude-haiku-5-5",
    keyHint: "sk-ant-…",
    note: { it: "Richiede l'header di accesso diretto dal browser (lo aggiunge l'app).", en: "Needs the direct-browser-access header (the app adds it).", de: "Braucht den Direct-Browser-Access-Header (die App fügt ihn hinzu)." },
  },
  {
    id: "gemini",
    label: "Google Gemini",
    defaultModel: "gemini-3.1-flash-lite",
    keyHint: "AIza…",
    note: { it: "Endpoint nativo generateContent (quello OpenAI-compatibile è bloccato dal CORS).", en: "Native generateContent endpoint (the OpenAI-compatible one is CORS-blocked).", de: "Nativer generateContent-Endpunkt (der OpenAI-kompatible ist per CORS blockiert)." },
  },
];

export const DEFAULT_PREFS: AiPrefs = {
  enabled: false,
  provider: "openrouter",
  model: "anthropic/claude-haiku-5.5",
  lang: "en",
  length: "normale",
  audience: "adulto",
  style: "classico",
  dailyCap: 60,
  shareGenerated: false,
};

export interface KVStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export function memoryStore(): KVStore {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

const KEY_PREFIX = "gt.ai.key.";
const PREFS_KEY = "gt.ai.prefs";
const CACHE_KEY = "gt.ai.cache.v1";
const USAGE_PREFIX = "gt.ai.usage.";

export function saveKey(local: KVStore, session: KVStore, provider: string, key: string, remember: boolean) {
  const k = KEY_PREFIX + provider;
  if (remember) {
    local.setItem(k, key);
    session.removeItem(k);
  } else {
    session.setItem(k, key);
    local.removeItem(k);
  }
}

export function loadKey(local: KVStore, session: KVStore, provider: string): string | null {
  return session.getItem(KEY_PREFIX + provider) ?? local.getItem(KEY_PREFIX + provider);
}

export function removeKey(local: KVStore, session: KVStore, provider: string) {
  local.removeItem(KEY_PREFIX + provider);
  session.removeItem(KEY_PREFIX + provider);
}

export function maskKey(key: string): string {
  if (key.length <= 8) return "••••";
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function loadPrefs(store: KVStore): AiPrefs {
  try {
    const raw = store.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<AiPrefs>) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(store: KVStore, prefs: AiPrefs) {
  store.setItem(PREFS_KEY, JSON.stringify(prefs));
}

// ---------- Prompt ancorato ai fatti ----------

const LANG_NAME: Record<Lang, string> = { it: "italiano", en: "English", de: "Deutsch" };
const WORDS: Record<AiPrefs["length"], number> = { breve: 70, normale: 120, lunga: 260 };

export function factsVersion(sight: Sight): string {
  // hash semplice dei fatti: se il catalogo cambia, la cache si invalida
  const s = sight.story + sight.look + sight.short;
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export function cacheKey(sight: Sight, prefs: AiPrefs, deeper: boolean): string {
  return [
    sight.city, sight.id, prefs.lang, prefs.length, prefs.audience, prefs.style,
    deeper ? "deep" : "base", factsVersion(sight),
  ].join("|");
}

export function buildPrompt(sight: Sight, cityLabel: string, prefs: AiPrefs, deeper: boolean) {
  const words = deeper ? WORDS[prefs.length] * 2 : WORDS[prefs.length];
  const system =
    "Sei una guida turistica audio. Scrivi per l'ascolto in auricolare mentre l'utente cammina. " +
    "Usa SOLO i fatti forniti: non inventare date, nomi, numeri o eventi che non compaiono nei fatti. " +
    "Se un dettaglio non è nei fatti, non dirlo. Niente elenchi, niente titoli, niente markdown.";
  const audience =
    prefs.audience === "bambini"
      ? "Pubblico: bambini di 7-11 anni. Parole semplici, tono curioso e giocoso, un piccolo invito a osservare."
      : "Pubblico: adulto curioso.";
  const style =
    prefs.style === "curioso"
      ? "Stile: parti dal dettaglio più sorprendente e racconta come una storia."
      : prefs.style === "essenziale"
        ? "Stile: essenziale e diretto, solo ciò che conta per capire il luogo."
        : "Stile: classico da guida, chiaro e scorrevole.";
  const user = [
    `Luogo: ${sight.name} (${cityLabel}${sight.cluster ? `, zona ${sight.cluster}` : ""}).`,
    `Fatti verificati:\n${sight.story}`,
    `Dettaglio da far guardare: ${sight.look}`,
    `Lingua del racconto: ${LANG_NAME[prefs.lang]}. Lunghezza: circa ${words} parole.`,
    audience,
    style,
    deeper ? "Approfondisci rispetto a un racconto base, restando dentro i fatti forniti." : "",
    'Rispondi SOLO con JSON valido: {"narration":"...","look":"una frase breve su cosa guardare, nella stessa lingua"}',
  ]
    .filter(Boolean)
    .join("\n\n");
  return { system, user, targetWords: words };
}

/** Rifiuta output con anni a 4 cifre non presenti nei fatti (anti-invenzione). */
export function validateNarration(text: string, sight: Sight): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words < 25 || words > 600) return false;
  const facts = `${sight.story} ${sight.look} ${sight.short} ${sight.name}`;
  const years = text.match(/\b(1[0-9]{3}|20[0-9]{2})\b/g) ?? [];
  return years.every((y) => facts.includes(y));
}

export function parseNarration(raw: string): { narration: string; look: string } | null {
  const cleaned = raw.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    const obj = JSON.parse(cleaned) as { narration?: string; look?: string };
    if (obj.narration && obj.narration.trim().length > 40) {
      return { narration: obj.narration.trim(), look: (obj.look ?? "").trim() };
    }
  } catch {
    /* fallback sotto */
  }
  if (cleaned.length > 120 && !cleaned.startsWith("{")) {
    return { narration: cleaned, look: "" };
  }
  return null;
}

// ---------- Cache privata + tetto giornaliero ----------

export interface UsageToday { count: number; tokens: number; costUsd: number }

function usageKey(date = new Date()): string {
  return USAGE_PREFIX + date.toISOString().slice(0, 10);
}

export function loadUsage(store: KVStore, date = new Date()): UsageToday {
  try {
    const raw = store.getItem(usageKey(date));
    if (raw) return { count: 0, tokens: 0, costUsd: 0, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { count: 0, tokens: 0, costUsd: 0 };
}

export function recordUsage(store: KVStore, tokens: number, costUsd = 0, date = new Date()) {
  const u = loadUsage(store, date);
  u.count += 1;
  u.tokens += tokens;
  u.costUsd += costUsd;
  store.setItem(usageKey(date), JSON.stringify(u));
  return u;
}

export function getCached(store: KVStore, key: string): Narration | null {
  try {
    const map = JSON.parse(store.getItem(CACHE_KEY) ?? "{}") as Record<string, Narration>;
    const hit = map[key];
    return hit ? { ...hit, origin: "cache" } : null;
  } catch {
    return null;
  }
}

export function putCached(store: KVStore, key: string, narration: Narration) {
  try {
    const map = JSON.parse(store.getItem(CACHE_KEY) ?? "{}") as Record<string, Narration>;
    map[key] = narration;
    const keys = Object.keys(map);
    if (keys.length > 400) delete map[keys[0]];
    store.setItem(CACHE_KEY, JSON.stringify(map));
  } catch { /* storage pieno: pazienza */ }
}

// ---------- Chiamate provider (browser -> provider, chiave dell'utente) ----------

export type FetchFn = typeof fetch;

interface ProviderReply { text: string; tokens: number; costUsd: number }

async function callProvider(
  prefs: AiPrefs,
  apiKey: string,
  system: string,
  user: string,
  fetchFn: FetchFn,
): Promise<ProviderReply> {
  const model = prefs.model.trim();
  if (prefs.provider === "openai" || prefs.provider === "openrouter") {
    const base = prefs.provider === "openai" ? "https://api.openai.com/v1" : "https://openrouter.ai/api/v1";
    const res = await fetchFn(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: 900,
        temperature: 0.7,
      }),
    });
    const json = await readJson(res);
    return {
      text: json?.choices?.[0]?.message?.content ?? "",
      tokens: json?.usage?.total_tokens ?? 0,
      costUsd: json?.usage?.cost ?? 0,
    };
  }
  if (prefs.provider === "anthropic") {
    const res = await fetchFn("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model,
        max_tokens: 900,
        system,
        messages: [{ role: "user", content: user }],
      }),
    });
    const json = await readJson(res);
    const text = Array.isArray(json?.content)
      ? json.content.filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("")
      : "";
    return {
      text,
      tokens: (json?.usage?.input_tokens ?? 0) + (json?.usage?.output_tokens ?? 0),
      costUsd: 0,
    };
  }
  if (prefs.provider === "gemini") {
    const res = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { maxOutputTokens: 900, temperature: 0.7 },
        }),
      },
    );
    const json = await readJson(res);
    const parts = json?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.filter((p: { text?: string }) => p.text).map((p: { text: string }) => p.text).join("");
    return { text, tokens: json?.usageMetadata?.totalTokenCount ?? 0, costUsd: 0 };
  }
  throw new Error(`Provider non supportato: ${prefs.provider}`);
}

async function readJson(res: Response): Promise<any> {
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      json?.error?.message ?? json?.error?.status ?? `Errore provider (${res.status})`;
    throw new Error(providerErrorMessage(res.status, String(msg)));
  }
  return json;
}

export function providerErrorMessage(status: number, raw: string): string {
  if (status === 401 || status === 403) return `Chiave non valida o senza permessi (${status}). Controllala nelle impostazioni.`;
  if (status === 402) return "Crediti esauriti sul tuo account provider (402).";
  if (status === 429) return "Limite di richieste/quota raggiunto sul tuo provider (429). Riprova più tardi.";
  if (status === 404) return `Modello non trovato (404): controlla il nome del modello. ${raw}`;
  return raw;
}

/** Test chiave senza generare testo (endpoint modelli/account, costo zero). */
export async function testKey(provider: string, apiKey: string, fetchFn: FetchFn = fetch): Promise<void> {
  const urls: Record<string, { url: string; headers: Record<string, string> }> = {
    openai: { url: "https://api.openai.com/v1/models", headers: { Authorization: `Bearer ${apiKey}` } },
    openrouter: { url: "https://openrouter.ai/api/v1/auth/key", headers: { Authorization: `Bearer ${apiKey}` } },
    anthropic: {
      url: "https://api.anthropic.com/v1/models",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
    },
    gemini: {
      url: "https://generativelanguage.googleapis.com/v1beta/models",
      headers: { "x-goog-api-key": apiKey },
    },
  };
  const cfg = urls[provider];
  if (!cfg) throw new Error(`Provider non supportato: ${provider}`);
  const res = await fetchFn(cfg.url, { headers: cfg.headers });
  if (!res.ok) {
    const json = await res.json().catch(() => null);
    throw new Error(providerErrorMessage(res.status, String(json?.error?.message ?? res.status)));
  }
}

export interface GenerateResult {
  narration: Narration;
  fromCache: boolean;
  tokens: number;
}

const AI_ERRORS: Record<Lang, { disabled: string; noKey: string; cap: string; invalid: string }> = {
  it: {
    disabled: "AI disattivata nelle impostazioni.",
    noKey: "Nessuna chiave AI: aggiungi la tua nelle impostazioni, oppure ascolta il racconto curato.",
    cap: "Tetto giornaliero raggiunto ({cap} generazioni). Puoi alzarlo nelle impostazioni AI.",
    invalid: "Il provider ha restituito un racconto non valido: uso quello curato.",
  },
  en: {
    disabled: "AI is off in settings.",
    noKey: "No AI key: add yours in settings, or listen to the curated story.",
    cap: "Daily cap reached ({cap} generations). You can raise it in AI settings.",
    invalid: "The provider returned an invalid story: using the curated one.",
  },
  de: {
    disabled: "KI ist in den Einstellungen aus.",
    noKey: "Kein KI-Schlüssel: Füge deinen in den Einstellungen hinzu oder höre die kuratierte Geschichte.",
    cap: "Tageslimit erreicht ({cap} Erzeugungen). Du kannst es in den KI-Einstellungen erhöhen.",
    invalid: "Der Anbieter lieferte eine ungültige Geschichte: Ich nutze die kuratierte.",
  },
};

/**
 * Genera (o riusa dalla cache privata) il racconto AI per un luogo.
 * Lancia errore con messaggio chiaro se: AI spenta, chiave assente,
 * tetto giornaliero raggiunto, provider in errore, output non valido.
 * Il chiamante fa fallback al racconto curato.
 */
export async function generateNarration(args: {
  sight: Sight;
  cityLabel: string;
  prefs: AiPrefs;
  apiKey: string | null;
  store: KVStore;
  deeper?: boolean;
  fetchFn?: FetchFn;
}): Promise<GenerateResult> {
  const { sight, cityLabel, prefs, apiKey, store } = args;
  const deeper = args.deeper ?? false;
  const key = cacheKey(sight, prefs, deeper);
  const cached = getCached(store, key);
  if (cached) return { narration: cached, fromCache: true, tokens: 0 };
  const err = AI_ERRORS[prefs.lang];
  if (!prefs.enabled) throw new Error(err.disabled);
  if (!apiKey) throw new Error(err.noKey);
  const usage = loadUsage(store);
  if (usage.count >= prefs.dailyCap) {
    throw new Error(err.cap.replace("{cap}", String(prefs.dailyCap)));
  }
  const { system, user } = buildPrompt(sight, cityLabel, prefs, deeper);
  const reply = await callProvider(prefs, apiKey, system, user, args.fetchFn ?? fetch);
  const parsed = parseNarration(reply.text);
  if (!parsed || !validateNarration(parsed.narration, sight)) {
    throw new Error(err.invalid);
  }
  const narration: Narration = {
    text: parsed.narration,
    look: parsed.look || sight.look,
    origin: "ai",
    lang: prefs.lang,
  };
  putCached(store, key, narration);
  recordUsage(store, reply.tokens, reply.costUsd);
  return { narration, fromCache: false, tokens: reply.tokens };
}

export function curatedNarration(sight: Sight, lang: Lang = "en"): Narration {
  return { text: sight.story, look: sight.look, origin: "curato", lang };
}
