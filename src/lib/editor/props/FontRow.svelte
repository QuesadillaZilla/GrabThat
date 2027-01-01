<script lang="ts">
  // Font, style, alignment, size and line spacing, for text and callouts.
  import { names } from "../../names";
  import FontPicker from "../panel/FontPicker.svelte";
  import Caret from "../panel/Caret.svelte";
  import { FONTS } from "../doc";
  import { fonts } from "../fonts.svelte";
  import { usualLook } from "../styles";
  import Bar from "./Bar.svelte";
  import type { Ed } from "../ed.svelte";

  let { ed, brief = false }: { ed: Ed; /** For one line of words: no alignment or line spacing. */ brief?: boolean } = $props();
  const v = (k: string) => ed.st.vals[k];
  const set = (k: string, x: unknown) => ed.s.setProp(k, x);
  const ALIGN = [
    ["left", "Align left", "M4 6h16M4 10h10M4 14h16M4 18h10"],
    ["center", "Align center", "M4 6h16M7 10h10M4 14h16M7 18h10"],
    ["right", "Align right", "M4 6h16M10 10h10M4 14h16M10 18h10"],
    ["justify", "Justify", "M4 6h16M4 10h16M4 14h16M4 18h16"],
  ];
  const STYLES = [
    ["bold", "Bold", "B"],
    ["italic", "Italic", "I"],
    ["underline", "Underline", "U"],
  ];
  let more = $state(false);
  /** Something under More isn't as usual. */
  const changed = $derived.by(() => {
    const t = ed.st.panelTool;
    if (!t) return false;
    const usual = usualLook(t, ed.st.lookOf(t));
    return ["strike", "align", "spacing"].some((k) => ed.st.mixed(k) || (v(k) ?? usual[k]) !== usual[k]);
  });
  /** Only lines with a width can be justified. */
  const loose = $derived(ed.st.single?.type === "text" && ed.st.single.align === "justify" && !ed.st.single.wrap);
  const font = $derived(v("font") as string);
  // Whether it's on this Mac has to be known for a font that isn't one of ours.
  $effect(() => {
    if (!FONTS.some((f) => f.id === font)) fonts.load();
  });
</script>

<div class="font">
  <FontPicker value={font} mixed={ed.st.mixed("font")} onpick={(f) => set("font", f)} />
  <Bar {ed} label="Size" key="size" min={8} max={120} step={1} unit="pt" />
</div>
{#if !ed.st.mixed("font") && fonts.missing(font)}
  <p class="note">{font} isn't on this {names.computer}, so it shows in {names.font}. It goes back to {font} on a {names.computer} that has it.</p>
{/if}
<div class="segs" role="group" aria-label="Text style">
  {#each STYLES as [key, name, letter] (key)}
    <button class={[key, { on: v(key) }]} aria-label={name} title={name} aria-pressed={!!v(key)} onclick={() => set(key, !v(key))}>{letter}</button>
  {/each}
  {#if !brief}<hr />
  <button class="more" aria-expanded={more} title="Strikethrough, alignment and line spacing" onclick={() => (more = !more)}>{#if changed && !more}<i></i>{/if}More<Caret to={more ? "down" : "right"} /></button>{/if}
</div>
{#if more && !brief}
  <div class="segs filled" role="group" aria-label="Strikethrough and alignment">
    <button class={["strike", { on: v("strike") }]} aria-label="Strikethrough" title="Strikethrough" aria-pressed={!!v("strike")} onclick={() => set("strike", !v("strike"))}>S</button>
    {#each ALIGN as [al, name, d] (al)}
      <button class={{ on: v("align") === al }} aria-label={name} title={name} aria-pressed={v("align") === al} onclick={() => set("align", al)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path {d} /></svg>
      </button>
    {/each}
  </div>
  <Bar {ed} label="Line spacing" key="spacing" min={0.8} max={2.5} step={0.05} unit="×" />
  {#if loose}<p class="note">To justify it, pull a side of the text to give it a width.</p>{/if}
{/if}

<style>
  .font {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 112px;
    align-items: center;
    gap: 4px;
  }
  .font :global(button.dd) {
    min-width: 0;
    height: 28px;
    padding: 0 9px;
    border: 0;
    border-radius: 8px;
    background: var(--tile);
    text-align: left;
  }
  .font :global(button.dd:is(:hover, .open)) {
    background: var(--tile-hover);
  }
  .segs .bold {
    font-weight: 800;
  }
  .segs .italic {
    font-style: italic;
    font-family: ui-serif, Georgia, serif;
  }
  .segs .underline {
    text-decoration: underline;
  }
  .segs .strike {
    text-decoration: line-through;
  }
  hr {
    width: 1px;
    height: 14px;
    margin: 0 3px;
    align-self: center;
    border: 0;
    background: light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14));
  }
  .more {
    flex: 0 0 62px;
    gap: 5px;
    font-weight: 500;
  }
  .more i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--azure);
  }
</style>
