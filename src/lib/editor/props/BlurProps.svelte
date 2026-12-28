<script lang="ts">
  import SmartRedact from "../SmartRedact.svelte";
  import Bar from "./Bar.svelte";
  import ColorLine from "./ColorLine.svelte";
  import Follow from "./Follow.svelte";
  import Seg from "./Seg.svelte";
  import { BLURS, BLUR_SHAPES, canBe } from "./choices";
  import { colorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const mode = $derived(ed.st.vals.mode);
  const mixed = $derived(ed.st.mixed("mode"));
</script>

{#if !part || part === "kind"}
  <div class="tl" style:--n={4} role="group" aria-label={mixed ? "How to hide it: mixed" : "How to hide it"}>
    {#each BLURS as b (b.id)}
      <button class={["tile", { on: !mixed && mode === b.id }]} aria-label={b.label} aria-pressed={!mixed && mode === b.id} title={b.label} onclick={() => ed.s.setProp("mode", b.id)}>
        <span class="box">{@html b.svg}</span><span class="name">{b.name ?? b.label}</span>
      </button>
    {/each}
  </div>
  <div class="gap"></div>
  {#if mode === "solid"}<ColorLine item={colorOf(ed, "color", "Color")} />{:else}<Bar {ed} label="Intensity" key="intensity" min={1} max={10} step={1} />{/if}
{/if}
{#if !part || part === "area"}
  <Seg {ed} label="Shape" key="shape" options={canBe(ed, BLUR_SHAPES)} onpick={ed.s.pickShape} />
  <Follow {ed} />
  {#if !ed.st.selected}<SmartRedact {ed} />{/if}
{/if}
{#if !part || part === "kind"}
  <p class="note">{mode === "pixelate" || mode === "blur" ? "Pixelated or blurred text can sometimes be worked out. For private details, use Scramble or a solid color." : "What's underneath can't be recovered from exported images."}</p>
{/if}
