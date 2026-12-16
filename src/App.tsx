import { useEffect, useState } from "react";
import { Brand, currentPath, isRecipesOnly, isRecipesPath, type AuthUser, type PageProps } from "./components/AppShell";
import { Icon } from "./components/Icon";
import { AgendaPage } from "./pages/AgendaPage";
import { BooksPage } from "./pages/BooksPage";
import { BakingPage } from "./pages/BakingPage";
import { RecipesPage } from "./pages/RecipesPage";
import { FplPage } from "./pages/FplPage";
import { NewsletterPage } from "./pages/NewsletterPage";
import { HealthPage } from "./pages/HealthPage";
import { TasksPage } from "./pages/TasksPage";
import { Dashboard } from "./pages/Dashboard";
import { EconomyPage } from "./pages/EconomyPage";
import { NewsPage } from "./pages/NewsPage";
import { SportPage } from "./pages/SportPage";
import { WeatherPage } from "./pages/WeatherPage";
import { DEVICE_KEYS, OFFLINE_USER_KEY, offlineStart, rememberOfflineUser } from "./offline";
import { signInHref, wasSignedIn } from "./signin";

type AccessState =
  | { status: "loading" }
  | { status: "error"; message: string; transient: boolean }
  | { status: "unauthenticated"; csrfToken: string }
  | { status: "authenticated"; csrfToken: string; user: AuthUser };

/** Waits between attempts while the server wakes up or the network is away: 2, 5, 10, then every 30 s. */
const RETRY_DELAYS_MS = [2000, 5000, 10000, 30000];
/** After this long, "checking" explains that a sleeping server takes a while. */
const SLOW_MS = 3000;

class AccessError extends Error {
  constructor(message: string, readonly transient: boolean) {
    super(message);
  }
}

/** A configuration problem stays until the owner fixes it; anything else (waking up, no network) passes. */
async function accessFailure(response: Response) {
  let message = "";
  try {
    message = ((await response.clone().json()) as { error?: unknown })?.error as string ?? "";
  } catch {
    // Not JSON: a proxy or a server that is still starting.
  }
  const config = response.status === 503 && typeof message === "string" && message.includes("niet geconfigureerd");
  if (config || (response.status < 500 && response.status !== 429)) {
    return new AccessError("Aanmelden is niet beschikbaar. Controleer de authenticatie-instellingen van de server.", false);
  }
  return new AccessError("De server start nog op of antwoordt even niet.", true);
}

function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <Brand />
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}

function Page(props: PageProps) {
  const path = currentPath();
  if (path === "/nieuwsbrief" || path === "/briefing") return <NewsletterPage {...props} />;
  if (path === "/gezondheid") return <HealthPage {...props} />;
  if (path === "/taken") return <TasksPage {...props} />;
  if (path === "/agenda") return <AgendaPage {...props} />;
  if (path === "/news" || path === "/nieuws") return <NewsPage {...props} />;
  if (path === "/sport" || path.startsWith("/sport/")) return <SportPage {...props} />;
  if (path === "/economie") return <EconomyPage {...props} />;
  if (path === "/weer") return <WeatherPage {...props} />;
  if (path === "/boeken") return <BooksPage {...props} />;
  if (path === "/bakken") return <BakingPage {...props} />;
  if (path === "/recepten" || path.startsWith("/recepten/")) return <RecipesPage {...props} />;
  if (path === "/fpl") return <FplPage {...props} />;
  return <Dashboard {...props} />;
}

function App() {
  const [access, setAccess] = useState<AccessState>({ status: "loading" });
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let active = true;
    let running = false;
    let attempt = 0;
    let answered = false;
    let timer: number | undefined;

    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void loadAccess(), RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
      attempt += 1;
    };

    const loadAccess = async () => {
      if (running) return;
      running = true;
      window.clearTimeout(timer);
      try {
        const [sessionResponse, csrfResponse] = await Promise.all([
          fetch("/api/auth/session", { cache: "no-store" }),
          fetch("/api/auth/csrf", { cache: "no-store" }),
        ]).catch(() => {
          throw new AccessError("Geen verbinding met de server.", true);
        });
        if (!sessionResponse.ok) throw await accessFailure(sessionResponse);
        if (!csrfResponse.ok) throw await accessFailure(csrfResponse);
        const [session, csrf] = await Promise.all([
          sessionResponse.json() as Promise<{ user?: AuthUser } | null>,
          csrfResponse.json() as Promise<{ csrfToken?: string }>,
        ]).catch(() => {
          throw new AccessError("De server start nog op of antwoordt even niet.", true);
        });
        if (!csrf.csrfToken) throw new AccessError("Kon geen beveiligde aanmeldsessie starten.", true);
        if (!active) return;
        attempt = 0;
        answered = true;
        if (session?.user?.id) {
          // The second user only has Recepten: any other address opens Recepten (the server refuses
          // the other routes anyway).
          if (isRecipesOnly(session.user) && !isRecipesPath(currentPath())) window.history.replaceState(null, "", "/recepten");
          rememberOfflineUser(session.user);
          setAccess({ status: "authenticated", csrfToken: csrf.csrfToken, user: session.user });
        } else {
          setAccess({ status: "unauthenticated", csrfToken: csrf.csrfToken });
        }
      } catch (error) {
        if (!active) return;
        const transient = error instanceof AccessError ? error.transient : true;
        setAccess({
          status: "error",
          message: error instanceof Error ? error.message : "Kon de aanmelding niet controleren.",
          transient,
        });
        // A sleeping server or a lost network comes back by itself: try again (BR-REC-73).
        if (transient) schedule();
      } finally {
        running = false;
      }
    };

    // Try again at once when the network returns, the app comes back to the front, or a page asks.
    const retryNow = () => {
      if (answered) return;
      attempt = 0;
      void loadAccess();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") retryNow();
    };

    const slowTimer = window.setTimeout(() => setSlow(true), SLOW_MS);
    void loadAccess();
    const onExpired = () => {
      setAccess((current) =>
        current.status === "authenticated"
          ? { status: "unauthenticated", csrfToken: current.csrfToken }
          : current,
      );
    };
    window.addEventListener("northstar:session-expired", onExpired);
    window.addEventListener("northstar:session-retry", retryNow);
    window.addEventListener("online", retryNow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.clearTimeout(slowTimer);
      window.removeEventListener("northstar:session-expired", onExpired);
      window.removeEventListener("northstar:session-retry", retryNow);
      window.removeEventListener("online", retryNow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  async function signOut(csrfToken: string) {
    setSignOutError(null);
    try {
      const response = await fetch("/api/auth/signout", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ csrfToken, callbackUrl: window.location.origin }),
      });
      if (!response.ok) throw new Error("Afmelden mislukt. Probeer het opnieuw.");
      // Signing out also removes the list, the week and unsaved changes from this device.
      for (const key of [...DEVICE_KEYS, OFFLINE_USER_KEY]) {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // Storage blocked: nothing was kept either.
        }
      }
      window.location.assign("/");
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : "Afmelden mislukt.");
    }
  }

  // The shopping list opens from this device while the server wakes up, without network, or after
  // the session expired: it was already on this phone, and changes wait for a confirmed session
  // (BR-REC-73). The server protects everything else as before.
  const offline = access.status === "authenticated" ? null : offlineStart(currentPath());
  if (offline) {
    const banner = access.status === "unauthenticated"
      ? <p className="offline-banner" role="status">Je bent afgemeld. Je wijzigingen blijven op dit toestel tot je <a href={signInHref(currentPath(), window.location.search)}>opnieuw aanmeldt</a>.</p>
      : access.status === "error"
        ? <p className="offline-banner" role="status">Geen verbinding met de server: je ziet wat op dit toestel staat. Je wijzigingen worden bewaard zodra de server weer antwoordt.</p>
        : null;
    return <>{banner}<Page user={offline} csrfToken="" signOutError={signOutError} onSignOut={signOut} /></>;
  }

  if (access.status === "loading") {
    return (
      <main className="auth-page">
        <div className="auth-card" role="status">
          <span className="loader" />
          Aanmelding controleren…
          {slow ? <p className="auth-note">De server wordt gewekt; dit kan tot een minuut duren.</p> : null}
        </div>
      </main>
    );
  }

  if (access.status === "error") {
    if (access.transient) {
      return (
        <AuthCard title="Even geduld">
          <p className="auth-description" role="status">De server start nog op of je bent offline. Dit kan tot een minuut duren; we proberen het vanzelf opnieuw.</p>
          <button type="button" className="button-primary" onClick={() => window.dispatchEvent(new Event("northstar:session-retry"))}>Opnieuw proberen</button>
        </AuthCard>
      );
    }
    return (
      <AuthCard title="Aanmelden niet beschikbaar">
        <p className="auth-description">{access.message}</p>
      </AuthCard>
    );
  }

  if (access.status === "unauthenticated") {
    // Signed in on this device before: the session ran out (8 hours, or 30 days for Recepten).
    const expired = wasSignedIn();
    const elsewhere = currentPath() !== "/";
    return (
      <AuthCard title={expired ? "Sessie verlopen" : "Privédashboard"}>
        <p className="auth-description">
          {expired
            ? `Je sessie is verlopen. Meld je opnieuw aan${elsewhere ? "; je komt terug op deze pagina" : ""}.`
            : "Meld je aan met GitHub of Google."}
        </p>
        <a className="button-primary" href={signInHref(currentPath(), window.location.search)}>Aanmelden <Icon name="arrow" size={16} /></a>
        <p className="auth-note">Alleen de ingestelde accounts hebben toegang.</p>
      </AuthCard>
    );
  }

  return <>{null}<Page user={access.user} csrfToken={access.csrfToken} signOutError={signOutError} onSignOut={signOut} /></>;
}

export default App;
