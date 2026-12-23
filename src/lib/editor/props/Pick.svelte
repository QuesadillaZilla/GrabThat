<script lang="ts">
  // A picture dropdown for one property: a tile, or a slim bar in a row of them.
  import PictureSelect from "../panel/PictureSelect.svelte";
  import type { Choice } from "../panel/icons";
  import type { Ed } from "../ed.svelte";

  let {
    ed,
    label,
    key,
    options,
    width,
    tile = false,
    grow = false,
    row = false,
  }: { ed: Ed; label: string; key: string; options: Choice[]; width?: number; tile?: boolean; grow?: boolean; row?: boolean } = $props();
</script>

<PictureSelect variant={row ? "row" : tile ? "tile" : "bar"} {label} value={ed.st.vals[key] as string} {options} width={width ?? (tile ? 180 : 160)} {grow} onpick={(id) => ed.s.setProp(key, id)} />
