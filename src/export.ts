// Game data as tables, saved as an Excel workbook or as CSV files.
import { existsSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, extname, join, resolve } from "node:path"
import { leagueOf } from "./leagues.ts"
import type { Match, MatchDetail, MatchEvent, StandingRow } from "./types.ts"
import { type Cell, type Sheet, workbook } from "./xlsx.ts"

export type ExportFormat = "xlsx" | "csv" | "both"

export interface Export {
  /** A file-name stem: `chelsea-vs-liverpool-2026-12-05`. */
  name: string
  title: string
  sheets: Sheet[]
}

const KIND: Record<MatchEvent["kind"], string> = {
  goal: "Goal",
  "own-goal": "Own goal",
  "penalty-goal": "Penalty goal",
  "penalty-miss": "Penalty missed",
  yellow: "Yellow card",
  "second-yellow": "Second yellow",
  red: "Red card",
  sub: "Substitution",
  var: "VAR",
  period: "Period",
  other: "Other",
}

export function slug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function day(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function time(date: Date): string {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })
}

const score = (n: number | null): Cell => (n === null ? null : n)

/** A scoreboard: one row a match. */
export function matchesExport(matches: Match[], date: Date): Export {
  const rows = matches.map((m): Cell[] => {
    const goals = (side: "home" | "away") =>
      m.events
        .filter((e) => e.side === side && e.kind.includes("goal") && e.kind !== "penalty-miss")
        .map((e) => `${e.player} ${e.minute}`)
        .join(", ")
    const reds = m.events.filter((e) => e.kind === "red" || e.kind === "second-yellow").length
    return [
      day(m.date),
      time(m.date),
      leagueOf(m.league).name,
      m.state === "pre" ? "Scheduled" : m.state === "in" ? `Live ${m.status}` : m.status || "FT",
      m.home.team.name,
      score(m.home.score),
      score(m.away.score),
      m.away.team.name,
      goals("home"),
      goals("away"),
      reds || null,
      m.venue,
      m.city,
      m.attendance || null,
      m.id,
    ]
  })
  return {
    name: `matches-${day(date)}`,
    title: `Matches, ${day(date)}`,
    sheets: [
      {
        name: "Matches",
        columns: [
          { label: "Date" },
          { label: "Kick-off" },
          { label: "Competition" },
          { label: "Status" },
          { label: "Home" },
          { label: "Home goals" },
          { label: "Away goals" },
          { label: "Away" },
          { label: "Home scorers", width: 36 },
          { label: "Away scorers", width: 36 },
          { label: "Red cards" },
          { label: "Venue" },
          { label: "City" },
          { label: "Attendance" },
          { label: "Match ID" },
        ],
        rows,
      },
    ],
  }
}

function standingsSheet(rows: StandingRow[], name = "Table"): Sheet {
  return {
    name,
    columns: [
      { label: "Pos" },
      { label: "Team", width: 28 },
      { label: "Played" },
      { label: "Won" },
      { label: "Drawn" },
      { label: "Lost" },
      { label: "Goals for" },
      { label: "Goals against" },
      { label: "Goal difference" },
      { label: "Points" },
      { label: "Zone", width: 30 },
    ],
    rows: rows.map((r) => [
      r.rank,
      r.team,
      r.played,
      r.won,
      r.drawn,
      r.lost,
      r.goalsFor || r.goalsAgainst ? r.goalsFor : null,
      r.goalsFor || r.goalsAgainst ? r.goalsAgainst : null,
      Number.parseInt(r.goalDiff.replace("+", ""), 10) || 0,
      r.points,
      r.note,
    ]),
  }
}

/** A league table. */
export function standingsExport(rows: StandingRow[], league: string, date = new Date()): Export {
  const name = leagueOf(league).name
  return { name: `${slug(name)}-table-${day(date)}`, title: `${name} table`, sheets: [standingsSheet(rows)] }
}

/** Everything about one match: a sheet each for the summary, stats, events, lineups and more. */
export function detailExport(detail: MatchDetail): Export {
  const m = detail.match
  const home = m.home.team.name
  const away = m.away.team.name
  const teamOf = (side: MatchEvent["side"]) => (side === "home" ? home : side === "away" ? away : "")
  const sheets: Sheet[] = []

  const summary: [string, Cell][] = [
    ["Competition", leagueOf(m.league).name],
    ["Date", day(m.date)],
    ["Kick-off", time(m.date)],
    ["Status", m.state === "in" ? `Live ${m.status}` : m.statusDetail || m.status],
    ["Home", home],
    ["Away", away],
    ["Home goals", score(m.home.score)],
    ["Away goals", score(m.away.score)],
    ["Venue", [m.venue, m.city].filter(Boolean).join(", ")],
    ["Attendance", m.attendance || null],
    ["Referee", detail.referee],
    ["Home formation", detail.lineups.home?.formation ?? ""],
    ["Away formation", detail.lineups.away?.formation ?? ""],
    ["Home form", m.home.form],
    ["Away form", m.away.form],
    ["Match ID", m.id],
    ["Exported", new Date().toLocaleString()],
  ]
  sheets.push({
    name: "Summary",
    columns: [
      { label: "Field", width: 18 },
      { label: "Value", width: 40 },
    ],
    rows: summary.filter(([, v]) => v !== "" && v !== null),
  })

  if (detail.stats.length) {
    sheets.push({
      name: "Stats",
      columns: [{ label: "Stat", width: 22 }, { label: home }, { label: away }, { label: "Unit" }],
      rows: detail.stats.map((s) => [s.label, Math.round(s.home * 10) / 10, Math.round(s.away * 10) / 10, s.percent ? "%" : ""]),
    })
  }

  const events = detail.timeline.filter((e) => e.kind !== "period")
  if (events.length) {
    sheets.push({
      name: "Events",
      columns: [
        { label: "Minute" },
        { label: "Half" },
        { label: "Team" },
        { label: "Event" },
        { label: "Player", width: 24 },
        { label: "Assist / player off", width: 24 },
      ],
      rows: [...events]
        .sort((a, b) => a.period - b.period || a.clock - b.clock)
        .map((e) => [e.minute, e.period || null, teamOf(e.side), KIND[e.kind], e.player, e.secondary]),
    })
  }

  const lineupRows: Cell[][] = []
  for (const side of ["home", "away"] as const) {
    const lineup = detail.lineups[side]
    if (!lineup) continue
    for (const p of lineup.players) {
      lineupRows.push([
        side === "home" ? home : away,
        p.starter ? "Starter" : "Substitute",
        Number.parseInt(p.jersey, 10) || p.jersey,
        p.name,
        p.position,
        p.goals,
        p.assists,
        p.yellow,
        p.red,
        p.shots,
        p.shotsOnTarget,
        p.saves,
        p.subbedIn ? "Yes" : "",
        p.subbedOut ? "Yes" : "",
      ])
    }
  }
  if (lineupRows.length) {
    sheets.push({
      name: "Lineups",
      columns: [
        { label: "Team" },
        { label: "Role" },
        { label: "Number" },
        { label: "Player", width: 26 },
        { label: "Position" },
        { label: "Goals" },
        { label: "Assists" },
        { label: "Yellow cards" },
        { label: "Red cards" },
        { label: "Shots" },
        { label: "On target" },
        { label: "Saves" },
        { label: "Subbed on" },
        { label: "Subbed off" },
      ],
      rows: lineupRows,
    })
  }

  if (detail.shots.length) {
    const outcome = { goal: "Goal", on: "On target", off: "Off target", blocked: "Blocked" }
    sheets.push({
      name: "Shots",
      columns: [
        { label: "Minute" },
        { label: "Team" },
        { label: "Player", width: 24 },
        { label: "Outcome" },
        { label: "X (to goal, 0-100)" },
        { label: "Y (across, 0-100)" },
      ],
      rows: detail.shots.map((s) => [s.minute, teamOf(s.side), s.player, outcome[s.outcome], s.x, s.y]),
    })
  }

  if (detail.commentary.length) {
    sheets.push({
      name: "Commentary",
      columns: [{ label: "Minute" }, { label: "Type", width: 18 }, { label: "Commentary", width: 100, wrap: true }],
      rows: [...detail.commentary].reverse().map((c) => [c.minute, c.kind.replace(/-+/g, " "), c.text]),
    })
  }

  if (detail.standings.length) sheets.push(standingsSheet(detail.standings, "League table"))

  return { name: `${slug(home)}-vs-${slug(away)}-${day(m.date)}`, title: `${home} v ${away}`, sheets }
}

// ── CSV ─────────────────────────────────────────────────────────────────────────────────────

function csvCell(value: Cell): string {
  if (value === null || value === undefined) return ""
  const text = typeof value === "number" ? String(value) : value
  // Quote what would break the table, and what a spreadsheet would read as a formula.
  const guarded = /^[=+\-@\t\r]/.test(text) && typeof value !== "number" ? `'${text}` : text
  return /[",\r\n]/.test(guarded) || guarded !== guarded.trim() ? `"${guarded.replace(/"/g, '""')}"` : guarded
}

/** A sheet as CSV: a header row, one record a line, UTF-8 with a BOM so Excel reads accents right. */
export function toCsv(sheet: Sheet): string {
  const lines = [sheet.columns.map((c) => csvCell(c.label)), ...sheet.rows.map((row) => sheet.columns.map((_, i) => csvCell(row[i])))]
  return `﻿${lines.map((cells) => cells.join(",")).join("\r\n")}\r\n`
}

// ── Saving ──────────────────────────────────────────────────────────────────────────────────

/** Where saves go unless told otherwise: Downloads when there is one, else the current folder. */
export function defaultExportDir(): string {
  const downloads = join(homedir(), "Downloads")
  return existsSync(downloads) ? downloads : process.cwd()
}

async function freePath(path: string): Promise<string> {
  if (!existsSync(path)) return path
  const ext = extname(path)
  const stem = path.slice(0, path.length - ext.length)
  for (let n = 2; ; n++) {
    const next = `${stem} (${n})${ext}`
    if (!existsSync(next)) return next
  }
}

/**
 * Saves an export and returns the paths written. `target` is a folder, or a file path ending in
 * .xlsx or .csv to name the file. CSV of several tables makes a folder of one file a table.
 */
export async function saveExport(data: Export, format: ExportFormat, target = defaultExportDir()): Promise<string[]> {
  const out = resolve(target)
  const named = /\.(xlsx|csv)$/i.test(out)
  const dir = named ? dirname(out) : out
  const stem = named ? basename(out).replace(/\.(xlsx|csv)$/i, "") : data.name
  await mkdir(dir, { recursive: true })
  const written: string[] = []
  if (!data.sheets.length) throw new Error("nothing to export yet")
  if (format === "xlsx" || format === "both") {
    const path = await freePath(join(dir, `${stem}.xlsx`))
    await writeFile(path, workbook(data.sheets, data.title))
    written.push(path)
  }
  if (format === "csv" || format === "both") {
    if (data.sheets.length === 1) {
      const path = await freePath(join(dir, `${stem}.csv`))
      await writeFile(path, toCsv(data.sheets[0]!))
      written.push(path)
    } else {
      const folder = await freePath(join(dir, `${stem}-csv`))
      await mkdir(folder, { recursive: true })
      for (const [i, sheet] of data.sheets.entries()) {
        const path = join(folder, `${String(i + 1).padStart(2, "0")}-${slug(sheet.name)}.csv`)
        await writeFile(path, toCsv(sheet))
        written.push(path)
      }
    }
  }
  return written
}

/** A path as the user would type it: `~/Downloads/x.xlsx`. */
export function tidyPath(path: string): string {
  const home = homedir()
  return path.startsWith(home) ? `~${path.slice(home.length)}` : path
}
