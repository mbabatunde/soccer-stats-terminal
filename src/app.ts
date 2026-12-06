// The interactive app: screens, keys, and the clock that keeps live things moving.
import { spawn } from "node:child_process"
import { type Frame, type Key, matchesShortcut, runApp, split } from "tui"
import { configureLogos } from "./logos.ts"
import {
  type Options,
  TABS,
  type Tab,
  closeMatch,
  initState,
  loadStandings,
  openMatch,
  refreshDetail,
  refreshScores,
  shiftDate,
  state,
} from "./state.ts"
import { theme } from "./ui.ts"
import { drawFooter, drawHeader, drawHelp, drawToasts } from "./views/chrome.ts"
import { drawMatch, openTab, resetBars, scrollApi } from "./views/match.ts"
import { drawScores, onOpen } from "./views/scores.ts"
import { drawStandings } from "./views/standings.ts"

const FOOTERS: Record<string, [string, string][]> = {
  scores: [["↑↓", "move"], ["⏎", "open"], ["←→", "day"], ["Tab", "leagues"], ["/", "search"], ["l", "live"], ["s", "table"], ["?", "help"], ["q", "quit"]],
  match: [["←→", "tabs"], ["1-7", "jump"], ["↑↓", "scroll"], ["o", "browser"], ["r", "refresh"], ["Esc", "back"], ["?", "help"], ["q", "quit"]],
  standings: [["↑↓", "move"], ["←→", "competition"], ["Esc", "back"], ["?", "help"], ["q", "quit"]],
  search: [["type", "filter teams"], ["⏎", "keep"], ["Esc", "clear"]],
}

let lastTab: Tab | "" = ""
/** Where Esc on the standings goes back to. */
let standingsFrom: "scores" | "match" = "scores"

function view(frame: Frame): void {
  // The first frame can come before `attach` has given the app its options.
  if (!state.options) return
  const [header, body, footer] = split(frame.rect, "rows", [1, -1, 1])
  // The body draws first, so its parts register for the focus before the header's.
  if (state.screen === "scores") drawScores(frame, body!)
  else if (state.screen === "match") {
    if (state.tab !== lastTab) {
      if (state.tab === "stats" || state.tab === "overview") resetBars()
      lastTab = state.tab
    }
    drawMatch(frame, body!)
  } else drawStandings(frame, body!)
  drawHeader(frame, header!)
  drawFooter(frame, footer!, FOOTERS[state.searching ? "search" : state.screen]!)
  drawToasts(frame)
  drawHelp(frame)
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
  void loadStandings(league)
}

const isChar = (key: Key, ch: string) => key.name === "char" && key.text === ch && !key.ctrl && !key.alt

function keys(key: Key, frame: Frame): boolean {
  if (matchesShortcut(key, "ctrl+c")) return false

  if (state.searching) {
    if (key.name === "escape") {
      state.searching = false
      state.search = ""
      frame.focused = "matches/content"
      return true
    }
    return false
  }
  if (isChar(key, "q")) {
    app.stop()
    return true
  }
  if (isChar(key, "?")) {
    state.help = true
    return true
  }

  if (state.screen === "scores") return scoreKeys(key, frame)
  if (state.screen === "match") return matchKeys(key)
  return standingsKeys(key)
}

function scoreKeys(key: Key, frame: Frame): boolean {
  if (key.name === "left" || isChar(key, "[")) return shiftDate(-1), true
  if (key.name === "right" || isChar(key, "]")) return shiftDate(1), true
  if (isChar(key, "t")) {
    state.date = new Date()
    shiftDate(0)
    return true
  }
  if (isChar(key, "r")) return void refreshScores(), true
  if (isChar(key, "l")) {
    state.liveOnly = !state.liveOnly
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
  if (isChar(key, "s")) {
    const league = state.filter !== "all" && state.filter !== "live" ? state.filter : state.matches.find((m) => m.id === state.selected)?.league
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
    closeMatch()
    return true
  }
  const index = TABS.findIndex((t) => t.value === state.tab)
  if (key.name === "left" || key.name === "right") {
    const next = TABS[(index + (key.name === "right" ? 1 : TABS.length - 1)) % TABS.length]!
    openTab(next.value)
    return true
  }
  if (key.name === "char" && /^[1-7]$/.test(key.text)) {
    openTab(TABS[Number(key.text) - 1]!.value)
    return true
  }
  if (isChar(key, "r")) return void refreshDetail(), true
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
  if (key.name === "left" || key.name === "right") {
    const list = state.options.leagues
    const at = Math.max(0, list.indexOf(state.standingsLeague))
    const next = list[(at + (key.name === "right" ? 1 : list.length - 1)) % list.length]!
    state.standings = []
    void loadStandings(next)
    return true
  }
  if (isChar(key, "r")) return void loadStandings(state.standingsLeague), true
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
  initState(options, () => app.redraw())
  configureLogos({ enabled: options.images, onLoad: () => app.redraw() })
  onOpen((match) => openMatch(match.id, match.league))
  void refreshScores()
  if (options.matchId) openMatch(options.matchId, options.leagues[0] ?? "eng.1")
  else if (options.standings) showStandings(options.standings, "scores")
}

export { keys, view }

export async function startApp(options: Options): Promise<number> {
  const running = runApp({ view, keys, theme, mouse: options.mouse })
  attach(options, running)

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
