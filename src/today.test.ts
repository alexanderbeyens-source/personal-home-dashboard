import { describe, expect, it } from "vitest";
import type { PlanItem } from "./recipes/planning";
import { agendaToday, mealsOn } from "./today";
import type { CalendarEvent, Recipe } from "./types";

const now = new Date(2026, 11, 28, 12, 0);
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
const timed = (title: string, day: number, from: number, to: number): CalendarEvent => ({ title, start: at(day, from), end: at(day, to), location: null });
const allDay = (title: string, first: number, after: number): CalendarEvent => ({ title, start: at(first, 0), end: at(after, 0), allDay: true, startDate: `2026-12-${first}`, location: null });
const titles = (events: CalendarEvent[] = []) => events.map((event) => event.title);

describe("agendaToday", () => {
  it("drops what is over, keeps what is going on, and puts all-day events first", () => {
    const { events } = agendaToday([timed("Voorbij", 28, 9, 10), timed("Bezig", 28, 11, 13), timed("Straks", 28, 15, 16), allDay("Verlof", 27, 30)], now);
    expect(titles(events)).toEqual(["Verlof", "Bezig", "Straks"]);
  });

  it("shows tomorrow, or the first later day when tomorrow is empty", () => {
    const tomorrow = agendaToday([timed("Straks", 28, 15, 16), timed("Laat", 29, 18, 19), timed("Vroeg", 29, 8, 9)], now).next;
    expect([tomorrow?.label, titles(tomorrow?.events)]).toEqual(["Morgen", ["Vroeg", "Laat"]]);
    const later = agendaToday([timed("Donderdag", 31, 8, 9)], now);
    expect([later.events, later.next?.key]).toEqual([[], "2026-12-31"]);
    expect(agendaToday([], now)).toEqual({ events: [], next: null });
  });
});

describe("mealsOn", () => {
  const item = (id: string, moment: PlanItem["moment"], receptId: string, datum = "2026-12-28"): PlanItem => ({ id, datum, moment, receptId, porties: 2, versie: "origineel", gewijzigd: null, tijdstip: null, door: null });
  const recipes = [{ id: "r1", titel: { waarde: "Lasagne" } }] as unknown as Recipe[];

  it("lists only today's dishes, by moment, and knows whether dinner is planned", () => {
    const { meals, dinner } = mealsOn([item("a", "diner", "r1"), item("b", "lunch", "r1"), item("c", "diner", "r1", "2026-12-29")], recipes, "2026-12-28");
    expect(meals.map((meal) => meal.label)).toEqual(["Lunch", "Diner"]);
    expect(dinner).toBe(true);
    expect(mealsOn([item("b", "lunch", "r1")], recipes, "2026-12-28").dinner).toBe(false);
  });

  it("names a removed recipe without a link, but not while the recipes are still loading", () => {
    expect(mealsOn([item("a", "diner", "weg")], recipes, "2026-12-28").meals[0]).toMatchObject({ title: "Verwijderd recept", href: null });
    expect(mealsOn([item("a", "diner", "r1")], null, "2026-12-28").meals[0]).toMatchObject({ title: "Gepland gerecht", href: "/recepten/r1" });
  });
});
