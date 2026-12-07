// Renders the app headlessly and prints screens: `node test/snapshot.ts [--demo] [keys...]`.
import { createTestApp } from "tui"
import { espn } from "../src/api.ts"
import { attach, keys, view } from "../src/app.ts"
import { demo } from "../src/demo.ts"
import { DEFAULT_LEAGUES } from "../src/leagues.ts"
import { state } from "../src/state.ts"
import { theme } from "../src/ui.ts"

const args = process.argv.slice(2)
const useDemo = args.includes("--demo")
const columns = Number(process.env.COLS ?? 140)
const rows = Number(process.env.ROWS ?? 40)
const steps = args.filter((a) => !a.startsWith("--"))
const t = createTestApp({ columns, rows, view, keys, theme })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const date = process.env.DATE ? new Date(process.env.DATE + "T12:00:00") : new Date()

attach(
  {
    provider: useDemo ? demo : espn,
    leagues: process.env.LEAGUES ? process.env.LEAGUES.split(",") : DEFAULT_LEAGUES,
    date,
    liveOnly: false,
    team: "",
    matchId: process.env.MATCH ?? null,
    tab: "overview",
    refresh: 15,
    images: process.env.IMAGES === "1" ? "hd" : ((process.env.IMAGES as "auto" | "kitty" | "hd" | "blocks" | undefined) ?? "off"),
    colors: null,
    highContrast: process.env.CONTRAST === "1",
    emoji: process.env.EMOJI !== "0",
    favourites: process.env.FAV ? process.env.FAV.toLowerCase().split(",") : [],
    out: null,
    animations: false,
    mouse: true,
    standings: null,
    bell: false,
    demo: useDemo,
    minimal: process.env.MINIMAL === "1",
  },
  { redraw: () => t.frame.redraw(), stop: () => console.log("[stopped]") },
)

const show = (label: string) => {
  t.settle()
  console.log(`\n===== ${label}  (focus: ${t.focused()}) =====`)
  console.log(t.screen().join("\n"))
}

await wait(Number(process.env.LOAD_MS ?? 2500))
show("start")
for (const step of steps) {
  if (step.startsWith("wait")) await wait(Number(step.slice(4)) || 1000)
  else if (step.startsWith("type:")) t.type(step.slice(5))
  else t.press(step)
  await wait(Number(process.env.STEP_MS ?? 1200))
  show(step)
}
console.log("\nstate:", state.screen, state.tab, state.selected)
process.exit(0)
