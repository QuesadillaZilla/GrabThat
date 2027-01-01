<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.png">
  <img src="docs/images/banner-light.png" alt="GrabThat. Grab that. Mark it up. Find it later." width="100%">
</picture>

<br>

**Open-source screenshot and annotation software for Mac and Windows.**<br>
Capture anything on your screen, mark it up in seconds, and find it again by any word in it.

[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0-EC5E17)](LICENSE)
![Mac: macOS 14.5 or later](https://img.shields.io/badge/Mac-macOS%2014.5%2B-1D1D1F)
![Windows: Windows 11](https://img.shields.io/badge/Windows-11-0067C0)
![Built with Tauri, Rust and Svelte](https://img.shields.io/badge/built%20with-Tauri%20%C2%B7%20Rust%20%C2%B7%20Svelte-1E8CFF)

[New in 0.6](#new-in-06) · [Features](#features) · [Shortcuts](#shortcuts) · [Install](#install) · [Privacy](#privacy) · [Roadmap](#roadmap) · [Contributing](#contributing)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/both-dark.png">
  <img src="docs/images/both-light.png" alt="GrabThat's editor in a Mac window, with arrows and numbered steps on a capture, and in front of it the Library in a Windows window" width="100%">
</picture>

## What is GrabThat?

GrabThat is a free screenshot tool for people who explain things with pictures: bug reports, how-to guides, design feedback, support replies, or a quick "look at this" to a colleague.

The screenshot tools built into a computer are fine for a plain picture. GrabThat covers what comes next:

- **Grab.** Capture an area, a window, the whole screen, or a page longer than your screen. It's on your clipboard right away.
- **Mark it up.** Add arrows, callouts, numbered steps and highlights, and hide what's private. Everything you add stays editable.
- **Find it later.** Every capture goes into a library you can search by the words in the picture.

It waits in the Mac's menu bar or by the Windows clock, works offline, and needs no account.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/grab-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/grab-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/grab-dark.webp">
  <img src="docs/images/grab-light.webp" alt="Animation: the shortcut opens the capture screen, a chart is selected and adjusted, and the orange button copies it. A card in the corner says Copied, ready to paste" width="100%">
</picture>

> [!NOTE]
> GrabThat is in active development (version 0.6.0). It runs on Macs with Apple silicon and on Windows 11, and you can [download an early release](#install). Most pictures here are of the Mac. On Windows it looks much the same.

## New in 0.6

**GrabThat is now on Windows 11**, with everything the Mac app does: every kind of capture, the whole editor, and a Library you can search by any word in a picture.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/windows-dark.png">
  <img src="docs/images/windows-light.png" alt="GrabThat on Windows: the Library, a sidebar at the edge of the screen with the newest captures and a capture button, and an orange icon by the clock" width="100%">
</picture>

### Made for Windows

- **A small tab at the side of the screen.** Click it for your newest captures and every kind of capture. Drag it up, down or to the other side, or turn it off.
- **An icon by the clock**, and a **taskbar button** you can right-click, both with a quick way to start a capture.
- **Shortcuts that feel at home.** <kbd>Ctrl</kbd> takes the place of <kbd>⌘</kbd>, with the same letters.

### Use both

Export your whole library on a Mac and import it on a PC, or the other way. Your edits can still be changed, and names and tags come along.

## New in 0.5

Now you can change the picture itself, not only draw on it.

### Fill anything with a color

Pick **Fill** and point at something: you see the result before you click. Fill one spot, or every matching color at once. The words on a button stay readable. You can also make a plain background see-through.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/fill-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/fill-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/fill-dark.webp">
  <img src="docs/images/fill-light.webp" alt="Animation: a lamp turns red with one click, then three blue buttons turn green together and keep their words" width="100%">
</picture>

### Select with a magic wand

Click a color to select it, add more with <kbd>⇧</kbd>, then move it, copy it, delete it or crop to it. There's a polygon too, and <kbd>⇧</kbd><kbd>⌘</kbd><kbd>I</kbd> selects everything else instead.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/wand-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/wand-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/wand-dark.webp">
  <img src="docs/images/wand-light.webp" alt="Animation: the Magic Wand selects a lamp in two clicks, and the lamp is lifted off its background" width="100%">
</picture>

### More in 0.5

- **Flatten, and change your mind later.** Make anything you've drawn part of the picture, so Fill and Select can reach it. **Unflatten** brings it back, even after you've quit, as long as nothing was painted over it.
- **Take your library with you.** Export all of it as one file, with edits you can still change, names and tags, and import it on another computer. Nothing is doubled, and no picture loses quality.
- **Smart Redact finds more emails** (0.5.1), such as ones with an accent, an apostrophe or a stray space in them.
- **Small things** (0.5.1). The title bar's Settings and updates can be on the left or the right, Return finishes a scrolling capture, and captures up to 10 seconds apart share a pile.

<details>
<summary><b>What was new in 0.4</b>: simpler side menus, more than 170 stamps, guides that line things up, and more</summary>

<br>

The biggest update to the editor so far. These are the highlights, and [the rest is below](#more-in-04).

### Side menus, made simpler

A callout's settings used to be a long scroll. Now each tool's settings are in one short menu: ready-made styles on top, then colors, then the details.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/compare-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/compare-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/compare-dark.webp">
  <img src="docs/images/compare-light.webp" alt="Side by side: in 0.3 the side menu is scrolled a long way to reach its last settings. In 0.4 nearly all of the same settings are in view" width="100%">
</picture>

**Try a look, then make it yours.** Click one, change its colors, and save it if you like it. Need more room? The menu shrinks to a strip of buttons, with everything still one click away.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/styles-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/styles-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/styles-dark.webp">
  <img src="docs/images/styles-light.webp" alt="Animation: a callout changes from red to an outline, a black pill, a thought bubble and a blue arrow. Its color is changed, then the side menu shrinks to a strip whose buttons open small menus" width="100%">
</picture>

### A new menu bar panel

Every kind of capture is in view, and one click repeats your last region. Your newest captures sit beside them: scroll through the pile, then edit, copy or pin the one on top.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/menu-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/menu-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/menu-dark.webp">
  <img src="docs/images/menu-light.webp" alt="Animation: the menu bar panel drops out of its icon. The kinds of capture open around the orange button, each with its name, and a delay is set. The pile of recent captures is scrolled through, with Edit, Copy and Pin on the one in front" width="80%">
</picture>

### Everything lines up

Guides show as you draw, move or resize an item, and it snaps in line with the others, or with the edge or middle of the picture. Select several to line them up or space them evenly in a click.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/snap-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/snap-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/snap-dark.webp">
  <img src="docs/images/snap-light.webp" alt="Animation: a box snaps to the width of a label above it while it's drawn, and a second label snaps in line with both. Then all three are selected and spaced evenly" width="100%">
</picture>

### Any color you want

Mix a color and watch your drawing change as you drag, or pick one straight from the picture. Save the ones you use most.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/color-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/color-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/color-dark.webp">
  <img src="docs/images/color-light.webp" alt="Animation: an arrow turns from red to purple while a color is mixed in the color picker, then takes the blue of the chart's line, picked from the picture with a magnifier" width="100%">
</picture>

### Pointers that show your tool

The pointer changes with the tool you're using, and over anything you can move, resize or turn. Choose from three looks in Settings, or keep the Mac's own.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/pointers-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/pointers-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/pointers-dark.webp">
  <img src="docs/images/pointers-light.webp" alt="Animation: the pointer shows an arrow, then a numbered step. In Settings the look is changed to Cross and then Pixel, and back in the editor the highlighter, blur and stamp pointers are drawn in pixels" width="100%">
</picture>

### Mark only the words

Turn on **Follow the text** and drag. Highlight, Blur and Spotlight cover just the words, with an even strip for each line.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/follow-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/follow-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/follow-dark.webp">
  <img src="docs/images/follow-light.webp" alt="Animation: a title is highlighted by dragging over it, then one drag scrambles five email addresses and leaves the order numbers between them clear" width="100%">
</picture>

### Copy text out of a picture

Press **Grab Text** in the editor and drag over the words. What you've blurred or covered can't be copied.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/words-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/words-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/words-dark.webp">
  <img src="docs/images/words-light.webp" alt="Animation: two lines of an error message in a picture are selected by dragging over them, then copied as text" width="100%">
</picture>

### Grab the same spot again

New in 0.4.6. <kbd>⌃</kbd><kbd>⇧</kbd><kbd>R</kbd> captures the last area again, and after Grab Text it reads the text that's there now. An outline flashes to show you where.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/repeat-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/repeat-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/repeat-dark.webp">
  <img src="docs/images/repeat-light.webp" alt="Animation: text is grabbed from a list, the list is scrolled, and Repeat Last Region reads the new lines from the same spot while an orange outline flashes around it" width="100%">
</picture>

### More than 170 stamps

Up from 34: checks, arrows, pointers, badges, emoji and more. Type a word such as "tick" to find one.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/stamps-dark.png">
  <img src="docs/images/stamps-light.png" alt="The stamp menu, with a search and nine groups, beside a list marked with checks, a star, a heart and a badge that says New" width="100%">
</picture>

### Things grow into place

New in 0.4.4. Steps, stamps and labels swell from a dot, a callout pulls out its tail and opens, the magnifier's lens slides out, and a spotlight dims softly. With Reduce Motion on, they simply appear.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/grow-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/grow-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/grow-dark.webp">
  <img src="docs/images/grow-light.webp" alt="Animation: three steps, a callout, a magnifier and a spotlight are drawn, and each grows into place" width="100%">
</picture>

### Labels that always fit

New in 0.4.4. A label on an arrow or line keeps its size. If there's no room it sits beside the arrow on a thin line, and you can drag it wherever you like.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/labels-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/labels-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/labels-dark.webp">
  <img src="docs/images/labels-light.webp" alt="Animation: a label appears on an arrow and is dragged off it, then a short arrow's label comes out beside it" width="100%">
</picture>

### A calendar for your captures

The more you captured on a day, the deeper its blue. Click a day to go there, and a ring follows along as you scroll (0.4.4).

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/calendar-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/calendar-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/calendar-dark.webp">
  <img src="docs/images/calendar-light.webp" alt="Animation: days are clicked on the calendar and the Library scrolls to them, while a ring on the calendar follows the day in view" width="100%">
</picture>

### Cut a strip out, or add space

Drag across a part you don't need and the two sides close up. **Add Space** (0.4.3) does the opposite and pushes the picture apart. Right-click turns the line, and each cut stays in a list, to change or delete later.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/cut-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/cut-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cut-dark.webp">
  <img src="docs/images/cut-light.webp" alt="Animation: the cut line turns from rows to columns and back, a strip is cut out of a picture, and space is added in another place" width="100%">
</picture>

### A Library you can arrange

Make the cards larger or smaller, and sort by date, name, picture size or file size (0.4.3).

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/cards-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/cards-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cards-dark.webp">
  <img src="docs/images/cards-light.webp" alt="Animation: the cards in the Library grow and shrink with a slider, then are sorted by name and by file size" width="100%">
</picture>

### More in 0.4

- **Turn or flip a whole picture**, or turn anything you've put on it. Your words stay readable, and the original isn't touched.
- **Change several items at once.** Resize them together, give them one color, or make them a group.
- **Right-click for the rest.** Copy, duplicate, lock and reorder items from one menu.
- **Paste in place.** <kbd>⇧</kbd><kbd>⌘</kbd><kbd>V</kbd> puts a copy at exactly the spot it came from.
- **Adjust the picture's colors**, set its exact size, or start from a blank one.
- **Every font on your Mac**, with strikethrough, line spacing and justified text.
- **Captures open bigger.** They fill the editor's window, with less empty space around them.
- **A closer fit around windows.** When you pick a window to capture, its highlight follows the window's own rounded corners.
- **Make it yours.** Settings has a new Appearance page, with the size of the side menus and a switch for animations.
- **Smoother dragging** on pictures with a lot on them.
- **Labels on arrows and lines** (0.4.1). Double-click one and type. Hold <kbd>⇧</kbd> to snap it to every 15°, or double-click its yellow handle to straighten it.
- **A screen that holds still** (0.4.1). Even with a video playing, what you see when you press the shortcut is what you capture.
- **Easier sliders** (0.4.1). They move on the first click, and a double-click on the number lets you type your own.
- **Rotate and Flip in easy reach** (0.4.1), as four big buttons in the Image panel.
- **Bigger Looks** (0.4.2), once called Quick Styles. They come in pages, and the ones you've saved are marked with a bookmark.
- **Four new callouts** (0.4.2): a cloud, a burst, a signpost and a folded note. You also choose how much space goes around the words.
- **Wave, zigzag and fading edges** (0.4.2), on any side of the picture.
- **Filters and sharpening** (0.4.2). Turn the whole picture gray, sepia or inverted, or make a soft one crisper.
- **Names of your own** (0.4.3). Rename a capture, and search, exported files and files you drag out all use the new name.
- **Print** (0.4.3), one capture or several, with <kbd>⌘</kbd><kbd>P</kbd>. Tall ones run over more pages without splitting a line of text, wherever there's a gap.
- **Captures slide into the recent bar** (0.4.3) as they arrive, and out when you delete them.
- **Your tool stays in your hand** (0.4.4). Move something that's under the pointer, and the tool you picked is ready for the next one.
- **Arrows end exactly where you point** (0.4.4). The tip lands on the spot, and bars line up flush.
- **Move and zoom naturally** (0.4.6). Once you're zoomed in, two fingers move the picture any way, and a pinch or <kbd>⌘</kbd>-scroll zooms right where you point.
- **Steps that keep count** (0.4.6). Each look has its own count, and the pointer shows the next one as it will be.
- **New on the empty editor** (0.4.6), beside Open, Paste and Library, for a blank picture to draw on.
- **A secret** (0.4.4), for mechanical engineers. It's all in what you name your look.

</details>

<details>
<summary><b>What was new in 0.3</b></summary>

<br>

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

</details>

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
| **Repeat** | Capture the same area as last time, or read its text again after Grab Text |

While you choose, press <kbd>Z</kbd> for an exact size such as 1280 × 720, <kbd>D</kbd> for a delay, or <kbd>P</kbd> to include the mouse pointer, which you can move or delete afterwards in the editor.

**One capture screen.** Press <kbd>⌃</kbd> <kbd>⇧</kbd> <kbd>1</kbd> (<kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>1</kbd> on Windows) and every kind of capture is on one bar, with the pointer, delay and exact size beside it.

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

**Always close by.** Click the GrabThat icon in the Mac's menu bar, or the small tab at the side of the screen on Windows, to choose what to capture, set the pointer and delay, and get to your newest captures, ready to edit, copy, pin or drag out. Right-click the icon for a menu.

After a capture, a small card appears in the corner with **Edit**, **Save** and **Pin**. Click the picture to open it in the editor, drag it straight into another app, or pin it so it floats on top while you work.

**Several at once.** Captures taken close together share one card as a pile. Scroll through it, press **Copy all** to copy them together, or drag the whole pile out.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/pile-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/pile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/pile-dark.webp">
  <img src="docs/images/pile-light.webp" alt="Animation: three windows are captured one after another and land on the card as a pile, which is scrolled through and then copied with Copy all" width="100%">
</picture>

**Grab Text.** Drag over text in a picture, a video or an app. It's read on your computer and copied as real text, and a copy is kept in your Library.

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
| **Text** and **Callout** | Notes, and speech bubbles, clouds, bursts and signposts that point at what you mean |
| **Step** | Numbered or lettered markers that count up by themselves, each look with its own count |
| **Shape**, **Pen** and **Highlight** | Boxes, circles, freehand marks and highlighter strokes |
| **Stamp** | Checkmarks, warnings and emoji, plus stamps you make from your own images |
| **Spotlight** and **Magnify** | Dimming everything else, or enlarging a small detail |
| **Blur** | Scrambling, blurring or covering private details |
| **Turn** and **Flip** | Setting a sideways picture upright, mirroring it, or putting any item at an angle |
| **Crop** and **Cut** | Trimming the edges, removing a strip from the middle, or adding space there |
| **Select** | Lifting part of the image to move, copy or delete it, by shape or with a magic wand |
| **Fill** | Changing the color of an area, or making it see-through |

**Looks** are ready-made styles for each tool, and you can save your own. Captures also reopen with their annotations still editable, so you can fix a typo next week.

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

Add a backdrop, rounded corners, a shadow, a border, or an edge that's torn, wavy, zigzag or faded, and set the output size.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/effects-dark.png">
  <img src="docs/images/effects-light.png" alt="The Image settings, with a purple backdrop, rounded corners and a shadow around a capture" width="100%">
</picture>

### Find it again

The library keeps every capture and reads the text in it. Search for a word you remember, a name you gave it, or the title of the window it came from, or browse by day on a calendar, or by app, tag or favorite. If you turn it on, captures of a browser keep the page's address too. Right-click a capture and choose **Get Info** to see where it came from. Text you grab is kept too, as text. You can import the screenshots you already have, too.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/library-dark.png">
  <img src="docs/images/library-light.png" alt="The GrabThat library, with captures grouped by day and a sidebar with a calendar, apps and tags" width="100%">
</picture>

Press <kbd>space</kbd> to see a capture large, with where it came from, its text and its name beside it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/look-dark.png">
  <img src="docs/images/look-light.png" alt="Quick Look showing a capture large, with its name, website, date, size, tags and text beside it" width="100%">
</picture>

### Share it

- **Copy** the finished image, **drag** it into another app, or use your system's **Share** menu.
- **Print** one capture or several.
- **Export** as PNG, JPEG, WebP or PDF, at full or standard resolution, with file names that follow your own pattern.
- **Move your whole library** to another computer, Mac or Windows, or keep a copy of it, as one file. The file has no password, so keep it somewhere safe.
- **Save a project** (`.grabthat`) to keep everything editable or open it on another computer, Mac or Windows.
- **No watermarks.** Nothing is ever added to your images.

GrabThat follows your computer's light and dark modes, or you can choose one in Settings.

## Shortcuts

These work from any app, and you can change or turn off each one in Settings.

| Mac | Windows | Action |
|---|---|---|
| <kbd>⌃</kbd> <kbd>⇧</kbd> <kbd>1</kbd> | <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>1</kbd> | Open the capture screen |
| <kbd>⌃</kbd> <kbd>⇧</kbd> <kbd>R</kbd> | <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>R</kbd> | Repeat the last region |

Elsewhere on this page, <kbd>⌘</kbd> is <kbd>Ctrl</kbd> on Windows, <kbd>⇧</kbd> is <kbd>Shift</kbd> and <kbd>⌥</kbd> is <kbd>Alt</kbd>.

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
| <kbd>N</kbd> | Step | <kbd>E</kbd> | Stamp |
| <kbd>U</kbd> | Fill | | |

<kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>R</kbd> finds private details to hide. <kbd>I</kbd> picks a color from the picture.

</details>

## Install

### On a Mac

GrabThat needs a Mac with Apple silicon (M1 or later) and macOS 14.5 or later. On an Intel Mac, [0.3.1](../../releases/tag/v0.3.1) is the last version that runs.

1. Download the `.dmg` file from the [latest release](../../releases/latest).
2. Open it and drag **GrabThat** into **Applications**.
3. Open GrabThat from Applications. macOS says it can't verify the app: click **Done**.
4. Go to **System Settings → Privacy & Security**, scroll down to the message about GrabThat, click **Open Anyway** and confirm. If the app doesn't seem to open at all, look there too.

> [!NOTE]
> macOS shows that warning because these early releases aren't registered with Apple. You only need to allow the app once for each version you download. If you'd rather not, you can [build it from the source](#build-it-yourself).

**The first time you open it,** GrabThat asks for permission to see your screen. Turn it on under **System Settings → Privacy & Security → Screen Recording**, then reopen the app. Automatic scrolling, and saving the web address with a capture (off unless you turn it on), also need the **Accessibility** permission. GrabThat asks for it only when you first use one of them.

### On Windows

GrabThat needs Windows 11 on a PC with an Intel or AMD processor.

1. Download the `.exe` file of the newest version from [Releases](../../releases) and open it.
2. Windows may say it protected your PC. Click **More info**, then **Run anyway**.
3. Look for a small gray tab at the right edge of your screen. That's GrabThat. Its icon by the clock may be behind the small arrow there.

Windows needs no permissions for this. The warning is there because GrabThat isn't registered with Microsoft yet.

### Build it yourself

You need [Rust](https://rustup.rs) 1.94 or later and [Node.js](https://nodejs.org) 22.6 or later. On a Mac, add the Xcode Command Line Tools (`xcode-select --install`), and on Windows, the [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/). Clone or download this repository, open its folder in a terminal, and run:

```bash
npm install
```

Then, on a Mac:

```bash
npx tauri build --bundles app
```

Or on Windows:

```bash
npx tauri build --bundles nsis
```

The finished app is in `src-tauri/target/release/bundle`. On a Mac, if you rebuild it later, macOS may treat it as a new app and ask for Screen Recording again.

## Privacy

Screenshots often show private things, so GrabThat keeps them on your computer.

- **No account, no cloud, no tracking.** The app has no upload feature and collects no usage data.
- **One small question to GitHub** (from 0.1.3). When it opens and once a day, GrabThat asks GitHub for the latest version number, so it can tell you about updates. Your captures and how you use the app are never sent. Switch it off in **Settings → General → Look for updates**.
- **Text is read on your computer**, by the text recognition built into macOS or Windows.
- **Where a capture came from stays in your Library** (from 0.2.0). Window titles, and web addresses if you turn those on, are never added to exported pictures or project files. Only a library you export whole has them.
- **Your captures are ordinary files** in the `GrabThat` folder in your Pictures. You can move, back up or delete them like any others.
- **The code is open**, so you can check all of this for yourself.

## Roadmap

These are planned. There are no dates yet, and plans can change.

- [x] Windows version (0.6)
- [ ] Downloads that open without a warning, with automatic updates
- [ ] Screen recording, with trimming and GIF export
- [ ] Linux version

## How it's built

GrabThat is a [Tauri 2](https://tauri.app) app: a Rust core for capturing, storage and text recognition, with an interface in [Svelte 5](https://svelte.dev) and [Konva](https://konvajs.org) for drawing. On a Mac it uses Apple's ScreenCaptureKit to capture and Vision to read text, and on Windows it uses Windows' own text recognition. The library is a local SQLite database with full-text search.

| Where | What |
|---|---|
| [`src/`](src) | The interface: editor, library, settings and capture overlay |
| [`src-tauri/`](src-tauri) | The Rust core |
| [`tests/`](tests) | Interface tests (the Rust tests sit beside the code) |
| [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) | How to run, check and find your way around the code |

## Contributing

Bug reports, ideas and pull requests are welcome.

- **Found a bug?** Open an issue with your macOS or Windows version, what you did, and what happened. A screenshot helps, of course.
- **Have an idea?** Open an issue before you write a large change, so we can agree on the approach first.
- **Ready to code?** Start with the [developer guide](docs/DEVELOPMENT.md), and run its checks before you open a pull request.

Contributions are licensed under the same terms as the project.

## License

Copyright © 2026 QuesadillaZilla

GrabThat is free software: you can use, change and share it under the terms of the [GNU General Public License, version 3](LICENSE). If you share a changed version, its source code has to be available under the same license. It comes with no warranty.
