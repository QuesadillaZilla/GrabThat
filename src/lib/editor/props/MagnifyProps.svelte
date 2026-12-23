<script lang="ts">
  import Check from "./Check.svelte";
  import Color from "./Color.svelte";
  import Num from "./Num.svelte";
  import Pick from "./Pick.svelte";
  import Shadow from "./Shadow.svelte";
  import { MAGS } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
</script>

<div class="tiles">
  <Color {ed} label="Outline" key="color" />
  <Pick {ed} tile label="Shape" key="shape" options={MAGS} />
  <Shadow {ed} />
</div>
<Num {ed} label="Zoom" key="zoom" min={1.25} max={6} step={0.25} unit="×" />
<Num {ed} label="Outline" key="width" min={0} max={12} step={0.5} unit="pt" />
<div class="checks"><Check {ed} label="Connecting lines" key="connect" /></div>
{#if ed.st.single}<p class="note">Drag the white handle to move the magnified area, the yellow one to resize it, and the view to place it.</p>{/if}
