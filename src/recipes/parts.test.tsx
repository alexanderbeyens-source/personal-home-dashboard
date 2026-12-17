// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RecipePhoto } from "./parts";

afterEach(cleanup);

const recipe = { id: "00000001-0000-4000-8000-000000000001", foto: null, titel: { waarde: "Kip curry", herkomst: "handmatig" as const } };

describe("RecipePhoto without a photo", () => {
  it("shows a calm icon on the card instead of the first letter", () => {
    const { container } = render(<RecipePhoto recipe={recipe} />);
    const tile = container.querySelector(".recipe-photo.is-card.is-empty");
    expect(tile).not.toBeNull();
    expect(tile?.querySelector("svg")).not.toBeNull();
    expect(tile?.textContent).toBe("");
    expect(tile?.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows nothing at all as the large photo on the detail page", () => {
    const { container } = render(<RecipePhoto recipe={recipe} size="hero" />);
    expect(container.innerHTML).toBe("");
  });
});
