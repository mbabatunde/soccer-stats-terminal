export type MatchState = "pre" | "in" | "post"

export interface Team {
  id: string
  name: string
  short: string
  abbr: string
  color: `#${string}`
  altColor: `#${string}`
  logo: string
}

export interface Side {
  team: Team
  score: number | null
  form: string
  record: string
  shootout: number | null
}

/** A goal, card or substitution: what the scoreboard and timeline show. */
export interface MatchEvent {
  id: string
  kind: "goal" | "own-goal" | "penalty-goal" | "penalty-miss" | "yellow" | "second-yellow" | "red" | "sub" | "var" | "period" | "other"
  minute: string
  /** Seconds into the match, for sorting. */
  clock: number
  period: number
  side: "home" | "away" | null
  player: string
  /** An assist, or the player who went off. */
  secondary: string
  text: string
}

export interface Match {
  id: string
  league: string
  date: Date
  state: MatchState
  /** "67'", "HT", "FT", "Postponed"... */
  status: string
  statusDetail: string
  /** Game clock in seconds, for the progress bar. */
  clock: number
  period: number
  home: Side
  away: Side
  venue: string
  city: string
  attendance: number
  broadcasts: string[]
  events: MatchEvent[]
  note: string
}

export interface StatLine {
  key: string
  label: string
  home: number
  away: number
  homeText: string
  awayText: string
  /** True for percentages, which compare as shares of 100. */
  percent: boolean
}

export interface Player {
  id: string
  name: string
  short: string
  jersey: string
  position: string
  starter: boolean
  formationPlace: number
  subbedIn: boolean
  subbedOut: boolean
  goals: number
  assists: number
  yellow: number
  red: number
  shots: number
  shotsOnTarget: number
  saves: number
}

export interface Lineup {
  formation: string
  players: Player[]
}

export interface Shot {
  side: "home" | "away"
  /** 0..100 toward the goal the team attacks. */
  x: number
  /** 0..100 across the pitch. */
  y: number
  outcome: "goal" | "on" | "off" | "blocked"
  player: string
  minute: string
  /** Seconds into the match, for ordering a replay. */
  clock: number
  /** The commentary line that describes it. */
  text: string
  /** Where the ball ended up, in the same coordinates as x and y, when the feed says. */
  toX: number | null
  toY: number | null
}

/** A video clip about the match, played in the browser. */
export interface Video {
  title: string
  url: string
  /** Seconds. */
  duration: number
}

export interface Comment {
  id: string
  minute: string
  text: string
  kind: string
  sequence: number
}

export interface StandingRow {
  rank: number
  teamId: string
  team: string
  abbr: string
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  goalDiff: string
  points: number
  note: string
  noteColor: string
}

export interface FormGame {
  result: string
  score: string
  opponent: string
  atVs: string
  date: Date
}

export interface MatchDetail {
  match: Match
  stats: StatLine[]
  lineups: { home: Lineup | null; away: Lineup | null }
  shots: Shot[]
  commentary: Comment[]
  timeline: MatchEvent[]
  standings: StandingRow[]
  form: { home: FormGame[]; away: FormGame[] }
  referee: string
  videos: Video[]
}
