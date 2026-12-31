// Stampa in JSON le frasi da registrare, con il nome del file. Usato da scripts/voce.py.
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const server = await createServer({
  root, configFile: false, logLevel: "silent", resolve: { alias: { "@": root } },
  server: { middlewareMode: true, hmr: false, watch: null },
});
const { curatedLines } = await server.ssrLoadModule("/lib/voice-lines.ts");
const { clipPath } = await server.ssrLoadModule("/lib/voice.ts");
process.stdout.write(JSON.stringify(curatedLines().map((l) => ({ ...l, file: clipPath(l.lang, l.text) }))));
await server.close();
