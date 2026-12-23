# GrabThat — Product Requirements Document

| | |
|---|---|
| **Status** | Draft v0.1 |
| **Owner** | QuesadillaZilla |
| **Last updated** | 2026-12-20 (design decisions added) |
| **Working name** | GrabThat (placeholder; not yet checked for conflicts) |

---

## 1. Summary

GrabThat is a cross-platform screen capture and annotation app. It is a full replacement for commercial tools such as Snagit. It runs in the menu bar or system tray. It captures images and video of the screen, opens them in an annotation editor, keeps a searchable library of everything captured, and exports or shares the results.

It is built with **Tauri 2**:
- a **Rust core** for capture, recording, encoding, OCR, hotkeys, storage and export
- a **TypeScript web frontend** for the editor and library UI

**Target platforms:**
- macOS first (14 Sonoma and later)
- then Windows 10/11
- Linux on a best-effort basis

## 2. Problem

- The tools built into each OS are limited. macOS's ⌘⇧4 and the Windows Snipping Tool offer little or no annotation, no scrolling capture, no library and no search.
- Snagit is the standard, but it's paid, closed and heavy. It's also tied to TechSmith's ecosystem and update cadence.
- Free alternatives (Shottr, Flameshot, ShareX, CleanShot) are split by platform, or strong at capture but weak at editing, or the reverse.

**Goal:** one fast, private, keyboard-driven tool covering the whole workflow (capture → annotate → find later → share) on every desktop OS.

## 3. Goals & Non-goals

### Goals
1. Capture any region, window or screen in **under 300 ms** from the hotkey press to the selection overlay.
2. Provide an annotation editor good enough that users never need to open another image editor to mark up a screenshot.
3. Make every capture findable later through full-text search of the text inside the image (OCR).
4. Record screen video with audio, trim it, and export it as MP4 or GIF.
5. Work entirely offline, keeping all data local by default.
6. Use one codebase for macOS, Windows and Linux.

### Non-goals (v1)
- A full video editor (multi-track timelines, transitions). We provide trimming and basic cuts only.
- Real-time collaboration or multiplayer annotation.
- A hosted cloud service of our own. Sharing uses the user's own targets (S3, Dropbox, etc.) in a later phase.
- Mobile apps.
- Vector illustration features beyond annotation (pen-tool paths, boolean ops).

## 4. Target users

| Persona | Needs |
|---|---|
| **Support / Ops** | Fast annotated screenshots for tickets and docs, numbered steps, blur for customer data |
| **Engineers** | Capture bugs with a recording plus console text, copy text out of images, paste into GitHub, Jira or Slack |
| **Designers / PMs** | Mark up UI, use consistent annotation styles, capture long pages for review |
| **Writers / trainers** | Step-by-step guides, templates and consistent branding across many screenshots |

## 5. User stories (top)

1. As a user, I press a hotkey, drag a region, and the image goes straight to my clipboard.
2. As a user, I capture a region and it opens in the editor, where I add an arrow and text and press ⌘C to copy the result.
3. As a user, I blur an email address in a screenshot before sharing it.
4. As a user, I add numbered step markers (1, 2, 3…) that renumber automatically when I delete one.
5. As a user, I capture an entire scrolling web page or document as one tall image.
6. As a user, I search "invoice 4417" and find a screenshot from last week that contains that text.
7. As a user, I record a window with my mic, trim the ends, and export a GIF under 10 MB.
8. As a user, I copy all the text out of a screenshot (OCR) with one click.
9. As a user, I save my favourite arrow and text styles as presets and reuse them.
10. As a user, I set a 5-second delay so I can open a menu before the capture happens.

## 6. Functional requirements

Priority: **P0** = MVP must have · **P1** = v1.0 · **P2** = later.

### 6.1 App shell
| ID | Requirement | Pri |
|---|---|---|
| SH-1 | Menu bar (macOS) / tray (Windows, Linux) icon with a **native** OS menu: capture actions, a Recent Captures submenu, Library, Settings, Quit (see §9.1) | P0 |
| SH-2 | Global hotkeys, user-configurable, with conflict detection | P0 |
| SH-3 | Launch at login | P0 |
| SH-4 | First-run onboarding that requests the Screen Recording, Microphone and Accessibility permissions, explains why, and links to OS settings | P0 |
| SH-5 | Preferences window (hotkeys, save location, file format, after-capture action, theme) | P0 |
| SH-6 | Auto-update (Tauri updater, signed) | P1 |
| SH-7 | Light/dark theme follows the OS | P0 |

### 6.2 Image capture
| ID | Requirement | Pri |
|---|---|---|
| IC-1 | Region capture with a crosshair overlay on all displays | P0 |
| IC-2 | Overlay shows a magnifier loupe, pixel coordinates and selection W×H | P0 |
| IC-3 | Adjust **during** the drag: hold Space to move the selection, hold ⇧ for a square, arrow keys nudge. No handles after release (see §9.1) | P0 |
| IC-4 | Window capture: hover to highlight a window, click to capture, with an optional shadow and transparent background (macOS) | P0 |
| IC-5 | Full-screen capture (current display or all displays) | P0 |
| IC-6 | Retina/HiDPI: capture at native pixel density, with an option to downscale to 1x | P0 |
| IC-7 | After-capture action, configurable. **Default: copy instantly and show a corner card** (Edit / Save / Pin, drag-out preview, fades after 5 s, hover keeps it). Other options: show toolbar first / open the editor / save to folder | P0 |
| IC-8 | Repeat the last region | P1 |
| IC-9 | Timed capture (3/5/10 s or custom), with a countdown | P1 |
| IC-10 | Scrolling capture: auto-scroll the target and stitch frames, with manual-scroll fallback mode | P1 |
| IC-11 | Freeze the screen during selection, so menus and tooltips can be captured | P1 |
| IC-15 | Capture-mode switcher on the overlay (Region / Window / Screen / Text / Record), so one hotkey reaches every mode | P1 |
| IC-12 | Fixed-size region presets (e.g. 1280×720) | P1 |
| IC-13 | Capture the cursor (optional) | P1 |
| IC-14 | Panoramic / multi-region capture | P2 |

### 6.3 Annotation editor
| ID | Requirement | Pri |
|---|---|---|
| ED-1 | Canvas with zoom (fit, 100%, pinch/scroll), pan and HiDPI rendering | P0 |
| ED-2 | **Arrow** tool: straight and curved, with head styles, thickness and colour | P0 |
| ED-3 | **Shape** tools: rectangle, rounded rectangle, ellipse, line, with fill/stroke and opacity | P0 |
| ED-4 | **Text** tool: font, size, colour, background/outline, inline editing | P0 |
| ED-5 | **Callout** tool: speech-bubble text box with a pointer | P0 |
| ED-6 | **Highlighter** (semi-transparent marker) and freehand **pen** | P0 |
| ED-7 | **Blur / pixelate** region (destructive on export, non-destructive while editing) | P0 |
| ED-8 | **Step** tool: auto-numbered badges that renumber when one is deleted or reordered | P0 |
| ED-9 | **Crop**, **resize image** and **canvas padding/background** | P0 |
| ED-10 | Select, move, resize, rotate, delete, duplicate and z-order every annotation | P0 |
| ED-11 | Unlimited undo/redo | P0 |
| ED-12 | Copy (⌘C) the flattened image to the clipboard; drag it out of the editor into other apps | P0 |
| ED-13 | Annotations stay editable after saving (project file format, see §8) | P0 |
| ED-14 | **Spotlight / magnify** tool (dim everything except a region; zoomed inset) | P1 |
| ED-15 | **Stamps**: emoji, icons, checkmarks/crosses, custom images | P1 |
| ED-16 | **Cut out / remove section** (delete a horizontal or vertical strip and close the gap) | P1 |
| ED-17 | **Smart redact**: auto-detect emails, phone numbers and card numbers via OCR and offer to blur them | P1 |
| ED-18 | **Style presets**: save and apply named tool styles | P1 |
| ED-19 | Effects: border, drop shadow, torn edge, rounded corners | P1 |
| ED-20 | **Combine images** into one canvas | P2 |
| ED-21 | **Templates**: multi-image layouts for step-by-step guides | P2 |
| ED-22 | Simplify UI: replace text with blocks for clean mockups | P2 |

### 6.4 Text (OCR)
| ID | Requirement | Pri |
|---|---|---|
| OC-1 | Every capture is OCR'd in the background and indexed for search | P0 |
| OC-2 | "Grab text" capture mode: select a region and copy its text straight to the clipboard | P0 |
| OC-3 | In the editor, select text in the image and copy it | P1 |
| OC-4 | QR / barcode detection and decoding | P2 |

### 6.5 Library
| ID | Requirement | Pri |
|---|---|---|
| LB-1 | Grid of all captures, newest first, with thumbnails | P0 |
| LB-2 | Full-text search across OCR text, filename, tags and source app/window title | P0 |
| LB-3 | Filter by date, type (image/video), source app and tag | P1 |
| LB-4 | Tags and favourites | P1 |
| LB-5 | Retention rules (e.g. auto-delete unstarred items after N days) | P1 |
| LB-6 | Quick Look-style preview; open in the editor; reveal in Finder/Explorer | P0 |
| LB-7 | Import existing images into the library | P1 |

### 6.6 Video recording
| ID | Requirement | Pri |
|---|---|---|
| VR-1 | Record a region, window or full screen | P1 |
| VR-2 | Audio: microphone, system audio (macOS 13+ via ScreenCaptureKit; Windows WASAPI loopback), or both | P1 |
| VR-3 | Recording controls: pause/resume/stop, timer, mic level | P1 |
| VR-4 | Webcam overlay (picture-in-picture) | P2 |
| VR-5 | Show clicks and keystrokes overlay | P2 |
| VR-6 | Trim start/end and cut middle sections | P1 |
| VR-7 | Export MP4 (H.264/HEVC) and GIF (palette-optimised, FPS/size controls) | P1 |
| VR-8 | Hardware-accelerated encoding (VideoToolbox / Media Foundation) | P1 |
| VR-9 | Extract a frame from a video as an image into the editor | P2 |

### 6.7 Export & share
| ID | Requirement | Pri |
|---|---|---|
| EX-1 | Save as PNG, JPG (quality), WebP, PDF | P0 |
| EX-2 | Configurable filename template (`{date}_{time}_{app}`) and default folder | P0 |
| EX-3 | Copy the file path / copy the image | P0 |
| EX-4 | Native OS share sheet (macOS) | P1 |
| EX-5 | Upload targets: S3-compatible, Dropbox, Google Drive, custom HTTP endpoint; copy the link | P2 |
| EX-6 | Batch export from the library | P2 |

## 7. Non-functional requirements

| Area | Requirement |
|---|---|
| **Performance** | Hotkey → overlay visible < 300 ms; capture → editor open < 600 ms; editor stays at 60 fps with 200 annotations on a 5K image |
| **Resource use** | Idle RAM < 60 MB; idle CPU ≈ 0%; installer < 25 MB |
| **Privacy** | No telemetry by default; all data and OCR on-device; opt-in crash reporting only |
| **Reliability** | No capture is ever lost: the raw capture is written to disk before the editor opens; editor autosave |
| **Accessibility** | Full keyboard operation of the editor and library; screen-reader labels on all controls |
| **Security** | Signed and notarised builds; update signatures verified; uploads use OS keychain–stored credentials |
| **i18n** | UI strings externalised; English at launch |

## 8. Technical architecture

```
┌──────────────────────────── Tauri 2 app ─────────────────────────────┐
│                                                                      │
│  Frontend (TypeScript, Vite, Svelte or React)                        │
│   ├─ Capture overlay window (transparent, always-on-top, per display)│
│   ├─ Editor window   — Konva.js canvas, tool system, undo stack      │
│   ├─ Library window  — virtualised grid, search                      │
│   └─ Preferences / onboarding                                        │
│                         ▲  Tauri commands + events (IPC)             │
│  ───────────────────────┼─────────────────────────────────────────── │
│  Rust core (crates/)    ▼                                            │
│   ├─ capture     trait ScreenCapturer                                │
│   │    ├─ macos:   ScreenCaptureKit via objc2 / screencapturekit-rs  │
│   │    ├─ windows: Windows.Graphics.Capture (windows-rs)             │
│   │    └─ linux:   xdg-desktop-portal / PipeWire (+ X11 fallback)    │
│   ├─ record      frames → encoder (VideoToolbox / MF / ffmpeg)       │
│   ├─ stitch      scrolling capture: feature matching + overlap merge │
│   ├─ ocr         macOS Vision; Windows.Media.Ocr; Tesseract on Linux │
│   ├─ library     SQLite (rusqlite) + FTS5, thumbnails, file store    │
│   ├─ render      flatten annotations → final image (tiny-skia)       │
│   ├─ export      png/jpg/webp/pdf/gif/mp4 writers                    │
│   └─ platform    hotkeys (global-hotkey), tray, permissions, clipboard│
└──────────────────────────────────────────────────────────────────────┘
```

### Key decisions
- **Editor rendering in the web view; final export in Rust.** The frontend serialises the annotation document as JSON, and Rust renders the full-resolution output. This keeps export fast and identical across platforms, and means the same code can power headless and batch export.
- **Project format `.grabthat`.** A zip containing `original.png`, `annotations.json` (versioned schema) and `thumbnail.png`. Flattened exports are separate files.
- **Library storage:** `~/Library/Application Support/GrabThat/` (OS equivalents elsewhere). It holds originals, projects, thumbnails and `library.db`.
- **Capture overlay:** shows a frozen screenshot of each display in a borderless window, rather than a live transparent overlay. This makes it instant, allows freezing the screen, and matches what was captured pixel-for-pixel.
- **Frontend framework:** Svelte (smaller and faster) is preferred; React is acceptable. Decide in the spike (see §12).

### Rust crates (initial)
`tauri 2`, `tauri-plugin-global-shortcut`, `tauri-plugin-clipboard-manager`, `tauri-plugin-updater`, `tauri-plugin-autostart`, `objc2` + `objc2-screen-capture-kit` + `objc2-vision`, `windows` (windows-rs), `xcap` (fallback), `image`, `tiny-skia`, `rusqlite` (bundled, fts5), `serde`, `tokio`, `gifski` (GIF encoding), `printpdf`.

## 9. UX notes

- **Default hotkeys (macOS):**
  - ⌃⇧1 region
  - ⌃⇧2 window
  - ⌃⇧3 full screen
  - ⌃⇧4 grab text
  - ⌃⇧5 record
  - ⌃⇧L library

  These avoid clashing with the system ⌘⇧3/4/5 shortcuts, and all are remappable.
- **Editor toolbar shortcuts:**
  - A arrow
  - R rectangle
  - T text
  - B blur
  - N step
  - H highlight
  - C crop
  - V select
- **After-capture corner card:** releasing the mouse copies immediately; a card in the screen corner then offers Edit / Save / Pin (see §9.1). A toolbar-first mode is available as a preference.
- **Pin to screen:** float a capture as an always-on-top reference window (P1).

### 9.1 Design decisions (2026-12-20)

| Decision | Choice | Why |
|---|---|---|
| What releasing the mouse does | Copy instantly, then show a corner card (Edit / Save / Pin). "Show toolbar first" is a preference | The most common action, capture and paste, needs no extra click |
| Menu bar menu | Native OS menu in M1; revisit a custom panel with thumbnails after M2 | Native menus get keyboard, VoiceOver and dismiss behaviour for free, and Tauri tray menus can't show thumbnails |
| Adjusting a selection | During the drag only (Space move, ⇧ square, arrows nudge); no handles after release | Keeps release = capture, so no confirm step |

Prototype sources: [design/prototype](design/prototype).

## 10. Release plan

| Milestone | Scope | Exit criteria |
|---|---|---|
| **M0 — Spike** (1–2 wks) | Tauri skeleton, tray, hotkey, ScreenCaptureKit region capture to clipboard on macOS; decide on the frontend framework | Capture to clipboard works in a signed dev build |
| **M1 — MVP** | SH-1–5, IC-1–7, ED-1–13, OC-1–2, LB-1/2/6, EX-1–3 (macOS) | Daily-drivable on Mac; all P0 items done |
| **M2 — v0.9** | Scrolling + timed capture, smart redact, presets, effects, library tags/filters | All image-side P1 items done |
| **M3 — v1.0** | Video recording, trim, MP4/GIF export, auto-update; Windows port | P1 complete on macOS and Windows |
| **M4 — v1.x** | Linux, upload targets, templates, webcam, click overlay | Selected P2 items |

## 11. Success metrics

- Personal use: GrabThat fully replaces Snagit and the OS tools for 30 days.
- Capture latency p95 < 300 ms; editor open p95 < 600 ms (measured in-app, local only).
- OCR search finds the target capture within the top 3 results for > 90% of queries (manual test set).
- Zero lost captures (crash-safe write-ahead).

## 12. Risks & open questions

| Risk / question | Mitigation / next step |
|---|---|
| ScreenCaptureKit Rust bindings are immature | Spike in M0; fall back to a small Swift helper bridged via FFI if needed |
| Scrolling capture is hard to make reliable (sticky headers, lazy loading) | Start with manual-scroll stitching; add auto-scroll per app later |
| macOS permission UX (Screen Recording requires a signed bundle and an app restart) | Clear onboarding flow; detect and re-prompt |
| Web view canvas performance on 5K+ images | Render the base image as a downscaled preview tile; flatten at full resolution in Rust |
| System audio capture on Linux | Defer; Linux video ships without system audio at first |
| Svelte vs React for the frontend | Decide in M0 |
| Product name / trademark check | Before any public release |
| Licensing: personal-only, or open source (MIT/GPL)? | Decide before M1 |

## 13. Out of scope / future ideas
- AI features: auto-describe screenshots, generate step-by-step guides from a recording, natural-language search
- Browser extension for full-page DOM capture
- Team libraries and shared presets
