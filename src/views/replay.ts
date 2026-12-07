// The highlight replay: each key moment played out on a pitch, with a timeline of the match below it.
import { type Frame, type Rect, paint, text, widthOf, wrap } from "tui"
import { FILTER_LABELS, LEAD, type Moment, type Point, flightOf, pickVideo, replay, shownScore, tick } from "../replay.ts"
import type { MatchDetail } from "../types.ts"
import { type Row, S, drawPitch, drawRow, fit, G, grassAt, inkOn, mix, palette, pulse, sideColors } from "../ui.ts"
import { drawMessage } from "./chrome.ts"

const HEADLINE: Record<Moment["kind"], string> = {
  goal: "GOAL",
  on: "SAVED",
  off: "WIDE",
  blocked: "BLOCKED",
  yellow: "YELLOW CARD",
  red: "RED CARD",
  "penalty-miss": "PENALTY MISSED",
}

const ease = (t: number) => 1 - (1 - t) ** 3

export function drawReplay(frame: Frame, body: Rect, detail: MatchDetail): void {
  tick(Date.now())
  const match = detail.match
  const colors = sideColors(match)
  const moment = replay.moments[replay.index]
  if (!moment) {
    drawMessage(frame, body, [
      [[`Nothing to replay as “${FILTER_LABELS[replay.filter]}”.`, S.bold]],
      [["", {}]],
      [
        [" g ", S.key],
        [" show more   ", S.dim],
        [" Esc ", S.key],
        [" back", S.dim],
      ],
    ])
    return
  }
  const animate = replay.animate
  const flight = flightOf(moment, replay.elapsed)
  if (replay.playing) frame.animate()

  // Score bar: the teams, the score as it stood at this moment, and how the replay is playing.
  const [home, away] = shownScore()
  const scored = moment.kind === "goal" && flight >= 1
  const glow = scored && animate ? pulse(frame.time, 500) : 0
  const scoreText = ` ${home} – ${away} `
  const width = Math.min(body.columns - 2, 112)
  const x0 = body.x + Math.floor((body.columns - width) / 2)
  let y = body.y + 1
  // Narrow windows get abbreviations, so the names never run into the label or the playback state.
  const playback = `${replay.speed}× ${replay.finished ? "■" : replay.playing ? "▶" : "❚❚"}`
  const mode = width >= 100 ? `${FILTER_LABELS[replay.filter]} · ${playback}` : playback
  const side = Math.floor((width - widthOf(scoreText)) / 2) - 2
  const room = side - Math.max(widthOf(mode), 6) - 2
  const nameOf = (team: { name: string; abbr: string }) => (widthOf(team.name) <= room ? team.name : team.abbr)
  const bar: Row = [
    [fit(nameOf(match.home.team), side, "right"), { fg: colors.home, bold: true }],
    ["  ", {}],
    [
      scoreText,
      {
        fg: scored ? inkOn(palette.gold) : palette.text,
        bg: scored ? mix(palette.gold, "#ffffff", glow * 0.4) : palette.panelHi,
        bold: true,
      },
    ],
    ["  ", {}],
    [nameOf(match.away.team), { fg: colors.away, bold: true }],
  ]
  drawRow(frame, x0, y, bar, { ...body, x: x0, columns: width })
  drawRow(frame, x0, y, [["REPLAY", { fg: palette.accent, bold: true }]], body)
  text(frame, x0 + width - widthOf(mode), y, mode, S.faint)
  y += 2

  // The pitch, as big as the screen allows and about as wide as a real one is long.
  const pitchRows = Math.max(9, Math.min(body.rows - 10, Math.round(width * 0.3)))
  const pitch = { x: x0, y, columns: width, rows: pitchRows }
  drawPitch(frame, pitch)
  drawGoals(frame, pitch, moment, scored, glow)
  if (moment.from && moment.to) drawShot(frame, pitch, moment, flight, colors[moment.side])
  else drawCard(frame, pitch, moment, replay.elapsed, animate)
  if (scored) drawGoalBanner(frame, pitch, moment, colors[moment.side], glow)
  y += pitchRows + 1

  drawTimeline(frame, { x: x0, y, columns: width, rows: 2 }, animate)
  y += 3

  // What happened, in words.
  const icon = moment.kind === "goal" ? G.ball : moment.kind === "red" ? G.red : moment.kind === "yellow" ? G.yellow : "◎"
  const team = match[moment.side].team.name
  const caption: Row = [
    [fit(moment.minute, 6), { fg: palette.accent, bold: true }],
    [`${icon} `, {}],
    [
      HEADLINE[moment.kind],
      { fg: moment.kind === "goal" ? palette.gold : moment.kind === "red" ? palette.live : palette.text, bold: true },
    ],
    [moment.player ? `  ${moment.player}` : "", S.bold],
    [`  ${team}`, { fg: colors[moment.side] }],
  ]
  drawRow(frame, x0, y, caption, { ...body, x: x0, columns: width })
  const count = `${replay.index + 1} / ${replay.moments.length}`
  text(frame, x0 + width - widthOf(count), y, count, S.faint)
  y++
  const words = wrap(moment.text, width - 6).slice(0, 2)
  for (const line of words) if (y < body.y + body.rows) text(frame, x0 + 6, y++, line, S.dim)

  const video = pickVideo(detail.videos)
  if (video && y + 1 < body.y + body.rows) {
    const length = video.duration ? ` (${Math.floor(video.duration / 60)}:${String(video.duration % 60).padStart(2, "0")})` : ""
    drawRow(
      frame,
      x0,
      body.y + body.rows - 1,
      [
        [" v ", S.key],
        [` watch “${video.title}”${length} in your browser`, S.faint],
      ],
      { ...body, x: x0, columns: width },
    )
  }
}

/** A cell on the pitch for a spot, mirrored for the away side so both attack their own way. */
function cellOf(pitch: Rect, p: Point, side: "home" | "away"): { x: number; y: number } {
  const along = side === "home" ? p.x / 100 : 1 - p.x / 100
  const across = side === "home" ? p.y / 100 : 1 - p.y / 100
  return { x: pitch.x + 1 + along * (pitch.columns - 3), y: pitch.y + 1 + across * (pitch.rows - 3) }
}

function onGrass(frame: Frame, pitch: Rect, x: number, y: number, value: string, fg: `#${string}`, bold = false): void {
  const cx = Math.round(x)
  const cy = Math.round(y)
  if (cx < pitch.x || cy < pitch.y || cx >= pitch.x + pitch.columns || cy >= pitch.y + pitch.rows) return
  text(frame, cx, cy, value, { fg, bg: grassAt(pitch, cx, cy, false), bold }, pitch)
}

/** The goal mouths at each end; the one just scored in flashes. */
function drawGoals(frame: Frame, pitch: Rect, moment: Moment, scored: boolean, glow: number): void {
  const top = cellOf(pitch, { x: 0, y: 44.6 }, "home").y
  const bottom = cellOf(pitch, { x: 0, y: 55.4 }, "home").y
  const target = moment.side === "home" ? "right" : "left"
  for (const end of ["left", "right"] as const) {
    const x = end === "left" ? pitch.x : pitch.x + pitch.columns - 1
    const hot = scored && end === target
    const color = hot ? mix(palette.gold, "#ffffff", glow) : palette.pitchLine
    for (let row = Math.floor(top); row <= Math.ceil(bottom); row++)
      text(frame, x, row, "█", { fg: color, bg: grassAt(pitch, x, row, false) }, pitch)
  }
}

/** The shooter, and the ball travelling to where the shot ended, leaving a trail. */
function drawShot(frame: Frame, pitch: Rect, moment: Moment, flight: number, color: `#${string}`): void {
  const from = cellOf(pitch, moment.from!, moment.side)
  const to = cellOf(pitch, moment.to!, moment.side)
  const t = ease(flight)
  const ball = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
  // The trail, fading toward where the shot was struck.
  const steps = Math.ceil(Math.hypot(ball.x - from.x, ball.y - from.y) * 2)
  for (let i = 1; i < steps; i++) {
    const k = i / steps
    onGrass(
      frame,
      pitch,
      from.x + (ball.x - from.x) * k,
      from.y + (ball.y - from.y) * k,
      "·",
      mix(palette.pitch, palette.pitchLine, 0.3 + 0.5 * k),
    )
  }
  // The shooter's marker and name, above them.
  onGrass(frame, pitch, from.x, from.y, "◉", color, true)
  const name = moment.player.split(" ").slice(-1)[0] ?? ""
  if (name) {
    const lx = Math.round(from.x) - Math.floor(widthOf(name) / 2)
    const ly = Math.round(from.y) - 1 >= pitch.y + 1 ? Math.round(from.y) - 1 : Math.round(from.y) + 1
    for (let i = 0; i < widthOf(name); i++) onGrass(frame, pitch, lx + i, ly, name[i] ?? "", "#f8fafc", true)
  }
  onGrass(frame, pitch, ball.x, ball.y, "●", "#ffffff", true)
  if (flight >= 1 && moment.kind !== "goal") {
    const label = ` ${HEADLINE[moment.kind]} `
    const lx = Math.max(
      pitch.x + 1,
      Math.min(pitch.x + pitch.columns - widthOf(label) - 1, Math.round(to.x) - Math.floor(widthOf(label) / 2)),
    )
    const ly = Math.round(to.y) + 1 < pitch.y + pitch.rows - 1 ? Math.round(to.y) + 1 : Math.round(to.y) - 1
    text(frame, lx, ly, label, { fg: palette.bg, bg: moment.kind === "on" ? palette.blue : palette.dim, bold: true }, pitch)
  }
}

/** A card held up in the middle of the pitch, turning to face the screen. */
function drawCard(frame: Frame, pitch: Rect, moment: Moment, elapsed: number, animate: boolean): void {
  const t = animate ? ease(Math.min(1, elapsed / LEAD)) : 1
  const color = moment.kind === "yellow" ? "#facc15" : moment.kind === "red" ? "#ef4444" : palette.dim
  const full = 6
  const w = Math.max(1, Math.round(full * t))
  const cx = pitch.x + Math.floor(pitch.columns / 2)
  const cy = pitch.y + Math.floor(pitch.rows / 2) - 2
  paint(frame, { x: cx - Math.floor(w / 2), y: cy, columns: w, rows: 4 }, { bg: color })
  if (t >= 1) {
    const label = ` ${moment.player || HEADLINE[moment.kind]} `
    text(frame, cx - Math.floor(widthOf(label) / 2), cy + 5, label, { fg: palette.text, bg: palette.bg, bold: true }, pitch)
  }
}

function drawGoalBanner(frame: Frame, pitch: Rect, moment: Moment, color: `#${string}`, glow: number): void {
  const lines = ["  G O A L !  ", moment.player ? ` ${moment.player} ${moment.minute} ` : ""]
  const width = Math.max(...lines.map(widthOf)) + 2
  const x = pitch.x + Math.floor((pitch.columns - width) / 2)
  const y = pitch.y + Math.floor(pitch.rows / 2) - 2
  const bg = mix(color, palette.gold, glow * 0.6)
  paint(frame, { x, y, columns: width, rows: 4 }, { bg })
  lines.forEach((line, i) =>
    text(frame, x + Math.floor((width - widthOf(line)) / 2), y + 1 + i, line, { fg: inkOn(bg), bg, bold: i === 0 }),
  )
}

/** The match from 0' to the end, every moment marked on it, and a playhead gliding between them. */
function drawTimeline(frame: Frame, rect: Rect, animate: boolean): void {
  const moments = replay.moments
  const last = Math.max(95 * 60, ...moments.map((m) => m.clock + 60))
  const xOf = (clock: number) => rect.x + Math.round((Math.max(0, clock) / last) * (rect.columns - 1))
  for (let col = 0; col < rect.columns; col++) text(frame, rect.x + col, rect.y, "─", { fg: palette.line })
  text(frame, xOf(45 * 60), rect.y, "┊", S.faint)
  text(frame, rect.x, rect.y + 1, "0'", S.faint)
  text(frame, xOf(45 * 60) - 1, rect.y + 1, "HT", S.faint)
  text(frame, rect.x + rect.columns - 3, rect.y + 1, "FT", S.faint)
  moments.forEach((m, i) => {
    const mark = m.kind === "goal" ? "●" : m.kind === "red" ? "▮" : m.kind === "yellow" ? "▮" : "·"
    const fg = m.kind === "goal" ? palette.gold : m.kind === "red" ? palette.live : m.kind === "yellow" ? "#facc15" : palette.dim
    const current = i === replay.index
    text(frame, xOf(m.clock), rect.y, mark, current ? { fg: palette.bg, bg: fg, bold: true } : { fg, bold: m.kind === "goal" })
  })
  // The playhead glides from the last moment to this one while the next moment starts.
  const current = moments[replay.index]!
  const previous = moments[replay.index - 1]
  const glide = animate && previous ? ease(Math.min(1, replay.elapsed / LEAD)) : 1
  const from = previous ? xOf(previous.clock) : xOf(current.clock)
  const at = Math.round(from + (xOf(current.clock) - from) * glide)
  text(frame, at, rect.y + 1, "▲", { fg: palette.accent, bold: true })
  if (glide < 1) frame.animate()
}
