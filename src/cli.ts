// The command line: flags, help, and plain-text or JSON output for scripts.
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import pkg from "../package.json" with { type: "json" }
import { type Provider, espn } from "./api.ts"
import { loadConfig } from "./config.ts"
import { demo } from "./demo.ts"
import { type Export, type ExportFormat, detailExport, matchesExport, saveExport, standingsExport, tidyPath } from "./export.ts"
import { DEFAULT_LEAGUES, LEAGUES, leagueOf, resolveLeague } from "./leagues.ts"
import type { ImageMode } from "./logos.ts"
import { type Options, TABS, type Tab } from "./state.ts"
import type { Match, MatchDetail } from "./types.ts"
import { BUILD_TARGET, REPO, installRelease, isNewer, latestRelease, removeLeftovers } from "./update.ts"

const VERSION: string = pkg.version

const color = process.stdout.isTTY && !process.env.NO_COLOR
const paint = (code: string) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s)
const bold = paint("1")
const dim = paint("2")
const red = paint("1;31")
const green = paint("32")
const yellow = paint("33")
const cyan = paint("36")

const HELP = `
${bold("⚽ soccer")} ${dim(`v${VERSION}`)}: live European football in your terminal

${bold("USAGE")}
  soccer [options]
  soccer update [--check]  Update to the latest release ${dim("(--check only says whether there is one)")}

${bold("WHAT TO SHOW")}
  -l, --league <names>   Competitions, comma-separated or repeated: epl, laliga, bundesliga,
                         seriea, ligue1, ucl, uel, uecl, eredivisie, primeira, championship...
                         "all" for every one. ${dim(`Default: ${DEFAULT_LEAGUES.map((c) => leagueOf(c).short.toLowerCase()).join(",")}`)}
  -d, --date <when>      today, yesterday, tomorrow, YYYY-MM-DD, or +N / -N days
      --live             Only matches being played now
  -t, --team <name>      Only matches with a team whose name contains this
  -m, --match <id>       Open one match's centre (ESPN match id, shown by --list)
      --tab <name>       Match centre tab to open: ${TABS.map((t) => t.value).join(", ")}
  -s, --standings        Open the league table of the first --league

${bold("OUTPUT")}
      --list             Print the scores (or, with --match, full match stats) and exit
      --json             Print JSON and exit, for scripts
  -e, --export <fmt>     Save what would be shown as a spreadsheet and exit: xlsx (Excel), csv,
                         or both. Works with --match, --standings and the score filters.
  -o, --out <path>       Folder (or .xlsx / .csv file name) to save into ${dim("(default: here; in the app, Downloads)")}

${bold("BEHAVIOUR")}
  -r, --refresh <sec>    Seconds between live updates ${dim("(default 15, minimum 5)")}
      --images <mode>    How to draw club crests: auto, kitty (sharp, true pictures), hd
                         (smooth quarter-block art), blocks, or off ${dim("(default auto)")}
      --no-images        Same as --images off
      --colors <depth>   Force the color depth: truecolor, 256 or 16
      --minimal          A calmer view: one line a match, and the score without the tabs (m switches)
      --high-contrast    Black background, pure white text, brighter colors
      --no-emoji         Plain symbols in place of emoji (for fonts that draw them badly)
      --fav <teams>      Teams to follow, comma-separated (saved ones load too); f in the app
      --no-animations    Keep everything still
      --no-mouse         Leave the mouse to the terminal (for selecting text)
      --bell             Ring the terminal bell on goals and red cards
      --demo             A simulated live match at 30x speed, to try it out
      --leagues          List the competitions you can pick
  -h, --help             Show this help
  -v, --version          Show the version

${bold("EXAMPLES")}
  soccer                               Today's matches across the big leagues
  soccer --live                        Only what's on right now
  soccer -l epl,ucl -d yesterday       Yesterday in the Premier League and Champions League
  soccer -t arsenal -d +3              Arsenal's matches in the next few days
  soccer -m 401879213 --tab stats      Straight into one match's stats
  soccer -l laliga -s                  The LaLiga table
  soccer --list --live                 Live scores as plain text
  soccer -m 401879213 --list           A match report as plain text
  soccer -m 401879213 --export xlsx    A match saved as an Excel workbook, a sheet a table
  soccer -l epl -s -e csv -o table.csv The Premier League table as a CSV file
  soccer -d yesterday -e both          Yesterday's results as Excel and CSV

${bold("KEYS")}  : or Ctrl+K go to anything · ↑↓ move · ⏎ open · ←→ day / tab · 0-9 competition · f my teams
      n next live · h today · [ ] prev/next match · / search · s table · e export · ? help · q quit
      m minimal / full view · p replay a match's highlights · v watch its video in the browser
`

function fail(message: string): never {
  process.stderr.write(`${red("error")} ${message}\n${dim("Run soccer --help for usage.")}\n`)
  process.exit(2)
}

export function parseDate(input: string, now = new Date()): Date | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)
  const value = input.trim().toLowerCase()
  const shift = (days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, 12)
  if (value === "today" || value === "now") return today
  if (value === "yesterday") return shift(-1)
  if (value === "tomorrow") return shift(1)
  if (/^[+-]\d{1,3}$/.test(value)) return shift(Number(value))
  const m = value.match(/^(\d{4})-?(\d{2})-?(\d{2})$/)
  if (m) {
    const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)
    return Number.isNaN(date.getTime()) || date.getMonth() !== Number(m[2]) - 1 ? null : date
  }
  return null
}

export function parseLeagues(values: string[]): string[] {
  const names = values
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean)
  if (!names.length) return [...DEFAULT_LEAGUES]
  if (names.some((n) => n.toLowerCase() === "all")) return LEAGUES.map((l) => l.code)
  const codes: string[] = []
  for (const name of names) {
    const code = resolveLeague(name)
    if (!code) fail(`unknown competition "${name}". Try --leagues to see them all.`)
    if (!codes.includes(code)) codes.push(code)
  }
  return codes
}

function listLeagues(): void {
  process.stdout.write(`\n${bold("Competitions")}\n\n`)
  for (const l of LEAGUES) {
    const star = DEFAULT_LEAGUES.includes(l.code) ? green("●") : dim("○")
    process.stdout.write(`  ${star} ${l.flag}  ${bold(l.name.padEnd(22))} ${cyan(l.aliases[0]!.padEnd(14))} ${dim(l.code)}\n`)
  }
  process.stdout.write(`\n  ${green("●")} shown by default. Any ESPN code (like ${dim("usa.1")}) works too.\n\n`)
}

function scoreOf(m: Match): string {
  return m.state === "pre" ? "vs" : `${m.home.score ?? 0} - ${m.away.score ?? 0}`
}

function statusOf(m: Match): string {
  if (m.state === "in") return red(`● ${m.status}`.padEnd(8))
  if (m.state === "post") return dim(m.status.padEnd(8))
  return cyan((m.status || m.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })).padEnd(8))
}

function printScores(matches: Match[], leagues: string[], date: Date): void {
  process.stdout.write(`\n${bold(date.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}\n`)
  if (!matches.length) {
    process.stdout.write(dim("\n  No matches.\n\n"))
    return
  }
  for (const code of leagues) {
    const list = matches.filter((m) => m.league === code)
    if (!list.length) continue
    const league = leagueOf(code)
    process.stdout.write(`\n${league.flag}  ${bold(league.name)}\n`)
    for (const m of list) {
      const goals = m.events.filter((e) => e.kind.includes("goal") && e.kind !== "penalty-miss").map((e) => `${e.player} ${e.minute}`)
      process.stdout.write(
        `  ${statusOf(m)} ${m.home.team.name.padStart(24)}  ${bold(scoreOf(m).padStart(3).padEnd(5))}  ${m.away.team.name.padEnd(24)} ${dim(m.id)}${goals.length ? `\n${" ".repeat(13)}${dim(`⚽ ${goals.join(", ")}`)}` : ""}\n`,
      )
    }
  }
  process.stdout.write("\n")
}

function printDetail(d: MatchDetail): void {
  const m = d.match
  const league = leagueOf(m.league)
  const w = 64
  process.stdout.write(`\n${league.flag}  ${dim(league.name)}  ${dim("·")}  ${dim(m.venue)}\n`)
  process.stdout.write(`\n  ${bold(m.home.team.name)}  ${bold(yellow(scoreOf(m)))}  ${bold(m.away.team.name)}   ${statusOf(m)}\n\n`)
  const events = d.timeline.filter((e) => e.side)
  if (events.length) {
    process.stdout.write(`${bold("Events")}\n`)
    for (const e of events) {
      const icon =
        e.kind.includes("goal") && e.kind !== "penalty-miss"
          ? "⚽"
          : e.kind === "yellow"
            ? "🟨"
            : e.kind === "red" || e.kind === "second-yellow"
              ? "🟥"
              : e.kind === "sub"
                ? "⇄ "
                : "• "
      const who =
        e.kind === "sub"
          ? `${e.player} for ${e.secondary}`
          : e.player + (e.secondary && e.kind.includes("goal") ? dim(` (${e.secondary})`) : "")
      const teamName = e.side === "home" ? m.home.team.abbr : m.away.team.abbr
      process.stdout.write(`  ${dim(e.minute.padStart(7))}  ${icon} ${dim(teamName.padEnd(4))} ${who}\n`)
    }
    process.stdout.write("\n")
  }
  if (d.stats.length) {
    process.stdout.write(
      `${bold("Stats")}${" ".repeat(w - 18)}${bold(m.home.team.abbr.padStart(4))}  ${bold(m.away.team.abbr.padStart(4))}\n`,
    )
    for (const s of d.stats) {
      const total = s.home + s.away
      const bar = 20
      const h = total ? Math.round((s.home / total) * bar) : bar / 2
      process.stdout.write(
        `  ${s.label.padEnd(22)} ${green("█".repeat(h))}${cyan((color ? "█" : "░").repeat(bar - h))}  ${s.homeText.padStart(10)}  ${s.awayText.padStart(4)}\n`,
      )
    }
    process.stdout.write("\n")
  }
  for (const side of ["home", "away"] as const) {
    const lineup = d.lineups[side]
    if (!lineup) continue
    const starters = lineup.players.filter((p) => p.starter).map((p) => `${dim(p.jersey)} ${p.short}`)
    process.stdout.write(`${bold(m[side].team.name)} ${dim(lineup.formation)}\n  ${starters.join(dim(" · "))}\n\n`)
  }
}

async function filteredScores(provider: Provider, leagues: string[], date: Date, live: boolean, team: string): Promise<Match[]> {
  const query = team.toLowerCase()
  return (await provider.scoreboard(leagues, date))
    .filter((m) => !live || m.state === "in")
    .filter((m) => !query || `${m.home.team.name} ${m.away.team.name}`.toLowerCase().includes(query))
    .sort((a, b) => a.date.getTime() - b.date.getTime())
}

async function update(checkOnly: boolean): Promise<void> {
  const out = (line = "") => process.stdout.write(`${line}\n`)
  if (!BUILD_TARGET) {
    const root = fileURLToPath(new URL("..", import.meta.url))
    out(`This copy of soccer runs from source, in ${root}. To update it:`)
    out(`  ${cyan(`cd "${root}" && git pull && npm install`)}`)
    out(dim(`Or install the standalone executable, which updates itself: https://github.com/${REPO}#install`))
    return
  }
  let release
  try {
    release = await latestRelease()
  } catch (error) {
    fail(`couldn't check for updates: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!isNewer(release.version, VERSION)) return void out(`soccer ${VERSION} is the latest version.`)
  if (checkOnly)
    return void out(`soccer ${bold(release.version)} is out (you have ${VERSION}). Run ${cyan("soccer update")} to install it.`)

  out(`Updating soccer ${VERSION} → ${bold(release.version)}…`)
  try {
    await installRelease(release, BUILD_TARGET, process.execPath)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === "EACCES" || code === "EPERM")
      fail(`no permission to replace ${process.execPath}. Run it as an administrator, e.g. ${cyan("sudo soccer update")}.`)
    fail(`update failed: ${error instanceof Error ? error.message : String(error)}`)
  }
  out(`${green("updated")} to ${release.version}`)
  if (release.notes) out(`\n${bold("What's new")}\n\n${release.notes.split("\n").slice(0, 40).join("\n")}`)
  if (release.url) out(`\n${dim(release.url)}`)
}

export async function main(argv: string[]): Promise<void> {
  const major = Number(process.versions.node.split(".")[0])
  if (major < 24) fail(`Node.js 24 or later is needed (this is ${process.versions.node}).`)
  // A reader that stops early, like `soccer --list | head`, isn't an error.
  process.stdout.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") process.exit(0)
    throw error
  })

  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowNegative: true,
      options: {
        league: { type: "string", short: "l", multiple: true },
        date: { type: "string", short: "d" },
        live: { type: "boolean" },
        team: { type: "string", short: "t" },
        match: { type: "string", short: "m" },
        tab: { type: "string" },
        standings: { type: "boolean", short: "s" },
        list: { type: "boolean" },
        json: { type: "boolean" },
        export: { type: "string", short: "e" },
        out: { type: "string", short: "o" },
        refresh: { type: "string", short: "r" },
        images: { type: "string" },
        // Declared so --no-images parses: allowNegative alone only covers boolean options.
        "no-images": { type: "boolean" },
        colors: { type: "string" },
        "high-contrast": { type: "boolean" },
        minimal: { type: "boolean" },
        emoji: { type: "boolean", default: true },
        fav: { type: "string", multiple: true },
        animations: { type: "boolean", default: true },
        mouse: { type: "boolean", default: true },
        bell: { type: "boolean" },
        demo: { type: "boolean" },
        leagues: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
        check: { type: "boolean" },
      },
      allowPositionals: true,
    })
  } catch (error) {
    fail(error instanceof Error ? error.message.replace(/\. To specify.*$/s, "") : String(error))
  }
  const v = parsed.values
  removeLeftovers()
  if (v.help) return void process.stdout.write(HELP)
  if (v.version) return void process.stdout.write(`${VERSION}\n`)
  const [command, ...extra] = parsed.positionals
  if (command === "update" && !extra.length) return update(Boolean(v.check))
  if (command !== undefined) fail(`unknown command "${parsed.positionals.join(" ")}". The only command is update.`)
  if (v.check) fail("--check goes with the update command: soccer update --check")
  if (v.leagues) return listLeagues()

  const date = v.date ? parseDate(v.date) : parseDate("today")
  if (!date) fail(`can't read the date "${v.date}". Use today, yesterday, tomorrow, +2, -1 or 2026-12-06.`)
  const refresh = v.refresh === undefined ? 15 : Number(v.refresh)
  if (!Number.isFinite(refresh) || refresh < 5) fail("--refresh takes a number of seconds, 5 or more.")
  const tab = (v.tab ?? "overview").toLowerCase()
  if (!TABS.some((t) => t.value === tab)) fail(`unknown tab "${v.tab}". Pick one of: ${TABS.map((t) => t.value).join(", ")}.`)

  const imagesFlag = v.images as string | boolean | undefined
  const images = (imagesFlag === false || v["no-images"] ? "off" : String(imagesFlag ?? "auto").toLowerCase()) as ImageMode
  if (!["auto", "kitty", "hd", "blocks", "off"].includes(images))
    fail(`unknown --images mode "${imagesFlag}". Pick auto, kitty, hd, blocks or off.`)
  const colors = v.colors?.toLowerCase().replace(/^24-?bit$/, "truecolor") ?? null
  if (colors && !["truecolor", "256", "16"].includes(colors)) fail(`unknown --colors depth "${v.colors}". Pick truecolor, 256 or 16.`)
  const exportName = v.export?.toLowerCase()
  const format = exportName === "excel" || exportName === "xls" ? "xlsx" : exportName
  if (format && !["xlsx", "csv", "both"].includes(format)) fail(`unknown --export format "${v.export}". Pick xlsx, csv or both.`)

  const provider: Provider = v.demo ? demo : espn
  const leagues = parseLeagues(v.league ?? [])
  const favourites = [
    ...new Set([
      ...loadConfig().favourites,
      ...(v.fav ?? [])
        .flatMap((f) => f.split(","))
        .map((f) => f.trim().toLowerCase())
        .filter(Boolean),
    ]),
  ]

  if (format) {
    let data: Export
    try {
      if (v.match) data = detailExport(await provider.detail(leagues[0] ?? "eng.1", v.match))
      else if (v.standings) data = standingsExport(await provider.standings(leagues[0] ?? "eng.1"), leagues[0] ?? "eng.1")
      else data = matchesExport(await filteredScores(provider, leagues, date!, Boolean(v.live), v.team ?? ""), date!)
    } catch (error) {
      fail(`couldn't reach the scores service: ${error instanceof Error ? error.message : String(error)}`)
    }
    try {
      const paths = await saveExport(data, format as ExportFormat, v.out ?? process.cwd())
      for (const path of paths) process.stdout.write(`${green("saved")} ${tidyPath(path)}\n`)
    } catch (error) {
      fail(`couldn't save: ${error instanceof Error ? error.message : String(error)}`)
    }
    return
  }

  if (v.list || v.json) {
    try {
      if (v.match) {
        const detail = await provider.detail(leagues[0] ?? "eng.1", v.match)
        if (v.json) process.stdout.write(`${JSON.stringify(detail, null, 2)}\n`)
        else printDetail(detail)
      } else if (v.standings) {
        const rows = await provider.standings(leagues[0] ?? "eng.1")
        if (v.json) process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`)
        else {
          process.stdout.write(`\n${bold(leagueOf(leagues[0] ?? "eng.1").name)}\n\n`)
          for (const r of rows)
            process.stdout.write(
              `  ${String(r.rank).padStart(2)}  ${r.team.padEnd(26)} ${String(r.played).padStart(3)} ${r.goalDiff.padStart(4)}  ${bold(String(r.points).padStart(3))}\n`,
            )
          process.stdout.write("\n")
        }
      } else {
        const matches = await filteredScores(provider, leagues, date!, Boolean(v.live), v.team ?? "")
        if (v.json) process.stdout.write(`${JSON.stringify(matches, null, 2)}\n`)
        else printScores(matches, leagues, date!)
      }
    } catch (error) {
      fail(`couldn't reach the scores service: ${error instanceof Error ? error.message : String(error)}`)
    }
    return
  }

  if (!process.stdout.isTTY || !process.stdin.isTTY) {
    fail("the interactive view needs a terminal. Use --list or --json to print instead.")
  }

  const options: Options = {
    provider,
    leagues,
    date: date!,
    liveOnly: Boolean(v.live),
    team: v.team ?? "",
    matchId: v.match ?? null,
    tab: tab as Tab,
    refresh: v.demo ? Math.min(refresh, 5) : refresh,
    images,
    colors: colors as Options["colors"],
    highContrast: Boolean(v["high-contrast"]),
    emoji: v.emoji !== false,
    favourites,
    out: v.out ?? null,
    animations: v.animations !== false,
    mouse: v.mouse !== false,
    standings: v.standings ? (leagues[0] ?? "eng.1") : null,
    bell: Boolean(v.bell),
    demo: Boolean(v.demo),
    minimal: Boolean(v.minimal),
  }
  const { startApp } = await import("./app.ts")
  const code = await startApp(options)
  process.exit(code === 130 ? 0 : code)
}
