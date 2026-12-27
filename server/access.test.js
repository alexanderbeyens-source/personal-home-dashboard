import { describe, expect, it } from "vitest";
import {
  OWNER_SESSION_SECONDS,
  RECIPES_SESSION_SECONDS,
  allowSignIn,
  doorOf,
  googleConfigFromEnv,
  mayUse,
  minimalToken,
  parseAllowedEmails,
  sessionUser,
  userFromToken,
} from "./access.js";

const NOW = 1_800_000_000;
const settings = { ownerGithubId: "12345", googleEmails: ["partner@gmail.com"], nowSeconds: NOW };

describe("mayUse", () => {
  const allowed = [
    ["GET", "/api/recepten"],
    ["GET", "/api/recepten/week"],
    ["POST", "/api/recepten/week/ops"],
    ["POST", "/api/recepten/boodschappen/ops"],
    ["POST", "/api/recepten/add"],
    ["GET", "/api/recepten/foto/abc"],
    ["POST", "/api/recepten/ai/import"],
    ["POST", "/api/recepten/ai/gezonder"],
    ["GET", "/api/recepten/ai"],
    ["GET", "/api/voeding/zoek"],
    ["GET", "/api/voeding/voorstel"],
  ];
  const refused = [
    ["POST", "/api/recepten/ai/limiet"],
    ["GET", "/api/news"],
    ["GET", "/api/newsletter"],
    ["GET", "/api/calendar"],
    ["GET", "/api/taken"],
    ["GET", "/api/taken/stream"],
    ["POST", "/api/taken/ops"],
    ["GET", "/api/books"],
    ["POST", "/api/books/add"],
    ["GET", "/api/home-assistant"],
    ["GET", "/api/economy"],
    ["GET", "/api/vehicle"],
    ["GET", "/api/smartcar/connect"],
    ["GET", "/api/health"],
    ["GET", "/api/garmin"],
    ["GET", "/api/garmin/extra"],
    ["GET", "/api/weather"],
    ["GET", "/api/receptenx"],
    ["DELETE", "/api/recepten"],
    ["POST", "/api/voeding/zoek"],
  ];

  it.each(allowed)("lets the second user use %s %s", (method, path) => {
    expect(mayUse("recepten", method, path)).toBe(true);
  });
  it.each(refused)("refuses the second user %s %s", (method, path) => {
    expect(mayUse("recepten", method, path)).toBe(false);
  });
  it("lets the owner use everything and refuses unknown roles", () => {
    for (const [method, path] of [...allowed, ...refused]) expect(mayUse("eigenaar", method, path)).toBe(true);
    expect(mayUse(undefined, "GET", "/api/recepten")).toBe(false);
    expect(mayUse("admin", "GET", "/api/recepten")).toBe(false);
  });
});

describe("settings", () => {
  it("parses the allowed addresses", () => {
    expect(parseAllowedEmails(" A@Gmail.com, b@gmail.com ,a@gmail.com")).toEqual(["a@gmail.com", "b@gmail.com"]);
    expect(parseAllowedEmails("")).toBeNull();
    expect(parseAllowedEmails("geen-adres")).toBeNull();
    expect(parseAllowedEmails("a@gmail.com, kapot")).toBeNull();
  });
  it("turns Google on only with all three settings", () => {
    expect(googleConfigFromEnv({})).toEqual({ enabled: false, invalid: false });
    expect(googleConfigFromEnv({ AUTH_GOOGLE_ID: "id" })).toEqual({ enabled: false, invalid: true });
    expect(googleConfigFromEnv({ AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "s", ALLOWED_GOOGLE_EMAILS: "kapot" }).enabled).toBe(false);
    const config = googleConfigFromEnv({ AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "s", ALLOWED_GOOGLE_EMAILS: "P@gmail.com" });
    expect(config).toMatchObject({ enabled: true, emails: ["p@gmail.com"] });
  });
});

describe("allowSignIn", () => {
  const base = { ownerGithubId: "12345", googleEmails: ["partner@gmail.com"] };
  it("allows only the owner's GitHub account", () => {
    expect(allowSignIn({ ...base, provider: "github", profile: { id: 12345 } })).toBe(true);
    expect(allowSignIn({ ...base, provider: "github", profile: { id: 999 } })).toBe(false);
  });
  it("allows only a verified address on the list", () => {
    expect(allowSignIn({ ...base, provider: "google", profile: { email: "Partner@Gmail.com", email_verified: true } })).toBe(true);
    expect(allowSignIn({ ...base, provider: "google", profile: { email: "partner@gmail.com", email_verified: false } })).toBe(false);
    expect(allowSignIn({ ...base, provider: "google", profile: { email: "ander@gmail.com", email_verified: true } })).toBe(false);
    expect(allowSignIn({ ...base, googleEmails: [], provider: "google", profile: { email: "partner@gmail.com", email_verified: true } })).toBe(false);
    expect(allowSignIn({ ...base, provider: "apple", profile: { id: 12345 } })).toBe(false);
  });
});

describe("session token", () => {
  it("keeps only who and until when", () => {
    const token = minimalToken({
      token: { sub: "x", name: "Naam", email: "partner@gmail.com", picture: "p" },
      account: { provider: "google" },
      profile: { email: "Partner@gmail.com" },
      nowSeconds: NOW,
    });
    expect(token).toEqual({ googleEmail: "partner@gmail.com", geldigTot: NOW + RECIPES_SESSION_SECONDS });
    const owner = minimalToken({ token: { sub: "x" }, account: { provider: "github" }, profile: { id: 12345 }, nowSeconds: NOW });
    expect(owner).toEqual({ githubUserId: "12345", geldigTot: NOW + OWNER_SESSION_SECONDS });
    expect(OWNER_SESSION_SECONDS).toBe(30 * 24 * 60 * 60);
  });
  it("renews the sliding expiry on later checks", () => {
    const later = minimalToken({ token: { githubUserId: "12345", geldigTot: NOW + 10 }, nowSeconds: NOW + 5 });
    expect(later.geldigTot).toBe(NOW + 5 + OWNER_SESSION_SECONDS);
  });
  it("checks every token against the current settings", () => {
    expect(userFromToken({ githubUserId: "12345", geldigTot: NOW + 60 }, settings)).toEqual({ id: "eigenaar", rol: "eigenaar" });
    expect(userFromToken({ githubUserId: "12345" }, settings)).toEqual({ id: "eigenaar", rol: "eigenaar" });
    expect(userFromToken({ githubUserId: "12345", geldigTot: NOW - 1 }, settings)).toBeNull();
    expect(userFromToken({ githubUserId: "999", geldigTot: NOW + 60 }, settings)).toBeNull();
    expect(userFromToken({ googleEmail: "partner@gmail.com", geldigTot: NOW + 60 }, settings)).toEqual({ id: "recepten", rol: "recepten" });
    expect(userFromToken({ googleEmail: "partner@gmail.com", geldigTot: NOW + 60 }, { ...settings, googleEmails: [] })).toBeNull();
    expect(userFromToken({ googleEmail: "partner@gmail.com" }, settings)).toBeNull();
    expect(userFromToken({ googleEmail: "partner@gmail.com", geldigTot: NOW + RECIPES_SESSION_SECONDS + 60 }, settings)).toBeNull();
    expect(userFromToken({}, settings)).toBeNull();
    expect(userFromToken(null, settings)).toBeNull();
  });
  it("never gives the browser an address", () => {
    expect(sessionUser({ id: "recepten", rol: "recepten", email: "x" })).toEqual({ id: "recepten", rol: "recepten" });
    expect(sessionUser(null)).toBeNull();
    expect(doorOf({ rol: "recepten" })).toBe("partner");
    expect(doorOf({ rol: "eigenaar" })).toBe("eigenaar");
  });
});
