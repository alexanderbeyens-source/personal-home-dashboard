// What the card "Vandaag" on the Overzicht shows, without any screen (tested in today.test.ts).

import { groupAgenda, type AgendaDay } from "./components/agenda";
import { routePath } from "./recipes/navigation";
import { MOMENT_LABELS, itemsOfDay, type PlanItem } from "./recipes/planning";
import type { CalendarEvent, Recipe } from "./types";

/** What is still to come or going on today, and the first day after it with an appointment. */
export function agendaToday(events: CalendarEvent[], now = new Date()): { events: CalendarEvent[]; next: AgendaDay | null } {
  const days = groupAgenda(events, now);
  const isToday = days[0]?.label === "Vandaag";
  return { events: isToday ? days[0].events : [], next: days[isToday ? 1 : 0] ?? null };
}

export interface TodayMeal {
  id: string;
  label: string;
  title: string;
  /** Null for a recipe that no longer exists. */
  href: string | null;
  portions: number;
}

/**
 * The dishes planned for a day, by moment. `recipes` is null while the names are not there: the
 * dish is then shown without a name, never as removed.
 */
export function mealsOn(items: PlanItem[], recipes: Recipe[] | null, day: string): { meals: TodayMeal[]; dinner: boolean } {
  const planned = itemsOfDay(items, day);
  return {
    meals: planned.map((item) => {
      const recipe = recipes?.find((entry) => entry.id === item.receptId);
      return {
        id: item.id,
        label: MOMENT_LABELS[item.moment],
        title: recipe?.titel.waarde ?? (recipes ? "Verwijderd recept" : "Gepland gerecht"),
        href: recipe || !recipes ? routePath({ view: "detail", id: item.receptId }) : null,
        portions: item.porties,
      };
    }),
    dinner: planned.some((item) => item.moment === "diner"),
  };
}
