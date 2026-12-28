<script lang="ts">
  // Arrow and line.
  import Bar from "./Bar.svelte";
  import Drop from "./Drop.svelte";
  import Opacity from "./Opacity.svelte";
  import Tiles from "./Tiles.svelte";
  import { DASHES, ENDS, STARTS } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  /** An end without a head has no size to set. */
  const bare = (key: string) => ed.st.vals[key] === "none" && !ed.st.mixed(key) && "There's no head at this end";
</script>

{#if !part || part === "colors"}<Tiles {ed} items={[colorOf(ed, "color", "Color")]} shadow />{/if}
{#if !part || part === "line"}
  <div class="drops">
    <Drop {ed} label="Start" key="start" options={STARTS} />
    <Drop {ed} label="Line" key="dash" options={DASHES} />
    <Drop {ed} label="End" key="end" options={ENDS} />
  </div>
  <Bar {ed} label="Width" key="width" min={1} max={24} step={0.5} unit="pt" />
  <div class="pair">
    <Bar {ed} label="Start size" key="startSize" min={0.5} max={2.5} step={0.1} unit="×" off={bare("start")} />
    <Bar {ed} label="End size" key="headSize" min={0.5} max={2.5} step={0.1} unit="×" off={bare("end")} />
  </div>
  <Opacity {ed} />
{/if}
