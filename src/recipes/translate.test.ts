import { describe, expect, it } from "vitest";
import { translateName } from "./translate";
import { parseIngredientLine } from "./units";

describe("Engelse ingrediëntnamen naar het Nederlands", () => {
  it("vertaalt gewone ingrediënten, ook met bereiding en meervoud", () => {
    expect(translateName("chopped onions")).toBe("ui");
    expect(translateName("red bell pepper")).toBe("rode paprika");
    expect(translateName("fresh basil leaves")).toBe("basilicum");
    expect(translateName("chicken breast")).toBe("kipfilet");
  });

  it("laat Nederlandse namen en merknamen staan", () => {
    for (const name of ["rode ui", "paprika", "pasta", "room", "pickles", "Philadelphia cream cheese"]) {
      expect(translateName(name)).toBeNull();
    }
  });

  it("een geïmporteerde Engelse regel krijgt het label vertaald, met het origineel", () => {
    const parsed = parseIngredientLine("2 cups chopped onions", "x", "bron");
    expect(parsed?.kind === "ingredient" && parsed.ingredient.naam).toEqual({ waarde: "ui", herkomst: "vertaald", origineel: "chopped onions" });
  });

  it("wat je zelf typt, wordt niet vertaald", () => {
    const parsed = parseIngredientLine("2 onions", "x", "handmatig");
    expect(parsed?.kind === "ingredient" && parsed.ingredient.naam.herkomst).toBe("handmatig");
  });
});
