<script lang="ts">
  import Color from "./Color.svelte";
  import Num from "./Num.svelte";
  import Opacity from "./Opacity.svelte";
  import Pick from "./Pick.svelte";
  import Shadow from "./Shadow.svelte";
  import { DASHES, SHAPES } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
</script>

<div class="tiles">
  <Color {ed} label="Fill" key="fill" allowNone />
  <Color {ed} label="Outline" key="color" />
  <Pick {ed} tile label="Shape" key="shape" options={SHAPES} />
  <Shadow {ed} />
</div>
<div class="bars"><Pick {ed} label="Line" key="dash" options={DASHES} width={150} grow /></div>
<Num {ed} label="Width" key="width" min={0} max={24} step={0.5} unit="pt" />
<Opacity {ed} />
{#if ed.st.vals.shape === "polygon" && !ed.st.selected}<p class="note">Click each corner. Double-click, press Return or click the first corner to finish.</p>{/if}
