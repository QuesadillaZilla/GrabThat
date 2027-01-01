<script lang="ts">
  // Minimize, maximize and close for Windows and Linux, where the window has no title bar of
  // its own: the right end of the title strip. On a Mac the system draws its own at the left.
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { os } from "./platform";

  const win = getCurrentWindow();
  const BUTTONS = [
    { label: "Minimize", d: "M6 12h12", act: () => win.minimize() },
    { label: "Maximize", d: "M6.5 6.5h11v11h-11z", act: () => win.toggleMaximize() },
    { label: "Close", d: "M6.5 6.5l11 11M17.5 6.5l-11 11", act: () => win.close() },
  ];
</script>

{#if os !== "mac"}
  <div class={["buttons", os]}>
    {#each BUTTONS as b (b.label)}
      <button aria-label={b.label} title={b.label} class={{ close: b.label === "Close" }} onclick={b.act}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d={b.d} /></svg>
      </button>
    {/each}
  </div>
{/if}

<style>
  .buttons {
    display: flex;
    align-items: center;
    align-self: stretch;
    flex: none;
  }
  button {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-2);
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: -2px;
  }
  .windows {
    margin: 0 -12px 0 6px; /* to the window's edge */
  }
  .windows button {
    width: 46px;
    height: 100%;
  }
  .windows button:hover {
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
  }
  .windows .close:hover {
    background: #c42b1c;
    color: #fff;
  }
  .linux {
    gap: 10px;
    margin-left: 6px;
  }
  .linux button {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
  }
  .linux button:hover {
    background: light-dark(rgba(0, 0, 0, 0.14), rgba(255, 255, 255, 0.2));
  }
</style>
