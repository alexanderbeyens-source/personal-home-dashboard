// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { OFFLINE_USER_KEY } from "./offline";
import { signInHref } from "./signin";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function signedOut() {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), "http://localhost").pathname;
    if (path === "/api/auth/session") return json({});
    if (path === "/api/auth/csrf") return json({ csrfToken: "csrf" });
    return json({ error: "Niet aangemeld." }, 401);
  }));
}

describe("signInHref", () => {
  it("carries the current page along, but only a plain path on Northstar itself", () => {
    expect(signInHref("/")).toBe("/api/auth/signin");
    expect(signInHref("/sport/nba", "?x=1")).toBe("/api/auth/signin?callbackUrl=%2Fsport%2Fnba%3Fx%3D1");
    expect(signInHref("/recepten/boodschappen")).toBe("/api/auth/signin?callbackUrl=%2Frecepten%2Fboodschappen");
    expect(signInHref("//evil.example/x")).toBe("/api/auth/signin");
    expect(signInHref("https://evil.example")).toBe("/api/auth/signin");
    expect(signInHref("/api/auth/signout")).toBe("/api/auth/signin");
  });
});

describe("Sign-in card", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  it("says the session expired and links back to this page when the device was signed in before", async () => {
    window.localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify({ id: "1", name: null, rol: "eigenaar" }));
    window.history.replaceState(null, "", "/sport/nba");
    signedOut();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Sessie verlopen" })).toBeTruthy();
    expect(screen.getByText("Je sessie is verlopen. Meld je opnieuw aan; je komt terug op deze pagina.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Aanmelden/ }).getAttribute("href")).toBe("/api/auth/signin?callbackUrl=%2Fsport%2Fnba");
  });

  it("shows the expired card when a session runs out while the page is open", async () => {
    window.history.replaceState(null, "", "/weer");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://localhost").pathname;
      if (path === "/api/auth/session") return json({ user: { id: "1" } });
      if (path === "/api/auth/csrf") return json({ csrfToken: "csrf" });
      return json({ error: "Niet aangemeld." }, 401);
    }));
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Sessie verlopen" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Aanmelden/ }).getAttribute("href")).toBe("/api/auth/signin?callbackUrl=%2Fweer");
  });

  it("stays the normal sign-in card on a first visit or after signing out", async () => {
    signedOut();
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Privédashboard" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Aanmelden/ }).getAttribute("href")).toBe("/api/auth/signin");
  });
});

describe("Session start", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("asks for the session only after the CSRF answer, so the token matches the cookie", async () => {
    const calls: string[] = [];
    let answerCsrf = () => {};
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://localhost").pathname;
      calls.push(path);
      if (path === "/api/auth/csrf") return new Promise<Response>((resolve) => { answerCsrf = () => resolve(json({ csrfToken: "csrf" })); });
      return Promise.resolve(json({}));
    }));
    render(<App />);
    await vi.waitFor(() => expect(calls).toEqual(["/api/auth/csrf"]));
    answerCsrf();
    await vi.waitFor(() => expect(calls).toEqual(["/api/auth/csrf", "/api/auth/session"]));
  });
});
