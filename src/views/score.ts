// The score in block digits, rolling a digit up and out when it changes, like a stadium scoreboard.
import { type Frame, type StyleInput, text } from "tui"
import { bigGlyph, bigText } from "../ui.ts"

const ROLL_MS = 520

/** Per scoreboard: what it shows, what it showed before, and when that changed. */
const boards = new Map<string, { value: string; before: string; at: number }>()

/** The rows `value` draws as, `t` (0..1) of the way through rolling from `before`. */
export function rollRows(before: string, value: string, t: number): string[] {
  if (t >= 1 || before.length !== value.length) return bigText(value)
  // Old glyph rows slide up and out, a blank row, then the new ones slide up from below.
  const shift = Math.round(t * 6)
  const glyphs = [...value].map((ch, i) => {
    const next = bigGlyph(ch)
    const prev = bigGlyph(before[i]!)
    if (before[i] === ch) return next
    return next.map((_, row) => {
      const at = row + shift
      const width = Math.max(prev[0]!.length, next[0]!.length)
      const line = at < 5 ? prev[at]! : at === 5 ? "" : next[at - 6]!
      return line.padEnd(width)
    })
  })
  return [0, 1, 2, 3, 4].map((row) =>
    glyphs
      .map((g) => `${g[row]}  `)
      .join("")
      .trimEnd(),
  )
}

/** Draws `home-away` centred in `width` from (x, y), five rows tall. */
export function drawScore(
  frame: Frame,
  key: string,
  x: number,
  y: number,
  width: number,
  home: number,
  away: number,
  style: StyleInput,
  animate: boolean,
): void {
  const value = `${home}-${away}`
  let board = boards.get(key)
  if (!board) {
    board = { value, before: value, at: 0 }
    boards.set(key, board)
  } else if (board.value !== value) {
    board.before = board.value
    board.value = value
    board.at = Date.now()
  }
  const t = animate ? Math.min(1, (Date.now() - board.at) / ROLL_MS) : 1
  // Ease out, so the new digit settles rather than stops.
  const eased = 1 - (1 - t) ** 3
  const rows = rollRows(board.before, board.value, eased)
  const widest = Math.max(...bigText(board.value).map((r) => r.length))
  const left = x + Math.floor((width - widest) / 2)
  rows.forEach((line, i) => text(frame, left, y + i, line, style))
  if (t < 1) frame.animate()
}
