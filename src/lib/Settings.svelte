<script lang="ts">
  // Settings window (PRD SH-3 to SH-5): General, Appearance, Shortcuts and Export. Changes apply at once.
  // Until Screen Recording is allowed it opens on a short welcome instead, since nothing else
  // works before that.
  import { invoke } from "@tauri-apps/api/core";
  import { rangeFill } from "$lib/range";
  import { SIZES, type SideTab } from "./side";
  import { savedSide, setSide, type Side } from "./titleSide";
  import { savedAppearance, savedGlass, setAppearance, setGlass, type Appearance } from "$lib/appearance";
  import { CURSOR_STYLES, cursorPicture, savedCursors, setCursors, type CursorName } from "$lib/cursors";
  import About from "$lib/About.svelte";
  import { devMenu, devShown, hideDev, setStack, stackState } from "$lib/dev";
  import DevEntrance from "$lib/DevEntrance.svelte";
  import DevFound from "$lib/DevFound.svelte";
  import { DEV_ICON } from "$lib/devIcon";
  import MenuSizeRow from "$lib/MenuSizeRow.svelte";
  import MoveLibrary from "$lib/MoveLibrary.svelte";
  import { macStill, savedMotion, setMotion, still } from "$lib/motion";
  import { getVersion } from "@tauri-apps/api/app";
  import { onMount, tick, untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { onEvent } from "$lib/events";
  import { pngUrl } from "$lib/blobUrl";
  import { can } from "$lib/can";
  import { first, names } from "$lib/names";
  import { folders } from "$lib/paths";
  import { keys } from "$lib/platform";
  import { captureTips, editorTips } from "$lib/tips";
  import { MODES } from "$lib/captureModes";
  import { heldKeys, recordKey } from "$lib/accelerator";
  import appIcon from "$lib/assets/app-icon.png";
  import Opening from "./Opening.svelte";
  import Wordmark from "./Wordmark.svelte";
  import { shortcuts, watchShortcuts, type Shortcut } from "$lib/shortcuts.svelte";
  import { updates, watchUpdates } from "$lib/updates.svelte";

  type Format = "png" | "jpeg" | "webp" | "pdf";
  type Export = { format: Format; jpegQuality: number; folder: string | null; nameTemplate: string; oneX: boolean };
  type AfterCapture = "card" | "editor" | "copy";
  type Pane = "general" | "appearance" | "side" | "shortcuts" | "export" | "library" | "dev";

  /** The capture screen's own keys, which can't be changed (Overlay.svelte). */
  const SCREEN_KEYS: [what: string, keys: string[]][] = [
    [MODES.map((m) => m.label).join(", "), MODES.map((m) => m.key)],
    ["Mouse pointer, delay, exact size", ["P", "D", "Z"]],
    ["Move the selection as you drag it", ["Space"]],
    ["Drag a square", ["⇧"]],
    ["Nudge the selection", ["←", "↑", "↓", "→"]],
    ["Capture", ["↩"]],
    ["Start over, then close", ["esc"]],
  ];

  /** Whether the hidden Dev page was found. */
  let dev = $state(devMenu());
  const DEV: { id: Pane; label: string } = { id: "dev", label: "Dev" };
  const PANES: { id: Pane; label: string }[] = [
    { id: "general", label: "General" },
    { id: "appearance", label: "Appearance" },
    ...(can.sideTab ? [{ id: "side" as const, label: "Side tab" }] : []),
    { id: "shortcuts", label: "Shortcuts" },
    { id: "export", label: "Export" },
    { id: "library", label: "Library" },
  ];
  const AFTER: { id: AfterCapture; label: string; note: string }[] = [
    { id: "card", label: "Show the card", note: "Edit, save or pin from the corner" },
    { id: "editor", label: "Open the editor", note: "Start marking it up straight away" },
    { id: "copy", label: "Just copy", note: "Nothing appears on screen" },
  ];
  const LOOKS: { id: Appearance; label: string }[] = [
    { id: "system", label: "Automatic" },
    { id: "light", label: "Light" },
    { id: "dark", label: "Dark" },
  ];
  let look = $state<Appearance>(savedAppearance());
  const SIDES: { id: Side; label: string }[] = [
    { id: "left", label: "Left" },
    { id: "right", label: "Right" },
  ];
  let side = $state(savedSide());
  let cursors = $state(savedCursors());
  const SAMPLES: CursorName[] = ["arrow", "text", "step", "item"];
  const FORMATS: { id: Format; label: string; note: string }[] = [
    { id: "png", label: "PNG", note: "Exact quality. Best for screenshots." },
    { id: "jpeg", label: "JPEG", note: "Smaller files, slightly softer text." },
    { id: "webp", label: "WebP", note: "Exact quality, usually smaller than PNG." },
    { id: "pdf", label: "PDF", note: "One page, sized to match the screen." },
  ];
  const TOKENS = [
    ["App", "{app}"],
    ["Date", "{date}"],
    ["Time", "{time}"],
    ["Year", "{year}"],
    ["Month", "{month}"],
    ["Day", "{day}"],
    ["Width", "{w}"],
    ["Height", "{h}"],
  ];
  const DEFAULT_NAME = "{app} {date} at {time}";

  // The page asked for by whatever opened the window (lib.rs show_settings_on).
  const panes = $derived(dev ? [...PANES, DEV] : PANES);
  const pageNamed = (id?: string) => {
    dev = devMenu(); // it may have just been found, in the About window
    return panes.find((p) => p.id === id)?.id;
  };
  /** About GrabThat, over the settings. */
  let about = $state(false);
  let aboutBtn = $state<HTMLButtonElement>();
  function leaveAbout() {
    about = false;
    tick().then(() => aboutBtn?.focus());
  }
  /** It comes in from the right, and goes back there. */
  const slide = (_: Element) => ({ duration: still() ? 0 : 200, easing: cubicOut, css: (t: number) => `opacity: ${t}; transform: translateX(${(1 - t) * 24}px)` });
  let pane = $state<Pane>(pageNamed((window as { __GRABTHAT_PAGE__?: string }).__GRABTHAT_PAGE__) ?? "general");
  let exp = $state<Export | null>(null);
  let after = $state<AfterCapture>("card");
  let atLogin = $state(false);
  let shadow = $state(true);
  /** Captures show the mouse pointer. The capture screen switches it too. */
  let pointer = $state(false);
  let adjust = $state(true);
  /** Captures of a browser keep the site's name. */
  let websites = $state(false);
  /** Accessibility, which reading it needs, is allowed. */
  let readable = $state(true);
  let askedToRead = $state(false);
  let folderShown = $state("");
  let namePreview = $state("");
  let version = $state("");
  let permitted = $state<boolean | null>(null);
  /** The welcome stays up once shown, until it's dismissed or the app reopens. */
  let welcome = $state(false);
  let asked = $state(false);
  /** Which screen to open on is known. */
  let ready = $state(false);
  /** The brand's opening is playing over the welcome. */
  let opening = $state(false);
  let welcomeEl = $state<HTMLElement>();
  let iconEl = $state<HTMLImageElement>();
  /** The welcome's practice capture has been taken: its picture, or "" until that's loaded. */
  let practice = $state<string | null>(null);
  let tips = $state(editorTips.saved());
  /** What couldn't be changed, by setting. */
  let errors = $state<Record<string, string>>({});
  let nameInput = $state<HTMLInputElement>();

  const format = $derived(FORMATS.find((f) => f.id === exp?.format));
  const regionKeys = $derived(shortcuts.rows.find((r) => r.id === "region")?.keys ?? []);
  const changedKeys = $derived(shortcuts.rows.some((r) => !r.isDefault));

  /** Runs a change and shows what went wrong beside the setting it belongs to. */
  async function attempt(key: string, change: () => Promise<unknown>) {
    delete errors[key];
    try {
      await change();
      return true;
    } catch (e) {
      errors[key] = String(e);
      return false;
    }
  }

  // ---- General ----

  async function pickAfter(value: AfterCapture) {
    const old = after;
    after = value;
    if (!(await attempt("after", () => invoke("settings_after_capture", { value })))) after = old;
  }

  async function toggleLogin(input: HTMLInputElement) {
    const on = input.checked;
    await attempt("login", () => invoke("login_set", { on }));
    // Show what's really set: unchanged if that failed, or if asking failed too.
    try {
      atLogin = await invoke<boolean>("login_get");
    } catch (e) {
      console.error("login_get failed", e);
      if (errors.login) atLogin = !on;
    }
    input.checked = atLogin;
  }

  async function toggleShadow(input: HTMLInputElement) {
    const on = input.checked;
    if (await attempt("shadow", () => invoke("settings_window_shadow", { on }))) shadow = on;
    input.checked = shadow;
  }


  async function checkPointer() {
    await attempt("pointer", async () => {
      const s = await invoke<{ showPointer: boolean; captureOnRelease: boolean }>("settings_get");
      pointer = s.showPointer;
      adjust = !s.captureOnRelease;
    });
  }

  async function togglePointer(input: HTMLInputElement) {
    const on = input.checked;
    if (await attempt("pointer", () => invoke("settings_pointer", { on }))) pointer = on;
    input.checked = pointer;
  }

  async function toggleAdjust(input: HTMLInputElement) {
    const on = input.checked;
    if (await attempt("adjust", () => invoke("settings_adjust", { on }))) adjust = on;
    input.checked = adjust;
  }

  async function checkWebsites() {
    await attempt("websites", async () => ([websites, readable] = await invoke<[boolean, boolean]>("websites_status")));
  }

  async function toggleWebsites(input: HTMLInputElement) {
    const on = input.checked;
    if (await attempt("websites", () => invoke("websites_set", { on }))) await checkWebsites();
    input.checked = websites;
  }

  /** macOS's own prompt comes up once; after that, straight to its settings. */
  async function allowReading() {
    await attempt("websites", async () => {
      if (askedToRead) await invoke("open_accessibility_settings");
      else readable = await invoke<boolean>("websites_allow");
      askedToRead = true;
    });
  }

  let checking = $state(false);
  /** Check Now found nothing newer. */
  let upToDate = $state(false);

  async function checkNow() {
    checking = true;
    upToDate = false;
    upToDate = (await attempt("updates", () => invoke("update_check"))) && !updates.release;
    checking = false;
  }

  async function toggleUpdates(input: HTMLInputElement) {
    const on = input.checked;
    upToDate = false;
    await attempt("updates", () => invoke("update_set", { on }));
    input.checked = updates.on;
  }

  async function checkPermission() {
    try {
      permitted = await invoke<boolean>("permission_status");
    } catch (e) {
      // Leave what's shown as it was; the next focus asks again. On opening, show the settings
      // rather than a blank window.
      console.error("permission_status failed", e);
      permitted ??= true;
    }
  }

  /** Plays the opening over the first welcome this Mac ever shows, and never again. */
  function openOnce() {
    const KEY = "grabthat.opened";
    if (localStorage.getItem(KEY)) return;
    localStorage.setItem(KEY, "1");
    opening = !still();
  }

  // ---- Dev ----

  /** Where the icon was when the page was found, if that was in this window. */
  let foundAt = $state.raw<DOMRect | null>(null);
  /** Its row in the sidebar, which it comes into. */
  let devRow = $state<HTMLElement>();
  /** It's being shown off: coming in, then the word on it. */
  let reveal = $state<"in" | "said" | null>(null);
  let devLanded = $state(true);
  function foundDev(icon: DOMRect) {
    foundAt = icon;
    about = false;
    dev = devMenu();
  }
  function playFound() {
    devShown();
    dev = "yes";
    stopRecording();
    about = false;
    pane = "dev";
    devLanded = still();
    reveal = still() ? "said" : "in";
  }
  // Not over the welcome: there's no sidebar yet.
  $effect(() => {
    if (dev === "new" && ready && !welcome) untrack(playFound);
  });

  /** The Stack tool is there, or not, or was never found. */
  let stack = $state<boolean | null>(null);
  $effect(() => {
    if (pane === "dev") stackState().then((on) => (stack = on), (e) => (errors.stack = String(e)));
  });
  async function toggleStack(input: HTMLInputElement) {
    const on = input.checked;
    if (await attempt("stack", () => setStack(on))) stack = on;
    input.checked = !!stack;
  }

  function putAway() {
    hideDev();
    dev = null;
    pane = "general";
  }

  /** The first run again, to look at it. */
  function replayOpening() {
    localStorage.removeItem("grabthat.opened");
    permitted = false;
    welcome = true;
    openOnce();
  }

  async function allow() {
    asked = true;
    await attempt("welcome", async () => (permitted = await invoke<boolean>("request_permission")));
  }

  /** Ends the welcome for good, in the Library. */
  async function finishWelcome() {
    if (await attempt("welcome", async () => {
      await invoke("settings_welcomed");
      await invoke("open_library");
    })) welcome = false;
  }

  /** A capture was taken with the welcome up: that was the practice. */
  async function captured() {
    if (!welcome || !permitted) return;
    practice ??= "";
    const png = await invoke<ArrayBuffer>("last_thumbnail").catch(() => null);
    if (!png) return;
    if (practice) URL.revokeObjectURL(practice);
    practice = pngUrl(png);
  }

  // ---- Side tab ----

  let sideTab = $state.raw<SideTab | null>(null);

  async function setSideTab(change: Partial<SideTab>) {
    const old = sideTab;
    sideTab = { ...old!, ...change };
    if (!(await attempt("side", () => invoke("side_set", { sideTab })))) sideTab = old;
  }

  /** The next one when the last is done, so a quick slide doesn't pile up. */
  let sizing = false;
  let wantedSize = 100;
  async function sizeSidebar(size: number) {
    wantedSize = size;
    sideTab = { ...sideTab!, size };
    if (sizing) return;
    sizing = true;
    let sent: number;
    do {
      sent = wantedSize;
      if (!(await attempt("side", () => invoke("side_resize", { size: sent })))) break;
    } while (wantedSize !== sent);
    sizing = false;
  }

  // ---- Shortcuts ----

  let recording = $state<string | null>(null);
  let held = $state<string[]>([]);

  async function record(id: string) {
    if (recording) await stopRecording();
    delete errors[id];
    held = [];
    recording = id;
    // While recording, the app's own shortcuts are switched off so pressing one records it.
    // If that can't be done, say so and don't pretend to listen.
    if (!(await attempt(id, () => invoke("shortcuts_recording", { on: true })))) recording = null;
  }

  async function stopRecording() {
    if (!recording) return;
    recording = null;
    await invoke("shortcuts_recording", { on: false }).catch((e) => console.error("turning the shortcuts back on failed", e));
  }

  async function onRecordKey(e: KeyboardEvent) {
    const id = recording;
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    held = heldKeys(e, names.held);
    const r = recordKey(e);
    if (r.kind === "cancel") return stopRecording();
    if (r.kind === "clear") return setShortcut(id, "");
    if (r.kind === "set") await setShortcut(id, r.accel);
  }

  async function setShortcut(id: string, accel: string) {
    const ok = await attempt(id, () => invoke("shortcuts_set", { id, accel }));
    held = [];
    if (recording !== id) return;
    if (ok) recording = null;
    // Refused: keep listening, so another can be typed straight away.
    else await invoke("shortcuts_recording", { on: true }).catch((e) => console.error("shortcuts_recording failed", e));
  }

  async function resetShortcut(id?: string) {
    await stopRecording();
    if (!id) errors = {};
    await attempt(id ?? "shortcuts", () => invoke("shortcuts_reset", { id: id ?? null }));
  }

  // ---- Export ----

  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  function saveExport(wait = 0) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(writeExport, wait);
  }

  async function writeExport() {
    saveTimer = undefined;
    if (!exp) return;
    const e = $state.snapshot(exp);
    await attempt("export", async () => {
      await invoke("settings_set", { export: e });
      folderShown = (await invoke<string | null>("settings_folder")) ?? "";
    });
  }

  /** Saves a change still waiting on its timer now, before the window goes. */
  function flushExport() {
    if (saveTimer === undefined) return;
    clearTimeout(saveTimer);
    writeExport();
  }

  async function nameChanged(wait = 200) {
    if (!exp) return;
    const template = exp.nameTemplate.trim() || DEFAULT_NAME;
    saveExport(wait);
    namePreview = await invoke<string>("settings_name_preview", { template }).catch((e) => {
      console.error("name preview failed", e);
      return namePreview;
    });
  }

  // Puts the token where the cursor is.
  async function addToken(token: string) {
    if (!exp) return;
    const t = exp.nameTemplate;
    const from = nameInput?.selectionStart ?? t.length;
    const to = nameInput?.selectionEnd ?? from;
    exp.nameTemplate = t.slice(0, from) + token + t.slice(to);
    nameChanged(0);
    await tick();
    nameInput?.focus();
    nameInput?.setSelectionRange(from + token.length, from + token.length);
  }

  async function pickFolder() {
    await attempt("export", async () => {
      const f = await invoke<string | null>("settings_pick_folder");
      if (f && exp) {
        exp.folder = f;
        saveExport();
      }
    });
  }

  const niceFolder = $derived(folders(folderShown) || "Home");

  onMount(() => {
    watchShortcuts();
    const unPage = onEvent<string>("settings:page", (p) => {
      const page = pageNamed(p);
      if (!page) return;
      stopRecording();
      about = false;
      pane = page;
    });
    // Dragged to the other side, or pinned, meanwhile.
    const unSide = onEvent<SideTab>("side:changed", (s) => (sideTab = sizing ? { ...s, size: wantedSize } : s));
    const unTips = editorTips.watch((on) => (tips = on));
    const unCapture = onEvent("capture:done", captured);
    // Without the permission, or before the practice capture that follows it.
    checkPermission().then(async () => {
      const { welcomed } = await invoke<{ welcomed: boolean }>("settings_get").catch(() => ({ welcomed: true }));
      welcome = !permitted || !welcomed;
      if (!permitted) openOnce();
      ready = true;
    });
    getVersion().then((v) => (version = v), () => {});
    watchUpdates();
    checkWebsites();
    checkPointer();
    invoke<boolean>("login_get").then(
      (on) => (atLogin = on),
      (e) => (errors.login = String(e)),
    );
    attempt("export", async () => {
      const s = await invoke<{ export: Export; afterCapture: AfterCapture; windowShadowOff: boolean; sideTab: SideTab }>("settings_get");
      exp = s.export;
      after = s.afterCapture;
      sideTab = s.sideTab;
      shadow = !s.windowShadowOff;
      folderShown = (await invoke<string | null>("settings_folder")) ?? "";
      namePreview = await invoke<string>("settings_name_preview", { template: s.export.nameTemplate });
    });

    const onKey = (e: KeyboardEvent) => {
      if (recording) onRecordKey(e);
      else if (about && e.key === "Escape") leaveAbout();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (recording) held = heldKeys(e, names.held);
    };
    // Clicking away or leaving the window gives up on the new shortcut.
    const onDown = (e: PointerEvent) => {
      if (recording && !(e.target as Element).closest(".keys")) stopRecording();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("pointerdown", onDown);
    // Leaving the window: give up on a new shortcut, and save a name still being typed.
    const onBlur = () => {
      stopRecording();
      flushExport();
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", checkPermission);
    window.addEventListener("focus", checkWebsites);
    window.addEventListener("focus", checkPointer);
    return () => {
      unPage();
      unTips();
      unSide();
      unCapture();
      // Never leave the global shortcuts switched off for recording.
      stopRecording();
      flushExport();
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", checkPermission);
      window.removeEventListener("focus", checkWebsites);
      window.removeEventListener("focus", checkPointer);
    };
  });
</script>

{#snippet icon(name: string, size = 16)}
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if name === "general"}<path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.6" /><circle cx="8" cy="17" r="2.6" />
    {:else if name === "appearance"}<circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
    {:else if name === "side"}<rect x="3" y="4.5" width="18" height="15" rx="2.5" /><path d="M21 9h-3a1.5 1.5 0 0 0-1.5 1.5v3A1.5 1.5 0 0 0 18 15h3" />
    {:else if name === "shortcuts"}<rect x="2.5" y="6" width="19" height="12.5" rx="2.5" /><path d="M6.5 10h.01M10.2 10h.01M13.8 10h.01M17.5 10h.01M8 14.5h8" />
    {:else if name === "export"}<path d="M12 15V4M7.5 8L12 3.5 16.5 8" /><path d="M5 12.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5.5" />
    {:else if name === "dev"}{#each DEV_ICON as d (d)}<path {d} />{/each}
    {:else if name === "region"}<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><path d="M12 9v6M9 12h6" />
    {:else if name === "window"}<rect x="3" y="4.5" width="18" height="15" rx="2.5" /><path d="M3 9h18M6 6.8h.01M8.6 6.8h.01" />
    {:else if name === "full"}<rect x="3" y="4" width="18" height="12.5" rx="2" /><path d="M9 20.5h6M12 16.5v4" />
    {:else if name === "scroll"}<rect x="6" y="3" width="12" height="18" rx="2.5" /><path d="M12 7.5v9M9 13.5l3 3 3-3" />
    {:else if name === "text"}<path d="M5 7V5h14v2M12 5v14M9.5 19h5" />
    {:else if name === "timed"}<circle cx="12" cy="13" r="7.5" /><path d="M12 9v4l2.5 1.8M9.5 2.8h5" />
    {:else if name === "repeat"}<path d="M4.5 12a7.5 7.5 0 0 1 13-5.1L20 9.5M20 4.5v5h-5M19.5 12a7.5 7.5 0 0 1-13 5.1L4 14.5M4 19.5v-5h5" />
    {:else if name === "library"}<rect x="3" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
    {:else if name === "folder"}<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    {:else if name === "check"}<path d="M5 12.5l4.5 4.5L19 7.5" />
    {:else if name === "reset"}<path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 3.5v5h5" />
    {/if}
  </svg>
{/snippet}

{#snippet pick(key: "opens" | "side" | "everyDisplay" | "keepOpen", label: string, note: string, choices: [SideTab[typeof key], string][])}
  <div class="row">
    <div class="label"><span id="tab-{key}">{label}</span><p class="note">{note}</p></div>
    <div class="seg" role="radiogroup" aria-labelledby="tab-{key}">
      {#each choices as [value, name] (name)}
        <label class={{ on: sideTab![key] === value }}><input type="radio" name="tab-{key}" checked={sideTab![key] === value} onchange={() => setSideTab({ [key]: value })} />{name}</label>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet problem(key: string)}
  {#if errors[key]}<p class="problem" role="alert">{errors[key]}</p>{/if}
{/snippet}

<!-- Small pictures of a screen for the after-capture choices. -->
{#snippet scene(kind: AfterCapture)}
  <svg class="scene" viewBox="0 0 132 80" aria-hidden="true">
    <defs>
      <linearGradient id="desk-{kind}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a4a68" /><stop offset="1" stop-color="#26304a" /></linearGradient>
    </defs>
    <rect width="132" height="80" fill="url(#desk-{kind})" />
    <rect width="132" height="6" fill="#000" opacity=".28" />
    {#if kind === "card"}
      <rect x="14" y="16" width="62" height="42" rx="3.5" fill="#fff" opacity=".13" />
      <rect x="84" y="46" width="42" height="28" rx="4" fill="#1e1e20" stroke="#fff" stroke-opacity=".22" stroke-width=".7" />
      <rect x="87.5" y="49.5" width="35" height="14" rx="2" fill="#5b7db8" />
      <rect x="87.5" y="66.5" width="16" height="4" rx="2" fill="#1e8cff" /><rect x="106" y="66.5" width="16.5" height="4" rx="2" fill="#fff" opacity=".22" />
    {:else if kind === "editor"}
      <rect x="12" y="13" width="108" height="60" rx="4" fill="#1e1e20" stroke="#fff" stroke-opacity=".22" stroke-width=".7" />
      <path d="M12 23V17a4 4 0 0 1 4-4h100a4 4 0 0 1 4 4v6z" fill="#2f2f33" />
      <circle cx="17" cy="18" r="1.4" fill="#ff5f57" /><circle cx="21.5" cy="18" r="1.4" fill="#febc2e" /><circle cx="26" cy="18" r="1.4" fill="#28c840" />
      <g fill="#fff" opacity=".35"><rect x="48" y="16" width="4.5" height="4.5" rx="1.2" /><rect x="55" y="16" width="4.5" height="4.5" rx="1.2" /><rect x="62" y="16" width="4.5" height="4.5" rx="1.2" /><rect x="69" y="16" width="4.5" height="4.5" rx="1.2" /></g>
      <rect x="20" y="30" width="66" height="36" rx="2" fill="#5b7db8" />
      <path d="M36 57l22-14M58 43l-7 .8M58 43l-3.6 6" stroke="#ff453a" stroke-width="2.4" stroke-linecap="round" fill="none" />
      <rect x="93" y="30" width="21" height="4" rx="2" fill="#fff" opacity=".22" /><rect x="93" y="38" width="21" height="4" rx="2" fill="#fff" opacity=".14" /><rect x="93" y="46" width="14" height="4" rx="2" fill="#1e8cff" />
    {:else}
      <rect x="14" y="16" width="62" height="42" rx="3.5" fill="#fff" opacity=".13" />
      <rect x="58" y="32" width="40" height="30" rx="3" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="1" stroke-dasharray="3 2.4" />
      <circle cx="98" cy="62" r="8" fill="#30d158" /><path d="M94.4 62.2l2.6 2.6 4.6-5" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round" />
    {/if}
  </svg>
{/snippet}

{#snippet row(s: Shortcut)}
  <div class={["row", "key", { live: recording === s.id }]}>
    <span class="glyph">{@render icon(s.id)}</span>
    <div class="label">
      <span>{s.label}</span>
      {#if errors[s.id]}
        {@render problem(s.id)}
      {:else if recording === s.id}
        <p class="note">Esc to cancel, Delete for none</p>
      {:else if s.failed}
        <p class="problem">Not working. Another app may be using it.</p>
      {:else if s.id === "region"}
        <p class="note">Region, window, screen, scrolling or text: choose on the capture screen</p>
      {/if}
    </div>
    {#if !s.isDefault && recording !== s.id}
      <button class="ghost" aria-label="Put back the default for {s.label}" title="Put back the default" onclick={() => resetShortcut(s.id)}>{@render icon("reset", 14)}</button>
    {/if}
    <button
      class="keys"
      aria-label="{s.label}: {s.keys.join(' ') || 'no shortcut'}. Click to change."
      aria-pressed={recording === s.id}
      title={recording === s.id ? "" : "Click to change"}
      onclick={() => (recording === s.id ? stopRecording() : record(s.id))}
    >
      {#if recording === s.id}
        {#if held.length}{#each held as k (k)}<kbd>{k}</kbd>{/each}<span class="caret"></span>{:else}<span class="prompt">Type a shortcut</span>{/if}
      {:else if s.keys.length}
        {#each s.keys as k, i (i)}<kbd>{k}</kbd>{/each}
      {:else}
        <span class="none">Add shortcut</span>
      {/if}
    </button>
  </div>
{/snippet}

{#if permitted === null || !ready}
  <div class="blank" data-tauri-drag-region></div>
{:else if welcome}
  <div class={["welcome", { opening }]} bind:this={welcomeEl} data-tauri-drag-region>
    {#if practice}
      <img class="practice" src={practice} alt="Your capture" draggable="false" />
    {:else}
      <img bind:this={iconEl} src={appIcon} alt="" width="104" height="104" draggable="false" />
    {/if}
    {#if permitted}
      <h1>{practice === null ? "Try your first capture" : "Nice grab!"}</h1>
    {:else}
      <span class="hello">Welcome to</span>
      <h1 class="mark"><Wordmark width={196} /></h1>
      <p class="promise">Grab that. Mark it up. Find it later.</p>
    {/if}
    {#if permitted}
      {#if practice === null}
        <p>
          {#if regionKeys.length}Press <span class="combo">{#each regionKeys as k (k)}<kbd>{k}</kbd>{/each}</span>, or click the button. Then{:else}Click the button, then{/if}
          drag over anything on your screen.
        </p>
        <div class="actions">
          <button class="pill primary big" onclick={() => attempt("welcome", () => invoke("capture_in_app", { kind: "region" }))}>Capture a Region</button>
        </div>
        {@render problem("welcome")}
        <button class="link" onclick={finishWelcome}>Skip</button>
        <div class="coming"><MoveLibrary welcome done={finishWelcome} /></div>
      {:else}
        <p>{keys("It's already copied, so ⌘V pastes it anywhere, and it's kept in your Library.")}</p>
        <p>{after === "card" ? "The card in the corner lets you edit, save or pin it. " : ""}GrabThat waits {names.waits} for the next one.</p>
        <div class="actions">
          <button class="pill primary big" onclick={finishWelcome}>Open the Library</button>
        </div>
        {@render problem("welcome")}
      {/if}
    {:else}
      <p>To take captures, GrabThat needs permission to see your screen. Your captures stay on this {names.computer}.</p>
      <ol>
        <li class={{ done: asked }}><b>{#if asked}{@render icon("check", 13)}{:else}1{/if}</b><span>Turn on <strong>GrabThat</strong> under Screen Recording</span></li>
        <li><b>2</b><span>Reopen GrabThat, so macOS applies the change</span></li>
      </ol>
      <div class="actions">
        {#if asked}
          <button class="pill big" onclick={() => attempt("welcome", () => invoke("open_privacy_settings"))}>Open System Settings</button>
          <button class="pill primary big" onclick={() => attempt("welcome", () => invoke("relaunch"))}>Reopen GrabThat</button>
        {:else}
          <button class="pill primary big" onclick={allow}>Allow Screen Recording</button>
        {/if}
      </div>
      {@render problem("welcome")}
      <button class="link" onclick={() => { welcome = false; checkPermission(); }}>Not now</button>
    {/if}
  </div>
  {#if opening && !permitted && welcomeEl && iconEl}
    <Opening host={welcomeEl} icon={iconEl} done={() => (opening = false)} />
  {/if}
{:else}
  <div class="settings" inert={about}>
    <nav aria-label="Settings">
      <div class="lights" data-tauri-drag-region></div>
      {#each panes as p (p.id)}
        <button class={["nav", { on: pane === p.id, coming: p.id === "dev" && !devLanded }]} {@attach p.id === "dev" && ((el) => void (devRow = el))} aria-current={pane === p.id ? "page" : undefined} onclick={() => { stopRecording(); pane = p.id; }}>
          {@render icon(p.id)}<span>{p.label}</span>
          {#if p.id === "shortcuts" && shortcuts.rows.some((r) => r.failed)}<i class="alert" title="A shortcut isn't working"></i>{/if}
        </button>
      {/each}
      <button class="nav about" bind:this={aboutBtn} onclick={() => { stopRecording(); about = true; }}>
        <img src={appIcon} alt="" width="30" height="30" draggable="false" />
        <span><strong>About GrabThat</strong>{version ? `Version ${version}` : ""}</span>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>
    </nav>

    <main>
      <header data-tauri-drag-region><h1 data-tauri-drag-region>{panes.find((p) => p.id === pane)?.label}</h1></header>
      <div class="scroll">
        {#if pane === "general"}
          {#if !permitted}
            <div class="banner" role="status">
              <div class="label">
                <strong>Screen Recording is off</strong>
                <p class="note">Captures won't work until you allow it.</p>
              </div>
              <button class="pill" onclick={() => (welcome = true)}>Set Up…</button>
            </div>
          {/if}

          {#if updates.release}
            <div class="banner news" role="status">
              <div class="label">
                <strong>GrabThat {updates.release.version} is available</strong>
                <p class="note">You have {updates.current}.</p>
              </div>
              <button class="pill" onclick={() => attempt("news", () => invoke("update_window"))}>See What's New</button>
            </div>
          {/if}

          <section aria-labelledby="after-h">
            <h2 id="after-h">After a capture</h2>
            <div class="choices">
              {#each AFTER as a (a.id)}
                <label class={["choice", { on: after === a.id }]}>
                  <input type="radio" name="after" value={a.id} checked={after === a.id} onchange={() => pickAfter(a.id)} />
                  <span class="picture">{@render scene(a.id)}</span>
                  <span class="name">{a.label}</span>
                  <span class="note">{a.note}</span>
                </label>
              {/each}
            </div>
            <p class="under">Every capture is copied to the clipboard and kept in your Library, whichever you choose.</p>
            {@render problem("after")}
          </section>

          <section aria-labelledby="captures-h">
            <h2 id="captures-h">Captures</h2>
            <div class="group">
              <label class="row">
                <div class="label">
                  <span>Adjust before capturing</span>
                  <p class="note">On the capture screen, a selection stays after you let go, so you can pull its edges first. Off captures it straight away.</p>
                  {@render problem("adjust")}
                </div>
                <input class="switch" type="checkbox" role="switch" checked={adjust} onchange={(e) => toggleAdjust(e.currentTarget)} />
              </label>
              <label class="row">
                <div class="label">
                  <span>Window shadow</span>
                  <p class="note">Window captures include the shadow around the window. Off keeps only the window. Either way the background is clear.</p>
                  {@render problem("shadow")}
                </div>
                <input class="switch" type="checkbox" role="switch" checked={shadow} onchange={(e) => toggleShadow(e.currentTarget)} />
              </label>
              <label class="row">
                <div class="label">
                  <span>Mouse pointer</span>
                  <p class="note">Region, window and screen captures include the pointer. You can move or delete it in the editor. P switches it while you capture.</p>
                  {@render problem("pointer")}
                </div>
                <input class="switch" type="checkbox" role="switch" checked={pointer} onchange={(e) => togglePointer(e.currentTarget)} />
              </label>
              {#if can.readWebsites}
                <label class="row">
                  <div class="label">
                    <span>Save the website</span>
                    <p class="note">Keeps the page's address with captures of a browser, so you can search by site and go back to the page. Addresses can hold private details; they stay in your Library on this {names.computer}. Private windows are skipped when the browser marks them.</p>
                    {@render problem("websites")}
                  </div>
                  <input class="switch" type="checkbox" role="switch" checked={websites} onchange={(e) => toggleWebsites(e.currentTarget)} />
                </label>
              {/if}
              {#if can.asksToControl && websites && !readable}
                <div class="row need" role="status">
                  <div class="label">
                    <span>Allow Accessibility to finish</span>
                    <p class="note">macOS keeps a browser's address behind this permission. GrabThat uses it only to read the page's address when you capture, and to scroll for you in Auto-scroll. {#if askedToRead}Turn on GrabThat in the list, then come back here.{/if}</p>
                  </div>
                  <button class="pill" onclick={allowReading}>{askedToRead ? "Open System Settings" : "Allow…"}</button>
                </div>
              {/if}
            </div>
          </section>

          <section aria-labelledby="app-h">
            <h2 id="app-h">App</h2>
            <div class="group">
              {#if can.openAtLogin}
                <label class="row">
                  <div class="label">
                    <span>Open at login</span>
                    <p class="note">Starts quietly {names.waits}, ready for your shortcuts.</p>
                    {@render problem("login")}
                  </div>
                  <input class="switch" type="checkbox" role="switch" checked={atLogin} onchange={(e) => toggleLogin(e.currentTarget)} />
                </label>
              {/if}
              <div class="row">
                <div class="label">
                  <span id="updates">Look for updates</span>
                  <p class="note">Asks GitHub for the latest version when GrabThat opens and once a day. Your captures and how you use GrabThat are never sent.</p>
                  <p class="note" role="status">{checking ? "Checking…" : upToDate ? "You're up to date." : ""}</p>
                  {@render problem("updates")}
                </div>
                <button class="pill" disabled={checking} onclick={checkNow}>Check Now</button>
                <input class="switch" type="checkbox" role="switch" aria-labelledby="updates" checked={updates.on} onchange={(e) => toggleUpdates(e.currentTarget)} />
              </div>
              <div class="row">
                <div class="label">
                  <span>Library folder</span>
                  <p class="note">Pictures › GrabThat</p>
                  {@render problem("reveal")}
                </div>
                <button class="pill" onclick={() => attempt("reveal", () => invoke("reveal_library_folder"))}>{names.reveal}</button>
              </div>
              {#if can.asksToSee && permitted}
                <div class="row">
                  <div class="label"><span>Screen Recording</span></div>
                  <span class="ok">{@render icon("check", 14)}Allowed</span>
                </div>
              {/if}
            </div>
          </section>
        {:else if pane === "appearance"}
          <section aria-labelledby="windows-h">
            <h2 id="windows-h">Windows</h2>
            <div class="group">
              <div class="row">
                <div class="label"><span id="look">Light or dark</span><p class="note">Capture tools stay dark over other apps.</p></div>
                <div class="seg" role="radiogroup" aria-labelledby="look">
                  {#each LOOKS as l (l.id)}
                    <label class={{ on: look === l.id }}><input type="radio" name="look" value={l.id} bind:group={look} onchange={() => setAppearance(look)} />{l.label}</label>
                  {/each}
                </div>
              </div>
              <div class="row">
                <div class="label"><span id="side">Title bar buttons</span><p class="note">Where Settings, Report a Bug and updates are in the editor and Library.</p></div>
                <div class="seg" role="radiogroup" aria-labelledby="side">
                  {#each SIDES as s (s.id)}
                    <label class={{ on: side === s.id }}><input type="radio" name="side" value={s.id} bind:group={side} onchange={() => setSide(side)} />{s.label}</label>
                  {/each}
                </div>
              </div>
              <label class="row">
                <div class="label">
                  <span>Transparency</span>
                  <p class="note">See-through, blurred toolbar and panels in the editor and Library. Off makes them solid.</p>
                </div>
                <input class="switch" type="checkbox" role="switch" checked={savedGlass()} onchange={(e) => setGlass(e.currentTarget.checked)} />
              </label>
              <label class="row">
                <div class="label">
                  <span>Animations</span>
                  <p class="note">{macStill() ? `Already off: ${names.still}.` : "Things slide, fade and settle into place. Off, they're just there."}</p>
                </div>
                <input class="switch" type="checkbox" role="switch" checked={savedMotion()} onchange={(e) => setMotion(e.currentTarget.checked)} />
              </label>
            </div>
          </section>

          <section aria-labelledby="menus-h">
            <h2 id="menus-h">Side menus in the editor</h2>
            <div class="group"><MenuSizeRow /></div>
          </section>

          <section aria-labelledby="cursor-h">
            <h2 id="cursor-h">Pointer in the editor</h2>
            <div class="choices two" role="radiogroup" aria-labelledby="cursor-h">
              {#each CURSOR_STYLES as c (c.id)}
                <label class={["choice", { on: cursors === c.id }]}>
                  <input type="radio" name="cursors" value={c.id} bind:group={cursors} onchange={() => setCursors(cursors)} />
                  <span class="pointers">
                    {#if c.id === "mac"}
                      <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true"><path d="M11 6v17l4-3.8 2.600 6 2.900-1.200-2.600-6H23.500z" fill="#000" stroke="#fff" stroke-width="1.5" stroke-linejoin="round" /></svg>
                    {:else}
                      {#each SAMPLES as name (name)}<img src={cursorPicture(c.id, name)} alt="" width="30" height="30" draggable="false" />{/each}
                    {/if}
                  </span>
                  <span class="name">{c.label}</span>
                  {#if c.note}<span class="note">{c.note}</span>{/if}
                </label>
              {/each}
            </div>
            <p class="under">{cursors === "mac" ? "The pointer stays the same whatever tool you're using." : "The pointer shows the tool you're using, and changes over anything you can move, resize or turn."}</p>
          </section>

          <section aria-labelledby="tips-h">
            <h2 id="tips-h">Tips</h2>
            <div class="group">
              <label class="row">
                <div class="label">
                  <span>Editor tool tips</span>
                  <p class="note">A line under the picture in the editor, on how to use the tool you picked.</p>
                </div>
                <input class="switch" type="checkbox" role="switch" checked={tips} onchange={(e) => editorTips.set((tips = e.currentTarget.checked))} />
              </label>
              <label class="row">
                <div class="label">
                  <span>Capture tool tips</span>
                  <p class="note">On the capture screen, pointing at a button shows its name and key.</p>
                </div>
                <input class="switch" type="checkbox" role="switch" checked={captureTips.saved()} onchange={(e) => captureTips.set(e.currentTarget.checked)} />
              </label>
            </div>
          </section>
        {:else if pane === "side"}
          <p class="lead">A small tab at the edge of the screen that opens GrabThat. Drag it up, down or across, and it snaps to the nearest side.</p>
          {#if sideTab}
            <section aria-label="Side tab">
              <div class="group">
                <label class="row">
                  <div class="label"><span>Show the side tab</span><p class="note">Off, the icon by the clock still opens the sidebar.</p></div>
                  <input class="switch" type="checkbox" role="switch" checked={sideTab.on} onchange={(e) => setSideTab({ on: e.currentTarget.checked })} />
                </label>
                {@render pick("opens", "Clicking the tab opens", "The sidebar menu has the capture ring and your newest captures. The capture menu is just the list.", [["sidebar", "Sidebar menu"], ["capture", "Capture menu"]])}
                <div class="row">
                  <div class="label"><label for="tab-size">Sidebar size</label><p class="note">The sidebar comes out to show you as you slide.</p></div>
                  <input id="tab-size" class="slider" type="range" min={SIZES[0]} max={SIZES[1]} step="5" value={sideTab.size} title="Double-click for the usual size" oninput={(e) => sizeSidebar(+e.currentTarget.value)} ondblclick={() => sizeSidebar(100)} {@attach rangeFill(sideTab.size)} />
                  <span class="num">{sideTab.size}%</span>
                </div>
                {@render pick("side", "Side", "Which edge of the screen it's on.", [["left", "Left"], ["right", "Right"]])}
                {@render pick("everyDisplay", "Display", "Which screens have the tab.", [[false, "Main"], [true, "Every"]])}
                <label class="row">
                  <div class="label"><span>Hide in full screen</span><p class="note">Out of the way during videos, games and presentations.</p></div>
                  <input class="switch" type="checkbox" role="switch" checked={sideTab.hideInFullScreen} onchange={(e) => setSideTab({ hideInFullScreen: e.currentTarget.checked })} />
                </label>
                {@render pick("keepOpen", "Sidebar after a capture", "Keep open is the pin at the top of the sidebar. It also stays when you click somewhere else.", [[false, "Tuck away"], [true, "Keep open"]])}
              </div>
              {@render problem("side")}
            </section>
          {:else}{@render problem("side")}{/if}
        {:else if pane === "shortcuts"}
          <section aria-label="Shortcuts">
            <p class="lead">These work in every app. Click one to change it.</p>
            <div class="group">
              {#each shortcuts.rows as s (s.id)}{@render row(s)}{/each}
            </div>
            <div class="foot">
              {@render problem("shortcuts")}
              <button class="pill" disabled={!changedKeys} onclick={() => resetShortcut()}>Restore Defaults</button>
            </div>
          </section>
          <section aria-labelledby="screen-h">
            <h2 id="screen-h">On the capture screen</h2>
            <div class="group">
              {#each SCREEN_KEYS as [what, on] (what)}
                <div class="row"><div class="label">{what}</div><span class="combo">{#each on as k (k)}<kbd>{keys(k)}</kbd>{/each}</span></div>
              {/each}
            </div>
          </section>
        {:else if pane === "library"}
          <section aria-labelledby="move-h">
            <h2 id="move-h">{first(names.another)}, or a backup</h2>
            <MoveLibrary />
          </section>
        {:else if pane === "dev"}
          <p class="lead">Odds and ends for looking under the hood. Nothing here touches your captures.</p>
          <section aria-labelledby="play-h">
            <h2 id="play-h">Play again</h2>
            <div class="group">
              <div class="row">
                <div class="label"><span>Opening</span><p class="note">The first welcome, as on a new {names.computer}. Not now brings you back.</p></div>
                <button class="pill" onclick={replayOpening}>Play</button>
              </div>
              <div class="row">
                <div class="label"><span>Finding this page</span><p class="note">Without the ten clicks.</p></div>
                <button class="pill" onclick={() => { foundAt = null; playFound(); }}>Play</button>
              </div>
            </div>
          </section>
          <section aria-labelledby="hidden-h">
            <h2 id="hidden-h">Hidden things</h2>
            <div class="group">
              {#if stack !== null}
                <label class="row">
                  <div class="label">
                    <span>Tolerance Stack tool</span>
                    <p class="note">Off, it's hidden until you find it again, surprise and all. Its saved looks are kept.</p>
                    {@render problem("stack")}
                  </div>
                  <input class="switch" type="checkbox" role="switch" checked={stack} onchange={(e) => toggleStack(e.currentTarget)} />
                </label>
              {/if}
              <div class="row">
                <div class="label"><span>This page</span><p class="note">Ten clicks on the icon in About bring it back.</p></div>
                <button class="pill" onclick={putAway}>Hide</button>
              </div>
            </div>
          </section>
          <section aria-labelledby="folders-h">
            <h2 id="folders-h">Folders</h2>
            <div class="group">
              <div class="row">
                <div class="label"><span>Log</span><p class="note">What GrabThat wrote down as it ran.</p></div>
                <button class="pill" onclick={() => attempt("folders", () => invoke("open_app_folder", { log: true }))}>{names.reveal}</button>
              </div>
              <div class="row">
                <div class="label"><span>Settings and looks</span><p class="note">The files your choices are kept in.</p></div>
                <button class="pill" onclick={() => attempt("folders", () => invoke("open_app_folder", { log: false }))}>{names.reveal}</button>
              </div>
            </div>
            {@render problem("folders")}
          </section>
        {:else if exp}
          <p class="lead">How captures leave GrabThat when you save, export or drag them out. Your Library always keeps the full-size original.</p>
          <section aria-labelledby="format-h">
            <h2 id="format-h">Image</h2>
            <div class="group">
              <div class="row">
                <div class="label"><span id="fmt">Format</span><p class="note">{format?.note}</p></div>
                <div class="seg" role="radiogroup" aria-labelledby="fmt">
                  {#each FORMATS as f (f.id)}
                    <label class={{ on: exp.format === f.id }}><input type="radio" name="format" value={f.id} bind:group={exp.format} onchange={() => saveExport()} />{f.label}</label>
                  {/each}
                </div>
              </div>
              {#if exp.format === "jpeg" || exp.format === "pdf"}
                <div class="row">
                  <label class="label" for="quality">Quality</label>
                  <input id="quality" class="slider" type="range" min="40" max="100" bind:value={exp.jpegQuality} oninput={() => saveExport(200)} {@attach rangeFill(exp.jpegQuality)} />
                  <span class="num">{exp.jpegQuality}%</span>
                </div>
              {/if}
              <div class="row">
                <div class="label">
                  <span id="size">Size</span>
                  <p class="note">{exp.oneX ? "Half the pixels on a Retina screen. Also applies to copies." : "Every pixel, as sharp as your screen."}</p>
                </div>
                <div class="seg" role="radiogroup" aria-labelledby="size">
                  <label class={{ on: !exp.oneX }}><input type="radio" name="size" value={false} bind:group={exp.oneX} onchange={() => saveExport()} />Full</label>
                  <label class={{ on: exp.oneX }}><input type="radio" name="size" value={true} bind:group={exp.oneX} onchange={() => saveExport()} />1x</label>
                </div>
              </div>
            </div>
          </section>

          <section aria-labelledby="files-h">
            <h2 id="files-h">Files</h2>
            <div class="group">
              <div class="row">
                <div class="label">
                  <span>Save to</span>
                  <p class="note path" title={folderShown}>{niceFolder}</p>
                </div>
                {#if exp.folder}<button class="ghost" aria-label="Back to Pictures › GrabThat" title="Back to Pictures › GrabThat" onclick={() => { exp!.folder = null; saveExport(); }}>{@render icon("reset", 14)}</button>{/if}
                <button class="pill" onclick={pickFolder}>Choose…</button>
              </div>
              <div class="row tall">
                <label for="template">File name</label>
                <input
                  id="template"
                  bind:this={nameInput}
                  type="text"
                  spellcheck="false"
                  autocomplete="off"
                  bind:value={exp.nameTemplate}
                  oninput={() => nameChanged()}
                  onblur={() => { if (exp && !exp.nameTemplate.trim()) { exp.nameTemplate = DEFAULT_NAME; nameChanged(0); } }}
                />
                <div class="tokens" role="group" aria-label="Add to the file name">
                  {#each TOKENS as [label, token] (token)}<button title="Add {token}" onmousedown={(e) => e.preventDefault()} onclick={() => addToken(token)}>{label}</button>{/each}
                </div>
                <p class="note example">{namePreview}.{exp.format === "jpeg" ? "jpg" : exp.format}</p>
              </div>
            </div>
            {@render problem("export")}
          </section>
        {:else}
          <!-- The export settings couldn't be read: say why rather than show an empty page. -->
          <section aria-label="Export">{@render problem("export")}</section>
        {/if}
      </div>
    </main>
  </div>
  {#if about}
    <div class="over" transition:slide><About onback={leaveAbout} onfound={foundDev} /></div>
  {/if}
  {#if reveal === "in" && devRow}
    <DevEntrance from={foundAt} to={devRow} onland={() => (devLanded = true)} onend={() => (reveal = "said")} />
  {:else if reveal === "said"}
    <DevFound onclose={() => (reveal = null)} />
  {/if}
{/if}

<style>
  :global(html[data-view="settings"] body) {
    margin: 0;
    background: var(--bg);
    overflow: hidden;
  }
  .settings,
  .welcome,
  .blank {
    position: fixed;
    inset: 0;
    background: var(--bg);
    color: light-dark(#1d1d1f, #f2f2f7);
    font: 13px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif;
    user-select: none;
    -webkit-user-select: none;
  }
  .settings {
    display: flex;
  }
  button,
  input {
    font: inherit;
    color: inherit;
  }
  button {
    border: 0;
    background: none;
    cursor: default;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  button:focus-visible,
  .switch:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  p {
    margin: 0;
  }

  /* ---- Sidebar ---- */
  nav {
    width: 196px;
    flex-shrink: 0;
    box-sizing: border-box;
    padding: 0 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    background: var(--bg-side);
    border-right: 1px solid light-dark(rgba(0, 0, 0, 0.042), rgba(255, 255, 255, 0.06));
  }
  .lights {
    height: 52px; /* room for the window buttons */
    flex-shrink: 0;
  }
  .nav {
    height: 32px;
    padding: 0 10px;
    border-radius: 8px;
    gap: 9px;
    color: light-dark(#3a3a3c, #d1d1d6);
  }
  .nav span {
    flex: 1;
    text-align: left;
  }
  .nav:hover {
    background: light-dark(rgba(0, 0, 0, 0.035), rgba(255, 255, 255, 0.05));
  }
  .nav.on {
    background: rgba(30, 140, 255, 0.22);
    color: var(--text);
  }
  .nav.coming {
    visibility: hidden;
  }
  .alert {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #ff9f0a;
  }
  .about {
    margin-top: auto;
    height: 44px;
    padding: 0 8px 0 6px;
  }
  .about strong {
    display: block;
    font-size: 12px;
    color: var(--text);
  }
  .about span {
    line-height: 1.3;
    color: var(--text-5);
    font-size: 11px;
  }
  .about svg {
    color: var(--text-5);
  }
  .over {
    position: fixed;
    inset: 0;
    z-index: 5;
  }

  /* ---- Content ---- */
  main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  header {
    height: 52px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    padding: 0 26px;
  }
  h1 {
    margin: 0;
    font-size: 17px;
    font-weight: 650;
    letter-spacing: -0.01em;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 26px 28px;
  }
  section + section,
  .banner + section {
    margin-top: 24px;
  }
  h2 {
    margin: 0 0 8px 2px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-5);
  }
  .lead {
    margin: 0 2px 16px;
    color: var(--text-4);
    max-width: 60ch;
  }
  .group {
    border-radius: 12px;
    background: light-dark(#ffffff, rgba(255, 255, 255, 0.045));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  .row {
    min-height: 30px;
    padding: 9px 14px;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .row + .row {
    border-top: 1px solid light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
  }
  .label {
    flex: 1;
    min-width: 0;
  }
  .note {
    display: block;
    margin-top: 2px;
    font-size: 12px;
    color: var(--text-5);
  }
  .under {
    margin: 10px 2px 0;
    font-size: 12px;
    color: var(--text-5);
  }
  .problem {
    margin-top: 2px;
    font-size: 12px;
    color: light-dark(#b25000, #ff9f0a);
  }
  section > .problem {
    margin: 8px 2px 0;
  }
  .path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ok {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: light-dark(#248a3d, #30d158);
    font-weight: 500;
  }
  .banner {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 11px 14px;
    border-radius: 12px;
    background: rgba(255, 159, 10, 0.12);
    border: 1px solid rgba(255, 159, 10, 0.3);
  }
  .banner.news {
    background: color-mix(in srgb, var(--tangerine) 12%, transparent);
    border-color: color-mix(in srgb, var(--tangerine) 34%, transparent);
  }
  .banner + .banner {
    margin-top: 10px;
  }
  .banner .note {
    color: light-dark(#3a3a3c, #d1d1d6);
  }

  .pill {
    height: 28px;
    padding: 0 12px;
    border-radius: 999px;
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
    font-weight: 500;
    white-space: nowrap;
  }
  .pill:hover:not(:disabled) {
    background: light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
  }
  .pill:disabled {
    opacity: 0.4;
  }
  .pill.primary {
    background: var(--soft);
    border-color: transparent;
    color: var(--text);
  }
  .pill.primary:hover:not(:disabled) {
    background: var(--soft-hover);
  }
  .pill.big {
    height: 34px;
    padding: 0 18px;
  }
  .ghost {
    width: 26px;
    height: 26px;
    padding: 0;
    justify-content: center;
    border-radius: 8px;
    color: var(--text-5);
  }
  .ghost:hover {
    background: light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
    color: light-dark(#1d1d1f, #f2f2f7);
  }

  /* ---- After a capture ---- */
  .choices {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
  }
  .choices.two {
    grid-template-columns: repeat(2, 1fr);
  }
  .choice {
    display: flex;
    flex-direction: column;
    padding: 7px 7px 10px;
    border-radius: 12px;
    background: light-dark(#ffffff, rgba(255, 255, 255, 0.045));
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  .choice:hover {
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
  }
  .choice.on {
    background: rgba(30, 140, 255, 0.16);
    box-shadow: inset 0 0 0 1.5px var(--azure);
  }
  .choice:has(input:focus-visible) {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  .choice input,
  .seg input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .picture {
    display: block;
    border-radius: 7px;
    overflow: hidden;
    line-height: 0;
  }
  /* On white and on dark, as they're made to show on both. */
  .pointers {
    height: 58px;
    border-radius: 7px;
    display: flex;
    align-items: center;
    justify-content: space-evenly;
    background: linear-gradient(90deg, #f2f3f6 50%, #3a4a68 50%);
  }
  .scene {
    width: 100%;
    height: auto;
  }
  .name {
    margin: 9px 5px 0;
    font-weight: 600;
  }
  .choice .note {
    margin: 2px 5px 0;
  }
  .choice.on .note {
    color: light-dark(#0b5cc0, #c7dcff);
  }

  /* ---- Controls ---- */
  .switch {
    appearance: none;
    -webkit-appearance: none;
    flex-shrink: 0;
    width: 38px;
    height: 22px;
    margin: 0;
    border-radius: 11px;
    background: light-dark(rgba(0, 0, 0, 0.112), rgba(255, 255, 255, 0.16));
    position: relative;
    transition: background 0.15s;
  }
  .switch::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
    transition: transform 0.15s;
  }
  .switch:checked {
    background: var(--azure);
  }
  .switch:checked::after {
    transform: translateX(16px);
  }
  .seg {
    display: flex;
    flex-shrink: 0;
    padding: 2px;
    border-radius: 9px;
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.28));
  }
  .seg label {
    position: relative;
    padding: 4px 13px;
    border-radius: 7px;
    color: light-dark(#3a3a3c, #d1d1d6);
    font-weight: 500;
  }
  .seg label.on {
    background: var(--soft);
    color: var(--text);
  }
  .seg label:has(input:focus-visible) {
    outline: 2px solid #409cff;
    outline-offset: 2px;
  }
  .slider {
    width: 190px;
  }
  .num {
    width: 38px;
    text-align: right;
    color: var(--text-4);
    font-variant-numeric: tabular-nums;
  }
  .tall {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding-bottom: 12px;
  }
  .tall input {
    height: 32px;
    box-sizing: border-box;
    padding: 0 11px;
    border-radius: 9px;
    border: 1px solid light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.28));
    outline: 0;
    user-select: text;
    -webkit-user-select: text;
  }
  .tall input:focus {
    border-color: var(--azure);
    box-shadow: 0 0 0 3px rgba(30, 140, 255, 0.25);
  }
  .tokens {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .tokens button {
    height: 24px;
    padding: 0 10px;
    border-radius: 999px;
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
    font-size: 12px;
    color: light-dark(#3a3a3c, #d1d1d6);
  }
  .tokens button:hover {
    background: light-dark(rgba(0, 0, 0, 0.098), rgba(255, 255, 255, 0.14));
    color: var(--text);
  }
  .example {
    overflow-wrap: anywhere;
  }

  /* ---- Shortcuts ---- */
  .key {
    /* Tall enough for a second line, so rows don't jump while recording. */
    min-height: 36px;
    padding-block: 7px;
  }
  .key.live {
    background: rgba(30, 140, 255, 0.1);
  }
  .key:first-child {
    border-radius: 11px 11px 0 0;
  }
  .key:last-child {
    border-radius: 0 0 11px 11px;
  }
  .glyph {
    display: flex;
    color: var(--text-4);
  }
  .keys {
    min-width: 116px;
    height: 30px;
    padding: 0 6px;
    justify-content: flex-end;
    gap: 4px;
    border-radius: 9px;
    border: 1px solid transparent;
  }
  .keys:hover {
    background: light-dark(rgba(0, 0, 0, 0.042), rgba(255, 255, 255, 0.06));
  }
  .live .keys {
    justify-content: center;
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.28));
    border-color: var(--azure);
    box-shadow: 0 0 0 3px rgba(30, 140, 255, 0.25);
  }
  kbd {
    min-width: 22px;
    height: 22px;
    box-sizing: border-box;
    padding: 0 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font: 500 12px/1 -apple-system, system-ui, sans-serif;
    border-radius: 6px;
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    box-shadow: inset 0 -1px 0 rgba(0, 0, 0, 0.35), 0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    color: light-dark(#1d1d1f, #f2f2f7);
  }
  .prompt {
    color: light-dark(#0b6fe0, #8ec5ff);
  }
  .none {
    color: var(--text-5);
  }
  .caret {
    width: 1.5px;
    height: 15px;
    background: var(--azure);
    animation: blink 1s steps(2) infinite;
  }
  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
  .foot {
    margin-top: 14px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
  }

  /* ---- Welcome ---- */
  .welcome {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 0 40px;
    background: radial-gradient(90% 70% at 50% 0%, light-dark(#e3e9f7, #2b3040), var(--bg) 75%);
  }
  /* The opening brings these in (Opening.svelte); without it they simply show. */
  .welcome.opening > * {
    opacity: var(--rest, 0);
  }
  .welcome.opening > img {
    opacity: var(--icon, 0);
  }
  .welcome.opening > .hello,
  .welcome.opening > h1.mark {
    opacity: var(--name, 0);
    transform: translateY(calc((1 - var(--name, 0)) * -14px));
  }
  .welcome.opening > p.promise {
    opacity: var(--tag, 0);
    transform: translateY(calc((1 - var(--tag, 0)) * 8px));
  }
  .welcome h1 {
    margin: 14px 0 8px;
    font-size: 24px;
  }
  .welcome img {
    filter: drop-shadow(0 10px 22px rgba(0, 0, 0, 0.28));
  }
  .welcome img.practice {
    max-width: 300px;
    max-height: 170px;
    border-radius: 8px;
  }
  .welcome .coming {
    width: 400px;
    margin-top: 30px;
  }
  .combo {
    display: inline-flex;
    gap: 3px;
    vertical-align: middle;
  }
  .hello {
    margin-top: 18px;
    font-size: 15px;
    color: var(--text-5);
  }
  .welcome h1.mark {
    margin: 8px 0 6px;
  }
  .welcome > p.promise {
    margin: 6px 0 10px;
    font-size: 16px;
    color: var(--text-2);
  }
  .welcome > p:not(.problem) {
    max-width: 44ch;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-3);
  }
  ol {
    list-style: none;
    margin: 24px 0 0;
    padding: 0;
    width: 380px;
    text-align: left;
    border-radius: 12px;
    background: light-dark(rgba(0, 0, 0, 0.035), rgba(255, 255, 255, 0.05));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  li {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 11px 14px;
  }
  li + li {
    border-top: 1px solid light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
  }
  li b {
    width: 22px;
    height: 22px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    font-size: 12px;
    background: light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
  }
  li.done b {
    background: var(--soft);
  }
  .actions {
    margin-top: 24px;
    display: flex;
    gap: 10px;
  }
  .link {
    margin-top: 14px;
    color: var(--text-5);
  }
  .link:hover {
    color: light-dark(#1d1d1f, #f2f2f7);
  }
</style>
