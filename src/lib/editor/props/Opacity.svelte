<script lang="ts">
  import Bar from "./Bar.svelte";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
</script>

<Bar {ed} label="Opacity" key="opacity" min={10} max={100} step={5} pct />
