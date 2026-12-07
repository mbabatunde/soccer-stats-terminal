# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.2.0] - 2026-12-06

A minimal view, highlight replays in the terminal, and updates with one command. Thanks to [@mbabatunde](https://github.com/mbabatunde) for the ideas and direction.

### Added

- **Minimal view:** `--minimal`, or `m` at any time. One line a match, a match screen that's mostly the score with three stat bars, and a compact table. Lines fade in, the digits roll over when a goal goes in, and the progress bar slides along.
- **Highlight replay:** `p` in a match (or on a highlighted match in the list) plays its key moments on a pitch. Shots fly from where they were struck to where they ended, goals flash the net and update the score, cards come up in the middle, and a timeline marks every moment. `g` switches between highlights, goals only and everything, and `-` `+` change the speed.
- `v` opens the match's ESPN video in your browser, when there is one.
- The full match centre's score now rolls over when it changes, too.
- `soccer update` installs the latest release in place, after checking its checksum, and shows what's new. `soccer update --check` only says whether there's one.
- The app mentions a newer release when it starts, at most once a day. `SOCCER_NO_UPDATE_CHECK=1` turns that off.
- `npm run release` for maintainers: it runs the checks, writes the CHANGELOG section, bumps the version, and commits, tags and pushes in one step. GitHub releases now use the CHANGELOG section as their notes.

## [1.1.0] - 2026-12-06

Shortcuts, clearer crests, easier reading, and Excel and CSV exports. Thanks to [@mbabatunde](https://github.com/mbabatunde) for the ideas and direction.

### Added

- **Save game data as Excel or CSV.** Press `e` anywhere, then `x` (Excel), `c` (CSV) or `b` (both). The app saves what you're looking at to `~/Downloads`:
  - **Scores:** one row per match.
  - **Match:** a workbook with a sheet each for the summary, stats, events, lineups, shots, commentary and league table.
  - **Standings:** the league table.

  Workbooks have a bold, frozen header row, filters, sized columns and real numbers. CSV files are UTF-8 with a header row, one file per table.

- `--export <xlsx|csv|both>` and `--out <path>` save the same data from a script, with `--match`, `--standings` or the scoreboard filters.
- **Go to anything:** `:` or `Ctrl+K` opens a search for screens, competitions, league tables, matches and teams.
- **Shortcuts:**
  - **Anywhere:** `h` today's scores, `n` next live match.
  - **Scores:** `0`–`9` pick a competition.
  - **Match centre:** `[` `]` previous / next match.
  - **Standings:** `1`–`9` change competition.
- **Follow teams:** `f` / `F` in a match centre, or `--fav arsenal,barcelona`. Followed teams are marked ★, have a "My teams" filter (`f` on the scores screen), and are saved between runs.
- `--high-contrast` for a black background, pure white text and brighter colors.
- `--no-emoji` for plain symbols in place of emoji flags, cards and the ball.
- `--images <auto|kitty|hd|blocks|off>` to choose how crests are drawn, and `--colors <truecolor|256|16>` to override color detection.
- A "Fonts and legibility" section in the README.

### Changed

- **Clearer crests:** outside kitty and Ghostty, crests use quarter-block characters with twice the detail of half blocks, smoothed edges and a light sharpen. They're drawn larger, from 200 px sources.
- **Easier reading:**
  - Higher-contrast colors throughout.
  - The app fills the whole screen with its own background, so it looks the same on light terminal themes.
  - Scores use larger 5-row block digits.
- The help screen lists every shortcut, in two columns on wide windows.
- The code is formatted with [oxfmt](https://oxc.rs/docs/guide/usage/formatter), and CI checks it.

### Fixed

- Piping output into a command that stops reading early, like `soccer --list | head`, no longer crashes.
- Number keys reach the app's shortcuts when a list has the focus, instead of being taken by the list's type-to-find.

## [1.0.0] - 2026-12-06

The first release, by [@mbabatunde](https://github.com/mbabatunde).

### Added

- Live scores across 14 European competitions from ESPN's public API, refreshed every 15 seconds while matches are on.
- A match centre with seven tabs: overview, stats, timeline, lineups on a pitch, shot map, commentary and league table.
- League tables, goal and red-card alerts, flashing rows and animated stat bars.
- Club crests as images in kitty and Ghostty, and as block characters elsewhere.
- `--list` and `--json` output for scripts, plus `--demo` with a simulated live match.
- Standalone executables for macOS, Linux (glibc and musl) and Windows, with install scripts.

[Unreleased]: https://github.com/mbabatunde/soccer-stats-terminal/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/mbabatunde/soccer-stats-terminal/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/mbabatunde/soccer-stats-terminal/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/mbabatunde/soccer-stats-terminal/releases/tag/v1.0.0
