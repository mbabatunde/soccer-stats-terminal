// Builds standalone executables with Bun: `bun scripts/build.ts [target...]`.
// With no targets it builds for this machine. `all` builds every platform the installers know.
import { $ } from "bun"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"

const TARGETS: Record<string, string> = {
  "darwin-arm64": "bun-darwin-arm64",
  "darwin-x64": "bun-darwin-x64",
  "linux-x64": "bun-linux-x64-baseline",
  "linux-arm64": "bun-linux-arm64",
  "linux-x64-musl": "bun-linux-x64-musl-baseline",
  "linux-arm64-musl": "bun-linux-arm64-musl",
  "windows-x64": "bun-windows-x64-baseline",
}

const host = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`
const asked = process.argv.slice(2)
const names = asked.includes("all") ? Object.keys(TARGETS) : asked.length ? asked : [host]
const version = JSON.parse(readFileSync("package.json", "utf8")).version

mkdirSync("dist", { recursive: true })
const sums: string[] = []
for (const name of names) {
  const target = TARGETS[name]
  if (!target) throw new Error(`unknown target "${name}"; pick from ${Object.keys(TARGETS).join(", ")}`)
  const out = `dist/soccer-${name}${name.startsWith("windows") ? ".exe" : ""}`
  console.log(`building ${out} (${target}, v${version})`)
  // The target is baked in so `soccer update` knows which release asset replaces it.
  const define = `SOCCER_TARGET=${JSON.stringify(name)}`
  await $`bun build src/main.ts --compile --minify --target=${target} --define ${define} --outfile ${out}`.quiet()
  // Apple silicon refuses to run unsigned code: sign it ad hoc when we can.
  if (name.startsWith("darwin") && process.platform === "darwin") await $`codesign --force --sign - ${out}`.quiet()
  sums.push(`${createHash("sha256").update(readFileSync(out)).digest("hex")}  ${out.slice("dist/".length)}`)
}
writeFileSync(`dist/checksums-${names.join("+")}.txt`, `${sums.join("\n")}\n`)
console.log(sums.join("\n"))
