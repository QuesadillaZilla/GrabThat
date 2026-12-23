<script lang="ts">
  import Num from "./Num.svelte";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
</script>

<Num {ed} label="Opacity" key="opacity" min={10} max={100} step={5} pct />
