"use client";
import * as React from "react";

/**
 * Short alert tones made with WebAudio (no audio files). Browsers only allow sound after the
 * person has clicked or tapped the page once, so audio is unlocked on the first interaction.
 */
export type Tone = "new" | "preparing" | "ready" | "alert";

const TONES: Record<Tone, { notes: number[]; type: OscillatorType; gap: number; len: number; vol: number }> = {
  new: { notes: [880, 1175, 1568, 1175, 1568], type: "square", gap: 0.14, len: 0.16, vol: 0.18 }, // bright, repeated: needs attention
  preparing: { notes: [523, 659], type: "sine", gap: 0.18, len: 0.28, vol: 0.28 }, // soft two-step
  ready: { notes: [784, 988, 1319, 1568], type: "triangle", gap: 0.15, len: 0.34, vol: 0.32 }, // rising bell
  alert: { notes: [660, 520], type: "sine", gap: 0.16, len: 0.3, vol: 0.25 },
};

let ctx: AudioContext | null = null;

function getCtx() {
  if (typeof window === "undefined") return null;
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  } catch {
    return null;
  }
  return ctx;
}

export function unlockAudio() {
  const c = getCtx();
  if (c && c.state === "suspended") void c.resume().catch(() => {});
}

export const audioReady = () => getCtx()?.state === "running";

export function chime(kind: Tone = "new") {
  const c = getCtx();
  if (!c) return;
  if (c.state === "suspended") void c.resume().catch(() => {});
  const t0 = c.currentTime + 0.02;
  const spec = TONES[kind];
  spec.notes.forEach((f, i) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = spec.type;
    o.frequency.value = f;
    const t = t0 + i * spec.gap;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(spec.vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + spec.len);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + spec.len + 0.02);
  });
}

/**
 * Sound setting for a staff screen. ON by default and remembered per device.
 * `blocked` is true while the browser still waits for the first tap before it allows sound.
 */
export function useAlertSound(scope: "kitchen" | "cashier") {
  const key = `brewqr-sound-${scope}`;
  const [on, setOn] = React.useState(true);
  const [blocked, setBlocked] = React.useState(false);
  const onRef = React.useRef(on);
  onRef.current = on;

  React.useEffect(() => {
    try {
      if (localStorage.getItem(key) === "off") setOn(false);
    } catch {}
    const check = () => setBlocked(!audioReady());
    const unlock = () => {
      unlockAudio();
      setTimeout(check, 50);
    };
    check();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    const t = setInterval(check, 3000);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      clearInterval(t);
    };
  }, [key]);

  const toggle = React.useCallback(() => {
    unlockAudio();
    const next = !onRef.current;
    onRef.current = next;
    setOn(next);
    try {
      localStorage.setItem(key, next ? "on" : "off");
    } catch {}
    if (next) chime("new");
  }, [key]);

  const play = React.useCallback((tone: Tone) => {
    if (onRef.current) chime(tone);
  }, []);

  return { on, blocked, toggle, play };
}
