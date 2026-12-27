import { useEffect, useMemo, useState } from "react";
import { AppShell, type PageProps } from "../components/AppShell";
import { AgendaDays, groupAgenda } from "../components/agenda";
import { DocLink, NotTodayNotice, SummaryList, editionLabel, headlines } from "../components/newsletter";
import { ImieCard, MetricCard, PolicyRateCard } from "../components/economy";
import { DuolingoPanel } from "../components/DuolingoPanel";
import { FplPanel } from "../components/FplPanel";
import { ReadingNowPanel } from "../components/ReadingNowPanel";
import { GarminPanel } from "../components/GarminPanel";
import { HealthPanel } from "../components/HealthPanel";
import { Icon } from "../components/Icon";
import { TasksPanel } from "../components/TasksPanel";
import { VehiclePanel } from "../components/VehiclePanel";
import { ImieChart } from "../components/ImieChart";
import { Panel, ResourceState, SectionTitle } from "../components/Panel";
import { FixtureList, LeagueTabs, PlayerLines, StandingsTable, isLeagueId, leagueLabel } from "../components/sports";
import { LOCALE, formatNumber, formatTemperature, formatTime, weatherIcon, weatherLabel } from "../format";
import { DayList, Dayparts } from "../components/weather";
import { useLiveResource } from "../hooks/useLiveResource";
import { useMediaQuery } from "../hooks/useMediaQuery";
import type {
  CalendarData,
  EconomicData,
  FinanceData,
  HomeData,
  LiveResource,
  NewsletterResponse,
  Project,
  SportLeagueId,
  SportOverview,
  WeatherData,
} from "../types";

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function NewsletterSummary() {
  const resource = useLiveResource<NewsletterResponse>("/api/newsletter", 15 * 60 * 1000, "/api/newsletter?refresh=1");
  const data = resource.data;
  const items = data ? headlines(data.newsletter, 4) : [];
  return (
    <Panel
      title="Dagelijkse nieuwsbrief"
      eyebrow={data ? editionLabel(data) : "In 30 seconden"}
      icon="news"
      className="briefing-summary"
      resource={resource}
      refreshable={false}
      stale={data?.stale}
      moreHref="/nieuwsbrief"
      moreLabel="Volledige nieuwsbrief"
    >
      {data ? (
        <>
          <NotTodayNotice data={data} />
          {data.newsletter.summary.length > 0 && <SummaryList summary={data.newsletter.summary.slice(0, 3)} />}
          {items.length > 0 && (
            <div className="sub-block">
              <SectionTitle>In deze editie</SectionTitle>
              <ul className="newsletter-headlines">
                {items.map((item, index) => (
                  <li key={index}><small>{item.section}</small><span>{item.title}</span></li>
                ))}
              </ul>
            </div>
          )}
          <DocLink url={data.newsletter.docUrl}>Open in Claude</DocLink>
        </>
      ) : (
        <ResourceState loading={resource.loading} reserve="newsletter" empty="De nieuwsbrief is momenteel niet beschikbaar." />
      )}
    </Panel>
  );
}

function WeatherPanel() {
  const weather = useLiveResource<WeatherData>("/api/weather", 15 * 60 * 1000, "/api/weather?refresh=1");
  const data = weather.data;
  const today = data?.observedAt?.slice(0, 10) ?? "";
  return (
    <Panel
      title="Weer"
      eyebrow={data?.location ?? "Locatie"}
      icon={data ? weatherIcon(data.weatherCode, data.isDay) : "cloud"}
      className="weather-panel"
      resource={weather}
      moreHref="/weer"
      moreLabel="Volledige voorspelling"
    >
      {data ? (
        <>
          <div className="weather">
            <p className="weather-temp">{Math.round(data.temperature)}°</p>
            <div>
              <p className="weather-label">{weatherLabel(data.weatherCode, data.isDay)}</p>
              <p className="weather-detail">
                Voelt als {Math.round(data.apparentTemperature)}°
                {data.today && <> · vandaag {formatTemperature(data.today.temperatureMin)} tot {formatTemperature(data.today.temperatureMax)}</>}
              </p>
              <p className="weather-detail">
                <Icon name="wind" size={15} className="inline-icon" /> {Math.round(data.windSpeed)} km/u
                <span aria-hidden="true"> · </span>
                <Icon name="drop" size={14} className="inline-icon" /> {data.humidity}%
              </p>
            </div>
          </div>
          {data.dayparts && data.dayparts.length > 0 && <Dayparts parts={data.dayparts} />}
          {data.nextDays && data.nextDays.length > 0 && <DayList days={data.nextDays} today={today} />}
        </>
      ) : (
        <ResourceState loading={weather.loading} reserve="weather" empty="Weergegevens zijn momenteel niet beschikbaar." />
      )}
    </Panel>
  );
}

function AgendaPanel() {
  const agenda = useLiveResource<CalendarData>("/api/calendar", 5 * 60 * 1000, "/api/calendar?refresh=1");
  const days = agenda.data ? groupAgenda(agenda.data.events) : [];
  const unavailable = agenda.data?.calendars?.filter((calendar) => calendar.status === "unavailable") ?? [];
  return (
    <Panel
      title="Agenda"
      eyebrow="Eerstvolgende afspraken"
      icon="calendar"
      className="agenda-panel"
      resource={agenda}
      moreHref={agenda.data ? "/agenda" : undefined}
      moreLabel="Volledige agenda"
    >
      {unavailable.length > 0 && <p className="inline-warning">Niet geladen: {unavailable.map((calendar) => calendar.name).join(", ")}</p>}
      {days.length ? (
        <AgendaDays days={days} maxDays={2} maxPerDay={4} />
      ) : agenda.notConfigured ? (
        <p className="empty-state">Voeg de openbare ICS-links van je agenda's toe aan de serveromgeving om je afspraken hier te zien.</p>
      ) : (
        <ResourceState loading={agenda.loading} reserve="agenda" empty="Geen afspraken in de komende twee weken." />
      )}
    </Panel>
  );
}

const SPORT_TAB_KEY = "northstar.sport-tab";

function storedLeague(): SportLeagueId {
  try {
    const value = window.localStorage.getItem(SPORT_TAB_KEY);
    return isLeagueId(value) ? value : "nba";
  } catch {
    return "nba";
  }
}

function SportWidget() {
  const [league, setLeague] = useState<SportLeagueId>(storedLeague);
  const resource = useLiveResource<SportOverview>(`/api/sport/${league}/overview`, 2 * 60 * 1000, `/api/sport/${league}/overview?refresh=1`);
  const data = resource.data?.league.id === league ? resource.data : null;
  const isNba = league === "nba";
  const select = (next: SportLeagueId) => {
    setLeague(next);
    try {
      window.localStorage.setItem(SPORT_TAB_KEY, next);
    } catch {
      // Storage can be unavailable in private browsing; the tab still works.
    }
  };

  return (
    <Panel
      title="Sport"
      eyebrow={leagueLabel(league)}
      icon="ball"
      className="sport-widget"
      resource={resource as LiveResource<unknown>}
      stale={data?.stale}
      moreHref={`/sport/${league}`}
      moreLabel={`Alles over ${leagueLabel(league)}`}
      headerExtra={<LeagueTabs active={league} onSelect={select} controls="sport-widget-body" />}
      bodyId="sport-widget-body"
      bodyRole="tabpanel"
    >
      <>
        {data ? (
          <>
            {data.live.length > 0 && (
              <div className="sport-block">
                <SectionTitle>Nu live</SectionTitle>
                <FixtureList events={data.live} empty="" label="Live wedstrijden" compact />
              </div>
            )}
            <div className="sport-grid">
              <div className="sport-block">
                <SectionTitle>Gespeeld</SectionTitle>
                <FixtureList events={data.past} empty="Geen recente uitslagen." label="Gespeelde wedstrijden" compact />
              </div>
              <div className="sport-block">
                <SectionTitle>Komend</SectionTitle>
                <FixtureList events={data.upcoming} empty="Geen geplande wedstrijden in deze periode." label="Komende wedstrijden" compact />
              </div>
              <div className="sport-block sport-standings">
                <SectionTitle aside={data.standings && <span className="section-aside">{isNba ? data.standings.name.replace("Western Conference", "Westen").replace("Eastern Conference", "Oosten") : "Top 5"}</span>}>
                  Stand
                </SectionTitle>
                {data.standings
                  ? <StandingsTable group={data.standings} isNba={isNba} compact />
                  : <p className="empty-state">Stand momenteel niet beschikbaar.</p>}
              </div>
            </div>
            {isNba && data.players.length > 0 && (
              <div className="sport-block sport-players">
                <SectionTitle>Belgen in de NBA · laatste wedstrijd</SectionTitle>
                <PlayerLines players={data.players} />
              </div>
            )}
          </>
        ) : (
          <ResourceState loading={resource.loading || resource.data?.league.id !== league} reserve="sport-widget" empty="Sportgegevens zijn momenteel niet beschikbaar." />
        )}
      </>
    </Panel>
  );
}

function EconomySummary() {
  const economics = useLiveResource<EconomicData>("/api/economy", 2 * 60 * 1000, "/api/economy?refresh=1");
  const finance = useLiveResource<FinanceData>("/api/finance", 60 * 60 * 1000, "/api/finance?refresh=1");
  const data = economics.data;
  const deposit = data?.policyRates?.rates.find((rate) => rate.id === "deposit") ?? null;
  const usd = finance.data?.rates.USD;
  const economicsLoading = economics.loading && !data;
  return (
    <Panel
      title="Economie"
      eyebrow="Markten & indicatoren"
      icon="chart"
      className="economy-summary"
      resource={economics as LiveResource<unknown>}
      keepContentOnError
      moreHref="/economie"
      moreLabel="Alle economische data"
    >
      <ImieCard data={data} loading={economicsLoading} />
      <ImieChart compact defaultRange="1m" />
      <div className="metric-grid compact">
        {deposit ? <PolicyRateCard rate={deposit} compact /> : <MetricCard title="ECB-depositorente" metric={null} compact loading={economicsLoading} />}
        <MetricCard title="Inflatie België" metric={data?.belgiumInflation ?? null} compact loading={economicsLoading} />
        <MetricCard title="Inflatie eurozone" metric={data?.euroAreaInflation ?? null} compact loading={economicsLoading} />
        <article className="metric-card">
          <header className="metric-head"><h4>EUR/USD</h4></header>
          {usd !== undefined
            ? <><p className="metric-value">{formatNumber(usd, 4)}</p><p className="metric-period">ECB-referentiekoers</p></>
            : finance.loading && !finance.data
              ? <ResourceState loading lines={2} reserve="metric-compact" empty="" />
              : <p className="empty-state">Momenteel niet beschikbaar</p>}
        </article>
      </div>
    </Panel>
  );
}

function OptionalPanels() {
  const home = useLiveResource<HomeData>("/api/home-assistant", 5 * 60 * 1000, "/api/home-assistant?refresh=1");
  const projects = useLiveResource<Project[]>("/api/projects", 30 * 60 * 1000, "/api/projects?refresh=1");
  const devices = home.data?.devices ?? [];
  const projectList = projects.data ?? [];
  // Optional integrations outside the core product scope stay hidden until they are configured.
  const showHome = home.data !== null || (home.error !== null && !home.notConfigured);
  const showProjects = projectList.length > 0 || projects.error !== null;
  if (!showHome && !showProjects) return null;
  return (
    <>
      {showHome && (
        <Panel title="Thuis, verbonden" eyebrow="Slim huis" icon="home" className="optional-panel" resource={home}>
          {devices.length ? (
            <ul className="device-list">
              {devices.slice(0, 6).map((device) => (
                <li key={device.name}><span>{device.name}</span><strong>{device.state}</strong></li>
              ))}
            </ul>
          ) : (
            <ResourceState loading={home.loading} empty="Koppel Home Assistant om je toestellen te zien." />
          )}
        </Panel>
      )}
      {showProjects && (
        <Panel title="Door jou gemaakt" eyebrow="Persoonlijke projecten" icon="grid" className="optional-panel" resource={projects} refreshable={false}>
          {projectList.length ? (
            <ul className="link-list">
              {projectList.slice(0, 4).map((project) => (
                <li key={project.url}>
                  <a href={project.url} target="_blank" rel="noreferrer"><strong>{project.name}</strong><small>{project.description ?? "Persoonlijk project"}</small></a>
                </li>
              ))}
            </ul>
          ) : (
            <ResourceState loading={projects.loading} empty="Hier komen je projectlinks." />
          )}
        </Panel>
      )}
    </>
  );
}

export function Dashboard(props: PageProps) {
  const now = useClock();
  const greeting = now.getHours() < 12 ? "Goedemorgen" : now.getHours() < 18 ? "Goedemiddag" : "Goedenavond";
  const date = useMemo(() => {
    const text = new Intl.DateTimeFormat(LOCALE, { weekday: "long", day: "numeric", month: "long" }).format(now);
    return text.charAt(0).toUpperCase() + text.slice(1);
  }, [now]);
  const twoColumns = useMediaQuery("(min-width: 1024px)");
  const threeColumns = useMediaQuery("(min-width: 1600px)");
  const weather = <WeatherPanel />;
  const agenda = <AgendaPanel />;
  const tasks = <TasksPanel csrfToken={props.csrfToken} />;
  const newsletter = <NewsletterSummary />;
  const fpl = <FplPanel />;
  const sport = <SportWidget />;
  const economy = <EconomySummary />;
  const health = <HealthPanel />;
  const garmin = <GarminPanel />;
  const reading = <ReadingNowPanel />;
  const duolingo = <DuolingoPanel />;
  const vehicle = <VehiclePanel />;
  const optional = <OptionalPanels />;
  return (
    <AppShell {...props} wide title={`${greeting}.`} intro={<p>{date} · {formatTime(now)}</p>}>
      {/* Wide screens: two independent columns, reading material on the left and today's
          glanceable items on the right. Narrower: one column in the order you check things
          (today first), rendered in that order so VoiceOver and Tab follow what you see. */}
      {threeColumns ? (
        /* Large screens (27 inch): reading material left, other follow-ups in the middle,
           today's glanceable items right. */
        <div className="dashboard-columns is-three">
          <div className="dash-column dash-main">
            {newsletter}
            {sport}
            {optional}
          </div>
          <div className="dash-column dash-mid">
            {economy}
            {health}
            {garmin}
            {fpl}
            {reading}
            {duolingo}
            {vehicle}
          </div>
          <div className="dash-column dash-side">
            {weather}
            {agenda}
            {tasks}
          </div>
        </div>
      ) : twoColumns ? (
        <div className="dashboard-columns">
          <div className="dash-column dash-main">
            {newsletter}
            {sport}
            {economy}
            {health}
            {garmin}
            {optional}
          </div>
          <div className="dash-column dash-side">
            {weather}
            {agenda}
            {tasks}
            {fpl}
            {reading}
            {duolingo}
            {vehicle}
          </div>
        </div>
      ) : (
        <div className="dashboard-columns">
          <div className="dash-column">
            {weather}
            {agenda}
            {tasks}
            {newsletter}
            {fpl}
            {sport}
            {economy}
            {health}
            {garmin}
            {reading}
            {duolingo}
            {vehicle}
            {optional}
          </div>
        </div>
      )}
    </AppShell>
  );
}
