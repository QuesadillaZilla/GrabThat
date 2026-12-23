<script lang="ts">
  import Color from "./Color.svelte";
  import Num from "./Num.svelte";
  import Opacity from "./Opacity.svelte";
  import Pick from "./Pick.svelte";
  import Shadow from "./Shadow.svelte";
  import { DASHES } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
</script>

<div class="tiles">
  <Color {ed} label="Color" key="color" />
  <Shadow {ed} />
</div>
<div class="bars"><Pick {ed} label="Line" key="dash" options={DASHES} width={150} grow /></div>
<Num {ed} label="Width" key="width" min={1} max={24} step={0.5} unit="pt" />
<Opacity {ed} />
