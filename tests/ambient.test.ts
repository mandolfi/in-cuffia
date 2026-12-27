import { describe, expect, it, vi } from "vitest";
import {
  AmbientMusic, DEFAULT_MUSIC, loadMusicPrefs, saveMusicPrefs,
} from "@/lib/ambient";
import { memoryStore } from "@/lib/ai";

class FakeParam {
  value = 0;
  ramps: number[] = [];
  cancelScheduledValues() { /* noop */ }
  setValueAtTime(v: number) { this.value = v; }
  linearRampToValueAtTime(v: number) { this.ramps.push(v); this.value = v; }
}
class FakeNode {
  connect() { /* noop */ }
}
class FakeOsc extends FakeNode {
  type = "sine";
  frequency = new FakeParam();
  onended: (() => void) | null = null;
  started = false;
  stopped = false;
  start() { this.started = true; }
  stop() { this.stopped = true; this.onended?.(); }
}
class FakeGain extends FakeNode { gain = new FakeParam(); }
class FakeFilter extends FakeNode { type = "lowpass"; frequency = new FakeParam(); }

function fakeContext() {
  const gains: FakeGain[] = [];
  const oscs: FakeOsc[] = [];
  const ctx = {
    currentTime: 0,
    destination: new FakeNode(),
    resume: vi.fn(async () => undefined),
    suspend: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    createGain: () => { const g = new FakeGain(); gains.push(g); return g; },
    createOscillator: () => { const o = new FakeOsc(); oscs.push(o); return o; },
    createBiquadFilter: () => new FakeFilter(),
  };
  return { ctx: ctx as unknown as AudioContext, gains, oscs, raw: ctx };
}

describe("AmbientMusic", () => {
  it("parte quieta, ducking sotto la voce, risale dopo, stop ferma tutto", () => {
    vi.useFakeTimers();
    const { ctx, gains, oscs, raw } = fakeContext();
    const music = new AmbientMusic(() => ctx);
    music.start("monaco", { ...DEFAULT_MUSIC, volume: 0.5 });
    expect(music.running).toBe(true);
    const master = gains[0];
    const startGain = master.gain.ramps.at(-1)!;
    expect(startGain).toBeGreaterThan(0);
    expect(startGain).toBeLessThanOrEqual(0.06); // sempre quieta
    expect(oscs.length).toBeGreaterThan(0);

    music.duck();
    const duckGain = master.gain.ramps.at(-1)!;
    expect(duckGain).toBeLessThan(startGain / 3);

    music.unduck();
    expect(master.gain.ramps.at(-1)).toBeCloseTo(startGain, 5);

    music.stop();
    expect(music.running).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(raw.close).toHaveBeenCalled();
    const countAfterStop = oscs.length;
    vi.advanceTimersByTime(5000);
    expect(oscs.length).toBe(countAfterStop); // niente timer zombie
    vi.useRealTimers();
  });

  it("mute/disabled non parte e azzera il gain", () => {
    const { ctx, gains } = fakeContext();
    const music = new AmbientMusic(() => ctx);
    music.start("berlino", { ...DEFAULT_MUSIC, enabled: false });
    expect(music.running).toBe(false);
    music.start("berlino", DEFAULT_MUSIC);
    expect(music.running).toBe(true);
    music.setPrefs({ ...DEFAULT_MUSIC, enabled: false });
    expect(gains[0].gain.ramps.at(-1)).toBe(0);
    music.stop();
  });

  it("preferenza mute/volume persiste sul dispositivo", () => {
    const store = memoryStore();
    saveMusicPrefs(store, { enabled: false, volume: 0.2, style: "ambient" });
    expect(loadMusicPrefs(store)).toEqual({ enabled: false, volume: 0.2, style: "ambient" });
    expect(loadMusicPrefs(memoryStore()).enabled).toBe(true); // default ON basso
    expect(DEFAULT_MUSIC.volume).toBeLessThanOrEqual(0.4);
  });
});
