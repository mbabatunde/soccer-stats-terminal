// What every screen shares: the header bar, the footer's key hints, alerts, loading and help.
import { Dialog, type Frame, type Rect, center, drawBox, paint, text, widthOf } from "tui"
import { leagueOf } from "../leagues.ts"
import { ageToasts, state } from "../state.ts"
import { type Row, S, drawRow, fit, hints, liveDot, longDate, mix, palette, pulse, relativeDay, rowWidth } from "../ui.ts"

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]

export function spinner(frame: Frame): string {
  return SPINNER[Math.floor(frame.time / 80) % SPINNER.length]!
}

export function drawHeader(frame: Frame, rect: Rect): void {
  const animate = state.options.animations
  paint(frame, rect, S.header)
  const title: Row = [
    [" ⚽ ", { bg: palette.accent, fg: "#052e16", bold: true }],
    [" SOCCER STATS ", { bg: palette.accentDim, fg: "#dcfce7", bold: true }],
  ]
  let x = drawRow(frame, rect.x, rect.y, title, rect)
  x += 2
  let crumb: Row
  if (state.screen === "scores") {
    crumb = [
      ["◀ ", S.faint],
      [longDate(state.date), { ...S.headerBold }],
      [` (${relativeDay(state.date)})`, { ...S.header, fg: palette.dim }],
      [" ▶", S.faint],
    ]
  } else if (state.screen === "match") {
    const league = leagueOf(state.detail?.match.league ?? state.detailLeague)
    crumb = [
      ["Scores ", { ...S.header, fg: palette.dim }],
      ["› ", S.faint],
      [`${league.flag} ${league.name}`, { ...S.header, fg: league.color, bold: true }],
    ]
  } else {
    const league = leagueOf(state.standingsLeague)
    crumb = [
      ["Standings ", { ...S.header, fg: palette.dim }],
      ["◀ ", S.faint],
      [`${league.flag} ${league.name}`, { ...S.header, fg: league.color, bold: true }],
      [" ▶", S.faint],
    ]
  }
  drawRow(frame, x, rect.y, crumb, rect, { bg: palette.panel })

  // Right side: live count, freshness, and when the next update comes.
  const right: Row = []
  const live = state.matches.filter((m) => m.state === "in").length
  if (live > 0) {
    right.push(liveDot(frame.time, animate), [` ${live} LIVE `, { fg: palette.live, bold: true }], ["  ", {}])
  }
  const busy = state.screen === "match" ? state.detailLoading : state.screen === "standings" ? state.standingsLoading : state.loading
  if (busy) {
    right.push([`${spinner(frame)} updating`, { fg: palette.accent }])
  } else {
    const updated = state.screen === "match" ? state.detailUpdatedAt : state.updatedAt
    const wait = Math.max(0, Math.ceil((state.nextAt - Date.now()) / 1000))
    if (updated) {
      right.push([
        `updated ${new Date(updated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`,
        { fg: palette.dim },
      ])
      if (state.screen !== "standings") right.push([`  ⟳ ${wait}s`, { fg: palette.faint }])
    }
  }
  if (state.options.demo) right.push(["  DEMO", { fg: palette.gold, bold: true }])
  right.push([" ", {}])
  drawRow(frame, rect.x + rect.columns - rowWidth(right), rect.y, right, rect, { bg: palette.panel })
}

export function drawFooter(frame: Frame, rect: Rect, pairs: [string, string][]): void {
  paint(frame, rect, S.header)
  drawRow(frame, rect.x + 1, rect.y, hints(pairs), rect, { bg: palette.panel })
}

/** A ball bouncing across while the first load runs. */
export function drawLoading(frame: Frame, rect: Rect, label: string): void {
  const width = Math.min(36, rect.columns - 4)
  const area = center(rect, width, 6)
  const animate = state.options.animations
  const t = frame.time / 1000
  const x = Math.round(((Math.sin(t * 2.2) + 1) / 2) * (width - 2))
  const bounce = Math.abs(Math.sin(t * 5.5))
  const y = 3 - Math.round(bounce * 3)
  for (let col = 0; col < width; col++) text(frame, area.x + col, area.y + 4, "▔", { fg: palette.accentDim })
  text(frame, area.x + (animate ? x : Math.floor(width / 2)), area.y + (animate ? y : 3), "⚽")
  const message = `${spinner(frame)} ${label}`
  text(frame, area.x + Math.floor((width - widthOf(message)) / 2), area.y + 5, message, S.dim)
  if (animate) frame.animate()
}

export function drawMessage(frame: Frame, rect: Rect, lines: Row[]): void {
  const width = Math.max(...lines.map(rowWidth))
  const box = center(rect, Math.min(rect.columns, width), lines.length)
  lines.forEach((row, i) => drawRow(frame, box.x + Math.floor((box.columns - rowWidth(row)) / 2), box.y + i, row, rect))
}

/** Goal, card and kick-off alerts, stacked at the top right, sliding in and out. */
export function drawToasts(frame: Frame): void {
  ageToasts(Date.now())
  const width = Math.min(52, frame.rect.columns - 4)
  let y = 2
  for (const t of state.toasts) {
    const v = t.slide.update(frame)
    const x = frame.rect.x + frame.rect.columns - Math.round((width + 2) * v)
    const rect = { x, y, columns: width, rows: 4 }
    const age = Date.now() - t.born
    const flashing = t.kind === "goal" && age < 3000 && state.options.animations
    const accent = flashing ? mix(t.color, palette.gold, pulse(frame.time, 400)) : t.color
    paint(frame, rect, { bg: "#0f172a" })
    drawBox(frame.cells, rect, { border: "rounded", style: frame.styles.style({ fg: accent, bg: "#0f172a" }) })
    const icon = t.kind === "goal" ? "⚽ " : t.kind === "red" ? "🟥 " : t.kind === "kickoff" ? "▶ " : t.kind === "fulltime" ? "■ " : "• "
    text(
      frame,
      x + 2,
      y + 1,
      fit(`${icon}${t.title}`, width - 4),
      { fg: flashing ? accent : palette.text, bg: "#0f172a", bold: true },
      rect,
    )
    text(frame, x + 2, y + 2, fit(t.body, width - 4), { fg: palette.dim, bg: "#0f172a" }, rect)
    if (flashing || t.slide.moving) frame.animate()
    y += 4
  }
}

const HELP: [string, string][] = [
  ["Scores", ""],
  ["↑ ↓  j k", "Move between matches"],
  ["⏎ / click", "Open match centre"],
  ["← →  [ ]", "Previous / next day"],
  ["0", "All competitions"],
  ["1-9", "One competition (sidebar order)"],
  ["f", "Only the teams you follow"],
  ["l", "Live matches only"],
  ["Tab", "Switch panel"],
  ["/", "Search teams (Esc clears)"],
  ["s", "League standings"],
  ["t", "Jump to today"],
  ["", ""],
  ["Match centre", ""],
  ["← →  1-7", "Switch tab"],
  ["↑ ↓  PgUp PgDn", "Scroll"],
  ["[ ]", "Previous / next match"],
  ["f  F", "Follow home / away team"],
  ["p", "Replay the highlights"],
  ["v", "Watch the match video"],
  ["o", "Open match page in browser"],
  ["Esc / ⌫", "Back to scores"],
  ["", ""],
  ["Standings", ""],
  ["← →  1-9", "Change competition"],
  ["", ""],
  ["Replay", ""],
  ["space", "Pause / play"],
  ["← →", "Previous / next moment"],
  ["g", "Highlights, goals, or everything"],
  ["- +", "Slower / faster"],
  ["", ""],
  ["Anywhere", ""],
  [":  Ctrl+K", "Go to anything: type to find"],
  ["h", "Today's scores"],
  ["n", "Next live match"],
  ["m", "Minimal / full view"],
  ["e", "Save as Excel / CSV"],
  ["r", "Refresh now"],
  ["?", "This help"],
  ["q  Ctrl+C", "Quit"],
]

/** Where the help splits into a second column when the screen is wide enough. */
const HELP_BREAK = HELP.findIndex(([key]) => key === "Standings")

export function drawHelp(frame: Frame): void {
  const twoColumns = frame.rect.columns >= 108 && HELP.length + 4 > frame.rect.rows - 2
  const columns = twoColumns ? [HELP.slice(0, HELP_BREAK - 1), HELP.slice(HELP_BREAK)] : [HELP]
  const tall = Math.max(...columns.map((c) => c.length))
  const colWidth = 54
  Dialog.Root(
    frame,
    { id: "help", label: "Help", open: state.help, onOpenChange: (open) => (state.help = open), title: " Keyboard " },
    (root) => {
      const rect = center(
        frame.rect,
        Math.min(colWidth * columns.length + 2, frame.rect.columns - 2),
        Math.min(tall + 4, frame.rect.rows - 2),
      )
      Dialog.Content(root, rect, (content) => {
        const inner = content.rect
        columns.forEach((list, c) => {
          const x0 = inner.x + c * colWidth
          list.forEach(([key, label], i) => {
            if (i + 1 >= inner.rows) return
            const y = inner.y + 1 + i
            if (!label && key) {
              text(frame, x0 + 2, y, key.toUpperCase(), { fg: palette.accent, bold: true }, inner)
            } else if (key) {
              text(frame, x0 + 4, y, fit(key, 16), { fg: palette.gold, bold: true }, inner)
              text(frame, x0 + 21, y, fit(label, colWidth - 22), S.text, inner)
            }
          })
        })
        const tip = "Esc to close"
        text(frame, inner.x + inner.columns - widthOf(tip) - 2, inner.y + inner.rows - 1, tip, S.faint, inner)
      })
    },
  )
}
