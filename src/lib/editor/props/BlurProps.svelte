<script lang="ts">
  import SmartRedact from "../SmartRedact.svelte";
  import Color from "./Color.svelte";
  import Num from "./Num.svelte";
  import Pick from "./Pick.svelte";
  import { BLURS } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const mode = $derived(ed.st.vals.mode);
</script>

<Pick {ed} row label="Type" key="mode" options={BLURS} width={200} />
{#if mode === "solid"}<div class="tiles"><Color {ed} label="Color" key="color" /></div>{/if}
{#if mode !== "solid"}<Num {ed} label="Intensity" key="intensity" min={1} max={10} step={1} />{/if}
<p class="note">{mode === "pixelate" || mode === "blur" ? "Pixelated or blurred text can sometimes be worked out. For private details, use Scramble or a solid color." : "What's underneath can't be recovered from exported images."}</p>
{#if !ed.st.selected}<SmartRedact {ed} />{/if}
