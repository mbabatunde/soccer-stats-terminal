// The spreadsheet and CSV writers, file naming, followed-teams config and palette search: no UI.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { inflateRawSync } from "node:zlib"
import { configPath, loadConfig, saveConfig } from "../src/config.ts"
import { demo, resetDemo } from "../src/demo.ts"
import { detailExport, matchesExport, saveExport, slug, standingsExport, toCsv } from "../src/export.ts"
import type { StandingRow } from "../src/types.ts"
import { type Entry, filterEntries } from "../src/views/palette.ts"
import { type Sheet, columnName, crc32, workbook } from "../src/xlsx.ts"

const scratch = () => mkdtempSync(join(tmpdir(), "soccer-export-"))

/** Reads a zip's entries through its central directory, checking each one's CRC. */
function unzip(data: Buffer): Map<string, string> {
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  assert.ok(end >= 0, "no end of central directory")
  const count = data.readUInt16LE(end + 10)
  let at = data.readUInt32LE(end + 16)
  const files = new Map<string, string>()
  for (let i = 0; i < count; i++) {
    assert.equal(data.readUInt32LE(at), 0x02014b50, "bad central directory entry")
    const method = data.readUInt16LE(at + 10)
    const crc = data.readUInt32LE(at + 16)
    const size = data.readUInt32LE(at + 20)
    const nameLength = data.readUInt16LE(at + 28)
    const skip = nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
    const local = data.readUInt32LE(at + 42)
    const name = data.toString("utf8", at + 46, at + 46 + nameLength)
    assert.equal(data.readUInt32LE(local), 0x04034b50, `bad local header for ${name}`)
    const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28)
    const raw = data.subarray(start, start + size)
    const content = method === 8 ? inflateRawSync(raw) : raw
    assert.equal(crc32(content), crc, `CRC mismatch in ${name}`)
    files.set(name, content.toString("utf8"))
    at += 46 + skip
  }
  return files
}

const sample: Sheet = {
  name: "Goals & <cards>",
  columns: [{ label: "Player" }, { label: "Goals" }, { label: "xG" }, { label: "Note", wrap: true }],
  rows: [
    ["Saka", 2, 1.35, "Brace & assist"],
    ["Ødegaard", 0, null, ""],
  ],
}

test("column names run A to Z, then AA", () => {
  assert.deepEqual([0, 1, 25, 26, 27, 51, 52, 701, 702].map(columnName), ["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"])
})

test("crc32 matches the standard check value", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926)
  assert.equal(crc32(Buffer.alloc(0)), 0)
})

test("a workbook is a valid zip with every OOXML part", () => {
  const files = unzip(workbook([sample], "Test"))
  for (const part of [
    "[Content_Types].xml",
    "_rels/.rels",
    "docProps/core.xml",
    "docProps/app.xml",
    "xl/workbook.xml",
    "xl/_rels/workbook.xml.rels",
    "xl/styles.xml",
    "xl/worksheets/sheet1.xml",
  ]) {
    assert.ok(files.has(part), `missing ${part}`)
  }
  assert.match(files.get("[Content_Types].xml")!, /\/xl\/worksheets\/sheet1\.xml/)
  assert.match(files.get("docProps/core.xml")!, /<dc:title>Test<\/dc:title>/)
})

test("cells keep their types, text is escaped, and empty cells are left out", () => {
  const sheet = unzip(workbook([sample], "Test")).get("xl/worksheets/sheet1.xml")!
  assert.match(sheet, /<c r="A1" t="inlineStr" s="1"><is><t>Player<\/t><\/is><\/c>/)
  assert.match(sheet, /<c r="B2" s="3"><v>2<\/v><\/c>/)
  assert.match(sheet, /<c r="C2" s="4"><v>1.35<\/v><\/c>/)
  assert.match(sheet, /<c r="D2" t="inlineStr" s="2"><is><t>Brace &amp; assist<\/t><\/is><\/c>/)
  assert.match(sheet, /<t>Ødegaard<\/t>/)
  assert.doesNotMatch(sheet, /r="C3"/)
  assert.doesNotMatch(sheet, /r="D3"/)
})

test("sheets freeze the header and filter the table", () => {
  const files = unzip(workbook([sample], "Test"))
  const sheet = files.get("xl/worksheets/sheet1.xml")!
  assert.match(sheet, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/)
  assert.match(sheet, /<dimension ref="A1:D3"\/>/)
  assert.match(sheet, /<autoFilter ref="A1:D3"\/>/)
  assert.match(
    files.get("xl/workbook.xml")!,
    /_xlnm\._FilterDatabase" localSheetId="0" hidden="1">'Goals &amp; &lt;cards&gt;'!\$A\$1:\$D\$3/,
  )
})

test("sheet names follow Excel's rules: no []:*?/\\, 31 characters, unique", () => {
  const long = "A very long sheet name that goes past the limit"
  const sheets: Sheet[] = ["Stats: 1/2 [home]", long, long, "stats: 1/2 [home]"].map((name) => ({
    name,
    columns: [{ label: "x" }],
    rows: [],
  }))
  const xml = unzip(workbook(sheets, "Names")).get("xl/workbook.xml")!
  const names = [...xml.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]!)
  assert.equal(names.length, 4)
  assert.equal(names[0], "Stats  1 2  home")
  assert.ok(names.every((n) => n.length <= 31 && !/[[\]:*?/\\]/.test(n)))
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 4)
  assert.equal(names[2], `${long.slice(0, 28)} 2`)
})

test("an empty sheet has a header but no filter", () => {
  const files = unzip(workbook([{ name: "Empty", columns: [{ label: "A" }], rows: [] }], "Empty"))
  assert.doesNotMatch(files.get("xl/worksheets/sheet1.xml")!, /autoFilter/)
  assert.doesNotMatch(files.get("xl/workbook.xml")!, /_FilterDatabase/)
})

test("CSV is UTF-8 with a BOM, a header row, CRLF lines and safe quoting", () => {
  const csv = toCsv(sample)
  assert.ok(csv.startsWith("﻿Player,Goals,xG,Note\r\n"))
  assert.ok(csv.endsWith("\r\n"))
  const lines = csv.slice(1).trimEnd().split("\r\n")
  assert.deepEqual(lines, ["Player,Goals,xG,Note", "Saka,2,1.35,Brace & assist", "Ødegaard,0,,"])
  const tricky = toCsv({ name: "t", columns: [{ label: "a" }], rows: [["+44 20"], ["@home"], [" padded "], [-3]] })
  assert.deepEqual(tricky.slice(1).trimEnd().split("\r\n"), ["a", "'+44 20", "'@home", '" padded "', "-3"])
})

test("slugs are plain ASCII for file names", () => {
  assert.equal(slug("Atlético Madrid"), "atletico-madrid")
  assert.equal(slug("  Brighton & Hove Albion "), "brighton-hove-albion")
  assert.equal(slug("1. FC Köln"), "1-fc-koln")
})

test("the scoreboard export has a row per match and numeric scores", async () => {
  resetDemo()
  const date = new Date()
  const matches = await demo.scoreboard(["eng.1", "esp.1"], date)
  const data = matchesExport(matches, date)
  const [sheet] = data.sheets
  assert.equal(data.sheets.length, 1)
  assert.equal(sheet!.columns.length, 15)
  assert.equal(sheet!.rows.length, matches.length)
  const final = sheet!.rows.find((r) => r[4] === "Real Madrid")!
  assert.deepEqual([final[5], final[6], final[7]], [2, 2, "Barcelona"])
  const upcoming = sheet!.rows.find((r) => r[3] === "Scheduled")!
  assert.equal(upcoming[5], null)
  assert.ok(sheet!.rows.every((r) => r.length === sheet!.columns.length))
})

test("a match export has a sheet per table, in a stable order", async () => {
  resetDemo(Date.now() - 4 * 60_000)
  const detail = await demo.detail("eng.1", "demo-live")
  const data = detailExport(detail)
  const names = data.sheets.map((s) => s.name)
  assert.deepEqual(
    names,
    ["Summary", "Stats", "Events", "Lineups", "Shots", "Commentary", "League table"].filter((n) => names.includes(n)),
  )
  for (const required of ["Summary", "Stats", "Lineups"]) assert.ok(names.includes(required), `missing ${required}`)
  assert.equal(data.name, `arsenal-vs-manchester-city-${data.name.slice(-10)}`)
  const lineups = data.sheets.find((s) => s.name === "Lineups")!
  assert.ok(lineups.rows.every((r) => r[0] === "Arsenal" || r[0] === "Manchester City"))
  assert.ok(lineups.rows.some((r) => r[1] === "Starter"))
  const stats = data.sheets.find((s) => s.name === "Stats")!
  assert.ok(stats.rows.every((r) => typeof r[1] === "number" && typeof r[2] === "number"))
  const summary = new Map(data.sheets[0]!.rows.map((r) => [r[0], r[1]]))
  assert.equal(summary.get("Home"), "Arsenal")
  assert.equal(summary.get("Away"), "Manchester City")
})

test("standings keep goal difference as a signed number", () => {
  const row = (rank: number, team: string, goalDiff: string): StandingRow =>
    ({ rank, team, played: 14, won: 9, drawn: 3, lost: 2, goalsFor: 20, goalsAgainst: 10, goalDiff, points: 30, note: "" }) as StandingRow
  const data = standingsExport([row(1, "Arsenal", "+10"), row(20, "Wolves", "-15"), row(10, "Fulham", "0")], "eng.1", new Date(2026, 11, 6))
  assert.equal(data.name, "premier-league-table-2026-12-06")
  assert.deepEqual(
    data.sheets[0]!.rows.map((r) => r[8]),
    [10, -15, 0],
  )
})

test("saves go to a folder, a named file, or a numbered copy, never over a file", async () => {
  const dir = scratch()
  const data = { name: "matches-2026-12-06", title: "Matches", sheets: [sample] }
  assert.deepEqual(await saveExport(data, "xlsx", dir), [join(dir, "matches-2026-12-06.xlsx")])
  assert.deepEqual(await saveExport(data, "xlsx", dir), [join(dir, "matches-2026-12-06 (2).xlsx")])
  assert.deepEqual(await saveExport(data, "csv", join(dir, "mine.csv")), [join(dir, "mine.csv")])
  const nested = join(dir, "new", "folder")
  const both = await saveExport(data, "both", nested)
  assert.deepEqual(both, [join(nested, "matches-2026-12-06.xlsx"), join(nested, "matches-2026-12-06.csv")])
  assert.equal(readFileSync(both[0]!).subarray(0, 2).toString(), "PK")
})

test("CSV of several tables makes a folder of numbered files", async () => {
  const dir = scratch()
  const second: Sheet = { name: "League table", columns: [{ label: "Pos" }], rows: [[1]] }
  const paths = await saveExport({ name: "a-vs-b", title: "A v B", sheets: [sample, second] }, "csv", dir)
  assert.deepEqual(readdirSync(join(dir, "a-vs-b-csv")), ["01-goals-cards.csv", "02-league-table.csv"])
  assert.equal(paths.length, 2)
  assert.equal(readFileSync(paths[1]!, "utf8"), "﻿Pos\r\n1\r\n")
})

test("exporting nothing is an error, not an empty file", async () => {
  const dir = scratch()
  await assert.rejects(saveExport({ name: "x", title: "x", sheets: [] }, "xlsx", dir), /nothing to export/)
  assert.equal(existsSync(join(dir, "x.xlsx")), false)
})

test("followed teams round-trip through the config file", async () => {
  const dir = scratch()
  process.env.SOCCER_CONFIG = join(dir, "sub", "config.json")
  assert.equal(configPath(), process.env.SOCCER_CONFIG)
  assert.deepEqual(loadConfig(), { favourites: [] })
  await saveConfig({ favourites: ["arsenal", "barcelona"] })
  assert.deepEqual(loadConfig(), { favourites: ["arsenal", "barcelona"] })
  writeFileSync(process.env.SOCCER_CONFIG, '{"favourites": ["Chelsea", 3, null]}')
  assert.deepEqual(loadConfig(), { favourites: ["chelsea"] })
  writeFileSync(process.env.SOCCER_CONFIG, "not json")
  assert.deepEqual(loadConfig(), { favourites: [] })
  delete process.env.SOCCER_CONFIG
})

test("palette search matches every word and ranks places above following", () => {
  const entry = (group: string, label: string): Entry => ({ group, label, hint: "", run: () => {} })
  const all = [
    entry("Go to", "Today's scores"),
    entry("Competition", "🏴 Premier League"),
    entry("Table", "Premier League table"),
    entry("Match", "Real Madrid v Barcelona"),
    entry("Follow", "★ Barcelona"),
    entry("Export", "Save as CSV"),
  ]
  assert.deepEqual(
    filterEntries(all, "").map((e) => e.group),
    ["Go to", "Competition", "Match", "Export"],
  )
  assert.deepEqual(
    filterEntries(all, "barc").map((e) => e.group),
    ["Match", "Follow"],
  )
  assert.deepEqual(
    filterEntries(all, "premier").map((e) => e.label),
    ["🏴 Premier League", "Premier League table"],
  )
  assert.deepEqual(
    filterEntries(all, "PREMIER table").map((e) => e.group),
    ["Table"],
  )
  assert.deepEqual(
    filterEntries(all, "follow barc").map((e) => e.group),
    ["Follow"],
  )
  assert.deepEqual(filterEntries(all, "zzz"), [])
})
