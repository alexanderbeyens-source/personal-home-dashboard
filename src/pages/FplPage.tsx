import { useMemo } from "react";
import { AppShell, type PageProps } from "../components/AppShell";
import { Panel, ResourceState } from "../components/Panel";
import { ScrollRegion } from "../components/ScrollRegion";
import {
  FPL_DETAILS_URL,
  FdrLegend,
  FixtureCell,
  FplOverview,
  RankArrow,
  formatCount,
  formatForm,
  formatPrice,
  useMinuteClock,
} from "../components/fpl";
import { useLiveResource } from "../hooks/useLiveResource";
import type { FplDetails, FplTeamFixture, FplTransferPlayer, FplTransferSuggestion } from "../types";

type LineupPlayer = NonNullable<FplDetails["lineup"]>["players"][number];

function rankChange(rank: number, lastRank: number | null) {
  if (!lastRank) return null;
  return rank < lastRank ? "up" : rank > lastRank ? "down" : "same";
}

const byGameweek = (fixtures: FplTeamFixture[], gameweek: number) => fixtures.filter((fixture) => fixture.event === gameweek);

function statusText(player: { status: string; statusLabel: string; chance: number | null }) {
  if (player.status === "a" && (player.chance === null || player.chance >= 100)) return null;
  return `${player.statusLabel.toLowerCase()}${player.chance !== null ? ` ${player.chance}%` : ""}`;
}

function SquadRow({ player, gameweeks }: { player: LineupPlayer; gameweeks: number[] }) {
  const status = statusText(player);
  return (
    <tr className={player.bench ? "is-bench" : undefined}>
      <td className="fpl-col-pos">{player.position}</td>
      <th scope="row" className="fpl-col-player">
        <span className="fpl-name">
          {player.name}
          {player.isCaptain && <><span className="fpl-badge" title="Kapitein" aria-hidden="true">C</span><span className="visually-hidden"> (kapitein)</span></>}
          {player.isViceCaptain && <><span className="fpl-badge is-vice" title="Vicekapitein" aria-hidden="true">V</span><span className="visually-hidden"> (vicekapitein)</span></>}
        </span>
        <small>
          <span className="fpl-pos-inline">{player.position} · </span>{player.team}<span className="fpl-pos-inline"> · {formatPrice(player.price)}</span>
          {status && <span className="fpl-status"> · {status}</span>}
        </small>
        {player.news && <small className="fpl-news">{player.news}</small>}
      </th>
      <td className="num">{formatForm(player.form)}</td>
      <td className="num fpl-col-wide">{formatPrice(player.price)}</td>
      <td className="num fpl-col-wide">{player.gameweekPoints ?? "–"}</td>
      <td className="num fpl-col-wide">{player.totalPoints ?? "–"}</td>
      {gameweeks.map((gameweek) => <td key={gameweek} className="fpl-col-fixture"><FixtureCell fixtures={byGameweek(player.nextFixtures, gameweek)} /></td>)}
    </tr>
  );
}

function SquadTable({ data }: { data: FplDetails }) {
  const lineup = data.lineup;
  if (!lineup) return <p className="empty-state">Er is nog geen opstelling bekend (de eerste deadline is nog niet voorbij).</p>;
  const gameweeks = data.transfers?.gameweeks ?? data.fixtures.gameweeks.slice(0, 3);
  const starters = lineup.players.filter((player) => !player.bench);
  const bench = lineup.players.filter((player) => player.bench);
  const columns = 6 + gameweeks.length;
  return (
    <>
      <ScrollRegion label="Mijn team" className="fpl-table-wrap">
        <table className="fpl-table fpl-squad">
          <thead>
            <tr>
              <th scope="col" className="fpl-col-pos">Pos</th>
              <th scope="col" className="fpl-col-player">Speler</th>
              <th scope="col" className="num" title="Gemiddelde punten per wedstrijd over de laatste 30 dagen">Vorm</th>
              <th scope="col" className="num fpl-col-wide">Prijs</th>
              <th scope="col" className="num fpl-col-wide">GW {lineup.gameweek}</th>
              <th scope="col" className="num fpl-col-wide">Totaal</th>
              {gameweeks.map((gameweek) => <th key={gameweek} scope="col" className="fpl-col-fixture">GW {gameweek}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="fpl-group"><th scope="rowgroup" colSpan={columns}>Basis</th></tr>
            {starters.map((player) => <SquadRow key={player.id} player={player} gameweeks={gameweeks} />)}
          </tbody>
          {bench.length > 0 && (
            <tbody>
              <tr className="fpl-group"><th scope="rowgroup" colSpan={columns}>Bank</th></tr>
              {bench.map((player) => <SquadRow key={player.id} player={player} gameweeks={gameweeks} />)}
            </tbody>
          )}
        </table>
      </ScrollRegion>
      <div className="fpl-panel-foot">
        <FdrLegend />
        <p className="fpl-meta">Vorm = gemiddelde punten per wedstrijd over de laatste 30 dagen. C = kapitein, V = vicekapitein.</p>
        {lineup.activeChip && <p className="fpl-meta">Chip: {lineup.activeChip}</p>}
      </div>
    </>
  );
}

function TransferPlayer({ player, role }: { player: FplTransferPlayer; role: "in" | "out" }) {
  const status = statusText(player);
  return (
    <div className={`fpl-transfer-player is-${role}`}>
      <small className="fpl-transfer-role">{role === "in" ? "In" : "Uit"}</small>
      <strong>{player.name}</strong>
      <small>{player.team} · {player.position} · {formatPrice(player.price)} · vorm {formatForm(player.form)}</small>
      {status && <small className="fpl-status">{status}</small>}
    </div>
  );
}

function TransferItem({ item, gameweeks }: { item: FplTransferSuggestion; gameweeks: number[] }) {
  return (
    <li className={`fpl-transfer is-${item.kind}`}>
      <div className="fpl-transfer-swap">
        {item.out && (
          <>
            <TransferPlayer player={item.out} role="out" />
            <span className="fpl-transfer-arrow" aria-hidden="true">→</span>
          </>
        )}
        <TransferPlayer player={item.in} role="in" />
      </div>
      <div className="fpl-transfer-fixtures" aria-label={`Komende wedstrijden van ${item.in.name}`}>
        {gameweeks.map((gameweek) => <FixtureCell key={gameweek} fixtures={byGameweek(item.in.fixtures, gameweek)} />)}
      </div>
      <p className="fpl-transfer-reason">{item.reason}</p>
    </li>
  );
}

function Transfers({ data }: { data: FplDetails }) {
  const transfers = data.transfers;
  if (!transfers) return <p className="empty-state">Geen volgende speelronde of geen opstelling bekend: nog geen suggesties.</p>;
  const team = transfers.items.filter((item) => item.kind === "team");
  const general = transfers.items.filter((item) => item.kind === "algemeen");
  return (
    <>
      <div className="fpl-transfer-groups">
        <section aria-labelledby="fpl-transfers-team">
          <h3 id="fpl-transfers-team" className="fpl-subtitle">Voor jouw team <span>{team.length}</span></h3>
          {team.length
            ? <ol className="fpl-transfers">{team.map((item) => <TransferItem key={item.in.id} item={item} gameweeks={transfers.gameweeks} />)}</ol>
            : <p className="empty-state">Geen duidelijke verbetering binnen je budget. Je team staat er goed voor.</p>}
        </section>
        <section aria-labelledby="fpl-transfers-general">
          <h3 id="fpl-transfers-general" className="fpl-subtitle">Algemeen in vorm <span>{general.length}</span></h3>
          {general.length
            ? <ol className="fpl-transfers">{general.map((item) => <TransferItem key={item.in.id} item={item} gameweeks={transfers.gameweeks} />)}</ol>
            : <p className="empty-state">Geen algemene suggesties.</p>}
        </section>
      </div>
      <p className="fpl-meta">
        Vooruitzicht = vorm × gemiddelde fixturefactor over GW {transfers.gameweeks[0]}–{transfers.gameweeks[transfers.gameweeks.length - 1]} × speelkans.
        Budget = huidige prijs van de speler die eruit gaat{transfers.bank !== null ? ` + ${formatPrice(transfers.bank)} in de bank` : ""}; je echte verkoopprijs kan lager zijn. Elke suggestie staat op zichzelf.
      </p>
    </>
  );
}

function FixtureGrid({ data }: { data: FplDetails }) {
  const ownClubs = useMemo(() => new Set(data.lineup?.players.map((player) => player.team) ?? []), [data.lineup]);
  // Easiest run first: average FDR over the shown gameweeks, a blank gameweek counting as 5.
  const rows = useMemo(() => data.fixtures.teams
    .map((team) => {
      const difficulties = team.cells.map((cell) => (cell.length ? cell.reduce((sum, fixture) => sum + fixture.difficulty, 0) / cell.length : 5));
      return { team, average: difficulties.length ? difficulties.reduce((sum, value) => sum + value, 0) / difficulties.length : 0 };
    })
    .sort((a, b) => a.average - b.average || a.team.shortName.localeCompare(b.team.shortName)), [data.fixtures.teams]);
  return (
    <>
      <ScrollRegion label="Fixtures per club" className="fpl-table-wrap">
        <table className="fpl-table fpl-grid">
          <thead>
            <tr>
              <th scope="col">Club</th>
              <th scope="col" className="num" title="Gemiddelde moeilijkheid; een speelronde zonder wedstrijd telt als 5">Gem.</th>
              {data.fixtures.gameweeks.map((id) => <th key={id} scope="col" className="fpl-col-fixture">GW {id}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ team, average }) => (
              <tr key={team.id} className={ownClubs.has(team.shortName) ? "is-own" : undefined}>
                <th scope="row" title={team.name}>{team.shortName}{ownClubs.has(team.shortName) && <><span className="fpl-own-dot" title="Speler in je team" aria-hidden="true" /><span className="visually-hidden"> (speler in je team)</span></>}</th>
                <td className="num">{average.toLocaleString("nl-BE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td>
                {team.cells.map((cell, index) => <td key={data.fixtures.gameweeks[index]} className="fpl-col-fixture"><FixtureCell fixtures={cell} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <div className="fpl-panel-foot">
        <FdrLegend />
        <p className="fpl-meta">Gesorteerd van makkelijkst naar moeilijkst programma. Gem. = gemiddelde moeilijkheid; een speelronde zonder wedstrijd telt als 5. <span className="fpl-own-dot" aria-hidden="true" /> = club met een speler in je team.</p>
      </div>
    </>
  );
}

export function FplPage(props: PageProps) {
  const resource = useLiveResource<FplDetails>(FPL_DETAILS_URL, 2 * 60 * 1000, `${FPL_DETAILS_URL}?refresh=1`, { keep: true });
  const now = useMinuteClock();
  const data = resource.data;
  const league = data?.league ?? null;

  return (
    <AppShell {...props} wide title="FPL" intro={<p>Fantasy Premier League · tijden in Belgische tijd.</p>}>
      {data?.warnings.length ? <div className="notice-list" role="status">{data.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div> : null}
      <div className="page-grid fpl-page">
        <Panel title="Overzicht" eyebrow={data?.team.name ?? "Fantasy Premier League"} icon="trophy" className="span-4" resource={resource} stale={data?.stale}>
          {data ? <FplOverview data={data} now={now} /> : resource.notConfigured
            ? <p className="empty-state">Stel FPL_TEAM_ID in op de server om je team te zien.</p>
            : resource.error ? <p className="empty-state">FPL tijdelijk niet beschikbaar.</p>
            : <ResourceState loading={resource.loading} empty="FPL tijdelijk niet beschikbaar." />}
        </Panel>

        {data && (
          <Panel title="Kapiteinsuggestie" eyebrow={data.captainGameweek ? `GW ${data.captainGameweek}` : undefined} icon="flame" className="span-4" resource={resource} stale={data.stale} refreshable={false}>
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
          <Panel title={league?.name ?? "Mini-league"} eyebrow="Mini-league" icon="trophy" className="span-4" resource={resource} stale={data.stale} refreshable={false}>
            {league && league.standings.length ? (
              <ScrollRegion label="Mini-league" className="fpl-table-wrap">
                <table className="fpl-table fpl-league">
                  <thead><tr><th scope="col">#</th><th scope="col">Team</th><th scope="col" className="num">GW</th><th scope="col" className="num">Totaal</th></tr></thead>
                  <tbody>
                    {league.standings.map((row) => (
                      <tr key={`${row.rank}-${row.entryName}`} className={row.isMe ? "is-me" : undefined} aria-current={row.isMe ? "true" : undefined}>
                        <td className="fpl-rank">{row.rank} <RankArrow change={rankChange(row.rank, row.lastRank)} /></td>
                        <td><strong>{row.entryName}</strong><small>{row.playerName}</small></td>
                        <td className="num">{row.eventTotal}</td>
                        <td className="num">{formatCount(row.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            ) : (
              <p className="empty-state">{!league ? "Geen mini-league gevonden." : league.available ? "Nog geen klassement." : "Klassement tijdelijk niet beschikbaar."}</p>
            )}
          </Panel>
        )}

        {data && (
          <Panel title="Mijn team" eyebrow={data.lineup?.label} icon="grid" className="span-7" resource={resource} stale={data.stale} refreshable={false}>
            <SquadTable data={data} />
          </Panel>
        )}

        {data && (
          <Panel title="Transfersuggesties" eyebrow={data.transfers ? `Voor GW ${data.transfers.gameweek}` : undefined} icon="chart" className="span-5" resource={resource} stale={data.stale} refreshable={false}>
            <Transfers data={data} />
          </Panel>
        )}

        {data && data.fixtures.gameweeks.length > 0 && (
          <Panel title="Fixtures" eyebrow={`Komende ${data.fixtures.gameweeks.length} speelrondes`} icon="calendar" className="span-12" resource={resource} stale={data.stale} refreshable={false}>
            <FixtureGrid data={data} />
          </Panel>
        )}
      </div>
    </AppShell>
  );
}
