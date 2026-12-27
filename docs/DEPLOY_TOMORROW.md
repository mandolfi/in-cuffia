# Deploy domani mattina — checklist con Marco

Stato stanotte: tutto in locale in `~/workspace/guida-turistica-app`,
**nessuna scrittura esterna fatta** (niente GitHub, niente Vercel, niente
deploy, nessuna chiave reale, nessuna spesa).

## Decisioni da prendere insieme (2 minuti)

1. Nome repo: suggerito `guida-turistica` (nome app di lavoro: "In cuffia").
2. Repo **pubblico o privato**: il codice è sanitizzato (nessun dato
   personale, nessuna chiave; grep finale fatto), quindi pubblico è ok.
3. Dominio: per ora `*.vercel.app`, dominio proprio dopo se serve.

## Passi raggruppati (una sola sessione)

1. Marco crea il repo vuoto su GitHub (o autorizza Muse a crearlo).
2. Push del commit locale iniziale su `main`.
3. Import del repo in Vercel, team **PropTech**, framework Next.js
   (rilevato in automatico). **Nessuna variabile d'ambiente da impostare.**
4. Deploy e apertura dell'URL `*.vercel.app` sul suo Android.
5. Verifica sul telefono vero (non verificabile da qui):
   - GPS reale a Monaco: permesso posizione, trigger racconto, svolte.
   - Voce TTS in EN/IT/DE e qualità auricolari.
   - Musica: volume reale in cuffia, ducking sotto la voce, mute.
   - Modalità tasca + wake lock con schermo quasi nero.
   - BYOK con una sua chiave vera (con limite di spesa): test chiave,
     generazione, cache, contatore. **La chiave non va incollata in chat**,
     solo nell'app sul suo telefono.
6. Se includiamo CI GitHub Actions in futuro: nota che l'app GitHub di
   Muse potrebbe non avere il permesso `workflows`; il file workflow
   andrebbe aggiunto da Marco o con permesso dedicato. Per ora niente CI:
   test/lint/build si lanciano in locale (`npm test`, `npm run lint`,
   `npm run build`).

## Dopo il primo deploy (idee, non stanotte)

- Nome definitivo + dominio.
- Wrapper Capacitor per GPS/audio a schermo spento (iOS/Android store).
- Condivisione racconti AI opt-in con server + cache condivisa.
- Altre città con catalogo curato (il formato dati è già pronto).
