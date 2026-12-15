import { useEffect, useRef, useState } from "react";
import { formatTime } from "../format";
import type { SyncedState } from "./useSyncedOps";

type Props = { state: Pick<SyncedState<unknown, unknown>, "error" | "pendingCount" | "retry" | "fromDevice" | "updatedAt" | "connection"> };

const SAVED_SHOWN_MS = 3000;

const changes = (count: number) => `${count} ${count === 1 ? "wijziging wacht" : "wijzigingen wachten"}`;

/**
 * One line that says where your changes are (BR-REC-66, BR-REC-73): offline and waiting on this
 * device, waiting for the server to wake up, being saved, or all saved (briefly).
 */
export function SyncStatus({ state }: Props) {
  const { connection, pendingCount, error, retry, fromDevice, updatedAt } = state;
  const [justSaved, setJustSaved] = useState(false);
  const hadPending = useRef(pendingCount > 0);

  useEffect(() => {
    if (pendingCount > 0) {
      hadPending.current = true;
      setJustSaved(false);
      return;
    }
    if (!hadPending.current || error) return;
    hadPending.current = false;
    setJustSaved(true);
    const timer = window.setTimeout(() => setJustSaved(false), SAVED_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [pendingCount, error]);

  if (connection === "offline") {
    return (
      <p className="plan-status is-waiting" role="status">
        Offline · {changes(pendingCount)} op dit toestel. Ze worden bewaard zodra je weer verbinding hebt.
      </p>
    );
  }
  if (connection === "waiting") {
    return (
      <p className="plan-status is-waiting" role="status">
        Server wordt gewekt… · {changes(pendingCount)} op dit toestel.{" "}
        <button type="button" className="button-ghost" onClick={retry}>Opnieuw proberen</button>
      </p>
    );
  }
  if (connection === "saving") return <p className="plan-status" role="status">Bewaren…</p>;
  // A change the server refused stays visible until the next one.
  if (error) return <p className="book-error" role="alert">{error}</p>;
  if (justSaved) return <p className="plan-status is-saved" role="status">Alles bewaard ✓</p>;
  if (fromDevice) return <p className="plan-status" role="status">Bewaard op dit toestel{updatedAt ? ` · bijgewerkt om ${formatTime(updatedAt)}` : ""}. Server wordt gewekt…</p>;
  return null;
}
