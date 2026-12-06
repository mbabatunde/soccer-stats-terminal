# ⚽ soccer-stats-terminal

Live European football in your terminal: scores that update as you watch, and a match centre with animated stats, a timeline, lineups on a pitch, shot maps, commentary and league tables. Built with [tui](https://tui-sdk.dev/).

[![CI](https://github.com/mbabatunde/soccer-stats-terminal/actions/workflows/ci.yml/badge.svg)](https://github.com/mbabatunde/soccer-stats-terminal/actions/workflows/ci.yml)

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

| System | File |
| --- | --- |
| macOS, Apple silicon | `soccer-darwin-arm64` |
| macOS, Intel | `soccer-darwin-x64` |
| Linux x64 | `soccer-linux-x64` |
| Linux ARM64 (Raspberry Pi 4/5, Graviton) | `soccer-linux-arm64` |
| Alpine / musl, x64 or ARM64 | `soccer-linux-x64-musl`, `soccer-linux-arm64-musl` |
| Windows x64 (and ARM through emulation) | `soccer-windows-x64.exe` |

**From source** (macOS and Linux, needs Node.js 24 or later):

```sh
git clone https://github.com/mbabatunde/soccer-stats-terminal.git
cd soccer-stats-terminal
npm install
npm start            # or `npm link` for a global `soccer` command
```

</details>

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
```

### Flags

| Flag | What it does |
| --- | --- |
| `-l, --league <names>` | Competitions, comma-separated: `epl`, `laliga`, `bundesliga`, `seriea`, `ligue1`, `ucl`, `uel`, `uecl`, `eredivisie`, `primeira`, `championship`, `spfl`… or `all`. `--leagues` lists them. |
| `-d, --date <when>` | `today`, `yesterday`, `tomorrow`, `2026-12-06`, or `+3` / `-1` days |
| `--live` | Only matches being played now |
| `-t, --team <name>` | Only matches with a matching team |
| `-m, --match <id>` | Open a match centre directly (`--list` shows the ids) |
| `--tab <name>` | Match centre tab: `overview`, `stats`, `timeline`, `lineups`, `shots`, `commentary`, `table` |
| `-s, --standings` | Open the league table of the first `--league` |
| `--list` / `--json` | Print plain text or JSON and exit |
| `-r, --refresh <sec>` | Seconds between live updates (default 15, minimum 5) |
| `--no-images` / `--no-animations` / `--no-mouse` | Turn off crests, motion, or mouse capture |
| `--bell` | Ring the terminal bell on goals and red cards |
| `--demo` | Simulated data, for when nothing is on |

### Keys

| Where | Keys |
| --- | --- |
| Scores | `↑` `↓` / `j` `k` move · `⏎` open · `←` `→` / `[` `]` change day · `t` today · `Tab` switch between competitions and matches · `/` search · `l` live only · `s` standings |
| Match centre | `←` `→` or `1`–`7` switch tab · `↑` `↓` `PgUp` `PgDn` scroll · `o` open in browser · `s` standings · `Esc` back |
| Standings | `↑` `↓` move · `←` `→` change competition · `Esc` back |
| Anywhere | `r` refresh · `?` help · `q` / `Ctrl+C` quit |

You can also click matches and competitions, and scroll with the wheel. To select text while the mouse is on, hold Shift.

## What's live

- The scoreboard refreshes every 15 seconds while a match is live or about to start, and less often on quiet days. The header counts down to the next update.
- An open match centre refreshes its stats, events and commentary on the same interval. New commentary is marked **NEW**.
- Goals, red cards, kick-offs and full-times slide in as alerts. The scoring match's row flashes, and the stat bars spring to their new values.
- Club crests are drawn as real images in kitty and Ghostty, and as half-block characters elsewhere.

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

To release, bump `version` in `package.json` and push a `vX.Y.Z` tag. The [release workflow](.github/workflows/release.yml) builds every platform on its own OS, smoke-tests the executables, and publishes them with checksums. See [AGENTS.md](AGENTS.md) for how the code fits together.

## License

MIT
