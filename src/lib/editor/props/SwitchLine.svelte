<script lang="ts">
  // A name and its switch.
  import Switch from "../panel/Switch.svelte";

  let { label, on, title, onflip }: { label: string; on: boolean; title?: string; onflip: () => void } = $props();
</script>

<div class="line" {title}>{label}<Switch {label} {on} {onflip} /></div>
