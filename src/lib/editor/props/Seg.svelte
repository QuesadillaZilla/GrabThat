<script lang="ts">
  // A row of pictures for one property.
  import type { Choice } from "../panel/icons";
  import Segments from "../panel/Segments.svelte";
  import type { Ed } from "../ed.svelte";

  let { ed, label, key, options, named, big, onpick }: { ed: Ed; label: string; key: string; options: Choice[]; named?: boolean; big?: boolean; onpick?: (id: string) => void } = $props();
</script>

<Segments {label} {options} {named} {big} value={ed.st.vals[key] as string} mixed={ed.st.mixed(key)} onpick={onpick ?? ((id) => ed.s.setProp(key, id))} />
