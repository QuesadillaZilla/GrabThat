<script lang="ts">
  import Color from "./Color.svelte";
  import Num from "./Num.svelte";
  import Pick from "./Pick.svelte";
  import { SPOTS } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
</script>

<div class="tiles">
  <Color {ed} label="Surround" key="dim" />
  <Pick {ed} tile label="Shape" key="shape" options={SPOTS} />
</div>
<Num {ed} label="Darkness" key="dimOpacity" min={0} max={95} step={5} pct />
<Num {ed} label="Blur" key="blur" min={0} max={20} step={1} unit="pt" />
