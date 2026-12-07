// A simulated match day, run at 30x speed: for trying the live view when nothing is on, and for tests.
import type { Provider } from "./api.ts"
import type { Comment, Lineup, Match, MatchDetail, MatchEvent, Shot, StandingRow, StatLine, Team } from "./types.ts"

const logo = (id: number) => `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png`
const team = (id: number, name: string, abbr: string, color: `#${string}`, altColor: `#${string}`): Team => ({
  id: String(id),
  name,
  short: name,
  abbr,
  color,
  altColor,
  logo: logo(id),
})

const TEAMS = {
  ars: team(359, "Arsenal", "ARS", "#e20520", "#ffffff"),
  mci: team(382, "Manchester City", "MCI", "#99c5ea", "#ffffff"),
  liv: team(364, "Liverpool", "LIV", "#d11317", "#ffffff"),
  che: team(363, "Chelsea", "CHE", "#144992", "#ffffff"),
  rma: team(86, "Real Madrid", "RMA", "#ffffff", "#00529f"),
  bar: team(83, "Barcelona", "BAR", "#a50044", "#004d98"),
}

interface Script {
  minute: number
  kind: MatchEvent["kind"]
  side: "home" | "away"
  player: string
  secondary?: string
  x?: number
  y?: number
}

/** The live match's story: what happens at each minute. */
const SCRIPT: Script[] = [
  { minute: 12, kind: "goal", side: "home", player: "B. Saka", secondary: "M. Ødegaard", x: 88, y: 40 },
  { minute: 24, kind: "yellow", side: "away", player: "Rodri" },
  { minute: 38, kind: "goal", side: "away", player: "E. Haaland", secondary: "K. De Bruyne", x: 94, y: 52 },
  { minute: 61, kind: "goal", side: "home", player: "K. Havertz", secondary: "D. Rice", x: 91, y: 47 },
  { minute: 64, kind: "sub", side: "away", player: "J. Doku", secondary: "J. Grealish" },
  { minute: 67, kind: "red", side: "away", player: "M. Kovačić" },
  { minute: 72, kind: "yellow", side: "home", player: "D. Rice" },
  { minute: 78, kind: "goal", side: "home", player: "G. Martinelli", secondary: "B. Saka", x: 85, y: 33 },
  { minute: 84, kind: "goal", side: "away", player: "P. Foden", x: 79, y: 60 },
]

const MISSES: Shot[] = [
  [5, "home", 82, 30, "off"],
  [9, "away", 77, 55, "on"],
  [15, "home", 90, 62, "blocked"],
  [19, "home", 75, 45, "on"],
  [27, "away", 85, 40, "off"],
  [33, "home", 70, 50, "off"],
  [44, "away", 88, 66, "on"],
  [50, "home", 92, 44, "on"],
  [55, "away", 73, 35, "blocked"],
  [58, "home", 86, 58, "off"],
  [70, "home", 80, 49, "on"],
  [75, "away", 90, 50, "off"],
  [82, "home", 94, 52, "on"],
  [88, "away", 76, 42, "off"],
].map((row, i): Shot => {
  const [minute, side, x, y, outcome] = row as [number, "home" | "away", number, number, Shot["outcome"]]
  const names = side === "home" ? ["B. Saka", "M. Ødegaard", "K. Havertz", "D. Rice"] : ["E. Haaland", "P. Foden", "K. De Bruyne"]
  const player = names[i % names.length]!
  const team = side === "home" ? "Arsenal" : "Manchester City"
  const where =
    y < 42 ? "the left side of the box" : y > 58 ? "the right side of the box" : x < 80 ? "outside the box" : "the centre of the box"
  const text =
    outcome === "on"
      ? `Attempt saved. ${player} (${team}) shot from ${where} is saved in the centre of the goal.`
      : outcome === "blocked"
        ? `Attempt blocked. ${player} (${team}) shot from ${where} is blocked.`
        : `Attempt missed. ${player} (${team}) shot from ${where} misses to the ${y < 50 ? "left" : "right"}.`
  // Saves stop on the line, misses go past a post, blocks stop a few yards out.
  const [toX, toY] =
    outcome === "on" ? [99, 48 + (i % 3) * 2] : outcome === "blocked" ? [Math.min(97, x + 5), y + (50 - y) * 0.2] : [100, y < 50 ? 41 : 59]
  return { minute: `${minute}'`, side, x, y, outcome, player, clock: minute * 60, text, toX, toY }
})

/** Demo time: the live match starts at 8' and runs a minute every two seconds. */
let startedAt = Date.now()
const MINUTE_MS = 2000
const START_MINUTE = 8

export function resetDemo(at = Date.now()): void {
  startedAt = at
}

function liveMinute(): number {
  return Math.min(95, START_MINUTE + Math.floor((Date.now() - startedAt) / MINUTE_MS))
}

function sideFor(t: Team, score: number | null, form: string): Match["home"] {
  return { team: t, score, form, record: "", shootout: null }
}

function toEvent(s: Script, i: number): MatchEvent {
  return {
    id: `demo-${i}`,
    kind: s.kind,
    minute: `${s.minute}'`,
    clock: s.minute * 60,
    period: s.minute > 45 ? 2 : 1,
    side: s.side,
    player: s.player,
    secondary: s.secondary ?? "",
    text: "",
  }
}

function liveMatch(): Match {
  const minute = liveMinute()
  const happened = SCRIPT.map(toEvent).filter((e) => e.clock / 60 <= minute)
  const goals = (side: "home" | "away") => happened.filter((e) => e.side === side && e.kind === "goal").length
  const finished = minute >= 95
  const halftime = minute >= 46 && minute < 48
  const shown = minute > 90 ? `90'+${minute - 90}'` : `${minute}'`
  return {
    id: "demo-live",
    league: "eng.1",
    date: new Date(startedAt - START_MINUTE * 60_000),
    state: finished ? "post" : "in",
    status: finished ? "FT" : halftime ? "HT" : shown,
    statusDetail: finished ? "Full Time" : halftime ? "Halftime" : minute > 45 ? "Second Half" : "First Half",
    clock: Math.min(minute, 90) * 60,
    period: minute > 45 ? 2 : 1,
    home: sideFor(TEAMS.ars, goals("home"), "WWDWL"),
    away: sideFor(TEAMS.mci, goals("away"), "WLWWD"),
    venue: "Emirates Stadium",
    city: "London, England",
    attendance: 60_383,
    broadcasts: ["Demo TV"],
    events: happened.filter((e) => e.kind !== "sub"),
    note: "",
  }
}

function otherMatches(): Match[] {
  const base = (id: string, home: Team, away: Team, league: string): Match => ({
    id,
    league,
    date: new Date(),
    state: "pre",
    status: "",
    statusDetail: "Scheduled",
    clock: 0,
    period: 0,
    home: sideFor(home, null, "WDWWW"),
    away: sideFor(away, null, "LWWDW"),
    venue: "",
    city: "",
    attendance: 0,
    broadcasts: [],
    events: [],
    note: "",
  })
  // Kicks off after 40 seconds, then plays out goalless and lively.
  const soon = base("demo-soon", TEAMS.liv, TEAMS.che, "eng.1")
  soon.date = new Date(startedAt + 40_000)
  soon.venue = "Anfield"
  if (Date.now() >= soon.date.getTime()) {
    const minute = Math.min(90, 1 + Math.floor((Date.now() - soon.date.getTime()) / MINUTE_MS))
    Object.assign(soon, { state: "in", status: `${minute}'`, statusDetail: "First Half", clock: minute * 60, period: 1 })
    soon.home.score = 0
    soon.away.score = 0
  }
  const done = base("demo-ft", TEAMS.rma, TEAMS.bar, "esp.1")
  Object.assign(done, { state: "post", status: "FT", statusDetail: "Full Time", clock: 5400, period: 2, venue: "Santiago Bernabéu" })
  done.date = new Date(Date.now() - 3 * 3_600_000)
  done.home.score = 2
  done.away.score = 2
  done.events = [
    { id: "f1", kind: "goal", minute: "17'", clock: 1020, period: 1, side: "home", player: "K. Mbappé", secondary: "", text: "" },
    { id: "f2", kind: "goal", minute: "29'", clock: 1740, period: 1, side: "away", player: "Lamine Yamal", secondary: "", text: "" },
    { id: "f3", kind: "goal", minute: "66'", clock: 3960, period: 2, side: "away", player: "R. Lewandowski", secondary: "", text: "" },
    {
      id: "f4",
      kind: "penalty-goal",
      minute: "89'",
      clock: 5340,
      period: 2,
      side: "home",
      player: "Vinícius Júnior",
      secondary: "",
      text: "",
    },
  ]
  return [soon, done]
}

function stats(match: Match): StatLine[] {
  const m = Math.max(1, match.clock / 60)
  const line = (key: string, label: string, home: number, away: number, percent = false): StatLine => ({
    key,
    label,
    home,
    away,
    percent,
    homeText: percent ? `${Math.round(home)}%` : String(Math.round(home)),
    awayText: percent ? `${Math.round(away)}%` : String(Math.round(away)),
  })
  const reds = match.events.filter((e) => e.kind === "red" && e.side === "away").length
  const possession = 48 + Math.sin(m / 9) * 6 + reds * 6
  const shots = (side: "home" | "away") =>
    MISSES.filter((s) => s.side === side && Number.parseInt(s.minute) <= m).length + (match[side].score ?? 0)
  const onTarget = (side: "home" | "away") =>
    MISSES.filter((s) => s.side === side && s.outcome === "on" && Number.parseInt(s.minute) <= m).length + (match[side].score ?? 0)
  return [
    line("possessionPct", "Possession", possession, 100 - possession, true),
    line("totalShots", "Shots", shots("home"), shots("away")),
    line("shotsOnTarget", "Shots on target", onTarget("home"), onTarget("away")),
    line("wonCorners", "Corners", Math.floor(m / 11), Math.floor(m / 15)),
    line("saves", "Saves", onTarget("away") - (match.away.score ?? 0), onTarget("home") - (match.home.score ?? 0)),
    line("totalPasses", "Passes", Math.round(m * 5.6), Math.round(m * 5.1)),
    line("passPct", "Pass accuracy", 87, 85, true),
    line("totalTackles", "Tackles", Math.floor(m / 5), Math.floor(m / 4.5)),
    line("foulsCommitted", "Fouls", Math.floor(m / 9), Math.floor(m / 7)),
    line("offsides", "Offsides", Math.floor(m / 30), Math.floor(m / 25)),
    line(
      "yellowCards",
      "Yellow cards",
      match.events.filter((e) => e.kind === "yellow" && e.side === "home").length,
      match.events.filter((e) => e.kind === "yellow" && e.side === "away").length,
    ),
    line("redCards", "Red cards", 0, reds),
  ]
}

function lineup(formation: string, names: [string, string, string][], subs: [string, string][], events: MatchEvent[]): Lineup {
  const player = (jersey: string, name: string, position: string, starter: boolean, place: number) => {
    const short = name.split(" ").slice(-1)[0] ?? name
    const mine = (kind: string) => events.filter((e) => e.player.endsWith(short) && e.kind === kind).length
    return {
      id: name,
      name,
      short,
      jersey,
      position,
      starter,
      formationPlace: place,
      subbedIn: events.some((e) => e.kind === "sub" && e.player.endsWith(short)),
      subbedOut: events.some((e) => e.kind === "sub" && e.secondary.endsWith(short)),
      goals: mine("goal"),
      assists: 0,
      yellow: mine("yellow"),
      red: mine("red"),
      shots: 0,
      shotsOnTarget: 0,
      saves: 0,
    }
  }
  return {
    formation,
    players: [
      ...names.map(([jersey, name, pos], i) => player(jersey, name, pos, true, i + 1)),
      ...subs.map(([jersey, name]) => player(jersey, name, "SUB", false, 0)),
    ],
  }
}

function detail(match: Match): MatchDetail {
  const events = SCRIPT.map(toEvent).filter((e) => e.clock <= match.clock || match.state === "post")
  const live = match.id === "demo-live"
  const minute = match.clock / 60
  const shots: Shot[] = live
    ? [
        ...MISSES.filter((s) => Number.parseInt(s.minute) <= minute),
        ...SCRIPT.filter((s) => s.kind === "goal" && s.minute <= minute).map((s): Shot => ({
          side: s.side,
          x: s.x ?? 90,
          y: s.y ?? 50,
          outcome: "goal",
          player: s.player,
          minute: `${s.minute}'`,
          clock: s.minute * 60,
          text: `Goal! ${s.player} (${s.side === "home" ? match.home.team.name : match.away.team.name}) finishes from inside the box${s.secondary ? `, assisted by ${s.secondary}` : ""}.`,
          toX: 100,
          toY: 46 + (s.minute % 9),
        })),
      ]
    : []
  const commentary: Comment[] = []
  if (live) {
    for (let m = 1; m <= Math.min(minute, 90); m++) {
      const e = events.find((x) => x.clock / 60 === m)
      const team = e?.side === "home" ? match.home.team.name : match.away.team.name
      const text = e
        ? e.kind === "goal"
          ? `Goal! ${e.player} (${team}) finishes from inside the box${e.secondary ? `, assisted by ${e.secondary}` : ""}.`
          : e.kind === "red"
            ? `${e.player} (${team}) is shown the red card for a dangerous challenge.`
            : e.kind === "yellow"
              ? `${e.player} (${team}) is shown the yellow card.`
              : `Substitution, ${team}. ${e.player} replaces ${e.secondary}.`
        : m % 3 === 0
          ? `${m % 2 ? match.home.team.name : match.away.team.name} keep possession and probe for an opening.`
          : ""
      if (text)
        commentary.push({
          id: `c${m}`,
          minute: `${m}'`,
          text,
          kind: e ? (e.kind === "goal" ? "goal" : e.kind === "sub" ? "substitution" : `${e.kind}-card`) : "",
          sequence: m,
        })
    }
    commentary.reverse()
  }
  const timeline: MatchEvent[] = live
    ? [
        { id: "k0", kind: "period", minute: "", clock: 0, period: 1, side: null, player: "", secondary: "", text: "Kickoff" },
        ...(minute > 45
          ? [
              {
                id: "k1",
                kind: "period",
                minute: "45'",
                clock: 2700,
                period: 1,
                side: null,
                player: "",
                secondary: "",
                text: "Halftime",
              } as MatchEvent,
            ]
          : []),
        ...events,
      ]
    : match.events
  const table: StandingRow[] = [
    ["359", "Arsenal", 34, 11, 1, 2],
    ["382", "Manchester City", 31, 10, 1, 3],
    ["364", "Liverpool", 28, 9, 1, 4],
    ["363", "Chelsea", 25, 7, 4, 3],
  ].map(([id, name, pts, w, d, l], i) => ({
    rank: i + 1,
    teamId: String(id),
    team: String(name),
    abbr: String(name).slice(0, 3).toUpperCase(),
    played: 14,
    won: Number(w),
    drawn: Number(d),
    lost: Number(l),
    goalsFor: 30 - i * 3,
    goalsAgainst: 10 + i * 2,
    goalDiff: `+${20 - i * 5}`,
    points: Number(pts),
    note: i < 4 ? "Champions League" : "",
    noteColor: i < 4 ? "#81D6AC" : "",
  }))
  return {
    match: { ...match, events: events.filter((e) => e.kind !== "sub") },
    stats: match.state === "pre" ? [] : stats(match),
    lineups: live
      ? {
          home: lineup(
            "4-3-3",
            [
              ["22", "David Raya", "G"],
              ["4", "Ben White", "RB"],
              ["2", "William Saliba", "CD-R"],
              ["6", "Gabriel Magalhães", "CD-L"],
              ["33", "Riccardo Calafiori", "LB"],
              ["8", "Martin Ødegaard", "CM-R"],
              ["41", "Declan Rice", "DM"],
              ["29", "Kai Havertz", "CM-L"],
              ["7", "Bukayo Saka", "RW"],
              ["9", "Gabriel Jesus", "F"],
              ["11", "Gabriel Martinelli", "LW"],
            ],
            [
              ["1", "Kepa Arrizabalaga"],
              ["19", "Leandro Trossard"],
              ["23", "Mikel Merino"],
            ],
            events,
          ),
          away: lineup(
            "4-2-3-1",
            [
              ["31", "Ederson", "G"],
              ["2", "Kyle Walker", "RB"],
              ["3", "Rúben Dias", "CD-R"],
              ["25", "Manuel Akanji", "CD-L"],
              ["24", "Joško Gvardiol", "LB"],
              ["16", "Rodri", "DM-R"],
              ["8", "Mateo Kovačić", "DM-L"],
              ["47", "Phil Foden", "AM-R"],
              ["17", "Kevin De Bruyne", "AM"],
              ["10", "Jack Grealish", "AM-L"],
              ["9", "Erling Haaland", "F"],
            ],
            [
              ["18", "Stefan Ortega"],
              ["11", "Jérémy Doku"],
              ["20", "Bernardo Silva"],
            ],
            events,
          ),
        }
      : { home: null, away: null },
    shots,
    commentary,
    timeline,
    standings: match.league === "eng.1" ? table : [],
    form: { home: [], away: [] },
    referee: live ? "Demo Referee" : "",
    videos: [],
  }
}

export const demo: Provider = {
  async scoreboard(leagues) {
    await new Promise((r) => setTimeout(r, 250))
    return [liveMatch(), ...otherMatches()].filter((m) => leagues.includes(m.league))
  },
  async detail(_league, id) {
    await new Promise((r) => setTimeout(r, 200))
    const match = [liveMatch(), ...otherMatches()].find((m) => m.id === id)
    if (!match) throw new Error(`No demo match ${id}`)
    return detail(match)
  },
  async standings(league) {
    return detail(liveMatch()).standings.filter(() => league === "eng.1")
  },
}
