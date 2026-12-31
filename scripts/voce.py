"""Registra i racconti in public/voce/ con Supertonic 3 (la stessa voce di Asteria).

  pip install "sherpa-onnx<2" numpy        # serve anche ffmpeg
  modello: github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2
  python3 scripts/voce.py CARTELLA_DEL_MODELLO [--voce N]

Fa solo i file mancanti e cancella quelli delle frasi che non ci sono più.
Per cambiare voce: --voce N rifà tutto con la voce N (0-9). Poi aumentare VOCE_CACHE in public/sw.js.
"""
import json, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "voce"
PASSI, RATE, VOCI = 12, 44100, 10
PROVA = {
    "it": "Sei in Marienplatz, il cuore di Monaco. Alza gli occhi: sulla colonna c'è una statua dorata che brilla.",
    "en": "You are in Marienplatz, the heart of Munich. Look up: a golden statue shines on top of the column.",
    "de": "Du stehst auf dem Marienplatz, dem Herzen Münchens. Schau nach oben: Auf der Säule glänzt eine goldene Figur.",
}

def inizia(cartella):
    global tts
    import sherpa_onnx as s
    k = str(cartella) + "/"
    tts = s.OfflineTts(s.OfflineTtsConfig(model=s.OfflineTtsModelConfig(num_threads=1, supertonic=s.OfflineTtsSupertonicModelConfig(
        duration_predictor=k + "duration_predictor.int8.onnx", text_encoder=k + "text_encoder.int8.onnx",
        vector_estimator=k + "vector_estimator.int8.onnx", vocoder=k + "vocoder.int8.onnx",
        tts_json=k + "tts.json", unicode_indexer=k + "unicode_indexer.bin", voice_style=k + "voice.bin"))))

def registra(lavoro):
    import numpy as np
    import sherpa_onnx as s
    testo, lang, voce, dove = lavoro
    modo = s.GenerationConfig()
    modo.sid, modo.num_steps, modo.speed, modo.extra = voce, PASSI, 1.0, {"lang": lang}
    x = np.array(tts.generate(testo.replace("…", "...").replace("«", '"').replace("»", '"'), modo).samples, dtype=np.float32)
    forte = np.flatnonzero(np.abs(x) > 0.01)
    x = x[max(0, forte[0] - RATE // 20):forte[-1] + RATE // 4]  # via i silenzi ai bordi
    n = RATE // 200
    x[:n] *= np.linspace(0, 1, n)
    x[-n:] *= np.linspace(1, 0, n)
    f = x[:len(x) // 882 * 882].reshape(-1, 882)
    e = (f ** 2).mean(1)
    x = x * (0.14 / np.sqrt(e[e > e.max() / 1000].mean()))  # tutte le frasi allo stesso volume
    x = np.where(np.abs(x) > 0.7, np.sign(x) * (0.7 + 0.25 * np.tanh((np.abs(x) - 0.7) / 0.25)), x)
    tmp = dove.with_suffix(".tmp.mp3")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-",
                    "-map_metadata", "-1", "-b:a", "48k", str(tmp)], input=x.astype("<f4").tobytes(), check=True)
    tmp.rename(dove)

if __name__ == "__main__":
    modello = sys.argv[1]
    voce = int(sys.argv[sys.argv.index("--voce") + 1]) if "--voce" in sys.argv else 0
    frasi = json.loads(subprocess.run(["node", "scripts/voice-lines.mjs"], cwd=ROOT, capture_output=True, check=True, text=True).stdout)
    (OUT / "prova").mkdir(parents=True, exist_ok=True)
    servono = {f["file"].rsplit("/", 1)[1] for f in frasi}
    for p in OUT.glob("*.mp3"):
        if p.name not in servono or "--voce" in sys.argv:
            p.unlink()
    lavori = [(f["text"], f["lang"], voce, ROOT / "public" / f["file"].lstrip("/")) for f in frasi]
    lavori += [(t, lang, v, OUT / "prova" / f"{lang}-{v}.mp3") for lang, t in PROVA.items() for v in range(VOCI)]
    mancano = [l for l in lavori if not l[3].exists()]
    print(len(lavori), "file,", len(mancano), "da registrare", flush=True)
    with ProcessPoolExecutor(4, initializer=inizia, initargs=(modello,)) as p:
        for i, _ in enumerate(p.map(registra, mancano)):
            if i % 100 == 0:
                print(i, flush=True)
    print("fatto", flush=True)
