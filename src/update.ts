// Keeping an installed copy current: `soccer update` swaps this executable for the latest release's,
// and the app mentions a newer release at most once a day.
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import pkg from "../package.json" with { type: "json" }
import { configPath } from "./config.ts"

// scripts/build.ts defines this as the release asset's target, like "linux-x64-musl". Under Node it's undeclared.
declare const SOCCER_TARGET: string | undefined

export const REPO = "mbabatunde/soccer-stats-terminal"

/** The release asset this executable was built as, or null when running from source. */
export const BUILD_TARGET: string | null = typeof SOCCER_TARGET === "string" ? SOCCER_TARGET : null

export interface Release {
  version: string
  tag: string
  notes: string
  url: string
  /** Asset file name to download URL. */
  assets: Map<string, string>
}

type Fetch = typeof fetch

const DAY = 24 * 60 * 60 * 1000

export function assetName(target: string): string {
  return `soccer-${target}${target.startsWith("windows") ? ".exe" : ""}`
}

/** True when version `a` is later than `b` (both like "1.2.0", with or without a leading v). */
export function isNewer(a: string, b: string): boolean {
  const parts = (v: string) => v.replace(/^v/, "").split(/[.+-]/).slice(0, 3).map(Number)
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) {
    const d = (x[i] || 0) - (y[i] || 0)
    if (d) return d > 0
  }
  return false
}

async function get(url: string, fetcher: Fetch, timeout: number): Promise<Response> {
  const res = await fetcher(url, {
    headers: { accept: "application/vnd.github+json", "user-agent": "soccer-stats-terminal" },
    signal: AbortSignal.timeout(timeout),
  })
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status} for ${url}`)
  return res
}

export async function latestRelease(fetcher: Fetch = fetch): Promise<Release> {
  const json = (await (await get(`https://api.github.com/repos/${REPO}/releases/latest`, fetcher, 10_000)).json()) as {
    tag_name?: string
    body?: string
    html_url?: string
    assets?: { name?: string; browser_download_url?: string }[]
  }
  const tag = json.tag_name ?? ""
  if (!tag) throw new Error("GitHub returned a release without a tag")
  const assets = new Map<string, string>()
  for (const a of json.assets ?? []) if (a.name && a.browser_download_url) assets.set(a.name, a.browser_download_url)
  return { version: tag.replace(/^v/, ""), tag, notes: (json.body ?? "").trim(), url: json.html_url ?? "", assets }
}

/**
 * Downloads `release`'s build of `target`, checks it against the release's SHA256SUMS, and puts it at `exe`.
 * The new file is written beside the old and renamed over it, so a failure leaves the old one working.
 */
export async function installRelease(release: Release, target: string, exe: string, fetcher: Fetch = fetch): Promise<void> {
  const name = assetName(target)
  const url = release.assets.get(name)
  const sumsUrl = release.assets.get("SHA256SUMS")
  if (!url) throw new Error(`release ${release.tag} has no ${name}`)
  if (!sumsUrl) throw new Error(`release ${release.tag} has no SHA256SUMS to check the download against`)

  const [bytes, sums] = await Promise.all([
    get(url, fetcher, 300_000).then(async (r) => Buffer.from(await r.arrayBuffer())),
    get(sumsUrl, fetcher, 30_000).then((r) => r.text()),
  ])
  const expected = sums
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .find(([, file]) => file === name)?.[0]
  if (!expected) throw new Error(`SHA256SUMS doesn't list ${name}`)
  const actual = createHash("sha256").update(bytes).digest("hex")
  if (actual !== expected) throw new Error(`the download of ${name} is damaged (checksum mismatch); nothing was changed`)

  const staged = join(dirname(exe), `.${basename(exe)}.new`)
  writeFileSync(staged, bytes, { mode: 0o755 })
  // Windows can't replace a running executable, but it can rename one out of the way.
  const old = `${exe}.old`
  const windows = target.startsWith("windows")
  try {
    if (windows) {
      rmSync(old, { force: true })
      renameSync(exe, old)
    }
    try {
      renameSync(staged, exe)
    } catch (error) {
      if (windows) renameSync(old, exe)
      throw error
    }
  } catch (error) {
    rmSync(staged, { force: true })
    throw error
  }
}

/** Removes the executable a Windows update left behind, once it's no longer running. */
export function removeLeftovers(exe = process.execPath): void {
  if (!BUILD_TARGET?.startsWith("windows")) return
  try {
    rmSync(`${exe}.old`, { force: true })
  } catch {}
}

function cachePath(): string {
  return join(dirname(configPath()), "update-check.json")
}

/**
 * The newer version to mention in the app, if there is one. GitHub is asked at most once a day,
 * and only by released executables: a source checkout updates with git.
 */
export async function availableUpdate(
  options: { target?: string | null; now?: number; fetcher?: Fetch; path?: string } = {},
): Promise<string | null> {
  const { target = BUILD_TARGET, now = Date.now(), fetcher = fetch, path = cachePath() } = options
  if (!target || process.env.SOCCER_NO_UPDATE_CHECK) return null
  let cache: { checked: number; latest: string } | null = null
  try {
    cache = JSON.parse(readFileSync(path, "utf8"))
  } catch {}
  if (!cache || typeof cache.checked !== "number" || typeof cache.latest !== "string" || now - cache.checked > DAY) {
    try {
      cache = { checked: now, latest: (await latestRelease(fetcher)).version }
    } catch {
      // Offline or rate limited: say nothing, and try again next run.
      return null
    }
    try {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, `${JSON.stringify(cache)}\n`)
    } catch {}
  }
  return isNewer(cache.latest, pkg.version) ? cache.latest : null
}
