<script lang="ts">
  // Everything known about a capture (PRD LB-13): where it came from, when, and its file. Opened
  // by Get Info on a capture in the Library or the editor's recent bar.
  import { convertFileSrc, invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import CloseX from "./CloseX.svelte";
  import { fileSize, wholeDate } from "./library";

  type Info = {
    thumb: string;
    thumb_rev: number;
    path: string;
    app: string;
    title: string;
    site: string;
    url: string;
    text: string;
    taken: number;
    modified: number;
    width: number;
    height: number;
    scale: number;
    bytes: number | null;
    edited: boolean;
    missing: boolean;
    ocr: number;
    tags: string[];
    /** Grabbed text: the start of it. It has no picture. */
    slip: string | null;
  };

  let { id, close }: { id: number; close: () => void } = $props();

  let info = $state<Info | null>(null);
  let problem = $state("");
  /** What was just copied, to say so on its button. */
  let copied = $state("");
  let noPicture = $state(false);
  let dialog = $state<HTMLDialogElement>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const file = $derived(info?.path.split("/").pop() ?? "");
  const folder = $derived(
    (info?.path ?? "").replace(/^\/Users\/[^/]+\//, "").split("/").slice(0, -1).join(" › "),
  );
  const points = $derived(info && info.scale > 1 ? `${Math.round(info.width / info.scale)} × ${Math.round(info.height / info.scale)} on screen` : "");

  $effect(() => {
    invoke<Info>("library_info", { id }).then(
      (i) => (info = i),
      (e) => (problem = String(e)),
    );
  });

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
    dialog?.showModal();
    // The page behind hears no keys while this is open. ⌘C is left to copy any text selected.
    const key = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i")) {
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
<dialog bind:this={dialog} aria-labelledby="info-h" onclose={close} onclick={(e) => e.target === dialog && close()}>
  <div class="panel">
    <header>
      <h2 id="info-h">Info</h2>
      <button class="x" aria-label="Close" onclick={close}><CloseX /></button>
    </header>
    {#if info}
      <div class="scroll">
        {#if !noPicture && info.slip === null}
          <div class="top">
            <img src="{convertFileSrc(info.thumb)}?v={info.thumb_rev}" alt="" draggable="false" onerror={() => (noPicture = true)} />
          </div>
        {/if}
        <dl>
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
          {#if info.title}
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
            <span class="value">{#if info.slip === null}{info.width} × {info.height} px{#if info.bytes !== null}, {/if}{/if}{#if info.bytes !== null}{fileSize(info.bytes)}{/if}</span>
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
              {#if !info.missing}<button class="pill" onclick={() => attempt(() => invoke("library_reveal", { id }))}>Show in Finder</button>{/if}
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
</dialog>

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
    font: 13px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif;
    overflow: hidden;
    outline: none;
  }
  dialog[open] {
    display: flex;
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.28);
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
