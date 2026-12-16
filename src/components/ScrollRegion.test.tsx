// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScrollRegion } from "./ScrollRegion";

let notify: () => void = () => {};

function setup(scrollWidth: number, clientWidth: number) {
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { notify = callback; }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => scrollWidth);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => clientWidth);
  render(<ScrollRegion label="Stand Oosten"><table><tbody><tr><td>Ploeg</td></tr></tbody></table></ScrollRegion>);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ScrollRegion", () => {
  it("adds no tab stop when the table fits", () => {
    setup(300, 300);
    act(() => notify());
    expect(screen.queryByRole("region")).toBeNull();
    expect(document.querySelector(".table-scroll")?.hasAttribute("tabindex")).toBe(false);
  });

  it("becomes a labelled, focusable region when the table is wider than its card", () => {
    setup(420, 300);
    act(() => notify());
    const region = screen.getByRole("region", { name: /Stand Oosten, scrol opzij/ });
    expect(region.getAttribute("tabindex")).toBe("0");
  });
});
