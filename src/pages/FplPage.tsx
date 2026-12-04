import { AppShell, type PageProps } from "../components/AppShell";
import { Panel, ResourceState } from "../components/Panel";
import { FPL_DETAILS_URL, FixtureChip, FplOverview, RankArrow, formatCount, useMinuteClock } from "../components/fpl";
import { useLiveResource } from "../hooks/useLiveResource";
import type { FplDetails } from "../types";

function rankChange(rank: number, lastRank: number | null) {
  if (!lastRank) return null;
  return rank < lastRank ? "up" : rank > lastRank ? "down" : "same";
}

export function FplPage(props: PageProps) {
  const resource = useLiveResource<FplDetails>(FPL_DETAILS_URL, 2 * 60 * 1000, `${FPL_DETAILS_URL}?refresh=1`);
  const now = useMinuteClock();
  const data = resource.data;
  const starters = data?.lineup?.players.filter((player) => !player.bench) ?? [];
  const bench = data?.lineup?.players.filter((player) => player.bench) ?? [];
  const leagues = data ? [...data.leagues].sort((a, b) => Number(b.isMain) - Number(a.isMain)) : [];

  return (
    <AppShell {...props} title="FPL" intro={<p>Fantasy Premier League · tijden in Belgische tijd.</p>}>
      {data?.warnings.length ? <div className="notice-list" role="status">{data.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div> : null}
      <div className="page-grid">
        <Panel title="Overzicht" eyebrow={data?.team.name ?? "Fantasy Premier League"} icon="trophy" className="span-4" resource={resource} stale={data?.stale}>
          {data ? <FplOverview data={data} now={now} /> : resource.notConfigured
            ? <p className="empty-state">Stel FPL_TEAM_ID in op de server om je team te zien.</p>
            : resource.error ? <p className="empty-state">FPL tijdelijk niet beschikbaar.</p>
            : <ResourceState loading={resource.loading} empty="FPL tijdelijk niet beschikbaar." />}
        </Panel>

        {data && (
          <Panel title="Kapiteinsuggestie" eyebrow={data.captainGameweek ? `GW ${data.captainGameweek}` : undefined} icon="flame" className="span-8" resource={resource} stale={data.stale}>
            {data.captains.length ? (
              <ol className="fpl-captains">
                {data.captains.map((captain, index) => (
                  <li key={captain.id}>
                    <span className="fpl-captain-rank">{index + 1}</span>
                    <div>
                      <strong>{captain.name}</strong>
                      <p>{captain.reason}</p>
                    </div>
                    <span className="fpl-captain-score" title="Kapiteinscore: vorm × fixturefactor × speelkans">{captain.score.toLocaleString("nl-BE")}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="empty-state">{data.captainGameweek ? "Geen geschikte kapiteinskandidaten in je team voor deze speelronde." : "Geen speelronde gepland."}</p>
            )}
            <p className="fpl-meta">Score = vorm × fixturefactor × speelkans. Spelers onder 50% speelkans tellen niet mee.</p>
          </Panel>
        )}

        {data && (
          <Panel title="Mijn team" eyebrow={data.lineup?.label} icon="grid" className="span-8" resource={resource} stale={data.stale}>
            {data.lineup ? (
              <>
                <ul className="fpl-lineup">
                  {[...starters, ...bench].map((player, index) => (
                    <li key={player.id} className={player.bench ? "is-bench" : ""}>
                      {index === starters.length && <span className="fpl-bench-label">Bank</span>}
                      <span className="fpl-pos">{player.position}</span>
                      <div className="fpl-player">
                        <strong>
                          {player.name}
                          {player.isCaptain && <span className="fpl-badge" title="Kapitein">C</span>}
                          {player.isViceCaptain && <span className="fpl-badge is-vice" title="Vicekapitein">V</span>}
                        </strong>
                        <small>{player.team}{player.status !== "a" ? ` · ${player.statusLabel.toLowerCase()}${player.chance !== null ? ` (${player.chance}%)` : ""}` : ""}</small>
                      </div>
                      <div className="fpl-fixtures" aria-label={`Komende tegenstanders van ${player.name}`}>
                        {player.nextFixtures.length ? player.nextFixtures.map((fixture, fixtureIndex) => <FixtureChip key={`${fixture.event}-${fixtureIndex}`} fixture={fixture} />) : <small>Geen wedstrijden</small>}
                      </div>
                    </li>
                  ))}
                </ul>
                {data.lineup.activeChip && <p className="fpl-meta">Chip: {data.lineup.activeChip}</p>}
              </>
            ) : (
              <p className="empty-state">Er is nog geen opstelling bekend (de eerste deadline is nog niet voorbij).</p>
            )}
          </Panel>
        )}

        {data && (
          <Panel title="Blessures en twijfels" icon="heart" className="span-4" resource={resource} stale={data.stale}>
            {data.injuries.length ? (
              <ul className="fpl-injuries">
                {data.injuries.map((player) => (
                  <li key={player.id}>
                    <strong>{player.name}</strong> <small>{player.team}{player.bench ? " · bank" : ""}</small>
                    <span className="fpl-status">{player.statusLabel}{player.chance !== null ? ` · ${player.chance}% kans om te spelen` : ""}</span>
                    {player.news && <small className="fpl-news">{player.news}</small>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-state">Geen blessures of twijfels in je team.</p>
            )}
          </Panel>
        )}

        {data && leagues.map((league) => (
          <Panel key={league.id} title={league.name} eyebrow={league.isMain ? "Hoofd-mini-league" : "Mini-league"} icon="trophy" className="span-6" resource={resource} stale={data.stale}>
            {league.standings.length ? (
              <div className="fpl-table-wrap">
                <table className="fpl-table">
                  <thead><tr><th scope="col">#</th><th scope="col">Team</th><th scope="col">GW</th><th scope="col">Totaal</th></tr></thead>
                  <tbody>
                    {league.standings.map((row) => (
                      <tr key={`${row.rank}-${row.entryName}`} className={row.isMe ? "is-me" : ""} aria-current={row.isMe ? "true" : undefined}>
                        <td>{row.rank} <RankArrow change={rankChange(row.rank, row.lastRank)} /></td>
                        <td><strong>{row.entryName}</strong><small>{row.playerName}</small></td>
                        <td>{row.eventTotal}</td>
                        <td>{formatCount(row.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="empty-state">{league.available ? "Nog geen klassement." : "Klassement tijdelijk niet beschikbaar."}</p>
            )}
          </Panel>
        ))}

        {data && data.fixtures.gameweeks.length > 0 && (
          <Panel title="Fixtures" eyebrow={`Komende ${data.fixtures.gameweeks.length} speelrondes`} icon="calendar" className="span-12" resource={resource} stale={data.stale}>
            <div className="fpl-table-wrap">
              <table className="fpl-table fpl-grid">
                <thead>
                  <tr><th scope="col">Team</th>{data.fixtures.gameweeks.map((id) => <th key={id} scope="col">GW {id}</th>)}</tr>
                </thead>
                <tbody>
                  {data.fixtures.teams.map((team) => (
                    <tr key={team.id}>
                      <th scope="row" title={team.name}>{team.shortName}</th>
                      {team.cells.map((cell, index) => (
                        <td key={data.fixtures.gameweeks[index]}>
                          {cell.length ? cell.map((fixture, fixtureIndex) => <FixtureChip key={fixtureIndex} fixture={fixture} />) : <span className="fpl-blank">–</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="fpl-meta">Kleur volgens moeilijkheid (FDR): 1–2 groen, 3 grijs, 4 oranje, 5 rood. T = thuis, U = uit.</p>
          </Panel>
        )}
      </div>
    </AppShell>
  );
}
