# ⚽ soccer-stats-terminal

Live European football in your terminal: scores that update as you watch, and a match centre with animated stats, a timeline, lineups on a pitch, shot maps, commentary and league tables. Built with [tui](https://tui-sdk.dev/).

[![CI](https://github.com/mbabatunde/soccer-stats-terminal/actions/workflows/ci.yml/badge.svg)](https://github.com/mbabatunde/soccer-stats-terminal/actions/workflows/ci.yml)

<p align="center">
  <img src="docs/demo.svg" alt="The app running its demo: a goal comes in on the scoreboard, the match centre's stats spring into place, the minimal view, then the highlight replay of the goal">
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/scores.svg" alt="Today's scores: competitions on the left, matches by league in the middle, the highlighted match with its crest and events on the right"></td>
    <td width="50%"><img src="docs/screenshots/match.svg" alt="The match centre: crests, the score in block digits, scorers, form, key stats as bars, key moments and match info"></td>
  </tr>
  <tr>
    <td align="center">Today's scores</td>
    <td align="center">Match centre</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/lineups.svg" alt="Both teams' lineups placed on a pitch in their formations, with goals and cards beside the players"></td>
    <td><img src="docs/screenshots/replay.svg" alt="The highlight replay: a goal shown on the pitch, the score updated, and a timeline of the match's moments below"></td>
  </tr>
  <tr>
    <td align="center">Lineups</td>
    <td align="center">Highlight replay (<code>p</code>)</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/minimal.svg" alt="The minimal view: one line per match, grouped by competition, with the highlighted match's scorers underneath"></td>
    <td><img src="docs/screenshots/minimal-match.svg" alt="A match in the minimal view: the score, a progress bar, scorers, and bars for possession, shots and shots on target"></td>
  </tr>
  <tr>
    <td align="center">Minimal view (<code>--minimal</code>)</td>
    <td align="center">A match in the minimal view</td>
  </tr>
</table>

## Install

One file, nothing else to install.

**macOS and Linux** (Ubuntu, Debian, Fedora, Arch, openSUSE, Alpine, and others):

```sh
curl -fsSL https://raw.githubusercontent.com/mbabatunde/soccer-stats-terminal/main/install.sh | sh
```

**Windows** (PowerShell):

```powershell
irm https://raw.githubusercontent.com/mbabatunde/soccer-stats-terminal/main/install.ps1 | iex
```

Then run `soccer`.

The installer picks the right build for your system (Intel or Apple silicon, x64 or ARM, glibc or musl) and puts it in `/usr/local/bin` or `~/.local/bin`, or in `%LOCALAPPDATA%\Programs\soccer` on Windows. Set `SOCCER_VERSION=v1.0.0` to pin a release, or `SOCCER_INSTALL_DIR` to choose the folder.

<details>
<summary>Manual download, or install from source</summary>

**Manual:** download the file for your system from the [latest release](https://github.com/mbabatunde/soccer-stats-terminal/releases/latest), make it executable (`chmod +x soccer-*`), and put it on your `PATH`. `SHA256SUMS` lists each file's checksum.

| System                                   | File                                               |
| ---------------------------------------- | -------------------------------------------------- |
| macOS, Apple silicon                     | `soccer-darwin-arm64`                              |
| macOS, Intel                             | `soccer-darwin-x64`                                |
| Linux x64                                | `soccer-linux-x64`                                 |
| Linux ARM64 (Raspberry Pi 4/5, Graviton) | `soccer-linux-arm64`                               |
| Alpine / musl, x64 or ARM64              | `soccer-linux-x64-musl`, `soccer-linux-arm64-musl` |
| Windows x64 (and ARM through emulation)  | `soccer-windows-x64.exe`                           |

**From source** (macOS and Linux, needs Node.js 24 or later):

```sh
git clone https://github.com/mbabatunde/soccer-stats-terminal.git
cd soccer-stats-terminal
npm install
npm start            # or `npm link` for a global `soccer` command
```

</details>

**Update:** run `soccer update`. It downloads the latest release for your system, checks it against the release's `SHA256SUMS`, swaps it in, and shows what's new. `soccer update --check` only says whether there's a newer version, and the app mentions one (at most once a day) when it starts. Set `SOCCER_NO_UPDATE_CHECK=1` to turn that notice off. If `soccer` is in a folder you can't write to, run `sudo soccer update`. A copy run from source updates with `git pull && npm install`. Copies older than 1.2.0 can't update themselves, so run the install command once more.

**Uninstall:** delete the `soccer` file, which `which soccer` (or `where soccer` on Windows) shows. Cached crests are in `~/.cache/soccer-stats-terminal`.

## Use it

```sh
soccer                               # today's matches across the big leagues
soccer --demo                        # a simulated live match at 30x speed, to try it out
soccer --live                        # only what's on right now
soccer -l epl,ucl -d yesterday       # yesterday in the Premier League and Champions League
soccer -t arsenal -d +3              # Arsenal's matches in the next few days
soccer -m 401879213 --tab lineups    # straight into a match's lineups
soccer -l laliga -s                  # the LaLiga table
soccer --list --live                 # live scores as plain text
soccer -m 401879213 --list           # a match report as plain text
soccer --json -l epl | jq '.[0]'     # data for scripts
soccer -m 401879213 --export xlsx    # a match as an Excel workbook, a sheet per table
soccer -l epl -s -e csv -o epl.csv   # the Premier League table as CSV
soccer -d yesterday -e both          # yesterday's results as Excel and CSV
soccer --fav arsenal,barcelona       # follow teams (press f to see only them)
soccer --minimal                     # a calmer view: one line a match, the score without the tabs
```

### Flags

| Flag                             | What it does                                                                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-l, --league <names>`           | Competitions, comma-separated: `epl`, `laliga`, `bundesliga`, `seriea`, `ligue1`, `ucl`, `uel`, `uecl`, `eredivisie`, `primeira`, `championship`, `spfl`… or `all`. `--leagues` lists them. |
| `-d, --date <when>`              | `today`, `yesterday`, `tomorrow`, `2026-12-06`, or `+3` / `-1` days                                                                                                                         |
| `--live`                         | Only matches being played now                                                                                                                                                               |
| `-t, --team <name>`              | Only matches with a matching team                                                                                                                                                           |
| `-m, --match <id>`               | Open a match centre directly (`--list` shows the ids)                                                                                                                                       |
| `--tab <name>`                   | Match centre tab: `overview`, `stats`, `timeline`, `lineups`, `shots`, `commentary`, `table`                                                                                                |
| `-s, --standings`                | Open the league table of the first `--league`                                                                                                                                               |
| `--list` / `--json`              | Print plain text or JSON and exit                                                                                                                                                           |
| `-e, --export <fmt>`             | Save as a spreadsheet and exit: `xlsx` (or `excel`), `csv`, or `both`. Works with `--match`, `--standings`, and the scoreboard filters.                                                     |
| `-o, --out <path>`               | Folder, or `.xlsx` / `.csv` file name, to save into (default: the current folder; in the app, `~/Downloads`)                                                                                |
| `--fav <teams>`                  | Teams to follow, comma-separated. They're added to the ones you followed in the app.                                                                                                        |
| `-r, --refresh <sec>`            | Seconds between live updates (default 15, minimum 5)                                                                                                                                        |
| `--images <mode>`                | Crests: `auto`, `kitty` (true pictures), `hd` (smooth quarter-block art), `blocks`, or `off`. `--no-images` is the same as `off`.                                                           |
| `--colors <depth>`               | Force `truecolor`, `256` or `16` colors when your terminal is detected wrongly                                                                                                              |
| `--minimal`                      | Start in the minimal view (see below). `m` switches between it and the full view.                                                                                                           |
| `--high-contrast`                | Black background, pure white text, brighter colors                                                                                                                                          |
| `--no-emoji`                     | Plain symbols for flags, cards and the ball, for fonts that draw emoji badly or too wide                                                                                                    |
| `--no-animations` / `--no-mouse` | Keep everything still, or leave the mouse to the terminal                                                                                                                                   |
| `--bell`                         | Ring the terminal bell on goals and red cards                                                                                                                                               |
| `--demo`                         | Simulated data, for when nothing is on                                                                                                                                                      |

### Keys

| Where        | Keys                                                                                                                                                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anywhere     | `:` or `Ctrl+K` go to anything (type a team, match, competition, "table", "yesterday") · `h` today's scores · `n` next live match · `m` minimal / full view · `e` save as Excel / CSV · `r` refresh · `?` help · `q` quit   |
| Scores       | `↑` `↓` / `j` `k` move · `⏎` open · `←` `→` / `[` `]` change day · `0` all competitions · `1`–`9` one competition · `f` my teams · `l` live only · `/` search · `s` standings · `Tab` switch panel · `Esc` clear filter     |
| Match centre | `←` `→` or `1`–`7` switch tab · `[` `]` previous / next match · `p` replay the highlights · `v` watch the match video · `f` / `F` follow home / away team · `↑` `↓` `PgUp` `PgDn` scroll · `o` open in browser · `Esc` back |
| Replay       | `space` pause / play · `←` `→` previous / next moment · `g` highlights, goals only, or everything · `-` `+` slower / faster · `r` restart · `v` video · `Esc` back to the match                                             |
| Standings    | `↑` `↓` move · `←` `→` or `1`–`9` change competition · `Esc` back                                                                                                                                                           |

`p` on the scores screen opens the highlighted match straight into its replay.

You can also click matches and competitions, and scroll with the wheel. To select text while the mouse is on, hold Shift.

Teams you follow are saved in `~/.config/soccer-stats-terminal/config.json` (`%APPDATA%` on Windows) and marked ★ in the lists.

## Minimal view

`soccer --minimal`, or `m` at any time, trades detail for calm:

- **Scores:** one line a match (status, teams, score) under each competition's name, without the sidebar, preview or crests. The highlighted match opens a second line with its scorers, or its kick-off time and venue.
- **Match:** the score in large digits between the team names, a bar for how far the match has gone, the scorers under their side, and three bars: possession, shots and shots on target. `←` `→` move to the previous or next match.
- **Standings:** rank, team, goal difference and points.

Lines fade in one after another when the list changes, the score's digits roll over when a goal goes in, and the progress bar slides along. `--no-animations` keeps it all still.

## Highlight replay

Press `p` in a match (either view) to watch its key moments played out on a pitch. Each shot starts from where it was struck and the ball travels to where it ended up: in the net, saved, wide or blocked, using the positions in ESPN's play-by-play. Cards come up in the middle of the pitch, and goals flash the net and update the score. A timeline under the pitch marks every moment, with a playhead that moves between them, and ESPN's commentary line captions each one.

`g` cycles through **Highlights** (goals, saves, red cards and missed penalties), **Goals only**, and **Every shot and card**. Competitions without play-by-play still replay their goals and cards, from the penalty spot. With `--no-animations`, each moment shows as it ends, and `space` or `→` steps to the next.

A terminal can't play video, but when ESPN has a clip for the match, `v` opens it in your browser.

## Save game data

Press `e` anywhere and choose Excel (`x`), CSV (`c`) or both (`b`). The app saves what you're looking at to `~/Downloads`:

- **Scores:** one row per match, with the date, kick-off, competition, status, teams, goals, scorers, red cards, venue and attendance.
- **Match centre:** a workbook with a sheet each for the summary, stats, events, lineups (with each player's goals, cards, shots and saves), shots, commentary and the league table. As CSV, that's a folder with one file per table.
- **Standings:** the league table.

Workbooks have a bold, frozen header row, filters, sized columns, and numbers stored as numbers, so they sort and chart straight away. CSV files are UTF-8 with a header row, so accented names open correctly in Excel, Numbers and Google Sheets. From a script, use `--export` and `--out`.

## Fonts and legibility

A terminal app can't choose its font: your terminal draws every character. The app does what it can on its side. It fills the whole screen with its own background (so it reads the same on light themes), uses high-contrast text, and draws scores in large block digits. For the clearest result:

- Use a modern coding font at 13–15 pt: **JetBrains Mono**, **Cascadia Code** (Windows Terminal's default), **Fira Code**, **SF Mono** or **Menlo** (macOS), or any **Nerd Font**. These have full box-drawing and block characters, which the crests and charts use.
- If emoji flags or cards look broken or misaligned, run with `--no-emoji`.
- If text is still hard to read, run with `--high-contrast`.
- Ghostty, kitty, WezTerm, iTerm2 and Windows Terminal all support true color, which the colors and crests look best in.

## What's live

- The scoreboard refreshes every 15 seconds while a match is live or about to start, and less often on quiet days. The header counts down to the next update.
- An open match centre refreshes its stats, events and commentary on the same interval. New commentary is marked **NEW**.
- Goals, red cards, kick-offs and full-times slide in as alerts. The scoring match's row flashes, and the stat bars spring to their new values.
- Club crests are drawn as real images in kitty and Ghostty. In other terminals they're drawn with quarter-block characters, which give twice the detail of half blocks, with smoothed edges. Use `--images kitty` to force pictures in a terminal that supports the kitty protocol but isn't detected, such as WezTerm.

Scores come from ESPN's public soccer API. It needs no key, but it's unofficial and can change. Lineups usually appear about an hour before kick-off, and shot maps need play-by-play coverage, which not every competition has.

## Development

```sh
npm install
npm start                 # run from source (Node 24+)
npm test                  # headless UI tests on tui's test screen, against the demo data
npm run typecheck
npm run build             # an executable for this machine, in dist/ (needs Bun)
npm run build:all         # every platform
```

### Screenshots

`npm run screenshots` redraws the pictures above from the app itself: it runs the demo headless, records the screens, and writes each one as an SVG in `docs/` (`docs/demo.svg` is the animated one). It needs the network for the crests. Run it after a change to how the app looks.

### Releasing

On an up-to-date `main` with a clean tree, run:

```sh
npm run release -- --dry-run   # preview the version, CHANGELOG section and tag message
npm run release                # do it (add patch, minor, major or 1.4.0 to choose the version)
```

The script picks the version from the commits since the last tag (`feat:` is minor, `fix:` and others are patch, `!` or `BREAKING CHANGE:` is major). It runs the format check, type check and tests, then writes the CHANGELOG section, bumps `package.json`, commits `chore(release): X.Y.Z`, makes an annotated tag, and pushes both. The notes come from what you wrote under `## [Unreleased]` in `CHANGELOG.md`, or, if that's empty, from the `feat`, `fix`, `perf`, `refactor` and `revert` commit subjects. `--summary "..."` sets the tag's one-line summary (and the notes' intro when they're generated).

The tag starts the [release workflow](.github/workflows/release.yml). It checks that the tag matches `package.json`, builds every platform on its own OS, smoke-tests the executables, and publishes them with checksums. The release notes are the version's CHANGELOG section, which is also what `soccer update` shows users. See [AGENTS.md](AGENTS.md) for how the code fits together.

## License

MIT
