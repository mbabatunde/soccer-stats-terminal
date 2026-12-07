// Shared drawing: the palette, styled rows, big score digits, team chips and the pitch.
import { type Frame, type Rect, type StyleInput, defaultTheme, paint, text, truncate, widthOf } from "tui"
import type { Match, Team } from "./types.ts"

export type Hex = `#${string}`

/** The dark palette: every text color reads at 4.5:1 or better on the panels it sits on. */
const DARK = {
  bg: "#0b1220",
  panel: "#111a2e",
  panelHi: "#1c2a4a",
  line: "#2a3a5c",
  text: "#eef2f7",
  dim: "#b4c0d3",
  faint: "#8392ab",
  accent: "#22c55e",
  accentDim: "#166534",
  live: "#f05252",
  gold: "#facc15",
  blue: "#4cc3f5",
  pitch: "#14532d",
  pitchAlt: "#166534",
  pitchLine: "#d1fae5",
}

/** For bright rooms, small fonts and tired eyes: pure black, white text, saturated colors. */
const HIGH_CONTRAST: typeof DARK = {
  bg: "#000000",
  panel: "#0a0a0a",
  panelHi: "#1e3a8a",
  line: "#6b7280",
  text: "#ffffff",
  dim: "#f1f5f9",
  faint: "#d1d5db",
  accent: "#4ade80",
  accentDim: "#15803d",
  live: "#ff5c5c",
  gold: "#fde047",
  blue: "#7dd3fc",
  pitch: "#052e16",
  pitchAlt: "#14532d",
  pitchLine: "#ffffff",
}

export const palette: Record<keyof typeof DARK, Hex> = { ...(DARK as Record<keyof typeof DARK, Hex>) }

function styles() {
  return {
    text: { fg: palette.text },
    dim: { fg: palette.dim },
    faint: { fg: palette.faint },
    bold: { fg: palette.text, bold: true },
    accent: { fg: palette.accent, bold: true },
    live: { fg: palette.live, bold: true },
    gold: { fg: palette.gold, bold: true },
    blue: { fg: palette.blue },
    key: { fg: palette.bg, bg: palette.dim, bold: true },
    header: { fg: palette.text, bg: palette.panel },
    headerBold: { fg: palette.text, bg: palette.panel, bold: true },
  } satisfies Record<string, StyleInput>
}

export const S = styles()

function themeOf() {
  return {
    ...defaultTheme,
    primary: { fg: palette.accent, bold: true },
    highlight: { bg: palette.panelHi, bold: true },
    selected: { fg: palette.accent, bold: true },
    heading: { fg: palette.text, bold: true },
    muted: { fg: palette.faint },
    border: { fg: palette.line },
    match: { fg: palette.gold, bold: true },
  }
}

export const theme = themeOf()

/** Glyphs that can be emoji: one place to swap them all for plain text with `--no-emoji`. */
export const G = {
  ball: "⚽",
  yellow: "🟨",
  red: "🟥",
  screen: "📺",
  emoji: true,
}

/** Sets how the app looks; call before the first frame. */
export function setLook(options: { highContrast: boolean; emoji: boolean }): void {
  Object.assign(palette, options.highContrast ? HIGH_CONTRAST : DARK)
  Object.assign(S, styles())
  Object.assign(theme, themeOf())
  if (!options.emoji) Object.assign(G, { ball: "●", yellow: "YC", red: "RC", screen: "TV", emoji: false })
}

/** A competition's flag, or its short name in brackets without emoji. */
export function flagOf(league: { flag: string; short: string }): string {
  return G.emoji ? league.flag : `[${league.short}]`
}

const BOLD = 1
const DIM = 2
const ITALIC = 4
const UNDERLINE = 8
const INVERSE = 16
const STRIKE = 32
const RGB_FLAG = 16777216
const PACKED = 2147483648
const solid = new Map<number, number>()

function colorOf(code: number): StyleInput["fg"] {
  if (code < 0) return undefined
  if (code & RGB_FLAG) return `#${(code & 0xffffff).toString(16).padStart(6, "0")}`
  return code
}

/**
 * Gives every cell the app's background, and default text its color: the screen then reads the
 * same on a light terminal theme as a dark one, instead of pale text on white.
 */
export function solidify(frame: Frame): void {
  const { cells, styles: table } = frame
  const bgCode = RGB_FLAG | Number.parseInt(palette.bg.slice(1), 16)
  const fgCode = RGB_FLAG | Number.parseInt(palette.text.slice(1), 16)
  const ids = cells.styles
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!
    if (id & PACKED) continue
    let next = solid.get(id)
    if (next === undefined) {
      const fg = table.foregrounds[id] ?? -1
      const bg = table.backgrounds[id] ?? -1
      if (fg >= 0 && bg >= 0) {
        next = id
      } else {
        const attrs = table.attributes[id] ?? 0
        next = table.style({
          fg: colorOf(fg < 0 ? fgCode : fg),
          bg: colorOf(bg < 0 ? bgCode : bg),
          bold: (attrs & BOLD) !== 0,
          dim: (attrs & DIM) !== 0,
          italic: (attrs & ITALIC) !== 0,
          underline: (attrs & UNDERLINE) !== 0,
          inverse: (attrs & INVERSE) !== 0,
          strikethrough: (attrs & STRIKE) !== 0,
          link: table.links[id] || undefined,
        })
      }
      solid.set(id, next)
    }
    ids[i] = next
  }
}

/** One styled run of text in a row. */
export type Seg = [text: string, style?: StyleInput]
export type Row = Seg[]

/** Draws a row of styled runs from `x`, clipped to `clip`; returns the column after it. */
export function drawRow(frame: Frame, x: number, y: number, row: Row, clip: Rect, base: StyleInput = {}): number {
  let column = x
  for (const [value, style] of row) {
    if (column >= clip.x + clip.columns) break
    column = text(frame, column, y, value, style ? { ...base, ...style } : base, clip)
  }
  return column
}

export function rowWidth(row: Row): number {
  return row.reduce((sum, [value]) => sum + widthOf(value), 0)
}

/** Text fitted to exactly `width` columns: cut with an ellipsis, or padded. */
export function fit(value: string, width: number, align: "left" | "right" | "center" = "left"): string {
  if (width <= 0) return ""
  const cut = widthOf(value) > width ? truncate(value, width, "…") : value
  const room = width - widthOf(cut)
  if (align === "right") return " ".repeat(room) + cut
  if (align === "center") return " ".repeat(Math.floor(room / 2)) + cut + " ".repeat(Math.ceil(room / 2))
  return cut + " ".repeat(room)
}

const channels = (color: string) => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16) / 255)

function luminance(color: string): number {
  const [r = 0, g = 0, b = 0] = channels(color).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Black or white, whichever reads on `bg`. */
export function inkOn(bg: string): `#${string}` {
  return luminance(bg) > 0.35 ? "#0b1220" : "#f8fafc"
}

function distance(a: string, b: string): number {
  const [ar = 0, ag = 0, ab = 0] = channels(a)
  const [br = 0, bg = 0, bb = 0] = channels(b)
  return Math.hypot(ar - br, ag - bg, ab - bb)
}

/** A team's color that shows on the dark background. */
export function teamColor(team: Team): `#${string}` {
  if (luminance(team.color) > 0.02) return team.color
  return luminance(team.altColor) > 0.02 ? team.altColor : "#cbd5e1"
}

/** Home and away colors, kept apart when the clubs wear similar ones. */
export function sideColors(match: Match): { home: `#${string}`; away: `#${string}` } {
  const home = teamColor(match.home.team)
  let away = teamColor(match.away.team)
  if (distance(home, away) < 0.25) {
    away =
      distance(home, match.away.team.altColor) >= 0.25 && luminance(match.away.team.altColor) > 0.02 ? match.away.team.altColor : "#e2e8f0"
  }
  return { home, away }
}

/** Mixes two `#rrggbb` colors, `t` of the way from `a` to `b`. */
export function mix(a: string, b: string, t: number): `#${string}` {
  const ca = channels(a)
  const cb = channels(b)
  const out = ca.map((c, i) => Math.round((c + ((cb[i] ?? 0) - c) * Math.max(0, Math.min(1, t))) * 255))
  return `#${out.map((c) => c.toString(16).padStart(2, "0")).join("")}`
}

/** A breathing value, 0..1, for things that pulse. */
export function pulse(time: number, period = 1200): number {
  return 0.5 + 0.5 * Math.sin((time / period) * Math.PI * 2)
}

const DIGITS: Record<string, string[]> = {
  "0": ["████", "█  █", "█  █", "█  █", "████"],
  "1": ["  █ ", " ██ ", "  █ ", "  █ ", " ███"],
  "2": ["████", "   █", "████", "█   ", "████"],
  "3": ["████", "   █", " ███", "   █", "████"],
  "4": ["█  █", "█  █", "████", "   █", "   █"],
  "5": ["████", "█   ", "████", "   █", "████"],
  "6": ["████", "█   ", "████", "█  █", "████"],
  "7": ["████", "   █", "  █ ", " █  ", " █  "],
  "8": ["████", "█  █", "████", "█  █", "████"],
  "9": ["████", "█  █", "████", "   █", "████"],
  "-": ["   ", "   ", "███", "   ", "   "],
  " ": ["  ", "  ", "  ", "  ", "  "],
}

/** One character's five rows of block digits. */
export function bigGlyph(ch: string): string[] {
  return DIGITS[ch] ?? DIGITS[" "]!
}

/** Rows of block digits, five tall: the score in the match header and preview. */
export function bigText(value: string): string[] {
  const rows = ["", "", "", "", ""]
  for (const ch of value) {
    const glyph = DIGITS[ch] ?? DIGITS[" "]!
    for (let i = 0; i < 5; i++) rows[i] += `${glyph[i]}  `
  }
  return rows.map((r) => r.trimEnd())
}

/** The status cell of a match: a live minute, HT, FT, or the kickoff time. */
export function statusText(match: Match): string {
  if (match.state === "pre") {
    return match.status || match.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  }
  return match.status
}

export function statusStyle(match: Match, time: number, animate: boolean): StyleInput {
  if (match.state === "in") {
    const glow = animate ? pulse(time) : 1
    return { fg: mix("#7f1d1d", palette.live, 0.4 + glow * 0.6), bold: true }
  }
  if (match.state === "post") return { fg: palette.dim }
  return { fg: palette.blue }
}

export function liveDot(time: number, animate: boolean): Seg {
  const glow = animate ? pulse(time, 900) : 1
  return ["●", { fg: mix("#450a0a", palette.live, 0.25 + glow * 0.75) }]
}

/** Fills `rect` with a striped pitch and its markings, as text cells; returns the field's rect. */
export function drawPitch(frame: Frame, rect: Rect, options: { stripes?: boolean } = {}): Rect {
  const { x, y, columns, rows } = rect
  for (let col = 0; col < columns; col++) {
    const stripe = options.stripes !== false && Math.floor((col / columns) * 12) % 2 === 1
    paint(frame, { x: x + col, y, columns: 1, rows }, { bg: stripe ? palette.pitchAlt : palette.pitch })
  }
  const line = (value: string, cx: number, cy: number) => {
    const style = { fg: palette.pitchLine, bg: Math.floor(((cx - x) / columns) * 12) % 2 === 1 ? palette.pitchAlt : palette.pitch }
    text(frame, cx, cy, value, style, rect)
  }
  // Touchlines.
  for (let col = 1; col < columns - 1; col++) {
    line("─", x + col, y)
    line("─", x + col, y + rows - 1)
  }
  for (let row = 1; row < rows - 1; row++) {
    line("│", x, y + row)
    line("│", x + columns - 1, y + row)
  }
  line("┌", x, y)
  line("┐", x + columns - 1, y)
  line("└", x, y + rows - 1)
  line("┘", x + columns - 1, y + rows - 1)
  // Halfway line and centre circle.
  const mid = x + Math.floor(columns / 2)
  for (let row = 1; row < rows - 1; row++) line("│", mid, y + row)
  line("┬", mid, y)
  line("┴", mid, y + rows - 1)
  const cy = y + Math.floor(rows / 2)
  if (rows >= 9 && columns >= 40) {
    line("(", mid - 3, cy)
    line(")", mid + 3, cy)
    line("╭", mid - 2, cy - 1)
    line("╮", mid + 2, cy - 1)
    line("╰", mid - 2, cy + 1)
    line("╯", mid + 2, cy + 1)
  }
  line("•", mid, cy)
  // Penalty boxes.
  const boxRows = Math.max(3, Math.round(rows * 0.55))
  const boxTop = y + Math.floor((rows - boxRows) / 2)
  const boxCols = Math.max(3, Math.round(columns * 0.14))
  for (const [edge, dir] of [
    [x, 1],
    [x + columns - 1, -1],
  ] as const) {
    const inner = edge + dir * boxCols
    for (let row = 0; row < boxRows; row++) line("│", inner, boxTop + row)
    for (let col = 1; col < boxCols; col++) {
      line("─", edge + dir * col, boxTop)
      line("─", edge + dir * col, boxTop + boxRows - 1)
    }
    line(dir === 1 ? "┐" : "┌", inner, boxTop)
    line(dir === 1 ? "┘" : "└", inner, boxTop + boxRows - 1)
    line(dir === 1 ? "├" : "┤", edge, boxTop)
    line(dir === 1 ? "├" : "┤", edge, boxTop + boxRows - 1)
    line("•", edge + dir * Math.round(boxCols * 0.7), cy)
  }
  return rect
}

/** The pitch's grass at a cell: stripes run across a vertical pitch. */
export function grassAt(rect: Rect, x: number, y: number, vertical: boolean): Hex {
  const stripe = vertical ? Math.floor(((y - rect.y) / rect.rows) * 10) % 2 === 1 : Math.floor(((x - rect.x) / rect.columns) * 12) % 2 === 1
  return stripe ? palette.pitchAlt : palette.pitch
}

/** A pitch standing up: goals at the top and bottom, for lineups. */
export function drawPitchVertical(frame: Frame, rect: Rect): Rect {
  const { x, y, columns, rows } = rect
  for (let row = 0; row < rows; row++) paint(frame, { x, y: y + row, columns, rows: 1 }, { bg: grassAt(rect, x, y + row, true) })
  const line = (value: string, cx: number, cy: number) =>
    text(frame, cx, cy, value, { fg: palette.pitchLine, bg: grassAt(rect, cx, cy, true) }, rect)
  for (let col = 1; col < columns - 1; col++) {
    line("─", x + col, y)
    line("─", x + col, y + rows - 1)
  }
  for (let row = 1; row < rows - 1; row++) {
    line("│", x, y + row)
    line("│", x + columns - 1, y + row)
  }
  line("┌", x, y)
  line("┐", x + columns - 1, y)
  line("└", x, y + rows - 1)
  line("┘", x + columns - 1, y + rows - 1)
  const mid = y + Math.floor(rows / 2)
  for (let col = 1; col < columns - 1; col++) line("─", x + col, mid)
  line("├", x, mid)
  line("┤", x + columns - 1, mid)
  const cx = x + Math.floor(columns / 2)
  line("( • )", cx - 2, mid)
  const boxW = Math.max(9, Math.round(columns * 0.44))
  const boxH = Math.max(2, Math.round(rows * 0.14))
  const left = x + Math.floor((columns - boxW) / 2)
  for (const [edge, dir] of [
    [y, 1],
    [y + rows - 1, -1],
  ] as const) {
    const inner = edge + dir * boxH
    for (let col = 1; col < boxW - 1; col++) line("─", left + col, inner)
    for (let row = 1; row < boxH; row++) {
      line("│", left, edge + dir * row)
      line("│", left + boxW - 1, edge + dir * row)
    }
    line(dir === 1 ? "└" : "┌", left, inner)
    line(dir === 1 ? "┘" : "┐", left + boxW - 1, inner)
    line(dir === 1 ? "┬" : "┴", left, edge)
    line(dir === 1 ? "┬" : "┴", left + boxW - 1, edge)
  }
  return rect
}

/** Key hints for the footer: `[["↑↓", "move"], ...]` as chips. */
export function hints(pairs: [string, string][]): Row {
  const row: Row = []
  for (const [key, label] of pairs) {
    row.push([` ${key} `, S.key], [` ${label}  `, S.dim])
  }
  return row
}

export function formChips(form: string): Row {
  const colors: Record<string, Hex> = { W: "#16a34a", D: "#64748b", L: "#dc2626" }
  return [...form.slice(-5)].map((ch): Seg => [` ${ch} `, { fg: "#f8fafc", bg: colors[ch] ?? "#334155", bold: true }])
}

export function eventIcon(kind: string): string {
  switch (kind) {
    case "goal":
    case "penalty-goal":
    case "own-goal":
      return G.emoji ? G.ball : "● "
    case "penalty-miss":
      return "✗ "
    case "yellow":
      return G.yellow
    case "second-yellow":
    case "red":
      return G.red
    case "sub":
      return "⇄ "
    case "var":
      return G.emoji ? G.screen : "VR"
    case "period":
      return "◷ "
    default:
      return "• "
  }
}

export function relativeDay(date: Date, today = new Date()): string {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((start(date) - start(today)) / 86_400_000)
  if (days === 0) return "Today"
  if (days === -1) return "Yesterday"
  if (days === 1) return "Tomorrow"
  return date.toLocaleDateString([], { weekday: "short" })
}

export function longDate(date: Date): string {
  return date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" })
}
