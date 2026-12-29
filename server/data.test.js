import { describe, expect, it } from "vitest";
import { mapSportsEvents, parseRss } from "./data.js";

describe("parseRss", () => {
  it("uses the supplied feed source and leaves absent or invalid dates unset", () => {
    const xml = `
      <rss><channel>
        <item><title>First &amp; foremost</title><link>https://example.com/first</link></item>
        <item><title>Second</title><pubDate>not a real date</pubDate><link>https://example.com/second</link></item>
        <item><title>Missing link</title></item>
      </channel></rss>`;

    expect(parseRss(xml, 8, "BBC News")).toEqual([
      {
        title: "First & foremost",
        link: "https://example.com/first",
        source: "BBC News",
        publishedAt: null,
      },
      {
        title: "Second",
        link: "https://example.com/second",
        source: "BBC News",
        publishedAt: null,
      },
    ]);
  });

  it("keeps the configured publisher as the source even when an item has author metadata", () => {
    const xml = `<rss><channel><item><title>Story</title><link>https://example.com/story</link><source>Original Source</source><pubDate>Mon, 23 Nov 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
    const [article] = parseRss(xml, 8, "BBC News");

    expect(article.source).toBe("BBC News");
    expect(article.publishedAt).toBe("2026-11-23T10:00:00.000Z");
  });
});

describe("mapSportsEvents", () => {
  it("preserves live, completed, and upcoming states without inventing missing details", () => {
    const [live, completed, upcoming, incomplete] = mapSportsEvents({
      events: [
        { id: "live", date: "2026-11-23T19:00:00Z", status: { type: { state: "in", description: "In Progress", shortDetail: "Q2" } } },
        { id: "completed", date: "2026-11-22T19:00:00Z", status: { type: { state: "post", description: "Final", shortDetail: "Final" } } },
        { id: "upcoming", date: "2026-11-24T19:00:00Z", status: { type: { state: "pre", description: "Scheduled", shortDetail: "7:00 PM" } } },
        { id: "incomplete" },
      ],
    });

    expect([live.state, completed.state, upcoming.state]).toEqual(["in", "post", "pre"]);
    expect(incomplete).toMatchObject({
      date: "",
      state: null,
      status: "Status niet beschikbaar",
      shortStatus: "Status niet beschikbaar",
      competitors: [],
    });
  });
});
