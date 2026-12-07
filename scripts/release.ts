// Cuts a release in one go: `npm run release -- [patch|minor|major|X.Y.Z] [--summary "..."] [--dry-run] [--yes]`.
// It runs the checks, writes the CHANGELOG section, bumps the version, commits, tags and pushes.
// The tag starts .github/workflows/release.yml, which builds the executables and publishes the release
// with this CHANGELOG section as its notes.
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { createInterface } from "node:readline/promises"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

const REPO_URL = "https://github.com/mbabatunde/soccer-stats-terminal"
const OWNER = "mbabatunde"

export type Bump = "major" | "minor" | "patch"

export interface Commit {
  type: string
  breaking: boolean
  subject: string
}

/** Reads a conventional commit ("feat(scope)!: subject"); anything else counts as a chore. */
export function parseCommit(subject: string, body = ""): Commit {
  const m = subject.match(/^(\w+)(?:\([^)]*\))?(!)?:\s*(.+)$/)
  const breaking = Boolean(m?.[2]) || /^BREAKING[ -]CHANGE:/m.test(body)
  return m ? { type: m[1]!.toLowerCase(), breaking, subject: m[3]!.trim() } : { type: "chore", breaking, subject: subject.trim() }
}

export function bumpFor(commits: Commit[]): Bump {
  if (commits.some((c) => c.breaking)) return "major"
  return commits.some((c) => c.type === "feat") ? "minor" : "patch"
}

export function nextVersion(current: string, how: string): string {
  if (/^\d+\.\d+\.\d+$/.test(how)) return how
  const [major = 0, minor = 0, patch = 0] = current.split(".").map(Number)
  if (how === "major") return `${major + 1}.0.0`
  if (how === "minor") return `${major}.${minor + 1}.0`
  if (how === "patch") return `${major}.${minor}.${patch + 1}`
  throw new Error(`can't bump by "${how}": use patch, minor, major or a version like 1.4.0`)
}

// Only changes a user would notice go in the changelog; docs, tests and tooling stay in git history.
const SECTIONS: [heading: string, types: string[]][] = [
  ["Added", ["feat"]],
  ["Changed", ["perf", "refactor", "revert"]],
  ["Fixed", ["fix"]],
]

/** Keep a Changelog sections built from commit subjects. Empty when nothing user-facing changed. */
export function notesFromCommits(commits: Commit[]): string {
  const sentence = (c: Commit) => `- ${c.breaking ? "**Breaking:** " : ""}${c.subject[0]!.toUpperCase()}${c.subject.slice(1)}`
  // A breaking change always shows, under Changed when its type has no section of its own.
  const sectionOf = (c: Commit) => SECTIONS.find(([, types]) => types.includes(c.type))?.[0] ?? (c.breaking ? "Changed" : null)
  return SECTIONS.map(([heading]) => {
    const items = commits.filter((c) => sectionOf(c) === heading)
    return items.length ? `### ${heading}\n\n${items.map(sentence).join("\n")}` : ""
  })
    .filter(Boolean)
    .join("\n\n")
}

const UNRELEASED = /^## \[Unreleased\][^\n]*\n/m

/** What's been written by hand under "## [Unreleased]", if anything. */
export function unreleasedNotes(changelog: string): string {
  const m = UNRELEASED.exec(changelog)
  if (!m) return ""
  const rest = changelog.slice(m.index + m[0].length)
  const end = rest.search(/^## \[|^\[[^\]]+\]: /m)
  return (end < 0 ? rest : rest.slice(0, end)).trim()
}

/** The changelog with `notes` moved into a new version section, an empty Unreleased above it, and its links. */
export function addRelease(changelog: string, version: string, date: string, notes: string, previousTag: string | null): string {
  const section = `## [Unreleased]\n\n## [${version}] - ${date}\n\n${notes.trim()}\n\n`
  let text: string
  const m = UNRELEASED.exec(changelog)
  if (m) {
    const rest = changelog.slice(m.index + m[0].length)
    const end = rest.search(/^## \[|^\[[^\]]+\]: /m)
    text = changelog.slice(0, m.index) + section + (end < 0 ? "" : rest.slice(end))
  } else {
    const first = changelog.search(/^## \[/m)
    text = first < 0 ? `${changelog.trimEnd()}\n\n${section}` : changelog.slice(0, first) + section + changelog.slice(first)
  }

  const versionLink = `[${version}]: ${previousTag ? `${REPO_URL}/compare/${previousTag}...v${version}` : `${REPO_URL}/releases/tag/v${version}`}`
  const unreleasedLink = `[Unreleased]: ${REPO_URL}/compare/v${version}...HEAD`
  text = text.replace(/^\[Unreleased\]: .*\n?/m, "")
  const firstLink = text.search(/^\[[^\]]+\]: /m)
  const links = `${unreleasedLink}\n${versionLink}\n`
  return firstLink < 0 ? `${text.trimEnd()}\n\n${links}` : text.slice(0, firstLink) + links + text.slice(firstLink)
}

/** One line for the tag: the summary, the intro paragraph of the notes, or the added features. */
export function summaryOf(notes: string, summary: string | undefined): string {
  if (summary) return summary
  const intro = notes.split(/\n\s*\n/)[0]?.trim() ?? ""
  if (intro && !intro.startsWith("#") && !intro.startsWith("-")) return intro.split("\n")[0]!
  const added = notes.match(/### Added\n\n((?:- .*\n?)+)/)?.[1]
  const first = added?.split("\n")[0]?.replace(/^- /, "").replace(/\*\*/g, "")
  return first ? first.replace(/\.$/, "") : "fixes and improvements"
}

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim()
const run = (command: string, ...args: string[]) => execFileSync(command, args, { stdio: "inherit" })

function commitsSince(tag: string | null): Commit[] {
  const log = git("log", "--no-merges", "--format=%s%x1f%b%x1e", tag ? `${tag}..HEAD` : "HEAD")
  return log
    .split("\x1e")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [subject = "", body = ""] = entry.split("\x1f")
      return parseCommit(subject, body)
    })
    .filter((c) => !(c.type === "chore" && /^release\b/.test(c.subject)))
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      summary: { type: "string" },
      "dry-run": { type: "boolean" },
      yes: { type: "boolean", short: "y" },
    },
  })
  const dry = Boolean(values["dry-run"])
  const problems: string[] = []
  const stop = (message: string) => {
    if (!dry) {
      process.stderr.write(`release: ${message}\n`)
      process.exit(1)
    }
    problems.push(message)
  }

  if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") stop("switch to the main branch first")
  if (git("status", "--porcelain")) stop("commit or stash your changes first")
  git("fetch", "--quiet", "--tags", "origin", "main")
  if (Number(git("rev-list", "--count", "HEAD..origin/main")) > 0) stop("main is behind origin/main: pull first")

  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string }
  let previousTag: string | null = null
  try {
    previousTag = git("describe", "--tags", "--abbrev=0", "--match", "v*")
  } catch {}
  const commits = commitsSince(previousTag)
  if (!commits.length) stop(`nothing to release: no commits since ${previousTag}`)

  const changelog = readFileSync("CHANGELOG.md", "utf8")
  const handWritten = unreleasedNotes(changelog)
  const generated = notesFromCommits(commits)
  const version = nextVersion(pkg.version, positionals[0] ?? bumpFor(commits))
  const tag = `v${version}`
  if (!handWritten && !generated)
    stop(
      `no user-facing changes since ${previousTag} (only docs, tests or chores). Write notes under ## [Unreleased] in CHANGELOG.md to release anyway.`,
    )
  if (git("tag", "--list", tag)) stop(`tag ${tag} already exists`)

  const body = handWritten || generated
  const notes = values.summary && !handWritten ? `${values.summary.trim()}\n\n${body}` : body
  const summary = summaryOf(notes, values.summary)
  const date = new Date().toLocaleDateString("en-CA")

  process.stdout.write(
    [
      `\nRelease ${tag} (was ${pkg.version}, ${commits.length} commit${commits.length === 1 ? "" : "s"} since ${previousTag ?? "the start"})`,
      `Notes from ${handWritten ? "CHANGELOG.md's Unreleased section" : "the commit messages"}:\n`,
      `## [${version}] - ${date}\n\n${notes}\n`,
      `Tag message: ${tag}: ${summary}`,
      "",
    ].join("\n"),
  )
  if (dry) {
    for (const p of problems) process.stdout.write(`! ${p}\n`)
    process.stdout.write("Dry run: nothing was changed.\n")
    return
  }

  if (!values.yes) {
    if (!process.stdin.isTTY) stop("pass --yes to release without a prompt")
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const answer = await rl.question(`Run the checks, then commit, tag and push ${tag}? [y/N] `)
    rl.close()
    if (!/^y(es)?$/i.test(answer.trim())) return void process.stdout.write("Cancelled.\n")
  }

  run("npm", "run", "format:check")
  run("npm", "run", "typecheck")
  run("npm", "test")

  writeFileSync("CHANGELOG.md", addRelease(changelog, version, date, notes, previousTag))
  run("npm", "version", version, "--no-git-tag-version")
  run("npx", "oxfmt", "CHANGELOG.md", "package.json")
  git("add", "CHANGELOG.md", "package.json", "package-lock.json")
  git("commit", "--quiet", "-m", `chore(release): ${version}`)
  const tagMessage = `${tag}: ${summary}\n\nBy @${OWNER}.\n\n${notes.replace(/^### /gm, "").replace(/\*\*/g, "")}\n`
  git("tag", "--annotate", tag, "--cleanup=verbatim", "-m", tagMessage)
  run("git", "push", "--atomic", "origin", "main", tag)
  process.stdout.write(`\nPushed ${tag}. The release workflow is building it: ${REPO_URL}/actions/workflows/release.yml\n`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
