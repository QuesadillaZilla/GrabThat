<script lang="ts">
  // What's new in the version on offer, opened from the title strip, Settings or the menu bar.
  // Get Update goes to the download on GitHub; nothing is installed from here.
  import { invoke } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";
  import appIcon from "$lib/assets/app-icon.png";
  import { releaseNotes } from "./releaseNotes";
  import { updates, watchUpdates } from "./updates.svelte";

  onMount(watchUpdates);
  const lines = $derived(releaseNotes(updates.release?.notes ?? ""));
  let problem = $state("");

  const close = () => getCurrentWindow().close();
  async function then(cmd: string, failed: string) {
    problem = "";
    try {
      await invoke(cmd);
      await close();
    } catch (e) {
      console.error(`${cmd} failed`, e);
      problem = failed;
    }
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && close()} />

<div class="window">
  <header data-tauri-drag-region>
    <img src={appIcon} alt="" width="52" height="52" draggable="false" />
    <div data-tauri-drag-region>
      {#if updates.release}
        <h1>What's new in {updates.release.version}</h1>
        <p>You have {updates.current}</p>
      {:else if updates.current}
        <h1>You're up to date</h1>
        <p>GrabThat {updates.current}</p>
      {/if}
    </div>
  </header>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex (so the keyboard can scroll it) -->
  <main tabindex="0" aria-label="Release notes">
    {#each lines as l, i (i)}
      <svelte:element this={l.kind === "heading" ? "h2" : "p"} class={l.kind}>{#each l.pieces as p, j (j)}{#if p.bold}<b>{p.text}</b>{:else}{p.text}{/if}{/each}</svelte:element>
    {/each}
  </main>

  <footer>
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    {#if updates.release}
      {#if !updates.skipped && !problem}
        <button class="skip" onclick={() => then("update_skip", "Couldn't save that. Try again.")}>Skip This Version</button>
      {/if}
      <span class="gap"></span>
      <button onclick={close}>Later</button>
      <button class="main" onclick={() => then("open_download", "Couldn't open your browser.")} title="Opens the download page in your browser">Get Update</button>
    {:else}
      <span class="gap"></span>
      <button class="main" onclick={close}>Done</button>
    {/if}
  </footer>
</div>

<style>
  :global(html[data-view="update"] body) {
    margin: 0;
    overflow: hidden;
    background: var(--bg);
  }
  .window {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    color: var(--text);
    font: 13px/1.5 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif;
    user-select: none;
    -webkit-user-select: none;
    cursor: default;
  }
  header {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 44px 24px 16px;
  }
  header img,
  header h1,
  header p {
    pointer-events: none;
  }
  h1 {
    margin: 0;
    font-size: 19px;
    line-height: 1.3;
    font-weight: 700;
  }
  header p {
    margin: 1px 0 0;
    color: var(--text-5);
  }
  main {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 24px 16px;
    outline: none;
  }
  main:focus-visible {
    box-shadow: inset 0 0 0 2px var(--azure);
  }
  h2 {
    margin: 16px 0 6px;
    font-size: 13px;
    font-weight: 600;
  }
  main p {
    margin: 0 0 6px;
    color: var(--text-3);
  }
  main b {
    font-weight: 600;
    color: var(--text);
  }
  .point {
    position: relative;
    padding-left: 15px;
  }
  .point::before {
    content: "";
    position: absolute;
    left: 3px;
    top: 0.62em;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--tangerine);
  }
  footer {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 20px 16px;
    border-top: 1px solid light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.08));
  }
  .gap {
    flex: 1;
  }
  .problem {
    margin: 0;
    color: light-dark(#c4221a, #ff6961);
  }
  button {
    height: 30px;
    padding: 0 15px;
    border: 0;
    border-radius: 15px;
    font: inherit;
    font-weight: 500;
    color: var(--text-2);
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    white-space: nowrap;
    cursor: default;
  }
  button:hover {
    background: light-dark(rgba(0, 0, 0, 0.11), rgba(255, 255, 255, 0.16));
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .main {
    color: var(--text);
    background: var(--soft);
  }
  .main:hover {
    background: var(--soft-hover);
  }
  .skip {
    padding: 0 6px;
    font-weight: 400;
    color: var(--text-5);
    background: none;
  }
  .skip:hover {
    color: var(--text-2);
    background: none;
  }
</style>
