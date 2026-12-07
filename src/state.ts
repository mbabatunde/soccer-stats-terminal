// What the app knows and how it stays live: polling, diffing, and the alerts a change raises.
import { createTransition, easeOut } from "tui"
import type { Provider } from "./api.ts"
import { saveConfig } from "./config.ts"
import { type ExportFormat, detailExport, matchesExport, saveExport, standingsExport, tidyPath } from "./export.ts"
import type { ImageMode } from "./logos.ts"
import type { Match, MatchDetail, StandingRow } from "./types.ts"

export type Screen = "scores" | "match" | "standings"

export const TABS = [
  { value: "overview", label: "Overview" },
  { value: "stats", label: "Stats" },
  { value: "timeline", label: "Timeline" },
  { value: "lineups", label: "Lineups" },
  { value: "shots", label: "Shot map" },
  { value: "commentary", label: "Commentary" },
  { value: "table", label: "Table" },
] as const
export type Tab = (typeof TABS)[number]["value"]

export interface Options {
  provider: Provider
  leagues: string[]
  date: Date
  liveOnly: boolean
  team: string
  matchId: string | null
  tab: Tab
  /** Seconds between live refreshes. */
  refresh: number
  images: ImageMode
  /** Color depth to draw in, when the terminal's own report is wrong. */
  colors: "truecolor" | "256" | "16" | null
  highContrast: boolean
  emoji: boolean
  /** Followed teams, lowercased names: from the config file and --fav. */
  favourites: string[]
  /** Where exports go: a folder, or a file path. Downloads (or here) when null. */
  out: string | null
  animations: boolean
  mouse: boolean
  standings: string | null
  bell: boolean
  demo: boolean
  /** Start in the minimal view: one line a match, and the score without the tabs. */
  minimal: boolean
}

export interface Toast {
  id: number
  kind: "goal" | "red" | "kickoff" | "fulltime" | "info" | "error"
  title: string
  body: string
  color: `#${string}`
  born: number
  /** Slides in from the right, and back out when it's done. */
  slide: ReturnType<typeof createTransition>
}

export const state = {
  options: null as unknown as Options,
  screen: "scores" as Screen,
  date: new Date(),
  /** The sidebar's filter: "all", "live", "fav", or a league code. */
  filter: "all",
  liveOnly: false,
  search: "",
  searching: false,
  help: false,
  /** The minimal view: `--minimal`, or m to switch. */
  minimal: false,

  matches: [] as Match[],
  loading: false,
  loaded: false,
  error: "",
  updatedAt: 0,
  nextAt: 0,
  /** The highlighted match on the scores screen. */
  selected: "",
  /** The matches in the order the list drew them, for keys that move through it. */
  order: [] as string[],

  detail: null as MatchDetail | null,
  detailId: "",
  detailLeague: "",
  detailLoading: false,
  detailError: "",
  detailUpdatedAt: 0,
  tab: "overview" as Tab,
  /** Commentary ids first seen at, for the "new" marker. */
  freshComments: new Map<string, number>(),

  standingsLeague: "eng.1",
  standings: [] as StandingRow[],
  standingsLoading: false,
  standingsError: "",

  favourites: [] as string[],
  /** The go-to palette: open, what's typed, and the highlighted entry. */
  palette: { open: false, query: "", index: 0, returnFocus: "" },
  /** The export chooser. */
  exporting: false,

  toasts: [] as Toast[],
  /** When each match's score last changed, for the flash on its row. */
  flashes: new Map<string, number>(),
  startedAt: Date.now(),
}

let redraw: () => void = () => {}
let toastId = 0

export function initState(options: Options, onChange: () => void): void {
  state.options = options
  state.date = options.date
  state.liveOnly = options.liveOnly
  state.search = options.team
  state.tab = options.tab
  state.minimal = options.minimal
  state.standingsLeague = options.standings ?? options.leagues[0] ?? "eng.1"
  state.favourites = [...new Set(options.favourites.map((f) => f.toLowerCase()))]
  redraw = onChange
}

export function toast(kind: Toast["kind"], title: string, body: string, color: `#${string}`): void {
  const slide = createTransition(0, { duration: state.options.animations ? 380 : 0, easing: easeOut })
  slide.to(1)
  state.toasts.push({ id: ++toastId, kind, title, body, color, born: Date.now(), slide })
  state.toasts = state.toasts.slice(-4)
  if (state.options.bell && (kind === "goal" || kind === "red")) process.stdout.write("\x07")
  redraw()
}

/** Drops toasts that have been up long enough, sliding them out first. */
export function ageToasts(now: number): void {
  for (const t of state.toasts) {
    const life = t.kind === "goal" ? 9000 : 6000
    if (now - t.born > life && t.slide.target !== 0) t.slide.to(0)
  }
  state.toasts = state.toasts.filter((t) => !(t.slide.target === 0 && !t.slide.moving && t.slide.value <= 0.01))
}

function scoreLine(m: Match): string {
  return `${m.home.team.short} ${m.home.score ?? 0}–${m.away.score ?? 0} ${m.away.team.short}`
}

/** What changed between two loads of a match, as alerts. */
function diffMatch(before: Match, after: Match): void {
  const scored = (after.home.score ?? 0) + (after.away.score ?? 0) > (before.home.score ?? 0) + (before.away.score ?? 0)
  if (scored) {
    const homeScored = (after.home.score ?? 0) > (before.home.score ?? 0)
    const team = homeScored ? after.home.team : after.away.team
    const goal = [...after.events].reverse().find((e) => e.kind.includes("goal") && e.kind !== "penalty-miss")
    state.flashes.set(after.id, Date.now())
    toast("goal", `GOAL! ${team.name}`, `${scoreLine(after)}${goal ? `  ·  ${goal.player} ${goal.minute}` : ""}`, team.color)
  }
  const reds = (m: Match) => m.events.filter((e) => e.kind === "red" || e.kind === "second-yellow").length
  if (reds(after) > reds(before)) {
    const card = [...after.events].reverse().find((e) => e.kind === "red" || e.kind === "second-yellow")
    toast("red", "RED CARD", `${card?.player ?? ""} ${card?.minute ?? ""}  ·  ${scoreLine(after)}`, "#ef4444")
  }
  if (before.state === "pre" && after.state === "in") {
    toast("kickoff", "KICK-OFF", scoreLine(after), "#38bdf8")
  }
  if (before.state === "in" && after.state === "post") {
    toast("fulltime", "FULL TIME", scoreLine(after), "#94a3b8")
  }
}

function isToday(date: Date): boolean {
  return date.toDateString() === new Date().toDateString()
}

let scoresTimer: ReturnType<typeof setTimeout> | null = null
let scoresRun = 0

/** Loads the scoreboard now, then again on the live interval while it's worth it. */
export async function refreshScores(): Promise<void> {
  if (scoresTimer) clearTimeout(scoresTimer)
  const run = ++scoresRun
  const date = state.date
  state.loading = true
  redraw()
  try {
    const next = await state.options.provider.scoreboard(state.options.leagues, date)
    if (run !== scoresRun) return
    if (state.loaded && date.toDateString() === state.date.toDateString()) {
      const old = new Map(state.matches.map((m) => [m.id, m]))
      for (const match of next) {
        const before = old.get(match.id)
        if (before) diffMatch(before, match)
      }
    }
    next.sort((a, b) => a.date.getTime() - b.date.getTime() || a.home.team.name.localeCompare(b.home.team.name))
    state.matches = next
    state.loaded = true
    state.error = ""
    state.updatedAt = Date.now()
  } catch (error) {
    if (run !== scoresRun) return
    state.error = error instanceof Error ? error.message : String(error)
  } finally {
    if (run === scoresRun) {
      state.loading = false
      // Live games refresh on the interval; a quiet day checks back less often.
      const live = state.matches.some((m) => m.state === "in")
      const soon = state.matches.some((m) => m.state === "pre" && m.date.getTime() - Date.now() < 15 * 60_000)
      const seconds = live || soon ? state.options.refresh : isToday(state.date) ? Math.max(60, state.options.refresh * 4) : 300
      state.nextAt = Date.now() + seconds * 1000
      scoresTimer = setTimeout(() => void refreshScores(), seconds * 1000)
      redraw()
    }
  }
}

let detailTimer: ReturnType<typeof setTimeout> | null = null
let detailRun = 0

/** Loads the open match's details, and keeps them live while it's playing. */
export async function refreshDetail(): Promise<void> {
  if (detailTimer) clearTimeout(detailTimer)
  if (state.screen !== "match" || !state.detailId) return
  const run = ++detailRun
  const id = state.detailId
  state.detailLoading = true
  redraw()
  try {
    const detail = await state.options.provider.detail(state.detailLeague, id)
    if (run !== detailRun || id !== state.detailId) return
    const before = state.detail
    if (before && before.match.id === id) {
      const known = new Set(before.commentary.map((c) => c.id))
      for (const c of detail.commentary) if (!known.has(c.id)) state.freshComments.set(c.id, Date.now())
      // The scoreboard may not cover this league or day; alert from here when it doesn't.
      if (!state.matches.some((m) => m.id === id)) diffMatch(before.match, detail.match)
    }
    state.detail = detail
    state.detailLeague = detail.match.league
    state.detailError = ""
    state.detailUpdatedAt = Date.now()
    // Keep the scoreboard's copy in step, so going back shows the same score.
    const index = state.matches.findIndex((m) => m.id === id)
    if (index >= 0) {
      const old = state.matches[index]!
      if ((old.home.score ?? 0) + (old.away.score ?? 0) < (detail.match.home.score ?? 0) + (detail.match.away.score ?? 0)) {
        diffMatch(old, detail.match)
      }
      state.matches[index] = { ...detail.match, events: detail.match.events.length ? detail.match.events : old.events }
    }
  } catch (error) {
    if (run !== detailRun) return
    state.detailError = error instanceof Error ? error.message : String(error)
  } finally {
    if (run === detailRun) {
      state.detailLoading = false
      const live = state.detail?.match.state === "in"
      const seconds = live ? state.options.refresh : 120
      state.nextAt = Date.now() + seconds * 1000
      detailTimer = setTimeout(() => void refreshDetail(), seconds * 1000)
      redraw()
    }
  }
}

export function openMatch(id: string, league: string): void {
  state.screen = "match"
  if (state.detailId !== id) {
    state.detail = null
    state.freshComments.clear()
  }
  state.detailId = id
  state.detailLeague = league
  state.detailError = ""
  void refreshDetail()
}

export function closeMatch(): void {
  if (detailTimer) clearTimeout(detailTimer)
  detailRun++
  state.screen = "scores"
  state.detailLoading = false
  // Back on the scoreboard: pick up its own live schedule.
  void refreshScores()
}

let standingsRun = 0

export async function loadStandings(league: string): Promise<void> {
  const run = ++standingsRun
  state.standingsLeague = league
  state.standingsLoading = true
  state.standingsError = ""
  redraw()
  try {
    const rows = await state.options.provider.standings(league)
    if (run !== standingsRun) return
    state.standings = rows
  } catch (error) {
    if (run !== standingsRun) return
    state.standings = []
    state.standingsError = error instanceof Error ? error.message : String(error)
  } finally {
    if (run === standingsRun) {
      state.standingsLoading = false
      redraw()
    }
  }
}

export function shiftDate(days: number): void {
  const next = new Date(state.date)
  next.setDate(next.getDate() + days)
  state.date = next
  state.matches = []
  state.loaded = false
  state.selected = ""
  void refreshScores()
}

/** The matches the scores screen shows, after the sidebar, live-only and search filters. */
export function visibleMatches(): Match[] {
  const query = state.search.trim().toLowerCase()
  return state.matches.filter((m) => {
    if (state.filter === "live" || state.liveOnly) {
      if (m.state !== "in") return false
    }
    if (state.filter === "fav" && !isFavourite(m)) return false
    if (state.filter !== "all" && state.filter !== "live" && state.filter !== "fav" && m.league !== state.filter) return false
    if (query) {
      const hay = `${m.home.team.name} ${m.away.team.name} ${m.home.team.abbr} ${m.away.team.abbr}`.toLowerCase()
      if (!hay.includes(query)) return false
    }
    return true
  })
}

// ── Favourites ──────────────────────────────────────────────────────────────────────────────

export function isFollowed(teamName: string): boolean {
  const name = teamName.toLowerCase()
  return state.favourites.some((f) => name.includes(f))
}

export function isFavourite(match: Match): boolean {
  return isFollowed(match.home.team.name) || isFollowed(match.away.team.name)
}

/** Follows a team, or stops following it, and remembers that for next time. */
export function toggleFavourite(teamName: string): void {
  const name = teamName.toLowerCase()
  const following = isFollowed(teamName)
  state.favourites = following ? state.favourites.filter((f) => !name.includes(f)) : [...state.favourites, name]
  toast(
    "info",
    following ? `Unfollowed ${teamName}` : `Following ${teamName} ★`,
    following ? "" : "Press f on the scores screen to see your teams",
    following ? "#94a3b8" : "#facc15",
  )
  void saveConfig({ favourites: state.favourites }).catch(() => {})
}

// ── Export ──────────────────────────────────────────────────────────────────────────────────

/** Saves what's on screen: the open match, the table, or the listed matches. */
export async function exportCurrent(format: ExportFormat, matches: Match[]): Promise<void> {
  try {
    const data =
      state.screen === "match" && state.detail
        ? detailExport(state.detail)
        : state.screen === "standings"
          ? standingsExport(state.standings, state.standingsLeague)
          : matchesExport(matches, state.date)
    const paths = await saveExport(data, format, state.options.out ?? undefined)
    const shown =
      paths.length > 2
        ? `${paths.length} files in ${tidyPath(paths[paths.length - 1]!.replace(/[\\/][^\\/]+$/, ""))}`
        : paths.map(tidyPath).join("  ·  ")
    toast("info", `Saved ${format === "both" ? "Excel + CSV" : format === "xlsx" ? "Excel workbook" : "CSV"}`, shown, "#22c55e")
  } catch (error) {
    toast("error", "Export failed", error instanceof Error ? error.message : String(error), "#ef4444")
  }
}
