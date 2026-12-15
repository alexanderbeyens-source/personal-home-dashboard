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

type AccessState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "unauthenticated"; csrfToken: string }
  | { status: "authenticated"; csrfToken: string; user: AuthUser };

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

  useEffect(() => {
    let active = true;
    const loadAccess = async () => {
      try {
        const [sessionResponse, csrfResponse] = await Promise.all([
          fetch("/api/auth/session", { cache: "no-store" }),
          fetch("/api/auth/csrf", { cache: "no-store" }),
        ]);
        if (!sessionResponse.ok || !csrfResponse.ok) {
          throw new Error("Aanmelden is niet beschikbaar. Controleer de authenticatie-instellingen van de server.");
        }
        const [session, csrf] = await Promise.all([
          sessionResponse.json() as Promise<{ user?: AuthUser } | null>,
          csrfResponse.json() as Promise<{ csrfToken?: string }>,
        ]);
        if (!csrf.csrfToken) throw new Error("Kon geen beveiligde aanmeldsessie starten.");
        if (!active) return;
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
        if (active) {
          setAccess({
            status: "error",
            message: error instanceof Error ? error.message : "Kon de aanmelding niet controleren.",
          });
        }
      }
    };

    void loadAccess();
    const onExpired = () => {
      setAccess((current) =>
        current.status === "authenticated"
          ? { status: "unauthenticated", csrfToken: current.csrfToken }
          : current,
      );
    };
    window.addEventListener("northstar:session-expired", onExpired);
    return () => {
      active = false;
      window.removeEventListener("northstar:session-expired", onExpired);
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
      ? <p className="offline-banner" role="status">Je bent afgemeld. Je wijzigingen blijven op dit toestel tot je <a href="/api/auth/signin">opnieuw aanmeldt</a>.</p>
      : access.status === "error"
        ? <p className="offline-banner" role="status">Geen verbinding met de server: je ziet de lijst die op dit toestel staat.</p>
        : null;
    return <>{banner}<Page user={offline} csrfToken="" signOutError={signOutError} onSignOut={signOut} /></>;
  }

  if (access.status === "loading") {
    return <main className="auth-page"><div className="auth-card"><span className="loader" />Aanmelding controleren…</div></main>;
  }

  if (access.status === "error") {
    return (
      <AuthCard title="Aanmelden niet beschikbaar">
        <p className="auth-description">{access.message}</p>
      </AuthCard>
    );
  }

  if (access.status === "unauthenticated") {
    return (
      <AuthCard title="Privédashboard">
        <p className="auth-description">Meld je aan met GitHub of Google.</p>
        <a className="button-primary" href="/api/auth/signin">Aanmelden <Icon name="arrow" size={16} /></a>
        <p className="auth-note">Alleen de ingestelde accounts hebben toegang.</p>
      </AuthCard>
    );
  }

  return <>{null}<Page user={access.user} csrfToken={access.csrfToken} signOutError={signOutError} onSignOut={signOut} /></>;
}

export default App;
