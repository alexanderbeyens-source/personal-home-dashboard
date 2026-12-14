import { useEffect, useState } from "react";

export type WakeLockStatus = "aan" | "niet-ondersteund" | "geweigerd" | "uit";

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
}

interface WakeLockLike {
  request: (type: "screen") => Promise<WakeLockSentinelLike>;
}

/**
 * Keeps the screen on while active (Screen Wake Lock API, Safari 16.4+). The browser releases
 * the lock when the page goes to the background, so it is requested again when you come back.
 */
export function useWakeLock(active: boolean): WakeLockStatus {
  const [status, setStatus] = useState<WakeLockStatus>("uit");

  useEffect(() => {
    if (!active) return undefined;
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
    if (!wakeLock) {
      setStatus("niet-ondersteund");
      return undefined;
    }
    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;

    async function request() {
      if (cancelled || document.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
      try {
        sentinel = await wakeLock!.request("screen");
        if (cancelled) {
          void sentinel.release();
          return;
        }
        setStatus("aan");
        sentinel.addEventListener("release", () => {
          if (!cancelled) setStatus("uit");
        });
      } catch {
        if (!cancelled) setStatus("geweigerd");
      }
    }

    const onVisibility = () => void request();
    void request();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (sentinel && !sentinel.released) void sentinel.release();
      setStatus("uit");
    };
  }, [active]);

  return status;
}
