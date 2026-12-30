<script lang="ts">
  // The big tiles at the top of a tool's settings: its colors, what's picked from pictures, and
  // the shadow, always in that order. What one opens folds open under all of them.
  import { getContext, onMount, untrack, type Snippet } from "svelte";
  import { slide } from "svelte/transition";
  import { still } from "../../motion";
  import { sameForm } from "../color";
  import type { Colors } from "../colors.svelte";
  import Caret from "../panel/Caret.svelte";
  import type { Choice } from "../panel/icons";
  import PictureMenu from "../panel/PictureMenu.svelte";
  import Swatch from "../panel/Swatch.svelte";
  import Drawer from "./Drawer.svelte";
  import ShadowMore from "./ShadowMore.svelte";
  import ShadowPad from "./ShadowPad.svelte";
  import type { ColorOf } from "./colors";
  import type { Ed } from "../ed.svelte";

  type Pic = { label: string; value: string; options: Choice[]; mixed?: boolean; pick: (id: string) => void };
  /** One to turn on, that opens nothing. */
  type Plain = { label: string; title: string; value: string; on: boolean; press: () => void };
  let { ed, items = [], plain = [], pics = [], shadow = false, middle }: { ed: Ed; items?: ColorOf[]; plain?: Plain[]; pics?: Pic[]; shadow?: boolean; /** Between the colors and the rest. */ middle?: Snippet } = $props();
  const colors = getContext<Colors>("colors");
  const many = $derived(items.length + plain.length + pics.length + (shadow ? 1 : 0));

  const open = $derived(items.find((i) => i.id === colors.target?.id));
  /** The shadow's other settings are open. */
  let more = $state((getContext<boolean>("alone") ?? false) && !untrack(() => items.length + pics.length));
  /** The button of the color opened last, for Escape to go back to. */
  let last: HTMLButtonElement | undefined;
  function flip(i: ColorOf, btn: HTMLButtonElement) {
    last = btn;
    more = false;
    if (open?.id === i.id) colors.close();
    else {
      i.opened?.();
      colors.open(i);
    }
  }
  function flipShadow() {
    more = !more;
    if (more) colors.close();
  }
  const said = (i: ColorOf) => `${i.label}: ${i.mixes ? "mixed" : (sameForm(i.value) ?? (i.auto ? "automatic" : "none"))}`;

  // In a small menu that's only a color, it's what you came for.
  const alone = getContext<boolean>("alone") ?? false;
  onMount(() => {
    if (alone && many === 1 && items[0] && !middle) colors.open(items[0]);
  });
</script>

<div class={["tl", { lone: many === 1 && shadow && !middle, spread: middle }]} style:--n={Math.max(many, alone ? 1 : 2)}>
  {#each items as i (i.id)}
    <button class={["tile", { open: open?.id === i.id }]} aria-label={said(i)} title={said(i)} aria-expanded={open?.id === i.id} onclick={(e) => flip(i, e.currentTarget)}>
      <span class="box"><Swatch value={i.value} mixed={i.mixes} auto={i.auto} open={open?.id === i.id} /></span>
      <span class="name">{i.label}</span>
    </button>
  {/each}
  {#each plain as p (p.label)}
    <button class={["tile", { on: p.on }]} aria-label={p.label} aria-pressed={p.on} title={p.title} onclick={() => (colors.close(), p.press())}>
      <span class="box"><Swatch value={p.value} open={false} /></span>
      <span class="name">{p.label}</span>
    </button>
  {/each}
  {@render middle?.()}
  {#each pics as p (p.label)}<PictureMenu tile label={p.label} value={p.value} options={p.options} mixed={p.mixed} onpick={p.pick} />{/each}
  {#if shadow}
    <div class="tile">
      <ShadowPad {ed} big={alone && many === 1} />
      <button class={["name", { open: more }]} aria-expanded={more} title="More shadow settings" onclick={flipShadow}>Shadow<Caret to={more ? "up" : "down"} /></button>
    </div>
  {/if}
</div>
{#if open}<Drawer item={open} back={() => last?.focus()} />{/if}
{#if shadow && more}
  <div class="drawer" transition:slide={{ duration: still() ? 0 : 160 }} onintroend={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}><ShadowMore {ed} /></div>
{/if}
<div class="gap"></div>
