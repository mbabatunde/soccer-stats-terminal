// The command line as a user runs it: flags, errors, and one-shot exports against the demo data.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import pkg from "../package.json" with { type: "json" }

const main = fileURLToPath(new URL("../src/main.ts", import.meta.url))

function soccer(...args: string[]): { code: number | null; out: string; err: string } {
  const run = spawnSync(process.execPath, [main, ...args], {
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", SOCCER_CONFIG: join(tmpdir(), "soccer-cli-test-none.json") },
    timeout: 20_000,
  })
  return { code: run.status, out: run.stdout, err: run.stderr }
}

test("--version prints the package version", () => {
  const run = soccer("--version")
  assert.equal(run.code, 0)
  assert.equal(run.out.trim(), pkg.version)
})

test("--help documents the new flags", () => {
  const { out } = soccer("--help")
  for (const flag of ["--export", "--out", "--images", "--colors", "--high-contrast", "--no-emoji", "--fav", "Ctrl+K"]) {
    assert.ok(out.includes(flag), `help is missing ${flag}`)
  }
})

test("bad flag values fail with exit code 2 and a reason", () => {
  for (const [args, reason] of [
    [["--export", "pdf"], /unknown --export format "pdf"/],
    [["--images", "huge"], /unknown --images mode "huge"/],
    [["--colors", "8"], /unknown --colors depth "8"/],
    [["--refresh", "1"], /--refresh takes a number of seconds/],
    [["--date", "someday"], /can't read the date/],
    [["--league", "nowhere"], /unknown competition "nowhere"/],
    [["--frobnicate"], /Unknown option/],
  ] as const) {
    const run = soccer("--demo", ...args)
    assert.equal(run.code, 2, `${args.join(" ")} exited ${run.code}`)
    assert.match(run.err, reason)
  }
})

test("display flags are accepted alongside --list", () => {
  const run = soccer(
    "--demo",
    "--list",
    "--no-images",
    "--no-emoji",
    "--high-contrast",
    "--images",
    "hd",
    "--colors",
    "256",
    "--fav",
    "arsenal",
  )
  assert.equal(run.code, 0, run.err)
  assert.match(run.out, /Arsenal/)
})

test("--export saves the scoreboard as Excel and CSV and prints the paths", () => {
  const dir = mkdtempSync(join(tmpdir(), "soccer-cli-"))
  const run = soccer("--demo", "--export", "both", "--out", dir)
  assert.equal(run.code, 0, run.err)
  const saved = run.out.trim().split("\n")
  assert.equal(saved.length, 2)
  assert.ok(saved.every((line) => line.startsWith("saved ")))
  const files = readdirSync(dir).sort()
  assert.ok(files.some((f) => /^matches-\d{4}-\d{2}-\d{2}\.xlsx$/.test(f)))
  const csv = readFileSync(
    join(
      dir,
      files.find((f) => f.endsWith(".csv"))!,
    ),
    "utf8",
  )
  assert.match(csv, /^﻿Date,Kick-off,Competition,Status,Home,Home goals,Away goals,Away,/)
  assert.match(csv, /Real Madrid,2,2,Barcelona/)
})

test("--export takes excel as a name, and --out can name the file", () => {
  const dir = mkdtempSync(join(tmpdir(), "soccer-cli-"))
  const run = soccer("--demo", "-e", "excel", "-o", join(dir, "today.xlsx"), "--live")
  assert.equal(run.code, 0, run.err)
  assert.deepEqual(readdirSync(dir), ["today.xlsx"])
  assert.equal(readFileSync(join(dir, "today.xlsx")).subarray(0, 4).toString("hex"), "504b0304")
})

test("a match exports as CSV into a folder of tables", () => {
  const dir = mkdtempSync(join(tmpdir(), "soccer-cli-"))
  const run = soccer("--demo", "-m", "demo-live", "-e", "csv", "-o", dir)
  assert.equal(run.code, 0, run.err)
  const [folder] = readdirSync(dir)
  assert.match(folder!, /^arsenal-vs-manchester-city-.*-csv$/)
  const files = readdirSync(join(dir, folder!))
  assert.equal(files[0], "01-summary.csv")
  assert.ok(files.includes("02-stats.csv"))
  assert.match(readFileSync(join(dir, folder!, "01-summary.csv"), "utf8"), /Home,Arsenal/)
})

test("--json still prints machine-readable matches", () => {
  const run = soccer("--demo", "--json", "-l", "laliga")
  assert.equal(run.code, 0, run.err)
  const matches = JSON.parse(run.out)
  assert.equal(matches[0].home.team.name, "Real Madrid")
})
