import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { splitSentences } from "@/lib/speech";
import { RecordedSynth, clipPath, type ClipPlayer } from "@/lib/voice";
import { curatedLines } from "@/lib/voice-lines";

const utter = (text: string) => {
  const u = { text, lang: "it-IT", rate: 1, ended: 0, onend: () => { u.ended += 1; }, onerror: () => {} };
  return u;
};
const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(result: () => Promise<void>) {
  const log: string[] = [];
  const player: ClipPlayer = {
    play: (url) => { log.push(`play ${url}`); return result(); },
    stop: () => log.push("stop"),
    unlock: () => log.push("unlock"),
  };
  const device = { speak: () => log.push("device"), cancel: () => log.push("cancel") };
  return { log, synth: new RecordedSynth(device, player) };
}

describe("voce registrata", () => {
  it("suona il file della frase e poi segnala la fine", async () => {
    const { log, synth } = setup(() => Promise.resolve());
    const u = utter("Ciao.");
    synth.speak(u as unknown as SpeechSynthesisUtterance);
    await tick();
    expect(log).toEqual([`play ${clipPath("it", "Ciao.")}`]);
    expect(u.ended).toBe(1);
  });

  it("se il file manca usa la voce del telefono", async () => {
    const { log, synth } = setup(() => Promise.reject(new Error("404")));
    synth.speak(utter("Frase dell'AI.") as unknown as SpeechSynthesisUtterance);
    await tick();
    expect(log.at(-1)).toBe("device");
  });

  it("dopo cancel non segnala la fine né passa al telefono", async () => {
    const { log, synth } = setup(() => Promise.reject(new Error("404")));
    const u = utter("Ciao.");
    synth.speak(u as unknown as SpeechSynthesisUtterance);
    synth.cancel();
    await tick();
    expect(log).not.toContain("device");
    expect(u.ended).toBe(0);
  });

  it("il tocco che sblocca l'audio arriva a entrambe le voci", () => {
    const { log, synth } = setup(() => Promise.resolve());
    synth.speak(utter(" ") as unknown as SpeechSynthesisUtterance);
    expect(log).toEqual(["unlock", "device"]);
  });

  it("la stessa frase in un'altra lingua è un altro file", () => {
    expect(clipPath("it", "Ok.")).not.toBe(clipPath("en", "Ok."));
  });

  it("non perde il testo senza punto finale e non spezza i decimali", () => {
    expect(splitSentences("Uno. Due senza punto").join(" ")).toBe("Uno. Due senza punto");
    const long = `${"a".repeat(215)} 3.5 metri.`;
    expect(splitSentences(long).join(" ")).toBe(long);
  });

  it("ogni frase dei racconti curati è registrata", () => {
    const lines = curatedLines();
    expect(lines.length).toBeGreaterThan(500);
    const missing = lines.filter((l) => !existsSync(`public${clipPath(l.lang, l.text)}`));
    expect(missing.length).toBe(0);
  });
});
