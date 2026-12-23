<script lang="ts">
  import Konva from "konva";
  import CloseX from "../../CloseX.svelte";
  import { STAMP_EMOJI, STAMP_ICONS } from "../doc";
  import { stampNode } from "../render";
  import Num from "./Num.svelte";
  import Opacity from "./Opacity.svelte";
  import Shadow from "./Shadow.svelte";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const value = $derived(ed.st.vals.value);

  const own = $derived(ed.ownStamps.ids.map((id) => ({ id, s: `own:${id}` })));
  let adding = $state(false);

  /** Adds stamps from image files, or the clipboard, and picks the last one to place next. */
  async function add(paste: boolean) {
    const { st } = ed;
    adding = true;
    try {
      const got = await ed.ownStamps.add(paste);
      if (!got.length) return;
      if (st.tool === "stamp") {
        st.selectedId = null; // or the panel would still show the stamp that's selected
        st.styles.stamp.value = `own:${got.at(-1)}`;
        ed.scene.render();
      }
      st.flash(got.length > 1 ? `Added ${got.length} stamps` : "Stamp added", 3000);
    } catch (e) {
      st.flash(String(e), 4000);
    } finally {
      adding = false;
    }
  }

  async function forget(id: string) {
    const { st } = ed;
    const failed = (e: unknown) => st.flash(`Couldn't save your stamps: ${e}`, 5000);
    const at = ed.ownStamps.ids.indexOf(id);
    try {
      await ed.ownStamps.remove(id);
      if (st.styles.stamp.value === `own:${id}`) st.styles.stamp.value = STAMP_ICONS[0];
      st.flash("Stamp removed", 8000, () => {
        ed.ownStamps.putBack(id, at).then(() => st.flash("Put back"), failed);
      });
    } catch (e) {
      failed(e);
    }
  }

  /** Draws a stamp into its button. */
  function drawStamp(c: HTMLCanvasElement, s: string) {
    const st = new Konva.Stage({ container: document.createElement("div"), width: 64, height: 64 });
    const l = new Konva.Layer();
    st.add(l);
    l.add(stampNode({ x: 32, y: 32, size: 46, value: s, shadow: false }, { base: null, px: 1, draggable: false, frame: { x: 0, y: 0, w: 64, h: 64 } }));
    l.draw();
    c.getContext("2d")!.drawImage(l.getCanvas()._canvas, 0, 0, 64, 64);
    st.destroy();
  }
</script>

<div class="stamps" role="group" aria-label="Stamps">
  {#each STAMP_ICONS as s (s)}
    <button class={["stamp", { on: value === s }]} aria-label={s.slice(5)} aria-pressed={value === s} onclick={() => ed.s.setProp("value", s)}>
      <canvas width="64" height="64" {@attach (c) => drawStamp(c, s)}></canvas>
    </button>
  {/each}
  {#each STAMP_EMOJI as s (s)}
    <button class={["stamp", "emoji", { on: value === s }]} aria-label={s} aria-pressed={value === s} onclick={() => ed.s.setProp("value", s)}>{s}</button>
  {/each}
</div>
<div class="head">
  <h2>Your stamps</h2>
  <button class="paste" disabled={adding} title="Add the image you copied as a stamp" onclick={() => add(true)}>Paste image</button>
</div>
<div class="stamps" role="group" aria-label="Your stamps">
  {#each own as { id, s }, i (id)}
    <div class="own">
      <button class={["stamp", { on: value === s }]} aria-label="Your stamp {i + 1}" aria-pressed={value === s} onclick={() => ed.s.setProp("value", s)}>
        <canvas width="64" height="64" {@attach (c) => drawStamp(c, s)}></canvas>
      </button>
      <button class="x" title="Remove this stamp" aria-label="Remove your stamp {i + 1}" onclick={() => forget(id)}><CloseX /></button>
    </div>
  {/each}
  <button class="stamp add" disabled={adding} title="Add your own stamp from an image" aria-label="Add your own stamp" onclick={() => add(false)}>
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
  </button>
</div>
<div class="tiles"><Shadow {ed} /></div>
<Num {ed} label="Size" key="size" min={16} max={160} step={1} unit="pt" />
<Opacity {ed} />

<style>
  .stamps {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 4px;
    padding: 6px 10px;
  }
  .stamp {
    min-width: 0;
    padding: 0;
    font: inherit;
    color: inherit;
    border: 0;
    cursor: default;
    aspect-ratio: 1;
    border-radius: 8px;
    background: var(--bg-raised);
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
  }
  .stamp canvas {
    width: 30px;
    height: 30px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-right: 10px;
  }
  .paste {
    padding: 3px 7px;
    border: 0;
    border-radius: 6px;
    background: none;
    font: inherit;
    font-size: 12px;
    color: light-dark(var(--azure-deep), #6db5ff);
    cursor: default;
  }
  .paste:hover {
    background: light-dark(rgba(30, 140, 255, 0.14), rgba(30, 140, 255, 0.28));
  }
  .paste:focus-visible,
  .x:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .own {
    position: relative;
    display: grid;
  }
  .x {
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
  .x :global(svg) {
    width: 8px;
    height: 8px;
  }
  .own:hover .x,
  .x:focus-visible {
    opacity: 1;
  }
  .stamp.add {
    background: none;
    border: 1px dashed var(--text-5);
    color: var(--text-3);
  }
  .stamp.add:hover {
    background: var(--bg-raised);
  }
  .stamp.emoji {
    font-size: 21px;
  }
  .stamp.on {
    border-color: var(--azure);
    background: rgba(30, 140, 255, 0.22);
  }
</style>
