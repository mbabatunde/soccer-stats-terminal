# AGENTS.md

A terminal app for live European soccer, built with [tui](https://tui-sdk.dev/) (npm `tui`, 0.2.x, experimental). It's TypeScript, run directly by Node 24+ with no build step, and compiled to standalone executables with Bun for releases.

## Commands

| Task                          | Command                                                                                                                                                                                                                       |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run from source               | `npm start -- [flags]` (`bin/soccer` finds a Node 24+ even when the default `node` is older)                                                                                                                                  |
| Try the live features offline | `npm run demo`                                                                                                                                                                                                                |
| Tests                         | `npm test` (Node's test runner, `test/*.test.ts`)                                                                                                                                                                             |
| Format                        | `npm run format` (`npm run format:check` to only check)                                                                                                                                                                       |
| Types                         | `npm run typecheck`                                                                                                                                                                                                           |
| Print screens as text         | `DATE=2026-12-05 node test/snapshot.ts enter 2 4` (keys after the script, `--demo` for demo data, `type:text` to type; env `COLS`, `ROWS`, `LEAGUES`, `MATCH`, `IMAGES=hd`, `CONTRAST=1`, `EMOJI=0`, `FAV=team`, `MINIMAL=1`) |
| Executable for this machine   | `npm run build` (needs `bun`; output in `dist/`)                                                                                                                                                                              |
| Release                       | `npm run release -- --dry-run` to preview, then `npm run release [-- patch\|minor\|major\|X.Y.Z]`                                                                                                                             |

Run `npm run format && npm run typecheck && npm test` before you commit. Formatting is [oxfmt](https://oxc.rs/docs/guide/usage/formatter) with the settings in `.oxfmtrc.json`, and CI fails on unformatted files.

## Layout

```
src/main.ts         entry: calls cli.main
src/cli.ts          flags (node:util parseArgs), help, --list / --json / --export output, then starts the app
src/app.ts          screens, global keys and shortcuts, the export chooser, the redraw clock; attach() wires state to a host
src/state.ts        the single mutable `state` object; polling, diffing, toasts, navigation actions
src/api.ts          ESPN client and the Provider interface; normalizes JSON into src/types.ts
src/demo.ts         a Provider with a scripted live match at 30x speed (used by --demo and tests)
src/logos.ts        crest download, disk cache, PNG decode (pngjs); drawCrest picks kitty images or its own quadrant renderer
src/export.ts       matches, standings and match detail as tables (Sheet); CSV writer; saveExport picks file names
src/xlsx.ts         a dependency-free .xlsx writer (OOXML parts in a zip built with zlib)
src/replay.ts       highlight replay: moments built from shots and the timeline, and the playback clock (views/replay.ts draws it)
src/update.ts       `soccer update`: latest release from GitHub, checksum-verified swap of the executable, daily "update available" check
src/config.ts       followed teams, saved as JSON in the user's config folder (SOCCER_CONFIG overrides the path)
src/leagues.ts      competition catalog and alias resolution
src/ui.ts           palette (setLook: high contrast, emoji or plain glyphs), solidify, styled rows, big digits, pitch, colors
src/views/          chrome (header, footer, toasts, help), scores, match (7 tabs), standings, palette (Ctrl+K / :),
                    minimal (--minimal / m: scores, match, header), replay (p), score (rolling block digits)
scripts/build.ts    Bun compile for each target (bakes in SOCCER_TARGET for updates); install.sh / install.ps1 fetch its outputs
scripts/screenshots.ts  draws the README's SVG screenshots and animated demo from the headless app (npm run screenshots)
scripts/release.ts  cuts a release: CHANGELOG section, version bump, commit, annotated tag, push (bin/release runs it on Node 24+)
test/               app.test.ts (headless UI and parsing tests), snapshot.ts (prints screens)
```

## How it works

- **Rendering:** `runApp({ view, keys })` calls `view(frame)` to redraw the whole screen from `state`. Nothing is retained between frames except component state, which is kept by `id`. Draw with `text`, `paint`, `drawRow` (styled runs) and `split` for layout.
- **Data flow:** `refreshScores` and `refreshDetail` in `state.ts` fetch through `state.options.provider`, diff old matches against new ones (`diffMatch`) to raise toasts and row flashes, then schedule their own next run: the `refresh` interval while a match is live or about to start, longer on quiet days. Each refresh carries a run counter, so a stale response is dropped.
- **Animation:** springs and transitions call `frame.animate()` while they move. Beyond that, a 200 ms interval in `startApp` redraws while something pulses, and every second for the countdowns. `--no-animations` sets motion to finished at once.
- **Look:** `setLook` in `ui.ts` swaps the shared `palette`, `S`, `theme` and glyphs (`G`, `flagOf`) in place, so views read them at draw time and never cache colors or emoji. `solidify(frame)` runs last in `view` and gives every cell that still has the terminal's default colors the app's own, so the app reads the same on light terminal themes.
- **Minimal view:** `state.minimal` picks the minimal views in `view()`; they reuse the full view's component ids (`matches`, the standings table), so focus and keys work the same in both.
- **Replay:** `replay.ts` keeps its own clock (`tick` on every frame while open, capped at 250 ms a step), so playback speed doesn't depend on the frame rate. While a replay is open, `keys()` sends every key to `replayKeys` first.
- **Crests:** `drawCrest` uses tui's `drawImage` only when kitty graphics are on (`--images kitty`, or `auto` in kitty and Ghostty). Otherwise it draws quadrant characters itself: two colors per cell from a 2×2 grid, picked from linear-light averages with a light sharpen, cached per size and background.
- **Export:** `export.ts` turns data into `Sheet`s once, and both writers use them, so a new column goes in one place. Number cells stay numbers in both formats.
- **Providers:** add a data source by implementing `Provider` (`scoreboard`, `detail`, `standings`) and returning the types in `src/types.ts`. Views never see raw API JSON.

## tui gotchas (read before changing views or keys)

- **Focus order:** the first focusable part drawn takes the focus, so the body draws before the header and the match list before the sidebar. To move focus in code, set `frame.focused = "<root id>/<part>"`, for example `"matches/content"` or `"search/field"`. That field is internal and undocumented, so check it still works after upgrading `tui`.
- **Key routing:** keys go to the focused part first, and only reach `keys()` in `app.ts` if that part didn't take them. `Listbox` and `Table` have typeahead that eats letters matching item labels. An empty label falls back to the value, so Listbox items use the label `"▸"`, which nobody types, so letters and the 0-9 shortcuts still reach the app. Keep it that way, or shortcuts break while a list has focus.
- **Overlays:** the go-to palette and export chooser are drawn after the screen, and `keys()` routes every key to them first while they're open. The palette takes the focus (`"palette/field"`) and gives it back from `state.palette.returnFocus`.
- **Scrolling:** on the match screen the `Tabs` keep the focus. Up/Down are forwarded from `keys()` to the open tab's `ScrollArea` through the exported `scrollApi`.
- **Unchanged selections fire too:** `onValueChange` runs even when the value doesn't change (Enter on the same row reopens it). The app relies on this.
- **Draw-before-attach:** `createTestApp` and `runApp` draw once before `attach()` runs, so `view` returns early while `state.options` is null.

## Conventions

- Node runs the `.ts` files directly, so use only erasable TypeScript: no `enum`, `namespace` or parameter properties. Write `import type` for types and keep the `.ts` extensions in relative imports. `tsconfig.json` enforces this (`erasableSyntaxOnly`, `verbatimModuleSyntax`).
- Colors are `` `#${string}` `` (tui's `Color`). A plain `string` won't type-check, so use the `Hex` type from `ui.ts`.
- Static JSON imports only (`import pkg from "../package.json" with { type: "json" }`). Bun-compiled binaries have no files on disk to read at runtime.
- Comments say why, not what, and sit in plain sentences above the code.
- The ESPN API is unofficial: read its fields defensively (`?.`, `num()`, defaults) in `api.ts` only.

## Testing

`test/app.test.ts` runs the real `view` and `keys` in `createTestApp` against the demo provider. To test a goal, it moves the demo clock with `resetDemo(Date.now() - ms)` and then calls `refreshScores()`. When you add a feature, add a test that presses keys and asserts on `t.screen()` text or `state`. Use `until(t, text)` for anything async. The tests run one at a time and share one app. Saves and the followed-teams file go to a temporary folder (`exportDir`, `SOCCER_CONFIG`), never the user's own.

## Releasing

`npm run release` (scripts/release.ts) writes the CHANGELOG section from `## [Unreleased]` or from conventional commit subjects, bumps the version, commits, tags and pushes. Use conventional commits (`feat:`, `fix:`, `perf:`…) so its notes and version bump come out right.

`.github/workflows/release.yml` runs on `v*` tags. It fails if the tag doesn't match `package.json`, and publishes the version's CHANGELOG section as the release notes. It builds Linux targets (glibc and musl, x64 and arm64) on Ubuntu, macOS targets (ad-hoc signed) on macOS, and Windows on Windows. Each job smoke-tests its native binary with `--version`, `--demo --list` and `update --check` (which must not say "from source", proving the target was baked in), and the release job publishes everything with `SHA256SUMS`. The installers download `releases/latest/download/soccer-<os>-<arch>[-musl][.exe]`: keep those asset names stable, and `soccer update` relies on them and on `SHA256SUMS` too.
