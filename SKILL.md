---
name: soccer-stats
description: Look up European soccer scores, live matches, match stats, lineups, events and league tables from the command line with the `soccer` CLI. Use when asked about football/soccer results, fixtures, live scores, who scored, match statistics, or standings in the Premier League, LaLiga, Bundesliga, Serie A, Ligue 1, Champions League, Europa League and other European competitions.
---

# soccer-stats

The `soccer` CLI reads ESPN's public soccer data. Use its `--json` output to answer questions, and `--list` when the user wants readable text. Don't start the interactive UI (plain `soccer` with no output flag): it needs a terminal and never returns.

## Setup

Check it's installed with `soccer --version`. If it isn't, install it as below:

- macOS/Linux: `curl -fsSL https://raw.githubusercontent.com/mbabatunde/soccer-stats-terminal/main/install.sh | sh`
- Windows: `irm https://raw.githubusercontent.com/mbabatunde/soccer-stats-terminal/main/install.ps1 | iex`

From a checkout of this repo, use `bin/soccer` (Node 24+) in place of `soccer`.

## Commands

| Question              | Command                                                                                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Today's matches       | `soccer --json`                                                                                                                                                                                |
| Live right now        | `soccer --json --live`                                                                                                                                                                         |
| A day                 | `soccer --json -d yesterday` (`today`, `tomorrow`, `2026-12-06`, `+2`, `-1`)                                                                                                                   |
| Some competitions     | `soccer --json -l epl,ucl` (`soccer --leagues` lists names; `-l all` for every one)                                                                                                            |
| One team              | `soccer --json -t arsenal -d -3` (one day per call: loop over days for a range)                                                                                                                |
| Full match detail     | `soccer --json -m <id>` (the id comes from a scoreboard result's `id`)                                                                                                                         |
| League table          | `soccer --json -s -l laliga`                                                                                                                                                                   |
| Readable report       | swap `--json` for `--list`                                                                                                                                                                     |
| Save as a spreadsheet | add `--export xlsx` (Excel), `--export csv` or `--export both`, plus `--out <folder or file.xlsx/.csv>`, to any scoreboard, `-m <id>` or `-s` command. It prints `saved <path>` for each file. |

Competition aliases: `epl`, `laliga`, `bundesliga`, `seriea`, `ligue1`, `ucl`, `uel`, `uecl`, `eredivisie`, `primeira`, `championship`, `spfl`, `belgium`, `superlig`. Raw ESPN codes like `usa.1` work too.

## Output

A scoreboard (`--json`) is an array of matches:

```jsonc
{
  "id": "401879213",
  "league": "eng.1",
  "date": "2026-12-05T12:30:00.000Z",
  "state": "post", // "pre" | "in" (live) | "post"
  "status": "FT", // live minute like "67'", "HT", "FT", or "" before kick-off
  "home": { "team": { "name": "Chelsea", "abbr": "CHE" }, "score": 3, "form": "WWLLL" },
  "away": { "team": { "name": "Liverpool", "abbr": "LIV" }, "score": 0 },
  "venue": "Stamford Bridge",
  "events": [{ "kind": "goal", "minute": "17'", "side": "home", "player": "M. Caicedo" }],
}
```

`--json -m <id>` returns `{ match, stats, timeline, lineups, shots, commentary, standings, form, referee }`:

- `stats`: entries like `{ label, homeText, awayText }`, for example Possession 54% vs 46%.
- `timeline`: goals, cards and substitutions, each with `minute`, `kind`, `side` and `player`. For goals, `secondary` is the assister; for substitutions, it's the player going off.
- `lineups.home` and `lineups.away`: `{ formation, players[] }`, where each player has `starter`, `jersey`, `position`, `goals` and `yellow`/`red` counts.
- `commentary`: newest first.

Event `kind` values are `goal`, `own-goal`, `penalty-goal`, `penalty-miss`, `yellow`, `second-yellow`, `red`, `sub`, `var` and `period`.

## Tips

- A team's matches over several days: run the scoreboard for each date with `-t <team>`, and use `-l all` if you don't know the competition.
- Read times in `date` (UTC ISO strings) and convert them to the user's timezone when you answer.
- Live data changes. If the user wants an update, run the command again rather than reusing old output.
- An empty array means no matches for that day and filter. Try the other competitions or nearby dates before saying there are none.
- For a spreadsheet, use `--export` rather than converting the JSON yourself. A match exported as CSV becomes a folder with one file per table (summary, stats, events, lineups, shots, commentary, table).
- `--demo` returns simulated matches. Never use it to answer real questions.
