import { ToastHost } from "./Toast";
import { ConnectionBanner } from "./ConnectionBanner";
import { takeFocus } from "../navigation";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { SnuggleSquad } from "./SnuggleSquad";
import { ThemePicker } from "./ThemePicker";

export interface AuthUser {
  id: string;
  name?: string | null;
  /** "recepten": the second user, who only gets the tab Recepten (§17). Missing means the owner. */
  rol?: "eigenaar" | "recepten";
}

export const isRecipesOnly = (user: AuthUser | null | undefined) => user?.rol === "recepten";

/** Where the second user may be; any other page sends her to Recepten. */
export const isRecipesPath = (path: string) => path === "/recepten" || path.startsWith("/recepten/");

export interface PageProps {
  user: AuthUser;
  csrfToken: string;
  signOutError: string | null;
  onSignOut: (csrfToken: string) => void;
  /** The page opened from this device's copy before the session was confirmed (App.tsx shows its own message then). */
  deviceCopy?: boolean;
}

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
}

// Grouped by how the dashboard is used: what matters today, what you follow, personal logs.
const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Vandaag",
    items: [
      { href: "/", label: "Overzicht", icon: "grid" },
      { href: "/nieuwsbrief", label: "Nieuwsbrief", icon: "news" },
      { href: "/agenda", label: "Agenda", icon: "calendar" },
      { href: "/taken", label: "Taken", icon: "check" },
    ],
  },
  {
    title: "Volgen",
    items: [
      { href: "/news", label: "Nieuws", icon: "globe" },
      { href: "/sport", label: "Sport", icon: "ball" },
      { href: "/fpl", label: "FPL", icon: "trophy" },
      { href: "/economie", label: "Economie", icon: "chart" },
      { href: "/weer", label: "Weer", icon: "partly" },
    ],
  },
  {
    title: "Persoonlijk",
    items: [
      { href: "/gezondheid", label: "Gezondheid", icon: "heart" },
      { href: "/fitness", label: "Fitness", icon: "dumbbell" },
      { href: "/boeken", label: "Boeken", icon: "book" },
      { href: "/recepten", label: "Recepten", icon: "pot" },
      { href: "/bakken", label: "Bakken", icon: "bread" },
    ],
  },
];

// Thumb-reach shortcuts on phones: what you open on the go (tasks, the shopping list in Recepten,
// the gym, sport). Nieuwsbrief and Agenda are already on the Overview; everything else sits behind "Meer".
const TAB_ITEMS: NavItem[] = [
  { href: "/", label: "Overzicht", icon: "grid" },
  { href: "/taken", label: "Taken", icon: "check" },
  { href: "/recepten", label: "Recepten", icon: "pot" },
  { href: "/fitness", label: "Fitness", icon: "dumbbell" },
  { href: "/sport", label: "Sport", icon: "ball" },
];

// The second user only sees Recepten, with its three parts as tabs on the phone.
const RECIPES_NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  { title: "Recepten", items: [{ href: "/recepten", label: "Recepten", icon: "pot" }] },
];
const RECIPES_TAB_ITEMS: NavItem[] = [
  { href: "/recepten", label: "Recepten", icon: "pot" },
  { href: "/recepten/week", label: "Week", icon: "calendar" },
  { href: "/recepten/boodschappen", label: "Boodschappen", icon: "check" },
];
const RECIPES_SUBPAGES = ["/recepten/week", "/recepten/boodschappen"];

function isRecipesTabActive(href: string, path: string) {
  if (href !== "/recepten") return path === href || path.startsWith(`${href}/`);
  return isRecipesPath(path) && !RECIPES_SUBPAGES.some((sub) => path === sub || path.startsWith(`${sub}/`));
}

const NAV_ALIASES: Record<string, string> = { "/briefing": "/nieuwsbrief", "/nieuws": "/news" };

/** A tab label that shrinks only when its own word doesn't fit (see `.tabbar-label`). */
function TabLabel({ text }: { text: string }) {
  return <span className="tabbar-label" style={{ "--chars": text.length } as CSSProperties}>{text}</span>;
}

export function currentPath() {
  return window.location.pathname.replace(/\/+$/, "") || "/";
}

function isActive(href: string, path: string) {
  const normalized = NAV_ALIASES[path] ?? path;
  return href === "/" ? normalized === "/" : normalized === href || normalized.startsWith(`${href}/`);
}

export function Brand({ href = "/" }: { href?: string }) {
  return (
    <a className="brand" href={href} aria-label={href === "/" ? "Northstar overzicht" : "Northstar recepten"}>
      <span className="brand-mark" aria-hidden="true" />
      <span className="brand-name">northstar</span>
    </a>
  );
}

function useDrawer() {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    drawerRef.current?.querySelector<HTMLElement>(".sidebar-close")?.focus();
    document.body.classList.add("has-drawer");
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth >= 1024) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    // A link in the menu to another part of the same page (the page itself stays).
    const onNavigate = () => setOpen(false);
    window.addEventListener("popstate", onNavigate);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.classList.remove("has-drawer");
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onNavigate);
      window.removeEventListener("resize", onResize);
      (previous ?? toggleRef.current)?.focus();
    };
  }, [open]);

  return { open, setOpen, toggleRef, drawerRef };
}

export function AppShell({
  user,
  csrfToken,
  signOutError,
  onSignOut,
  deviceCopy = false,
  title,
  intro,
  actions,
  wide = false,
  children,
}: PageProps & { title: string; intro?: ReactNode; actions?: ReactNode; wide?: boolean; children: ReactNode }) {
  const path = currentPath();
  const { open, setOpen, toggleRef, drawerRef } = useDrawer();
  const recipesOnly = isRecipesOnly(user);
  const navGroups = recipesOnly ? RECIPES_NAV_GROUPS : NAV_GROUPS;
  const tabItems = recipesOnly ? RECIPES_TAB_ITEMS : TAB_ITEMS;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${path === "/" ? "Overzicht" : title} · Northstar`;
  }, [path, title]);
  useEffect(() => {
    if (takeFocus()) heading.current?.focus({ preventScroll: true });
  }, []);
  const home = recipesOnly ? "/recepten" : "/";
  const tabActive = (href: string) => (recipesOnly ? isRecipesTabActive(href, path) : isActive(href, path));

  return (
    <div className={`app${open ? " is-drawer-open" : ""}`}>
      <a className="skip-link" href="#inhoud">Naar inhoud</a>

      <header className="topbar">
        <button
          ref={toggleRef}
          type="button"
          className="icon-button topbar-menu"
          aria-label="Menu openen"
          aria-expanded={open}
          aria-controls="app-sidebar"
          onClick={() => setOpen(true)}
        >
          <Icon name="menu" size={20} />
        </button>
        <Brand href={home} />
      </header>

      <aside id="app-sidebar" ref={drawerRef} className="sidebar" aria-label="Navigatie en instellingen">
        <div className="sidebar-head">
          <Brand href={home} />
          <button type="button" className="icon-button sidebar-close" aria-label="Menu sluiten" onClick={() => setOpen(false)}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <nav className="main-nav" aria-label="Hoofdnavigatie">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.title}>
              <p className="nav-group-title">{group.title}</p>
              <ul>
                {group.items.map((item) => {
                  const active = isActive(item.href, path);
                  return (
                    <li key={item.href}>
                      <a className={`nav-link${active ? " is-active" : ""}`} href={item.href} aria-current={active ? "page" : undefined}>
                        <Icon name={item.icon} size={18} />
                        <span>{item.label}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <ThemePicker />
          <div className="sidebar-account">
            <div className="sidebar-squad"><SnuggleSquad /></div>
            <button className="button-ghost sidebar-signout" type="button" onClick={() => onSignOut(csrfToken)}>
              <Icon name="logout" size={16} /> Afmelden
            </button>
          </div>
        </div>
      </aside>
      <button type="button" className="drawer-backdrop" aria-hidden="true" tabIndex={-1} onClick={() => setOpen(false)} />

      <div className="app-main">
        {signOutError && <p className={wide ? "page-alert is-wide" : "page-alert"} role="alert">{signOutError}</p>}
        <main className={wide ? "page is-wide" : "page"} id="inhoud">
          <div className="page-heading">
            <div className="page-heading-text">
              <h1 ref={heading} tabIndex={-1}>{title}</h1>
              {intro && <div className="page-intro">{intro}</div>}
            </div>
            {actions && <div className="page-actions">{actions}</div>}
          </div>
          {!deviceCopy && <ConnectionBanner />}
          {children}
        </main>
      </div>

      <nav className="tabbar" aria-label="Snelkoppelingen">
        {tabItems.map((item) => {
          const active = tabActive(item.href);
          return (
            <a key={item.href} href={item.href} className={`tabbar-link${active ? " is-active" : ""}`} aria-current={active ? "page" : undefined}>
              <Icon name={item.icon} size={20} />
              <TabLabel text={item.label} />
            </a>
          );
        })}
        <button type="button" className="tabbar-link" aria-expanded={open} aria-controls="app-sidebar" onClick={() => setOpen(true)}>
          <Icon name="menu" size={20} />
          <TabLabel text="Meer" />
        </button>
      </nav>
      <ToastHost />
    </div>
  );
}
