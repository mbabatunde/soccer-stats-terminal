// Team crests: fetched from ESPN's image resizer, cached on disk, and drawn as sharp as the
// terminal allows: the real image where it takes the kitty graphics protocol, and elsewhere in
// quadrant blocks, four pixels to a cell, each cell with the two colors that fit it best.
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { PNG } from "pngjs"
import { type Frame, type Image, type Rect, createImage, drawImage, setCell } from "tui"

/** How crests are drawn: `auto` picks `kitty` where the terminal takes it and `hd` elsewhere. */
export type ImageMode = "auto" | "kitty" | "hd" | "blocks" | "off"

const SIZE = 200
const CACHE_DIR = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "soccer-stats-terminal", "logos")

interface Crest {
  width: number
  height: number
  /** RGBA, row by row. */
  pixels: Uint8Array
  /** For the kitty protocol and half blocks, made when first needed. */
  image: Image | null
  /** Quadrant renderings, by size and background. */
  cells: Map<string, Uint32Array>
}

const crests = new Map<string, Crest | null>()
const pending = new Set<string>()
let mode: ImageMode = "auto"
let onLoad: () => void = () => {}

export function configureLogos(options: { mode: ImageMode; onLoad: () => void }): void {
  mode = options.mode
  onLoad = options.onLoad
}

export function imageMode(): ImageMode {
  return mode
}

function resizedUrl(url: string): string {
  const match = url.match(/^https:\/\/a\.espncdn\.com(\/i\/.+\.png)$/)
  return match ? `https://a.espncdn.com/combiner/i?img=${match[1]}&w=${SIZE}&h=${SIZE}` : url
}

async function bytesOf(url: string): Promise<Buffer> {
  const file = join(CACHE_DIR, `${SIZE}_${url.replace(/[^a-z0-9]+/gi, "_").slice(-120)}.png`)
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

/** A crest's pixels, or null while it loads or when there's none: the first call starts the download. */
function crestOf(url: string): Crest | null {
  if (mode === "off" || !url) return null
  const known = crests.get(url)
  if (known !== undefined) return known
  if (!pending.has(url)) {
    pending.add(url)
    bytesOf(url)
      .then((bytes) => {
        const png = PNG.sync.read(bytes)
        const pixels = new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length)
        crests.set(url, { width: png.width, height: png.height, pixels, image: null, cells: new Map() })
      })
      .catch(() => crests.set(url, null))
      .finally(() => {
        pending.delete(url)
        onLoad()
      })
  }
  return null
}

/**
 * Draws a crest centered in `rect` over `bg`. False while it loads, or when images are off, so
 * the caller can draw a stand-in.
 */
export function drawCrest(frame: Frame, rect: Rect, url: string, bg: `#${string}`): boolean {
  const crest = crestOf(url)
  if (!crest || rect.columns < 2 || rect.rows < 1) return false
  if (mode === "kitty" || (mode === "auto" && frame.graphics) || mode === "blocks") {
    crest.image ??= createImage(crest.pixels, crest.width, crest.height)
    drawImage(frame, rect, crest.image)
    return true
  }
  const key = `${rect.columns}x${rect.rows}${bg}`
  let cells = crest.cells.get(key)
  if (!cells) {
    cells = quadrants(crest, rect.columns, rect.rows, Number.parseInt(bg.slice(1), 16))
    crest.cells.set(key, cells)
  }
  for (let row = 0; row < rect.rows; row++) {
    for (let col = 0; col < rect.columns; col++) {
      const at = (row * rect.columns + col) * 3
      const glyph = cells[at]!
      if (!glyph) continue
      setCell(frame.cells, rect.x + col, rect.y + row, glyph, frame.styles.colors(cells[at + 1]!, cells[at + 2]!))
    }
  }
  return true
}

// ── Quadrant rendering ──────────────────────────────────────────────────────────────────────

/** The quadrant character for each mask of lit pixels: top left 1, top right 2, bottom left 4, bottom right 8. */
const QUADRANT = [
  0x20, 0x2598, 0x259d, 0x2580, 0x2596, 0x258c, 0x259e, 0x259b, 0x2597, 0x259a, 0x2590, 0x259c, 0x2584, 0x2599, 0x259f, 0x2588,
]

const toLinear = new Float32Array(256).map((_, i) => {
  const c = i / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})

function toSrgb(linear: number): number {
  const c = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055
  return Math.max(0, Math.min(255, Math.round(c * 255)))
}

/**
 * The crest as `columns` x `rows` cells of quadrants: [glyph, fg, bg] for each cell. A cell is
 * about twice as tall as wide, so each of its four pixels is half a cell wide and half tall.
 */
function quadrants(crest: Crest, columns: number, rows: number, bg: number): Uint32Array {
  const W = columns * 2
  const H = rows * 2
  // Fit in cell-width units: the box is `columns` wide and `2 * rows` tall.
  const scale = Math.min(columns / crest.width, (2 * rows) / crest.height)
  const drawnW = crest.width * scale * 2
  const drawnH = crest.height * scale
  const offX = (W - drawnW) / 2
  const offY = (H - drawnH) / 2
  const srcPerX = 0.5 / scale
  const srcPerY = 1 / scale
  const bgLin = [toLinear[(bg >> 16) & 255]!, toLinear[(bg >> 8) & 255]!, toLinear[bg & 255]!]

  // Area-average the source under each pixel in linear light, with alpha, then lay it on `bg`:
  // edges blend into the panel instead of going jagged or dark.
  const lin = new Float32Array(W * H * 3)
  const { pixels, width, height } = crest
  for (let py = 0; py < H; py++) {
    const y0 = (py - offY) * srcPerY
    const y1 = y0 + srcPerY
    for (let px = 0; px < W; px++) {
      const x0 = (px - offX) * srcPerX
      const x1 = x0 + srcPerX
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sy = Math.max(0, Math.floor(y0)); sy < Math.min(height, Math.ceil(y1)); sy++) {
        const wy = Math.min(y1, sy + 1) - Math.max(y0, sy)
        for (let sx = Math.max(0, Math.floor(x0)); sx < Math.min(width, Math.ceil(x1)); sx++) {
          const w = wy * (Math.min(x1, sx + 1) - Math.max(x0, sx))
          const at = (sy * width + sx) * 4
          const alpha = (pixels[at + 3]! / 255) * w
          r += toLinear[pixels[at]!]! * alpha
          g += toLinear[pixels[at + 1]!]! * alpha
          b += toLinear[pixels[at + 2]!]! * alpha
          a += alpha
        }
      }
      const area = srcPerX * srcPerY
      const coverage = Math.min(1, a / area)
      const at = (py * W + px) * 3
      lin[at] = (a ? r / a : 0) * coverage + bgLin[0]! * (1 - coverage)
      lin[at + 1] = (a ? g / a : 0) * coverage + bgLin[1]! * (1 - coverage)
      lin[at + 2] = (a ? b / a : 0) * coverage + bgLin[2]! * (1 - coverage)
    }
  }

  // A light unsharp mask, in sRGB: small crests keep their lettering and outlines.
  const srgb = new Float32Array(W * H * 3)
  for (let i = 0; i < lin.length; i++) srgb[i] = toSrgb(lin[i]!)
  const sharp = new Float32Array(srgb.length)
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0
        let n = 0
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const x = px + dx
            const y = py + dy
            if (x < 0 || y < 0 || x >= W || y >= H) continue
            sum += srgb[(y * W + x) * 3 + c]!
            n++
          }
        }
        const at = (py * W + px) * 3 + c
        sharp[at] = Math.max(0, Math.min(255, srgb[at]! + 0.45 * (srgb[at]! - sum / n)))
      }
    }
  }

  // Each cell: the split of its four pixels into two colors that loses the least.
  const out = new Uint32Array(columns * rows * 3)
  const px4 = [0, 0, 0, 0].map(() => [0, 0, 0])
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      for (let q = 0; q < 4; q++) {
        const at = ((row * 2 + (q >> 1)) * W + col * 2 + (q & 1)) * 3
        px4[q] = [sharp[at]!, sharp[at + 1]!, sharp[at + 2]!]
      }
      let best = 15
      let bestErr = Number.POSITIVE_INFINITY
      let bestFg = [0, 0, 0]
      let bestBg = [0, 0, 0]
      // A plain cell first, so a split must do clearly better to win.
      for (const mask of [15, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]) {
        const fg = [0, 0, 0]
        const back = [0, 0, 0]
        let nf = 0
        let nb = 0
        for (let q = 0; q < 4; q++) {
          const target = mask & (1 << q) ? fg : back
          for (let c = 0; c < 3; c++) target[c]! += px4[q]![c]!
          if (mask & (1 << q)) nf++
          else nb++
        }
        for (let c = 0; c < 3; c++) {
          fg[c]! /= nf || 1
          back[c]! /= nb || 1
        }
        let err = 0
        for (let q = 0; q < 4; q++) {
          const ref = mask & (1 << q) ? fg : back
          for (let c = 0; c < 3; c++) err += (px4[q]![c]! - ref[c]!) ** 2
        }
        // Prefer fewer edges when they look the same: steadier, cleaner glyphs.
        if (err < bestErr - 1) {
          bestErr = err
          best = mask
          bestFg = fg
          bestBg = nb ? back : fg
        }
      }
      const pack = (c: number[]) => (Math.round(c[0]!) << 16) | (Math.round(c[1]!) << 8) | Math.round(c[2]!)
      const at = (row * columns + col) * 3
      out[at] = QUADRANT[best]!
      out[at + 1] = pack(bestFg)
      out[at + 2] = pack(bestBg)
    }
  }
  return out
}
