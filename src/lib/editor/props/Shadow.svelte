<script lang="ts">
  import ShadowTile from "../panel/ShadowTile.svelte";
  import type { Shadow } from "../doc";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
</script>

<ShadowTile value={ed.st.vals.shadow as Shadow} onpick={(sh) => ed.s.setProp("shadow", sh)} />
