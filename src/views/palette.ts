// The go-to palette (Ctrl+K or :): type to find a screen, competition, table, match or team.
import { type Frame, Input, center, drawBox, paint, text, widthOf } from "tui"
import { LEAGUES, leagueOf } from "../leagues.ts"
import { isFollowed, state } from "../state.ts"
import type { Match } from "../types.ts"
import { fit, flagOf, palette } from "../ui.ts"

export interface Entry {
  group: string
  label: string
  hint: string
  run: () => void
}

/** What the palette's entries do: the app gives it its navigation. */
export interface PaletteActions {
  scores: (days: number) => void
  filter: (code: string) => void
  standings: (league: string) => void
  match: (match: Match) => void
  follow: (team: string) => void
  exportAs: (format: "xlsx" | "csv" | "both") => void
  help: () => void
  minimal: () => void
  replay: () => void
}

export function entries(actions: PaletteActions): Entry[] {
  const list: Entry[] = [
    { group: "Go to", label: "Today's scores", hint: "h", run: () => actions.scores(0) },
    { group: "Go to", label: "Yesterday's scores", hint: "", run: () => actions.scores(-1) },
    { group: "Go to", label: "Tomorrow's fixtures", hint: "", run: () => actions.scores(1) },
    { group: "Go to", label: "Live now", hint: "l", run: () => actions.filter("live") },
    { group: "Go to", label: "My teams ★", hint: "f", run: () => actions.filter("fav") },
    { group: "Go to", label: "All competitions", hint: "0", run: () => actions.filter("all") },
  ]
  state.options.leagues.forEach((code, i) => {
    const league = leagueOf(code)
    list.push({
      group: "Competition",
      label: `${flagOf(league)} ${league.name}`,
      hint: i < 9 ? String(i + 1) : "",
      run: () => actions.filter(code),
    })
  })
  for (const league of LEAGUES) {
    list.push({ group: "Table", label: `${league.name} table`, hint: "", run: () => actions.standings(league.code) })
  }
  for (const m of state.matches) {
    const score =
      m.state === "pre"
        ? m.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : `${m.home.score ?? 0}–${m.away.score ?? 0} ${m.status}`
    list.push({
      group: m.state === "in" ? "Live" : "Match",
      label: `${m.home.team.name} v ${m.away.team.name}`,
      hint: score,
      run: () => actions.match(m),
    })
  }
  const teams = new Set(state.matches.flatMap((m) => [m.home.team.name, m.away.team.name]))
  if (state.detail) teams.add(state.detail.match.home.team.name).add(state.detail.match.away.team.name)
  for (const team of [...teams].sort()) {
    const on = isFollowed(team)
    list.push({ group: on ? "Unfollow" : "Follow", label: `${on ? "☆" : "★"} ${team}`, hint: "", run: () => actions.follow(team) })
  }
  list.push(
    { group: "Export", label: "Save as Excel workbook (.xlsx)", hint: "e x", run: () => actions.exportAs("xlsx") },
    { group: "Export", label: "Save as CSV", hint: "e c", run: () => actions.exportAs("csv") },
    { group: "Export", label: "Save as Excel and CSV", hint: "e b", run: () => actions.exportAs("both") },
    { group: "View", label: state.minimal ? "Full view" : "Minimal view", hint: "m", run: () => actions.minimal() },
    { group: "Help", label: "Keyboard shortcuts", hint: "?", run: () => actions.help() },
  )
  if (state.screen === "match" && state.detail)
    list.push({ group: "View", label: "Replay highlights", hint: "p", run: () => actions.replay() })
  return list
}

// Going somewhere ranks above tables, and both above following a team, which typing "follow" finds.
const WEIGHT: Record<string, number> = { Table: 1, Export: 1, Help: 1, Follow: 2, Unfollow: 2 }

/** Entries whose words all appear in the query's, best first: by kind, then label starts before anywhere. */
export function filterEntries(all: Entry[], query: string): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return all.filter((e) => e.group !== "Follow" && e.group !== "Unfollow" && e.group !== "Table")
  const scored: [number, Entry][] = []
  for (const e of all) {
    const hay = `${e.label} ${e.group}`.toLowerCase()
    if (!words.every((w) => hay.includes(w))) continue
    const label = e.label.toLowerCase().replace(/^[^a-z0-9]+/, "")
    scored.push([(WEIGHT[e.group] ?? 0) * 2 + (label.startsWith(words[0]!) ? 0 : 1), e])
  }
  return scored.sort((a, b) => a[0] - b[0]).map(([, e]) => e)
}

export function drawPalette(frame: Frame, shown: Entry[]): void {
  const p = state.palette
  const width = Math.min(76, frame.rect.columns - 4)
  const height = Math.min(22, frame.rect.rows - 4)
  const box = center(frame.rect, width, height)
  box.y = Math.max(1, Math.floor(frame.rect.rows * 0.12))
  const bg = palette.panel
  paint(frame, box, { bg })
  const inner = drawBox(frame.cells, box, {
    border: "rounded",
    style: frame.styles.style({ fg: palette.accent, bg }),
    title: " Go to ",
    titleStyle: frame.styles.style({ fg: palette.accent, bg, bold: true }),
  })
  text(frame, inner.x + 1, inner.y, "›", { fg: palette.gold, bg, bold: true })
  Input.Root(
    frame,
    {
      id: "palette",
      label: "Go to",
      value: p.query,
      placeholder: "Search screens, competitions, matches, teams…",
      onValueChange: (v) => {
        p.query = v
        p.index = 0
      },
    },
    (root) => Input.Field(root, { x: inner.x + 3, y: inner.y, columns: inner.columns - 4, rows: 1 }),
  )
  for (let col = 0; col < inner.columns; col++) text(frame, inner.x + col, inner.y + 1, "─", { fg: palette.line, bg })
  const rows = inner.rows - 3
  p.index = Math.max(0, Math.min(p.index, shown.length - 1))
  const offset = Math.max(0, Math.min(p.index - Math.floor(rows / 2), shown.length - rows))
  if (!shown.length)
    text(frame, inner.x + 2, inner.y + 3, "Nothing matches. Try a team, a competition or “table”.", { fg: palette.dim, bg })
  for (let i = 0; i < rows && offset + i < shown.length; i++) {
    const e = shown[offset + i]!
    const y = inner.y + 2 + i
    const on = offset + i === p.index
    const rowBg = on ? palette.panelHi : bg
    paint(frame, { x: inner.x, y, columns: inner.columns, rows: 1 }, { bg: rowBg })
    text(frame, inner.x + 1, y, on ? "▶" : " ", { fg: palette.accent, bg: rowBg })
    text(frame, inner.x + 3, y, fit(e.group, 12), {
      fg: e.group === "Live" ? palette.live : palette.faint,
      bg: rowBg,
      bold: e.group === "Live",
    })
    const hintW = widthOf(e.hint)
    text(frame, inner.x + 16, y, fit(e.label, inner.columns - 19 - hintW), { fg: palette.text, bg: rowBg, bold: on })
    if (e.hint) text(frame, inner.x + inner.columns - hintW - 1, y, e.hint, { fg: palette.gold, bg: rowBg })
  }
  const foot = `↑↓ choose · ⏎ go · Esc close · ${shown.length} result${shown.length === 1 ? "" : "s"}`
  text(frame, inner.x + inner.columns - widthOf(foot) - 1, inner.y + inner.rows - 1, foot, { fg: palette.faint, bg })
}
