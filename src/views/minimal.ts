// The minimal view (`--minimal`, or m): one line a match, and a match screen that is mostly the score.
// It shows the same matches and moments as the full view, with less around them.
import { type Frame, Listbox, type Rect, type StyleInput, createSpring, drawMeter, paint, split, text, widthOf } from "tui"
import { leagueOf } from "../leagues.ts"
import { pickVideo } from "../replay.ts"
import { isFollowed, state, visibleMatches } from "../state.ts"
import type { Match, MatchDetail, MatchEvent } from "../types.ts"
import {
  type Hex,
  type Row,
  S,
  drawRow,
  fit,
  G,
  liveDot,
  mix,
  palette,
  relativeDay,
  rowWidth,
  sideColors,
  statusStyle,
  statusText,
} from "../ui.ts"
import { drawLoading, drawMessage } from "./chrome.ts"
import { barRow } from "./match.ts"
import { drawScore } from "./score.ts"
import { drawSearch, lastName, openFromList } from "./scores.ts"

/** When the list last changed what it shows, for rows fading in one after another. */
let revealKey = ""
let revealAt = 0
/** When the highlighted match last changed, for its detail line easing in. */
let detailFor = ""
let detailAt = 0
let listOffset = 0

const REVEAL_MS = 260
const STAGGER_MS = 28

function isGoal(e: MatchEvent): boolean {
  return e.kind.includes("goal") && e.kind !== "penalty-miss"
}

/** Goals then red cards for one side, as short labels: "Saka 12'", "Rice 72' (red)". */
function momentsOf(match: Match, side: "home" | "away"): string[] {
  const goals = match.events
    .filter((e) => e.side === side && isGoal(e))
    .map((e) => `${lastName(e.player)} ${e.minute}${e.kind === "own-goal" ? " og" : e.kind === "penalty-goal" ? " p" : ""}`)
  const reds = match.events
    .filter((e) => e.side === side && (e.kind === "red" || e.kind === "second-yellow"))
    .map((e) => `${lastName(e.player)} ${e.minute} ${G.red}`)
  return [...goals, ...reds]
}

type Line = { kind: "league"; code: string } | { kind: "match"; match: Match } | { kind: "detail"; match: Match } | { kind: "gap" }

export function drawMinimalScores(frame: Frame, body: Rect): void {
  const animate = state.options.animations
  const matches = visibleMatches()
  let rect = body
  if (state.searching || state.search) {
    const [bar, rest] = split(body, "rows", [2, -1])
    drawSearch(frame, bar!)
    rect = rest!
  }
  const width = Math.min(rect.columns - 4, 66)

  if (!state.loaded && state.loading) return drawLoading(frame, rect, "Loading")
  if (state.error && !state.matches.length) {
    return drawMessage(frame, rect, [
      [["Couldn't load matches", S.live]],
      [
        [" r ", S.key],
        [" retry", S.dim],
      ],
    ])
  }
  if (!matches.length) {
    const why = state.search
      ? `No teams match “${state.search}”.`
      : state.filter === "live" || state.liveOnly
        ? "Nothing live."
        : "No matches."
    drawMessage(frame, rect, [
      [[why, S.dim]],
      [["", {}]],
      [
        [" ← → ", S.key],
        [" another day", S.dim],
      ],
    ])
  }

  // Leagues in the order they were asked for, each match a line, and the highlighted one opening a second.
  const order = state.options.leagues
  const sorted = [...matches].sort((a, b) => order.indexOf(a.league) - order.indexOf(b.league))
  state.order = sorted.map((m) => m.id)
  if (!sorted.some((m) => m.id === state.selected)) state.selected = sorted[0]?.id ?? ""
  const lines: Line[] = []
  let league = ""
  for (const m of sorted) {
    if (m.league !== league) {
      if (lines.length) lines.push({ kind: "gap" })
      lines.push({ kind: "league", code: m.league })
      league = m.league
    }
    lines.push({ kind: "match", match: m })
    if (m.id === state.selected && detailOf(m)) lines.push({ kind: "detail", match: m })
  }

  // A short list sits a third of the way down, rather than at the top of a tall window.
  const top = Math.max(1, Math.floor((rect.rows - lines.length) / 3))
  const area = { x: rect.x + Math.floor((rect.columns - width) / 2), y: rect.y + top, columns: width, rows: rect.rows - top - 1 }

  const key = `${state.date.toDateString()}|${state.filter}|${state.liveOnly}|${state.search}|${sorted.length}`
  if (key !== revealKey) {
    revealKey = key
    revealAt = Date.now()
  }
  if (detailFor !== state.selected) {
    detailFor = state.selected
    detailAt = Date.now()
  }

  // Keep the highlighted match, its detail line and its league's name in view.
  const at = lines.findIndex((l) => l.kind === "match" && l.match.id === state.selected)
  if (at >= 0) {
    const top = lines[at - 1]?.kind === "league" ? at - 1 : at
    const bottom = lines[at + 1]?.kind === "detail" ? at + 1 : at
    if (top < listOffset) listOffset = top
    if (bottom >= listOffset + area.rows) listOffset = bottom - area.rows + 1
  }
  listOffset = Math.max(0, Math.min(listOffset, Math.max(0, lines.length - area.rows)))

  let revealing = false
  Listbox.Root(
    frame,
    {
      id: "matches",
      label: "Matches",
      items: sorted.map((m) => ({ value: m.id, label: "▸" })),
      highlighted: state.selected,
      onHighlight: (value) => (state.selected = value),
      onValueChange: (value) => {
        const match = state.matches.find((m) => m.id === value)
        if (match) openFromList(match)
      },
    },
    (root) =>
      Listbox.Content(root, area, (content) => {
        for (let i = 0; i < area.rows && listOffset + i < lines.length; i++) {
          const line = lines[listOffset + i]!
          const row = { x: area.x, y: area.y + i, columns: area.columns, rows: 1 }
          // Each line fades in a moment after the one above it.
          const shown = animate ? Math.max(0, Math.min(1, (Date.now() - revealAt - i * STAGGER_MS) / REVEAL_MS)) : 1
          if (shown < 1) revealing = true
          const fade = (color: Hex) => mix(palette.bg, color, shown)
          if (line.kind === "league") {
            const l = leagueOf(line.code)
            text(frame, row.x + 2, row.y, l.name, { fg: fade(mix(palette.faint, l.color, 0.5)) }, row)
          } else if (line.kind === "match") {
            Listbox.Item(content, row, () => drawLine(frame, row, line.match, content.focused, fade), { value: line.match.id, label: "▸" })
          } else if (line.kind === "detail") {
            const opened = animate ? Math.min(1, (Date.now() - detailAt) / 220) : 1
            if (opened < 1) revealing = true
            drawDetail(frame, row, line.match, (color) => fade(mix(palette.bg, color, opened)))
          }
        }
        if (listOffset > 0) text(frame, area.x + area.columns - 1, area.y, "▲", S.faint)
        if (listOffset + area.rows < lines.length) text(frame, area.x + area.columns - 1, area.y + area.rows - 1, "▼", S.faint)
      }),
  )
  if (revealing) frame.animate()
}

/** Where the name columns go in a line of `width`: status, home, score, away. */
function columnsOf(width: number): { status: number; name: number; score: number } {
  const status = 10
  const score = 7
  return { status, score, name: Math.max(6, Math.floor((width - status - score - 2) / 2)) }
}

function drawLine(frame: Frame, row: Rect, match: Match, focused: boolean, fade: (color: Hex) => Hex): void {
  const animate = state.options.animations
  const selected = match.id === state.selected
  const flashAge = Date.now() - (state.flashes.get(match.id) ?? 0)
  const flashing = flashAge < 8000
  const bg = selected ? (focused ? palette.panelHi : palette.panel) : palette.bg
  paint(frame, row, { bg })
  const c = columnsOf(row.columns)
  let x = row.x
  text(frame, x, row.y, selected ? "›" : " ", { fg: palette.accent, bg, bold: true })
  const status = match.state === "in" ? `${liveDot(frame.time, animate)[0]} ${statusText(match)}` : statusText(match)
  const statusFg = (statusStyle(match, frame.time, animate).fg as Hex | undefined) ?? palette.dim
  text(frame, x + 1, row.y, fit(status, c.status - 1), { fg: fade(match.state === "post" ? palette.faint : statusFg), bg }, row)
  x += c.status
  const won = (side: "home" | "away") =>
    match.state === "post" && (match[side].score ?? 0) > (match[side === "home" ? "away" : "home"].score ?? 0)
  const star = (name: string) => (isFollowed(name) ? "★ " : "")
  const nameStyle = (side: "home" | "away"): StyleInput => ({
    fg: fade(match.state === "post" && !won(side) ? palette.dim : palette.text),
    bg,
    bold: won(side) || selected,
  })
  text(frame, x, row.y, fit(`${star(match.home.team.name)}${match.home.team.short}`, c.name, "right"), nameStyle("home"), row)
  x += c.name + 1
  const score = match.state === "pre" ? "v" : `${match.home.score ?? 0}  ${match.away.score ?? 0}`
  const scoreStyle: StyleInput = flashing
    ? { fg: "#1c1917", bg: animate ? mix(palette.gold, bg, flashAge / 8000) : palette.gold, bold: true }
    : { fg: fade(match.state === "pre" ? palette.faint : palette.text), bg, bold: true }
  text(frame, x, row.y, fit(score, c.score, "center"), scoreStyle, row)
  if (flashing && animate) frame.animate()
  x += c.score + 1
  const awayName = `${match.away.team.short}${star(match.away.team.name) ? " ★" : ""}`
  text(frame, x, row.y, fit(awayName, c.name), nameStyle("away"), row)
}

/** The highlighted match's second line: who scored, or when and where it's played. */
function detailOf(match: Match): { home: string; away: string } | { line: string } | null {
  const home = momentsOf(match, "home").join(", ")
  const away = momentsOf(match, "away").join(", ")
  if (home || away) return { home, away }
  if (match.state === "pre") {
    const when = match.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    return { line: `${when}${match.venue ? `  ·  ${match.venue}` : ""}` }
  }
  return null
}

function drawDetail(frame: Frame, row: Rect, match: Match, fade: (color: Hex) => Hex): void {
  const parts = detailOf(match)
  if (!parts) return
  const c = columnsOf(row.columns)
  const style = { fg: fade(palette.faint) }
  if ("line" in parts) {
    text(frame, row.x + c.status, row.y, fit(parts.line, c.name * 2 + c.score + 2, "center"), style, row)
    return
  }
  text(frame, row.x + c.status, row.y, fit(parts.home, c.name, "right"), style, row)
  text(frame, row.x + c.status + c.name + c.score + 2, row.y, fit(parts.away, c.name), style, row)
}

const progress = createSpring(0, { stiffness: 60, damping: 16 })
let progressFor = ""

export function drawMinimalMatch(frame: Frame, body: Rect, detail: MatchDetail): void {
  const match = detail.match
  const animate = state.options.animations
  const colors = sideColors(match)
  const width = Math.min(body.columns - 4, 80)
  const x0 = body.x + Math.floor((body.columns - width) / 2)
  let y = body.y + Math.max(1, Math.floor((body.rows - 22) / 3))
  const center = (value: string, style: StyleInput, at = y) => text(frame, x0 + Math.floor((width - widthOf(value)) / 2), at, value, style)
  const centerRow = (row: Row, at = y) => drawRow(frame, x0 + Math.floor((width - rowWidth(row)) / 2), at, row, body)

  // League and clock.
  const league = leagueOf(match.league)
  const status = statusText(match) || match.statusDetail
  centerRow(
    match.state === "in"
      ? [[`${league.name}   `, S.faint], liveDot(frame.time, animate), [` ${status}`, statusStyle(match, frame.time, animate)]]
      : [
          [`${league.name}   `, S.faint],
          [status, statusStyle(match, frame.time, animate)],
        ],
  )
  y += 2

  // Names either side of the score.
  const scoreW = 22
  const nameW = Math.floor((width - scoreW) / 2) - 2
  if (match.state === "pre") {
    const when = match.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    text(frame, x0, y + 2, fit(match.home.team.name, nameW, "right"), { fg: colors.home, bold: true })
    center(when, { fg: palette.blue, bold: true }, y + 2)
    text(frame, x0 + width - nameW, y + 2, fit(match.away.team.name, nameW), { fg: colors.away, bold: true })
    const until = match.date.getTime() - Date.now()
    if (until > 0) {
      const h = Math.floor(until / 3_600_000)
      const m = Math.floor((until % 3_600_000) / 60_000)
      center(`in ${h ? `${h}h ` : ""}${m}m`, S.faint, y + 3)
    }
  } else {
    text(frame, x0, y + 2, fit(match.home.team.name, nameW, "right"), { fg: colors.home, bold: true })
    text(frame, x0 + width - nameW, y + 2, fit(match.away.team.name, nameW), { fg: colors.away, bold: true })
    const flash = animate && Date.now() - (state.flashes.get(match.id) ?? 0) < 6000
    const fg = flash ? mix(palette.gold, "#ffffff", 0.5 + 0.5 * Math.sin(frame.time / 90)) : match.state === "in" ? "#fecaca" : palette.text
    if (flash) frame.animate()
    drawScore(frame, `minimal-${match.id}`, x0 + nameW + 2, y, scoreW, match.home.score ?? 0, match.away.score ?? 0, { fg }, animate)
  }
  y += 6

  // How far the match has gone, sliding along rather than jumping.
  if (match.state !== "pre") {
    const target = match.state === "post" ? 1 : Math.min(1, match.clock / 5400)
    if (progressFor !== match.id || !animate) {
      progressFor = match.id
      progress.set(animate ? 0 : target)
    }
    if (progress.target !== target) progress.to(target)
    const value = progress.update(frame)
    const barW = Math.min(36, width - 8)
    drawMeter(frame, { x: x0 + Math.floor((width - barW) / 2), y, columns: barW, rows: 1 }, value, {
      style: { fg: match.state === "in" ? palette.live : palette.accentDim, bg: palette.panel },
      track: { fg: palette.panel, bg: palette.panel },
    })
  }
  y += 2

  // Who scored, under their own side.
  const home = momentsOf(match, "home")
  const away = momentsOf(match, "away")
  for (let i = 0; i < Math.min(4, Math.max(home.length, away.length)); i++) {
    if (home[i]) text(frame, x0, y, fit(home[i]!, nameW, "right"), S.dim)
    if (away[i]) text(frame, x0 + width - nameW, y, fit(away[i]!, nameW), S.dim)
    y++
  }
  if (home.length || away.length) y++

  // Three numbers that tell most of the story.
  const picks = ["possessionPct", "totalShots", "shotsOnTarget"]
  const stats = picks.map((k) => detail.stats.find((s) => s.key === k)).filter((s) => s !== undefined)
  const barW = Math.min(48, width - 16)
  const bx = x0 + Math.floor((width - barW) / 2)
  for (const stat of stats) {
    if (y + 1 >= body.y + body.rows) break
    text(frame, bx - 7, y, fit(stat.homeText, 5, "right"), S.bold)
    drawRow(frame, bx, y, barRow(frame, `min-${stat.key}`, stat.home, stat.away, barW, colors), body)
    text(frame, bx + barW + 2, y, fit(stat.awayText, 5), S.bold)
    center(stat.label.toLowerCase(), S.faint, y + 1)
    y += 3
  }

  // The footer has the keys; a video is worth its own mention, as only some matches have one.
  const video = pickVideo(detail.videos)
  if (video && y < body.y + body.rows)
    centerRow(
      [
        [" v ", S.key],
        [` watch “${fit(video.title, Math.max(10, width - 30))}”`, S.faint],
      ],
      Math.min(body.y + body.rows - 1, y + 1),
    )
}

/** The header for the minimal view: the day (or the competition shown), and the live count. */
export function drawMinimalHeader(frame: Frame, rect: Rect): void {
  paint(frame, rect, { bg: palette.bg })
  let left: Row
  if (state.screen === "scores") {
    const filter =
      state.filter === "all" ? "" : state.filter === "live" ? "Live" : state.filter === "fav" ? "My teams" : leagueOf(state.filter).name
    left = [
      [` ${G.ball} `, {}],
      [relativeDay(state.date), S.bold],
      [`  ${state.date.toLocaleDateString([], { day: "numeric", month: "short" })}`, S.faint],
      ...(filter ? ([[`  ·  ${filter}`, { fg: palette.accent }]] as Row) : []),
    ]
  } else if (state.screen === "match") {
    left = [
      [` ${G.ball} `, {}],
      ["Scores", S.faint],
    ]
  } else {
    left = [
      [` ${G.ball} `, {}],
      ["Table", S.faint],
    ]
  }
  drawRow(frame, rect.x, rect.y, left, rect)
  const live = state.matches.filter((m) => m.state === "in").length
  const busy = state.screen === "match" ? state.detailLoading : state.loading
  const right: Row = []
  if (busy) right.push(["· ", { fg: palette.accent }])
  if (live) right.push(liveDot(frame.time, state.options.animations), [` ${live} live `, { fg: palette.live }])
  if (state.options.demo) right.push([" demo ", { fg: palette.gold }])
  drawRow(frame, rect.x + rect.columns - rowWidth(right) - 1, rect.y, right, rect)
}
