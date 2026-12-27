<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.png">
  <img src="docs/images/banner-light.png" alt="GrabThat. Grab that. Mark it up. Find it later." width="100%">
</picture>

<br>

**Open-source screenshot and annotation software for the Mac.**<br>
Capture anything on your screen, mark it up in seconds, and find it again by any word in it.

[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0-EC5E17)](LICENSE)
![Platform: macOS 14.5+](https://img.shields.io/badge/platform-macOS%2014.5%2B-1D1D1F)
![Built with Tauri, Rust and Svelte](https://img.shields.io/badge/built%20with-Tauri%20%C2%B7%20Rust%20%C2%B7%20Svelte-1E8CFF)

[Features](#features) · [Shortcuts](#shortcuts) · [Install](#install) · [Privacy](#privacy) · [Roadmap](#roadmap) · [Contributing](#contributing)

</div>

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/grab-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/grab-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/grab-dark.webp">
  <img src="docs/images/grab-light.webp" alt="Animation: the shortcut opens the capture screen, a chart is selected and adjusted, and the orange button copies it. A card in the corner says Copied, ready to paste" width="100%">
</picture>

## What is GrabThat?

GrabThat is a free screenshot tool for people who explain things with pictures: bug reports, how-to guides, design feedback, support replies, or a quick "look at this" to a colleague.

The screenshot tools built into a computer are fine for a plain picture. GrabThat covers what comes next:

- **Grab.** Capture an area, a window, the whole screen, or a page longer than your screen. It's on your clipboard right away.
- **Mark it up.** Add arrows, callouts, numbered steps and highlights, and hide what's private. Everything you add stays editable.
- **Find it later.** Every capture goes into a library you can search by the words in the picture.

It lives in your menu bar, works offline, and needs no account.

> [!NOTE]
> GrabThat is in active development (version 0.3.2). It runs on macOS today, and you can [download an early release](#install).

## New in 0.3

- **Lighter.** About half the memory while it waits in your menu bar, and about a third less with the Library open.
- **A smaller menu.** Everything sits in one row on top, and the name of what you're about to capture shows as you choose.
- **A clearer card.** It says when your capture is copied and ready to paste, takes up less of the screen, and its buttons work on the first click.
- **Updates you'll notice.** When a new version is out, the gear in the menu turns soft orange. Click it to see what's new.
- **Smoother all over** (0.3.1). The menu opens in one motion, a new capture glows for a moment, and the capture toolbar names a button only when you point at it.
- **Esc cancels a countdown** (0.3.1), even while you're using another app.
- **A steadier card** (0.3.2). It looks and works the same, but macOS now draws it directly, so there's no web page behind it to freeze.
- **A menu that belongs to its icon** (0.3.2). It comes out of the menu bar with an arrow, like the Mac's own, and is a little shorter.
- **Arrow keys that go the way they point** (0.3.2). Up climbs a pile of captures to older ones, and down comes back.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/update-dark.png">
  <img src="docs/images/update-light.png" alt="The menu bar panel with an update out: the gear has become a soft orange button that says Update" width="70%">
</picture>

## Features

### Capture

| Mode | What it does |
|---|---|
| **Region** | Drag over any part of a frozen screen, with a magnifier and exact pixel sizes |
| **Window** | Click a window to capture it cleanly, with or without its shadow, on a transparent background, even if something is in front of it |
| **Full screen** | The whole display at once |
| **Scrolling** | Scroll a long page or list, or let GrabThat scroll for you, and get one tall picture |
| **Timed** | A countdown first, of 3, 5 or 10 seconds, so you can open a menu or set the scene |
| **Grab Text** | Drag over text in an image, a video or an app, and copy it as real text |
| **Repeat** | Capture the same area as last time |

While you choose, press <kbd>Z</kbd> for an exact size such as 1280 × 720, <kbd>D</kbd> for a delay, or <kbd>P</kbd> to include the mouse pointer, which you can move or delete afterwards in the editor.

**One capture screen.** Press <kbd>⌃</kbd> <kbd>⇧</kbd> <kbd>1</kbd> and every kind of capture is on one bar, with the pointer, delay and exact size beside it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/capture-dark.png">
  <img src="docs/images/capture-light.png" alt="The capture screen: a browser window highlighted in blue, and a bar at the bottom with an orange capture button, three settings and five kinds of capture" width="100%">
</picture>

**Adjust before you capture.** Your selection stays when you let go. Pull its edges, move it or give it an exact size, then press the orange button.

**Give yourself a moment.** Set a delay of 3, 5 or 10 seconds, and the capture button counts down where you pressed it. That's time to open a menu, which would close if you clicked anywhere else. Press <kbd>esc</kbd> to cancel.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/countdown-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/countdown-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/countdown-dark.webp">
  <img src="docs/images/countdown-light.webp" alt="Animation: a selection with a 3 second delay. The controls fold into the orange button, which counts down while a menu is opened, and the capture includes the open menu" width="100%">
</picture>

**Your menu bar.** Click the GrabThat icon to choose what to capture, set the pointer and delay, and get to your newest captures, ready to copy, edit, pin or drag out. Right-click it for the full menu.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/menu-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/menu-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/menu-dark.webp">
  <img src="docs/images/menu-light.webp" alt="Animation: the menu bar panel drops out of its icon, the kinds of capture open around the orange button, the delay darkens it like a phase of the moon, and the pile of recent captures is flicked through" width="80%">
</picture>

After a capture, a small card appears in the corner with **Edit**, **Save** and **Pin**. You can drag the picture from the card straight into another app, or pin it so it floats on top while you work.

**Several at once.** Captures taken close together share one card as a pile. Scroll through it, press **Copy all** to copy them together, or drag the whole pile out.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/pile-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/pile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/pile-dark.webp">
  <img src="docs/images/pile-light.webp" alt="Animation: three windows are captured one after another and land on the card as a pile, which is scrolled through and then copied with Copy all" width="100%">
</picture>

**Grab Text.** Drag over text in a picture, a video or an app. It's read on your Mac and copied as real text, and a copy is kept in your Library.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/text-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/text-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/text-dark.webp">
  <img src="docs/images/text-light.webp" alt="Animation: six lines of a list are selected with Grab Text. A light passes over them on the card, and they come off as a slip of text, copied" width="100%">
</picture>

### Annotate

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/editor-dark.png">
  <img src="docs/images/editor-light.png" alt="The GrabThat editor: a dashboard marked up with numbered steps, an arrow, a callout, a highlight and scrambled email addresses" width="100%">
</picture>

| Tool | Good for |
|---|---|
| **Arrow** and **Line** | Pointing things out, straight or curved, with a choice of heads and line styles |
| **Text** and **Callout** | Notes, and speech bubbles that point at what you mean |
| **Step** | Numbered or lettered markers that count up by themselves |
| **Shape**, **Pen** and **Highlight** | Boxes, circles, freehand marks and highlighter strokes |
| **Stamp** | Checkmarks, warnings and emoji, plus stamps you make from your own images |
| **Spotlight** and **Magnify** | Dimming everything else, or enlarging a small detail |
| **Blur** | Scrambling, blurring or covering private details |
| **Crop** and **Cut** | Trimming the edges, or removing a strip from the middle and joining the two sides |
| **Select** | Lifting part of the image to move, copy or delete it |

**Quick Styles** give each tool a set of ready-made looks, and you can save your own. Captures also reopen with their annotations still editable, so you can fix a typo next week.

### Hide private details

Smart redact reads the capture and finds email addresses, phone numbers, card numbers, IP addresses and API keys. Check the list, then hide them all with one click.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/redact-dark.png">
  <img src="docs/images/redact-light.png" alt="Smart redact listing five email addresses it found in a capture, each outlined and ready to hide" width="100%">
</picture>

The default **Scramble** style replaces the area with random blocks, so the original can't be worked out from the picture you share.

> [!IMPORTANT]
> Automatic detection can miss things, so always look the image over before you share it. Share an exported picture, not a `.grabthat` project: projects keep the original capture so that you can go on editing.

### Make it presentable

Add a backdrop, rounded corners, a shadow, a border or a torn-paper edge, and set the output size.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/effects-dark.png">
  <img src="docs/images/effects-light.png" alt="The Image settings, with a purple backdrop, rounded corners and a shadow around a capture" width="100%">
</picture>

### Find it again

The library keeps every capture and reads the text in it. Search for a word you remember, or the title of the window it came from, or browse by date, app, tag or favorite. If you turn it on, captures of a browser keep the page's address too. Right-click a capture and choose **Get Info** to see where it came from. Text you grab is kept too, as text. You can import the screenshots you already have, too.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/library-dark.png">
  <img src="docs/images/library-light.png" alt="The GrabThat library, with captures grouped by day and a sidebar for the timeline, apps and tags" width="100%">
</picture>

### Share it

- **Copy** the finished image, **drag** it into another app, or use the Mac's **Share** menu.
- **Export** as PNG, JPEG, WebP or PDF, at full or standard resolution, with file names that follow your own pattern.
- **Save a project** (`.grabthat`) to keep everything editable or move it to another Mac.
- **No watermarks.** Nothing is ever added to your images.

GrabThat follows the Mac's light and dark modes, or you can choose one in Settings.

## Shortcuts

These work from any app, and you can change or turn off each one in Settings.

| Shortcut | Action |
|---|---|
| <kbd>⌃</kbd> <kbd>⇧</kbd> <kbd>1</kbd> | Open the capture screen |
| <kbd>⌃</kbd> <kbd>⇧</kbd> <kbd>R</kbd> | Repeat the last region |

On the capture screen, choose what to grab from the bar or with a key:

| Key | Action |
|---|---|
| <kbd>R</kbd> <kbd>W</kbd> <kbd>S</kbd> <kbd>L</kbd> <kbd>T</kbd> | Region, window, screen, scrolling or text |
| <kbd>P</kbd> <kbd>D</kbd> <kbd>Z</kbd> | Mouse pointer, delay or exact size |
| <kbd>↩</kbd> | Capture your selection, the front window, the screen or the exact size |
| <kbd>esc</kbd> | Let go of your selection, or close without capturing |

After you drag, your selection stays put: pull its edges or corners to resize it, or drag it to move it, then press the orange button. To capture as soon as you let go, turn off **Adjust before capturing** in Settings.

<details>
<summary><b>Editor shortcuts</b></summary>

<br>

| Key | Tool | Key | Tool |
|---|---|---|---|
| <kbd>V</kbd> | Move | <kbd>P</kbd> | Pen |
| <kbd>S</kbd> | Select | <kbd>H</kbd> | Highlight |
| <kbd>A</kbd> | Arrow | <kbd>B</kbd> | Blur |
| <kbd>L</kbd> | Line | <kbd>F</kbd> | Spotlight |
| <kbd>R</kbd> | Shape | <kbd>M</kbd> | Magnify |
| <kbd>T</kbd> | Text | <kbd>C</kbd> | Crop |
| <kbd>K</kbd> | Callout | <kbd>X</kbd> | Cut |
| <kbd>N</kbd> | Step | <kbd>I</kbd> | Stamp |

<kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>R</kbd> finds private details to hide.

</details>

## Install

GrabThat needs a Mac with Apple silicon (M1 or later) and macOS 14.5 or later. On an Intel Mac, [0.3.1](../../releases/tag/v0.3.1) is the last version that runs.

1. Download the `.dmg` file from the [latest release](../../releases/latest).
2. Open it and drag **GrabThat** into **Applications**.
3. Open GrabThat from Applications. macOS says it can't verify the app: click **Done**.
4. Go to **System Settings → Privacy & Security**, scroll down to the message about GrabThat, click **Open Anyway** and confirm.

> [!NOTE]
> macOS shows that warning because these early releases aren't registered with Apple. You only need to allow the app once for each version you download. If you'd rather not, you can [build it from the source](#build-it-yourself).

**First launch**

GrabThat asks for permission to see your screen. Turn it on under **System Settings → Privacy & Security → Screen Recording**, then reopen the app. Automatic scrolling, and saving the web address with a capture (off unless you turn it on), also need the **Accessibility** permission. GrabThat asks for it only when you first use one of them.

### Build it yourself

You need the Xcode Command Line Tools (`xcode-select --install`), [Rust](https://rustup.rs) 1.94 or later, and [Node.js](https://nodejs.org) 22.6 or later. Clone or download this repository, open its folder in Terminal, and run:

```bash
npm install
npx tauri build --bundles app
```

The finished app is in `src-tauri/target/release/bundle/macos`. If you rebuild it later, macOS may treat it as a new app and ask for Screen Recording again.

## Privacy

Screenshots often show private things, so GrabThat keeps them on your Mac.

- **No account, no cloud, no tracking.** The app has no upload feature and collects no usage data.
- **One small question to GitHub** (from 0.1.3). When it opens and once a day, GrabThat asks GitHub for the latest version number, so it can tell you about updates. Your captures and how you use the app are never sent. Switch it off in **Settings → General → Look for updates**.
- **Text is read on your Mac**, using Apple's own text recognition.
- **Where a capture came from stays in your Library** (from 0.2.0). Window titles, and web addresses if you turn those on, are never added to exported pictures or project files.
- **Your captures are ordinary files** in `Pictures/GrabThat`. You can move, back up or delete them like any others.
- **The code is open**, so you can check all of this for yourself.

## Roadmap

These are planned. There are no dates yet, and plans can change.

- [ ] A Mac download that opens without the warning, with automatic updates
- [ ] Screen recording, with trimming and GIF export
- [ ] Windows version
- [ ] Linux version

## How it's built

GrabThat is a [Tauri 2](https://tauri.app) app: a Rust core for capturing, storage and text recognition, with an interface in [Svelte 5](https://svelte.dev) and [Konva](https://konvajs.org) for drawing. It uses Apple's ScreenCaptureKit to capture and Vision to read text. The library is a local SQLite database with full-text search.

| Where | What |
|---|---|
| [`src/`](src) | The interface: editor, library, settings and capture overlay |
| [`src-tauri/`](src-tauri) | The Rust core, and the corner card |
| [`tests/`](tests) | Interface tests (the Rust tests sit beside the code) |
| [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) | How to run, check and find your way around the code |

## Contributing

Bug reports, ideas and pull requests are welcome.

- **Found a bug?** Open an issue with your macOS version, what you did, and what happened. A screenshot helps, of course.
- **Have an idea?** Open an issue before you write a large change, so we can agree on the approach first.
- **Ready to code?** Start with the [developer guide](docs/DEVELOPMENT.md), and run its checks before you open a pull request.

Contributions are licensed under the same terms as the project.

## License

Copyright © 2026 QuesadillaZilla

GrabThat is free software: you can use, change and share it under the terms of the [GNU General Public License, version 3](LICENSE). If you share a changed version, its source code has to be available under the same license. It comes with no warranty.
