// Draws the README's pictures from the real app: `npm run screenshots`.
// The app runs headless against the demo data, and each screen's cells become an SVG: still screens
// in docs/screenshots/, and the animated demo as docs/demo.svg (frames shown in turn by CSS).
// Crests are fetched from ESPN's image server, so it needs the network.
import { mkdirSync, writeFileSync } from "node:fs"
import { createTestApp } from "tui"
import { attach, keys, view } from "../src/app.ts"
import { demo, resetDemo } from "../src/demo.ts"
import { DEFAULT_LEAGUES } from "../src/leagues.ts"
import { configureLogos } from "../src/logos.ts"
import { closeReplay } from "../src/replay.ts"
import { refreshScores, state } from "../src/state.ts"
import { theme } from "../src/ui.ts"

const COLUMNS = 128
const ROWS = 34
const OUT = "docs"

// Cell size and font. Each run of text is stretched to its cells (textLength), so any monospace font lines up.
const CW = 8.4
const CH = 18
const FONT = 14
const PAD = 14
const TITLE = 30
const FONTS = `'SF Mono', Menlo, Monaco, Consolas, 'DejaVu Sans Mono', 'Liberation Mono', monospace`

interface Cell {
  ch: string
  /** 2 for a wide character, 0 for the second half of one. */
  width: number
  fg: string
  bg: string
  bold: boolean
}
type Grid = Cell[][]

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// ── Reading the screen ──────────────────────────────────────────────────────────────────────

const CLUSTER = 0x80000000
const PACKED = 0x80000000
const RGB = 16777216
const BOLD = 1
const INVERSE = 16

const hex = (value: number) => `#${(value & 0xffffff).toString(16).padStart(6, "0")}`

/** A packed style's 5-bit channels as a color: how tui stores image pixels. */
function unpack(value: number): string {
  const r = (value >> 10) & 0x1f
  const g = (value >> 5) & 0x1f
  const b = value & 0x1f
  return hex((((r << 3) | (r >> 2)) << 16) | (((g << 3) | (g >> 2)) << 8) | ((b << 3) | (b >> 2)))
}

/** The xterm 256-color palette, for styles that name an index. */
function indexed(n: number): string {
  const base = ["#000000", "#cd0000", "#00cd00", "#cdcd00", "#0000ee", "#cd00cd", "#00cdcd", "#e5e5e5"]
  const bright = ["#7f7f7f", "#ff0000", "#00ff00", "#ffff00", "#5c5cff", "#ff00ff", "#00ffff", "#ffffff"]
  if (n < 8) return base[n]!
  if (n < 16) return bright[n - 8]!
  if (n < 232) {
    const level = (v: number) => (v ? 55 + v * 40 : 0)
    const i = n - 16
    return hex((level(Math.floor(i / 36)) << 16) | (level(Math.floor(i / 6) % 6) << 8) | level(i % 6))
  }
  const grey = 8 + (n - 232) * 10
  return hex((grey << 16) | (grey << 8) | grey)
}

function colorOf(code: number | undefined, fallback: string): string {
  if (code === undefined || code < 0) return fallback
  return code & RGB ? hex(code) : indexed(code)
}

function grab(t: ReturnType<typeof createTestApp>): Grid {
  const { cells, styles } = t.frame
  const grid: Grid = []
  for (let y = 0; y < cells.rows; y++) {
    const row: Cell[] = []
    for (let x = 0; x < cells.columns; x++) {
      const i = y * cells.columns + x
      const code = cells.chars[i]!
      const ch = code >= CLUSTER ? (cells.clusters[code - CLUSTER] ?? " ") : code ? String.fromCodePoint(code) : " "
      const id = cells.styles[i]!
      let fg: string
      let bg: string
      let bold = false
      if (id >= PACKED) {
        fg = unpack((id >>> 15) & 0x7fff)
        bg = unpack(id & 0x7fff)
      } else {
        const attrs = styles.attributes[id] ?? 0
        fg = colorOf(styles.foregrounds[id], "#eef2f7")
        bg = colorOf(styles.backgrounds[id], "#0b1220")
        bold = (attrs & BOLD) !== 0
        if (attrs & INVERSE) [fg, bg] = [bg, fg]
      }
      row.push({ ch, width: cells.widths[i]!, fg, bg, bold })
    }
    grid.push(row)
  }
  return grid
}

// ── Drawing it as SVG ───────────────────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const n = (v: number) => Math.round(v * 100) / 100

/** Block characters as rectangles in cell fractions: [x, y, w, h, opacity]. Fonts leave gaps between rows. */
const BLOCKS: Record<string, [number, number, number, number, number?][]> = {
  "█": [[0, 0, 1, 1]],
  "▀": [[0, 0, 1, 0.5]],
  "▄": [[0, 0.5, 1, 0.5]],
  "▌": [[0, 0, 0.5, 1]],
  "▐": [[0.5, 0, 0.5, 1]],
  "▔": [[0, 0, 1, 0.125]],
  "▁": [[0, 0.875, 1, 0.125]],
  "▕": [[0.875, 0, 0.125, 1]],
  "░": [[0, 0, 1, 1, 0.25]],
  "▒": [[0, 0, 1, 1, 0.5]],
  "▓": [[0, 0, 1, 1, 0.75]],
}
// Left eighths, lower eighths and quadrants.
;["▏", "▎", "▍", "▌", "▋", "▊", "▉"].forEach((c, i) => (BLOCKS[c] = [[0, 0, (i + 1) / 8, 1]]))
;["▂", "▃", "▄", "▅", "▆", "▇"].forEach((c, i) => (BLOCKS[c] = [[0, 1 - (i + 2) / 8, 1, (i + 2) / 8]]))
const QUADS: Record<string, number> = { "▘": 1, "▝": 2, "▖": 4, "▗": 8, "▚": 9, "▞": 6, "▛": 7, "▜": 11, "▙": 13, "▟": 14 }
for (const [c, bits] of Object.entries(QUADS)) {
  BLOCKS[c] = [
    [0, 0, 0.5, 0.5],
    [0.5, 0, 0.5, 0.5],
    [0, 0.5, 0.5, 0.5],
    [0.5, 0.5, 0.5, 0.5],
  ].filter((_, i) => bits & (1 << i)) as [number, number, number, number][]
}

/** Box drawing as lines from the cell's centre: up, right, down, left; 2 is heavy. */
const BOX: Record<string, [number, number, number, number]> = {
  "─": [0, 1, 0, 1],
  "│": [1, 0, 1, 0],
  "┌": [0, 1, 1, 0],
  "┐": [0, 0, 1, 1],
  "└": [1, 1, 0, 0],
  "┘": [1, 0, 0, 1],
  "├": [1, 1, 1, 0],
  "┤": [1, 0, 1, 1],
  "┬": [0, 1, 1, 1],
  "┴": [1, 1, 0, 1],
  "┼": [1, 1, 1, 1],
  "━": [0, 2, 0, 2],
  "┃": [2, 0, 2, 0],
}

/** Rounded corners by the two directions they run: [x, y] of one end, then the other (-1, 0 or 1). */
const ROUND: Record<string, [number, number, number, number]> = {
  "╭": [0, 1, 1, 0],
  "╮": [0, 1, -1, 0],
  "╰": [0, -1, 1, 0],
  "╯": [0, -1, -1, 0],
}

function glyphShapes(ch: string, x: number, y: number, fg: string): string {
  const block = BLOCKS[ch]
  if (block)
    return block
      .map(
        ([bx, by, bw, bh, o]) =>
          `<rect x="${n(x + bx * CW)}" y="${n(y + by * CH)}" width="${n(bw * CW)}" height="${n(bh * CH)}" fill="${fg}"${o ? ` fill-opacity="${o}"` : ""}/>`,
      )
      .join("")
  const box = BOX[ch]
  if (box) {
    const cx = x + CW / 2
    const cy = y + CH / 2
    const [up, right, down, left] = box
    const out: string[] = []
    const t = (w: number) => (w === 2 ? 2.4 : 1.2)
    if (up) out.push(`<rect x="${n(cx - t(up) / 2)}" y="${n(y)}" width="${t(up)}" height="${n(CH / 2 + t(up) / 2)}" fill="${fg}"/>`)
    if (down)
      out.push(
        `<rect x="${n(cx - t(down) / 2)}" y="${n(cy - t(down) / 2)}" width="${t(down)}" height="${n(CH / 2 + t(down) / 2)}" fill="${fg}"/>`,
      )
    if (left) out.push(`<rect x="${n(x)}" y="${n(cy - t(left) / 2)}" width="${n(CW / 2 + t(left) / 2)}" height="${t(left)}" fill="${fg}"/>`)
    if (right)
      out.push(
        `<rect x="${n(cx - t(right) / 2)}" y="${n(cy - t(right) / 2)}" width="${n(CW / 2 + t(right) / 2)}" height="${t(right)}" fill="${fg}"/>`,
      )
    return out.join("")
  }
  // Rounded corners: a quarter circle joining the two edges they connect.
  const round = ROUND[ch]
  if (round) {
    const [sx, sy, ex, ey] = round
    const cx = x + CW / 2
    const cy = y + CH / 2
    const r = Math.min(CW, CH) / 2
    const start = `${n(sx ? (sx > 0 ? x + CW : x) : cx)} ${n(sy ? (sy > 0 ? y + CH : y) : cy)}`
    const p1 = `${n(sx ? cx + sx * r : cx)} ${n(sy ? cy + sy * r : cy)}`
    const p2 = `${n(ex ? cx + ex * r : cx)} ${n(ey ? cy + ey * r : cy)}`
    const end = `${n(ex ? (ex > 0 ? x + CW : x) : cx)} ${n(ey ? (ey > 0 ? y + CH : y) : cy)}`
    return `<path d="M${start} L${p1} Q${n(cx)} ${n(cy)} ${p2} L${end}" fill="none" stroke="${fg}" stroke-width="1.2"/>`
  }
  if (ch === "┊")
    return [0, 1, 2, 3]
      .map((i) => `<rect x="${n(x + CW / 2 - 0.6)}" y="${n(y + (i * CH) / 4 + 1)}" width="1.2" height="${n(CH / 4 - 2)}" fill="${fg}"/>`)
      .join("")
  return ""
}

const special = (ch: string) => ch in BLOCKS || ch in BOX || ch in ROUND || ch === "┊"

/** One row: its backgrounds, block and box characters as shapes, and runs of text. */
function rowSvg(row: Cell[], y: number, base: string): string {
  const top = y * CH
  const parts: string[] = [`<rect x="0" y="${top}" width="${n(row.length * CW)}" height="${CH}" fill="${base}"/>`]
  // Backgrounds, a rectangle per run of one color.
  for (let x = 0; x < row.length;) {
    let end = x
    while (end < row.length && row[end]!.bg === row[x]!.bg) end++
    if (row[x]!.bg !== base)
      parts.push(`<rect x="${n(x * CW)}" y="${top}" width="${n((end - x) * CW)}" height="${CH}" fill="${row[x]!.bg}"/>`)
    x = end
  }
  const baseline = top + CH * 0.72
  for (let x = 0; x < row.length;) {
    const cell = row[x]!
    if (cell.width === 0 || cell.ch === " ") {
      x++
      continue
    }
    if (special(cell.ch)) {
      parts.push(glyphShapes(cell.ch, x * CW, top, cell.fg))
      x++
      continue
    }
    if (cell.width === 2 || /\p{Extended_Pictographic}/u.test(cell.ch)) {
      // Emoji keep their own shape, centred in their two cells.
      parts.push(
        `<text x="${n((x + cell.width / 2) * CW)}" y="${n(baseline)}" text-anchor="middle" font-size="${FONT - 2}">${esc(cell.ch)}</text>`,
      )
      x += Math.max(1, cell.width)
      continue
    }
    // A run of ordinary text in one style; spaces inside it stay, so it's one element.
    let end = x
    let text = ""
    while (end < row.length) {
      const c = row[end]!
      if (c.width !== 1 || special(c.ch) || /\p{Extended_Pictographic}/u.test(c.ch)) break
      if (c.ch !== " " && (c.fg !== cell.fg || c.bold !== cell.bold)) break
      text += c.ch
      end++
    }
    const trimmed = text.trimEnd()
    const length = [...trimmed].length
    parts.push(
      `<text x="${n(x * CW)}" y="${n(baseline)}" fill="${cell.fg}"${cell.bold ? ` class="b"` : ""} textLength="${n(length * CW)}" lengthAdjust="spacingAndGlyphs">${esc(trimmed)}</text>`,
    )
    x = end
  }
  return parts.join("")
}

function frameSvg(body: string, title: string, extraStyle = ""): string {
  const width = n(COLUMNS * CW + PAD * 2)
  const height = n(ROWS * CH + PAD + TITLE)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
<style>text{font-family:${FONTS};font-size:${FONT}px;white-space:pre}.b{font-weight:700}${extraStyle}</style>
<rect width="${width}" height="${height}" rx="10" fill="#0b1220"/>
<rect width="${width}" height="${TITLE}" rx="10" fill="#1a2336"/><rect y="${TITLE - 10}" width="${width}" height="10" fill="#1a2336"/>
<circle cx="20" cy="15" r="6" fill="#ff5f57"/><circle cx="40" cy="15" r="6" fill="#febc2e"/><circle cx="60" cy="15" r="6" fill="#28c840"/>
<text x="${n(width / 2)}" y="20" text-anchor="middle" fill="#8392ab" font-size="13">${esc(title)}</text>
<g transform="translate(${PAD} ${TITLE})" shape-rendering="crispEdges">${body}</g>
</svg>
`
}

function stillSvg(grid: Grid, title: string): string {
  return frameSvg(grid.map((row, y) => rowSvg(row, y, "#0b1220")).join("\n"), title)
}

/**
 * Frames shown one after another by CSS. A frame only redraws the rows that changed since the one before,
 * on top of it, and a frame that changes most rows starts afresh, so the file stays small.
 */
function animatedSvg(frames: { grid: Grid; at: number }[], title: string, hold = 2500): string {
  const keyOf = (row: Cell[]) => row.map((c) => `${c.ch}${c.fg}${c.bg}${c.bold ? 1 : 0}`).join("")
  const shown: { rows: number[]; grid: Grid; at: number; full: boolean }[] = []
  let current: string[] = []
  for (const frame of frames) {
    const keys = frame.grid.map(keyOf)
    const changed = keys.map((k, y) => (k !== current[y] ? y : -1)).filter((y) => y >= 0)
    if (!changed.length) continue
    const full = !current.length || changed.length > ROWS * 0.6
    shown.push({ rows: full ? keys.map((_, y) => y) : changed, grid: frame.grid, at: frame.at, full })
    current = keys
  }
  const total = (shown.at(-1)?.at ?? 0) + hold
  const pct = (ms: number) => n((ms / total) * 100)
  const css: string[] = []
  const groups: string[] = []
  shown.forEach((f, i) => {
    // Visible from its time until the next fresh frame takes over (deltas stack on top of it until then).
    const next = shown.slice(i + 1).find((g) => g.full)
    const start = f.at
    const end = next ? next.at : total
    const frames = start === 0 ? `0%{visibility:visible}` : `0%{visibility:hidden}${pct(start)}%{visibility:visible}`
    css.push(
      `@keyframes k${i}{${frames}${end < total ? `${pct(end)}%{visibility:hidden}` : ""}}.f${i}{visibility:hidden;animation:k${i} ${total}ms step-end infinite}`,
    )
    groups.push(`<g class="f${i}">${f.rows.map((y) => rowSvg(f.grid[y]!, y, "#0b1220")).join("")}</g>`)
  })
  return frameSvg(groups.join("\n"), title, css.join(""))
}

// ── Driving the app ─────────────────────────────────────────────────────────────────────────

const t = createTestApp({ columns: COLUMNS, rows: ROWS, view, keys, theme })

function setAnimations(on: boolean): void {
  state.options.animations = on
}

function setImages(mode: "hd" | "off"): void {
  state.options.images = mode
  configureLogos({ mode, onLoad: () => t.frame.redraw() })
}

async function still(name: string, title: string): Promise<void> {
  await wait(400)
  // Alerts and goal flashes from loading the demo would cover the screen.
  state.toasts = []
  state.flashes.clear()
  t.frame.redraw()
  t.settle()
  writeFileSync(`${OUT}/screenshots/${name}.svg`, stillSvg(grab(t), title))
  console.log(`wrote ${OUT}/screenshots/${name}.svg`)
}

async function stills(): Promise<void> {
  // The live match late on, with goals, a red card and stats to show.
  resetDemo(Date.now() - 2000 * 72)
  await refreshScores()
  setImages("hd")
  // Crests download in the background when first drawn: show the match once, and give them time.
  state.selected = "demo-live"
  t.press("enter")
  for (let i = 0; i < 12; i++) {
    await wait(500)
    t.settle()
  }
  t.press("escape")
  await still("scores", "soccer: today's scores")
  t.press("enter")
  await wait(1200)
  await still("match", "soccer: match centre")
  t.press("2")
  await still("stats", "soccer: match stats")
  t.press("4")
  await still("lineups", "soccer: lineups")
  t.press("p")
  // The second highlight is the first goal.
  t.press("right")
  await still("replay", "soccer: highlight replay")
  t.press("escape")
  t.press("escape")
  t.press("m")
  state.selected = "demo-live"
  await still("minimal", "soccer --minimal")
  t.press("enter")
  await wait(1000)
  await still("minimal-match", "soccer --minimal: a match")
  t.press("escape")
  t.press("m")
}

async function record(frames: { grid: Grid; at: number }[], start: number, ms: number, fps = 8): Promise<void> {
  const end = Date.now() + ms
  let last = Date.now()
  while (Date.now() < end) {
    // The test screen keeps its own clock, which springs run on: move it with the real one,
    // which the replay and rolling digits use, and redraw.
    t.advance(Date.now() - last)
    last = Date.now()
    t.frame.redraw()
    t.settle()
    frames.push({ grid: grab(t), at: Date.now() - start })
    await wait(1000 / fps)
  }
}

async function demoReel(): Promise<void> {
  setImages("off")
  setAnimations(true)
  closeReplay()
  // Just before the 12th-minute goal, on the scoreboard.
  resetDemo(Date.now() - 2000 * 3.4)
  await refreshScores()
  state.toasts = []
  state.selected = "demo-live"
  await wait(300)
  const frames: { grid: Grid; at: number }[] = []
  const start = Date.now()
  await record(frames, start, 1500)
  await refreshScores()
  await record(frames, start, 3000)
  state.toasts = []
  t.press("enter")
  await record(frames, start, 2500)
  t.press("2")
  await record(frames, start, 2200)
  t.press("escape")
  t.press("m")
  await record(frames, start, 2200)
  t.press("enter")
  await record(frames, start, 2200)
  t.press("p")
  await record(frames, start, 8000)
  writeFileSync(`${OUT}/demo.svg`, animatedSvg(frames, "soccer --demo"))
  console.log(`wrote ${OUT}/demo.svg (${frames.length} frames)`)
}

mkdirSync(`${OUT}/screenshots`, { recursive: true })
attach(
  {
    provider: demo,
    leagues: DEFAULT_LEAGUES,
    date: new Date(),
    liveOnly: false,
    team: "",
    matchId: null,
    tab: "overview",
    refresh: 5,
    images: "off",
    colors: "truecolor",
    highContrast: false,
    emoji: true,
    favourites: [],
    out: null,
    animations: false,
    mouse: false,
    standings: null,
    bell: false,
    demo: true,
    minimal: false,
  },
  { redraw: () => t.frame.redraw(), stop: () => {} },
)
await wait(1000)
// The reel first, so its springs and scoreboards start from nothing.
await demoReel()
setAnimations(false)
closeReplay()
await stills()
process.exit(0)
