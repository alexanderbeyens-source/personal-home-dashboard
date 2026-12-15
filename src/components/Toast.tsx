// A short message at the bottom ("Recept bewaard"), optionally with "Ongedaan maken" (UX report
// UC17, UC22). One at a time: a new message finishes the previous one. A toast with `onExpire`
// does its work only when it disappears, so "Ongedaan maken" can still stop it.

import { useEffect, useSyncExternalStore } from "react";

export interface ToastOptions {
  message: string;
  /** Shows "Ongedaan maken"; called instead of onExpire when tapped. */
  onUndo?: () => void;
  /** Runs when the toast goes away without undo (also when another toast replaces it). */
  onExpire?: () => void;
  /** Default 5 s with undo, 3 s without. */
  duration?: number;
}

type Current = ToastOptions & { id: number };

let current: Current | null = null;
let counter = 0;
let timer: number | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function finish(undo: boolean) {
  const toast = current;
  if (!toast) return;
  window.clearTimeout(timer);
  current = null;
  emit();
  if (undo) toast.onUndo?.();
  else toast.onExpire?.();
}

export function showToast(options: ToastOptions) {
  finish(false);
  const toast = { ...options, id: ++counter };
  current = toast;
  emit();
  timer = window.setTimeout(() => {
    if (current?.id === toast.id) finish(false);
  }, options.duration ?? (options.onUndo ? 5000 : 3000));
}

/** Finishes a waiting toast now (its work is done), e.g. before the page goes away. */
export function flushToast() {
  finish(false);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function ToastHost() {
  const toast = useSyncExternalStore(subscribe, () => current, () => null);
  useEffect(() => {
    // Leaving the page (or the app) does what the toast said, as if it had run out.
    const onHide = () => {
      if (document.visibilityState === "hidden") flushToast();
    };
    window.addEventListener("pagehide", flushToast);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flushToast);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);
  return (
    <div className="toast-region" role="status" aria-live="polite">
      {toast && (
        <div className="toast" key={toast.id}>
          <span>{toast.message}</span>
          {toast.onUndo && <button type="button" className="toast-undo" onClick={() => finish(true)}>Ongedaan maken</button>}
        </div>
      )}
    </div>
  );
}
