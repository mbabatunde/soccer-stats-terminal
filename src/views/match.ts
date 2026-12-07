// The match centre: a header with crests and the score, then tabs of stats, events, lineups and more.
import {
  type Frame,
  type Rect,
  ScrollArea,
  type Spring,
  Table,
  Tabs,
  createSpring,
  drawMeter,
  paint,
  split,
  text,
  widthOf,
  wrap,
} from "tui"
import { leagueOf } from "../leagues.ts"
import { drawCrest } from "../logos.ts"
import { TABS, type Tab, state } from "../state.ts"
import type { Match, MatchDetail, MatchEvent, Player, Shot } from "../types.ts"
import {
  type Row,
  S,
  drawPitch,
  drawPitchVertical,
  drawRow,
  grassAt,
  G,
  eventIcon,
  fit,
  formChips,
  inkOn,
  liveDot,
  mix,
  palette,
  rowWidth,
  sideColors,
  statusStyle,
  statusText,
} from "../ui.ts"
import { drawLoading, drawMessage } from "./chrome.ts"
import { drawScore } from "./score.ts"

type ScrollApi = { scroll: (key: import("tui").Key) => boolean; scrollTo: (offset: number) => boolean }

/** The open tab's scroll area, for keys that reach the app while the tabs have the focus. */
export let scrollApi: ScrollApi | null = null
let tabsApi: { open: (next: string) => boolean } | null = null

export function openTab(tab: Tab): void {
  if (tabsApi) tabsApi.open(tab)
  else state.tab = tab
}

export function drawMatch(frame: Frame, body: Rect): void {
  scrollApi = null
  const detail = state.detail
  if (!detail) {
    if (state.detailError) {
      drawMessage(frame, body, [
        [["Couldn't load this match", S.live]],
        [[state.detailError, S.dim]],
        [["", {}]],
        [
          [" r ", S.key],
          [" retry   ", S.dim],
          [" Esc ", S.key],
          [" back", S.dim],
        ],
      ])
    } else {
      drawLoading(frame, body, "Loading match centre")
    }
    return
  }
  const tall = body.rows >= 30
  const heroRows = tall ? (body.rows >= 36 ? 12 : 11) : 6
  const [hero, tabs, content] = split(body, "rows", [heroRows, 2, -1])
  drawHero(frame, hero!, detail.match, tall)

  // Tabs draw first after the header, so they take the focus and ← → switch them.
  paint(frame, { ...tabs!, rows: 1 }, { bg: palette.bg })
  Tabs.Root(
    frame,
    {
      id: "match-tabs",
      label: "Match sections",
      items: TABS.map((t, i) => ({ value: t.value, label: `${i + 1} ${t.label}` })),
      value: state.tab,
      onValueChange: (value) => (state.tab = value as Tab),
    },
    (root) => {
      tabsApi = root.api
      Tabs.List(root, { x: tabs!.x + 1, y: tabs!.y, columns: tabs!.columns - 2, rows: 1 })
    },
  )
  for (let col = 0; col < tabs!.columns; col++) text(frame, tabs!.x + col, tabs!.y + 1, "─", { fg: palette.line })
  const inner = { x: content!.x + 1, y: content!.y, columns: content!.columns - 2, rows: content!.rows }
  switch (state.tab) {
    case "overview":
      drawOverview(frame, inner, detail)
      break
    case "stats":
      scrolled(frame, inner, "stats", statsRows(frame, detail, inner.columns - 1))
      break
    case "timeline":
      scrolled(frame, inner, "timeline", timelineRows(detail, inner.columns - 1))
      break
    case "lineups":
      drawLineups(frame, inner, detail)
      break
    case "shots":
      drawShots(frame, inner, detail)
      break
    case "commentary":
      scrolled(frame, inner, "commentary", commentaryRows(detail, inner.columns - 1))
      break
    case "table":
      drawTable(frame, inner, detail)
      break
  }
}

function drawHero(frame: Frame, rect: Rect, match: Match, tall: boolean): void {
  const bg = palette.panel
  paint(frame, rect, { bg })
  const colors = sideColors(match)
  const animate = state.options.animations
  // A team-colored band down each side.
  paint(frame, { x: rect.x, y: rect.y, columns: 1, rows: rect.rows }, { bg: colors.home })
  paint(frame, { x: rect.x + rect.columns - 1, y: rect.y, columns: 1, rows: rect.rows }, { bg: colors.away })

  // Crests as large as the header allows: square on screen, as a cell is twice as tall as wide.
  const crestH = tall ? rect.rows - 2 : 0
  const crestW = tall ? Math.min(crestH * 2, Math.max(12, Math.floor((rect.columns - 80) / 2))) : 0
  const nameW = Math.max(12, Math.floor((rect.columns - 2 * crestW - 30) / 2))
  const midW = rect.columns - 2 * (crestW + nameW) - 4
  const midX = rect.x + 2 + crestW + nameW
  const y0 = rect.y + (tall ? 1 : 0)

  for (const sideName of ["home", "away"] as const) {
    const s = match[sideName]
    const isHome = sideName === "home"
    const crestX = isHome ? rect.x + 2 : rect.x + rect.columns - 2 - crestW
    const nameX = isHome ? rect.x + 2 + crestW + 1 : midX + midW
    if (tall) {
      const box = { x: crestX, y: y0, columns: crestW, rows: crestH }
      if (!drawCrest(frame, box, s.team.logo, bg)) {
        paint(frame, { x: crestX + 3, y: y0 + 1, columns: crestW - 6, rows: crestH - 2 }, { bg: colors[sideName] })
        text(frame, crestX + Math.floor((crestW - s.team.abbr.length) / 2), y0 + Math.floor(crestH / 2), s.team.abbr, {
          bg: colors[sideName],
          fg: inkOn(colors[sideName]),
          bold: true,
        })
      }
    }
    const align = isHome ? "right" : "left"
    const nameY = y0 + (tall ? 2 : 1)
    text(frame, nameX, nameY, fit(s.team.name.toUpperCase(), nameW - 1, align), { fg: palette.text, bg, bold: true })
    text(frame, nameX, nameY + 1, fit(s.record ? `${s.record}` : s.team.abbr, nameW - 1, align), { fg: palette.faint, bg })
    if (s.form) {
      const chips = formChips(s.form)
      const width = rowWidth(chips)
      drawRow(frame, isHome ? nameX + nameW - 1 - width : nameX, nameY + 3, chips, rect)
    }
    // Scorers under each name.
    if (tall) {
      const goals = match.events.filter((e) => e.side === sideName && e.kind.includes("goal") && e.kind !== "penalty-miss")
      const reds = match.events.filter((e) => e.side === sideName && (e.kind === "red" || e.kind === "second-yellow"))
      const lines = [
        ...goals.map((g) => `${g.player} ${g.minute}${g.kind === "own-goal" ? " OG" : g.kind === "penalty-goal" ? " P" : ""} ${G.ball}`),
        ...reds.map((r) => `${r.player} ${r.minute} ${G.red}`),
      ]
      lines.slice(0, 3).forEach((l, i) => {
        const shown = isHome ? l : l.replace(/^(.*) (\S+)$/, "$2 $1")
        text(frame, nameX, nameY + 5 + i, fit(shown, nameW - 1, align), { fg: palette.dim, bg })
      })
      if (lines.length > 3) text(frame, nameX, nameY + 8, fit(`+${lines.length - 3} more`, nameW - 1, align), { fg: palette.faint, bg })
    }
  }

  // The score in block digits, the clock, and how far the match has gone.
  const league = leagueOf(match.league)
  const leagueLine = fit(`${league.name}${match.note ? ` · ${match.note}` : ""}`, midW, "center")
  text(frame, midX, y0, leagueLine, { fg: league.color, bg })
  if (tall && match.venue) text(frame, midX, y0 + 1, fit(match.venue, midW, "center"), { fg: palette.faint, bg })
  if (match.state === "pre") {
    const t = match.date.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })
    text(frame, midX, y0 + 2, fit(t, midW, "center"), { fg: palette.blue, bg, bold: true })
    const until = match.date.getTime() - Date.now()
    if (until > 0) {
      const h = Math.floor(until / 3_600_000)
      const m = Math.floor((until % 3_600_000) / 60_000)
      const s = Math.floor((until % 60_000) / 1000)
      text(frame, midX, y0 + 3, fit(`kicks off in ${h ? `${h}h ` : ""}${m}m ${s}s`, midW, "center"), { fg: palette.faint, bg })
    }
  } else if (tall) {
    const flash = Date.now() - (state.flashes.get(match.id) ?? 0) < 6000
    const color =
      flash && animate
        ? mix(palette.gold, "#ffffff", 0.5 + 0.5 * Math.sin(frame.time / 90))
        : match.state === "in"
          ? "#fecaca"
          : palette.text
    if (flash && animate) frame.animate()
    drawScore(frame, `hero-${match.id}`, midX, y0 + 2, midW, match.home.score ?? 0, match.away.score ?? 0, { fg: color, bg }, animate)
  } else {
    const score = `${match.home.score ?? 0} - ${match.away.score ?? 0}`
    text(frame, midX, y0 + 2, fit(score, midW, "center"), { fg: palette.text, bg, bold: true })
  }
  const statusY = y0 + (tall ? 8 : 3)
  const status = statusText(match)
  const statusRow: Row =
    match.state === "in"
      ? [liveDot(frame.time, animate), [` LIVE  ${status}`, statusStyle(match, frame.time, animate)]]
      : [[status || match.statusDetail, statusStyle(match, frame.time, animate)]]
  drawRow(frame, midX + Math.floor((midW - rowWidth(statusRow)) / 2), statusY, statusRow, rect, { bg })
  if (match.state !== "pre" && tall) {
    const progress = match.state === "post" ? 1 : Math.min(1, match.clock / 5400)
    const barW = Math.min(30, midW - 4)
    const barX = midX + Math.floor((midW - barW) / 2)
    drawMeter(frame, { x: barX, y: statusY + 1, columns: barW, rows: 1 }, progress, {
      style: { fg: match.state === "in" ? palette.live : palette.accentDim, bg: "#1e293b" },
      track: { fg: "#1e293b", bg: "#1e293b" },
    })
    // Half-time mark.
    text(frame, barX + Math.floor(barW / 2), statusY + 1, "┊", { fg: palette.faint, bg: "#1e293b" })
  }
}

/** Rows in a scroll area: ↑ ↓ and the page keys scroll it, whatever has the focus. */
function scrolled(frame: Frame, rect: Rect, id: string, rows: Row[]): void {
  ScrollArea.Root(frame, { id: `scroll-${id}`, label: id, total: rows.length }, (root) => {
    scrollApi = root.api
    ScrollArea.Viewport(root, rect, (viewport) => {
      const offset = viewport.api.offset()
      for (let i = 0; i < viewport.rect.rows && offset + i < rows.length; i++) {
        drawRow(frame, viewport.rect.x, viewport.rect.y + i, rows[offset + i]!, viewport.rect)
      }
    })
  })
}

// ── Stats ───────────────────────────────────────────────────────────────────────────────────

const springs = new Map<string, Spring>()

/** A stat's home share, 0..1, springing toward its value: bars grow in and move as it changes. */
function share(key: string, value: number, frame: Frame): number {
  let spring = springs.get(key)
  if (!spring) {
    spring = createSpring(0.5, { stiffness: 90, damping: 18 })
    springs.set(key, spring)
  }
  if (!state.options.animations) spring.set(value)
  else if (spring.target !== value) spring.to(value)
  return spring.update(frame)
}

/** Restarts the bars from the middle: called when the stats come into view. */
export function resetBars(): void {
  for (const spring of springs.values()) spring.set(0.5)
}

export function barRow(
  frame: Frame,
  key: string,
  home: number,
  away: number,
  width: number,
  colors: { home: `#${string}`; away: `#${string}` },
): Row {
  const total = home + away
  const target = total > 0 ? home / total : 0.5
  const value = share(key, target, frame)
  const cells = Math.max(10, width)
  const homeCells = value * cells
  const full = Math.floor(homeCells)
  const partial = homeCells - full
  const blocks = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"]
  const row: Row = []
  if (total === 0) return [["─".repeat(cells), { fg: palette.line }]]
  row.push(["█".repeat(full), { fg: colors.home }])
  if (full < cells) {
    const edge = blocks[Math.round(partial * 7)] ?? ""
    if (edge) row.push([edge, { fg: colors.home, bg: colors.away }])
    row.push(["█".repeat(Math.max(0, cells - full - (edge ? 1 : 0))), { fg: colors.away }])
  }
  return row
}

function statsRows(frame: Frame, detail: MatchDetail, width: number): Row[] {
  const match = detail.match
  if (!detail.stats.length) return emptyRows(match.state === "pre" ? "Stats appear once the match kicks off." : "No stats for this match.")
  const colors = sideColors(match)
  const rows: Row[] = []
  const barWidth = Math.min(72, width - 4)
  const pad = " ".repeat(Math.max(0, Math.floor((width - barWidth) / 2)))
  rows.push([
    [pad, {}],
    [fit(`● ${match.home.team.name}`, Math.floor(barWidth / 2)), { fg: colors.home, bold: true }],
    [fit(`${match.away.team.name} ●`, Math.ceil(barWidth / 2), "right"), { fg: colors.away, bold: true }],
  ])
  rows.push([])
  for (const stat of detail.stats) {
    const label = stat.label
    const homeBetter = stat.home > stat.away
    const awayBetter = stat.away > stat.home
    const reversed = stat.key === "foulsCommitted" || stat.key.includes("Cards") || stat.key === "offsides"
    const hs = { fg: homeBetter ? (reversed ? palette.dim : palette.text) : palette.dim, bold: homeBetter && !reversed }
    const as = { fg: awayBetter ? (reversed ? palette.dim : palette.text) : palette.dim, bold: awayBetter && !reversed }
    const sideW = 8
    rows.push([
      [pad, {}],
      [fit(stat.homeText, sideW), hs],
      [fit(label, barWidth - sideW * 2, "center"), { fg: palette.dim }],
      [fit(stat.awayText, sideW, "right"), as],
    ])
    rows.push([[pad, {}], ...barRow(frame, stat.key, stat.home, stat.away, barWidth, colors)])
    rows.push([])
  }
  return rows
}

function emptyRows(message: string): Row[] {
  return [[], [[`  ${message}`, S.dim]]]
}

// ── Timeline ────────────────────────────────────────────────────────────────────────────────

function eventLabel(e: MatchEvent): string {
  const tag = e.kind === "own-goal" ? " (OG)" : e.kind === "penalty-goal" ? " (pen)" : e.kind === "penalty-miss" ? " (pen missed)" : ""
  if (e.kind === "sub") return `${e.player} ↑  ${e.secondary} ↓`
  if (e.kind.includes("goal") && e.secondary) return `${e.player}${tag}  (${e.secondary})`
  return `${e.player || e.text}${tag}`
}

function timelineRows(detail: MatchDetail, width: number): Row[] {
  const events = [...detail.timeline].sort((a, b) => b.period - a.period || b.clock - a.clock)
  if (!events.length) return emptyRows("No events yet.")
  const colors = sideColors(detail.match)
  const half = Math.floor((width - 9) / 2)
  const rows: Row[] = [
    [
      [fit(detail.match.home.team.name, half, "right"), { fg: colors.home, bold: true }],
      ["         ", {}],
      [fit(detail.match.away.team.name, half), { fg: colors.away, bold: true }],
    ],
    [],
  ]
  for (const e of events) {
    const minute = fit(e.minute || "", 7, "center")
    const important = e.kind.includes("goal") && e.kind !== "penalty-miss"
    const style = important
      ? { fg: palette.gold, bold: true }
      : e.kind === "red" || e.kind === "second-yellow"
        ? { fg: palette.live }
        : S.text
    if (e.kind === "period" || !e.side) {
      const label = e.text.replace(/,? [A-Z][^,]+ \d+, [A-Z][^,]+ \d+\.?$/, "") || e.text
      rows.push([[fit(`── ${label} ──`, width, "center"), { fg: palette.faint }]])
      continue
    }
    const label = `${eventLabel(e)} ${eventIcon(e.kind)}`
    if (e.side === "home") {
      rows.push([
        [fit(label, half, "right"), style],
        [" ", {}],
        [minute, { fg: palette.dim, bg: "#1e293b" }],
        [" ", {}],
      ])
    } else {
      rows.push([
        [" ".repeat(half), {}],
        [" ", {}],
        [minute, { fg: palette.dim, bg: "#1e293b" }],
        [" ", {}],
        [fit(`${eventIcon(e.kind)} ${eventLabel(e)}`, half), style],
      ])
    }
  }
  return rows
}

// ── Commentary ──────────────────────────────────────────────────────────────────────────────

function commentaryRows(detail: MatchDetail, width: number): Row[] {
  if (!detail.commentary.length) return emptyRows("No commentary yet.")
  const rows: Row[] = []
  const textWidth = Math.max(20, width - 12)
  for (const c of detail.commentary) {
    const seen = state.freshComments.get(c.id)
    const fresh = seen !== undefined && Date.now() - seen < 60_000
    const goal = c.kind.startsWith("goal")
    const card = c.kind.includes("card")
    const icon = goal
      ? eventIcon("goal")
      : card
        ? c.kind.includes("red")
          ? G.red
          : G.yellow
        : c.kind === "substitution"
          ? "⇄ "
          : c.kind.includes("shot")
            ? "◎ "
            : "  "
    const style = goal ? { fg: palette.gold, bold: true } : fresh ? { fg: palette.text, bold: true } : S.text
    const lines = wrap(c.text, textWidth)
    lines.forEach((line, i) => {
      rows.push([
        [i === 0 ? fit(c.minute, 7, "right") : "       ", { fg: palette.accent }],
        [i === 0 ? ` ${icon} ` : "    ", {}],
        [line, style],
        ...(fresh && i === 0 ? [[" NEW ", { fg: "#052e16", bg: palette.accent, bold: true }] as [string, object]] : []),
      ])
    })
    rows.push([])
  }
  return rows
}

// ── Overview ────────────────────────────────────────────────────────────────────────────────

function drawOverview(frame: Frame, rect: Rect, detail: MatchDetail): void {
  const match = detail.match
  const wide = rect.columns >= 90
  const [left, right] = wide ? split(rect, "columns", [-1, -1], 3) : [rect, null]
  const colors = sideColors(match)

  // Left: the match in a few numbers, then the key moments.
  let y = left!.y
  const put = (row: Row, area: Rect) => {
    if (y < area.y + area.rows) drawRow(frame, area.x, y++, row, area)
  }
  const heading = (label: string, area: Rect) => put([[label, { fg: palette.accent, bold: true }]], area)
  heading("KEY STATS", left!)
  y++
  const picks = ["possessionPct", "totalShots", "shotsOnTarget", "wonCorners", "foulsCommitted"]
  const stats = detail.stats.filter((s) => picks.includes(s.key))
  if (!stats.length) put([[match.state === "pre" ? "Stats appear once the match kicks off." : "No stats available.", S.dim]], left!)
  for (const stat of stats) {
    const barW = Math.max(10, left!.columns - 4)
    put(
      [
        [fit(stat.homeText, 6), S.bold],
        [fit(stat.label, barW - 8, "center"), S.dim],
        [fit(stat.awayText, 6, "right"), S.bold],
      ],
      left!,
    )
    put(barRow(frame, `ov-${stat.key}`, stat.home, stat.away, barW, colors), left!)
  }
  y++
  heading("KEY MOMENTS", left!)
  y++
  const moments = detail.timeline.filter((e) => e.kind !== "period" && e.kind !== "other" && e.kind !== "sub")
  if (!moments.length) put([["Nothing yet.", S.dim]], left!)
  for (const e of moments) {
    const team = e.side === "home" ? match.home.team.abbr : e.side === "away" ? match.away.team.abbr : ""
    const color = e.side === "home" ? colors.home : colors.away
    put(
      [
        [fit(e.minute, 7), { fg: palette.dim }],
        [`${eventIcon(e.kind)} `, {}],
        [fit(team, 4), { fg: color, bold: true }],
        [eventLabel(e), e.kind.includes("goal") && e.kind !== "penalty-miss" ? { fg: palette.gold, bold: true } : S.text],
      ],
      left!,
    )
  }

  if (!right) return
  y = right.y
  heading("MATCH INFO", right)
  y++
  const info: [string, string][] = [
    ["Kick-off", match.date.toLocaleString([], { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })],
    ["Venue", [match.venue, match.city].filter(Boolean).join(", ")],
    ["Attendance", match.attendance ? match.attendance.toLocaleString() : ""],
    ["Referee", detail.referee],
    ["Broadcast", match.broadcasts.join(", ")],
    ["Status", match.statusDetail],
  ]
  for (const [k, v] of info)
    if (v)
      put(
        [
          [fit(k, 12), S.faint],
          [v, S.text],
        ],
        right,
      )
  y++
  heading("RECENT FORM", right)
  y++
  for (const sideName of ["home", "away"] as const) {
    const games = detail.form[sideName]
    const team = match[sideName].team
    put(
      [[`${team.name}  `, { fg: colors[sideName], bold: true }], ...formChips(games.map((g) => g.result).join("") || match[sideName].form)],
      right,
    )
    for (const g of games.slice(0, 5)) {
      const resultColor = g.result === "W" ? "#4ade80" : g.result === "L" ? "#f87171" : palette.dim
      put(
        [
          ["  ", {}],
          [fit(g.result, 2), { fg: resultColor, bold: true }],
          [fit(g.score, 6), S.text],
          [fit(`${g.atVs} ${g.opponent}`, 12), S.dim],
          [Number.isNaN(g.date.getTime()) ? "" : g.date.toLocaleDateString([], { day: "numeric", month: "short" }), S.faint],
        ],
        right,
      )
    }
    y++
  }
  const standing = detail.standings.filter((r) => r.teamId === match.home.team.id || r.teamId === match.away.team.id)
  if (standing.length) {
    heading("LEAGUE POSITION", right)
    y++
    for (const r of standing) {
      put(
        [
          [fit(`${r.rank}.`, 4), S.bold],
          [fit(r.team, 22), S.text],
          [fit(`${r.points} pts`, 8), { fg: palette.accent, bold: true }],
          [`${r.won}W ${r.drawn}D ${r.lost}L`, S.dim],
        ],
        right,
      )
    }
  }
}

// ── Lineups ─────────────────────────────────────────────────────────────────────────────────

/** How far up the pitch a position plays, and which side: from its ESPN abbreviation. */
function placeOf(position: string): { depth: number; lateral: number } {
  const p = position.toUpperCase()
  const lateral = /(^L|-L$|^LW|^LB|^LM)/.test(p) ? -1 : /(^R|-R$|^RW|^RB|^RM)/.test(p) ? 1 : 0
  let depth = 3
  if (p === "G" || p === "GK") depth = 0
  else if (/CD|CB|^LB|^RB|^D/.test(p)) depth = 1
  else if (/WB/.test(p)) depth = 1.5
  else if (/DM/.test(p)) depth = 2
  else if (/AM/.test(p)) depth = 4
  else if (/^F|CF|ST|^LW|^RW|^W/.test(p)) depth = 5
  return { depth, lateral }
}

/** Starters in lines from the goalkeeper out, each from its left to its right. */
function formationLines(players: Player[], formation: string): Player[][] {
  const starters = players.filter((p) => p.starter)
  const keeper = starters.find((p) => placeOf(p.position).depth === 0) ?? starters[0]
  const outfield = starters
    .filter((p) => p !== keeper)
    .sort((a, b) => placeOf(a.position).depth - placeOf(b.position).depth || a.formationPlace - b.formationPlace)
  const counts = formation
    .split("-")
    .map(Number)
    .filter((n) => n > 0)
  const lines: Player[][] = keeper ? [[keeper]] : []
  if (counts.reduce((a, b) => a + b, 0) === outfield.length) {
    let at = 0
    for (const n of counts) {
      lines.push(outfield.slice(at, at + n))
      at += n
    }
  } else {
    const byDepth = new Map<number, Player[]>()
    for (const p of outfield) byDepth.set(placeOf(p.position).depth, [...(byDepth.get(placeOf(p.position).depth) ?? []), p])
    lines.push(...[...byDepth.entries()].sort((a, b) => a[0] - b[0]).map(([, list]) => list))
  }
  return lines.map((line) => [...line].sort((a, b) => placeOf(a.position).lateral - placeOf(b.position).lateral))
}

function playerTags(p: Player): string {
  return `${G.ball.repeat(Math.min(p.goals, 3))}${p.red ? G.red : p.yellow ? G.yellow : ""}${p.subbedOut ? "↓" : ""}`
}

function drawLineups(frame: Frame, rect: Rect, detail: MatchDetail): void {
  const { home, away } = detail.lineups
  const match = detail.match
  if (!home && !away) {
    drawMessage(frame, rect, [[["Lineups are usually out about an hour before kick-off.", S.dim]]])
    return
  }
  const colors = sideColors(match)
  if (rect.rows >= 22 && rect.columns >= 70) {
    drawLineupsVertical(frame, rect, detail)
    return
  }
  const benchW = rect.columns >= 130 ? 28 : 0
  const [homeBench, pitchArea, awayBench] = split(rect, "columns", [benchW, -1, benchW], benchW ? 1 : 0)
  const pitchH = Math.min(pitchArea!.rows - 1, 24)
  const pitch = { x: pitchArea!.x, y: pitchArea!.y + 1, columns: pitchArea!.columns, rows: pitchH }
  text(frame, pitch.x, pitchArea!.y, `${match.home.team.name}  ${home?.formation ?? ""}`, { fg: colors.home, bold: true })
  const awayTitle = `${away?.formation ?? ""}  ${match.away.team.name}`
  text(frame, pitch.x + pitch.columns - widthOf(awayTitle), pitchArea!.y, awayTitle, { fg: colors.away, bold: true })
  drawPitch(frame, pitch)

  const half = (pitch.columns - 2) / 2
  for (const [lineup, sideName] of [
    [home, "home"],
    [away, "away"],
  ] as const) {
    if (!lineup) continue
    const lines = formationLines(lineup.players, lineup.formation)
    const color = colors[sideName]
    lines.forEach((line, li) => {
      // Home attacks right from the left goal; away mirrors it.
      const along = lines.length > 1 ? li / (lines.length - 1) : 0
      const offset = 3 + along * (half - 9)
      const cx = Math.round(sideName === "home" ? pitch.x + 1 + offset : pitch.x + pitch.columns - 2 - offset)
      line.forEach((p, pi) => {
        // A team attacking right has its left at the top; attacking left, at the bottom.
        const t = (pi + 1) / (line.length + 1)
        const across = sideName === "home" ? t : 1 - t
        const cy = Math.round(pitch.y + 1 + across * (pitch.rows - 3))
        const chip = ` ${p.jersey || "?"} `
        const label = `${p.short.slice(0, 11)}${playerTags(p)}`
        const chipX = cx - Math.floor(widthOf(chip) / 2)
        text(frame, chipX, cy, chip, { bg: color, fg: inkOn(color), bold: true }, pitch)
        const lx = cx - Math.floor(widthOf(label) / 2)
        if (cy + 1 < pitch.y + pitch.rows - 1) {
          for (let i = 0; i < widthOf(label); i++) {
            const col = lx + i
            const stripe = Math.floor(((col - pitch.x) / pitch.columns) * 12) % 2 === 1
            paint(frame, { x: col, y: cy + 1, columns: 1, rows: 1 }, { bg: stripe ? palette.pitchAlt : palette.pitch })
          }
          text(frame, lx, cy + 1, label, { fg: "#f8fafc", bg: palette.pitch }, pitch)
        }
      })
    })
  }

  // Benches: beside the pitch when there's room, under it when not.
  const benchRows = (lineup: typeof home): Row[] => {
    if (!lineup) return []
    const subs = lineup.players.filter((p) => !p.starter)
    return subs.map((p) => [
      [p.subbedIn ? "↑ " : "  ", { fg: palette.accent, bold: true }],
      [fit(p.jersey, 3, "right"), S.faint],
      [` ${p.name}`, p.subbedIn ? S.text : S.dim],
      [` ${playerTags(p)}`, {}],
    ])
  }
  if (benchW) {
    for (const [area, lineup, sideName] of [
      [homeBench!, home, "home"],
      [awayBench!, away, "away"],
    ] as const) {
      text(frame, area.x, area.y, "SUBSTITUTES", { fg: colors[sideName], bold: true })
      benchRows(lineup).forEach((row, i) => i + 2 < area.rows && drawRow(frame, area.x, area.y + 2 + i, row, area))
    }
  } else {
    const below = { x: rect.x, y: pitch.y + pitch.rows + 1, columns: rect.columns, rows: rect.y + rect.rows - pitch.y - pitch.rows - 1 }
    if (below.rows > 2) {
      const [l, r] = split(below, "columns", [-1, -1], 2)
      for (const [area, lineup, sideName] of [
        [l!, home, "home"],
        [r!, away, "away"],
      ] as const) {
        text(frame, area.x, area.y, "SUBSTITUTES", { fg: colors[sideName], bold: true })
        benchRows(lineup).forEach((row, i) => i + 1 < area.rows && drawRow(frame, area.x, area.y + 1 + i, row, area))
      }
    }
  }
}

/** Players on a standing pitch: home from the bottom goal up, away from the top goal down. */
function drawLineupsVertical(frame: Frame, rect: Rect, detail: MatchDetail): void {
  const { home, away } = detail.lineups
  const match = detail.match
  const colors = sideColors(match)
  const benchW = rect.columns >= 110 ? Math.min(34, Math.floor((rect.columns - 60) / 2)) : 0
  const pitchW = Math.min(rect.columns - benchW * 2 - 4, 90)
  const pitch = {
    x: rect.x + benchW + Math.floor((rect.columns - benchW * 2 - pitchW) / 2),
    y: rect.y,
    columns: pitchW,
    rows: Math.min(rect.rows, 34),
  }
  drawPitchVertical(frame, pitch)
  const halfRows = Math.floor(pitch.rows / 2)
  for (const [lineup, sideName] of [
    [home, "home"],
    [away, "away"],
  ] as const) {
    if (!lineup) continue
    const lines = formationLines(lineup.players, lineup.formation)
    const color = colors[sideName]
    const span = Math.max(1, halfRows - 4)
    lines.forEach((line, li) => {
      const along = lines.length > 1 ? li / (lines.length - 1) : 0
      // Home's keeper sits above the bottom goal line; away's below the top one.
      const cy = sideName === "home" ? Math.round(pitch.y + pitch.rows - 3 - along * span) : Math.round(pitch.y + 1 + along * span)
      line.forEach((p, pi) => {
        // Attacking up, a team's left is on the left; attacking down, on the right.
        const t = (pi + 1) / (line.length + 1)
        const across = sideName === "home" ? t : 1 - t
        const cx = Math.round(pitch.x + 1 + across * (pitch.columns - 2))
        const chip = ` ${p.jersey || "?"} `
        const label = `${p.short.slice(0, Math.max(6, Math.floor(pitch.columns / (line.length + 1)) - 3))}${playerTags(p)}`
        text(frame, cx - Math.floor(widthOf(chip) / 2), cy, chip, { bg: color, fg: inkOn(color), bold: true }, pitch)
        const lx = cx - Math.floor(widthOf(label) / 2)
        text(frame, lx, cy + 1, label, { fg: "#f8fafc", bg: grassAt(pitch, lx, cy + 1, true), bold: p.goals > 0 }, pitch)
      })
    })
  }
  // Team names and formations at their own ends.
  const awayTitle = ` ${match.away.team.name}  ${away?.formation ?? ""} `
  const homeTitle = ` ${match.home.team.name}  ${home?.formation ?? ""} `
  text(frame, pitch.x + 2, pitch.y, awayTitle, { fg: inkOn(colors.away), bg: colors.away, bold: true })
  text(frame, pitch.x + 2, pitch.y + pitch.rows - 1, homeTitle, { fg: inkOn(colors.home), bg: colors.home, bold: true })

  const bench = (area: Rect, lineup: typeof home, sideName: "home" | "away") => {
    if (!lineup) return
    text(frame, area.x, area.y, `${match[sideName].team.name.toUpperCase()}`, { fg: colors[sideName], bold: true }, area)
    text(frame, area.x, area.y + 1, "Substitutes", S.faint, area)
    lineup.players
      .filter((p) => !p.starter)
      .forEach((p, i) => {
        if (i + 3 >= area.rows) return
        drawRow(
          frame,
          area.x,
          area.y + 3 + i,
          [
            [p.subbedIn ? "↑ " : "  ", { fg: palette.accent, bold: true }],
            [fit(p.jersey, 3, "right"), S.faint],
            [` ${p.name}`, p.subbedIn ? S.text : S.dim],
            [` ${playerTags(p)}`, {}],
          ],
          area,
        )
      })
  }
  if (benchW) {
    bench(
      { x: rect.x, y: rect.y + Math.floor(pitch.rows / 2) + 1, columns: benchW, rows: rect.rows - Math.floor(pitch.rows / 2) - 1 },
      home,
      "home",
    )
    bench({ x: rect.x + rect.columns - benchW, y: rect.y, columns: benchW, rows: rect.rows }, away, "away")
  }
}

// ── Shot map ────────────────────────────────────────────────────────────────────────────────

const SHOT_MARK: Record<Shot["outcome"], string> = { goal: "⬤", on: "●", off: "○", blocked: "×" }

function drawShots(frame: Frame, rect: Rect, detail: MatchDetail): void {
  const match = detail.match
  const shots = detail.shots
  const colors = sideColors(match)
  const legendW = rect.columns >= 110 ? 30 : 0
  const [pitchArea, legend] = split(rect, "columns", [-1, legendW], legendW ? 2 : 0)
  const pitchH = Math.min(pitchArea!.rows - 1, Math.max(12, Math.round(pitchArea!.columns * 0.32)))
  const pitch = { x: pitchArea!.x, y: pitchArea!.y + 1, columns: pitchArea!.columns, rows: Math.min(pitchH, pitchArea!.rows - 1) }
  text(frame, pitch.x, pitchArea!.y, `${match.home.team.name} attack →`, { fg: colors.home, bold: true })
  const awayLabel = `← ${match.away.team.name} attack`
  text(frame, pitch.x + pitch.columns - widthOf(awayLabel), pitchArea!.y, awayLabel, { fg: colors.away, bold: true })
  drawPitch(frame, pitch)
  if (!shots.length) {
    const msg = match.state === "pre" ? " Shots appear once the match kicks off. " : " No shot data for this match. "
    text(frame, pitch.x + Math.floor((pitch.columns - widthOf(msg)) / 2), pitch.y + Math.floor(pitch.rows / 2) - 2, msg, {
      fg: palette.text,
      bg: "#0b1220",
    })
  }
  // Goals last, so they draw on top.
  const order = { blocked: 0, off: 1, on: 2, goal: 3 }
  for (const shot of [...shots].sort((a, b) => order[a.outcome] - order[b.outcome])) {
    const along = shot.side === "home" ? shot.x / 100 : 1 - shot.x / 100
    const across = shot.side === "home" ? shot.y / 100 : 1 - shot.y / 100
    const cx = Math.round(pitch.x + 1 + along * (pitch.columns - 3))
    const cy = Math.round(pitch.y + 1 + across * (pitch.rows - 3))
    const stripe = Math.floor(((cx - pitch.x) / pitch.columns) * 12) % 2 === 1
    const color = shot.outcome === "goal" ? palette.gold : colors[shot.side]
    text(frame, cx, cy, SHOT_MARK[shot.outcome], { fg: color, bg: stripe ? palette.pitchAlt : palette.pitch, bold: true }, pitch)
  }
  if (!legendW) return
  const area = legend!
  let y = area.y
  const put = (row: Row) => {
    if (y < area.y + area.rows) drawRow(frame, area.x, y++, row, area)
  }
  put([["SHOTS", { fg: palette.accent, bold: true }]])
  y++
  for (const sideName of ["home", "away"] as const) {
    const mine = shots.filter((s) => s.side === sideName)
    const count = (o: Shot["outcome"]) => mine.filter((s) => s.outcome === o).length
    put([[match[sideName].team.name, { fg: colors[sideName], bold: true }]])
    put([[`  ${mine.length} shots · ${count("goal") + count("on")} on target`, S.dim]])
    put([[`  ${count("goal")} goals · ${count("blocked")} blocked`, S.dim]])
    y++
  }
  put([["KEY", { fg: palette.accent, bold: true }]])
  put([
    [`${SHOT_MARK.goal} `, { fg: palette.gold }],
    ["Goal", S.dim],
  ])
  put([
    [`${SHOT_MARK.on} `, S.text],
    ["On target", S.dim],
  ])
  put([
    [`${SHOT_MARK.off} `, S.text],
    ["Off target", S.dim],
  ])
  put([
    [`${SHOT_MARK.blocked} `, S.text],
    ["Blocked", S.dim],
  ])
  y++
  const goals = shots.filter((s) => s.outcome === "goal")
  if (goals.length) {
    put([["GOALS", { fg: palette.accent, bold: true }]])
    for (const g of goals)
      put([
        [fit(g.minute, 7), S.faint],
        [g.player, { fg: colors[g.side] }],
      ])
  }
}

// ── Table ───────────────────────────────────────────────────────────────────────────────────

export function standingsTable(
  frame: Frame,
  rect: Rect,
  id: string,
  rows: MatchDetail["standings"],
  highlight: string[],
  compact = false,
): void {
  if (compact) return compactTable(frame, rect, id, rows, highlight)
  const columns = [
    { label: "#", width: 3, align: "right" as const },
    { label: "Team" },
    { label: "P", width: 3, align: "right" as const },
    { label: "W", width: 3, align: "right" as const },
    { label: "D", width: 3, align: "right" as const },
    { label: "L", width: 3, align: "right" as const },
    ...(rows.some((r) => r.goalsFor || r.goalsAgainst)
      ? [
          { label: "GF", width: 4, align: "right" as const },
          { label: "GA", width: 4, align: "right" as const },
        ]
      : []),
    { label: "GD", width: 4, align: "right" as const },
    { label: "Pts", width: 4, align: "right" as const },
    ...(rect.columns >= 90 ? [{ label: "Zone", width: 26 }] : []),
  ]
  Table.Root(
    frame,
    {
      id,
      label: "Standings",
      columns,
      rows: rows.map((r) => ({
        value: r.teamId || r.team,
        cells: [
          String(r.rank),
          `${highlight.includes(r.teamId) ? "▶ " : "  "}${r.team}`,
          String(r.played),
          String(r.won),
          String(r.drawn),
          String(r.lost),
          ...(rows.some((x) => x.goalsFor || x.goalsAgainst) ? [String(r.goalsFor), String(r.goalsAgainst)] : []),
          r.goalDiff,
          String(r.points),
          r.note,
        ],
      })),
      value: highlight[0] ?? "",
    },
    (root) => {
      Table.Content(root, rect)
      // Zone colors down the left edge (Champions League, Europa, relegation), following the scroll.
      const offset = root.state.offset
      for (let i = 0; i < rect.rows - 1 && offset + i < rows.length; i++) {
        const color = rows[offset + i]?.noteColor
        if (color && /^#[0-9a-f]{6}$/i.test(color)) text(frame, rect.x - 1, rect.y + 1 + i, "▎", { fg: color as `#${string}` })
      }
    },
  )
}

/** Rank, team, goal difference and points: the table at a glance. */
function compactTable(frame: Frame, rect: Rect, id: string, rows: MatchDetail["standings"], highlight: string[]): void {
  Table.Root(
    frame,
    {
      id,
      label: "Standings",
      columns: [
        { label: "#", width: 3, align: "right" as const },
        { label: "Team" },
        { label: "GD", width: 4, align: "right" as const },
        { label: "Pts", width: 4, align: "right" as const },
      ],
      rows: rows.map((r) => ({
        value: r.teamId || r.team,
        cells: [String(r.rank), `${highlight.includes(r.teamId) ? "▶ " : "  "}${r.team}`, r.goalDiff, String(r.points)],
      })),
      value: highlight[0] ?? "",
    },
    (root) => Table.Content(root, rect),
  )
}

function drawTable(frame: Frame, rect: Rect, detail: MatchDetail): void {
  if (!detail.standings.length) {
    drawMessage(frame, rect, [[["No league table for this competition.", S.dim]]])
    return
  }
  const area = { x: rect.x + 1, y: rect.y, columns: Math.min(rect.columns - 1, 110), rows: rect.rows }
  standingsTable(frame, area, "match-table", detail.standings, [detail.match.home.team.id, detail.match.away.team.id])
}
