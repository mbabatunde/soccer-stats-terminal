// The interactive app: screens, keys, shortcuts, and the clock that keeps live things moving.
import { spawn } from "node:child_process"
import { type Frame, type Key, center, drawBox, matchesShortcut, paint, runApp, split, text } from "tui"
import { defaultExportDir, tidyPath } from "./export.ts"
import { leagueOf } from "./leagues.ts"
import { configureLogos } from "./logos.ts"
import { changeSpeed, closeReplay, cycleFilter, openReplay, pickVideo, replay, seek, togglePlay } from "./replay.ts"
import {
  type Options,
  TABS,
  type Tab,
  closeMatch,
  exportCurrent,
  initState,
  loadStandings,
  openMatch,
  refreshDetail,
  refreshScores,
  shiftDate,
  state,
  toast,
  toggleFavourite,
  visibleMatches,
} from "./state.ts"
import type { Match } from "./types.ts"
import { S, fit, palette, setLook, solidify, theme } from "./ui.ts"
import { availableUpdate } from "./update.ts"
import { drawFooter, drawHeader, drawHelp, drawToasts } from "./views/chrome.ts"
import { drawMatch, openTab, resetBars, scrollApi } from "./views/match.ts"
import { drawMinimalHeader, drawMinimalMatch, drawMinimalScores } from "./views/minimal.ts"
import { type Entry, drawPalette, entries, filterEntries } from "./views/palette.ts"
import { drawScores, onOpen } from "./views/scores.ts"
import { drawReplay } from "./views/replay.ts"
import { drawStandings } from "./views/standings.ts"

const FOOTERS: Record<string, [string, string][]> = {
  scores: [
    ["↑↓", "move"],
    ["⏎", "open"],
    ["←→", "day"],
    ["0-9", "league"],
    ["f", "my teams"],
    ["l", "live"],
    [":", "go to"],
    ["e", "export"],
    ["m", "minimal"],
    ["?", "help"],
    ["q", "quit"],
  ],
  match: [
    ["←→", "tabs"],
    ["1-7", "jump"],
    ["p", "replay"],
    ["[ ]", "prev/next"],
    ["f F", "follow"],
    [":", "go to"],
    ["e", "export"],
    ["Esc", "back"],
    ["?", "help"],
  ],
  standings: [
    ["↑↓", "move"],
    ["←→ 1-9", "competition"],
    [":", "go to"],
    ["e", "export"],
    ["Esc", "back"],
    ["?", "help"],
  ],
  search: [
    ["type", "filter teams"],
    ["⏎", "keep"],
    ["Esc", "clear"],
  ],
  palette: [
    ["type", "search"],
    ["↑↓", "choose"],
    ["⏎", "go"],
    ["Esc", "close"],
  ],
  exporting: [
    ["x", "Excel"],
    ["c", "CSV"],
    ["b", "both"],
    ["Esc", "cancel"],
  ],
  replay: [
    ["space", "pause"],
    ["←→", "moment"],
    ["Esc", "close"],
    ["g", "goals/all"],
    ["- +", "speed"],
    ["v", "video"],
    ["r", "restart"],
  ],
  "scores-minimal": [
    ["↑↓", "move"],
    ["⏎", "open"],
    ["←→", "day"],
    ["p", "replay"],
    ["m", "full view"],
    ["?", "help"],
  ],
  "match-minimal": [
    ["p", "replay"],
    ["←→", "prev/next"],
    ["m", "full view"],
    ["Esc", "back"],
    ["?", "help"],
  ],
  "standings-minimal": [
    ["←→", "competition"],
    ["m", "full view"],
    ["Esc", "back"],
  ],
}

/** A match to replay as soon as its details arrive: p on the scores screen. */
let pendingReplay = ""

let lastTab: Tab | "" = ""
/** Where Esc on the standings goes back to. */
let standingsFrom: "scores" | "match" = "scores"
/** The palette's entries as last drawn, so Enter runs the one shown. */
let shownEntries: Entry[] = []
/** Whether the terminal took kitty graphics before any flag changed it. */
let detectedGraphics: boolean | null = null

function view(frame: Frame): void {
  // The first frame can come before `attach` has given the app its options.
  if (!state.options) return
  detectedGraphics ??= frame.graphics
  const mode = state.options.images
  frame.graphics = mode === "kitty" ? true : mode === "auto" ? detectedGraphics : false

  const [header, body, footer] = split(frame.rect, "rows", [1, -1, 1])
  const detail = state.detail
  if (pendingReplay && state.screen === "match" && detail?.match.id === pendingReplay) {
    pendingReplay = ""
    startReplay()
  }
  const replaying = replayShowing()
  // The body draws first, so its parts register for the focus before the header's.
  if (state.screen === "scores") (state.minimal ? drawMinimalScores : drawScores)(frame, body!)
  else if (state.screen === "match") {
    if (replaying) drawReplay(frame, body!, detail!)
    else if (state.minimal && detail) drawMinimalMatch(frame, body!, detail)
    else {
      if (state.tab !== lastTab) {
        if (state.tab === "stats" || state.tab === "overview") resetBars()
        lastTab = state.tab
      }
      drawMatch(frame, body!)
    }
  } else drawStandings(frame, body!)
  ;(state.minimal ? drawMinimalHeader : drawHeader)(frame, header!)
  const footerKind = state.palette.open
    ? "palette"
    : state.exporting
      ? "exporting"
      : state.searching
        ? "search"
        : replaying
          ? "replay"
          : state.minimal
            ? `${state.screen}-minimal`
            : state.screen
  drawFooter(frame, footer!, FOOTERS[footerKind]!)
  drawToasts(frame)
  if (state.exporting) drawExportChooser(frame)
  // Overlays last, on top. The palette's input has the focus because opening it gave it.
  if (state.palette.open) {
    shownEntries = filterEntries(entries(paletteActions), state.palette.query)
    drawPalette(frame, shownEntries)
  }
  drawHelp(frame)
  solidify(frame)
}

function exportSubject(): string {
  if (state.screen === "match" && state.detail)
    return `${state.detail.match.home.team.name} v ${state.detail.match.away.team.name}: every tab`
  if (state.screen === "standings") return `${leagueOf(state.standingsLeague).name} table`
  const count = visibleMatches().length
  return `${count} match${count === 1 ? "" : "es"} on ${state.date.toDateString()}`
}

function drawExportChooser(frame: Frame): void {
  const width = Math.min(60, frame.rect.columns - 4)
  const box = center(frame.rect, width, 11)
  const bg = palette.panel
  paint(frame, box, { bg })
  const inner = drawBox(frame.cells, box, {
    border: "rounded",
    style: frame.styles.style({ fg: palette.accent, bg }),
    title: " Save game data ",
    titleStyle: frame.styles.style({ fg: palette.accent, bg, bold: true }),
  })
  const line = (y: number, value: string, style: { fg?: `#${string}`; bold?: boolean } = S.text) =>
    text(frame, inner.x + 2, inner.y + y, fit(value, inner.columns - 4), { ...style, bg })
  line(0, exportSubject(), S.bold)
  const options: [string, string][] = [
    ["x", "Excel workbook (.xlsx): a sheet for each table"],
    ["c", "CSV: one tabulated file for each table"],
    ["b", "Both"],
  ]
  options.forEach(([key, label], i) => {
    text(frame, inner.x + 2, inner.y + 2 + i, ` ${key} `, S.key)
    text(frame, inner.x + 6, inner.y + 2 + i, fit(label, inner.columns - 8), { fg: palette.text, bg })
  })
  line(6, `Saves to ${tidyPath(state.options.out ?? defaultExportDir())}`, S.dim)
  line(8, "Esc to cancel", S.faint)
}

/** True while the open match's highlight replay is on screen. */
function replayShowing(): boolean {
  return replay.open && state.screen === "match" && state.detail?.match.id === replay.matchId
}

function startReplay(): void {
  const detail = state.detail
  if (!detail) return
  if (!openReplay(detail, state.options.animations)) {
    const why = detail.match.state === "pre" ? "It hasn't kicked off yet" : "The feed has no goals, shots or cards for it"
    toast("info", "Nothing to replay", why, "#94a3b8")
  }
}

function openVideo(): void {
  const video = pickVideo(state.detail?.videos ?? [])
  if (!video) {
    toast("info", "No video for this match", "ESPN posts clips for some matches once they're played", "#94a3b8")
    return
  }
  openInBrowser(video.url)
  toast("info", "Opening video in your browser", video.title, "#4cc3f5")
}

function replayKeys(key: Key): boolean {
  if (key.name === "escape" || key.name === "backspace" || isChar(key, "p")) return (closeReplay(), true)
  if (isChar(key, "q")) return (app.stop(), true)
  if (isChar(key, "?")) return ((state.help = true), true)
  if (isChar(key, " ") || key.name === "enter") togglePlay()
  else if (key.name === "right" || isChar(key, "l") || isChar(key, "]")) seek(replay.index + 1)
  else if (key.name === "left" || isChar(key, "h") || isChar(key, "[")) seek(replay.index - 1)
  else if (key.name === "home" || isChar(key, "r")) seek(0)
  else if (key.name === "end") seek(replay.moments.length - 1)
  else if (isChar(key, "g") && state.detail) cycleFilter(state.detail)
  else if (isChar(key, "+") || isChar(key, "=")) changeSpeed(1)
  else if (isChar(key, "-") || isChar(key, "_")) changeSpeed(-1)
  else if (isChar(key, "v")) openVideo()
  // Nothing behind the replay takes keys while it's up.
  return true
}

function openInBrowser(url: string): void {
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open"
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url]
  try {
    spawn(command, args, { stdio: "ignore", detached: true }).unref()
  } catch {
    // No browser to open: nothing to do.
  }
}

function showStandings(league: string, from: "scores" | "match"): void {
  standingsFrom = from
  state.screen = "standings"
  state.standings = []
  void loadStandings(league)
}

/** Back to the scoreboard from wherever the app is. */
function toScores(): void {
  if (state.screen === "match") closeMatch()
  state.screen = "scores"
}

function showFilter(code: string): void {
  toScores()
  state.filter = code
  state.liveOnly = false
  state.selected = ""
}

function goToDay(days: number): void {
  toScores()
  const date = new Date()
  date.setDate(date.getDate() + days)
  state.date = date
  state.filter = "all"
  shiftDate(0)
}

function open(match: Match): void {
  closeReplay()
  state.selected = match.id
  openMatch(match.id, match.league)
}

const paletteActions = {
  scores: goToDay,
  filter: showFilter,
  standings: (league: string) => showStandings(league, state.screen === "match" ? "match" : "scores"),
  match: open,
  follow: toggleFavourite,
  exportAs: (format: "xlsx" | "csv" | "both") => void exportCurrent(format, visibleMatches()),
  help: () => {
    state.help = true
  },
  minimal: () => {
    state.minimal = !state.minimal
  },
  replay: () => startReplay(),
}

/** Opens the next live match after the one open, in the order the list shows them. */
function nextLive(): void {
  const order = state.order.length ? state.order : state.matches.map((m) => m.id)
  const live = order.map((id) => state.matches.find((m) => m.id === id)).filter((m): m is Match => m?.state === "in")
  if (!live.length) {
    toast("info", "Nothing live right now", "n jumps between live matches when there are some", "#94a3b8")
    return
  }
  const at = live.findIndex((m) => m.id === state.detailId && state.screen === "match")
  open(live[(at + 1) % live.length]!)
}

/** The match before or after the open one, in the list's order. */
function stepMatch(step: number): boolean {
  const order = state.order.length ? state.order : state.matches.map((m) => m.id)
  const at = order.indexOf(state.detailId)
  const next = state.matches.find((m) => m.id === order[at + step])
  if (at < 0 || !next) return false
  open(next)
  return true
}

const isChar = (key: Key, ch: string) => key.name === "char" && key.text === ch && !key.ctrl && !key.alt

function paletteKeys(key: Key, frame: Frame): boolean {
  const p = state.palette
  if (key.name === "escape") {
    p.open = false
    frame.focused = p.returnFocus
    return true
  }
  const page = 8
  if (key.name === "down" || matchesShortcut(key, "ctrl+n")) p.index = Math.min(shownEntries.length - 1, p.index + 1)
  else if (key.name === "up" || matchesShortcut(key, "ctrl+p")) p.index = Math.max(0, p.index - 1)
  else if (key.name === "pagedown") p.index = Math.min(shownEntries.length - 1, p.index + page)
  else if (key.name === "pageup") p.index = Math.max(0, p.index - page)
  else if (key.name === "enter") {
    const entry = shownEntries[p.index]
    p.open = false
    frame.focused = p.returnFocus
    entry?.run()
  }
  // Nothing behind the palette takes keys while it's open.
  return true
}

function keys(key: Key, frame: Frame): boolean {
  if (matchesShortcut(key, "ctrl+c")) return false
  if (state.palette.open) return paletteKeys(key, frame)
  if (state.exporting) {
    const format =
      isChar(key, "x") || isChar(key, "1")
        ? "xlsx"
        : isChar(key, "c") || isChar(key, "2")
          ? "csv"
          : isChar(key, "b") || isChar(key, "3")
            ? "both"
            : null
    if (format) void exportCurrent(format, visibleMatches())
    if (format || key.name === "escape") state.exporting = false
    return true
  }

  if (replayShowing()) return replayKeys(key)

  if (state.searching) {
    if (key.name === "escape") {
      state.searching = false
      state.search = ""
      frame.focused = "matches/content"
      return true
    }
    return false
  }

  // Shortcuts that work on every screen.
  if (matchesShortcut(key, "ctrl+k") || isChar(key, ":")) {
    Object.assign(state.palette, { open: true, query: "", index: 0, returnFocus: frame.focused })
    frame.focused = "palette/field"
    return true
  }
  if (isChar(key, "q")) {
    app.stop()
    return true
  }
  if (isChar(key, "?")) {
    state.help = true
    return true
  }
  if (isChar(key, "h")) return (goToDay(0), true)
  if (isChar(key, "n")) return (nextLive(), true)
  if (isChar(key, "e")) {
    state.exporting = true
    return true
  }
  if (isChar(key, "m")) {
    state.minimal = !state.minimal
    // The full view's list or tabs take the focus back when they draw.
    if (state.screen === "scores") frame.focused = "matches/content"
    return true
  }
  if (isChar(key, "p")) {
    if (state.screen === "match") startReplay()
    else if (state.screen === "scores") {
      const match = state.matches.find((m) => m.id === state.selected)
      if (match) {
        pendingReplay = match.id
        open(match)
      }
    }
    return true
  }

  if (state.screen === "scores") return scoreKeys(key, frame)
  if (state.screen === "match") return matchKeys(key)
  return standingsKeys(key)
}

function scoreKeys(key: Key, frame: Frame): boolean {
  if (key.name === "left" || isChar(key, "[")) return (shiftDate(-1), true)
  if (key.name === "right" || isChar(key, "]")) return (shiftDate(1), true)
  if (isChar(key, "t")) return (goToDay(0), true)
  if (isChar(key, "r")) return (void refreshScores(), true)
  if (isChar(key, "l")) {
    state.liveOnly = !state.liveOnly
    return true
  }
  if (isChar(key, "f")) {
    if (!state.favourites.length) {
      toast("info", "No teams followed yet", "Press : and type a team, or f / F in a match", "#facc15")
      return true
    }
    state.filter = state.filter === "fav" ? "all" : "fav"
    state.selected = ""
    return true
  }
  // 0 is everything, 1-9 the competitions in the sidebar's order.
  if (key.name === "char" && /^[0-9]$/.test(key.text) && !key.ctrl && !key.alt) {
    const n = Number(key.text)
    const code = n === 0 ? "all" : state.options.leagues[n - 1]
    if (code) showFilter(code)
    return true
  }
  if (isChar(key, "/")) {
    state.searching = true
    frame.focused = "search/field"
    return true
  }
  if (key.name === "escape" && state.search) {
    state.search = ""
    return true
  }
  if (key.name === "escape" && (state.filter !== "all" || state.liveOnly)) {
    state.filter = "all"
    state.liveOnly = false
    return true
  }
  if (isChar(key, "s")) {
    const special = state.filter === "all" || state.filter === "live" || state.filter === "fav"
    const league = special ? state.matches.find((m) => m.id === state.selected)?.league : state.filter
    showStandings(league ?? state.options.leagues[0] ?? "eng.1", "scores")
    return true
  }
  // Vim keys, and Enter from the sidebar, all act on the match list.
  if (isChar(key, "j") || isChar(key, "k")) {
    frame.focused = "matches/content"
    return moveSelection(isChar(key, "j") ? 1 : -1)
  }
  if (key.name === "enter" && frame.focused === "leagues/content") {
    frame.focused = "matches/content"
    return true
  }
  return false
}

/** Moves the match highlight, in the order the list shows. */
function moveSelection(step: number): boolean {
  const order = state.order
  if (!order.length) return false
  const at = Math.max(0, order.indexOf(state.selected))
  state.selected = order[Math.max(0, Math.min(order.length - 1, at + step))]!
  return true
}

function matchKeys(key: Key): boolean {
  if (key.name === "escape" || key.name === "backspace") {
    closeReplay()
    closeMatch()
    return true
  }
  if (isChar(key, "v")) return (openVideo(), true)
  // The minimal view has no tabs: ← → step through the matches instead.
  if (state.minimal && (key.name === "left" || key.name === "right")) {
    if (!stepMatch(key.name === "right" ? 1 : -1))
      toast("info", key.name === "right" ? "That's the last match" : "That's the first match", "", "#94a3b8")
    return true
  }
  const index = TABS.findIndex((t) => t.value === state.tab)
  if (key.name === "left" || key.name === "right") {
    const next = TABS[(index + (key.name === "right" ? 1 : TABS.length - 1)) % TABS.length]!
    openTab(next.value)
    return true
  }
  if (key.name === "char" && /^[1-7]$/.test(key.text) && !state.minimal) {
    openTab(TABS[Number(key.text) - 1]!.value)
    return true
  }
  if (isChar(key, "[") || isChar(key, "]")) {
    if (!stepMatch(isChar(key, "]") ? 1 : -1))
      toast("info", isChar(key, "]") ? "That's the last match" : "That's the first match", "", "#94a3b8")
    return true
  }
  if ((isChar(key, "f") || isChar(key, "F")) && state.detail) {
    toggleFavourite(isChar(key, "f") ? state.detail.match.home.team.name : state.detail.match.away.team.name)
    return true
  }
  if (isChar(key, "r")) return (void refreshDetail(), true)
  if (isChar(key, "o")) {
    openInBrowser(`https://www.espn.com/soccer/match/_/gameId/${state.detailId}`)
    return true
  }
  if (isChar(key, "s")) {
    showStandings(state.detail?.match.league ?? state.detailLeague, "match")
    return true
  }
  const scrollKey = isChar(key, "j") ? { ...key, name: "down" as const } : isChar(key, "k") ? { ...key, name: "up" as const } : key
  if (scrollApi && ["up", "down", "pageup", "pagedown", "home", "end"].includes(scrollKey.name)) {
    return scrollApi.scroll(scrollKey)
  }
  return false
}

function standingsKeys(key: Key): boolean {
  if (key.name === "escape" || key.name === "backspace") {
    state.screen = standingsFrom
    if (standingsFrom === "match") void refreshDetail()
    return true
  }
  const list = state.options.leagues
  if (key.name === "left" || key.name === "right") {
    const at = Math.max(0, list.indexOf(state.standingsLeague))
    showStandings(list[(at + (key.name === "right" ? 1 : list.length - 1)) % list.length]!, standingsFrom)
    return true
  }
  if (key.name === "char" && /^[1-9]$/.test(key.text) && list[Number(key.text) - 1]) {
    showStandings(list[Number(key.text) - 1]!, standingsFrom)
    return true
  }
  if (isChar(key, "r")) return (void loadStandings(state.standingsLeague), true)
  return false
}

/** What the app runs in: the terminal, or a test screen. */
interface Host {
  redraw: () => void
  stop: () => void
}

let app: Host = { redraw: () => {}, stop: () => {} }

/** Wires the state, logos and list to a host, and starts loading. */
export function attach(options: Options, host: Host): void {
  app = host
  setLook({ highContrast: options.highContrast, emoji: options.emoji })
  initState(options, () => app.redraw())
  configureLogos({ mode: options.images, onLoad: () => app.redraw() })
  onOpen((match) => {
    closeReplay()
    openMatch(match.id, match.league)
  })
  void refreshScores()
  if (options.matchId) openMatch(options.matchId, options.leagues[0] ?? "eng.1")
  else if (options.standings) showStandings(options.standings, "scores")
}

export { keys, view }

export async function startApp(options: Options): Promise<number> {
  // The kitty protocol carries an image's id in a true color, so forcing it needs true color too.
  const colors = options.colors ?? (options.images === "kitty" ? "truecolor" : undefined)
  const running = runApp({ view, keys, theme, mouse: options.mouse, ...(colors ? { colors } : {}) })
  attach(options, running)
  if (!options.demo)
    void availableUpdate().then((version) => version && toast("info", `soccer ${version} is out`, "Quit and run: soccer update", "#22c55e"))

  // A slow clock for countdowns, and a quicker one while something live pulses.
  let tick = 0
  const clock = setInterval(() => {
    tick++
    const pulsing = options.animations && (state.matches.some((m) => m.state === "in") || state.toasts.length > 0)
    if (pulsing || tick % 5 === 0) running.redraw()
  }, 200)

  const code = await running.done()
  clearInterval(clock)
  return code
}
