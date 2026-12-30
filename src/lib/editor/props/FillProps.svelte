<script module lang="ts">
  /** The color in use before See-through was picked, to go back to. */
  let last = $state("#30D158");
</script>

<script lang="ts">
  // Fill: what with, how far a click reaches, and how close a color has to be.
  import Segments from "../panel/Segments.svelte";
  import Bar from "./Bar.svelte";
  import Opacity from "./Opacity.svelte";
  import Tiles from "./Tiles.svelte";
  import { WHERE } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const st = $derived(ed.st);
  const style = $derived(st.styles.fill);
  $effect(() => {
    if (style.color) last = style.color;
  });
  const set = (color: string | null) => ed.s.setProp("color", color);
  /** Shows the color to go back to while it's see-through, and goes back to it when it's opened. */
  const color = $derived(
    Object.defineProperty({ ...colorOf(ed, "color", "Color"), opened: () => style.color || set(last) }, "value", { get: () => style.color ?? last }),
  );
  const clear = $derived({ label: "See-through", title: "Clears what you click", value: "transparent", on: !style.color, press: () => set(style.color ? null : last) });
</script>

{#if !part || part === "colors"}<Tiles {ed} items={[color]} plain={[clear]} />{/if}
{#if !part || part === "where"}
  <Segments named big label="What a click fills" value={style.where} options={WHERE} onpick={(id) => ed.s.setProp("where", id)} />
{/if}
{#if !part && style.color}
  <div class="pair">
    <Bar {ed} label="Tolerance" key="tol" min={0} max={100} step={1} />
    <Opacity {ed} />
  </div>
{:else if part !== "colors"}
  <Bar {ed} label="Tolerance" key="tol" min={0} max={100} step={1} />
{:else if style.color}
  <Opacity {ed} />
{/if}
{#if st.area && part !== "where"}
  <div class="gap"></div>
  <div class="line">Selection<b>{st.area.w} × {st.area.h} px</b></div>
  <div class="pair">
    <button class="btn" onclick={ed.paint.fillArea}>Fill Selection</button>
    <button class="btn" onclick={ed.areaTool.deselect}>Deselect</button>
  </div>
{:else if part !== "colors"}
  <p class="note">A higher tolerance takes in more shades of the color you click.</p>
{/if}
