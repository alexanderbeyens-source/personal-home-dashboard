import { parseFeedXml } from "./news.js";

export function parseRss(xml, limit = 8, fallbackSource = "Live feed") {
  return parseFeedXml(xml, {
    id: "legacy-feed",
    name: fallbackSource,
    category: "international",
    language: "en",
    kind: "journalism",
    url: "https://example.com/feed.xml",
  }, limit).map(({ title, link, publishedAt }) => ({
    title,
    link,
    source: fallbackSource,
    publishedAt,
  }));
}

export function mapSportsEvents(payload) {
  return (payload.events ?? []).map((event) => {
    const competition = event.competitions?.[0];
    const state = ["pre", "in", "post"].includes(event.status?.type?.state)
      ? event.status.type.state
      : null;
    return {
      id: event.id,
      name: event.name,
      date: typeof event.date === "string" ? event.date : "",
      state,
      status: event.status?.type?.description ?? "Status niet beschikbaar",
      shortStatus: event.status?.type?.shortDetail ?? event.status?.type?.detail ?? "Status niet beschikbaar",
      competitors: (competition?.competitors ?? []).map((competitor) => ({
        name: competitor.team?.displayName ?? competitor.team?.name ?? "Team",
        abbreviation: competitor.team?.abbreviation ?? "—",
        score: competitor.score === null || competitor.score === undefined || competitor.score === ""
          ? ""
          : String(competitor.score),
        homeAway: competitor.homeAway ?? "",
        logo: competitor.team?.logo ?? null,
        winner: Boolean(competitor.winner),
      })),
    };
  });
}
