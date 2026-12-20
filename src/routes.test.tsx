// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PageLoadBoundary, pageKey } from "./routes";

afterEach(cleanup);

describe("Page routing", () => {
  it("maps every address to the same page as before", () => {
    expect(pageKey("/")).toBe("dashboard");
    expect(pageKey("/onbekend")).toBe("dashboard");
    expect(pageKey("/briefing")).toBe("newsletter");
    expect(pageKey("/nieuws")).toBe("news");
    expect(pageKey("/sport/nba")).toBe("sport");
    expect(pageKey("/recepten")).toBe("recipes");
    expect(pageKey("/recepten/boodschappen")).toBe("recipes");
    expect(pageKey("/fpl")).toBe("fpl");
    expect(pageKey("/fitness")).toBe("fitness");
    expect(pageKey("/fitness/historiek")).toBe("fitness");
    expect(pageKey("/bakken")).toBe("baking");
    expect(pageKey("/boeken")).toBe("books");
  });

  it("offers a reload when a page file cannot be fetched", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    function Missing(): never {
      throw new TypeError("Failed to fetch dynamically imported module");
    }
    render(<PageLoadBoundary><Missing /></PageLoadBoundary>);
    expect(screen.getByRole("alert").textContent).toContain("Pagina niet geladen");
    expect(screen.getByRole("button", { name: "Opnieuw laden" })).toBeTruthy();
    quiet.mockRestore();
  });
});
