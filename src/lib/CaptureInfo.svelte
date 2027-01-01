<script lang="ts">
  // Everything known about a capture (PRD LB-13): where it came from, when, and its file. Opened
  // by Get Info on a capture in the Library or the editor's recent bar, or Info in Quick Look.
  import { fileName, foldersOf } from "./paths";
  import { names } from "./names";
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import { onMount, tick, untrack } from "svelte";
  import CloseX from "./CloseX.svelte";
  import { onEvent } from "./events";
  import { fileSize, givenName, nameOf, wholeDate } from "./library";

  type Info = {
    id: number;
    thumb: string;
    thumb_rev: number;
    path: string;
    app: string;
    title: string;
    given: string;
    site: string;
    url: string;
    text: string;
    taken: number;
    modified: number;
    width: number;
    height: number;
    scale: number;
    file_bytes: number | null;
    /** What the file would be called to match its given name, if it isn't yet. */
    rename_to: string | null;
    edited: boolean;
    missing: boolean;
    ocr: number;
    tags: string[];
    /** Grabbed text: the start of it. It has no picture. */
    slip: string | null;
  };

  /** `beside`: a panel next to Quick Look's picture, which follows it, rather than a window. */
  let { id, close, beside = false }: { id: number; close: () => void; beside?: boolean } = $props();

  let info = $state<Info | null>(null);
  let problem = $state("");
  /** What was just copied, to say so on its button. */
  let copied = $state("");
  let noPicture = $state(false);
  let dialog = $state<HTMLElement>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  let name = $state("");
  /** Saves the name as typed. Emptied, it goes back to the one it came with. */
  async function rename() {
    if (!info) return;
    const id = info.id; // Quick Look may have gone on to the next one
    const given = givenName(name, info);
    if (given === info.given) return void (name = nameOf(info));
    await attempt(() => invoke("library_rename", { id, given }));
    load(id);
  }
  async function renameFile() {
    if (!info) return;
    const { id } = info;
    await attempt(() => invoke("library_rename", { id, given: givenName(name, info!), file: true }));
    load(id);
  }
  let field = $state<HTMLInputElement>();
  /** Reads it again, unless another capture is shown by now. A name being typed is left alone. */
  function load(of: number) {
    invoke<Info>("library_info", { id: of }).then(
      (i) => {
        if (of !== id) return;
        if (info?.id !== i.id || document.activeElement !== field) name = nameOf(i);
        info = i;
      },
      (e) => {
        if (of === id) problem = String(e);
      },
    );
  }

  const file = $derived(fileName(info?.path ?? ""));
  const folder = $derived(foldersOf(info?.path ?? ""));
  const points = $derived(info && info.scale > 1 ? `${Math.round(info.width / info.scale)} × ${Math.round(info.height / info.scale)} on screen` : "");

  $effect(() => {
    const now = id;
    untrack(() => {
      problem = "";
      noPicture = false;
      load(now);
    });
  });
  // Tags, a star or a name given elsewhere.
  onMount(() => onEvent("library:changed", () => load(id)));

  async function attempt(change: () => Promise<unknown>) {
    problem = "";
    try {
      await change();
      return true;
    } catch (e) {
      problem = String(e);
      return false;
    }
  }

  async function copy(what: "url" | "title" | "text" | "path") {
    const done = await attempt(() => (what === "path" ? invoke("library_copy_path", { id }) : invoke("library_copy_info", { id, what })));
    if (!done) return;
    copied = what;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = ""), 1500);
  }

  onMount(() => {
    if (!beside) (dialog as HTMLDialogElement).showModal();
    // The page behind hears no keys while this is open. ⌘C is left to copy any text selected.
    // Beside a picture, it takes only what's typed in the name.
    const key = (e: KeyboardEvent) => {
      const typing = e.target === field;
      if (beside && !typing) return;
      if (e.key !== "Tab") e.stopImmediatePropagation();
      if (typing && field && info && (e.key === "Escape" || e.key === "Enter")) {
        e.preventDefault();
        if (e.key === "Escape") name = nameOf(info);
        tick().then(() => field?.blur()); // which saves it
      } else if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i")) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      clearTimeout(timer);
    };
  });
</script>

{#snippet copier(what: "url" | "title" | "text" | "path", label: string)}
  <button class="pill" aria-label="Copy {label}" onclick={() => copy(what)}>{copied === what ? "Copied" : what === "path" ? "Copy Path" : "Copy"}</button>
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Escape closes it too) -->
<svelte:element this={beside ? "aside" : "dialog"} class={{ beside }} bind:this={dialog} role={beside ? "complementary" : "dialog"} aria-labelledby="info-h" onclose={close} onclick={(e: MouseEvent) => !beside && e.target === dialog && close()}>
  <div class="panel">
    <header>
      <h2 id="info-h">Info</h2>
      <button class="x" aria-label="Close" onclick={close}><CloseX /></button>
    </header>
    {#if info}
      <div class="scroll">
        {#if !beside && !noPicture && info.slip === null}
          <div class="top">
            <img src="{convertFileSrc(info.thumb)}?v={info.thumb_rev}" alt="" draggable="false" onerror={() => (noPicture = true)} />
          </div>
        {/if}
        <dl>
          <dt class="name-label">Name</dt>
          <dd>
            <input class="name" type="text" bind:this={field} bind:value={name} placeholder={info.title || info.app} spellcheck="false" autocomplete="off" aria-label="Name" onblur={rename} />
          </dd>
          {#if info.url || info.site}
            <dt>Website</dt>
            <dd>
              <span class="value url">{info.url || info.site}</span>
              {#if info.url}
                <span class="acts">
                  <button class="pill" onclick={() => attempt(() => invoke("library_open_page", { id }))}>Open Page</button>
                  {@render copier("url", "the address")}
                </span>
              {/if}
            </dd>
          {/if}
          {#if info.title && info.given}
            <dt>Window</dt>
            <dd><span class="value">{info.title}</span></dd>
          {/if}
          {#if info.app}
            <dt>App</dt>
            <dd><span class="value">{info.app}</span></dd>
          {/if}
          <dt>Captured</dt>
          <dd><span class="value">{wholeDate(info.taken)}</span></dd>
          {#if info.edited}
            <dt>Edited</dt>
            <dd><span class="value">{wholeDate(info.modified)}</span></dd>
          {/if}
          <dt>Size</dt>
          <dd>
            <span class="value">{#if info.slip === null}{info.width} × {info.height} px{info.file_bytes !== null ? ", " : ""}{/if}{#if info.file_bytes !== null}{fileSize(info.file_bytes)}{/if}</span>
            {#if points}<span class="faint">{points}</span>{/if}
          </dd>
          {#if info.tags.length}
            <dt>Tags</dt>
            <dd><span class="value">{info.tags.join(", ")}</span></dd>
          {/if}
          <dt>File</dt>
          <dd>
            <span class="value">{file}</span>
            <span class={["faint", { lost: info.missing }]}>{info.missing ? "Not found in" : "In"} {folder}</span>
            <span class="acts">
              {#if info.rename_to}<button class="pill" title="Names the file “{info.rename_to}”" onclick={renameFile}>Rename File to Match</button>{/if}
              {#if !info.missing && !beside}<button class="pill" onclick={() => attempt(() => invoke("library_reveal", { id }))}>{names.reveal}</button>{/if}
              {@render copier("path", "the file path")}
            </span>
          </dd>
          <dt>Text</dt>
          <dd>
            {#if info.text.trim()}
              <div class="value text">{info.text}</div>
              <span class="acts">{@render copier("text", "the text")}</span>
            {:else}
              <span class="faint">{info.ocr === 0 ? "Still being read…" : "None found"}</span>
            {/if}
          </dd>
        </dl>
      </div>
    {/if}
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  </div>
</svelte:element>

<style>
  dialog {
    width: 460px;
    max-width: calc(100vw - 40px);
    max-height: min(640px, calc(100vh - 60px));
    padding: 0;
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    border-radius: 16px;
    background: light-dark(rgb(250, 250, 252), rgb(38, 38, 41));
    color: light-dark(#1d1d1f, #f2f2f7);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.4);
    font: 13px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif;
    overflow: hidden;
    outline: none;
  }
  dialog:global([open]) {
    display: flex;
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.28);
  }
  .beside {
    flex: none;
    display: flex;
    width: 320px;
    margin: 0 14px 14px 0;
    overflow: hidden;
    border-radius: 14px;
    background: light-dark(#fff, #2a2a2d);
    box-shadow: 0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.1), rgba(255, 255, 255, 0.12)), 0 8px 26px light-dark(rgba(0, 0, 0, 0.09), rgba(0, 0, 0, 0.35));
  }
  .panel {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  header {
    display: flex;
    align-items: center;
    padding: 12px 12px 8px 18px;
  }
  h2 {
    margin: 0;
    flex: 1;
    font-size: 15px;
    font-weight: 650;
  }
  button {
    font: inherit;
    color: inherit;
    border: 0;
    background: none;
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .x {
    width: 28px;
    height: 28px;
    padding: 0;
    border-radius: 50%;
    display: grid;
    place-items: center;
    color: var(--text-5);
  }
  .x:hover {
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.12));
  }
  .scroll {
    min-height: 0;
    overflow-y: auto;
    padding: 0 18px 18px;
  }
  .top {
    height: 150px;
    margin-bottom: 14px;
    border-radius: 10px;
    background: light-dark(rgba(0, 0, 0, 0.045), rgba(0, 0, 0, 0.25));
    display: grid;
    place-items: center;
    overflow: hidden;
  }
  .top img {
    max-width: calc(100% - 20px);
    max-height: 130px;
    border-radius: 4px;
  }
  dl {
    margin: 0;
    display: grid;
    grid-template-columns: 66px minmax(0, 1fr);
    gap: 10px 14px;
  }
  dt {
    text-align: right;
    color: var(--text-5);
  }
  dd {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .value {
    overflow-wrap: anywhere;
    cursor: text;
    user-select: text;
    -webkit-user-select: text;
  }
  /* Very long ones scroll in place, so the rest stays in reach. */
  .url {
    max-height: 5.6em;
    overflow-y: auto;
  }
  .text {
    max-height: 9em;
    overflow-y: auto;
    padding: 7px 9px;
    border-radius: 8px;
    background: light-dark(rgba(0, 0, 0, 0.045), rgba(0, 0, 0, 0.25));
    white-space: pre-wrap;
    font-size: 12px;
  }
  .name-label {
    line-height: 28px;
  }
  .name {
    box-sizing: border-box;
    width: 100%;
    height: 28px;
    padding: 0 9px;
    border: 1px solid light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14));
    border-radius: 7px;
    background: var(--bg-sunk);
    color: var(--text);
    font: inherit;
    font-weight: 500;
    outline: none;
    user-select: text;
    -webkit-user-select: text;
  }
  .name:focus {
    border-color: var(--azure);
    box-shadow: 0 0 0 2px rgba(30, 140, 255, 0.3);
  }
  .faint {
    font-size: 12px;
    color: var(--text-5);
  }
  .lost,
  .problem {
    color: light-dark(#b25000, #ff9f0a);
  }
  .problem {
    margin: 0;
    padding: 0 18px 14px;
    font-size: 12px;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 5px;
  }
  .pill {
    height: 26px;
    padding: 0 11px;
    border-radius: 13px;
    font-size: 12px;
    font-weight: 500;
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
  }
  .pill:hover {
    background: light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
  }
</style>
