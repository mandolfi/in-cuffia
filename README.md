# In cuffia — Audio guide to Munich & Berlin

Mobile web app: a tourist audio guide in your earbuds, based on GPS position.
**English by default, Italian and German included** — full UI, curated stories,
turn instructions and voice follow the chosen language.

- **Guided mode**: pick duration (45 min–4 h) and theme; the guide builds the
  walk, calls turns ("turn right onto …") with advance warning and narrates
  each stop (~45 seconds).
- **Free mode**: walk wherever you like; narration starts automatically near
  places, with detour suggestions and "Take me there" guidance.
- **Cities**: Munich (36 curated places) and Berlin (44, in walkable clusters).
  City picker + GPS detection, simulated demo walk for both, pocket mode
  (almost-black screen + wake lock), map with numbered stops, per-city progress.
- **Family mode**: switch between Adults and Kids. Kids get their own story,
  a treasure hunt and a quiz (Munich only, `data/kids/`), no AI key needed.
- **Test mode**: open `/?debug=1`, click the map and read what would play
  there, with no voice and no GPS.
- **AI on the fly, BYOK**: each user brings **their own AI key** and pays their
  own provider (OpenRouter, OpenAI, Anthropic, Google Gemini — all verified to
  work directly from the browser, see `docs/research-byok-providers.md`).
  The key stays on the user's device only, never touches our server/DB/logs.
  Generation is grounded in the curated facts (invented years are rejected),
  with language/length/audience/style preferences, private on-device cache,
  token counter and personal daily cap. No key → curated stories, free.
- **Background music**: generative WebAudio ambient between stories (no
  copyrighted tracks, no external files). Munich warmer/acoustic, Berlin more
  electronic. Always quiet, ducks under voice and turns, one-tap mute,
  volume/style controls, preference saved on device.
- **No database, no login, no env vars.** Progress, BYOK key, AI cache and
  preferences live in browser storage on the user's device.

Honest limits, stated in the app: it's a web app, so the screen must stay on
(locking the phone stops GPS); voice quality depends on the phone's TTS.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests (planner, BYOK, i18n, ambient, routing)
npm run lint
npm run typecheck
npm run build      # production build
npm start          # serve the production build
```

No environment variables are needed (`.env.example` documents why).
Never put an AI key in env files or in chat: BYOK keys belong to users and
stay in their browsers.

## Architecture

- Next.js App Router + TypeScript, mobile-first, PWA (manifest, icons,
  conservative service worker that never intercepts AI/OSRM/map traffic).
- `data/monaco.json`, `data/berlino.json` — curated catalogues (Italian
  source texts, facts checked on Wikipedia, `sourceUrl` per place);
  `data/i18n/*.en.json`, `*.de.json` — English/German story texts.
- `lib/planner.ts` — deterministic stop selection by duration/theme/area
  (no AI needed). `lib/routing.ts` — real walking routes via OSRM
  (OpenStreetMap) with turn instructions in EN/IT/DE, estimated fallback.
- `lib/ai.ts` — BYOK providers, grounded prompt, validation, private cache,
  daily cap. Client-side only.
- `lib/ambient.ts` — generative background music with ducking.
- `lib/i18n.ts` — UI strings EN (default) / IT / DE.

Deploy checklist for the morning session: `docs/DEPLOY_TOMORROW.md`.
Product spec: `docs/PRD.md`.

## Voce

I racconti curati sono registrati in `public/voce/` con Supertonic 3, voce 0 (la stessa di Asteria; codice MIT, modello OpenRAIL-M). Quando un testo non è registrato (racconti AI, indicazioni di svolta) si usa la voce del telefono.

Dopo aver cambiato un testo: `python3 scripts/voce.py CARTELLA_DEL_MODELLO` (istruzioni in testa al file). Un test fallisce se manca una frase. In `?debug=1` si confrontano le 10 voci.

## Missioni

In modalità bambini, scheda "Missioni": caccia fotografica a Monaco con un telefono solo (10 punti al primo, 5 agli altri, conferma del genitore). Le foto restano in IndexedDB sul telefono. Testi in `data/missions/monaco.json`; dopo una modifica rifare la voce.
