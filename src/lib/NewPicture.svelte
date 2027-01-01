<script module lang="ts">
  /** What was last made, offered again while GrabThat runs. */
  let last = { w: 1280, h: 720, color: "#FFFFFF" as string | null };
</script>

<script lang="ts">
  // ⌘N: a blank picture, or one from the clipboard, as a new item in the library (PRD ED-34).
  import { invoke } from "@tauri-apps/api/core";
  import { MAX_PIXELS, MAX_SIDE } from "./editor/size";
  import PxField from "./PxField.svelte";
  import { ws } from "./viewState.svelte";

  let { close }: { close: () => void } = $props();

  let w = $state(last.w);
  let h = $state(last.h);
  let color = $state(last.color);
  let busy = $state(false);
  let problem = $state("");
  const tooBig = $derived(w * h > MAX_PIXELS);

  const PRESETS = [
    [1280, 720],
    [1920, 1080],
    [1080, 1080],
    [1200, 630],
  ];
  const GROUNDS: [string, string | null][] = [
    ["White", "#FFFFFF"],
    ["Black", "#1D1D1F"],
    ["Gray", "#C7C7CC"],
    ["Blue", "#0A84FF"],
    ["Orange", "#EC5E17"],
    ["See-through", null],
  ];

  async function make(what: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    problem = "";
    try {
      await what();
      ws.view = "editor";
      close();
    } catch (e) {
      problem = String(e);
    } finally {
      busy = false;
    }
  }
  const create = () =>
    make(async () => {
      if (tooBig) throw "That size is too big";
      await invoke("picture_new", { width: w, height: h, color });
      last = { w, h, color };
    });
  const paste = () => make(() => invoke("picture_new_pasted"));

  /** Opens as a sheet of its own: the page behind it can't be reached. */
  const open = (el: HTMLDialogElement) => el.showModal();
</script>

<!-- Keys stay in the sheet: the editor and the library listen on the window. -->
<dialog
  {@attach open}
  aria-labelledby="new-title"
  oncancel={(e) => {
    e.preventDefault();
    if (!busy) close();
  }}
  onclick={(e) => e.target === e.currentTarget && !busy && close()}
  onkeydown={(e) => e.stopPropagation()}
>
  <form
    onsubmit={(e) => {
      e.preventDefault();
      create();
    }}
  >
    <h2 id="new-title">New picture</h2>
    <div class="size">
      <PxField label="W" name="Width in pixels" value={w} max={MAX_SIDE} onset={(v) => (w = v)} onlive={(v) => (w = v)} />
      <span aria-hidden="true">×</span>
      <PxField label="H" name="Height in pixels" value={h} max={MAX_SIDE} onset={(v) => (h = v)} onlive={(v) => (h = v)} />
    </div>
    <div class="presets" role="group" aria-label="Common sizes">
      {#each PRESETS as [a, b] (`${a}x${b}`)}
        <button
          type="button"
          class={["btn", { on: w === a && h === b }]}
          aria-pressed={w === a && h === b}
          onclick={() => {
            w = a;
            h = b;
          }}>{a} × {b}</button
        >
      {/each}
    </div>
    <div class="ground">
      <span>Background</span>
      <div role="group" aria-label="Background">
        {#each GROUNDS as [name, c] (name)}
          <button type="button" class={["dot", { on: color === c, none: c === null }]} style:background-color={c} title={name} aria-label={name} aria-pressed={color === c} onclick={() => (color = c)}></button>
        {/each}
      </div>
    </div>
    {#if problem}<p role="alert">{problem}</p>{/if}
    <div class="foot">
      <button type="button" class="btn" disabled={busy} onclick={paste}>New from clipboard</button>
      <span></span>
      <button type="button" class="btn" disabled={busy} onclick={close}>Cancel</button>
      <button type="submit" class="btn main" disabled={busy || tooBig}>Create</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: 380px;
    max-width: calc(100vw - 32px);
    padding: 0;
    border: 1px solid light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14));
    border-radius: 14px;
    background: light-dark(#f6f6f8, #2f2f32);
    color: var(--text);
    font: 13px -apple-system, system-ui, sans-serif;
    box-shadow: 0 24px 70px rgba(0, 0, 0, 0.45);
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.35);
  }
  form {
    padding: 18px;
    display: grid;
    gap: 14px;
  }
  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }
  .size {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--text-4);
  }
  .presets {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .btn {
    height: 28px;
    padding: 0 12px;
    border: 0;
    border-radius: 7px;
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.11));
    color: var(--text);
    font: inherit;
    font-variant-numeric: tabular-nums;
    cursor: default;
  }
  .btn:hover:not(:disabled) {
    background: light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.18));
  }
  .btn:disabled {
    opacity: 0.45;
  }
  .btn.on {
    background: light-dark(rgba(30, 140, 255, 0.24), rgba(30, 140, 255, 0.46));
  }
  .btn.main,
  .btn.main:hover:not(:disabled) {
    background: var(--azure-deep, #0a6fd8);
    color: #fff;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .ground {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--text-3);
  }
  .ground div {
    display: flex;
    gap: 9px;
  }
  .dot {
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 0, 0, 0.2), rgba(255, 255, 255, 0.22));
  }
  .dot.none {
    /* The checkerboard the editor draws (scene.svelte.ts), a little smaller. */
    background: repeating-conic-gradient(#ffffff 0 25%, #d8d8dc 0 50%) 50% / 12px 12px;
    box-shadow: inset 0 0 0 1px #8e8e93;
  }
  .dot.on {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
  p {
    margin: 0;
    color: light-dark(#c4271b, #ff8a80);
  }
  .foot {
    display: grid;
    grid-template-columns: auto 1fr auto auto;
    gap: 8px;
  }
</style>
