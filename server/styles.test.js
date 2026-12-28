import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("has no colour token that refers to itself (the browser then drops the colour)", () => {
  const css = readFileSync("src/styles.css", "utf8");
  expect(css.match(/(--[\w-]+):\s*var\(\1\)/g)).toBeNull();
});
