import { describe, expect, it } from "vitest";
import { parseQuickAdd } from "./parse";

// Tuesday 15 December 2026, 10:00
const context = { today: "2026-12-15", nowMinutes: 600 };
const parse = (text: string, extra = {}) => parseQuickAdd(text, { ...context, ...extra });

describe("snel toevoegen in het Nederlands", () => {
  it("reads date, time and label from the scenario in the spec", () => {
    const parsed = parse("Bel mama morgen 18u @telefoon");
    expect(parsed).toMatchObject({ titel: "Bel mama", datum: "2026-12-16", tijd: "18:00", labels: ["telefoon"], herhaling: null });
    expect(parsed.parts.map((part) => part.text)).toEqual(["@telefoon", "morgen", "18u"]);
  });

  it("keeps unknown words in the title (BR-TAAK-09)", () => {
    expect(parse("Cadeau kopen voor Jan")).toMatchObject({ titel: "Cadeau kopen voor Jan", datum: null, tijd: null, labels: [] });
    // A word that only contains a day name is no date.
    expect(parse("Maandagmarkt bezoeken").datum).toBeNull();
    // An e-mail address is no label.
    expect(parse("Mail jan@voorbeeld.be").labels).toEqual([]);
  });

  it("understands weekdays and 'volgende' (BR-TAAK-10)", () => {
    expect(parse("Sporten dinsdag").datum).toBe("2026-12-15");
    expect(parse("Sporten vrijdag").datum).toBe("2026-12-18");
    expect(parse("Sporten maandag").datum).toBe("2026-12-21");
    expect(parse("Sporten volgende vrijdag").datum).toBe("2026-12-25");
    expect(parse("Plannen volgende week").datum).toBe("2026-12-21");
    expect(parse("Opvolgen over 2 weken").datum).toBe("2026-12-29");
  });

  it("understands dates with and without a year", () => {
    expect(parse("Kerstkaarten 24/12").datum).toBe("2026-12-24");
    expect(parse("Lidgeld 3 jan").datum).toBe("2027-01-03");
    expect(parse("Verjaardag op 12 december").datum).toBe("2027-12-12");
    expect(parse("Belasting 30 juni 2027").datum).toBe("2027-06-30");
    expect(parse("Iets 31/2").datum).toBeNull();
  });

  it("puts a time without a date today, or tomorrow when it has passed", () => {
    expect(parse("Vergadering om 14:30")).toMatchObject({ titel: "Vergadering", datum: "2026-12-15", tijd: "14:30" });
    expect(parse("Wekker 9u15")).toMatchObject({ datum: "2026-12-16", tijd: "09:15" });
    expect(parse("Training 20 uur").tijd).toBe("20:00");
  });

  it("reads repeat rules", () => {
    expect(parse("Vuilnis buiten elke maandag 20u")).toMatchObject({
      titel: "Vuilnis buiten",
      datum: "2026-12-21",
      tijd: "20:00",
      herhaling: { tekst: "elke maandag", regel: { freq: "week", interval: 1, basis: "datum", dagen: [1] } },
    });
    expect(parse("Planten water geven elke 3 dagen na voltooien").herhaling).toEqual({
      tekst: "elke 3 dagen na voltooien",
      regel: { freq: "dag", interval: 3, basis: "voltooiing" },
    });
    expect(parse("Facturen elke maand op de 15e").herhaling?.regel).toEqual({ freq: "maand", interval: 1, basis: "datum", maanddag: 15 });
    expect(parse("Stand-up elke werkdag").herhaling?.regel.freq).toBe("werkdag");
    expect(parse("Sporten elke maandag en donderdag").herhaling?.regel.dagen).toEqual([1, 4]);
    expect(parse("Huur elke 2 weken").herhaling?.regel).toEqual({ freq: "week", interval: 2, basis: "datum" });
    expect(parse("Back-up wekelijks").herhaling?.regel.freq).toBe("week");
  });

  it("starts a repeat without a date today when today fits (BR-TAAK-07)", () => {
    expect(parse("Stand-up elke dinsdag").datum).toBe("2026-12-15");
    expect(parse("Facturen elke maand op de 15e").datum).toBe("2026-12-15");
  });

  it("keeps a part the user tapped as plain text", () => {
    expect(parse("Film morgen kijken", { ignored: ["morgen"] })).toMatchObject({ titel: "Film morgen kijken", datum: null });
  });

  it("uses the text itself when only recognised words remain", () => {
    expect(parse("morgen").titel).toBe("morgen");
  });
});
