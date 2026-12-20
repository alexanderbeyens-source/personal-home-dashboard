import { useCallback, useEffect, useState } from "react";
import { readStored, writeStored } from "../recipes/useSyncedOps";

// The rest timer between two sets. It keeps the moment it ends (not a countdown), in
// localStorage, so it is still right after the screen was locked, the app was closed or the
// browser paused the page: the remaining time is always "end − now".

const STORAGE_KEY = "northstar:fitness-rust";
/** After this long past the end the finished timer disappears by itself. */
const DONE_SHOWN_MS = 2 * 60 * 1000;
/** A timer that ended while the page was asleep still beeps when you come back within this time. */
const LATE_SIGNAL_MS = 15 * 1000;

interface Stored {
  /** Epoch ms when the rest ends; null while paused. */
  endsAt: number | null;
  /** Seconds left while paused. */
  pausedLeft: number | null;
  total: number;
  signalled: boolean;
}

function load(): Stored | null {
  const value = readStored<Stored | null>(STORAGE_KEY, null);
  if (!value || typeof value.total !== "number") return null;
  if (value.endsAt !== null && typeof value.endsAt !== "number") return null;
  if (value.endsAt !== null && Date.now() - value.endsAt > DONE_SHOWN_MS) return null;
  return value;
}

// ---------- Signal ----------

type AudioContextClass = typeof AudioContext;
let audio: AudioContext | null = null;

/**
 * iOS only allows sound that was unlocked by a tap. This runs on the tap that saves a set, so the
 * beep at the end of the rest may play (as long as the page is open and the phone not on silent).
 */
export function primeAudio() {
  try {
    const Context = (window.AudioContext ?? (window as Window & { webkitAudioContext?: AudioContextClass }).webkitAudioContext) as AudioContextClass | undefined;
    if (!Context) return;
    audio ??= new Context();
    if (audio.state === "suspended") void audio.resume();
    // A silent moment makes iOS treat the context as started by the user.
    const buffer = audio.createBuffer(1, 1, 22050);
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.destination);
    source.start(0);
  } catch {
    // No sound possible: the screen still shows that the rest is over.
  }
}

function beep() {
  try {
    if (!audio) return;
    if (audio.state === "suspended") void audio.resume();
    const start = audio.currentTime + 0.05;
    [0, 0.25, 0.5].forEach((offset, index) => {
      const oscillator = audio!.createOscillator();
      const gain = audio!.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = index === 2 ? 1320 : 880;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.4, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.18);
      oscillator.connect(gain).connect(audio!.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.2);
    });
  } catch {
    // Ignored, see primeAudio.
  }
}

function signal() {
  // Vibration works on Android; iPhones ignore it (Safari has no vibration for web pages).
  try {
    navigator.vibrate?.([250, 120, 250, 120, 400]);
  } catch {
    // Ignored.
  }
  beep();
}

// ---------- Hook ----------

export interface RestTimer {
  /** Seconds left (0 when done); null without a timer. */
  left: number | null;
  total: number;
  paused: boolean;
  done: boolean;
  start: (seconds: number) => void;
  pause: () => void;
  resume: () => void;
  add: (seconds: number) => void;
  skip: () => void;
}

export function useRestTimer(): RestTimer {
  const [state, setState] = useState<Stored | null>(load);
  const [now, setNow] = useState(() => Date.now());

  const save = useCallback((next: Stored | null) => {
    writeStored(STORAGE_KEY, next);
    setState(next);
    setNow(Date.now());
  }, []);

  const running = state !== null && state.endsAt !== null;
  // Tick while running (also a little after the end, to show "Rust voorbij" and hide it later).
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const interval = window.setInterval(tick, 250);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [running]);

  // The signal, once: at the end, or when you come back shortly after it.
  useEffect(() => {
    if (!state || state.endsAt === null || state.signalled || now < state.endsAt) return;
    if (document.visibilityState === "visible" && now - state.endsAt <= LATE_SIGNAL_MS) signal();
    save({ ...state, signalled: true });
  }, [now, state, save]);

  // A finished timer goes away by itself after a while.
  useEffect(() => {
    if (state?.endsAt != null && now - state.endsAt > DONE_SHOWN_MS) save(null);
  }, [now, state, save]);

  const left = !state ? null : state.endsAt === null ? state.pausedLeft ?? 0 : Math.max(0, (state.endsAt - now) / 1000);

  return {
    left,
    total: state?.total ?? 0,
    paused: Boolean(state && state.endsAt === null),
    done: Boolean(state && state.endsAt !== null && now >= state.endsAt),
    start: useCallback((seconds: number) => {
      primeAudio();
      save({ endsAt: Date.now() + seconds * 1000, pausedLeft: null, total: seconds, signalled: false });
    }, [save]),
    pause: useCallback(() => {
      setState((current) => {
        if (!current || current.endsAt === null) return current;
        const next = { ...current, endsAt: null, pausedLeft: Math.max(0, (current.endsAt - Date.now()) / 1000) };
        writeStored(STORAGE_KEY, next);
        return next;
      });
    }, []),
    resume: useCallback(() => {
      primeAudio();
      setState((current) => {
        if (!current || current.endsAt !== null) return current;
        const next = { ...current, endsAt: Date.now() + (current.pausedLeft ?? 0) * 1000, pausedLeft: null, signalled: false };
        writeStored(STORAGE_KEY, next);
        return next;
      });
      setNow(Date.now());
    }, []),
    add: useCallback((seconds: number) => {
      primeAudio();
      setState((current) => {
        if (!current) return current;
        let next: Stored;
        if (current.endsAt === null) next = { ...current, pausedLeft: (current.pausedLeft ?? 0) + seconds, total: current.total + seconds };
        // After the end, +30 s starts a fresh 30 s from now.
        else if (current.endsAt <= Date.now()) next = { endsAt: Date.now() + seconds * 1000, pausedLeft: null, total: seconds, signalled: false };
        else next = { ...current, endsAt: current.endsAt + seconds * 1000, total: current.total + seconds };
        writeStored(STORAGE_KEY, next);
        return next;
      });
      setNow(Date.now());
    }, []),
    skip: useCallback(() => save(null), [save]),
  };
}
