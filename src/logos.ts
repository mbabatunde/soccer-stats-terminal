// Team crests: fetched small from ESPN's image resizer, decoded, and cached on disk.
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { PNG } from "pngjs"
import { createImage, type Image } from "tui"

const SIZE = 96
const CACHE_DIR = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "soccer-stats-terminal", "logos")

const images = new Map<string, Image | null>()
const pending = new Set<string>()
let enabled = true
let onLoad: () => void = () => {}

export function configureLogos(options: { enabled: boolean; onLoad: () => void }): void {
  enabled = options.enabled
  onLoad = options.onLoad
}

function resizedUrl(url: string): string {
  const match = url.match(/^https:\/\/a\.espncdn\.com(\/i\/.+\.png)$/)
  return match ? `https://a.espncdn.com/combiner/i?img=${match[1]}&w=${SIZE}&h=${SIZE}` : url
}

async function bytesOf(url: string): Promise<Buffer> {
  const file = join(CACHE_DIR, `${url.replace(/[^a-z0-9]+/gi, "_").slice(-120)}.png`)
  try {
    return await readFile(file)
  } catch {
    const response = await fetch(resizedUrl(url), { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) throw new Error(`logo HTTP ${response.status}`)
    const bytes = Buffer.from(await response.arrayBuffer())
    await mkdir(CACHE_DIR, { recursive: true }).catch(() => {})
    await writeFile(file, bytes).catch(() => {})
    return bytes
  }
}

/**
 * A crest to draw, or null while it loads or when there's none. The first call starts the
 * download; the app redraws when it arrives.
 */
export function logo(url: string): Image | null {
  if (!enabled || !url) return null
  const known = images.get(url)
  if (known !== undefined) return known
  if (!pending.has(url)) {
    pending.add(url)
    bytesOf(url)
      .then((bytes) => {
        const png = PNG.sync.read(bytes)
        images.set(url, createImage(new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length), png.width, png.height))
      })
      .catch(() => images.set(url, null))
      .finally(() => {
        pending.delete(url)
        onLoad()
      })
  }
  return null
}
