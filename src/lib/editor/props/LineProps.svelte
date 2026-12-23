<script lang="ts">
  // Arrow and line.
  import Check from "./Check.svelte";
  import Color from "./Color.svelte";
  import Num from "./Num.svelte";
  import Opacity from "./Opacity.svelte";
  import Pick from "./Pick.svelte";
  import Shadow from "./Shadow.svelte";
  import { DASHES, ENDS, STARTS } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const v = (k: string) => ed.st.vals[k];
  const line = $derived(ed.st.single?.type === "line" ? ed.st.single : null);
</script>

<div class="tiles">
  <Color {ed} label="Color" key="color" />
  <Shadow {ed} />
</div>
<div class="bars">
  <Pick {ed} label="Start" key="start" options={STARTS} width={150} />
  <Pick {ed} label="Line" key="dash" options={DASHES} width={150} grow />
  <Pick {ed} label="End" key="end" options={ENDS} width={150} />
</div>
<Num {ed} label="Width" key="width" min={1} max={24} step={0.5} unit="pt" />
<Opacity {ed} />
{#if v("start") !== "none" || v("end") !== "none"}<Num {ed} label="Head size" key="headSize" min={0.5} max={2.5} step={0.1} unit="×" />{/if}
<div class="checks">
  <Check {ed} label="Tapered" key="taper" />
  {#if line}
    <button class="btn" disabled={line.cx == null} onclick={() => ed.s.update(line.id, { cx: null, cy: null })}>Straighten</button>
  {/if}
</div>
{#if line}<p class="note">Drag the yellow handle to curve the line.</p>{/if}
