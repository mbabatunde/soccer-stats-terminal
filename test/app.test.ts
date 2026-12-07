// Runs the app on a test screen against the demo provider: no network, no terminal.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { detailFrom } from "../src/api.ts"
import { attach, keys, view } from "../src/app.ts"
import { parseDate, parseLeagues } from "../src/cli.ts"
import { demo, resetDemo } from "../src/demo.ts"
import { toCsv } from "../src/export.ts"
import { DEFAULT_LEAGUES, resolveLeague } from "../src/leagues.ts"
import { replay } from "../src/replay.ts"
import { refreshScores, state } from "../src/state.ts"
import { theme } from "../src/ui.ts"

// Saves and the followed-teams file go to a scratch folder, never the user's own.
const exportDir = mkdtempSync(join(tmpdir(), "soccer-test-"))
process.env.SOCCER_CONFIG = join(exportDir, "config.json")

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const screen = (t: ReturnType<typeof createTestApp>) => {
  t.settle()
  return t.screen().join("\n")
}

/** Waits until the screen shows `text`, or fails after `ms`. */
async function until(t: ReturnType<typeof createTestApp>, text: string, ms = 3000): Promise<string> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const shown = screen(t)
    if (shown.includes(text)) return shown
    await wait(50)
  }
  assert.fail(`screen never showed "${text}":\n${screen(t)}`)
}

let t: ReturnType<typeof createTestApp>

before(() => {
  resetDemo()
  t = createTestApp({ columns: 140, rows: 40, view, keys, theme })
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
      colors: null,
      highContrast: false,
      emoji: true,
      favourites: [],
      out: exportDir,
      animations: false,
      mouse: true,
      standings: null,
      bell: false,
      demo: true,
      minimal: false,
    },
    { redraw: () => t.frame.redraw(), stop: () => {} },
  )
})

after(() => setImmediate(() => process.exit(0)))

test("the scoreboard lists the day's matches by league", async () => {
  const shown = await until(t, "Manchester City")
  assert.match(shown, /PREMIER LEAGUE/)
  assert.match(shown, /LALIGA/)
  assert.match(shown, /Arsenal .* 0 - 0 .* Manchester City/)
  assert.match(shown, /Real Madrid .* 2 - 2 .* Barcelona/)
  assert.equal(t.focused(), "matches/content")
})

test("a goal in a live match raises an alert and updates the score", async () => {
  // Jump the demo clock past the 12th-minute goal, then refresh as the poller would.
  resetDemo(Date.now() - 6 * 2000)
  await refreshScores()
  const shown = await until(t, "GOAL! Arsenal")
  assert.match(shown, /Arsenal .* 1 - 0 .* Manchester City/)
  assert.ok(state.flashes.has("demo-live"))
})

test("Enter opens the match centre and number keys switch tabs", async () => {
  t.press("enter")
  await until(t, "1 Overview")
  assert.equal(state.screen, "match")
  t.press("2")
  await until(t, "Possession")
  t.press("4")
  await until(t, "Substitutes")
  t.press("right")
  await until(t, "attack →")
  t.press("escape")
  await until(t, "COMPETITIONS")
  assert.equal(state.screen, "scores")
})

test("search filters the list, and Esc clears it", async () => {
  t.press("/")
  assert.equal(t.focused(), "search/field")
  t.type("barc")
  const shown = await until(t, "Barcelona")
  assert.doesNotMatch(shown, /█ Manchester City/)
  t.press("escape")
  await until(t, "Manchester City")
  assert.equal(state.search, "")
})

test("letter shortcuts reach the app while the lists have the focus", async () => {
  t.press("l")
  assert.equal(state.liveOnly, true)
  const shown = await until(t, "Arsenal")
  assert.doesNotMatch(shown, /Real Madrid/)
  t.press("l")
  t.press("tab")
  assert.equal(t.focused(), "leagues/content")
  t.press("l")
  assert.equal(state.liveOnly, true)
  t.press("l")
  t.press("tab")
})

test("the help dialog opens and closes", async () => {
  t.press("?")
  await until(t, "Keyboard")
  t.press("escape")
  assert.equal(state.help, false)
})

test("number keys pick a competition, and 0 shows them all", async () => {
  t.press("2")
  assert.equal(state.filter, "esp.1")
  const shown = await until(t, "Barcelona")
  assert.doesNotMatch(shown, /█ Manchester City/)
  t.press("0")
  await until(t, "Manchester City")
  assert.equal(state.filter, "all")
})

test("n jumps to the next live match", async () => {
  t.press("n")
  await until(t, "1 Overview")
  assert.equal(state.detailId, "demo-live")
  t.press("escape")
  await until(t, "COMPETITIONS")
})

test("the go-to palette finds and opens a match", async () => {
  t.press(":")
  assert.equal(t.focused(), "palette/field")
  await until(t, "Go to")
  t.type("barc")
  await until(t, "Real Madrid v Barcelona")
  t.press("enter")
  await until(t, "1 Overview")
  assert.equal(state.detailId, "demo-ft")
  assert.equal(state.palette.open, false)
  t.press("escape")
  await until(t, "COMPETITIONS")
})

/** Waits for a file in the export folder whose name matches. */
async function saved(pattern: RegExp, ms = 3000): Promise<string> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const name = readdirSync(exportDir).find((f) => pattern.test(f))
    if (name) return join(exportDir, name)
    await wait(50)
  }
  assert.fail(`nothing matching ${pattern} was saved in ${exportDir}`)
}

test("following a team from the palette fills the My teams filter", async () => {
  t.press(":")
  t.type("follow chel")
  await until(t, "★ Chelsea")
  t.press("enter")
  assert.deepEqual(state.favourites, ["chelsea"])
  t.press("f")
  assert.equal(state.filter, "fav")
  const shown = await until(t, "My teams")
  assert.match(shown, /Chelsea/)
  assert.doesNotMatch(shown, /Barcelona/)
  t.press("f")
  assert.equal(state.filter, "all")
  await until(t, "Barcelona")
  assert.match(readFileSync(await saved(/^config\.json$/), "utf8"), /chelsea/)
})

test("e saves the scoreboard as an Excel workbook and as CSV", async () => {
  t.press("e")
  await until(t, "Save game data")
  t.press("x")
  const xlsx = readFileSync(await saved(/^matches-.*\.xlsx$/))
  assert.equal(xlsx.subarray(0, 2).toString(), "PK")
  assert.ok(xlsx.includes("xl/worksheets/sheet1.xml"))
  t.press("e")
  t.press("c")
  const csv = readFileSync(await saved(/^matches-.*\.csv$/), "utf8")
  assert.ok(csv.startsWith("\uFEFFDate,Kick-off,Competition,Status,Home,Home goals,Away goals,Away"))
  assert.match(csv, /Manchester City/)
  assert.ok(csv.includes("\r\n"))
})

test("a match exports as a workbook with a sheet for each table", async () => {
  t.press("enter")
  await until(t, "1 Overview")
  while (!state.detail) await wait(20)
  t.press("e")
  t.press("b")
  const folder = await saved(/-vs-.*-csv$/)
  const files = readdirSync(folder)
  assert.ok(files.some((f) => f.endsWith("summary.csv")))
  assert.ok(files.some((f) => f.endsWith("stats.csv")))
  await saved(/-vs-.*\.xlsx$/)
  t.press("escape")
  await until(t, "COMPETITIONS")
})

test("m switches to the minimal view, which still opens matches, and back", async () => {
  state.toasts = []
  t.press("m")
  assert.equal(state.minimal, true)
  let shown = await until(t, "Premier League")
  assert.doesNotMatch(shown, /COMPETITIONS/)
  assert.match(shown, /Arsenal\s+\d+  \d+\s+Manchester City/)
  assert.equal(t.focused(), "matches/content")
  state.selected = "demo-live"
  t.press("enter")
  shown = await until(t, "possession")
  assert.doesNotMatch(shown, /1 Overview/)
  // No tabs here: the arrows move to the next match instead.
  t.press("right")
  assert.equal(state.detailId, "demo-soon")
  t.press("escape")
  await until(t, "Premier League")
  t.press("m")
  await until(t, "COMPETITIONS")
  assert.equal(state.minimal, false)
})

test("p replays a match's goals, and the arrows step through them", async () => {
  state.toasts = []
  state.selected = "demo-ft"
  t.press("p")
  let shown = await until(t, "REPLAY")
  assert.equal(state.detailId, "demo-ft")
  assert.match(shown, /Real Madrid\s+1 – 0\s+Barcelona/)
  assert.match(shown, /G O A L/)
  assert.match(shown, /1 \/ 4/)
  t.press("right")
  shown = await until(t, "2 / 4")
  assert.match(shown, /1 – 1/)
  t.press("end")
  shown = await until(t, "4 / 4")
  assert.match(shown, /2 – 2/)
  t.press("escape")
  await until(t, "1 Overview")
  assert.equal(replay.open, false)
  t.press("escape")
  await until(t, "COMPETITIONS")
})

test("CSV cells are quoted, and formulas are defused", () => {
  const csv = toCsv({
    name: "x",
    columns: [{ label: "A" }, { label: "B" }, { label: "C" }],
    rows: [
      ['say "hi", ok', "=SUM(A1)", -2],
      [null, "line\nbreak", 1.5],
    ],
  })
  const lines = csv.slice(1).split("\r\n")
  assert.equal(lines[0], "A,B,C")
  assert.equal(lines[1], `"say ""hi"", ok",'=SUM(A1),-2`)
  assert.equal(lines[2], `,"line\nbreak",1.5`)
})

test("dates, leagues and aliases parse", () => {
  const now = new Date(2026, 11, 6, 9)
  assert.equal(parseDate("today", now)?.getDate(), 6)
  assert.equal(parseDate("yesterday", now)?.getDate(), 5)
  assert.equal(parseDate("+2", now)?.getDate(), 8)
  assert.equal(parseDate("2026-01-31", now)?.getMonth(), 0)
  assert.equal(parseDate("2026-02-31", now), null)
  assert.equal(parseDate("soon", now), null)
  assert.equal(resolveLeague("EPL"), "eng.1")
  assert.equal(resolveLeague("ucl"), "uefa.champions")
  assert.equal(resolveLeague("usa.1"), "usa.1")
  assert.deepEqual(parseLeagues(["epl,laliga", "ucl"]), ["eng.1", "esp.1", "uefa.champions"])
})

test("a match summary is read into stats, events and lineups", () => {
  const summary = {
    header: {
      id: "1",
      league: { slug: "esp.1" },
      competitions: [
        {
          date: "2026-12-06T20:00Z",
          status: { displayClock: "67'", clock: 4020, period: 2, type: { state: "in", name: "STATUS_SECOND_HALF", shortDetail: "67'" } },
          competitors: [
            {
              homeAway: "home",
              score: "2",
              team: { id: "10", displayName: "Home FC", abbreviation: "HOM", color: "000000", alternateColor: "ff0000" },
            },
            { homeAway: "away", score: "1", team: { id: "20", displayName: "Away FC", abbreviation: "AWY", color: "0000ff" } },
          ],
        },
      ],
    },
    boxscore: {
      teams: [
        {
          team: { id: "10" },
          statistics: [
            { name: "possessionPct", displayValue: "61.2" },
            { name: "totalPasses", displayValue: "500" },
            { name: "accuratePasses", displayValue: "430" },
            { name: "passPct", displayValue: "0.9" },
          ],
        },
        {
          team: { id: "20" },
          statistics: [
            { name: "possessionPct", displayValue: "38.8" },
            { name: "totalPasses", displayValue: "300" },
            { name: "accuratePasses", displayValue: "240" },
            { name: "passPct", displayValue: "0.8" },
          ],
        },
      ],
    },
    keyEvents: [
      {
        id: "e1",
        type: { type: "goal", text: "Goal" },
        clock: { value: 600, displayValue: "10'" },
        period: { number: 1 },
        team: { id: "10" },
        participants: [{ athlete: { displayName: "A Striker" } }],
        scoringPlay: true,
      },
      { id: "e2", type: { type: "start-delay", text: "Delay" }, clock: { value: 700, displayValue: "12'" }, team: { id: "20" } },
    ],
    commentary: [
      {
        sequence: 1,
        text: "Goal! Home FC 1, Away FC 0. A Striker (Home FC) header from the centre of the box.",
        time: { value: 600, displayValue: "10'" },
        play: {
          id: "p1",
          type: { type: "goal---header" },
          clock: { value: 600, displayValue: "10'" },
          team: { displayName: "Home FC" },
          participants: [{ athlete: { displayName: "A Striker" } }],
          fieldPositionX: 92.3,
          fieldPositionY: 46.8,
          fieldPosition2X: 100,
          fieldPosition2Y: 48.8,
        },
      },
    ],
    videos: [
      { headline: "Home FC 2-1 Away FC: highlights", duration: 126, links: { web: { href: "https://www.espn.com/video/clip/_/id/1" } } },
      { headline: "No link", links: {} },
    ],
    rosters: [
      {
        team: { id: "10" },
        formation: "4-4-2",
        roster: [
          {
            starter: true,
            jersey: "9",
            athlete: { id: "p", displayName: "A Striker", lastName: "Striker" },
            position: { abbreviation: "F" },
            stats: [{ name: "totalGoals", value: 1 }],
          },
        ],
      },
    ],
  }
  const detail = detailFrom(summary, "eng.1")
  assert.equal(detail.match.league, "esp.1")
  assert.equal(detail.match.state, "in")
  assert.equal(detail.match.status, "67'")
  assert.equal(detail.stats.find((s) => s.key === "possessionPct")?.homeText, "61%")
  assert.equal(detail.stats.find((s) => s.key === "passPct")?.homeText, "86%")
  assert.equal(detail.timeline.length, 1)
  assert.equal(detail.match.events[0]?.side, "home")
  assert.equal(detail.lineups.home?.players[0]?.goals, 1)
  assert.equal(detail.lineups.away, null)
  assert.deepEqual(
    detail.shots.map((s) => [s.outcome, s.clock, s.x, s.y, s.toX, s.toY]),
    [["goal", 600, 92.3, 46.8, 100, 48.8]],
  )
  assert.match(detail.shots[0]!.text, /^Goal! Home FC 1, Away FC 0/)
  assert.deepEqual(detail.videos, [
    { title: "Home FC 2-1 Away FC: highlights", url: "https://www.espn.com/video/clip/_/id/1", duration: 126 },
  ])
})
