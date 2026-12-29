<script lang="ts">
  // The floating panel on the right: the settings of the tool (or selection), or of the image, or,
  // closed up, a slim strip of tiles that open them (SlimPanel). The buttons at the right of the
  // bottom bar (Editor.svelte) choose which. The look shared by everything in it is set here, for
  // the components inside as well.
  import ImagePanel from "./ImagePanel.svelte";
  import SlimPanel from "./SlimPanel.svelte";
  import ToolPanel from "./ToolPanel.svelte";
  import { toolLabel } from "./tools";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
</script>

<aside class={["panel", { slim: !st.panelOpen, tall: st.panelTab === "tool" && st.panelTool === "stamp" }]} bind:this={ed.view.panelEl} aria-label="Styles and properties">
  {#if st.panelOpen}
    <!-- Only for VoiceOver: the headings below name the tool. -->
    <h1>{st.panelTab === "image" ? "Image" : st.grouped ? `Group of ${st.picked.length}` : st.many ? `${st.picked.length} selected` : st.selected ? "Selection" : toolLabel(st.tool)}</h1>
    <div class="scroll">
      <!-- Beside the first heading, and scrolls with it. -->
      <div class="corner">
        <button class="hide" onclick={() => ed.view.showPanel(false)} title="Shrink to the small menu" aria-label="Shrink to the small menu">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 5l7 7-7 7M13 5l7 7-7 7" /></svg>
        </button>
      </div>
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
     would make what's in it see only the panel, not the picture. Its scale makes it the frame for
     the fixed-position menus inside, which they reckon with (inPanel). */
  .panel {
    position: relative;
    z-index: 2;
    --wide: 300px;
    width: var(--wide);
    /* Its size (menuSize.ts): the whole panel drawn smaller, from its top right corner. */
    transform: scale(var(--menu));
    transform-origin: top right;
    flex-shrink: 0;
    /* Only as tall as what's in it. */
    align-self: flex-start;
    max-height: calc((100% - 32px) / var(--menu));
    /* .body has the room at the right. At the left it gives up what it doesn't fill. */
    margin: 16px 0 16px calc((var(--menu) - 1) * var(--wide));
    border-radius: 14px;
    box-shadow: 0 4px 14px light-dark(rgba(0, 0, 0, 0.08), rgba(0, 0, 0, 0.35));
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .panel.slim {
    --wide: 64px;
  }
  /* The stamps scroll in the middle, over the colors and sizes. */
  .panel.tall:not(.slim) {
    height: min(720px, calc((100% - 32px) / var(--menu)));
  }
  .tall :global(section:last-child),
  .tall :global(section:last-child > .menu) {
    flex: 1;
    min-height: 0;
  }
  @media (max-height: 520px) {
    .panel.slim {
      margin-top: 8px;
      margin-bottom: 8px;
      max-height: calc((100% - 16px) / var(--menu));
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
  h1 {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  /* Takes no room of its own. */
  .corner {
    position: relative;
    z-index: 1;
    height: 0;
  }
  .corner + :global(section > .head) {
    margin-right: 28px;
  }
  .hide {
    position: absolute;
    top: 2px;
    right: 0;
    width: 24px;
    height: 24px;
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
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 10px 14px 14px;
    display: flex;
    flex-direction: column;
  }

  /* Shared by everything in the panel and in the small menu's popovers, but the controls from
     ./panel, which style themselves. */
  .panel {
    --tile: light-dark(rgba(0, 0, 0, 0.042), rgba(255, 255, 255, 0.065));
    --tile-hover: light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.12));
    /* Behind the one picked of several, and for one that stands out more. */
    --picked: light-dark(rgba(0, 0, 0, 0.085), rgba(255, 255, 255, 0.15));
    --chosen: light-dark(rgba(30, 140, 255, 0.26), rgba(30, 140, 255, 0.42));
    --hair: light-dark(rgba(0, 0, 0, 0.09), rgba(255, 255, 255, 0.09));
  }
  .panel :global {
    :where(.btn, .segs button, .q, .tile, .name, .line, .link, .switch) {
      font: inherit;
      color: inherit;
      border: 0;
      background: none;
      cursor: default;
    }
    :where(.btn, .segs button, .q, button.tile, button.name, button.line, .link, .stamp):focus-visible,
    input:focus-visible {
      outline: 2px solid var(--azure);
      outline-offset: 1px;
    }
    section {
      display: flex;
      flex-direction: column;
    }
    section + section {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--hair);
    }
    h2 {
      flex: 1;
      min-width: 0;
      margin: 0;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      white-space: nowrap;
      color: var(--text-5);
    }
    .menu {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
      color: var(--text-2);
    }
    .menu > * {
      flex-shrink: 0;
    }
    .menu h2 {
      flex: none;
      margin: 6px 4px 0;
    }
    .note {
      margin: 0;
      padding: 1px 2px;
      font-size: 11px;
      line-height: 15px;
      color: var(--text-5);
    }
    .link {
      padding: 3px 7px;
      border-radius: 6px;
      font-size: 12px;
      color: light-dark(var(--azure-deep), #6db5ff);
    }
    .link:hover {
      background: var(--tile-hover);
    }
    /* A gap between two groups of settings, for the same distance everywhere. */
    .gap {
      height: 10px;
    }
    .dim {
      opacity: 0.4;
    }
    /* Two controls side by side. */
    .pair {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px;
    }
    .pair > .all {
      grid-column: 1 / -1;
    }

    /* The big tiles: a square with its name under it. */
    .tl {
      display: grid;
      grid-template-columns: repeat(var(--n), minmax(0, 1fr));
      gap: 8px;
      padding: 2px 0 4px;
    }
    /* A shadow by itself stays where it is beside a color. */
    .tl.lone > * {
      grid-column: 2;
    }
    .popout .tl.lone > * {
      grid-column: 1 / -1;
    }
    .tl.spread {
      grid-template-columns: 62px 1fr;
      grid-auto-columns: 62px;
      grid-auto-flow: column;
    }
    .tile {
      min-width: 0;
      padding: 0;
      display: grid;
      justify-items: center;
      align-content: start;
      gap: 5px;
      line-height: 16px;
      color: var(--text-2);
    }
    .tile .box {
      width: 58px;
      height: 58px;
      border-radius: 12px;
      display: grid;
      place-items: center;
      background: var(--tile);
      color: var(--text);
    }
    button.tile:hover .box {
      background: var(--tile-hover);
    }
    .tile.on .box {
      background: var(--chosen);
    }
    .tile.open .box {
      box-shadow: 0 0 0 2px var(--azure);
    }
    .tile .box svg {
      width: 42px;
      height: 30px;
    }
    .tile .name {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 0;
      white-space: nowrap;
    }
    button.name {
      border-radius: 4px;
    }
    button.name:hover {
      color: var(--text);
    }
    /* What a tile opened, under all of them. */
    .drawer {
      flex: none;
      padding: 8px;
      border-radius: 8px;
      background: var(--tile);
      scroll-margin: 12px;
    }

    .drawer .pair > .drawer {
      grid-column: 1 / -1;
      padding: 4px 0 0;
      background: none;
    }

    /* Up to three pictures, each a menu. */
    .drops {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      gap: 4px;
    }
    .drop {
      height: 28px;
      padding: 0 8px 0 9px;
      justify-content: space-between;
      background: var(--tile);
      color: var(--text);
    }
    .drop:is(:hover, .open) {
      background: var(--tile-hover);
    }
    .drop svg:first-child {
      width: 40px;
      height: 16px;
    }
    .tall.drops .drop {
      height: 38px;
    }
    .tall.drops .drop svg[viewBox="0 0 48 34"] {
      width: 38px;
      height: 27px;
    }
    .drops.one .drop {
      height: 24px;
      padding: 0 5px;
      background: none;
    }
    .drops.one .drop svg:first-child {
      width: 34px;
    }

    /* A row to pick one from, the picked one on a gray shape. */
    .segs {
      display: flex;
      gap: 2px;
    }
    .segs.wraps {
      display: grid;
      grid-template-columns: repeat(var(--n), minmax(0, 1fr));
    }
    .segs button {
      flex: 1;
      min-width: 0;
      height: 26px;
      padding: 0;
      border-radius: 7px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--text-3);
      white-space: nowrap;
    }
    .segs button:hover {
      background: var(--tile);
    }
    .segs button.on {
      background: var(--picked);
      color: var(--text);
    }
    .segs:not(.named) svg[viewBox="0 0 48 34"] {
      width: 34px;
      height: 24px;
    }
    /* Words need tiles to read as buttons. */
    .segs:is(.words, .filled) {
      gap: 4px;
    }
    .segs:is(.words, .filled) button:not(.on) {
      background: var(--tile);
    }
    .segs:is(.words, .filled) button:not(.on):hover {
      background: var(--tile-hover);
    }
    .segs.words button {
      font-weight: 500;
    }
    .segs.named button {
      height: 46px;
      flex-direction: column;
      gap: 1px;
      border-radius: 8px;
      font-size: 11px;
      font-weight: 500;
      line-height: 13px;
    }
    .segs.named svg {
      max-width: 38px;
      height: 27px;
    }
    .segs.big {
      gap: 4px;
    }
    .segs.big button {
      background: var(--tile);
      color: var(--text-2);
    }
    .segs.big button:hover {
      background: var(--tile-hover);
    }
    .segs.big button.on {
      background: var(--chosen);
      color: var(--text);
    }
    .seq {
      font-size: 17px;
      font-weight: 700;
      line-height: 22px;
      letter-spacing: 0.02em;
      color: var(--text);
    }

    /* A name with a small control or a value at the right. */
    .line {
      box-sizing: border-box;
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 28px;
      padding: 0 4px 0 9px;
      border-radius: 8px;
      background: var(--tile);
      font-weight: 500;
      color: var(--text-2);
      white-space: nowrap;
    }
    button.line:hover {
      background: var(--tile-hover);
    }
    .line > b {
      padding-right: 5px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      color: var(--text);
    }
    .btn {
      height: 28px;
      padding: 0 10px;
      border-radius: 8px;
      background: light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
      font-weight: 500;
      color: var(--text-2);
      white-space: nowrap;
    }
    .btn:hover:not(:disabled) {
      background: var(--picked);
    }
    .btn:disabled {
      opacity: 0.4;
    }

    /* Quick Styles, your own ones, and Quick Effects. */
    .quick {
      --w: 53px;
      --h: 40px;
      display: grid;
      grid-template-columns: repeat(var(--n), minmax(0, 1fr));
      gap: 6px 2px;
    }
    .quick:is(.text, .shape) {
      --w: 57px;
      --h: 36px;
    }
    .quick:is(.arrow, .line) {
      --w: 72px;
      --h: 30px;
      /* Not a row with a name, which has the same class. */
      height: auto;
      padding: 0;
      align-items: stretch;
      background: none;
    }
    .quick.pen {
      --w: 74px;
      --h: 41px;
    }
    .quick.highlighter {
      --w: 60px;
      --h: 27px;
    }
    .quick .q {
      width: 100%;
      min-width: 0;
      padding: 5px 0 4px;
      border-radius: 10px;
      display: grid;
      justify-items: center;
      align-content: start;
      gap: 4px;
      font-size: 11.5px;
      font-weight: 500;
      line-height: 13px;
      color: var(--text-3);
    }
    .quick .q svg {
      width: var(--w);
      max-width: 100%;
      height: var(--h);
      overflow: visible;
    }
    .quick.scenes {
      gap: 4px;
    }
    .quick.scenes .q {
      padding: 4px 4px 5px;
    }
    .quick.scenes .q svg {
      width: 100%;
      height: auto;
      overflow: hidden;
      border-radius: 6px;
    }
    /* A long name goes on to a second line. */
    .q span {
      max-width: 100%;
      /* Room for the tail of a g, which the lines are a little too close for. */
      padding-bottom: 1px;
      margin-bottom: -1px;
      overflow: hidden;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      overflow-wrap: anywhere;
      text-align: center;
      text-wrap: balance;
    }
    .quick .q:hover {
      background: var(--tile);
    }
    .quick .q.on {
      background: var(--picked);
      color: var(--text);
    }
    /* White on a light tile, or black on a dark one, gets a thin edge so it can be seen. It's
       only in the preview: what you draw has none. Whole pixels: the Mac's web view drops the
       fraction, so 0.7px drew nothing. */
    .q.pale {
      --edge: light-dark(#8e8e93, transparent);
    }
    .q.dark {
      --edge: light-dark(transparent, #c7c7cc);
    }
    .q:is(.pale, .dark) svg {
      filter: drop-shadow(1px 0 0 var(--edge)) drop-shadow(-1px 0 0 var(--edge)) drop-shadow(0 1px 0 var(--edge)) drop-shadow(0 -1px 0 var(--edge));
    }
  }
</style>
