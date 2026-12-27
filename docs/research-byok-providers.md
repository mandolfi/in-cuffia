# Ricerca BYOK — chiamate AI dirette dal browser

Data ricerca: 2026-12-27. Sola lettura web, nessuna chiave reale usata, nessuna chiamata a pagamento.
Scenario: l'utente inserisce la **sua** chiave AI nel browser; l'app chiama il provider direttamente dal browser (nessun server dell'app in mezzo, chiave mai sul server dell'app).

## Tabella finale

| Provider | Supportato dal browser (CORS)? | Endpoint | Header chiave | Modello economico consigliato (~150 parole) |
|---|---|---|---|---|
| OpenAI | Sì, con `fetch` diretto; l'SDK JS richiede `dangerouslyAllowBrowser: true` | `POST https://api.openai.com/v1/chat/completions` | `Authorization: Bearer <key>` | `gpt-6-luna` ($0.10 in / $0.50 out per 1M token) |
| OpenRouter | Sì — è il caso d'uso documentato (OAuth PKCE "bring their own key", nessun backend) | `POST https://openrouter.ai/api/v1/chat/completions` | `Authorization: Bearer <key>` (+ opzionali `HTTP-Referer`, `X-OpenRouter-Title`) | `anthropic/claude-haiku-5.5` ($0.10 / $0.50 per 1M) |
| Google Gemini | Sì sull'endpoint nativo `generateContent` (origin riflessa in `Access-Control-Allow-Origin`); **no** sull'endpoint OpenAI-compatibile `/v1beta/openai/chat/completions` | `POST https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent` | `x-goog-api-key: <key>` (evitare `?key=` in query) | `gemini-3.1-flash-lite` ($0.25 / $1.50 per 1M; shutdown annunciato 2027-05-07, alternativa più recente `gemini-3.5-flash-lite` $0.30 / $2.50) |
| Anthropic | Sì, **solo** con header speciale `anthropic-dangerous-direct-browser-access: true` | `POST https://api.anthropic.com/v1/messages` | `Authorization: Bearer <key>` oppure legacy `x-api-key: <key>` (uno solo) + `anthropic-version: 2026-10-21` + `anthropic-dangerous-direct-browser-access: true` | `claude-haiku-5-5` ($0.10 / $0.50 per 1M, prompt ≤100K token) |

Nota prezzi: listini letti da fonti secondarie che dichiarano di averli copiati dalle pagine ufficiali dei provider a dicembre 2026 (vedi Fonti). Per ~150 parole (≈200-250 token di output, prompt di poche centinaia di token) il costo per racconto è dell'ordine di $0.0001–$0.0005 con questi modelli: trascurabile, il tetto giornaliero serve soprattutto contro loop/bug.

---

## 1. OpenAI

**Browser/CORS.** Una `fetch` diretta dal browser funziona: un test indipendente del preflight (10 dic 2026) ha ricevuto `access-control-allow-origin` con l'origin di test riflessa, quindi la chiamata passa; il blocco è nell'SDK ufficiale JS, che rifiuta di partire nel browser salvo `dangerouslyAllowBrowser: true` ("Web browsers: disabled by default to avoid exposing your secret API credentials"). Con `fetch` grezza non serve nessun header speciale. Se si usa l'SDK: `new OpenAI({ apiKey: userKey, dangerouslyAllowBrowser: true })`.

**Endpoint e formato minimo** (Chat Completions; OpenAI raccomanda Responses per i nuovi progetti, ma Chat Completions resta supportata ed è il formato comune con OpenRouter):

```http
POST https://api.openai.com/v1/chat/completions
Authorization: Bearer <key>
Content-Type: application/json

{
  "model": "gpt-6-luna",
  "messages": [
    { "role": "system", "content": "…" },
    { "role": "user", "content": "…" }
  ],
  "max_completion_tokens": 400
}
```

Risposta: testo in `choices[0].message.content`, fine generazione in `choices[0].finish_reason` (`stop`/`length`), consumo in `usage: { prompt_tokens, completion_tokens, total_tokens, prompt_tokens_details: { cached_tokens, … }, completion_tokens_details: { reasoning_tokens, … } }`. Nota: `max_tokens` è deprecato a favore di `max_completion_tokens`, che include anche eventuali token di reasoning — per 150 parole tenere un margine (es. 400) e controllare `finish_reason === "length"`.

**Modello economico.** `gpt-6-luna`, $0.10 input / $0.50 output per 1M token (listino dicembre 2026). `gpt-5-nano` ($0.05/$0.40) risulta delistato l'11 dic 2026 e `gpt-4o-mini` deprecato con shutdown 14 gen 2027: non usarli come default.

**Avvisi ufficiali.** OpenAI (key-safety): "Never deploy your key in client-side environments like browsers or mobile apps"; "Requests should always be routed through your own backend server". L'avviso riguarda la chiave **dello sviluppatore** distribuita a tutti i visitatori; nel BYOK la chiave è dell'utente, resta nel suo browser e paga lui — è il caso che le stesse guide riconoscono come accettabile. Resta il rischio XSS: se l'app ha una XSS, la chiave salvata (localStorage) è leggibile; mitigare con CSP stretta, niente HTML non sanitizzato, opzione "non ricordare la chiave" (solo memoria/sessione).

## 2. OpenRouter

**Browser/CORS.** Sì, è il provider più esplicitamente pensato per questo: la documentazione descrive OAuth PKCE come "Let users bring their own OpenRouter API key and pay for their own inference", senza backend né client secret; il flusso restituisce una chiave `sk-or-…` dell'utente da usare dal browser. In alternativa l'utente incolla la sua chiave OpenRouter (stesso endpoint). Header opzionali di attribuzione: `HTTP-Referer: <url app>` e `X-OpenRouter-Title: <nome app>` (servono per le classifiche OpenRouter; sono header custom, quindi fanno scattare il preflight, che OpenRouter gestisce).

**Endpoint e formato minimo** (OpenAI-compatibile):

```http
POST https://openrouter.ai/api/v1/chat/completions
Authorization: Bearer <key>
Content-Type: application/json

{
  "model": "anthropic/claude-haiku-5.5",
  "messages": [
    { "role": "system", "content": "…" },
    { "role": "user", "content": "…" }
  ],
  "max_tokens": 400
}
```

Risposta: `choices[0].message.content`, `choices[0].finish_reason`, e `usage: { prompt_tokens, completion_tokens, total_tokens, cost }` — OpenRouter aggiunge `usage.cost` (costo effettivo in crediti), molto comodo per il contatore personale. Il campo `model` nella risposta è il modello effettivamente usato; è possibile passare `models: [...]` come fallback ordinati.

**Modello economico.** `anthropic/claude-haiku-5.5` a $0.10/$0.50 per 1M (stesso prezzo di `openai/gpt-6-luna`, con benchmark/latenza migliori nelle comparazioni OpenRouter di dicembre 2026). Evitare i modelli `:free` come default: rate limit bassi e uptime instabile.

**Avvisi ufficiali.** Nessun avviso contro il browser: al contrario, OAuth PKCE è la via consigliata per far pagare l'utente. Attenzione solo alla custodia della chiave ottenuta (è una chiave vera che spende i crediti dell'utente; OpenRouter suggerisce limiti di credito/expiry sul flusso OAuth — impostare `limit` ed `expiration` ragionevoli) e alla commissione sull'acquisto crediti dell'utente (fuori dal controllo dell'app).

## 3. Google Gemini (AI Studio / generativelanguage API)

**Browser/CORS.** Sì sull'endpoint **nativo**: verifiche indipendenti (luglio 2026) mostrano `generativelanguage.googleapis.com` che riflette l'origin in `Access-Control-Allow-Origin`, quindi `fetch` dal browser con header `x-goog-api-key` passa il preflight. Due trappole documentate:
- L'endpoint **OpenAI-compatibile** `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` **non** restituisce header CORS: dal browser è bloccato. Usare il formato nativo `generateContent`.
- Header custom extra non previsti (es. `Api-Revision` del client Interactions) fanno fallire il preflight: inviare solo `Content-Type` e `x-goog-api-key`.
Google non pubblica una garanzia CORS esplicita per questo endpoint: riverificare con l'origin reale dell'app prima del lancio e gestire l'errore di rete come "provider non raggiungibile dal browser".

**Endpoint e formato minimo** (il modello sta nel path, non nel body):

```http
POST https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent
x-goog-api-key: <key>
Content-Type: application/json

{
  "systemInstruction": { "parts": [{ "text": "…" }] },
  "contents": [{ "role": "user", "parts": [{ "text": "…" }] }],
  "generationConfig": { "maxOutputTokens": 400, "temperature": 0.7 }
}
```

La chiave va nell'header `x-goog-api-key` (forma attuale documentata); la forma storica `?key=<key>` in query è ancora accettata ma da evitare (finisce in log/history/referrer). Risposta: testo in `candidates[0].content.parts[].text` (concatenare le parti `text`, escludere eventuali parti `thought`), fine in `candidates[0].finishReason` (`STOP`/`MAX_TOKENS`/…), consumo in `usageMetadata: { promptTokenCount, candidatesTokenCount, thoughtsTokenCount, totalTokenCount }`. Attenzione: `maxOutputTokens` può includere i token di "thinking" a seconda del modello: tenere margine o configurare `thinkingConfig` minimo.

**Modello economico.** `gemini-3.1-flash-lite`, $0.25 input / $1.50 output per 1M (il più economico per i nuovi progetti; `gemini-2.5-flash-lite` $0.10/$0.40 è riservato a chi usava già i modelli 2.5). Shutdown annunciato per `gemini-3.1-flash-lite`: 7 maggio 2027; alternativa più recente `gemini-3.5-flash-lite` a $0.30/$2.50. Esiste un free tier: molti utenti BYOK potrebbero non pagare nulla entro i limiti gratuiti.

**Avvisi ufficiali.** Google: trattare la chiave come una password; in produzione non hardcodare chiavi in web/mobile app, usare un backend; la chiamata diretta dal web con l'SDK è indicata "only for prototyping", per produzione suggerisce Firebase AI Logic o server-side. Come per OpenAI, l'avviso mira alla chiave dello sviluppatore distribuita ai visitatori; nel BYOK la chiave è dell'utente. Consigli pratici da mostrare all'utente: chiave AI Studio dedicata, restrizioni API alla sola Generative Language API, eventuale restrizione per HTTP referrer al dominio dell'app, tetto di spesa mensile in AI Studio.

## 4. Anthropic

**Browser/CORS.** Sì, ma esplicitamente opt-in: "A request sent directly from a browser is a cross-origin (CORS) request. The API accepts one only when it includes the `anthropic-dangerous-direct-browser-access: true` header." L'SDK TypeScript aggiunge l'header se si imposta `dangerouslyAllowBrowser: true`; con `fetch` grezza va aggiunto a mano. Eccezione: organizzazioni/workspace con Legacy zero data retention o HIPAA readiness bloccano le richieste browser anche con l'header (401 `authentication_error`, messaggio che inizia con `CORS requests are not allowed for this Organization`) — gestire questo errore con un messaggio chiaro all'utente.

**Endpoint e formato minimo:**

```http
POST https://api.anthropic.com/v1/messages
Authorization: Bearer <key>            (oppure legacy: x-api-key: <key> — uno solo dei due)
anthropic-version: 2026-10-21
anthropic-dangerous-direct-browser-access: true
Content-Type: application/json

{
  "model": "claude-haiku-5-5",
  "max_tokens": 400,
  "system": "…",
  "messages": [{ "role": "user", "content": "…" }]
}
```

`model`, `messages` e `max_tokens` sono obbligatori; il system prompt è il campo top-level `system`, non un messaggio. Risposta: `content` è un **array di blocchi** (testo nei blocchi `type: "text"`, campo `text`; possono esserci blocchi `thinking` da ignorare), fine in `stop_reason` (`end_turn`/`max_tokens`/…), consumo in `usage: { input_tokens, output_tokens, cache_creation_input_tokens, cache_read_input_tokens }` (con prompt caching, `input_tokens` conta solo la parte non cachata).

**Modello economico.** `claude-haiku-5-5`, $0.10 input / $0.50 output per 1M token per prompt fino a 100K token (oltre: $0.50/$2.50; irrilevante per racconti da 150 parole). Nota: i modelli Claude recenti usano un tokenizer che produce circa il 30% di token in più a parità di testo.

**Avvisi ufficiali.** Anthropic: "Call the Claude API from your own back end, not from code that runs in your users' browsers. Anyone who uses a webpage can read a credential in that page's code." Di nuovo: avviso sulla chiave dello sviluppatore; l'header "dangerous" esiste proprio per i casi in cui l'esposizione è consapevole (tool interni, BYOK). Nel BYOK la chiave è dell'utente e non lascia il suo browser se non verso Anthropic.

---

## Implicazioni per l'app (guida turistica BYOK)

1. **Tutti e quattro i provider sono chiamabili dal browser** con la chiave dell'utente; solo Anthropic richiede un header speciale, solo Gemini richiede di evitare l'endpoint OpenAI-compatibile.
2. Formati: OpenAI e OpenRouter condividono il formato Chat Completions (un solo adapter, cambia base URL/modello); Anthropic e Gemini hanno formati propri → in totale 3 adapter.
3. Usage per il contatore/tetto personale: OpenAI `usage.prompt_tokens/completion_tokens`, OpenRouter stessi campi + `usage.cost`, Anthropic `usage.input_tokens/output_tokens`, Gemini `usageMetadata.promptTokenCount/candidatesTokenCount` (+ `thoughtsTokenCount`).
4. La chiave non deve mai transitare dal server dell'app: solo storage locale sul dispositivo (con opzione "non ricordare"), mai in URL/query, mai in log/analytics. Avvisare l'utente di usare una chiave dedicata con tetto di spesa del provider.
5. Errori da mappare in messaggi chiari: 401/403 (chiave non valida o restrizioni), 402 OpenRouter (crediti esauriti), 429 (rate limit/quota), blocco CORS Anthropic per org ZDR/HIPAA, `finish_reason/stop_reason` di troncamento.
6. I modelli economici cambiano in fretta (delisting/shutdown annunciati): tenere il modello configurabile nelle impostazioni con un default aggiornabile, non hardcodato in più punti.

## Fonti

OpenAI
- Create chat completion (endpoint, header Bearer, formato, usage): https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
- SDK JS ufficiale, browser disabilitato di default / `dangerouslyAllowBrowser`: https://github.com/openai/openai-node/
- Test preflight CORS verso OpenAI/Anthropic (10 dic 2026): https://colaba.dev/blog/cors-error-calling-ai-api
- Prezzi dicembre 2026 (fonte dichiarata: pagina prezzi OpenAI): https://prices.branolabs.com/providers/openai
- Avviso chiave nel browser (citato da guide che riportano l'articolo key-safety di OpenAI): https://latchdog.com/guides/openai-api-key-in-browser-dangerouslyallowbrowser

OpenRouter
- Indice docs (quickstart, OAuth PKCE "bring their own key", BYOK): https://openrouter.ai/docs/_llms/docs.txt
- Prima richiesta, endpoint e header Bearer: https://learn.openrouter.ai/courses/first-request/make-a-request
- Comparazione modelli/prezzi su OpenRouter: https://openrouter.ai/compare/anthropic/claude-haiku-5.5/openai/gpt-6-luna
- Formato risposta e `usage.cost`: https://building-agents.com/en/tutorials/openrouter-first-call

Google Gemini
- API reference (endpoint `generateContent`, header `x-goog-api-key`): https://discuss.ai.google.dev/t/br-this-api-reference-describes-the-standard-streaming-and-real-time-apis-you-can-use-to-interact-with-the-gemini-models-you-can-use-the-rest-apis-in-any-environment-that-supports-http-requests-refer-to-the-quickstart-guide-https-ai-google-de/128288
- Compatibilità CORS BYOK per provider (Google: origin riflessa, verificato 2026-07-30): https://pairdraw.dev/programmable/byok-provider-compatibility
- Errore CORS endpoint OpenAI-compatibile Gemini: https://discuss.ai.google.dev/t/gemini-api-cors-error-with-openai-compatability/58619
- Guida Google: chiamata diretta dal web solo per prototyping: https://developers.google.com/learn/pathways/solution-ai-gemini-getting-started-web
- Prezzi dicembre 2026 (fonte dichiarata: pagina prezzi Google, letta 2026-12-22): https://aisuperior.com/google-llm-api-cost/

Anthropic
- Authentication, sezione Browser-based applications (header dangerous, blocchi ZDR/HIPAA): https://platform.claude.com/docs/en/manage-claude/authentication
- API overview (header richiesti, `anthropic-version: 2026-10-21`, Bearer vs x-api-key legacy): https://platform.claude.com/docs/en/api/overview
- Developer API keys (Bearer o x-api-key, uno solo): https://platform.claude.com/docs/manage-claude/api-keys
- Prezzi dicembre 2026 (fonte dichiarata: pagina prezzi Anthropic, verificata 2026-12-25): https://www.devdecide.com/blogs/claude-api-pricing
