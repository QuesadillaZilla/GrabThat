<script lang="ts">
  // The Library page in Settings: the whole library out to one file, or in from one (PRD LB-17).
  // The welcome has it too, as a card for someone coming from another Mac (`welcome`).
  import { fileName } from "./paths";
  import { names } from "./names";
  import { invoke } from "@tauri-apps/api/core";
  import { onEvent } from "./events";
  import { fileSize } from "./library";
  import { Move } from "./transfer.svelte";

  let { welcome = false, done }: { welcome?: boolean; done?: () => Promise<unknown> } = $props();

  const move = new Move();
  const step = $derived(move.step);
  let mine = $state<{ count: number; bytes: number } | null>(null);
  const count = () => invoke<[number, number]>("transfer_size").then(([count, bytes]) => (mine = { count, bytes }), () => {});
  $effect(() => {
    count();
    const off = [move.watch(), onEvent("library:changed", count)];
    return () => off.forEach((f) => f());
  });

  const n = (x: number, one = "capture") => `${x.toLocaleString("en-US")} ${one}${x === 1 ? "" : "s"}`;
  const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const short = $derived(step.at === "found" && step.look.needs * 1.1 + 2e8 > step.look.free);
  const nothing = $derived(step.at === "found" && step.look.captures === step.look.same && !move.setup);

  async function reopen() {
    await done?.();
    await invoke("relaunch");
  }
</script>

{#snippet working(words: string)}
  <div class="box" role="status">
    <div class="line"><strong>{step.at === "working" && step.stopping ? "Stopping…" : words}</strong><span class="num">{Math.round(move.far * 100)}%</span></div>
    <div class="bar" role="progressbar" aria-valuenow={Math.round(move.far * 100)} aria-valuemin="0" aria-valuemax="100"><i style:width="{move.far * 100}%"></i></div>
    <div class="line"><p class="note">You can keep using GrabThat.</p><button class="pill" disabled={step.at === "working" && step.stopping} onclick={() => move.stop()}>Stop</button></div>
  </div>
{/snippet}

{#if step.at === "working" && step.what !== "look"}
  {@render working(step.what === "out" ? (move.far < 1 ? "Exporting your library…" : "Checking the file…") : move.far < 1 ? "Bringing in the captures…" : "Putting them in place…")}
{:else if step.at === "saved"}
  <div class="box" role="status">
    <strong>Library exported</strong>
    <p class="note path" title={step.got.path}>{fileName(step.got.path)} · {n(step.got.captures)} · {fileSize(step.got.bytes)}</p>
    {#if step.got.missing}<p class="note">{n(step.got.missing)} had already lost {step.got.missing === 1 ? "its picture" : "their pictures"}. The rest of {step.got.missing === 1 ? "it" : "them"} is in the file.</p>{/if}
    <p class="note">On {names.other}, open GrabThat and choose Import Library.</p>
    <div class="buttons"><button class="pill" onclick={() => move.reset()}>Done</button><button class="pill primary" onclick={() => invoke("transfer_reveal").catch((e) => (move.problem = String(e)))}>{names.reveal}</button></div>
  </div>
{:else if step.at === "found"}
  {const l = $derived(step.look)}
  <div class="box">
    <strong>{n(l.captures)}, exported {day(l.made)}</strong>
    <dl>
      <div><dt>New</dt><dd>{l.new.toLocaleString("en-US")}</dd></div>
      <div><dt>Already here</dt><dd>{l.same.toLocaleString("en-US")}</dd></div>
      {#if l.both}<div><dt>Here with other edits</dt><dd>{l.both.toLocaleString("en-US")}, both kept</dd></div>{/if}
      {#if l.missing}<div><dt>Without their picture</dt><dd>{l.missing.toLocaleString("en-US")}</dd></div>{/if}
      {#if l.new}<div><dt>Room they take</dt><dd>{fileSize(l.needs)}</dd></div>{/if}
    </dl>
    <label class="line set">
      <span>Bring its settings too<span class="note">Shortcuts, looks, colors, stamps and toolbar. They replace the ones on this {names.computer}.</span></span>
      <input class="switch" type="checkbox" role="switch" bind:checked={move.setup} />
    </label>
    {#if short}<p class="problem" role="alert">There isn't enough room on this {names.computer}: {fileSize(l.free)} is free.</p>{/if}
    <div class="buttons"><button class="pill" onclick={() => move.reset()}>Cancel</button><button class="pill primary" disabled={short || nothing} onclick={() => move.bring()}>{nothing ? "Nothing New" : "Import"}</button></div>
  </div>
{:else if step.at === "in"}
  {const g = $derived(step.got)}
  <div class="box" role="status">
    <strong>{g.added ? `${n(g.added)} added` : "Nothing new to add"}</strong>
    {#if g.same}<p class="note">{n(g.same)} {g.same === 1 ? "was" : "were"} already here.</p>{/if}
    {#if g.both}<p class="note">{n(g.both)} had other edits, so you have both.</p>{/if}
    {#if g.problem}<p class="problem" role="alert">The settings couldn't all be brought in: {g.problem}</p>{/if}
    {#if g.pages}<p class="note">Reopen GrabThat to use the settings that came with {g.added === 1 ? "it" : "them"}.</p>{/if}
    <div class="buttons">
      {#if g.pages}<button class="pill primary" onclick={() => reopen().catch((e) => (move.problem = String(e)))}>Reopen GrabThat</button>
      {:else}<button class="pill primary" onclick={() => (welcome ? done?.() : move.reset())}>{welcome ? "Open the Library" : "Done"}</button>{/if}
    </div>
  </div>
{:else if welcome}
  <div class="box card">
    <span>Coming from {names.another}?<span class="note">Bring your whole library, just as it was.</span></span>
    <button class="pill" disabled={step.at === "working"} onclick={() => move.look(mine?.count ?? 0)}>Import Library…</button>
  </div>
{:else}
  <div class="group">
    <div class="line row">
      <span>Export Library<span class="note">{mine ? `${n(mine.count)}, ${fileSize(mine.bytes)}, ` : "Every capture, "}with all edits, names, tags and settings, in one smaller file.</span></span>
      <button class="pill" disabled={step.at === "working" || !mine?.count} onclick={() => move.out()}>Export…</button>
    </div>
    <div class="line row">
      <span>Import Library<span class="note">Adds the captures from a library file. The ones here stay as they are.</span></span>
      <button class="pill" disabled={step.at === "working"} onclick={() => move.look(mine?.count ?? 0)}>{step.at === "working" ? "Looking…" : "Import…"}</button>
    </div>
  </div>
  <p class="under">The file isn't locked. Anyone who has it can open your captures and see the web addresses saved with them.</p>
{/if}
{#if move.problem}<p class="problem" role="alert">{move.problem}</p>{/if}

<style>
  .group,
  .box {
    border-radius: 12px;
    background: light-dark(#ffffff, rgba(255, 255, 255, 0.045));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
    text-align: left;
  }
  .box {
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .card {
    flex-direction: row;
    align-items: center;
    gap: 24px;
    padding: 11px 14px;
  }
  .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .row {
    padding: 10px 14px;
  }
  .row + .row,
  .set {
    border-top: 1px solid light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
  }
  .set {
    margin-top: 4px;
    padding-top: 11px;
  }
  .note {
    display: block;
    margin: 2px 0 0;
    font-size: 12px;
    font-weight: 400;
    color: var(--text-5);
  }
  .path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .under {
    margin: 10px 2px 0;
    font-size: 12px;
    color: var(--text-5);
  }
  .problem {
    margin: 8px 2px 0;
    font-size: 12px;
    color: light-dark(#b25000, #ff9f0a);
  }
  .bar {
    height: 6px;
    margin: 4px 0 2px;
    border-radius: 3px;
    overflow: hidden;
    background: light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.12));
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--azure);
    transition: width 0.15s linear;
  }
  .num,
  dd {
    font-variant-numeric: tabular-nums;
  }
  .num {
    color: var(--text-5);
  }
  dl {
    margin: 4px 0 2px;
  }
  dl div {
    display: flex;
    justify-content: space-between;
    padding: 3px 0;
  }
  dt {
    color: var(--text-4);
  }
  dd {
    margin: 0;
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 8px;
  }
  button {
    font: inherit;
    color: inherit;
    cursor: default;
  }
  .pill {
    height: 28px;
    flex-shrink: 0;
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
  .pill:focus-visible,
  .switch:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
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
</style>
