// Data from ESPN's public soccer API: no key, live scores, stats, events, lineups and tables.
import type {
  Comment,
  FormGame,
  Lineup,
  Match,
  MatchDetail,
  MatchEvent,
  MatchState,
  Player,
  Side,
  StandingRow,
  StatLine,
  Shot,
  Team,
} from "./types.ts"

const SITE = "https://site.api.espn.com/apis/site/v2/sports/soccer"
const STANDINGS = "https://site.api.espn.com/apis/v2/sports/soccer"

/** What the app reads matches from: ESPN, or the built-in demo. */
export interface Provider {
  scoreboard(leagues: string[], date: Date): Promise<Match[]>
  detail(league: string, id: string): Promise<MatchDetail>
  standings(league: string): Promise<StandingRow[]>
}

type Json = any

async function getJson(url: string, timeoutMs = 10_000): Promise<Json> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: "application/json", "user-agent": "soccer-stats-terminal" },
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${new URL(url).pathname}`)
  }
  return response.json()
}

export function ymd(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}

const num = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""))
  return Number.isFinite(parsed) ? parsed : 0
}

const hex = (value: unknown, fallback: `#${string}`): `#${string}` => {
  const text = String(value ?? "").replace(/^#/, "")
  return /^[0-9a-f]{6}$/i.test(text) ? `#${text.toLowerCase()}` : fallback
}

function team(raw: Json): Team {
  return {
    id: String(raw?.id ?? ""),
    name: raw?.displayName ?? raw?.name ?? "TBD",
    short: raw?.shortDisplayName ?? raw?.displayName ?? "TBD",
    abbr: raw?.abbreviation ?? "???",
    color: hex(raw?.color, "#64748b"),
    altColor: hex(raw?.alternateColor, "#e2e8f0"),
    logo: raw?.logo ?? raw?.logos?.[0]?.href ?? "",
  }
}

function side(raw: Json): Side {
  const record = raw?.records?.[0]?.summary ?? raw?.record?.[0]?.summary ?? ""
  return {
    team: team(raw?.team),
    score: raw?.score === undefined || raw?.score === "" ? null : num(raw.score),
    form: raw?.form ?? "",
    record,
    shootout: raw?.shootoutScore === undefined ? null : num(raw.shootoutScore),
  }
}

function statusOf(raw: Json): { state: MatchState; status: string; detail: string; clock: number; period: number } {
  const type = raw?.type ?? {}
  const state: MatchState = type.state === "in" || type.state === "post" ? type.state : "pre"
  const name: string = type.name ?? ""
  let status: string
  if (state === "in") {
    status = name === "STATUS_HALFTIME" ? "HT" : raw?.displayClock || type.shortDetail || "LIVE"
  } else if (state === "post") {
    status = type.shortDetail || "FT"
  } else {
    status = name === "STATUS_POSTPONED" ? "PPD" : name === "STATUS_CANCELED" ? "CANC" : ""
  }
  return { state, status, detail: type.description ?? type.detail ?? "", clock: num(raw?.clock), period: num(raw?.period) }
}

function kindOf(type: string, text: string, flags: Json = {}): MatchEvent["kind"] {
  const t = `${type} ${text}`.toLowerCase()
  if (flags.ownGoal || t.includes("own goal") || t.includes("own-goal")) return "own-goal"
  if (t.includes("penalty") && (t.includes("miss") || t.includes("saved"))) return "penalty-miss"
  if (flags.penaltyKick && flags.scoringPlay) return "penalty-goal"
  if (t.includes("penalty") && (t.includes("scored") || t.includes("goal"))) return "penalty-goal"
  if (flags.scoringPlay || t.startsWith("goal")) return "goal"
  if (t.includes("second yellow")) return "second-yellow"
  if (flags.redCard || t.includes("red")) return "red"
  if (flags.yellowCard || t.includes("yellow")) return "yellow"
  if (t.includes("substitution")) return "sub"
  if (t.includes("var")) return "var"
  if (/halftime|kickoff|start-2nd|end-regular|full-time|end-extra|start-extra/.test(t)) return "period"
  return "other"
}

function sideOf(teamId: unknown, home: Team, away: Team): "home" | "away" | null {
  const id = String(teamId ?? "")
  return id === home.id ? "home" : id === away.id ? "away" : null
}

function matchFrom(event: Json, league: string): Match {
  const competition = event.competitions?.[0] ?? {}
  const competitors: Json[] = competition.competitors ?? []
  const homeRaw = competitors.find((c) => c.homeAway === "home") ?? competitors[0]
  const awayRaw = competitors.find((c) => c.homeAway === "away") ?? competitors[1]
  const home = side(homeRaw)
  const away = side(awayRaw)
  const status = statusOf(competition.status ?? event.status)
  const events: MatchEvent[] = (competition.details ?? []).map((detail: Json, index: number): MatchEvent => {
    const athletes: Json[] = detail.athletesInvolved ?? []
    return {
      id: `${event.id}-${index}`,
      kind: kindOf(detail.type?.text ?? "", "", detail),
      minute: detail.clock?.displayValue ?? "",
      clock: num(detail.clock?.value),
      period: 0,
      side: sideOf(detail.team?.id, home.team, away.team),
      player: athletes[0]?.shortName ?? athletes[0]?.displayName ?? "",
      secondary: athletes[1]?.shortName ?? "",
      text: detail.type?.text ?? "",
    }
  })
  return {
    id: String(event.id),
    league,
    date: new Date(event.date),
    ...status,
    statusDetail: status.detail,
    home,
    away,
    venue: competition.venue?.fullName ?? "",
    city: [competition.venue?.address?.city, competition.venue?.address?.country].filter(Boolean).join(", "),
    attendance: num(competition.attendance),
    broadcasts: (competition.broadcasts ?? []).flatMap((b: Json) => b.names ?? []),
    events,
    note: competition.notes?.[0]?.headline ?? "",
  }
}

const STAT_ORDER: [string, string][] = [
  ["possessionPct", "Possession"],
  ["totalShots", "Shots"],
  ["shotsOnTarget", "Shots on target"],
  ["blockedShots", "Blocked shots"],
  ["wonCorners", "Corners"],
  ["saves", "Saves"],
  ["totalPasses", "Passes"],
  ["accuratePasses", "Accurate passes"],
  ["passPct", "Pass accuracy"],
  ["totalCrosses", "Crosses"],
  ["totalLongBalls", "Long balls"],
  ["totalTackles", "Tackles"],
  ["effectiveTackles", "Tackles won"],
  ["interceptions", "Interceptions"],
  ["totalClearance", "Clearances"],
  ["foulsCommitted", "Fouls"],
  ["offsides", "Offsides"],
  ["yellowCards", "Yellow cards"],
  ["redCards", "Red cards"],
]

function statsFrom(boxscore: Json, homeId: string): StatLine[] {
  const teams: Json[] = boxscore?.teams ?? []
  const homeStats = teams.find((t) => String(t.team?.id) === homeId) ?? teams[0]
  const awayStats = teams.find((t) => t !== homeStats)
  if (!homeStats || !awayStats) return []
  const read = (t: Json, key: string) => (t.statistics ?? []).find((s: Json) => s.name === key)
  const lines: StatLine[] = []
  for (const [key, label] of STAT_ORDER) {
    const h = read(homeStats, key)
    const a = read(awayStats, key)
    if (!h || !a) continue
    const percent = key.endsWith("Pct")
    let home = num(h.displayValue)
    let away = num(a.displayValue)
    // ESPN rounds pass accuracy to a tenth; work it out from the counts instead.
    if (key === "passPct") {
      const ratio = (t: Json) => num(read(t, "accuratePasses")?.displayValue) / Math.max(1, num(read(t, "totalPasses")?.displayValue))
      if (read(homeStats, "totalPasses")) {
        home = ratio(homeStats)
        away = ratio(awayStats)
      }
    }
    // ESPN gives most percentages as 0..1 fractions; possession comes as 0..100.
    if (percent && home <= 1 && away <= 1 && key !== "possessionPct") {
      home *= 100
      away *= 100
    }
    lines.push({
      key,
      label,
      home,
      away,
      homeText: percent ? `${Math.round(home)}%` : String(Math.round(home)),
      awayText: percent ? `${Math.round(away)}%` : String(Math.round(away)),
      percent,
    })
  }
  return lines
}

function playerFrom(raw: Json): Player {
  const stat = (name: string) => num((raw.stats ?? []).find((s: Json) => s.name === name)?.value)
  return {
    id: String(raw.athlete?.id ?? ""),
    name: raw.athlete?.displayName ?? "",
    short: raw.athlete?.lastName || raw.athlete?.shortName || raw.athlete?.displayName || "",
    jersey: String(raw.jersey ?? ""),
    position: raw.position?.abbreviation ?? "",
    starter: Boolean(raw.starter),
    formationPlace: num(raw.formationPlace),
    subbedIn: Boolean(raw.subbedIn),
    subbedOut: Boolean(raw.subbedOut),
    goals: stat("totalGoals"),
    assists: stat("goalAssists"),
    yellow: stat("yellowCards"),
    red: stat("redCards"),
    shots: stat("totalShots"),
    shotsOnTarget: stat("shotsOnTarget"),
    saves: stat("saves"),
  }
}

function lineupsFrom(rosters: Json[], homeId: string): { home: Lineup | null; away: Lineup | null } {
  const toLineup = (r: Json | undefined): Lineup | null =>
    r && (r.roster ?? []).length ? { formation: r.formation ?? "", players: r.roster.map(playerFrom) } : null
  const home = rosters.find((r) => String(r.team?.id) === homeId) ?? rosters.find((r) => r.homeAway === "home")
  const away = rosters.find((r) => r !== home)
  return { home: toLineup(home), away: toLineup(away) }
}

const SHOT_TYPES: Record<string, Shot["outcome"]> = {
  "shot-on-target": "on",
  "shot-off-target": "off",
  "shot-blocked": "blocked",
  "shot-hit-woodwork": "off",
}

/** A number the feed may leave out: null when it does. */
function maybeNum(value: unknown): number | null {
  return value === undefined || value === null || value === "" ? null : num(value)
}

function shotsFrom(commentary: Json[], home: Team, away: Team): Shot[] {
  const shots: Shot[] = []
  for (const entry of commentary) {
    const play = entry.play
    if (!play || play.fieldPositionX === undefined) continue
    const type: string = play.type?.type ?? ""
    const outcome = type.startsWith("goal") || type.includes("penalty---scored") ? "goal" : SHOT_TYPES[type]
    if (!outcome) continue
    const teamName: string = play.team?.displayName ?? ""
    const sideName = teamName === home.name ? "home" : teamName === away.name ? "away" : null
    if (!sideName) continue
    shots.push({
      side: sideName,
      x: num(play.fieldPositionX),
      y: num(play.fieldPositionY),
      outcome,
      player: play.participants?.[0]?.athlete?.displayName ?? "",
      minute: play.clock?.displayValue ?? "",
      clock: num(play.clock?.value ?? entry.time?.value),
      text: entry.text ?? "",
      toX: maybeNum(play.fieldPosition2X),
      toY: maybeNum(play.fieldPosition2Y ?? play.goalPositionY),
    })
  }
  return shots
}

function timelineFrom(keyEvents: Json[], home: Team, away: Team): MatchEvent[] {
  return (
    keyEvents
      .map((k: Json): MatchEvent => {
        const people: Json[] = k.participants ?? []
        return {
          id: String(k.id),
          kind: kindOf(k.type?.type ?? "", k.text ?? "", k),
          minute: k.clock?.displayValue ?? "",
          clock: num(k.clock?.value),
          period: num(k.period?.number),
          side: sideOf(k.team?.id, home, away),
          player: people[0]?.athlete?.displayName ?? "",
          secondary: people[1]?.athlete?.displayName ?? "",
          text: k.text ?? k.type?.text ?? "",
        }
      })
      // Delays, drinks breaks and the like aren't worth a line.
      .filter((e) => e.kind !== "other")
  )
}

function standingFrom(entry: Json): StandingRow {
  const stat = (name: string) => (entry.stats ?? []).find((s: Json) => s.name === name)
  const value = (name: string) => num(stat(name)?.value)
  const teamName = typeof entry.team === "string" ? entry.team : (entry.team?.displayName ?? "")
  return {
    rank: value("rank"),
    teamId: String(entry.id ?? entry.team?.id ?? ""),
    team: teamName,
    abbr: entry.team?.abbreviation ?? teamName.slice(0, 3).toUpperCase(),
    played: value("gamesPlayed"),
    won: value("wins"),
    drawn: value("ties"),
    lost: value("losses"),
    goalsFor: value("pointsFor"),
    goalsAgainst: value("pointsAgainst"),
    goalDiff: stat("pointDifferential")?.displayValue ?? "0",
    points: value("points"),
    note: entry.note?.description ?? "",
    noteColor: entry.note?.color ?? "",
  }
}

function standingsFrom(raw: Json): StandingRow[] {
  // Both shapes: the summary's `standings.groups[]` and the standings endpoint's `children[]`.
  const groups: Json[] = raw?.groups ?? raw?.children ?? []
  const rows = groups.flatMap((g: Json) => (g.standings?.entries ?? []).map(standingFrom))
  return rows.sort((a, b) => (a.rank || 999) - (b.rank || 999))
}

function formFrom(lastFive: Json[], teamId: string): FormGame[] {
  const entry = lastFive.find((t) => String(t.team?.id) === teamId)
  return (entry?.events ?? []).map((e: Json) => ({
    result: e.gameResult ?? "",
    score: e.score ?? "",
    opponent: e.opponent?.abbreviation ?? e.opponent?.displayName ?? "",
    atVs: e.atVs ?? "",
    date: new Date(e.gameDate),
  }))
}

export function detailFrom(summary: Json, league: string): MatchDetail {
  const header = summary.header ?? {}
  const event = { id: header.id, date: header.competitions?.[0]?.date, competitions: header.competitions }
  // The summary says which league the match is in, whatever league it was asked for in.
  const match = matchFrom(event, header.league?.slug || league)
  const info = summary.gameInfo ?? {}
  if (!match.venue && info.venue) {
    match.venue = info.venue.fullName ?? ""
    match.city = [info.venue.address?.city, info.venue.address?.country].filter(Boolean).join(", ")
  }
  match.attendance ||= num(info.attendance)
  const timeline = timelineFrom(summary.keyEvents ?? [], match.home.team, match.away.team)
  // The header has no goal details; the key events do.
  match.events = timeline.filter((e) => e.kind !== "period" && e.kind !== "other")
  const commentary: Comment[] = (summary.commentary ?? [])
    .map((c: Json): Comment => ({
      id: String(c.play?.id ?? `seq-${c.sequence}`),
      minute: c.time?.displayValue ?? "",
      text: c.text ?? "",
      kind: c.play?.type?.type ?? "",
      sequence: num(c.sequence),
    }))
    .sort((a: Comment, b: Comment) => b.sequence - a.sequence)
  const lastFive: Json[] = summary.lastFiveGames ?? []
  return {
    match,
    stats: statsFrom(summary.boxscore, match.home.team.id),
    lineups: lineupsFrom(summary.rosters ?? [], match.home.team.id),
    shots: shotsFrom(summary.commentary ?? [], match.home.team, match.away.team),
    commentary,
    timeline,
    standings: standingsFrom(summary.standings),
    form: { home: formFrom(lastFive, match.home.team.id), away: formFrom(lastFive, match.away.team.id) },
    referee: (info.officials ?? []).find((o: Json) => /referee/i.test(o.position?.name ?? o.order ?? ""))?.displayName ?? "",
    videos: (summary.videos ?? [])
      .map((v: Json) => ({ title: v.headline ?? "", url: v.links?.web?.href ?? "", duration: num(v.duration) }))
      .filter((v: { title: string; url: string }) => v.title && /^https:\/\//.test(v.url)),
  }
}

export const espn: Provider = {
  async scoreboard(leagues, date) {
    const day = ymd(date)
    const results = await Promise.allSettled(
      leagues.map(async (league) => {
        const data = await getJson(`${SITE}/${league}/scoreboard?dates=${day}`)
        return (data.events ?? []).map((e: Json) => matchFrom(e, league)) as Match[]
      }),
    )
    const failures = results.filter((r) => r.status === "rejected")
    if (failures.length === results.length && failures.length > 0) {
      throw (failures[0] as PromiseRejectedResult).reason
    }
    return results.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
  },
  async detail(league, id) {
    return detailFrom(await getJson(`${SITE}/${league}/summary?event=${encodeURIComponent(id)}`), league)
  },
  async standings(league) {
    return standingsFrom(await getJson(`${STANDINGS}/${league}/standings`))
  },
}
