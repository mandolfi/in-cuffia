"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { distanceM, formatDistance } from "@/lib/geo";
import { t } from "@/lib/i18n";
import { addPlayer, award, emptyGame, loadGame, missionsFor, removePlayer, saveGame, scores, undo, type Game } from "@/lib/missions";
import { clearPhotos, deletePhoto, loadPhoto, savePhoto, shrink } from "@/lib/photos";
import type { Speaker } from "@/lib/speaker";
import { browserSpeaker } from "@/lib/speech";
import type { Catalog, CityId, Lang, LatLng } from "@/lib/types";

const MapView = dynamic(() => import("./MapView"), { ssr: false });
const NONE: never[] = [];
const NO_IDS = new Set<string>();

function Photo({ id, alt }: { id: string; alt: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let made = "";
    let cancelled = false;
    loadPhoto(id).then((b) => {
      if (b && !cancelled) setUrl((made = URL.createObjectURL(b)));
    }, () => {});
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);
  // eslint-disable-next-line @next/next/no-img-element -- foto locale, niente da ottimizzare
  return url ? <img className="mission-photo" src={url} alt={alt} /> : null;
}

/** Caccia fotografica in famiglia con un telefono solo. */
export default function MissionsView({ lang, city, catalog, userPos }: { lang: Lang; city: CityId; catalog: Catalog; userPos: LatLng | null }) {
  const [game, setGame] = useState<Game>(emptyGame);
  const [name, setName] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [shot, setShot] = useState<{ id: string; blob: Blob; url: string } | null>(null);
  const [first, setFirst] = useState("");
  const [others, setOthers] = useState<string[]>([]);
  const speakerRef = useRef<Speaker | null>(null);

  useEffect(() => {
    void Promise.resolve().then(() => setGame(loadGame(localStorage)));
    return () => speakerRef.current?.stop();
  }, []);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  const update = (next: Game) => { setGame(next); saveGame(localStorage, next); };
  const reset = () => { setShot(null); setFirst(""); setOthers([]); };

  const missions = missionsFor(city, lang).map((m) => {
    const sight = catalog.sights.find((s) => s.id === m.sight)!;
    return { ...m, sightInfo: sight, distance: userPos ? distanceM(userPos, sight) : null };
  });
  if (!missions.length) return <p className="hint">{t(lang, "missions.onlyMunich")}</p>;
  if (userPos) missions.sort((a, b) => a.distance! - b.distance!);
  const todo = missions.filter((m) => !game.done[m.id]);
  const done = missions.filter((m) => game.done[m.id]);

  const listen = (text: string) => {
    const speaker = (speakerRef.current ??= browserSpeaker());
    speaker.stop();
    speaker.unlock();
    speaker.say(text, { lang, rate: 1 });
  };

  const take = async (id: string, file: File | undefined) => {
    if (!file) return;
    const blob = await shrink(file);
    setShot({ id, blob, url: URL.createObjectURL(blob) });
  };

  const confirm = async () => {
    if (!shot || !first) return;
    // senza memoria per le foto si perde l'immagine, non i punti
    await savePhoto(shot.id, shot.blob).catch(() => {});
    update(award(game, shot.id, first, others));
    setOpen(null);
    reset();
  };

  return (
    <section>
      <h2 className="section-title">🎯 {t(lang, "missions.title")}</h2>
      <p className="section-sub">{t(lang, "missions.body")}</p>

      <div className="card">
        <div className="label">{t(lang, "missions.players")}</div>
        {scores(game).map((s, i) => (
          <div key={s.name} className="score">
            <span>{i === 0 && s.points > 0 ? "🏆 " : ""}{s.name}</span>
            <strong>{s.points} {t(lang, "missions.points")}</strong>
            <button className="chip" aria-label={`${t(lang, "missions.remove")} ${s.name}`}
              onClick={() => { if (window.confirm(`${t(lang, "missions.remove")} ${s.name}?`)) { update(removePlayer(game, s.name)); reset(); } }}>✕</button>
          </div>
        ))}
        <form className="chip-row" onSubmit={(e) => { e.preventDefault(); update(addPlayer(game, name)); setName(""); }}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t(lang, "missions.name")} aria-label={t(lang, "missions.name")} />
          <button className="btn small" type="submit">{t(lang, "missions.add")}</button>
        </form>
      </div>

      <MapView center={catalog.center} stops={NONE} doneIds={NO_IDS} route={NONE} userPos={userPos}
        extraPins={todo.map((m) => m.sightInfo)} label={t(lang, "map.label")} />

      {todo.map((m) => (
        <div key={m.id} className="card">
          <button className="mission-head" aria-expanded={open === m.id} onClick={() => { setOpen(open === m.id ? null : m.id); reset(); }}>
            <strong>{m.title}</strong>
            <span>{m.sightInfo.name}{m.distance !== null ? ` · ${formatDistance(m.distance)}` : ""}</span>
          </button>
          {open === m.id && (
            <>
              <p>{m.text}</p>
              <div className="btn-row">
                <button className="btn small soft" onClick={() => listen(m.text)}>▶ {t(lang, "debug.listen")}</button>
                {game.players.length > 0 && (
                  <label className="btn small amber">
                    📷 {t(lang, "missions.photo")}
                    <input type="file" accept="image/*" capture="environment" hidden
                      onChange={(e) => { void take(m.id, e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                )}
              </div>
              {game.players.length === 0 && <p className="hint">{t(lang, "missions.needPlayers")}</p>}
              {shot?.id === m.id && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- anteprima locale */}
                  <img className="mission-photo" src={shot.url} alt={m.title} />
                  <div className="label">{t(lang, "missions.first")}</div>
                  <div className="chip-row">
                    {game.players.map((p) => (
                      <button key={p} className="chip" aria-pressed={first === p} onClick={() => setFirst(p)}>{p}</button>
                    ))}
                  </div>
                  {first && game.players.length > 1 && (
                    <>
                      <div className="label">{t(lang, "missions.others")}</div>
                      <div className="chip-row">
                        {game.players.filter((p) => p !== first).map((p) => (
                          <button key={p} className="chip" aria-pressed={others.includes(p)}
                            onClick={() => setOthers(others.includes(p) ? others.filter((x) => x !== p) : [...others, p])}>{p}</button>
                        ))}
                      </div>
                    </>
                  )}
                  <div className="btn-row">
                    <button className="btn" disabled={!first} onClick={() => void confirm()}>✅ {t(lang, "missions.confirm")}</button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      ))}

      {done.length > 0 && (
        <>
          <h3 className="section-title">{t(lang, "missions.album")} ({done.length}/{missions.length})</h3>
          {done.map((m) => (
            <div key={m.id} className="card">
              <strong>{m.title}</strong>
              <Photo id={m.id} alt={m.title} />
              <p className="hint">🥇 {game.done[m.id].first}{game.done[m.id].others.length > 0 ? ` · ${game.done[m.id].others.join(", ")}` : ""}</p>
              <button className="btn small ghost" onClick={() => { update(undo(game, m.id)); void deletePhoto(m.id).catch(() => {}); }}>{t(lang, "missions.undo")}</button>
            </div>
          ))}
          <button className="btn small danger" onClick={() => {
            if (!window.confirm(t(lang, "missions.resetAsk"))) return;
            update({ ...game, done: {} });
            void clearPhotos().catch(() => {});
          }}>{t(lang, "missions.reset")}</button>
        </>
      )}
    </section>
  );
}
