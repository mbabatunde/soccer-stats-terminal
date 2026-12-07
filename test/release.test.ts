// Shipping and updating: the release script's changelog writing, and `soccer update`'s download and swap.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import pkg from "../package.json" with { type: "json" }
import { addRelease, bumpFor, nextVersion, notesFromCommits, parseCommit, summaryOf, unreleasedNotes } from "../scripts/release.ts"
import { type Release, availableUpdate, installRelease, isNewer } from "../src/update.ts"

const URL_ = "https://github.com/mbabatunde/soccer-stats-terminal"

test("commits pick the version bump", () => {
  const commits = (...subjects: string[]) => subjects.map((s) => parseCommit(s))
  assert.equal(bumpFor(commits("fix: a", "docs: b")), "patch")
  assert.equal(bumpFor(commits("fix: a", "feat(export): b")), "minor")
  assert.equal(bumpFor(commits("feat!: drop --old")), "major")
  assert.equal(bumpFor([parseCommit("refactor: x", "BREAKING CHANGE: config moved")]), "major")
  assert.equal(nextVersion("1.1.0", "patch"), "1.1.1")
  assert.equal(nextVersion("1.1.3", "minor"), "1.2.0")
  assert.equal(nextVersion("1.1.3", "major"), "2.0.0")
  assert.equal(nextVersion("1.1.3", "1.5.0"), "1.5.0")
  assert.throws(() => nextVersion("1.1.3", "huge"))
})

test("release notes come from user-facing commits only", () => {
  const notes = notesFromCommits(
    [
      "feat(scores): show xG",
      "fix: crash on empty lineups",
      "docs: tweak README",
      "test: more",
      "perf: faster crests",
      "build!: need Node 26",
    ].map((s) => parseCommit(s)),
  )
  assert.equal(
    notes,
    "### Added\n\n- Show xG\n\n### Changed\n\n- Faster crests\n- **Breaking:** Need Node 26\n\n### Fixed\n\n- Crash on empty lineups",
  )
  assert.equal(notesFromCommits([parseCommit("docs: only docs"), parseCommit("chore: deps")]), "")
})

test("a release moves the Unreleased notes into a dated section with compare links", () => {
  const before = [
    "# Changelog",
    "",
    "## [Unreleased]",
    "",
    "### Fixed",
    "",
    "- Something",
    "",
    "## [1.1.0] - 2026-12-06",
    "",
    "Old.",
    "",
    `[Unreleased]: ${URL_}/compare/v1.1.0...HEAD`,
    `[1.1.0]: ${URL_}/compare/v1.0.0...v1.1.0`,
    "",
  ].join("\n")
  assert.equal(unreleasedNotes(before), "### Fixed\n\n- Something")
  const after = addRelease(before, "1.1.1", "2026-12-20", unreleasedNotes(before), "v1.1.0")
  assert.equal(
    after,
    [
      "# Changelog",
      "",
      "## [Unreleased]",
      "",
      "## [1.1.1] - 2026-12-20",
      "",
      "### Fixed",
      "",
      "- Something",
      "",
      "## [1.1.0] - 2026-12-06",
      "",
      "Old.",
      "",
      `[Unreleased]: ${URL_}/compare/v1.1.1...HEAD`,
      `[1.1.1]: ${URL_}/compare/v1.1.0...v1.1.1`,
      `[1.1.0]: ${URL_}/compare/v1.0.0...v1.1.0`,
      "",
    ].join("\n"),
  )
  assert.equal(unreleasedNotes(after), "")
})

test("the project's CHANGELOG has an Unreleased section the release script can fill", () => {
  const changelog = readFileSync(fileURLToPath(new URL("../CHANGELOG.md", import.meta.url)), "utf8")
  const next = addRelease(changelog, "9.9.9", "2030-01-01", "### Fixed\n\n- X", `v${pkg.version}`)
  assert.match(next, /## \[Unreleased\]\n\n## \[9\.9\.9\] - 2030-01-01\n\n### Fixed\n\n- X\n\n## \[/)
  assert.match(next, new RegExp(`\\[9\\.9\\.9\\]: ${URL_}/compare/v${pkg.version.replace(/\./g, "\\.")}\\.\\.\\.v9\\.9\\.9`))
})

test("the tag summary prefers the given one, then the intro, then the first addition", () => {
  assert.equal(summaryOf("Intro line.\n\n### Added\n\n- A", "Given"), "Given")
  assert.equal(summaryOf("Intro line.\n\n### Added\n\n- A", undefined), "Intro line.")
  assert.equal(summaryOf("### Added\n\n- **Shot maps** for every match.\n- B", undefined), "Shot maps for every match")
  assert.equal(summaryOf("### Fixed\n\n- A", undefined), "fixes and improvements")
})

test("versions compare by number", () => {
  assert.ok(isNewer("1.10.0", "1.9.9"))
  assert.ok(isNewer("v2.0.0", "1.99.0"))
  assert.ok(!isNewer("1.1.0", "1.1.0"))
  assert.ok(!isNewer("1.0.9", "1.1.0"))
})

/** A fake GitHub serving one release, with `binary` as linux-x64's build. */
function github(binary: Buffer, sum = createHash("sha256").update(binary).digest("hex")) {
  const release: Release = {
    version: "9.0.0",
    tag: "v9.0.0",
    notes: "",
    url: "",
    assets: new Map([
      ["soccer-linux-x64", "https://example.test/soccer-linux-x64"],
      ["SHA256SUMS", "https://example.test/SHA256SUMS"],
    ]),
  }
  const calls: string[] = []
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input)
    calls.push(url)
    if (url.endsWith("/releases/latest")) return Response.json({ tag_name: "v9.0.0", assets: [] })
    if (url.endsWith("/soccer-linux-x64")) return new Response(new Uint8Array(binary))
    if (url.endsWith("/SHA256SUMS")) return new Response(`${sum}  soccer-linux-x64\n${"0".repeat(64)}  soccer-darwin-arm64\n`)
    return new Response("", { status: 404 })
  }) as typeof fetch
  return { release, fetcher, calls }
}

test("an update replaces the executable once its checksum matches", async () => {
  const dir = mkdtempSync(join(tmpdir(), "soccer-update-"))
  const exe = join(dir, "soccer")
  writeFileSync(exe, "old")
  const { release, fetcher } = github(Buffer.from("new build"))
  await installRelease(release, "linux-x64", exe, fetcher)
  assert.equal(readFileSync(exe, "utf8"), "new build")
  assert.deepEqual(readdirSync(dir), ["soccer"])
})

test("a damaged download leaves the old executable alone", async () => {
  const dir = mkdtempSync(join(tmpdir(), "soccer-update-"))
  const exe = join(dir, "soccer")
  writeFileSync(exe, "old")
  const { release, fetcher } = github(Buffer.from("tampered"), "f".repeat(64))
  await assert.rejects(installRelease(release, "linux-x64", exe, fetcher), /checksum mismatch/)
  assert.equal(readFileSync(exe, "utf8"), "old")
  assert.deepEqual(readdirSync(dir), ["soccer"])
  await assert.rejects(installRelease(release, "darwin-x64", exe, fetcher), /has no soccer-darwin-x64/)
})

test("the app asks GitHub about updates at most once a day", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "soccer-update-")), "nested", "update-check.json")
  const { fetcher, calls } = github(Buffer.from(""))
  const now = Date.now()
  assert.equal(await availableUpdate({ target: "linux-x64", now, fetcher, path }), "9.0.0")
  assert.equal(await availableUpdate({ target: "linux-x64", now: now + 60_000, fetcher, path }), "9.0.0")
  assert.equal(calls.length, 1)
  await availableUpdate({ target: "linux-x64", now: now + 25 * 3600_000, fetcher, path })
  assert.equal(calls.length, 2)
  assert.equal(await availableUpdate({ target: null, now, fetcher, path }), null, "a source checkout never asks")
})

test("soccer update from source explains how to update with git", () => {
  const main = fileURLToPath(new URL("../src/main.ts", import.meta.url))
  const run = spawnSync(process.execPath, [main, "update"], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } })
  assert.equal(run.status, 0)
  assert.match(run.stdout, /runs from source/)
  assert.match(run.stdout, /git pull && npm install/)
  const bad = spawnSync(process.execPath, [main, "upgrade"], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } })
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /unknown command "upgrade"/)
})
