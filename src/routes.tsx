import { Component, lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { PageProps } from "./components/AppShell";
import { AgendaPage } from "./pages/AgendaPage";
import { BooksPage } from "./pages/BooksPage";
import { Dashboard } from "./pages/Dashboard";
import { EconomyPage } from "./pages/EconomyPage";
import { HealthPage } from "./pages/HealthPage";
import { NewsletterPage } from "./pages/NewsletterPage";
import { NewsPage } from "./pages/NewsPage";
import { SportPage } from "./pages/SportPage";
import { TasksPage } from "./pages/TasksPage";
import { WeatherPage } from "./pages/WeatherPage";

/**
 * The large pages that the Overview does not use (Recepten, Bakken, FPL, Fitness: together about 230 KB of the
 * former 630 KB) load as their own file, so the first screen downloads and parses less. The other
 * pages are a few KB each and mostly reuse the Overview's cards, so they stay in the main file. The file for the page in the address bar starts loading at once (in parallel with the
 * session check); Recepten and Fitness are also fetched in the background on every visit, so the service
 * worker keeps them for opening the shopping list and Fitness without network (BR-REC-73).
 */
type Loader = () => Promise<ComponentType<PageProps>>;

function lazyPage(load: Loader) {
  let promise: Promise<{ default: ComponentType<PageProps> }> | null = null;
  // Once the file is in, the page renders directly: going through Suspense again would hold the
  // page back for React's ~300 ms fallback pause, even though nothing is left to wait for.
  let loaded: ComponentType<PageProps> | null = null;
  const preload = () => (promise ??= load().then((page) => {
    loaded = page;
    return { default: page };
  }));
  const Lazy = lazy(() => preload().catch((error: unknown) => {
    promise = null; // a later visit may try again
    throw error;
  }));
  return { Lazy, preload, loaded: () => loaded };
}

const PAGES = {
  baking: lazyPage(() => import("./pages/BakingPage").then((m) => m.BakingPage)),
  recipes: lazyPage(() => import("./pages/RecipesPage").then((m) => m.RecipesPage)),
  fpl: lazyPage(() => import("./pages/FplPage").then((m) => m.FplPage)),
  fitness: lazyPage(() => import("./pages/FitnessPage").then((m) => m.FitnessPage)),
};

const EAGER = {
  dashboard: Dashboard,
  newsletter: NewsletterPage,
  health: HealthPage,
  tasks: TasksPage,
  agenda: AgendaPage,
  news: NewsPage,
  sport: SportPage,
  economy: EconomyPage,
  weather: WeatherPage,
  books: BooksPage,
} satisfies Record<string, ComponentType<PageProps>>;

type PageKey = keyof typeof PAGES | keyof typeof EAGER;

export function pageKey(path: string): PageKey {
  if (path === "/nieuwsbrief" || path === "/briefing") return "newsletter";
  if (path === "/gezondheid") return "health";
  if (path === "/taken" || path.startsWith("/taken/")) return "tasks";
  if (path === "/agenda") return "agenda";
  if (path === "/news" || path === "/nieuws") return "news";
  if (path === "/sport" || path.startsWith("/sport/")) return "sport";
  if (path === "/economie") return "economy";
  if (path === "/weer") return "weather";
  if (path === "/boeken") return "books";
  if (path === "/bakken") return "baking";
  if (path === "/recepten" || path.startsWith("/recepten/")) return "recipes";
  if (path === "/fpl") return "fpl";
  if (path === "/fitness" || path.startsWith("/fitness/")) return "fitness";
  return "dashboard";
}

/** Starts downloading the page for this address, and Recepten and Fitness for offline use, without waiting. */
export function preloadPages(path: string) {
  const key = pageKey(path);
  const swallow = () => undefined; // a failure shows when the page renders, with a way to retry
  if (key in PAGES) PAGES[key as keyof typeof PAGES].preload().catch(swallow);
  const later = () => {
    PAGES.recipes.preload().catch(swallow);
    PAGES.fitness.preload().catch(swallow);
  };
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(later, { timeout: 5000 });
  else window.setTimeout(later, 2000);
}

/** Shows a loader only when the page file takes a noticeable time, so a quick load does not flash. */
function PageLoading() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 400);
    return () => window.clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return (
    <main className="auth-page">
      <div className="auth-card" role="status"><span className="loader" />Pagina laden…</div>
    </main>
  );
}

/** A page file that does not arrive (no network, or a new version replaced it) gets a way back. */
export class PageLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="auth-page">
        <div className="auth-card" role="alert">
          <h1>Pagina niet geladen</h1>
          <p className="auth-description">Deze pagina kon niet worden opgehaald. Misschien ben je offline, of is er net een nieuwe versie van Northstar.</p>
          <button type="button" className="button-primary" onClick={() => window.location.reload()}>Opnieuw laden</button>
        </div>
      </main>
    );
  }
}

type LazyEntry = ReturnType<typeof lazyPage>;

/** Picks once, when the page first appears, whether it can render at once: switching later would rebuild the page and lose what is open in it. */
function LazyRoute({ page, pageProps }: { page: LazyEntry; pageProps: PageProps }) {
  const [Loaded] = useState(page.loaded);
  if (Loaded) return <Loaded {...pageProps} />;
  return (
    <PageLoadBoundary>
      <Suspense fallback={<PageLoading />}>
        <page.Lazy {...pageProps} />
      </Suspense>
    </PageLoadBoundary>
  );
}

export function Page(props: PageProps & { path: string }) {
  const { path, ...pageProps } = props;
  const key = pageKey(path);
  if (key in EAGER) {
    const Eager = EAGER[key as keyof typeof EAGER];
    return <Eager {...pageProps} />;
  }
  return <LazyRoute key={key} page={PAGES[key as keyof typeof PAGES]} pageProps={pageProps} />;
}
