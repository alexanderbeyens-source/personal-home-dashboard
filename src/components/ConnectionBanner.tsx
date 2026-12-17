import { useEffect, useState } from "react";
import { retryAll, useServerUnreachable } from "../connection";

/** One message for the whole page when Northstar's server does not answer, instead of an error in every card. */
export function ConnectionBanner() {
  const unreachable = useServerUnreachable();
  const [busy, setBusy] = useState(false);

  // "Bezig…" for a moment after a retry; the message disappears by itself once a card loads again.
  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setBusy(false), 4000);
    return () => window.clearTimeout(timer);
  }, [busy]);

  if (!unreachable) return null;
  return (
    <div className="connection-banner" role="status">
      <div className="connection-banner-text">
        <strong>Northstar is even niet bereikbaar</strong>
        <span>Je bent offline, of de server wordt gewekt (dat kan tot een minuut duren). We proberen het vanzelf opnieuw.</span>
      </div>
      <button type="button" className="button-secondary" disabled={busy} onClick={() => { setBusy(true); retryAll(); }}>
        {busy ? "Bezig…" : "Opnieuw proberen"}
      </button>
    </div>
  );
}
