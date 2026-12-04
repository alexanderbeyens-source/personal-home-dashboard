import { describe, expect, it } from "vitest";
import { countdownLabel, deadlineState, formatBrusselsTime, formatDeadline } from "./fpl";

describe("Scenario: Countdown naar de deadline", () => {
  // Zaterdag 5 december 2026 om 12:30 Belgische tijd (CET = UTC+1).
  const deadline = "2026-12-05T11:30:00Z";

  it("toont de tijd tot de deadline in dagen, uren en minuten", () => {
    const now = Date.parse("2026-12-04T09:15:00Z"); // vrijdag 10:15 Belgische tijd
    const state = deadlineState(deadline, now);
    expect(state).toEqual({ kind: "countdown", days: 1, hours: 2, minutes: 15 });
    if (state.kind === "countdown") expect(countdownLabel(state)).toBe("1 dag 2 u 15 min");
    expect(countdownLabel({ kind: "countdown", days: 0, hours: 0, minutes: 5 })).toBe("5 min");
    expect(countdownLabel({ kind: "countdown", days: 3, hours: 0, minutes: 0 })).toBe("3 dagen 0 u 0 min");
  });

  it("toont de deadline in Belgische tijd (BR-FPL-06)", () => {
    expect(formatDeadline(deadline)).toMatch(/za.*5.*dec.*12:30/);
    expect(formatBrusselsTime("2026-07-01T10:05:00Z")).toBe("12:05"); // zomertijd: UTC+2
  });

  it("wordt 'Deadline voorbij' zodra de deadline verstreken is", () => {
    expect(deadlineState(deadline, Date.parse(deadline))).toEqual({ kind: "passed" });
    expect(deadlineState(deadline, Date.parse("2026-12-05T12:00:00Z"))).toEqual({ kind: "passed" });
  });

  it("heeft geen countdown zonder volgende speelronde", () => {
    expect(deadlineState(null, Date.now())).toEqual({ kind: "none" });
  });
});
