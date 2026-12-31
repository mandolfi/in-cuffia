"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATALOGS, localizedCatalog } from "@/lib/catalog";
import { LANGS, cityLabel, loadLang, saveLang, t, themeLabel } from "@/lib/i18n";
import { bearingDeg, distanceM, formatDistance, pathLengthM, pointAlongPath, relativeDirection } from "@/lib/geo";
import { RouteFollower } from "@/lib/follow";
import { kidsFor } from "@/lib/kids";
import { nearbySuggestions, planTour, planWithinTime } from "@/lib/planner";
import { loadHeard, resetHeard, saveHeard } from "@/lib/progress";
import { walkingRoute } from "@/lib/routing";
import { browserSpeaker } from "@/lib/speech";
import type { Speaker } from "@/lib/speaker";
import DebugView from "./DebugView";
import MissionsView from "./MissionsView";
import KidsCard, { AudienceToggle } from "./KidsCard";
import { spokenText } from "@/lib/voice-lines";
import { AmbientMusic, DEFAULT_MUSIC, loadMusicPrefs, saveMusicPrefs, type MusicPrefs } from "@/lib/ambient";
import {
  DEFAULT_PREFS, PROVIDERS, curatedNarration, generateNarration, loadKey, loadPrefs,
  loadUsage, maskKey, removeKey, saveKey, savePrefs, testKey,
} from "@/lib/ai";
import type { AiPrefs, CityId, Lang, LatLng, Narration, Sight, TourPlan, WalkingRoute } from "@/lib/types";

const MapView = dynamic(() => import("./MapView"), { ssr: false });

type View = "home" | "setup" | "preview" | "tour" | "free" | "settings" | "catalog" | "debug" | "missions";
type Session = "tour" | "free" | null;
// oltre questa incertezza del GPS (metri) i racconti non partono da soli
const MAX_ACCURACY_M = 75;
type Source = "demo" | "gps";

const DURATIONS = [45, 60, 90, 120, 180, 240];

export default function GuideApp() {
  const [view, setView] = useState<View>("home");
  const [city, setCity] = useState<CityId>("monaco");
  const [lang, setLangState] = useState<Lang>("en");
  const catalog = useMemo(() => localizedCatalog(city, lang), [city, lang]);
  const cityName = cityLabel(lang, city);
  const [heard, setHeard] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);

  // setup guidata
  const [duration, setDuration] = useState(90);
  const [theme, setTheme] = useState("classici");
  const [startId, setStartId] = useState<string>("");
  const [loop, setLoop] = useState(true);
  const [plan, setPlan] = useState<TourPlan | null>(null);
  const [route, setRoute] = useState<WalkingRoute | null>(null);
  const [preparing, setPreparing] = useState(false);

  // tour / libera
  const [source, setSource] = useState<Source>("demo");
  const [pos, setPos] = useState<LatLng | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [demoSpeed, setDemoSpeed] = useState(10);
  const [demoRunning, setDemoRunning] = useState(false);
  const [current, setCurrent] = useState<{ sight: Sight; narration: Narration } | null>(null);
  const [session, setSessionState] = useState<Session>(null);
  const sessionRef = useRef<Session>(null);
  const setSession = useCallback((next: Session) => { sessionRef.current = next; setSessionState(next); }, []);
  const [paused, setPaused] = useState(false);
  const [weakGps, setWeakGps] = useState(false);
  const [nextTurn, setNextTurn] = useState<{ turn: WalkingRoute["turns"][number]; d: number } | null>(null);
  const [sweets, setSweets] = useState(0);
  const [debug, setDebug] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [pocket, setPocket] = useState(false);
  const [guidance, setGuidance] = useState<{ target: Sight; route: WalkingRoute } | null>(null);
  const [narratedIds, setNarratedIds] = useState<Set<string>>(new Set());
  const [voiceRate, setVoiceRate] = useState(1);
  const [music, setMusic] = useState<MusicPrefs>(DEFAULT_MUSIC);
  const musicRef = useRef<AmbientMusic | null>(null);
  const getMusic = useCallback(() => {
    if (!musicRef.current) musicRef.current = new AmbientMusic();
    return musicRef.current;
  }, []);
  const cityRef = useRef(city);
  const langRef = useRef(lang);
  useEffect(() => { cityRef.current = city; langRef.current = lang; }, [city, lang]);
  const speakerRef = useRef<Speaker | null>(null);
  const getSpeaker = useCallback(() => {
    if (!speakerRef.current) {
      const speaker = browserSpeaker();
      speaker.onChange = () => {
        const active = speaker.busy && !speaker.paused;
        setSpeaking(active);
        setPaused(speaker.paused);
        if (active) getMusic().duck();
        else getMusic().unduck();
      };
      speakerRef.current = speaker;
    }
    return speakerRef.current;
  }, [getMusic]);
  const updateMusic = useCallback((next: MusicPrefs) => {
    setMusic(next);
    saveMusicPrefs(localStorage, next);
    musicRef.current?.setPrefs(next);
    if (next.enabled && sessionRef.current && !getMusic().running) getMusic().start(cityRef.current, next);
  }, [getMusic]);

  // AI / BYOK
  const [prefs, setPrefs] = useState<AiPrefs>(DEFAULT_PREFS);
  const [keyMasked, setKeyMasked] = useState<string | null>(null);
  const [usage, setUsage] = useState({ count: 0, tokens: 0, costUsd: 0 });

  const reqRef = useRef(0); // richiesta di racconto più recente
  const generatingRef = useRef(0); // richiesta AI in corso
  const runRef = useRef(0); // cambia a ogni inizio/fine sessione
  const accuracyRef = useRef(0);
  const gpsWarnRef = useRef<string | null>(null);
  const traveledRef = useRef(0);
  const demoPathRef = useRef<LatLng[]>([]);
  const narratedRef = useRef<Set<string>>(new Set());
  const watchIdRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const startOptions = useMemo(
    () => [...catalog.sights].sort((a, b) => b.priority - a.priority).slice(0, 8),
    [catalog],
  );
  const startSight = startOptions.find((s) => s.id === startId) ?? startOptions[0];

  const refreshKeyStatus = useCallback((provider: string) => {
    const k = loadKey(localStorage, sessionStorage, provider);
    setKeyMasked(k ? maskKey(k) : null);
  }, []);

  // ---------- init: stato salvato sul dispositivo ----------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await Promise.resolve();
      if (cancelled) return;
      const savedLang = loadLang();
      setLangState(savedLang);
      document.documentElement.lang = savedLang;
      const savedCity = localStorage.getItem("gt.city") as CityId | null;
      if (savedCity && CATALOGS[savedCity]) setCity(savedCity);
      setMusic(loadMusicPrefs(localStorage));
      const p = loadPrefs(localStorage);
      setPrefs({ ...p, lang: savedLang });
      refreshKeyStatus(p.provider);
      setUsage(loadUsage(localStorage));
      if (new URLSearchParams(window.location.search).get("debug") === "1") {
        setDebug(true);
        setView("debug");
      }
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      }
    })();
    return () => { cancelled = true; };
  }, [refreshKeyStatus]);

  // cambio città: progresso/tema/partenza si riallineano (adjust during render)
  const [prevCity, setPrevCity] = useState(city);
  if (prevCity !== city) {
    setPrevCity(city);
    setTheme(CATALOGS[city].themes[0].id);
    setStartId("");
  }
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setHeard(loadHeard(city));
      localStorage.setItem("gt.city", city);
    })();
    return () => { cancelled = true; };
  }, [city]);

  const updatePrefs = useCallback((next: AiPrefs) => {
    setPrefs(next);
    savePrefs(localStorage, next);
  }, []);

  const prefsRef = useRef(prefs);
  useEffect(() => { prefsRef.current = prefs; }, [prefs]);
  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    saveLang(next);
    document.documentElement.lang = next;
    const merged = { ...prefsRef.current, lang: next };
    setPrefs(merged);
    savePrefs(localStorage, merged);
  }, []);

  // ---------- wake lock ----------
  const acquireWakeLock = useCallback(async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void>; addEventListener?: (e: string, f: () => void) => void }> };
      };
      if (nav.wakeLock && !wakeLockRef.current) {
        const lock = await nav.wakeLock.request("screen");
        lock.addEventListener?.("release", () => { if (wakeLockRef.current === lock) wakeLockRef.current = null; });
        wakeLockRef.current = lock;
      }
    } catch { /* non supportato: lo dichiariamo in UI */ }
  }, []);

  const releaseWakeLock = useCallback(() => {
    wakeLockRef.current?.release().catch(() => undefined);
    wakeLockRef.current = null;
  }, []);

  // il browser rilascia il blocco schermo quando si cambia app: va richiesto di nuovo
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !sessionRef.current) return;
      wakeLockRef.current = null;
      void acquireWakeLock();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [acquireWakeLock]);

  // ---------- narrazione ----------
  const narrate = useCallback(
    async (sight: Sight, { deeper = false, manual = false } = {}) => {
      const speaker = getSpeaker();
      if (manual) {
        speaker.stop();
        speaker.unlock();
      } else if (speaker.busy || generatingRef.current) return;
      const req = ++reqRef.current;
      const audience = prefs.audience;
      let narration: Narration;
      const apiKey = loadKey(localStorage, sessionStorage, prefs.provider);
      if (prefs.enabled && apiKey) {
        generatingRef.current = req;
        try {
          const res = await generateNarration({
            sight, cityLabel: cityName, prefs, apiKey, store: localStorage, deeper,
          });
          narration = res.narration;
        } catch (e) {
          narration = curatedNarration(sight, lang, audience);
          if (req === reqRef.current) setNotice(e instanceof Error ? e.message : "AI");
        }
        setUsage(loadUsage(localStorage));
        if (generatingRef.current === req) generatingRef.current = 0;
        // nel frattempo: sessione chiusa o un altro racconto chiesto
        if (req !== reqRef.current) return;
      } else {
        generatingRef.current = 0;
        narration = curatedNarration(sight, lang, audience);
        if (deeper) setNotice(t(lang, "ai.moreNeedsKey"));
      }
      setCurrent({ sight, narration });
      narratedRef.current.add(sight.id);
      setNarratedIds(new Set(narratedRef.current));
      setHeard((prev) => {
        const next = new Set(prev);
        next.add(sight.id);
        saveHeard(city, next);
        return next;
      });
      const kid = audience === "bambini" ? kidsFor(city, sight.id, lang) : undefined;
      speaker.say(spokenText(narration, kid), { lang: narration.lang, rate: voiceRate });
    },
    [cityName, city, prefs, voiceRate, lang, getSpeaker],
  );

  // trigger automatico quando si entra nel raggio di un luogo
  useEffect(() => {
    if (!pos || !session || weakGps) return;
    const pool = session === "tour" && plan ? plan.stops : catalog.sights;
    const hit = pool
      .filter((s) => !narratedIds.has(s.id))
      .map((s) => ({ s, d: distanceM(pos, s) }))
      .filter((x) => x.d <= x.s.radiusM)
      .sort((a, b) => a.d - b.d)[0];
    if (hit) void Promise.resolve().then(() => narrate(hit.s));
    // `speaking` e `paused` tra le dipendenze: finita una voce si ricontrolla anche da fermi
  }, [pos, session, weakGps, plan, catalog.sights, narrate, narratedIds, speaking, paused]);

  // svolte: giro guidato o "Portami lì"; il percorso guidato non vale nella passeggiata libera
  const activeRoute = guidance?.route ?? (session === "tour" ? route : null);
  const follower = useMemo(() => (activeRoute ? new RouteFollower(activeRoute) : null), [activeRoute]);
  useEffect(() => {
    let cancelled = false;
    const state = follower && pos && session && !weakGps ? follower.update(pos) : null;
    state?.announce.forEach((turn) => getSpeaker().announce(turn.text, { lang, rate: voiceRate }));
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setNextTurn(state?.next ?? null);
      if (guidance && pos && distanceM(pos, guidance.target) <= guidance.target.radiusM) setGuidance(null);
    });
    return () => { cancelled = true; };
  }, [pos, follower, session, weakGps, guidance, lang, voiceRate, getSpeaker]);

  // ---------- demo engine ----------
  useEffect(() => {
    if (!demoRunning || source !== "demo") return;
    const id = setInterval(() => {
      const path = demoPathRef.current;
      if (path.length < 2) return;
      traveledRef.current += 1.4 * demoSpeed * 0.5;
      const total = pathLengthM(path);
      if (traveledRef.current >= total) {
        traveledRef.current = total;
        setDemoRunning(false);
        setNotice(t(lang, "demo.done"));
      }
      const { pos: p, heading: h } = pointAlongPath(path, traveledRef.current);
      setPos(p);
      setHeading(h);
    }, 500);
    return () => clearInterval(id);
  }, [demoRunning, demoSpeed, source, lang]);

  // ---------- GPS ----------
  const startGps = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setNotice(t(langRef.current, "gps.unavailable"));
      return;
    }
    if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
    const warn = (text: string) => { gpsWarnRef.current = text; setNotice(text); };
    watchIdRef.current = navigator.geolocation.watchPosition(
      (p) => {
        const l = langRef.current;
        const current = cityRef.current;
        const next = { lat: p.coords.latitude, lng: p.coords.longitude };
        accuracyRef.current = p.coords.accuracy ?? 0;
        const weak = accuracyRef.current > MAX_ACCURACY_M;
        setWeakGps(weak);
        setPos(next);
        if (p.coords.heading !== null && !Number.isNaN(p.coords.heading)) setHeading(p.coords.heading);
        if (weak) return warn(t(l, "gps.weak"));
        if (gpsWarnRef.current) {
          const old = gpsWarnRef.current;
          gpsWarnRef.current = null;
          setNotice((n) => (n === old ? null : n));
        }
        const dCenter = distanceM(next, CATALOGS[current].center);
        if (dCenter > CATALOGS[current].radiusM) {
          const other: CityId = current === "monaco" ? "berlino" : "monaco";
          if (distanceM(next, CATALOGS[other].center) <= CATALOGS[other].radiusM) {
            setNotice(t(l, "gps.switch", { city: cityLabel(l, other) }));
            cityRef.current = other;
            setCity(other);
          } else {
            warn(t(l, "gps.outside", { dist: formatDistance(dCenter), city: cityLabel(l, current) }));
          }
        }
      },
      (e) => warn(t(langRef.current, e.code === 1 ? "gps.denied" : "gps.weak")),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );
  }, []);

  const clearSession = useCallback(() => {
    runRef.current += 1;
    reqRef.current += 1;
    generatingRef.current = 0;
    setDemoRunning(false);
    speakerRef.current?.stop();
    if (watchIdRef.current !== null) {
      navigator.geolocation?.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setPos(null);
    setHeading(null);
    setWeakGps(false);
    setNextTurn(null);
    setGuidance(null);
    setCurrent(null);
  }, []);

  const stopSession = useCallback(() => {
    clearSession();
    setSession(null);
    releaseWakeLock();
    setPocket(false);
    musicRef.current?.stop();
  }, [clearSession, releaseWakeLock, setSession]);

  const beginSession = useCallback(
    (kind: "tour" | "free", src: Source, path: LatLng[]) => {
      clearSession();
      setSession(kind);
      narratedRef.current = new Set();
      setNarratedIds(new Set());
      traveledRef.current = 0;
      setNotice(null);
      setSource(src);
      void acquireWakeLock();
      getSpeaker().unlock();
      getMusic().start(city, loadMusicPrefs(localStorage));
      if (src === "demo") {
        demoPathRef.current = path;
        if (path.length) setPos(path[0]);
        setDemoRunning(true);
      } else {
        startGps();
      }
    },
    [clearSession, setSession, acquireWakeLock, startGps, city, getMusic, getSpeaker],
  );

  // ---------- azioni ----------
  const prepareTour = async () => {
    setPreparing(true);
    setNotice(null);
    const { plan: p, route: r } = await planWithinTime(catalog, {
      theme,
      durationMin: duration,
      start: { lat: startSight.lat, lng: startSight.lng },
      startLabel: startSight.name,
      loop,
    }, (points) => walkingRoute(points, lang));
    if (sessionRef.current) stopSession();
    setPlan(p);
    setRoute(r);
    setPreparing(false);
    setView("preview");
  };

  const startGuided = (src: Source) => {
    if (!plan || !route) return;
    setView("tour");
    beginSession("tour", src, route.geometry);
  };

  const startFree = async (src: Source) => {
    setView("free");
    if (src === "demo") {
      stopSession();
      getSpeaker().unlock();
      const run = runRef.current;
      const p = planTour(catalog, {
        theme: catalog.themes[0].id, durationMin: 120,
        start: catalog.center, startLabel: "Centro", loop: false,
      });
      const r = await walkingRoute([catalog.center, ...p.stops.map((s) => ({ lat: s.lat, lng: s.lng }))], lang);
      if (run !== runRef.current) return; // nel frattempo annullato
      beginSession("free", "demo", r.geometry);
    } else {
      beginSession("free", "gps", []);
    }
  };

  // la scheda in basso usa il GPS vero; se la passeggiata è già in corso la riapre
  const openFree = () => {
    if (sessionRef.current === "free") setView("free");
    else void startFree("gps");
  };

  const bringMeThere = async (sight: Sight) => {
    if (!pos) return;
    const run = runRef.current;
    const r = await walkingRoute([pos, { lat: sight.lat, lng: sight.lng }], lang);
    if (run !== runRef.current) return;
    setGuidance({ target: sight, route: r });
    if (source === "demo") {
      demoPathRef.current = r.geometry;
      traveledRef.current = 0;
      setDemoRunning(true);
    }
    getSpeaker().announce(t(lang, "free.announce", { name: sight.name, dist: formatDistance(r.distanceM) }), { lang, rate: voiceRate });
  };

  const detectCity = () => {
    if (!("geolocation" in navigator)) {
      setNotice(t(lang, "gps.unavailable"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const here = { lat: p.coords.latitude, lng: p.coords.longitude };
        const dM = distanceM(here, CATALOGS.monaco.center);
        const dB = distanceM(here, CATALOGS.berlino.center);
        if (dM <= CATALOGS.monaco.radiusM) { setCity("monaco"); setNotice(t(lang, "detect.in", { city: cityLabel(lang, "monaco") })); }
        else if (dB <= CATALOGS.berlino.radiusM) { setCity("berlino"); setNotice(t(lang, "detect.in", { city: cityLabel(lang, "berlino") })); }
        else setNotice(t(lang, "detect.out", { dM: formatDistance(dM), dB: formatDistance(dB) }));
      },
      () => setNotice(t(lang, "detect.denied")),
      { enableHighAccuracy: true, timeout: 12000 },
    );
  };

  const suggestions = useMemo(() => {
    if (!pos || view !== "free") return [];
    return nearbySuggestions(catalog, pos, new Set([...heard, ...narratedIds]), 3);
  }, [pos, view, catalog, heard, narratedIds]);

  const heardCount = heard.size;

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden>🎧</div>
          <div>
            In cuffia
            <small>{t(lang, "brand.sub")}</small>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <div className="chip-row" role="group" aria-label="Language / Lingua / Sprache">
            {LANGS.map((l) => (
              <button key={l.id} className="chip" style={{ padding: "6px 12px" }} aria-pressed={lang === l.id} onClick={() => setLang(l.id)}>
                {l.label}
              </button>
            ))}
          </div>
          <button className="btn soft small" onClick={() => setView("settings")}>
            {prefs.enabled && keyMasked ? t(lang, "ai.active") : t(lang, "ai.settings")}
          </button>
        </div>
      </header>

      {session && view !== "tour" && view !== "free" && (
        <div className="card">
          <strong>{t(lang, "walk.running")}</strong>
          <div className="btn-row">
            <button className="btn small" onClick={() => setView(session)}>{t(lang, "walk.back")}</button>
            <button className="btn danger small" onClick={stopSession}>{t(lang, "common.end")}</button>
          </div>
        </div>
      )}

      {notice && view !== "tour" && view !== "free" && (
        <div className="warn" role="status" style={{ marginTop: 12 }}>{notice}</div>
      )}

      {view === "debug" && (
        <DebugView lang={lang} city={city} setCity={setCity} catalog={catalog} />
      )}

      {view === "home" && (
        <AudienceToggle lang={lang} audience={prefs.audience} onChange={(audience) => updatePrefs({ ...prefs, audience })} />
      )}
      {view === "home" && prefs.audience === "bambini" && (
        <div className="btn-row">
          <button className="btn amber" onClick={() => setView("missions")}>🎯 {t(lang, "missions.title")}</button>
        </div>
      )}

      {view === "missions" && <MissionsView lang={lang} city={city} catalog={catalog} userPos={session ? pos : null} />}

      {view === "home" && debug && (
        <div className="btn-row">
          <button className="btn soft small" onClick={() => setView("debug")}>{t(lang, "debug.title")}</button>
        </div>
      )}

      {view === "home" && (
        <Home
          lang={lang}
          city={city} setCity={setCity} catalog={catalog} heardCount={heardCount}
          onGuided={() => setView(session === "tour" ? "tour" : "setup")}
          onFreeDemo={() => void startFree("demo")}
          onFreeGps={() => void startFree("gps")}
          onDetect={detectCity}
          prefs={prefs} keyMasked={keyMasked}
          onSettings={() => setView("settings")}
          onCatalog={() => setView("catalog")}
        />
      )}

      {view === "setup" && (
        <section>
          <h2 className="section-title">{t(lang, "setup.title", { city: cityName })}</h2>
          <p className="section-sub">{t(lang, "setup.body", { count: catalog.sights.length })}</p>
          <div className="card">
            <div className="label">{t(lang, "setup.duration")}</div>
            <div className="chip-row">
              {DURATIONS.map((d) => (
                <button key={d} className="chip" aria-pressed={duration === d} onClick={() => setDuration(d)}>
                  {d < 60 ? t(lang, "setup.min", { n: d }) : t(lang, d === 60 ? "setup.hour" : "setup.hours", { n: d / 60 })}
                </button>
              ))}
            </div>
            <div className="label">{t(lang, "setup.theme")}</div>
            <div className="chip-row">
              {catalog.themes.map((th) => (
                <button key={th.id} className="chip" aria-pressed={theme === th.id} onClick={() => setTheme(th.id)}>
                  {themeLabel(lang, city, th.id)}<small>{t(lang, `themehint.${th.id}`)}</small>
                </button>
              ))}
            </div>
            <div className="label">{t(lang, "setup.start")}</div>
            <select value={startSight.id} onChange={(e) => setStartId(e.target.value)} aria-label={t(lang, "setup.start")}>
              {startOptions.map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.cluster ? ` · ${s.cluster}` : ""}</option>
              ))}
            </select>
            <div className="toggle-row">
              <div>
                <strong>{t(lang, "setup.loop")}</strong>
                <div className="hint">{t(lang, "setup.loop.body")}</div>
              </div>
              <label className="switch">
                <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} aria-label={t(lang, "setup.loop")} />
                <span className="track" />
              </label>
            </div>
            <div className="btn-row">
              <button className="btn amber" onClick={() => void prepareTour()} disabled={preparing}>
                {preparing ? t(lang, "setup.preparing") : t(lang, "setup.prepare")}
              </button>
              <button className="btn ghost" onClick={() => setView("home")}>{t(lang, "common.back")}</button>
            </div>
          </div>
        </section>
      )}

      {view === "preview" && plan && route && (
        <section>
          <h2 className="section-title">{t(lang, "preview.title", { stops: plan.stops.length, km: plan.walkKm.toLocaleString(lang), min: plan.totalMin })}</h2>
          <p className="section-sub">
            {t(lang, "preview.body", { start: plan.startLabel, source: t(lang, route.source === "osrm" ? "preview.source.osrm" : "preview.source.estimate") })}
          </p>
          <MapView center={catalog.center} stops={plan.stops} doneIds={heard} route={route.geometry} userPos={null} label={t(lang, "map.label")} />
          <div className="card">
            <ol className="stop-list">
              {plan.stops.map((s, i) => (
                <li key={s.id} className={`stop-item${heard.has(s.id) ? " done" : ""}`}>
                  <div className="stop-num">{i + 1}</div>
                  <div>
                    <h4>{s.name} {s.cluster && <span className="badge zone">{s.cluster}</span>}</h4>
                    <p>{s.short}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="btn-row">
              <button className="btn amber" onClick={() => startGuided("demo")}>{t(lang, "preview.demo")}</button>
              <button className="btn" onClick={() => startGuided("gps")}>{t(lang, "preview.gps")}</button>
              <button className="btn ghost" onClick={() => setView("setup")}>{t(lang, "preview.change")}</button>
            </div>
            <p className="hint" style={{ marginTop: 12 }}>{t(lang, "preview.hint")}</p>
          </div>
        </section>
      )}

      {(view === "tour" || view === "free") && (
        <section>
          <h2 className="section-title">
            {t(lang, view === "tour" ? "tour.guided" : "tour.free", { city: cityName })}
          </h2>
          <p className="section-sub">
            {t(lang, source === "demo" ? "tour.demo" : "tour.gps")}
            {" "}{t(lang, "tour.heard", { city: cityName, heard: heardCount, total: catalog.sights.length })}
          </p>
          {notice && <div className="warn" role="status">{notice}</div>}

          <MapView
            center={catalog.center}
            stops={view === "tour" && plan ? plan.stops : []}
            doneIds={heard}
            route={guidance?.route.geometry ?? (view === "tour" && route ? route.geometry : [])}
            userPos={pos}
            extraPins={view === "free" ? suggestions.map((x) => x.sight) : []} label={t(lang, "map.label")}
          />

          <AudienceToggle lang={lang} audience={prefs.audience} onChange={(audience) => updatePrefs({ ...prefs, audience })} />

          {nextTurn && (
            <div className="turn-banner">
              <div className="turn-arrow" aria-hidden>{turnArrow(nextTurn.turn.maneuver)}</div>
              <div>
                <strong>{nextTurn.turn.text}</strong>
                <span>{t(lang, "tour.turnIn", { dist: formatDistance(nextTurn.d) })}{guidance ? ` · ${t(lang, "tour.towards", { name: guidance.target.name })}` : ""}</span>
              </div>
            </div>
          )}

          {current ? (
            <div className="card now-card">
              <span className={`badge ${current.narration.origin}`}>
                {t(lang, `badge.${current.narration.origin}`)}
              </span>
              <h3>{current.sight.name}</h3>
              <p className="story">{current.narration.text}</p>
              {current.narration.look && <p className="look">👀 {current.narration.look}</p>}
              {prefs.audience === "bambini" && (
                <KidsCard key={`${current.sight.id}.${lang}`} lang={lang} city={city} id={current.sight.id} sweets={sweets} onSweet={() => setSweets((n) => n + 1)} />
              )}
              <div className="btn-row">
                {speaking && (
                  <button className="btn soft small" onClick={() => getSpeaker().pause()}>{t(lang, "now.pause")}</button>
                )}
                {paused && (
                  <button className="btn soft small" onClick={() => getSpeaker().resume()}>{t(lang, "now.resume")}</button>
                )}
                <button className="btn soft small" onClick={() => void narrate(current.sight, { manual: true })}>{t(lang, "now.replay")}</button>
                <button className="btn soft small" onClick={() => void narrate(current.sight, { deeper: true, manual: true })}>{t(lang, "now.more")}</button>
                <a className="btn soft small" href={current.sight.sourceUrl} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>{t(lang, "now.source")}</a>
              </div>
            </div>
          ) : (
            <div className="card">
              <strong>{t(lang, view === "tour" ? "now.waiting.guided" : "now.waiting.free")}</strong>
              <p className="hint">{t(lang, "now.waiting.hint")}</p>
            </div>
          )}

          {view === "free" && suggestions.length > 0 && (
            <div className="card">
              <div className="label">{t(lang, "free.detour")}</div>
              <ol className="stop-list">
                {suggestions.map(({ sight, distanceM: d }) => (
                  <li key={sight.id} className="stop-item">
                    <div className="stop-num">★</div>
                    <div style={{ flex: 1 }}>
                      <h4>{sight.name}</h4>
                      <p>
                        {formatDistance(d)} · {pos ? relativeDirection(heading, bearingDeg(pos, sight), lang) : ""} — {sight.short}
                      </p>
                    </div>
                    <button className="btn small" onClick={() => void bringMeThere(sight)}>{t(lang, "free.bring")}</button>
                  </li>
                ))}
              </ol>
              {guidance && (
                <div className="btn-row">
                  <button className="btn ghost small" onClick={() => setGuidance(null)}>{t(lang, "free.cancelGuidance", { name: guidance.target.name })}</button>
                </div>
              )}
            </div>
          )}

          {view === "tour" && plan && (
            <div className="card">
              <div className="label">{t(lang, "tour.stops")}</div>
              <div className="progress-line">
                <div className="progress-fill" style={{ width: `${(plan.stops.filter((s) => narratedIds.has(s.id)).length / Math.max(1, plan.stops.length)) * 100}%` }} />
              </div>
              <ol className="stop-list">
                {plan.stops.map((s, i) => (
                  <li key={s.id} className={`stop-item${narratedIds.has(s.id) ? " done" : ""}`}>
                    <div className="stop-num">{narratedIds.has(s.id) ? "✓" : i + 1}</div>
                    <div>
                      <h4>{s.name}</h4>
                      <p>{pos ? t(lang, "tour.fromYou", { dist: formatDistance(distanceM(pos, s)) }) : s.short}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="card">
            {source === "demo" && (
              <>
                <div className="label">{t(lang, "demo.speed")}</div>
                <div className="chip-row">
                  {[1, 5, 10, 25].map((v) => (
                    <button key={v} className="chip" aria-pressed={demoSpeed === v} onClick={() => setDemoSpeed(v)}>{v}×</button>
                  ))}
                  <button className="chip" onClick={() => {
                    if (demoRunning) { setDemoRunning(false); getMusic().pause(); }
                    else { setDemoRunning(true); getMusic().start(city, music); }
                  }}>{t(lang, demoRunning ? "demo.stop" : "demo.walk")}</button>
                </div>
              </>
            )}
            <div className="label">{t(lang, "voice.speed")}</div>
            <div className="chip-row">
              {[0.85, 1, 1.15].map((v) => (
                <button key={v} className="chip" aria-pressed={voiceRate === v} onClick={() => setVoiceRate(v)}>{v}×</button>
              ))}
            </div>
            <MusicControls lang={lang} music={music} updateMusic={updateMusic} />
            <div className="btn-row">
              <button className="btn soft" onClick={() => setPocket(true)}>{t(lang, "pocket.btn")}</button>
              <button className="btn danger" onClick={() => { stopSession(); setView("home"); }}>{t(lang, "common.end")}</button>
            </div>
          </div>
        </section>
      )}

      {view === "catalog" && (
        <section>
          <h2 className="section-title">{t(lang, "catalog.title", { city: cityName, heard: heardCount, total: catalog.sights.length })}</h2>
          <p className="section-sub">{t(lang, "catalog.body")}</p>
          <div className="card">
            <ol className="stop-list">
              {catalog.sights.map((s) => (
                <li key={s.id} className={`stop-item${heard.has(s.id) ? " done" : ""}`}>
                  <div className="stop-num">{heard.has(s.id) ? "✓" : "·"}</div>
                  <div style={{ flex: 1 }}>
                    <h4>{s.name} {s.cluster && <span className="badge zone">{s.cluster}</span>}</h4>
                    <p>{s.short}</p>
                  </div>
                  <button className="btn soft small" onClick={() => void narrate(s, { manual: true })}>▶</button>
                </li>
              ))}
            </ol>
            {current && (
              <div className="now-card card" style={{ marginTop: 16 }}>
                <span className={`badge ${current.narration.origin}`}>{t(lang, `badge.${current.narration.origin}`)}</span>
                <h3>{current.sight.name}</h3>
                <p className="story">{current.narration.text}</p>
                {current.narration.look && <p className="look">👀 {current.narration.look}</p>}
                {prefs.audience === "bambini" && (
                  <KidsCard key={`${current.sight.id}.${lang}`} lang={lang} city={city} id={current.sight.id} sweets={sweets} onSweet={() => setSweets((n) => n + 1)} />
                )}
                <div className="btn-row">
                  <button className="btn soft small" onClick={() => { reqRef.current += 1; getSpeaker().stop(); }}>{t(lang, "catalog.stopVoice")}</button>
                  <button className="btn soft small" onClick={() => void narrate(current.sight, { deeper: true, manual: true })}>{t(lang, "now.more")}</button>
                </div>
              </div>
            )}
            <div className="btn-row">
              <button className="btn ghost small" onClick={() => { resetHeard(city); setHeard(new Set()); }}>
                {t(lang, "catalog.reset", { city: cityName })}
              </button>
            </div>
          </div>
        </section>
      )}

      {view === "settings" && (
        <Settings
          lang={lang} setLang={setLang}
          prefs={prefs} updatePrefs={updatePrefs} keyMasked={keyMasked}
          refreshKeyStatus={refreshKeyStatus} usage={usage}
          onUsageRefresh={() => setUsage(loadUsage(localStorage))}
          music={music} updateMusic={updateMusic}
        />
      )}

      {pocket && (
        <div className="pocket" role="dialog" aria-label={t(lang, "pocket.btn")}>
          <div className="pocket-title">{current ? current.sight.name : t(lang, "pocket.title.walking")}</div>
          <div>{t(lang, "pocket.body")}</div>
          <button onClick={() => (paused ? getSpeaker().resume() : getSpeaker().pause())}>
            {t(lang, paused ? "now.resume" : "pocket.pause")}
          </button>
          <button onClick={() => updateMusic({ ...music, enabled: !music.enabled })}>
            {t(lang, music.enabled ? "music.mute" : "music.unmute")}
          </button>
          <button onClick={() => setPocket(false)}>{t(lang, "pocket.exit")}</button>
        </div>
      )}

      <nav className="bottom-nav" aria-label="Navigation">
        <button aria-current={view === "home" ? "page" : undefined} onClick={() => setView("home")}>
          <span className="nav-icon">🏠</span>{t(lang, "nav.home")}
        </button>
        <button aria-current={view === "setup" || view === "preview" || view === "tour" ? "page" : undefined} onClick={() => setView(session === "tour" ? "tour" : "setup")}>
          <span className="nav-icon">🧭</span>{t(lang, "nav.guided")}
        </button>
        <button aria-current={view === "free" ? "page" : undefined} onClick={openFree}>
          <span className="nav-icon">🚶</span>{t(lang, "nav.free")}
        </button>
        <button aria-current={view === "catalog" ? "page" : undefined} onClick={() => setView("catalog")}>
          <span className="nav-icon">📍</span>{t(lang, "nav.places")}
        </button>
        {prefs.audience === "bambini" ? (
          <button aria-current={view === "missions" ? "page" : undefined} onClick={() => setView("missions")}>
            <span className="nav-icon">🎯</span>{t(lang, "missions.title")}
          </button>
        ) : (
          <button aria-current={view === "settings" ? "page" : undefined} onClick={() => setView("settings")}>
            <span className="nav-icon">🤖</span>{t(lang, "nav.ai")}
          </button>
        )}
      </nav>
    </div>
  );
}

function turnArrow(maneuver: string): string {
  if (maneuver.includes("left")) return "↰";
  if (maneuver.includes("right")) return "↱";
  if (maneuver === "uturn") return "↩";
  return "↑";
}

function Home(props: {
  lang: Lang;
  city: CityId;
  setCity: (c: CityId) => void;
  catalog: (typeof CATALOGS)[CityId];
  heardCount: number;
  onGuided: () => void;
  onFreeDemo: () => void;
  onFreeGps: () => void;
  onDetect: () => void;
  prefs: AiPrefs;
  keyMasked: string | null;
  onSettings: () => void;
  onCatalog: () => void;
}) {
  const { lang, city, setCity, catalog } = props;
  return (
    <main>
      <section className="hero">
        <h1>{t(lang, "hero.title")}</h1>
        <p>{t(lang, "hero.body")}</p>
        <div className="hero-meta">
          <span className="pill">{t(lang, "hero.pill.audio")}</span>
          <span className="pill">{t(lang, "hero.pill.gps")}</span>
          <span className="pill">{t(lang, "hero.pill.ai")}</span>
        </div>
      </section>

      <div className="city-toggle" role="group" aria-label="City / Città / Stadt">
        {(["monaco", "berlino"] as CityId[]).map((c) => (
          <button key={c} className="city-btn" aria-pressed={city === c} onClick={() => setCity(c)}>
            <strong>{cityLabel(lang, c)}</strong>
            <span>{t(lang, "city.places", { count: CATALOGS[c].sights.length })} · {CATALOGS[c].themes.map((th) => themeLabel(lang, c, th.id)).join(" · ")}</span>
          </button>
        ))}
      </div>
      <div className="btn-row">
        <button className="btn soft small" onClick={props.onDetect}>{t(lang, "city.detect")}</button>
        <span className="hint" style={{ alignSelf: "center" }}>
          {t(lang, "city.progress", { city: cityLabel(lang, city), heard: props.heardCount, total: catalog.sights.length })}
        </span>
      </div>

      <h2 className="section-title">{t(lang, "home.how")}</h2>
      <div className="mode-grid">
        <button className="mode-card" onClick={props.onGuided}>
          <span className="mode-icon">🧭</span>
          <h3>{t(lang, "mode.guided")}</h3>
          <p>{t(lang, "mode.guided.body")}</p>
          <span className="mode-cta">{t(lang, "mode.guided.cta")}</span>
        </button>
        <div className="mode-card">
          <span className="mode-icon">🚶</span>
          <h3>{t(lang, "mode.free")}</h3>
          <p>{t(lang, "mode.free.body")}</p>
          <div className="btn-row" style={{ marginTop: 0 }}>
            <button className="btn small" onClick={props.onFreeGps}>{t(lang, "mode.free.gps")}</button>
            <button className="btn soft small" onClick={props.onFreeDemo}>{t(lang, "mode.free.demo")}</button>
          </div>
        </div>
      </div>

      <div className="card">
        <strong>{t(lang, props.prefs.enabled && props.keyMasked ? "ai.card.on" : "ai.card.off")}</strong>
        <p className="hint" style={{ margin: "6px 0 0" }}>
          {props.prefs.enabled && props.keyMasked
            ? t(lang, "ai.card.on.body", { provider: props.prefs.provider, model: props.prefs.model })
            : t(lang, "ai.card.off.body")}
        </p>
        <div className="btn-row">
          <button className="btn soft small" onClick={props.onSettings}>{t(lang, "ai.card.settings")}</button>
          <button className="btn soft small" onClick={props.onCatalog}>{t(lang, "ai.card.explore")}</button>
        </div>
      </div>

      <details className="how card">
        <summary>{t(lang, "how.title")}</summary>
        <ul>
          <li>{t(lang, "how.1")}</li>
          <li>{t(lang, "how.2")}</li>
          <li>{t(lang, "how.3")}</li>
          <li>{t(lang, "how.4")}</li>
        </ul>
      </details>
    </main>
  );
}

function Settings(props: {
  lang: Lang;
  setLang: (l: Lang) => void;
  prefs: AiPrefs;
  updatePrefs: (p: AiPrefs) => void;
  keyMasked: string | null;
  refreshKeyStatus: (provider: string) => void;
  usage: { count: number; tokens: number; costUsd: number };
  onUsageRefresh: () => void;
  music: MusicPrefs;
  updateMusic: (m: MusicPrefs) => void;
}) {
  const { lang, setLang, prefs, updatePrefs } = props;
  const [keyInput, setKeyInput] = useState("");
  const [remember, setRemember] = useState(true);
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "warn"; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const provider = PROVIDERS.find((p) => p.id === prefs.provider) ?? PROVIDERS[0];

  const set = (patch: Partial<AiPrefs>) => updatePrefs({ ...prefs, ...patch });

  const onProvider = (id: string) => {
    const def = PROVIDERS.find((p) => p.id === id);
    updatePrefs({ ...prefs, provider: id, model: def?.defaultModel ?? prefs.model });
    props.refreshKeyStatus(id);
    setMsg(null);
  };

  const onSaveKey = async () => {
    const key = keyInput.trim();
    if (!key) { setMsg({ kind: "warn", text: t(lang, "settings.pasteFirst") }); return; }
    setTesting(true);
    try {
      await testKey(prefs.provider, key, fetch, lang);
      saveKey(localStorage, sessionStorage, prefs.provider, key, remember);
      setKeyInput("");
      props.refreshKeyStatus(prefs.provider);
      updatePrefs({ ...prefs, enabled: true });
      setMsg({ kind: "ok", text: t(lang, remember ? "settings.keyOkLocal" : "settings.keyOkSession") });
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof Error ? e.message : "Error" });
    } finally {
      setTesting(false);
    }
  };

  return (
    <section>
      <h2 className="section-title">{t(lang, "settings.title")}</h2>
      <p className="section-sub">{t(lang, "settings.body")}</p>

      <div className="card">
        <div className="toggle-row">
          <div>
            <strong>{t(lang, "settings.enable")}</strong>
            <div className="hint">{t(lang, "settings.enable.body")}</div>
          </div>
          <label className="switch">
            <input type="checkbox" checked={prefs.enabled} onChange={(e) => set({ enabled: e.target.checked })} aria-label={t(lang, "settings.enable")} />
            <span className="track" />
          </label>
        </div>

        <div className="field">
          <label htmlFor="provider">{t(lang, "settings.provider")}</label>
          <select id="provider" value={prefs.provider} onChange={(e) => onProvider(e.target.value)}>
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
          <div className="hint">{provider.note[lang]}</div>
        </div>

        <div className="field">
          <label htmlFor="model">{t(lang, "settings.model")}</label>
          <input id="model" type="text" value={prefs.model} onChange={(e) => set({ model: e.target.value })} autoComplete="off" />
        </div>

        <div className="field">
          <label htmlFor="apikey">{t(lang, "settings.key")} {props.keyMasked ? `(${t(lang, "settings.key.saved", { masked: props.keyMasked })})` : ""}</label>
          <input
            id="apikey" type="password" value={keyInput} placeholder={provider.keyHint}
            onChange={(e) => setKeyInput(e.target.value)} autoComplete="off"
          />
          <div className="hint">{t(lang, "settings.key.hint")}</div>
        </div>

        <div className="toggle-row">
          <div>
            <strong>{t(lang, "settings.remember")}</strong>
            <div className="hint">{t(lang, "settings.remember.body")}</div>
          </div>
          <label className="switch">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} aria-label={t(lang, "settings.remember")} />
            <span className="track" />
          </label>
        </div>

        <div className="warn">{t(lang, "settings.warn")}</div>

        {msg && <div className={msg.kind === "warn" ? "warn" : msg.kind} role="status" style={{ marginTop: 12 }}>{msg.text}</div>}

        <div className="btn-row">
          <button className="btn" onClick={() => void onSaveKey()} disabled={testing}>
            {t(lang, testing ? "settings.testing" : "settings.testSave")}
          </button>
          {props.keyMasked && (
            <button
              className="btn ghost"
              onClick={() => {
                removeKey(localStorage, sessionStorage, prefs.provider);
                props.refreshKeyStatus(prefs.provider);
                setMsg({ kind: "warn", text: t(lang, "settings.removed") });
              }}
            >
              {t(lang, "settings.remove")}
            </button>
          )}
        </div>
      </div>

      <div className="card">
        <div className="label">{t(lang, "settings.how")}</div>
        <div className="field">
          <label htmlFor="lang">{t(lang, "settings.lang")}</label>
          <select id="lang" value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
            <option value="it">Italiano</option>
            <option value="en">English</option>
            <option value="de">Deutsch</option>
          </select>
        </div>
        <div className="label">{t(lang, "settings.length")}</div>
        <div className="chip-row">
          {([["breve", "settings.length.short"], ["normale", "settings.length.normal"], ["lunga", "settings.length.long"]] as const).map(([v, label]) => (
            <button key={v} className="chip" aria-pressed={prefs.length === v} onClick={() => set({ length: v })}>{t(lang, label)}</button>
          ))}
        </div>
        <div className="label">{t(lang, "settings.audience")}</div>
        <div className="chip-row">
          {([["adulto", "settings.audience.adult"], ["bambini", "settings.audience.kids"]] as const).map(([v, label]) => (
            <button key={v} className="chip" aria-pressed={prefs.audience === v} onClick={() => set({ audience: v })}>{t(lang, label)}</button>
          ))}
        </div>
        <div className="label">{t(lang, "settings.style")}</div>
        <div className="chip-row">
          {([["classico", "settings.style.classic"], ["curioso", "settings.style.curious"], ["essenziale", "settings.style.essential"]] as const).map(([v, label]) => (
            <button key={v} className="chip" aria-pressed={prefs.style === v} onClick={() => set({ style: v })}>{t(lang, label)}</button>
          ))}
        </div>

        <div className="field" style={{ marginTop: 16 }}>
          <label htmlFor="cap">{t(lang, "settings.cap")}</label>
          <input
            id="cap" type="number" min={1} max={500} value={prefs.dailyCap}
            onChange={(e) => set({ dailyCap: Math.max(1, Number(e.target.value) || 1) })}
          />
          <div className="hint">
            {t(lang, "settings.usage", {
              count: props.usage.count,
              tokens: props.usage.tokens.toLocaleString(lang),
              cost: props.usage.costUsd > 0 ? t(lang, "settings.usage.cost", { cost: props.usage.costUsd.toFixed(4) }) : "",
            })}
          </div>
        </div>

        <div className="toggle-row">
          <div>
            <strong>{t(lang, "settings.share")}</strong>
            <div className="hint">{t(lang, "settings.share.body")}</div>
          </div>
          <label className="switch">
            <input type="checkbox" checked={prefs.shareGenerated} onChange={(e) => set({ shareGenerated: e.target.checked })} aria-label={t(lang, "settings.share")} />
            <span className="track" />
          </label>
        </div>
        <div className="btn-row">
          <button className="btn soft small" onClick={props.onUsageRefresh}>{t(lang, "settings.refreshUsage")}</button>
        </div>
      </div>

      <div className="card">
        <MusicControls lang={lang} music={props.music} updateMusic={props.updateMusic} showBody />
      </div>
    </section>
  );
}


function MusicControls(props: {
  lang: Lang;
  music: MusicPrefs;
  updateMusic: (m: MusicPrefs) => void;
  showBody?: boolean;
}) {
  const { lang, music, updateMusic } = props;
  return (
    <div>
      <div className="label">{t(lang, "music.title")}</div>
      {props.showBody && <p className="hint">{t(lang, "music.body")}</p>}
      <div className="btn-row" style={{ marginTop: 8 }}>
        <button
          className={music.enabled ? "btn amber" : "btn soft"}
          aria-pressed={music.enabled}
          onClick={() => updateMusic({ ...music, enabled: !music.enabled })}
        >
          {t(lang, music.enabled ? "music.mute" : "music.unmute")}
        </button>
      </div>
      <div className="field" style={{ marginTop: 12 }}>
        <label htmlFor="music-volume">{t(lang, "music.volume")}</label>
        <input
          id="music-volume" type="range" min={0} max={100}
          value={Math.round(music.volume * 100)}
          onChange={(e) => updateMusic({ ...music, volume: Number(e.target.value) / 100 })}
          style={{ width: "100%" }}
        />
      </div>
      <div className="label">{t(lang, "music.style")}</div>
      <div className="chip-row">
        {([["city", "music.style.city"], ["ambient", "music.style.ambient"]] as const).map(([v, label]) => (
          <button key={v} className="chip" aria-pressed={music.style === v}
            onClick={() => updateMusic({ ...music, style: v })}>
            {t(lang, label)}
          </button>
        ))}
      </div>
    </div>
  );
}
