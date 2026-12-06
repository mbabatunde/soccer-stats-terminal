// What the app remembers between runs: the teams the user follows.
import { readFileSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

export interface Config {
  /** Team names, lowercased: a team is followed when its name contains one. */
  favourites: string[]
}

export function configPath(): string {
  if (process.env.SOCCER_CONFIG) return process.env.SOCCER_CONFIG
  const base =
    process.platform === "win32"
      ? (process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"))
      : (process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"))
  return join(base, "soccer-stats-terminal", "config.json")
}

export function loadConfig(): Config {
  try {
    const raw = JSON.parse(readFileSync(configPath(), "utf8"))
    return {
      favourites: Array.isArray(raw.favourites)
        ? raw.favourites.filter((f: unknown) => typeof f === "string").map((f: string) => f.toLowerCase())
        : [],
    }
  } catch {
    return { favourites: [] }
  }
}

export async function saveConfig(config: Config): Promise<void> {
  const path = configPath()
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`)
}
