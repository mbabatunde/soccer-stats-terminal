# AGENTS.md

A terminal app for live European soccer, built with [tui](https://tui-sdk.dev/) (npm `tui`, 0.2.x, experimental). It's TypeScript, run directly by Node 24+ with no build step, and compiled to standalone executables with Bun for releases.

## Commands

| Task | Command |
| --- | --- |
| Run from source | `npm start -- [flags]` (`bin/soccer` finds a Node 24+ even when the default `node` is older) |
| Try the live features offline | `npm run demo` |
| Tests | `npm test` (Node's test runner, `test/*.test.ts`) |
| Types | `npm run typecheck` |
| Print screens as text | `DATE=2026-12-05 node test/snapshot.ts enter 2 4` (keys after the script; `COLS`, `ROWS`, `LEAGUES`, `MATCH`, `IMAGES=1`) |
| Executable for this machine | `npm run build` (needs `bun`; output in `dist/`) |
| Release | bump `package.json` version, `git tag vX.Y.Z && git push --tags` |

Run `npm run typecheck && npm test` before you commit.

## Layout

```
src/main.ts         entry: calls cli.main
src/cli.ts          flags (node:util parseArgs), help, --list / --json output, then starts the app
src/app.ts          screens, global keys, the redraw clock; attach() wires state to a host
src/state.ts        the single mutable `state` object; polling, diffing, toasts, navigation actions
src/api.ts          ESPN client and the Provider interface; normalizes JSON into src/types.ts
src/demo.ts         a Provider with a scripted live match at 30x speed (used by --demo and tests)
src/logos.ts        crest download, disk cache, PNG decode (pngjs) into tui images
src/leagues.ts      competition catalog and alias resolution
src/ui.ts           palette, styled rows (Seg/Row), big digits, pitch drawing, color helpers
src/views/          chrome (header, footer, toasts, help), scores, match (7 tabs), standings
scripts/build.ts    Bun compile for each target; install.sh / install.ps1 fetch its outputs
test/               app.test.ts (headless UI and parsing tests), snapshot.ts (prints screens)
```

## How it works

- **Rendering:** `runApp({ view, keys })` calls `view(frame)` to redraw the whole screen from `state`. Nothing is retained between frames except component state, which is kept by `id`. Draw with `text`, `paint`, `drawRow` (styled runs) and `split` for layout.
- **Data flow:** `refreshScores` and `refreshDetail` in `state.ts` fetch through `state.options.provider`, diff old matches against new ones (`diffMatch`) to raise toasts and row flashes, then schedule their own next run: the `refresh` interval while a match is live or about to start, longer on quiet days. Each refresh carries a run counter, so a stale response is dropped.
- **Animation:** springs and transitions call `frame.animate()` while they move. Beyond that, a 200 ms interval in `startApp` redraws while something pulses, and every second for the countdowns. `--no-animations` sets motion to finished at once.
- **Providers:** add a data source by implementing `Provider` (`scoreboard`, `detail`, `standings`) and returning the types in `src/types.ts`. Views never see raw API JSON.

## tui gotchas (read before changing views or keys)

- **Focus order:** the first focusable part drawn takes the focus, so the body draws before the header and the match list before the sidebar. To move focus in code, set `frame.focused = "<root id>/<part>"`, for example `"matches/content"` or `"search/field"`. That field is internal and undocumented, so check it still works after upgrading `tui`.
- **Key routing:** keys go to the focused part first, and only reach `keys()` in `app.ts` if that part didn't take them. `Listbox` and `Table` have typeahead that eats letters matching item labels. That's why Listbox items use empty labels and number-first values (`"0|all"`, match ids), so letter shortcuts still reach the app. Keep it that way, or shortcuts break while a list has focus.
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

`test/app.test.ts` runs the real `view` and `keys` in `createTestApp` against the demo provider. To test a goal, it moves the demo clock with `resetDemo(Date.now() - ms)` and then calls `refreshScores()`. When you add a feature, add a test that presses keys and asserts on `t.screen()` text or `state`. Use `until(t, text)` for anything async. The tests run one at a time and share one app.

## Releasing

`.github/workflows/release.yml` runs on `v*` tags. It builds Linux targets (glibc and musl, x64 and arm64) on Ubuntu, macOS targets (ad-hoc signed) on macOS, and Windows on Windows. Each job smoke-tests its native binary with `--version` and `--demo --list`, and the release job publishes everything with `SHA256SUMS`. The installers download `releases/latest/download/soccer-<os>-<arch>[-musl][.exe]`: keep those asset names stable.
