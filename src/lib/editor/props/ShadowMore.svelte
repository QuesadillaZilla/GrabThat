<script lang="ts">
  // The rest of the shadow: how far it falls, how soft and strong it is, and its color.
  import SlideBar from "../panel/SlideBar.svelte";
  import { isUsual, shadowOf, usual } from "../shadow";
  import ColorLine from "./ColorLine.svelte";
  import { shadowNow } from "./shadows";
  import type { ColorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const shadow = $derived(shadowNow(ed));
  const now = $derived(shadow.now ?? shadowOf(true)!);
  const base = $derived(isUsual(shadow.raw) ? now : usual(now.dir));

  const color: ColorOf = {
    id: "shadow-color",
    label: "Color",
    opaque: true,
    get value() {
      return now.color;
    },
    get mixed() {
      return shadow.mixed("color");
    },
    get mixes() {
      return shadow.mixed("color") ? shadow.looks.map((l) => l.color) : undefined;
    },
    set: (c, live) => c && ed.s.setShadow({ color: c.slice(0, 7) }, live),
  };
</script>

{#snippet bar(label: string, key: "distance" | "softness" | "strength", max: number, unit: string, k = 1)}
  <SlideBar {label} value={now[key] * k} usual={base[key] * k} mixed={shadow.mixed(key)} min={0} {max} step={k > 1 ? 1 : 0.5} {unit} onstart={ed.s.beginLive} oninput={(v) => ed.s.setShadow({ [key]: v / k }, true)} onend={ed.s.endLive} onback={ed.s.forgetLive} />
{/snippet}

<div class={["pair", { dim: !shadow.now }]} inert={!shadow.now}>
  <!-- One that's all round doesn't fall anywhere. -->
  <div class={{ dim: now.dir === 5 }} inert={now.dir === 5}>{@render bar("Distance", "distance", 40, "pt")}</div>
  {@render bar("Softness", "softness", 60, "pt")}
  {@render bar("Strength", "strength", 100, "%", 100)}
  <ColorLine item={color} />
</div>
