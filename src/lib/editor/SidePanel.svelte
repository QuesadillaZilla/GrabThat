<script lang="ts">
  // The floating panel on the right: the tool (or selection) tab and the Image tab, or, closed up,
  // a slim strip of the main settings (SlimPanel). The look
  // shared by everything in it (cards, rows, buttons, notes) is set here, for the components
  // inside as well.
  import ImagePanel from "./ImagePanel.svelte";
  import SlimPanel from "./SlimPanel.svelte";
  import ToolPanel from "./ToolPanel.svelte";
  import { toolLabel } from "./tools";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
</script>

<aside class={["panel", { slim: !st.panelOpen }]} bind:this={ed.view.panelEl} aria-label="Styles and properties">
  {#if st.panelOpen}
    <div class="tabs" role="tablist">
      <button role="tab" aria-selected={st.panelTab === "tool"} class={{ on: st.panelTab === "tool" }} onclick={() => (st.panelTab = "tool")}>
        {st.many ? `${st.picked.length} selected` : st.selected ? "Selection" : toolLabel(st.tool)}
      </button>
      <button role="tab" aria-selected={st.panelTab === "image"} class={{ on: st.panelTab === "image" }} onclick={() => (st.panelTab = "image")}>Image</button>
    </div>
    <button class="hide" onclick={() => ed.view.showPanel(false)} title="Shrink the side panel to its main settings" aria-label="Shrink the side panel to its main settings">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 5l7 7-7 7M13 5l7 7-7 7" /></svg>
    </button>

    <div class="scroll">
      {#if st.panelTab === "tool"}
        <ToolPanel {ed} />
      {:else}
        <ImagePanel {ed} />
      {/if}
    </div>
  {:else}
    <SlimPanel {ed} />
  {/if}
</aside>

<style>
  /* A floating panel like the top bar: rounded, no outline, frosted glass. The blur sits on a
     layer behind the panel's contents, not on the panel itself: backdrop-filter on the panel
     would make it the frame for its fixed-position dropdowns, and they'd open in the wrong place. */
  .panel {
    position: relative;
    z-index: 2;
    width: 300px;
    flex-shrink: 0;
    margin: 16px 20px 16px 0;
    border-radius: 14px;
    box-shadow: 0 4px 14px light-dark(rgba(0, 0, 0, 0.08), rgba(0, 0, 0, 0.35));
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  /* Closed up: only as tall as the settings in it. */
  .panel.slim {
    width: 64px;
    align-self: flex-start;
    max-height: calc(100% - 32px);
  }
  @media (max-height: 520px) {
    .panel.slim {
      margin-top: 8px;
      margin-bottom: 8px;
      max-height: calc(100% - 16px);
    }
  }
  .panel::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: var(--glass);
    backdrop-filter: var(--glass-blur);
    -webkit-backdrop-filter: var(--glass-blur);
    pointer-events: none;
    /* A hairline of light along the floating panel's edge, like glass catching it. */
    box-shadow: var(--glass-rim);
  }
  /* Transparency off (Settings): solid, no blur. */
  :global(html[data-solid]) .panel::before {
    background: var(--glass-solid);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
  .tabs {
    display: flex;
    gap: 2px;
    margin: 10px 42px 4px 12px;
    padding: 2px;
    border-radius: 9px;
    background: light-dark(rgba(0, 0, 0, 0.042), rgba(255, 255, 255, 0.06));
  }
  .tabs button {
    flex: 1;
    height: 26px;
    border-radius: 7px;
    color: var(--text-3);
    font-weight: 500;
  }
  .tabs button.on {
    background: light-dark(rgba(255, 255, 255, 0.85), rgba(255, 255, 255, 0.14));
    color: var(--text);
  }
  .hide {
    position: absolute;
    top: 12px;
    right: 10px;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 7px;
    display: grid;
    place-items: center;
    background: none;
    color: var(--text-4);
  }
  .hide:hover {
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  .hide:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 6px 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  /* Cards in the side panel are part of its glass: see-through, so the blur shows in them too. */
  :global(html[data-solid]) .panel :global(section) {
    background: var(--bg-panel);
  }

  /* Shared by the panel's own parts (ToolPanel, ImagePanel, props/…), not the controls from
     ./panel, which style themselves. */
  .panel :global {
    :where(.btn, .seg button, .q, .actions button, .tabs button, .switch) {
      font: inherit;
      color: inherit;
      border: 0;
      background: none;
      cursor: default;
    }
    :where(.btn, .seg button, .q, .actions button, .tabs button, .switch, .stamp):focus-visible,
    input:focus-visible {
      outline: 2px solid var(--azure);
      outline-offset: 1px;
    }
    section {
      background: light-dark(rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0.04));
      border: 1px solid light-dark(rgba(255, 255, 255, 0.6), rgba(255, 255, 255, 0.05));
      border-radius: 12px;
      padding: 4px 0;
      display: flex;
      flex-direction: column;
    }
    h2 {
      margin: 6px 12px 4px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-5);
    }
    .note {
      margin: 0;
      padding: 6px 12px 8px;
      color: var(--text-5);
      font-size: 12px;
    }
    .prop {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 12px;
      min-height: 22px;
    }
    .prop > .lbl {
      color: var(--text-3);
      width: 86px;
      flex-shrink: 0;
    }
    .prop input[type="range"] {
      flex: 1;
      min-width: 0;
    }
    .num {
      width: 42px;
      text-align: right;
      color: var(--text-5);
      font-variant-numeric: tabular-nums;
      font-size: 12px;
    }
    .num.wide {
      width: auto;
      flex: 1;
    }
    .grid2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      padding: 4px 12px 10px;
    }
    /* Snagit-style tiles (colors, shape, shadow) and rows of picture dropdowns. */
    .tiles {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-evenly;
      gap: 10px 4px;
      padding: 8px 8px 10px;
    }
    .bars {
      display: flex;
      gap: 6px;
      padding: 4px 12px 6px;
      align-items: center;
    }
    .bars .seg {
      flex: 1;
    }
    .checks {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 12px;
    }
    .seg {
      display: flex;
      flex: 1;
      background: light-dark(rgba(0, 0, 0, 0.042), rgba(255, 255, 255, 0.06));
      border-radius: 8px;
      padding: 2px;
      font-size: 12px;
    }
    .seg button {
      flex: 1;
      padding: 4px 4px;
      border-radius: 6px;
      color: var(--text-3);
      display: flex;
      align-items: center;
      justify-content: center;
      white-space: nowrap;
    }
    .seg button.on {
      background: light-dark(#d1d1d6, #5a5a5e);
      color: var(--text);
    }
    .btns {
      display: flex;
      gap: 6px;
      flex: 1;
      flex-wrap: wrap;
    }
    .btn {
      height: 26px;
      padding: 0 10px;
      border-radius: 7px;
      background: light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
    }
    .btn:disabled {
      opacity: 0.4;
    }
    .btn.wide {
      margin: 6px 12px 8px;
    }
  }
</style>
