# PRD — In cuffia (guida turistica audio)

Stato: build locale completa (2026-12-27), pronta per GitHub+Vercel con Marco.
Nome di lavoro "In cuffia", da confermare.

## Prodotto

Web app mobile, guida turistica audio in auricolare basata su posizione GPS.
Multilingua **EN (default) / IT / DE**: UI, racconti curati, svolte, voce TTS
e generazione AI seguono la lingua scelta (salvata sul dispositivo).

### Modalità

1. **Guidata**: durata 45 min–4 ore, tema, partenza, anello opzionale.
   L'algoritmo sceglie/ordina le tappe restando in zone camminabili
   (critico a Berlino), percorso pedonale reale OSRM con svolte dette in
   cuffia con preavviso, racconto automatico a ogni tappa (~45 s).
2. **Libera**: racconto automatico entrando nel raggio di un luogo,
   suggerimenti di deviazione con direzione relativa alla marcia,
   "Portami lì" svolta dopo svolta.

### Città e contenuti

- Monaco di Baviera: 36 luoghi, temi classici/storia/arte e chiese/
  birra e quartieri/verde e Isar.
- Berlino: 44 luoghi in 11 zone camminabili, temi classici/storia e Muro/
  arte e musei/quartieri.
- Fatti verificati su Wikipedia (`sourceUrl` per luogo), racconti curati
  nelle 3 lingue, selettore città + rilevamento GPS, demo simulata per
  entrambe, modalità tasca quasi nera con wake lock, mappa con tappe
  numerate, progresso ascoltati separato per città.

### AI on the fly — BYOK

Ogni utente mette la **sua** chiave AI e paga la sua guida. Nessuna chiave
condivisa/del proprietario, nessun costo AI per il proprietario.

- Provider dal browser (verifica CORS in `research-byok-providers.md`):
  OpenRouter, OpenAI, Anthropic (header direct-browser-access), Google
  Gemini (endpoint nativo generateContent).
- Chiave solo sul dispositivo (localStorage con scelta ricorda/sessione),
  mascherata in UI, rimovibile, mai su server/DB/log/chat.
- Generazione ancorata ai fatti curati; output con anni non presenti nei
  fatti viene rifiutato. Preferenze: lingua (segue app), lunghezza
  breve/normale/lunga, pubblico adulto/bambini, stile, "dimmi di più".
- Badge origine curato/AI/cache, cache privata sul dispositivo per
  variante, contatore token/costo riportato, tetto giornaliero personale.
- Fallback ai contenuti curati senza chiave o in errore.
- Condivisione racconti generati: toggle opt-in preparato, default OFF,
  non ancora attiva (richiede server). La chiave non si condivide mai.
- Avviso UI: chiave dedicata con limite di spesa del provider.

### Musica di sottofondo

Ambient generativo WebAudio tra una spiegazione e l'altra, nessun brano
copyright, nessun file esterno. Monaco calda/acustica, Berlino elettronica
ambient, stile neutro opzionale. Default ON a basso volume durante il tour,
mute a un tap (anche in modalità tasca), volume e stile salvati.
Fade-in nelle pause, ducking sotto racconti e svolte, stop a fine
tour/pausa, nessun timer/oscillatore zombie.

### Limiti dichiarati

- Web app: schermo da tenere acceso, altrimenti il GPS si ferma
  (wake lock + modalità tasca mitigano). Prodotto vero = wrapper nativo
  (Capacitor) con GPS/audio in background, stesso codice.
- Voce = speechSynthesis del telefono: qualità/accento variabili.
- BYOK = attrito per turisti non tecnici: base curata gratuita resta il
  percorso principale, AI è il potenziamento.

### Fuori scope per ora

Login/account, database, pagamenti, altre città, condivisione racconti
server-side, voce AI premium, offline completo delle mappe.

## Decisioni prese in autonomia (notte, da confermare con Marco)

- Nome di lavoro "In cuffia"; repo suggerito `guida-turistica`.
- Nessun DB/login/env: tutto in locale sul dispositivo.
- Modelli AI di default economici per provider (configurabili in UI).
- Musica default ON, volume 0.35, stile "carattere della città".
- Tetto giornaliero AI default 60 generazioni.
