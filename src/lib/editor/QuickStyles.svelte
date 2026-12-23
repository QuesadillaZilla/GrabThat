<script lang="ts">
  // A tool's Quick Styles, and the ones you've saved yourself.
  import CloseX from "../CloseX.svelte";
  import { faint, quickSvg } from "./preview";
  import { pickLook, QUICK, type StyledTool, type Styles } from "./styles";
  import type { Ed } from "./ed.svelte";

  let { ed, t }: { ed: Ed; t: StyledTool } = $props();
  const st = $derived(ed.st);
  /** A Quick Style's look: the style over the tool's current one. */
  const look = (t: StyledTool, style: object) => ({ ...st.styles[t], ...style }) as Styles[StyledTool];
  const failed = (e: unknown) => st.flash(`Couldn't save your styles: ${e}`, 5000);

  /** Keeps the look showing in the panel as a Quick Style of your own. */
  async function keep(t: StyledTool) {
    const now = pickLook(t, $state.snapshot(st.vals) as Record<string, unknown>, $state.snapshot(st.styles[t]) as Record<string, unknown>);
    try {
      st.flash((await ed.own.add(t, now)) ? "Added to your styles" : "That look is already in your styles");
    } catch (e) {
      failed(e);
    }
  }
  async function forget(t: StyledTool, i: number) {
    const was = $state.snapshot(ed.own.of(t)[i]) as Record<string, unknown>;
    try {
      await ed.own.remove(t, i);
      st.flash("Style removed", 8000, () => {
        ed.own.add(t, was, i).then(() => st.flash("Put back"), failed);
      });
    } catch (e) {
      failed(e);
    }
  }
</script>

<section>
  <div class="head">
    <h2>Quick Styles</h2>
    <button class="keep" title="Keep the current look as a Quick Style of your own" onclick={() => keep(t)}>Save current</button>
  </div>
  <div class="quick">
    {#each QUICK[t] as q, i (i)}
      <button class={["q", faint(t, look(t, q.style))]} title={q.name} aria-label="{q.name} style" onclick={() => ed.s.applyQuick(t, q.style as Record<string, unknown>)}>
        {@html quickSvg(t, look(t, q.style))}
      </button>
    {/each}
  </div>
  {#if ed.own.of(t).length}
    <h2>Your styles</h2>
    <div class="quick">
      {#each ed.own.of(t) as style, i (i)}
        <div class="own">
          <button class={["q", faint(t, look(t, style))]} title="Your style" aria-label="Your style {i + 1}" onclick={() => ed.s.applyQuick(t, $state.snapshot(style) as Record<string, unknown>)}>
            {@html quickSvg(t, look(t, style))}
          </button>
          <button class="x" title="Remove this style" aria-label="Remove your style {i + 1}" onclick={() => forget(t, i)}><CloseX /></button>
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-right: 10px;
  }
  .keep {
    padding: 3px 7px;
    border: 0;
    border-radius: 6px;
    background: none;
    font: inherit;
    font-size: 12px;
    color: light-dark(var(--azure-deep), #6db5ff);
    cursor: default;
  }
  .keep:hover {
    background: light-dark(rgba(30, 140, 255, 0.14), rgba(30, 140, 255, 0.28));
  }
  .keep:focus-visible,
  .own .x:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .own {
    position: relative;
    display: grid;
  }
  .own .x {
    position: absolute;
    top: -5px;
    right: -5px;
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: light-dark(#ffffff, #55555a);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
    color: var(--text-3);
    opacity: 0;
  }
  .own .x :global(svg) {
    width: 8px;
    height: 8px;
  }
  .own:hover .x,
  .own .x:focus-visible {
    opacity: 1;
  }
  .quick {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
    padding: 4px 10px 8px;
  }
  .q {
    min-width: 0;
    height: 46px;
    border-radius: 9px;
    background: light-dark(rgba(255, 255, 255, 0.7), rgba(255, 255, 255, 0.08));
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
  }
  .q :global(svg) {
    width: 100%;
    max-width: 60px;
    height: auto;
  }
  .q:hover {
    border-color: rgba(30, 140, 255, 0.8);
    background: light-dark(rgba(255, 255, 255, 0.95), rgba(255, 255, 255, 0.14));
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
  .q:is(.pale, .dark) :global(svg) {
    filter: drop-shadow(1px 0 0 var(--edge)) drop-shadow(-1px 0 0 var(--edge)) drop-shadow(0 1px 0 var(--edge)) drop-shadow(0 -1px 0 var(--edge));
  }
</style>
