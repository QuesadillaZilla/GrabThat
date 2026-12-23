<script lang="ts">
  // A color tile for one property. Without `allowNone`, "none" isn't a choice.
  import ColorTile from "../panel/ColorTile.svelte";
  import type { Ed } from "../ed.svelte";

  let { ed, label, key, allowNone = false }: { ed: Ed; label: string; key: string; allowNone?: boolean } = $props();
</script>

<ColorTile {label} value={ed.st.vals[key] as string | null} {allowNone} onpick={(c) => (allowNone || c) && ed.s.setProp(key, c)} />
