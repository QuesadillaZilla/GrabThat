<script lang="ts">
  import Color from "./Color.svelte";
  import FontRow from "./FontRow.svelte";
  import Num from "./Num.svelte";
  import Opacity from "./Opacity.svelte";
  import Shadow from "./Shadow.svelte";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
</script>

<div class="tiles">
  <Color {ed} label="Text" key="color" />
  <Color {ed} label="Outline" key="outline" allowNone />
  <Color {ed} label="Fill" key="bg" allowNone />
  <Shadow {ed} />
</div>
<FontRow {ed} />
<Num {ed} label="Size" key="size" min={8} max={120} step={1} unit="pt" />
{#if ed.st.vals.outline}<Num {ed} label="Outline" key="outlineWidth" min={0} max={10} step={0.5} unit="pt" />{/if}
<Opacity {ed} />
