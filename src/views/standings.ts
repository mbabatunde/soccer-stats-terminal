// The league table for one competition; ← → move between competitions.
import { type Frame, type Rect, text } from "tui"
import { leagueOf } from "../leagues.ts"
import { state } from "../state.ts"
import { S, palette } from "../ui.ts"
import { drawLoading, drawMessage } from "./chrome.ts"
import { standingsTable } from "./match.ts"

export function drawStandings(frame: Frame, body: Rect): void {
  const league = leagueOf(state.standingsLeague)
  const minimal = state.minimal
  // Minimal: a narrow table in the middle, without the zone legend.
  const columns = minimal ? Math.min(body.columns - 4, 56) : Math.min(body.columns - 5, 120)
  const area = { x: minimal ? body.x + Math.floor((body.columns - columns) / 2) : body.x + 3, y: body.y + 1, columns, rows: body.rows - 2 }
  text(frame, area.x, area.y, minimal ? league.name : `${league.flag}  ${league.name.toUpperCase()}`, { fg: league.color, bold: true })
  if (!minimal) text(frame, area.x + area.columns - 22, area.y, "← → change competition", S.faint)
  const table = { x: area.x, y: area.y + 2, columns: area.columns, rows: area.rows - 2 }
  if (state.standingsLoading && !state.standings.length) {
    drawLoading(frame, table, `Loading ${league.name} table`)
  } else if (state.standingsError || !state.standings.length) {
    drawMessage(frame, table, [
      [[state.standingsError ? "Couldn't load the table" : "No table for this competition", S.live]],
      [[state.standingsError || "Cup competitions in knockout rounds have no league table.", S.dim]],
    ])
  } else {
    // Highlight the teams the user searched for, if any.
    const query = state.search.trim().toLowerCase()
    const picked = query ? state.standings.filter((r) => r.team.toLowerCase().includes(query)).map((r) => r.teamId) : []
    standingsTable(frame, table, `standings-${state.standingsLeague}`, state.standings, picked, minimal)
    if (minimal) return
    const legend = [...new Map(state.standings.filter((r) => r.note).map((r) => [r.note, r.noteColor])).entries()]
    let x = table.x
    const y = body.y + body.rows - 1
    for (const [note, color] of legend) {
      text(frame, x, y, "▎", { fg: /^#[0-9a-f]{6}$/i.test(color) ? (color as `#${string}`) : palette.dim })
      x = text(frame, x + 1, y, `${note}   `, S.faint)
    }
  }
}
