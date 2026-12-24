# Developing GrabThat

How to run, check and find your way around the code. [PRD.md](../PRD.md) has the requirements and design decisions.

## Run

```bash
export PATH="/opt/homebrew/opt/rustup/bin:$PATH"   # rustup from Homebrew is keg-only
npm install
npm run tauri dev
```

The first capture asks for **Screen Recording** permission. In dev mode, macOS gives that permission to the app that launched the build (your terminal), not to GrabThat. After granting it, restart the dev command.

Quit the installed `/Applications/GrabThat.app` while the dev build runs: both register the same hotkeys.

## Checks

```bash
npx svelte-check --tsconfig ./tsconfig.json   # must be 0 errors, 0 warnings
```

```bash
npm test                                      # node --test; needs Node 22.6+ (runs .ts directly)
```

```bash
cd src-tauri && cargo clippy --all-targets && cargo test   # no warnings
```

Run svelte-check before starting `tauri dev`, not while it runs: it regenerates SvelteKit's files, and a dev app that reloads at that moment leaves its windows half-loaded until it's restarted.

GitHub runs the same checks on every pull request and every change to `main`, and builds the app from `main` ([mac.yml](../.github/workflows/mac.yml)). The finished build is on the run's page under **Actions**, as `GrabThat-test-build`, for 14 days. It's for trying out, not for releasing: it isn't signed with a certificate, so macOS asks for its permissions again with every build. The Rust version is fixed in that file; raise it there when you update your own.

## Making a release

```bash
rustup target add x86_64-apple-darwin   # once
scripts/release.sh
```

This builds one app for Apple silicon and Intel, and puts the disk image and the libraries' licenses in `dist/`. It stops if the app contains your home folder's path. Set `SIGN` to the name of your signing certificate, or `SIGN=-` if you have none. Set the version in `src-tauri/tauri.conf.json` first.

The disk image's window (background, icon places) is in `design/dmg`. To try a change without building the app again: `scripts/dmg.sh /Applications/GrabThat.app test.dmg`.

The app isn't notarized by Apple, so people allow it once in System Settings (see the README).

## Layout

### Rust (`src-tauri/src/`)

| Path | What |
|---|---|
| `lib.rs` | App entry: plugins, the global-shortcut handler, managed state, the command list, setup |
| `commands/` | Every Tauri command, by area: `capture.rs`, `editor.rs`, `library.rs`, `settings.rs` |
| `windows.rs` | Settings, About and Library windows; the hidden windows made at launch (`floating_panel`) |
| `actions.rs`, `tray.rs` | Capture actions shared by hotkeys and menus; the tray and its menu events |
| `capture/` | Capture flow: `screen.rs` (displays, grabbing, permission), `region.rs` (region, window and screen, Grab Text), `timed.rs`, `deliver.rs` (clipboard, saving, library), `card.rs` (the corner card and its hover watcher), `pin.rs` |
| `sck.rs` | ScreenCaptureKit capture with a cached display list |
| `scroll.rs`, `stitch.rs` | Scrolling capture and the frame stitcher |
| `editor.rs` | Editor window state, recent captures, `.grabthat` projects, export |
| `library.rs` | Library database (SQLite + FTS5), thumbnails, background OCR, search, migrations |
| `ocr.rs`, `redact.rs` | Apple Vision text recognition; smart redact's patterns |
| `macos.rs` | Window levels, the overlay's frame lock, cursor location, front-app focus, permission checks |
| `settings.rs`, `shortcuts.rs`, `login.rs`, `menu.rs` | Settings file, global shortcuts, open at login, the Mac menu bar |
| `update.rs` | Asks GitHub for the latest version and tells the windows and menu. Try the notice with `GRABTHAT_FAKE_UPDATE=0.9.0 npm run tauri dev` |
| `pasted.rs`, `stamps.rs`, `dragout.rs`, `rename.rs`, `util.rs` | Pasted images, the user's own stamps, dragging files out, the Snapmark → GrabThat move, shared helpers |

### Web UI (`src/`)

| Path | What |
|---|---|
| `routes/+page.svelte` | One route; each window picks its view by label |
| `lib/Overlay.svelte`, `lib/selection.ts` | Region selection UI and its geometry |
| `lib/Card.svelte`, `lib/Pin.svelte` | After-capture card and pinned captures |
| `lib/Library.svelte`, `lib/library.ts` | Library window; its date grouping and search snippets |
| `lib/Settings.svelte`, `lib/accelerator.ts` | Settings and first-run welcome; shortcut recording |
| `lib/Editor.svelte` | The editor's coordinator: stage, window events, layout |
| `lib/editor/` | The editor's parts: `session` (document and undo), `scene` (drawing), `viewport`, `pointer`, `keymap`, `persistence` (autosave, projects, loading), `areaTool`, `redactScan`, `render.ts`, `redact.ts`, `doc.ts`, plus panels (`SidePanel`, `ToolPanel`, `ImagePanel`, `props/`) and `RecentTray`, `SmartRedact`, `TextOverlay`, `TallMap` |
| `lib/events.ts`, `lib/blobUrl.ts`, `lib/pillScroll.ts` | Shared helpers: Tauri event listeners, PNG blob URLs, fading scroll bars |
| `tests/` | Node tests for redaction, undo history, selection geometry, library dates, shortcuts and more |

## Security

- A strict content security policy (`tauri.conf.json`): scripts only from the app, images only from the app, `asset:` and `blob:`/`data:` URLs. Anything it blocks is logged as `[csp]` in the dev terminal.
- Window permissions are split: `capabilities/default.json` for Settings, About, the editor and the library; `capabilities/capture-tools.json` for the overlay, card, countdown, frame, scrolling panel and pins.
- Opened `.grabthat` files are size-limited per entry; redactions are flattened into exported pixels.

## Capture performance (M1, dev build, 2940×1912 display)

| Step | Time |
|---|---|
| ScreenCaptureKit screenshot | 88–155 ms |
| Pixel conversion | 9–14 ms |
| Display list | 0 ms (cached at launch, refreshed after each capture) |
| **Hotkey → overlay visible** | **128–260 ms** (target < 300 ms) |
| Full screen → clipboard | 137–206 ms |

Capture uses ScreenCaptureKit (`src-tauri/src/sck.rs`), with xcap's CoreGraphics path as a fallback. The overlay gets the frozen screen as raw RGBA, so it isn't encoded. Cropping, the clipboard and saving run off the main thread, after the overlay has closed.
