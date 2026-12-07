// The highlight replay's moments and clock, and the rolling score digits, without a screen.
import assert from "node:assert/strict"
import { test } from "node:test"
import { demo, resetDemo } from "../src/demo.ts"
import { buildMoments, durationOf, openReplay, pickVideo, replay, seek, shownScore, tick } from "../src/replay.ts"
import type { MatchDetail } from "../src/types.ts"
import { bigGlyph, bigText } from "../src/ui.ts"
import { rollRows } from "../src/views/score.ts"

/** The demo's live match, played to full time. */
async function fullMatch(): Promise<MatchDetail> {
  resetDemo(Date.now() - 2000 * 100)
  return demo.detail("eng.1", "demo-live")
}

test("highlights are goals, saves and red cards, in order, with the score after each", async () => {
  const detail = await fullMatch()
  const moments = buildMoments(detail, "highlights")
  assert.deepEqual(
    moments.map((m) => m.kind),
    ["on", "goal", "on", "goal", "on", "on", "goal", "red", "on", "goal", "on", "goal"],
  )
  assert.deepEqual(moments.at(-1)!.score, [3, 2])
  assert.ok(moments.every((m, i) => i === 0 || m.clock >= moments[i - 1]!.clock))
  assert.deepEqual(
    buildMoments(detail, "goals").map((m) => m.score.join("-")),
    ["1-0", "1-1", "2-1", "3-1", "3-2"],
  )
  const all = buildMoments(detail, "all")
  assert.ok(all.some((m) => m.kind === "off") && all.some((m) => m.kind === "blocked") && all.some((m) => m.kind === "yellow"))
})

test("the feed's written score wins, so an own goal counts for the right side", async () => {
  const detail = await fullMatch()
  const own = {
    ...detail.shots.find((s) => s.outcome === "goal")!,
    side: "home" as const,
    text: "Own Goal by W. Saliba, Arsenal. Arsenal 0, Manchester City 1.",
  }
  const moments = buildMoments({ ...detail, shots: [own], timeline: [] }, "goals")
  assert.deepEqual(moments[0]!.score, [0, 1])
})

test("goals without shot positions still replay, from the timeline", async () => {
  const detail = await demo.detail("esp.1", "demo-ft")
  assert.equal(detail.shots.length, 0)
  const moments = buildMoments(detail, "highlights")
  assert.equal(moments.length, 4)
  assert.ok(moments.every((m) => m.kind === "goal" && m.from && m.to))
  assert.deepEqual(moments.at(-1)!.score, [2, 2])
})

test("the replay clock moves through moments and stops at the end", async () => {
  const detail = await fullMatch()
  assert.ok(openReplay(detail, true, "goals"))
  const first = replay.moments[0]!
  let now = (replay.last = 1_000)
  // Frames every 100 ms, until just after the first moment ends.
  while (now < 1_000 + durationOf(first) + 100) tick((now += 100))
  assert.equal(replay.index, 1)
  assert.deepEqual(shownScore(), [1, 0], "the first goal's score shows during the next moment")
  replay.speed = 4
  for (let i = 0; i < 2_000; i++) tick((now += 100))
  assert.equal(replay.finished, true)
  assert.equal(replay.index, replay.moments.length - 1)
  assert.deepEqual(shownScore(), [3, 2])
})

test("without animations, each moment shows as it ends", async () => {
  const detail = await fullMatch()
  openReplay(detail, false, "goals")
  assert.equal(replay.playing, false)
  assert.deepEqual(shownScore(), [1, 0])
  seek(2)
  assert.deepEqual(shownScore(), [2, 1])
})

test("a clip called highlights is picked over the others", () => {
  const clip = (title: string) => ({ title, url: `https://x/${title}`, duration: 60 })
  assert.equal(pickVideo([clip("Reaction"), clip("Match highlights")])?.title, "Match highlights")
  assert.equal(pickVideo([clip("Reaction")])?.title, "Reaction")
  assert.equal(pickVideo([]), null)
})

test("a changing digit rolls up and out while the others stay", () => {
  assert.deepEqual(rollRows("1-0", "2-0", 0), bigText("1-0"))
  assert.deepEqual(rollRows("1-0", "2-0", 1), bigText("2-0"))
  const middle = rollRows("1-0", "2-0", 0.5)
  const one = bigGlyph("1")
  const two = bigGlyph("2")
  // Halfway: the old digit's last rows at the top, a gap, then the new one's first rows.
  assert.equal(middle[0]!.slice(0, 4), one[3])
  assert.equal(middle[2]!.slice(0, 4).trim(), "")
  assert.equal(middle[3]!.slice(0, 4), two[0])
  assert.equal(middle[0]!.slice(-4), bigText("0")[0], "the unchanged 0 stays put")
})
