<script lang="ts">
  // A number row for one property. `pct` shows a 0–1 value as a percentage.
  import NumRow from "../panel/NumRow.svelte";
  import type { Ed } from "../ed.svelte";

  let {
    ed,
    label,
    key,
    min,
    max,
    step,
    unit = "",
    pct = false,
  }: { ed: Ed; label: string; key: string; min: number; max: number; step: number; unit?: string; pct?: boolean } = $props();
  const k = $derived(pct ? 100 : 1);
</script>

<NumRow
  {label}
  value={(ed.st.vals[key] as number) * k}
  {min}
  {max}
  {step}
  unit={pct ? "%" : unit}
  onstart={ed.s.beginLive}
  oninput={(x) => ed.s.setProp(key, x / k, true)}
  onend={ed.s.endLive}
/>
