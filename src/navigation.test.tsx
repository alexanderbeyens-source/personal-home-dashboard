// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { showToast } from "./components/Toast";
import { BEFORE_NAVIGATE_EVENT, RELOAD_AFTER_MS, resetNavigation } from "./navigation";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let calls: string[] = [];
let answers: Record<string, () => Promise<Response> | Response> = {};

describe("Switching pages", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    resetNavigation();
    calls = [];
    answers = {};
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://localhost").pathname;
      calls.push(path);
      if (answers[path]) return answers[path]();
      if (path === "/api/auth/session") return json({ user: { id: "1" } });
      if (path === "/api/auth/csrf") return json({ csrfToken: "csrf" });
      return json({ error: "Niet beschikbaar." }, 503);
    }));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  const nav = async (name: string) => within(await screen.findByRole("navigation", { name: "Hoofdnavigatie" })).getByRole("link", { name });
  /** True when the app took the click over; false when the browser would load the page. */
  const click = (element: Element, init = {}) => {
    let taken = false;
    const last = (event: Event) => {
      taken = event.defaultPrevented;
      event.preventDefault(); // jsdom cannot load pages
    };
    window.addEventListener("click", last);
    act(() => void fireEvent.click(element, init));
    window.removeEventListener("click", last);
    return taken;
  };

  it("shows another page without checking the session again, and moves the focus and the tab title", async () => {
    render(<App />);
    expect(click(await nav("Agenda"))).toBe(true);
    const title = await screen.findByRole("heading", { level: 1, name: "Agenda" });
    expect(window.location.pathname).toBe("/agenda");
    expect(document.activeElement).toBe(title);
    expect(document.title).toBe("Agenda · Northstar");
    expect((await nav("Agenda")).getAttribute("aria-current")).toBe("page");
    expect(calls.filter((path) => path.startsWith("/api/auth/"))).toHaveLength(2);
  });

  it("leaves a new tab, /api/ links and the browser's own back button alone", async () => {
    render(<App />);
    expect(click(await nav("Agenda"), { ctrlKey: true })).toBe(false);
    const api = Object.assign(document.createElement("a"), { href: "/api/smartcar/connect" });
    document.body.append(api);
    expect(click(api)).toBe(false);
    api.remove();
    expect(window.location.pathname).toBe("/");

    click(await nav("Agenda"));
    act(() => {
      window.history.replaceState(null, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(await screen.findByRole("heading", { level: 2, name: "Vandaag" })).toBeTruthy();
  });

  it("goes from a sub-page to the start of the same page", async () => {
    window.history.replaceState(null, "", "/taken/afgewerkt");
    resetNavigation();
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Afgewerkt" })).toBeTruthy();
    expect(click(await nav("Taken"))).toBe(true);
    expect(window.location.pathname).toBe("/taken");
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Afgewerkt" })).toBeNull());
  });

  it("shows the last answer of a read-only source at once when you come back", async () => {
    answers["/api/calendar"] = () => json({ events: [{ id: "1", title: "Tandarts", start: new Date(new Date().setHours(23, 59, 59, 0)).toISOString(), end: new Date(new Date().setHours(23, 59, 59, 0)).toISOString(), location: null }], calendars: [] });
    render(<App />);
    await screen.findByText("Tandarts");
    click(await nav("Agenda"));
    // Synchronously: no loading state in between.
    expect(screen.getByText("Tandarts")).toBeTruthy();
  });

  it("forgets those answers when the session ends", async () => {
    answers["/api/calendar"] = () => json({ events: [{ id: "1", title: "Tandarts", start: new Date(new Date().setHours(23, 59, 59, 0)).toISOString(), end: new Date(new Date().setHours(23, 59, 59, 0)).toISOString(), location: null }], calendars: [] });
    const { unmount } = render(<App />);
    await screen.findByText("Tandarts");
    act(() => void window.dispatchEvent(new Event("northstar:session-expired")));
    unmount();
    answers["/api/calendar"] = () => new Promise(() => {});
    render(<App />);
    await screen.findByRole("heading", { level: 2, name: "Vandaag" });
    expect(screen.queryByText("Tandarts")).toBeNull();
  });

  it("lets the browser load the page while a form has unsaved input, and after an hour", async () => {
    render(<App />);
    const link = await nav("Agenda");
    const block = (event: Event) => event.preventDefault();
    window.addEventListener(BEFORE_NAVIGATE_EVENT, block);
    expect(click(link)).toBe(false);
    window.removeEventListener(BEFORE_NAVIGATE_EVENT, block);
    expect(window.location.pathname).toBe("/");

    resetNavigation(Date.now() - RELOAD_AFTER_MS - 1000);
    expect(click(link)).toBe(false);
  });

  it("finishes a waiting message first, so its work is not lost with the page", async () => {
    render(<App />);
    const link = await nav("Agenda");
    const onExpire = vi.fn(() => expect(window.location.pathname).toBe("/"));
    act(() => showToast({ message: "Verwijderd", onUndo: () => undefined, onExpire }));
    click(link);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Verwijderd")).toBeNull();
  });
});
