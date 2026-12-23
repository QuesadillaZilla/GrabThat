<script lang="ts">
  import Check from "./Check.svelte";
  import Color from "./Color.svelte";
  import Num from "./Num.svelte";
  import Opacity from "./Opacity.svelte";
  import Pick from "./Pick.svelte";
  import Shadow from "./Shadow.svelte";
  import { SEQS, STEP_SHAPES } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
</script>

<div class="tiles">
  <Color {ed} label="Color" key="color" />
  <Color {ed} label="Number" key="textColor" allowNone />
  <Pick {ed} tile label="Shape" key="shape" options={STEP_SHAPES} />
  <Shadow {ed} />
</div>
<div class="bars"><Pick {ed} label="Sequence" key="seq" options={SEQS} width={170} grow /></div>
<Num {ed} label="Size" key="size" min={8} max={60} step={1} unit="pt" />
<Opacity {ed} />
{#if ed.st.selected?.type === "step"}<div class="checks"><Check {ed} label="Restart numbering here" key="restart" /></div>{/if}
