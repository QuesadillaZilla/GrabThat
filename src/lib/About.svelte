<script lang="ts">
  // About GrabThat: the splash artwork edge to edge, light or dark with the app, with the version
  // and where people look next along its empty bottom edge. It's a window of its own from the app
  // menu, and a page over Settings with a way back. The icon is a layer of its own: a click turns it
  // half way round, and ten bring the Dev menu (dev.ts).
  import { getVersion } from "@tauri-apps/api/app";
  import { invoke } from "@tauri-apps/api/core";
  import aboutIcon from "$lib/assets/about-icon.png";
  import { CLICKS, devMenu, findDev } from "$lib/dev";
  import splashDark from "$lib/assets/splash-dark.jpg";
  import splashLight from "$lib/assets/splash-light.jpg";

  let { onback, onfound }: { onback?: () => void; /** The Dev menu was just found, with the icon there. */ onfound?: (icon: DOMRect) => void } = $props();

  /** Half turns so far. */
  let turns = $state(0);
  function spin(e: MouseEvent) {
    turns++;
    if (turns !== CLICKS || devMenu()) return;
    findDev();
    const icon = e.currentTarget as HTMLElement;
    // Once it has come to rest.
    setTimeout(() => (onfound ? onfound(icon.getBoundingClientRect()) : ask("open_settings_page", { page: "dev" })), 480);
  }

  let version = $state("");
  getVersion().then((v) => (version = v), () => {});
  const ask = (cmd: string, args?: Record<string, unknown>) => invoke(cmd, args).catch((e) => console.error(`${cmd} failed`, e));
</script>

<div class={["about", { inside: onback }]} data-tauri-drag-region>
  <!-- The Appearance setting sets the window's theme too, so the media query follows it. -->
  <h1>
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset={splashDark} />
      <img src={splashLight} alt="GrabThat. Grab that. Mark it up. Find it later." draggable="false" />
    </picture>
    <button class="icon" aria-label="Spin the icon" onclick={spin}>
      <i style:transform="translateY(3.5%) rotate({turns * 180}deg)"></i>
      <img src={aboutIcon} alt="" draggable="false" style:transform="rotate({turns * 180}deg)" />
    </button>
  </h1>
  {#if onback}
    <!-- svelte-ignore a11y_autofocus -->
    <button class="back" onclick={onback} title="Back to Settings  esc" autofocus>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      Settings
    </button>
  {/if}
  <footer data-tauri-drag-region>
    <p data-tauri-drag-region>{version ? `Version ${version}` : ""}</p>
    <button onclick={() => ask("open_github")} title="Open GitHub in your browser">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" /></svg>
      GitHub
    </button>
    <button onclick={() => ask("open_settings_page", { page: "shortcuts" })}>Keyboard Shortcuts</button>
    <button onclick={() => ask("reveal_library_folder")}>Library Folder</button>
  </footer>
</div>

<style>
  :global(html[data-view="about"] body) {
    margin: 0;
    overflow: hidden;
    background: var(--bg);
  }
  .about {
    position: fixed;
    inset: 0;
    color: var(--text);
    font: 12px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif;
    user-select: none;
    -webkit-user-select: none;
    cursor: default;
  }
  h1 {
    position: absolute;
    inset: 0;
    margin: 0;
    pointer-events: none;
    container-type: size;
  }
  /* Where it sits in the artwork. */
  h1 .icon {
    position: absolute;
    left: 14.875%;
    top: 29.6%;
    width: 25.5%;
    height: 40.8%;
    padding: 0;
    border-radius: 6cqw;
    background: none;
    pointer-events: auto;
  }
  /* Its shadow, which turns with it and stays below it. */
  .icon i {
    position: absolute;
    inset: 0;
    border-radius: 24%;
    background: light-dark(rgba(120, 50, 10, 0.34), rgba(0, 0, 0, 0.55));
    filter: blur(0.8cqw);
  }
  .icon :is(i, img) {
    transition: transform 0.45s cubic-bezier(0.3, 1.35, 0.5, 1);
  }
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* In Settings the window can be any shape: the whole artwork, fading into its own colors. */
  .inside {
    background: linear-gradient(135deg, light-dark(#ffffff, #2b2a2f), light-dark(#f2f2f5, #1c1c1e) 50%, light-dark(#e8e7ec, #141415));
  }
  .inside img {
    object-fit: contain;
  }
  .inside h1 {
    margin: auto;
    width: min(100vw, 160vh);
    height: min(100vh, 62.5vw);
    mask:
      linear-gradient(transparent, #000 20%, #000 80%, transparent),
      linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent);
    mask-composite: intersect;
  }
  /* Beside the window buttons, in line with them. */
  .back {
    position: absolute;
    left: 88px;
    top: 5px;
  }
  footer {
    position: absolute;
    inset: auto 20px 18px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  p {
    flex: 1;
    margin: 0;
    color: var(--text-4);
  }
  button {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 13px;
    border: 0;
    border-radius: 14px;
    font: inherit;
    font-weight: 500;
    color: var(--text-2);
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    cursor: default;
  }
  button:hover {
    background: light-dark(rgba(0, 0, 0, 0.11), rgba(255, 255, 255, 0.16));
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
</style>
