import { describe, expect, it } from "vitest";
import { createNewsletterService, newsletterConfigFromEnv, safeUrl, validateNewsletter } from "./newsletter.js";

const NOW = Date.parse("2026-12-04T10:00:00Z");

const edition = (overrides = {}) => ({
  version: 1,
  date: "2026-12-04",
  title: "Dagelijkse nieuwsbrief – vrijdag 4 december 2026",
  edition: "vrijdag",
  publishedAt: "2026-12-04T08:30:00Z",
  docUrl: "https://claude.ai/artifact/abc",
  summary: ["Punt 1", "Punt 2", "Punt 3"],
  sections: [
    {
      title: "België en Vlaanderen",
      items: [
        {
          title: "F-35-vloot kost €20 miljard",
          verification: "Bevestigd (2+ bronnen)",
          body: "Tekst",
          why: "Daarom",
          sources: [{ name: "Business AM", url: "https://businessam.be/x" }],
        },
      ],
    },
  ],
  watchlist: [{ when: "Za 5/12, 12.00", what: "FPL-deadline GW14" }],
  ...overrides,
});

function fakeGithub(files) {
  const calls = [];
  const github = async (path) => {
    calls.push(path);
    const value = files[path];
    if (value instanceof Error) throw value;
    if (value === undefined) return { status: 404, json: { message: "Not Found" } };
    if (typeof value === "number") return { status: value, json: {} };
    const content = typeof value === "string" ? value : JSON.stringify(value);
    return { status: 200, json: { content: Buffer.from(content).toString("base64"), sha: "sha" } };
  };
  return { github, calls };
}

describe("newsletterConfigFromEnv", () => {
  it("reuses the data repository token and defaults the folder", () => {
    expect(newsletterConfigFromEnv({})).toBeNull();
    expect(newsletterConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/northstar-data" })).toEqual({ token: "t", repo: "me/northstar-data", dir: "nieuwsbrief" });
    expect(newsletterConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/d", GITHUB_DATA_NEWSLETTER_DIR: "news/daily/" }).dir).toBe("news/daily");
  });

  it("rejects unsafe repositories and folders", () => {
    expect(() => newsletterConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "bad" })).toThrow(/ongeldig/);
    expect(() => newsletterConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/d", GITHUB_DATA_NEWSLETTER_DIR: "../x" })).toThrow(/ongeldig/);
  });
});

describe("validateNewsletter", () => {
  it("keeps a valid edition", () => {
    const result = validateNewsletter(edition());
    expect(result.title).toContain("4 december");
    expect(result.summary).toHaveLength(3);
    expect(result.sections[0].items[0].sources).toEqual([{ name: "Business AM", url: "https://businessam.be/x" }]);
    expect(result.watchlist).toEqual([{ when: "Za 5/12, 12.00", what: "FPL-deadline GW14" }]);
  });

  it("rejects files without version, date or content", () => {
    expect(() => validateNewsletter(edition({ version: 2 }))).toThrow(/geen geldig formaat/);
    expect(() => validateNewsletter(edition({ date: "2026-02-30" }))).toThrow(/geen geldig formaat/);
    expect(() => validateNewsletter(edition({ summary: [], sections: [] }))).toThrow(/geen geldig formaat/);
    expect(() => validateNewsletter([])).toThrow(/geen geldig formaat/);
  });

  it("drops non-https links, sources without a link and unknown fields", () => {
    const result = validateNewsletter(edition({
      docUrl: "javascript:alert(1)",
      extra: "x",
      sections: [{
        title: "Tech",
        items: [{ title: "Kop", sources: [{ name: "A", url: "http://insecure.example" }, { name: "B", url: "https://ok.example/a" }, { name: "C" }] }],
      }],
    }));
    expect(result.docUrl).toBeNull();
    expect(result).not.toHaveProperty("extra");
    expect(result.sections[0].items[0].sources).toEqual([{ name: "B", url: "https://ok.example/a" }]);
  });

  it("normalises tables to the column count and drops empty sections", () => {
    const result = validateNewsletter(edition({
      sections: [
        { title: "Leeg" },
        { title: "NBA", table: { columns: ["Speler", "PTS"], rows: [["Camara", 18, "extra"], ["Mitchell"]] } },
      ],
    }));
    expect(result.sections).toHaveLength(1);
    expect(result.sections[0].table).toEqual({ columns: ["Speler", "PTS"], rows: [["Camara", "18"], ["Mitchell", ""]] });
  });

  it("keeps a table inside an item", () => {
    const result = validateNewsletter(edition({
      sections: [{ title: "Premier League", items: [{ title: "Speeldag 14", table: { columns: ["Wedstrijd", "Uitslag"], rows: [["Tottenham – Arsenal", "1-1"]] } }] }],
    }));
    expect(result.sections[0].items[0].table).toEqual({ columns: ["Wedstrijd", "Uitslag"], rows: [["Tottenham – Arsenal", "1-1"]] });
    expect(validateNewsletter(edition({ sections: [{ title: "T", items: [{ title: "Kop" }] }] })).sections[0].items[0].table).toBeNull();
  });

  it("only accepts https URLs without credentials", () => {
    expect(safeUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(safeUrl("https://user:pw@example.com")).toBeNull();
    expect(safeUrl("data:text/html,x")).toBeNull();
  });
});

describe("createNewsletterService", () => {
  it("reads the latest edition and marks whether it is today's", async () => {
    const { github, calls } = fakeGithub({ "nieuwsbrief/latest.json": edition() });
    const service = createNewsletterService({ github, now: () => NOW });
    const result = await service.get();
    expect(calls).toEqual(["nieuwsbrief/latest.json"]);
    expect(result).toMatchObject({ today: "2026-12-04", isToday: true, stale: false });
    expect(result.newsletter.summary[0]).toBe("Punt 1");
  });

  it("labels an older edition as not today's (Belgian date)", async () => {
    const { github } = fakeGithub({ "nieuwsbrief/latest.json": edition({ date: "2026-12-03" }) });
    // 23:30 UTC on 4 December is already 5 December in Brussels.
    const service = createNewsletterService({ github, now: () => Date.parse("2026-12-04T23:30:00Z") });
    expect(await service.get()).toMatchObject({ today: "2026-12-05", isToday: false });
  });

  it("caches per file and bypasses the cache on refresh", async () => {
    const { github, calls } = fakeGithub({ "nieuwsbrief/latest.json": edition() });
    const service = createNewsletterService({ github, now: () => NOW });
    await service.get();
    await service.get();
    await service.get({ refresh: true });
    expect(calls).toHaveLength(2);
  });

  it("reads an archived edition by date and rejects invalid dates", async () => {
    const { github, calls } = fakeGithub({ "nieuwsbrief/2026-12-03.json": edition({ date: "2026-12-03" }) });
    const service = createNewsletterService({ github, now: () => NOW });
    expect((await service.get({ date: "2026-12-03" })).newsletter.date).toBe("2026-12-03");
    expect(calls).toEqual(["nieuwsbrief/2026-12-03.json"]);
    await expect(service.get({ date: "../books" })).rejects.toMatchObject({ status: 400 });
  });

  it("returns 404 with a clear message when nothing is published", async () => {
    const service = createNewsletterService({ github: fakeGithub({}).github, now: () => NOW });
    await expect(service.get()).rejects.toMatchObject({ status: 404, message: "Er is nog geen nieuwsbrief gepubliceerd." });
    await expect(service.get({ date: "2026-12-01" })).rejects.toMatchObject({ status: 404, message: "Er is geen nieuwsbrief van 2026-12-01." });
  });

  it("falls back to the last good copy as stale when GitHub fails", async () => {
    let currentTime = NOW;
    const files = { "nieuwsbrief/latest.json": edition() };
    const service = createNewsletterService({ github: fakeGithub(files).github, now: () => currentTime, ttlMs: 1000 });
    await service.get();
    files["nieuwsbrief/latest.json"] = 503;
    currentTime += 5000;
    const result = await service.get();
    expect(result.stale).toBe(true);
    expect(result.newsletter.title).toContain("4 december");
  });

  it("does not hide an invalid file without a cached copy", async () => {
    const service = createNewsletterService({ github: fakeGithub({ "nieuwsbrief/latest.json": "{oops" }).github, now: () => NOW });
    await expect(service.get()).rejects.toMatchObject({ status: 502 });
  });

  it("rejects an archive file whose date does not match its name", async () => {
    const service = createNewsletterService({ github: fakeGithub({ "nieuwsbrief/2026-12-02.json": edition() }).github, now: () => NOW });
    await expect(service.get({ date: "2026-12-02" })).rejects.toMatchObject({ status: 502 });
  });
});
