// The scoreboard: leagues on the left, the day's matches in the middle, the highlighted one on the right.
import { type Frame, type StyleInput, Input, Listbox, type Rect, paint, split, text, widthOf } from "tui"
import { leagueOf } from "../leagues.ts"
import { drawCrest } from "../logos.ts"
import { isFavourite, isFollowed, state, visibleMatches } from "../state.ts"
import type { Match, MatchEvent } from "../types.ts"
import {
  type Row,
  S,
  bigText,
  drawRow,
  G,
  eventIcon,
  fit,
  flagOf,
  inkOn,
  formChips,
  liveDot,
  mix,
  palette,
  relativeDay,
  sideColors,
  statusStyle,
  statusText,
} from "../ui.ts"
import { drawLoading, drawMessage } from "./chrome.ts"

/** The match list's first row in view, kept between frames. */
let listOffset = 0

/** Sidebar values carry a number first, so typeahead never takes the app's letter shortcuts. */
const sidebarValue = (index: number, code: string) => `${index}|${code}`

export function drawScores(frame: Frame, body: Rect): void {
  const wide = body.columns >= 124
  const sidebarWidth = body.columns >= 90 ? 26 : 0
  const previewWidth = wide ? Math.min(52, Math.floor(body.columns * 0.36)) : 0
  const [sidebar, main, preview] = split(body, "columns", [sidebarWidth, -1, previewWidth])
  const matches = visibleMatches()

  // The list draws first, so it takes the focus on the first frame.
  let listRect = main!
  if (state.searching || state.search) {
    const [bar, rest] = split(main!, "rows", [2, -1])
    drawSearch(frame, bar!)
    listRect = rest!
  }
  drawMatchList(frame, listRect, matches)
  if (sidebarWidth) drawSidebar(frame, sidebar!)
  if (previewWidth) {
    const match = matches.find((m) => m.id === state.selected) ?? matches[0]
    drawPreview(frame, preview!, match)
  }
}

export function drawSearch(frame: Frame, rect: Rect): void {
  paint(frame, { ...rect, rows: 1 }, { bg: palette.panel })
  text(frame, rect.x + 1, rect.y, "/", { fg: palette.gold, bg: palette.panel, bold: true }, rect)
  Input.Root(
    frame,
    {
      id: "search",
      label: "Search teams",
      value: state.search,
      placeholder: "Type a team name…",
      onValueChange: (value) => (state.search = value),
      onSubmit: () => {
        state.searching = false
        frame.focused = "matches/content"
      },
    },
    (root) => {
      if (state.searching) {
        Input.Field(root, { x: rect.x + 4, y: rect.y, columns: rect.columns - 5, rows: 1 })
      } else {
        text(frame, rect.x + 4, rect.y, `“${state.search}”`, { fg: palette.gold, bg: palette.panel, bold: true }, rect)
        text(frame, rect.x + 6 + widthOf(state.search) + 2, rect.y, "  / edit · Esc clear", { fg: palette.faint, bg: palette.panel }, rect)
      }
    },
  )
}

function drawSidebar(frame: Frame, rect: Rect): void {
  paint(frame, rect, { bg: palette.panel })
  text(frame, rect.x + 2, rect.y + 1, "COMPETITIONS", { fg: palette.faint, bg: palette.panel, bold: true })
  const counts = new Map<string, number>()
  for (const m of state.matches) counts.set(m.league, (counts.get(m.league) ?? 0) + 1)
  const live = state.matches.filter((m) => m.state === "in").length
  const entries: { code: string; label: Row }[] = [
    {
      code: "all",
      label: [
        [`${G.ball} `, {}],
        ["All matches", {}],
      ],
    },
    { code: "live", label: [liveDot(frame.time, state.options.animations), [" Live now", { fg: live ? palette.live : undefined }]] },
    ...(state.favourites.length
      ? [
          {
            code: "fav",
            label: [
              ["★ ", { fg: palette.gold }],
              ["My teams", {}],
            ] as Row,
          },
        ]
      : []),
    ...state.options.leagues.map((code) => {
      const league = leagueOf(code)
      return {
        code,
        label: [
          [`${flagOf(league)} `, {}],
          [league.name, {}],
        ] as Row,
      }
    }),
  ]
  const countOf = (code: string) =>
    code === "all"
      ? state.matches.length
      : code === "live"
        ? live
        : code === "fav"
          ? state.matches.filter(isFavourite).length
          : (counts.get(code) ?? 0)
  // A non-empty label that isn't a digit or letter keeps typeahead off the 0-9 and letter shortcuts.
  const items = entries.map((e, i) => ({ value: sidebarValue(i, e.code), label: "▸" }))
  const current =
    items[
      Math.max(
        0,
        entries.findIndex((e) => e.code === state.filter),
      )
    ]!.value
  const area = { x: rect.x, y: rect.y + 3, columns: rect.columns, rows: rect.rows - 3 }
  Listbox.Root(
    frame,
    {
      id: "leagues",
      label: "Competitions",
      items,
      value: current,
      highlighted: current,
      activation: "automatic",
      onValueChange: (value) => {
        state.filter = value.split("|")[1] ?? "all"
        state.selected = ""
        listOffset = 0
      },
      onHighlight: (value) => {
        state.filter = value.split("|")[1] ?? "all"
        state.selected = ""
        listOffset = 0
      },
    },
    (root) =>
      Listbox.Content(root, area, (content) => {
        entries.forEach((entry, i) => {
          if (i >= area.rows) return
          const row = { x: area.x, y: area.y + i, columns: area.columns, rows: 1 }
          Listbox.Item(
            content,
            row,
            (item) => {
              const on = entry.code === state.filter
              const focused = content.focused
              const bg = on ? (focused ? palette.panelHi : "#131d33") : palette.panel
              paint(frame, row, { bg })
              if (on)
                text(frame, row.x, row.y, "▌", {
                  fg: entry.code === "live" ? palette.live : entry.code === "fav" ? palette.gold : leagueOf(entry.code).color,
                  bg,
                })
              const count = countOf(entry.code)
              drawRow(frame, row.x + 2, row.y, entry.label, row, {
                bg,
                fg: on ? palette.text : count ? palette.dim : palette.faint,
                bold: on,
              })
              const tag = count ? String(count) : "–"
              text(frame, row.x + row.columns - tag.length - 2, row.y, tag, { bg, fg: on ? palette.accent : palette.faint }, row)
            },
            items[i],
          )
        })
      }),
  )
  const hint = "Tab ⇄ switch panel"
  if (rect.rows > entries.length + 6) text(frame, rect.x + 2, rect.y + rect.rows - 2, hint, { fg: palette.faint, bg: palette.panel }, rect)
}

type ListRow = { kind: "header"; league: string; count: number } | { kind: "match"; match: Match } | { kind: "gap" }

function drawMatchList(frame: Frame, rect: Rect, matches: Match[]): void {
  const area = { x: rect.x + 1, y: rect.y + 1, columns: rect.columns - 2, rows: rect.rows - 1 }
  if (!state.loaded && state.loading) {
    drawLoading(frame, rect, "Fetching today's fixtures")
  } else if (state.error && !state.matches.length) {
    drawMessage(frame, rect, [
      [["Couldn't load matches", S.live]],
      [[state.error, S.dim]],
      [["", {}]],
      [
        ["Press ", S.dim],
        [" r ", S.key],
        [" to retry", S.dim],
      ],
    ])
  } else if (!matches.length) {
    const why = state.search
      ? `No teams match “${state.search}”.`
      : state.filter === "live" || state.liveOnly
        ? "Nothing live right now."
        : `No matches ${relativeDay(state.date).toLowerCase() === "today" ? "today" : `on ${state.date.toDateString()}`}.`
    drawMessage(frame, rect, [
      [[G.ball, {}]],
      [["", {}]],
      [[why, S.bold]],
      [["", {}]],
      [
        [" ← → ", S.key],
        [" change day   ", S.dim],
        [" t ", S.key],
        [" today   ", S.dim],
        [" Tab ", S.key],
        [" competitions", S.dim],
      ],
    ])
  }

  // Group by league, in the order the sidebar lists them.
  const order = state.options.leagues
  const groups = new Map<string, Match[]>()
  for (const m of [...matches].sort((a, b) => order.indexOf(a.league) - order.indexOf(b.league))) {
    groups.set(m.league, [...(groups.get(m.league) ?? []), m])
  }
  const rows: ListRow[] = []
  for (const [league, list] of groups) {
    if (rows.length) rows.push({ kind: "gap" })
    rows.push({ kind: "header", league, count: list.length })
    for (const match of list) rows.push({ kind: "match", match })
  }
  const ordered = rows.flatMap((r) => (r.kind === "match" ? [r.match] : []))
  const items = ordered.map((m) => ({ value: m.id, label: "▸" }))
  state.order = ordered.map((m) => m.id)
  if (!ordered.some((m) => m.id === state.selected)) state.selected = ordered[0]?.id ?? ""

  // Keep the highlighted match in view, with its league's header when there's room.
  const at = rows.findIndex((r) => r.kind === "match" && r.match.id === state.selected)
  if (at >= 0) {
    if (at < listOffset + 1)
      listOffset = Math.max(0, at - (rows[at - 1]?.kind === "header" ? 1 : 0) - (rows[at - 2]?.kind === "gap" ? 0 : 0))
    if (at >= listOffset + area.rows) listOffset = at - area.rows + 1
  }
  listOffset = Math.max(0, Math.min(listOffset, Math.max(0, rows.length - area.rows)))

  Listbox.Root(
    frame,
    {
      id: "matches",
      label: "Matches",
      items,
      highlighted: state.selected,
      onHighlight: (value) => (state.selected = value),
      onValueChange: (value) => {
        const match = state.matches.find((m) => m.id === value)
        if (match) openFromList(match)
      },
    },
    (root) =>
      Listbox.Content(root, area, (content) => {
        for (let i = 0; i < area.rows && listOffset + i < rows.length; i++) {
          const row = rows[listOffset + i]!
          const y = area.y + i
          const line = { x: area.x, y, columns: area.columns, rows: 1 }
          if (row.kind === "header") {
            drawLeagueHeader(frame, line, row.league, row.count)
          } else if (row.kind === "match") {
            Listbox.Item(content, line, () => drawMatchRow(frame, line, row.match, row.match.id === state.selected, content.focused), {
              value: row.match.id,
              label: "▸",
            })
          }
        }
        // Scroll hints when the list runs past its view.
        if (listOffset > 0) text(frame, area.x + area.columns - 3, area.y, " ▲ ", S.faint)
        if (listOffset + area.rows < rows.length) text(frame, area.x + area.columns - 3, area.y + area.rows - 1, " ▼ ", S.faint)
      }),
  )
}

/** Set by the app: opens the match centre. */
export let openFromList: (match: Match) => void = () => {}
export function onOpen(handler: (match: Match) => void): void {
  openFromList = handler
}

function drawLeagueHeader(frame: Frame, rect: Rect, code: string, count: number): void {
  const league = leagueOf(code)
  drawRow(
    frame,
    rect.x,
    rect.y,
    [
      ["▍", { fg: league.color }],
      [` ${flagOf(league)} `, {}],
      [league.name.toUpperCase(), { fg: league.color, bold: true }],
      [`  ${league.country}`, S.faint],
      [`  ·  ${count} ${count === 1 ? "match" : "matches"}`, S.faint],
    ],
    rect,
  )
}

function drawMatchRow(frame: Frame, rect: Rect, match: Match, selected: boolean, focused: boolean): void {
  const animate = state.options.animations
  const flashAt = state.flashes.get(match.id) ?? 0
  const flashAge = Date.now() - flashAt
  const flashing = flashAge < 10_000
  let bg: `#${string}` = selected ? (focused ? palette.panelHi : "#131d33") : palette.bg
  if (flashing) {
    const strength = animate ? (1 - flashAge / 10_000) * (0.35 + 0.25 * Math.sin(frame.time / 120)) : 0.4
    bg = mix(bg, "#a16207", Math.max(0, strength))
    if (animate) frame.animate()
  }
  const base = { bg }
  paint(frame, rect, base)
  const colors = sideColors(match)
  // Names get what's left after the status and score, up to a point; scorers take any extra.
  const nameWidth = Math.max(8, Math.min(22, Math.floor((rect.columns - 28) / 2)))
  let x = rect.x
  x = text(frame, x, rect.y, selected ? "▶" : " ", { ...base, fg: palette.accent })
  const status = statusText(match)
  if (match.state === "in") {
    const [dot, dotStyle] = liveDot(frame.time, animate)
    text(frame, x + 1, rect.y, dot, { ...base, ...dotStyle })
  }
  text(frame, x + 3, rect.y, fit(status, 8), { ...base, ...statusStyle(match, frame.time, animate) })
  x += 12
  const homeWon = match.state === "post" && (match.home.score ?? 0) > (match.away.score ?? 0)
  const awayWon = match.state === "post" && (match.away.score ?? 0) > (match.home.score ?? 0)
  const star = (name: string) => (isFollowed(name) ? "★ " : "")
  text(
    frame,
    x,
    rect.y,
    fit(`${star(match.home.team.name)}${match.home.team.name}`, nameWidth, "right"),
    { ...base, fg: palette.text, bold: homeWon || selected },
    rect,
  )
  x += nameWidth + 1
  text(frame, x, rect.y, "█", { ...base, fg: colors.home }, rect)
  x += 2
  const score = match.state === "pre" ? "  vs  " : ` ${match.home.score ?? 0} - ${match.away.score ?? 0} `.padStart(6)
  const scoreStyle: StyleInput = flashing
    ? { bg: palette.gold, fg: "#1c1917", bold: true }
    : match.state === "in"
      ? { bg: "#3f1d1d", fg: "#fecaca", bold: true }
      : match.state === "post"
        ? { bg: "#1e293b", fg: palette.text, bold: true }
        : { ...base, fg: palette.faint }
  x = text(frame, x, rect.y, fit(score, 7, "center"), scoreStyle, rect) + 1
  text(frame, x, rect.y, "█", { ...base, fg: colors.away }, rect)
  x += 2
  text(
    frame,
    x,
    rect.y,
    fit(`${match.away.team.name}${star(match.away.team.name) ? " ★" : ""}`, nameWidth),
    { ...base, fg: palette.text, bold: awayWon || selected },
    rect,
  )
  x += nameWidth + 2
  // What's left: goals so far, or where and when it's played.
  const room = rect.x + rect.columns - x - 1
  if (room > 8) {
    const goals = match.events.filter((e) => e.kind.includes("goal") && e.kind !== "penalty-miss")
    const reds = match.events.filter((e) => e.kind === "red" || e.kind === "second-yellow").length
    const extra = goals.length
      ? goals.map((g) => `${lastName(g.player)} ${g.minute}`).join(", ")
      : match.state === "pre"
        ? match.venue
        : match.statusDetail
    const prefix = reds ? `${G.red} ` : ""
    text(frame, x, rect.y, fit(prefix + extra, room), { ...base, fg: palette.faint }, rect)
  }
}

export function lastName(name: string): string {
  const parts = name.split(" ")
  return parts.length > 1
    ? parts
        .slice(1)
        .join(" ")
        .replace(/^\.\s*/, "")
    : name
}

function drawPreview(frame: Frame, rect: Rect, match: Match | undefined): void {
  paint(frame, rect, { bg: palette.panel })
  if (!match) return
  const bg = palette.panel
  const inner = { x: rect.x + 2, y: rect.y + 1, columns: rect.columns - 4, rows: rect.rows - 2 }
  const league = leagueOf(match.league)
  text(frame, inner.x, inner.y, `${flagOf(league)} ${league.name}`, { fg: league.color, bg, bold: true }, inner)
  const when = match.date.toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  text(frame, inner.x + inner.columns - widthOf(when), inner.y, when, { fg: palette.faint, bg }, inner)

  // Crests either side of the score.
  const crest = Math.max(8, Math.min(16, Math.floor((inner.columns - 18) / 2)))
  const crestRows = Math.max(4, Math.min(8, Math.floor(crest / 2)))
  const top = inner.y + 2
  for (const [sideName, x] of [
    ["home", inner.x],
    ["away", inner.x + inner.columns - crest],
  ] as const) {
    const team = match[sideName].team
    const box = { x, y: top, columns: crest, rows: crestRows }
    if (!drawCrest(frame, box, team.logo, bg)) {
      const color = sideColors(match)[sideName]
      paint(frame, { x: x + 2, y: top + 1, columns: crest - 4, rows: crestRows - 2 }, { bg: color })
      text(frame, x + Math.floor((crest - team.abbr.length) / 2), top + Math.floor(crestRows / 2), team.abbr, {
        bg: color,
        fg: inkOn(color),
        bold: true,
      })
    }
    const name = fit(team.short, crest + 2, "center")
    text(frame, x - 1, top + crestRows, name, { fg: palette.text, bg, bold: true }, rect)
  }
  const midX = inner.x + crest
  const midW = inner.columns - crest * 2
  if (match.state === "pre") {
    const t = match.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    text(frame, midX + Math.floor((midW - t.length) / 2), top + 1, t, { fg: palette.blue, bg, bold: true })
    text(frame, midX + Math.floor((midW - 7) / 2), top + 3, "KICKOFF", { fg: palette.faint, bg })
  } else {
    const digits = bigText(`${match.home.score ?? 0}-${match.away.score ?? 0}`)
    const style: StyleInput = { fg: match.state === "in" ? "#fecaca" : palette.text, bg }
    digits.forEach((line, i) => text(frame, midX + Math.floor((midW - widthOf(line)) / 2), top + i, line, style))
    const status = match.state === "in" ? `● ${match.status}` : match.status
    text(frame, midX + Math.floor((midW - widthOf(status)) / 2), top + 6, status, {
      ...statusStyle(match, frame.time, state.options.animations),
      bg,
    })
  }

  let y = top + crestRows + 2
  const line = (row: Row) => {
    if (y < inner.y + inner.rows) drawRow(frame, inner.x, y++, row, inner, { bg })
  }
  if (match.home.form || match.away.form) {
    const home = formChips(match.home.form)
    const away = formChips(match.away.form)
    drawRow(frame, inner.x, y, home, inner)
    const awayWidth = away.length * 3
    drawRow(frame, inner.x + inner.columns - awayWidth, y, away, inner)
    text(frame, inner.x + Math.floor((inner.columns - 4) / 2), y, "FORM", { fg: palette.faint, bg })
    y += 2
  }
  const events = match.events.filter((e) => e.kind !== "sub")
  if (events.length) {
    line([["EVENTS", { fg: palette.faint, bold: true }]])
    for (const e of events.slice(0, Math.max(0, inner.y + inner.rows - y - 6))) line(eventRow(e, inner.columns))
    y++
  }
  line([["MATCH INFO", { fg: palette.faint, bold: true }]])
  if (match.venue)
    line([
      [fit("Venue", 8), S.faint],
      [`${match.venue}${match.city ? `, ${match.city}` : ""}`, S.dim],
    ])
  if (match.attendance)
    line([
      [fit("Crowd", 8), S.faint],
      [match.attendance.toLocaleString(), S.dim],
    ])
  if (match.broadcasts.length)
    line([
      [fit("TV", 8), S.faint],
      [match.broadcasts.join(", "), S.dim],
    ])
  if (match.home.record)
    line([
      [fit("Record", 8), S.faint],
      [`${match.home.team.abbr} ${match.home.record}  ·  ${match.away.team.abbr} ${match.away.record}`, S.dim],
    ])
  y = inner.y + inner.rows - 1
  drawRow(
    frame,
    inner.x,
    y,
    [
      [" ⏎ ", S.key],
      [" full match centre", S.dim],
    ],
    inner,
    { bg },
  )
}

function eventRow(e: MatchEvent, width: number): Row {
  const label = `${eventIcon(e.kind)} ${e.player}${e.kind === "own-goal" ? " (OG)" : e.kind === "penalty-goal" ? " (P)" : ""}`
  const minute = fit(e.minute, 7, "right")
  if (e.side === "away")
    return [
      [fit(label, width - 8, "right"), S.text],
      [minute, S.faint],
    ]
  return [
    [fit(e.minute, 6), S.faint],
    [fit(label, width - 6), S.text],
  ]
}
