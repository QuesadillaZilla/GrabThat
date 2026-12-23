<script lang="ts">
  // The side panel's first tab: Quick Styles and properties for the tool or the selection, and
  // what Crop, Cut Out and Move do.
  import type { Component } from "svelte";
  import { keys } from "../platform";
  import { SEAMS } from "./cutout";
  import QuickStyles from "./QuickStyles.svelte";
  import { QUICK, type StyledTool } from "./styles";
  import AreaProps from "./props/AreaProps.svelte";
  import Color from "./props/Color.svelte";
  import Opacity from "./props/Opacity.svelte";
  import Shadow from "./props/Shadow.svelte";
  import BlurProps from "./props/BlurProps.svelte";
  import CalloutProps from "./props/CalloutProps.svelte";
  import HighlighterProps from "./props/HighlighterProps.svelte";
  import LineProps from "./props/LineProps.svelte";
  import MagnifyProps from "./props/MagnifyProps.svelte";
  import PenProps from "./props/PenProps.svelte";
  import ShapeProps from "./props/ShapeProps.svelte";
  import SpotlightProps from "./props/SpotlightProps.svelte";
  import StampProps from "./props/StampProps.svelte";
  import StepProps from "./props/StepProps.svelte";
  import TextProps from "./props/TextProps.svelte";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
  const doc = $derived(ed.st.doc);

  const PROPS: Record<StyledTool, Component<{ ed: Ed }>> = {
    arrow: LineProps,
    line: LineProps,
    shape: ShapeProps,
    text: TextProps,
    callout: CalloutProps,
    step: StepProps,
    stamp: StampProps,
    pen: PenProps,
    highlighter: HighlighterProps,
    blur: BlurProps,
    spotlight: SpotlightProps,
    area: AreaProps,
    magnify: MagnifyProps,
  };
  /** The tool whose Quick Styles show, if it has any. */
  const quickTool = $derived(st.panelTool && QUICK[st.panelTool].length ? st.panelTool : null);
  const Props = $derived(st.panelTool ? PROPS[st.panelTool] : null);
  /** Whether any of several selected things has a setting. */
  const anyHas = (key: string) => st.picked.some((a) => key in a);
</script>

{#if quickTool}
  <QuickStyles {ed} t={quickTool} />
{/if}


{#if st.many && !Props}
  <section>
    <h2>{st.picked.length} elements</h2>
    {#if anyHas("color") || anyHas("shadow")}
      <div class="tiles">
        {#if anyHas("color")}<Color {ed} label="Color" key="color" />{/if}
        {#if anyHas("shadow")}<Shadow {ed} />{/if}
      </div>
    {/if}
    {#if anyHas("opacity")}<Opacity {ed} />{/if}
    <p class="note">{keys("Drag one to move them all. ⇧-click adds or removes one.")}</p>
  </section>
{:else if Props}
  <section>
    <h2>Properties</h2>
    <Props {ed} />
  </section>
{:else if st.tool === "crop"}
  <section>
    <h2>Crop</h2>
    <p class="note">Drag over the part to keep. Drag again to change it. Press Return or pick another tool to crop. The original is kept, so you can come back to Crop later.</p>
    {#if doc.crop}
      <div class="prop"><span class="lbl">Size</span><span class="num wide">{Math.round(doc.crop.w)} × {Math.round(doc.crop.h)} px</span></div>
      <button class="btn wide" onclick={() => ed.pickTool("select")}>Crop  ⏎</button>
      <button class="btn wide" onclick={ed.cancelCrop}>Cancel</button>
      <button class="btn wide" onclick={() => ed.s.commit((d) => st.setCrop(d, null))}>Remove crop</button>
    {/if}
  </section>
{:else if st.tool === "cut"}
  <section>
    <h2>Cut Out</h2>
    <div class="prop">
      <span class="lbl">Remove</span>
      <div class="seg" role="group" aria-label="Direction">
        <button class={{ on: st.cutOpts.axis === "y" }} aria-pressed={st.cutOpts.axis === "y"} onclick={() => (st.cutOpts.axis = "y")} title="Remove a horizontal strip; the top and bottom join">Rows</button>
        <button class={{ on: st.cutOpts.axis === "x" }} aria-pressed={st.cutOpts.axis === "x"} onclick={() => (st.cutOpts.axis = "x")} title="Remove a vertical strip; the left and right join">Columns</button>
      </div>
    </div>
    <div class="prop">
      <span class="lbl">Seam</span>
      <div class="seg" role="group" aria-label="Seam">
        {#each SEAMS as [val, text] (val)}
          <button class={{ on: st.cutOpts.seam === val }} aria-pressed={st.cutOpts.seam === val} onclick={() => (st.cutOpts.seam = val)}>{text}</button>
        {/each}
      </div>
    </div>
    <p class="note">
      Drag across the part to remove. {st.cutOpts.axis === "y" ? "The strip spans the full width; what's below moves up." : "The strip spans the full height; what's to the right moves left."}
      Annotations move with the image. Press X for this tool.
    </p>
    {#if doc.cuts.length}
      <div class="prop"><span class="lbl">Cuts</span><span class="num wide">{doc.cuts.length} · now {st.imgW} × {st.imgH} px</span></div>
      <button class="btn wide" onclick={ed.ptr.clearCuts}>Remove all cuts</button>
    {/if}
  </section>
{:else}
  <section>
    <h2>Move</h2>
    <p class="note">{keys("Click an annotation to select it, then change it here. ⇧-click, or drag a box around them, to select several. Double-click text or a callout to edit it.")}</p>
  </section>
{/if}

{#if st.selected}
  <section>
    <!-- Its own element: the panel's section styles (a column) would win over the grid. -->
    <div class="actions">
      <button onclick={() => ed.s.duplicateSelected()} title={keys("⌘D")}>Duplicate</button>
      <button onclick={() => ed.s.reorder(1)} title={keys("⌘]")}>Forward</button>
      <button onclick={() => ed.s.reorder(-1)} title={keys("⌘[")}>Backward</button>
      <button class="danger" onclick={() => ed.s.removeSelected()} title="Delete">Delete</button>
    </div>
  </section>
{/if}

<style>
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    padding: 4px 8px;
  }
  .actions button {
    height: 30px;
    border-radius: 8px;
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  .actions .danger {
    color: light-dark(#d70015, #ff6961);
  }
</style>
