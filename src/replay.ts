// Highlight replay: a match's key moments, in order, played back on a pitch one at a time.
// This holds what plays and when; views/replay.ts draws it.
import type { MatchDetail, MatchEvent, Shot, Video } from "./types.ts"

export type MomentKind = "goal" | "on" | "off" | "blocked" | "yellow" | "red" | "penalty-miss"

/** A spot on the pitch: 0..100 toward the goal the team attacks, and 0..100 across. */
export interface Point {
  x: number
  y: number
}

export interface Moment {
  /** Seconds into the match. */
  clock: number
  minute: string
  side: "home" | "away"
  kind: MomentKind
  player: string
  text: string
  /** Where the ball starts and ends; null for cards, which have no place. */
  from: Point | null
  to: Point | null
  /** The score once this moment has happened. */
  score: [number, number]
}

export type ReplayFilter = "highlights" | "goals" | "all"
export const FILTERS: ReplayFilter[] = ["highlights", "goals", "all"]
export const FILTER_LABELS: Record<ReplayFilter, string> = { highlights: "Highlights", goals: "Goals only", all: "Every shot and card" }

const GOALS: MatchEvent["kind"][] = ["goal", "own-goal", "penalty-goal"]

function endOf(s: Shot): Point {
  if (s.toX !== null && s.toY !== null) return { x: s.toX, y: s.toY }
  if (s.outcome === "goal" || s.outcome === "on") return { x: 100, y: 50 }
  if (s.outcome === "off") return { x: 100, y: s.y < 50 ? 38 : 62 }
  return { x: Math.min(100, s.x + 6), y: s.y }
}

/** The moments to play, oldest first, with the score after each. */
export function buildMoments(detail: MatchDetail, filter: ReplayFilter): Moment[] {
  const keep = (kind: MomentKind) =>
    filter === "all" || kind === "goal" || (filter === "highlights" && (kind === "on" || kind === "red" || kind === "penalty-miss"))
  const moments: Omit<Moment, "score">[] = []
  for (const s of detail.shots) {
    if (!keep(s.outcome)) continue
    moments.push({
      clock: s.clock,
      minute: s.minute,
      side: s.side,
      kind: s.outcome,
      player: s.player,
      text: s.text,
      from: { x: s.x, y: s.y },
      to: endOf(s),
    })
  }
  // Goals the shot feed doesn't place (competitions without play-by-play) come from the timeline, from the spot.
  const placed = detail.shots.filter((s) => s.outcome === "goal")
  for (const e of detail.timeline) {
    if (!GOALS.includes(e.kind) || !e.side) continue
    if (placed.some((s) => s.side === e.side && s.minute === e.minute)) continue
    moments.push({
      clock: e.clock,
      minute: e.minute,
      side: e.side,
      kind: "goal",
      player: e.player,
      text: e.text,
      from: { x: e.kind === "penalty-goal" ? 89 : 85, y: 50 },
      to: { x: 100, y: 48 },
    })
  }
  for (const e of detail.timeline) {
    if (!e.side) continue
    const kind: MomentKind | null =
      e.kind === "red" || e.kind === "second-yellow"
        ? "red"
        : e.kind === "yellow"
          ? "yellow"
          : e.kind === "penalty-miss"
            ? "penalty-miss"
            : null
    if (!kind || !keep(kind)) continue
    moments.push({ clock: e.clock, minute: e.minute, side: e.side, kind, player: e.player, text: e.text, from: null, to: null })
  }
  moments.sort((a, b) => a.clock - b.clock)

  // The feed writes the score into goal lines ("Goal! Arsenal 2, Chelsea 1."), which also gets own goals right.
  const { home, away } = detail.match
  const written = new RegExp(`${escape(home.team.name)} (\\d+), ${escape(away.team.name)} (\\d+)`)
  let score: [number, number] = [0, 0]
  return moments.map((m) => {
    if (m.kind === "goal") {
      const said = m.text.match(written)
      score = said ? [Number(said[1]), Number(said[2])] : m.side === "home" ? [score[0] + 1, score[1]] : [score[0], score[1] + 1]
    }
    return { ...m, score }
  })
}

function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// How long each part of a moment takes at 1×, in milliseconds.
export const LEAD = 600
export const FLIGHT = 850

export function durationOf(m: Moment): number {
  const hold = m.kind === "goal" ? 3000 : m.from ? 1800 : 2400
  return LEAD + (m.from ? FLIGHT : 0) + hold
}

/** How far through its flight a moment's ball is, 0..1, `elapsed` ms into it. */
export function flightOf(m: Moment, elapsed: number): number {
  if (!m.from) return elapsed >= LEAD ? 1 : 0
  return Math.max(0, Math.min(1, (elapsed - LEAD) / FLIGHT))
}

/** The clip worth opening: one called highlights, or the first. */
export function pickVideo(videos: Video[]): Video | null {
  return videos.find((v) => /highlight/i.test(v.title)) ?? videos[0] ?? null
}

export const SPEEDS = [0.5, 1, 2, 4]

/** The replay being watched: which moment, how far into it, and how fast. */
export const replay = {
  open: false,
  matchId: "",
  filter: "highlights" as ReplayFilter,
  moments: [] as Moment[],
  index: 0,
  /** Milliseconds into the current moment, at the chosen speed. */
  elapsed: 0,
  playing: false,
  finished: false,
  speed: 1,
  /** When `tick` last ran. */
  last: 0,
  /** False with --no-animations: each moment shows as it ends, and keys step through. */
  animate: true,
}

/** Starts a replay of `detail`; false when it has nothing to show. */
export function openReplay(detail: MatchDetail, animate: boolean, filter: ReplayFilter = replay.filter): boolean {
  let moments = buildMoments(detail, filter)
  // A match with no shots on target still has its goals and cards worth seeing.
  if (!moments.length && filter === "highlights") moments = buildMoments(detail, (filter = "all"))
  if (!moments.length) return false
  Object.assign(replay, { open: true, matchId: detail.match.id, filter, moments, animate, finished: false })
  seek(0)
  return true
}

export function closeReplay(): void {
  replay.open = false
}

/** Jumps to moment `index`: from its start while animating, or at its end while not. */
export function seek(index: number): void {
  replay.index = Math.max(0, Math.min(replay.moments.length - 1, index))
  const current = replay.moments[replay.index]
  replay.elapsed = replay.animate || !current ? 0 : durationOf(current)
  replay.playing = replay.animate
  replay.finished = false
  replay.last = Date.now()
}

export function togglePlay(): void {
  if (!replay.animate) return seek(replay.index + 1)
  if (replay.finished) return seek(0)
  replay.playing = !replay.playing
  replay.last = Date.now()
}

/** Shows another filter's moments, staying near the same minute of the match. */
export function cycleFilter(detail: MatchDetail): void {
  const clock = replay.moments[replay.index]?.clock ?? 0
  const next = FILTERS[(FILTERS.indexOf(replay.filter) + 1) % FILTERS.length]!
  const moments = buildMoments(detail, next)
  replay.filter = next
  if (!moments.length) {
    replay.moments = []
    return
  }
  replay.moments = moments
  const at = moments.findIndex((m) => m.clock >= clock)
  seek(at < 0 ? moments.length - 1 : at)
}

export function changeSpeed(step: number): void {
  const at = SPEEDS.indexOf(replay.speed)
  replay.speed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (at < 0 ? 1 : at) + step))]!
}

/** Moves the clock on to `now`, through as many moments as that covers. */
export function tick(now: number): void {
  const dt = Math.max(0, Math.min(250, now - replay.last))
  replay.last = now
  if (!replay.playing || !replay.moments.length) return
  replay.elapsed += dt * replay.speed
  for (;;) {
    const current = replay.moments[replay.index]!
    const length = durationOf(current)
    if (replay.elapsed < length) return
    if (replay.index >= replay.moments.length - 1) {
      replay.elapsed = length
      replay.playing = false
      replay.finished = true
      return
    }
    replay.elapsed -= length
    replay.index++
  }
}

/** The score to show: the one before this moment until its goal goes in. */
export function shownScore(): [number, number] {
  const current = replay.moments[replay.index]
  const before = replay.moments[replay.index - 1]?.score ?? [0, 0]
  if (!current) return before
  return flightOf(current, replay.elapsed) >= 1 ? current.score : before
}
