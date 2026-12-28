<script lang="ts">
  // A slide bar for one property. `pct` shows a 0–1 value as a percentage.
  import SlideBar from "../panel/SlideBar.svelte";
  import { usualLook } from "../styles";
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
    off,
  }: { ed: Ed; label: string; key: string; min: number; max: number; step: number; unit?: string; pct?: boolean; /** Why it does nothing now. */ off?: string | false } = $props();
  const k = $derived(pct ? 100 : 1);
  const usual = $derived.by(() => {
    const t = ed.st.panelTool;
    const v = t && usualLook(t, ed.st.lookOf(t))[key];
    return typeof v === "number" ? v * k : key === "opacity" ? 100 : undefined;
  });
</script>

<div class={{ dim: off }} title={off || undefined} inert={!!off}>
  <SlideBar
    {label}
    value={((ed.st.vals[key] as number) ?? 1) * k}
    mixed={ed.st.mixed(key)}
    {min}
    {max}
    {step}
    unit={pct ? "%" : unit}
    {usual}
    onstart={ed.s.beginLive}
    oninput={(x) => ed.s.setProp(key, x / k, true)}
    onend={ed.s.endLive}
    onback={ed.s.forgetLive}
  />
</div>
