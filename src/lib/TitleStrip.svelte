<script lang="ts">
  // The slim strip at the top of the editor window: GrabThat's glyph and name, centred where a
  // Mac puts a window's title, and what's showing. On a Mac the window buttons sit in it
  // (editor.rs) at the left; on Windows and Linux ours are at the right. Settings and the update
  // button are across from them, or beside them if that's chosen (titleSide.ts), and slide out at
  // one end and in at the other when it changes. The toolbar floats below it.
  import { onMount, tick } from "svelte";
  import { cubicIn, cubicOut } from "svelte/easing";
  import Glyph from "./Glyph.svelte";
  import { still } from "./motion";
  import { os } from "./platform";
  import { onSide, savedSide, type Side } from "./titleSide";
  import TitleActions from "./TitleActions.svelte";
  import WindowButtons from "./WindowButtons.svelte";

  let { sub = "" }: { sub?: string } = $props();

  let side = $state(savedSide());
  onMount(() => onSide((to) => glide(() => (side = to))));

  /** In a narrow window the title makes room for them, and gets there smoothly. */
  let title = $state<HTMLElement>();
  async function glide(change?: () => void) {
    const from = title?.getBoundingClientRect().left ?? 0;
    change?.();
    await tick();
    const by = from - (title?.getBoundingClientRect().left ?? 0);
    if (Math.abs(by) > 0.5 && !still()) title?.animate([{ transform: `translateX(${by}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  }

  /** Off toward its own end, or in from it once the other has mostly gone. */
  function slide(_: Element, { at, out = false }: { at: Side; out?: boolean }) {
    const x = at === "left" ? -36 : 36;
    return {
      duration: still() ? 0 : out ? 160 : 260,
      delay: still() || out ? 0 : 130,
      easing: out ? cubicIn : cubicOut,
      css: (t: number) => `opacity: ${t}; transform: translateX(${(1 - t) * x}px)`,
    };
  }
</script>

{#snippet actions(at: Side)}
  {#if side === at}
    <div in:slide={{ at }} out:slide={{ at, out: true }} onoutroend={() => glide()}><TitleActions side={at} /></div>
  {/if}
{/snippet}

<div class={["strip", os]} data-tauri-drag-region>
  <div class="end" data-tauri-drag-region>{@render actions("left")}</div>
  <span class="title" bind:this={title} data-tauri-drag-region>
    <Glyph size={15} />
    <b>GrabThat</b>
    {#if sub}<span class="sub">— {sub}</span>{/if}
  </span>
  <div class="end right" data-tauri-drag-region>
    {@render actions("right")}
    <WindowButtons />
  </div>
</div>

<style>
  .strip {
    height: 38px;
    flex-shrink: 0;
    container: strip / inline-size;
    display: grid;
    /* The title is centred while there's room, and never under what's at the ends. */
    grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
    align-items: center;
    column-gap: 12px;
    padding: 0 12px;
    color: var(--text-5);
    font-size: 13px;
  }
  /* Its menu opens over the page. */
  .strip:has(:global([aria-expanded="true"])) {
    position: relative;
    z-index: 40;
  }
  .end {
    align-self: stretch;
    display: flex;
    align-items: center;
  }
  .right {
    justify-content: flex-end;
  }
  .mac .end:first-child {
    padding-left: 78px; /* the window buttons */
  }
  .title {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    white-space: nowrap;
  }
  b {
    font-weight: 600; /* a label in the system font; the wordmark is too small to read here */
    pointer-events: none;
  }
  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0.75;
    pointer-events: none;
  }
</style>
