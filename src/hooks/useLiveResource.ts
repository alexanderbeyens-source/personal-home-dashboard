import { useCallback, useEffect, useRef, useState } from "react";
import { RETRY_ALL_EVENT, UNREACHABLE_MESSAGE, reportServerReachable } from "../connection";
import type { LiveResource } from "../types";

class ResourceError extends Error {
  notConfigured: boolean;
  unreachable: boolean;

  constructor(message: string, notConfigured: boolean, unreachable = false) {
    super(message);
    this.notConfigured = notConfigured;
    this.unreachable = unreachable;
  }
}

/** Reads the JSON answer. No JSON with an error status means a proxy page: Northstar itself did not answer. */
async function readPayload(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    if (response.status >= 500) throw new ResourceError(UNREACHABLE_MESSAGE, false, true);
    throw new ResourceError("Onverwacht antwoord van de server.", false);
  }
}

export function useLiveResource<T>(
  url: string,
  refreshInterval = 5 * 60 * 1000,
  refreshUrl = url,
): LiveResource<T> {
  const [resource, setResource] = useState<Omit<LiveResource<T>, "refresh">>({
    data: null,
    loading: true,
    refreshing: false,
    error: null,
    notConfigured: false,
    updatedAt: null,
  });
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const refresh = useCallback(() => refreshRef.current(), []);

  useEffect(() => {
    let active = true;
    let inFlight: Promise<void> | null = null;
    let controller: AbortController | null = null;

    setResource({
      data: null,
      loading: true,
      refreshing: false,
      error: null,
      notConfigured: false,
      unreachable: false,
      updatedAt: null,
    });

    const load = async (requestUrl = url) => {
      if (inFlight) return inFlight;

      controller = new AbortController();
      const requestController = controller;
      setResource((current) => ({
        ...current,
        loading: current.data === null,
        refreshing: current.data !== null,
        error: null,
        notConfigured: false,
        unreachable: false,
      }));

      const request = (async () => {
        try {
          let response: Response;
          try {
            response = await fetch(requestUrl, { signal: requestController.signal });
          } catch (error) {
            if (requestController.signal.aborted) throw error;
            // The request never reached the server: offline, or a server that is restarting.
            throw new ResourceError(UNREACHABLE_MESSAGE, false, true);
          }
          const payload = await readPayload(response);
          if (active) reportServerReachable(true);
          if (!response.ok) {
            if (response.status === 401 && active) {
              window.dispatchEvent(new Event("northstar:session-expired"));
            }
            const message =
              typeof payload === "object" &&
              payload !== null &&
              "error" in payload &&
              typeof payload.error === "string"
                ? payload.error
                : `De server gaf fout ${response.status}.`;
            const notConfigured =
              typeof payload === "object" &&
              payload !== null &&
              "code" in payload &&
              payload.code === "not_configured";
            throw new ResourceError(message, notConfigured);
          }
          if (active) {
            setResource({
              data: payload as T,
              loading: false,
              refreshing: false,
              error: null,
              notConfigured: false,
              unreachable: false,
              updatedAt: new Date(),
            });
          }
        } catch (error) {
          if (active && !requestController.signal.aborted) {
            const unreachable = error instanceof ResourceError && error.unreachable;
            if (unreachable) reportServerReachable(false);
            setResource((current) => ({
              ...current,
              loading: false,
              refreshing: false,
              error: error instanceof ResourceError ? error.message : "Laden mislukt.",
              notConfigured: error instanceof ResourceError && error.notConfigured,
              unreachable,
            }));
          }
        }
      })();
      inFlight = request;

      try {
        await request;
      } finally {
        if (inFlight === request) {
          inFlight = null;
          controller = null;
        }
      }
    };

    refreshRef.current = () => load(refreshUrl);
    const retry = () => void load(url);
    void load(url);
    const timer = window.setInterval(retry, refreshInterval);
    window.addEventListener(RETRY_ALL_EVENT, retry);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener(RETRY_ALL_EVENT, retry);
      controller?.abort();
      if (refreshRef.current === load) refreshRef.current = async () => {};
    };
  }, [url, refreshInterval]);

  return { ...resource, refresh };
}
