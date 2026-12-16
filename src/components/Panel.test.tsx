// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { LiveResource } from "../types";
import { Panel } from "./Panel";

function resource(overrides: Partial<LiveResource<unknown>> = {}): LiveResource<unknown> {
  return { data: { ok: true }, error: null, loading: false, refreshing: false, updatedAt: new Date(), notConfigured: false, refresh: async () => {}, ...overrides } as LiveResource<unknown>;
}

afterEach(cleanup);

describe("Panel refresh button", () => {
  it("has no ↻ button when the card is not refreshable", () => {
    render(<Panel title="Taken" icon="check" resource={resource()} refreshable={false}><p>inhoud</p></Panel>);
    expect(screen.queryByRole("button", { name: "Taken vernieuwen" })).toBeNull();
  });

  it("brings the ↻ button back after a failed refresh, so you can retry", () => {
    render(<Panel title="Taken" icon="check" resource={resource({ error: "Server niet bereikbaar." })} refreshable={false}><p>inhoud</p></Panel>);
    expect(screen.getByRole("button", { name: "Taken vernieuwen" })).toBeTruthy();
  });
});
