// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLiveResource } from "../hooks/useLiveResource";
import { ConnectionBanner } from "./ConnectionBanner";
import { Panel } from "./Panel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Card({ url, title }: { url: string; title: string }) {
  const resource = useLiveResource<{ text: string }>(url);
  return (
    <Panel title={title} icon="cloud" resource={resource}>
      <p>{resource.data?.text}</p>
    </Panel>
  );
}

function Page() {
  return (
    <>
      <ConnectionBanner />
      <Card url="/api/weather" title="Weer" />
      <Card url="/api/calendar" title="Agenda" />
    </>
  );
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Server unreachable", () => {
  it("shows one message with one retry button, and a quiet line in every card", async () => {
    let online = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (!online) throw new TypeError("Failed to fetch");
      return json({ text: `ok ${url}` });
    }));
    render(<Page />);

    await waitFor(() => expect(screen.getByText("Northstar is even niet bereikbaar")).toBeTruthy());
    expect(screen.getAllByText("Niet geladen.").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Opnieuw proberen" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Weer vernieuwen" })).toBeNull();

    online = true;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Opnieuw proberen" })); });
    await waitFor(() => expect(screen.queryByText("Northstar is even niet bereikbaar")).toBeNull());
    expect(screen.getByText("ok /api/weather")).toBeTruthy();
    expect(screen.getByText("ok /api/calendar")).toBeTruthy();
  });

  it("treats a proxy page without JSON (a server waking up) as unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Service Unavailable</html>", { status: 503 })));
    render(<Page />);
    await waitFor(() => expect(screen.getByText("Northstar is even niet bereikbaar")).toBeTruthy());
    expect(screen.queryByText(/Unexpected token|JSON/)).toBeNull();
  });

  it("keeps the normal error per card when the server answers with an error about one source", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url === "/api/weather" ? json({ error: "Open-Meteo is tijdelijk niet beschikbaar." }, 502) : json({ text: "ok" })));
    render(<Page />);
    await screen.findByText("Laden mislukt");
    expect(screen.getByText("Open-Meteo is tijdelijk niet beschikbaar.")).toBeTruthy();
    expect(screen.queryByText("Northstar is even niet bereikbaar")).toBeNull();
  });
});
