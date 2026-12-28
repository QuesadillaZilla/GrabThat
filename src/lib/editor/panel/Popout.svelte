<script lang="ts">
  // A part of a tool's settings, in a popover beside the small menu with its arrow at the tile that
  // opened it. A click outside or Escape closes it. No backdrop-filter or lasting transform: either
  // would make it the frame for the fixed-position menus in it.
  import { getContext, onMount, setContext, type Snippet } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { inPanel } from "../../menuSize";
  import { still } from "../../motion";
  import { ARROW, arrowAt, popoverPath } from "../../popover";
  import PopoverSkin from "../../PopoverSkin.svelte";
  import type { Colors } from "../colors.svelte";

  let { title, at, action, onclose, children }: { title: string; /** The tile it's for. */ at: HTMLElement; action?: Snippet; onclose: () => void; children: Snippet } = $props();
  const colors = getContext<Colors>("colors");
  setContext("alone", true);

  const W = 300;
  /** No room for the arrow in less. */
  const LEAST = 96;
  let el = $state<HTMLDivElement>();
  let pos = $state.raw({ x: 0, y: 0, h: LEAST, at: 48, max: 600 });

  function place() {
    if (!el) return;
    const own = inPanel(at);
    const room = own(at.closest(".body")!.getBoundingClientRect());
    const b = own(at.getBoundingClientRect());
    const h = el.offsetHeight;
    const mid = b.top + b.height / 2;
    const y = Math.max(room.top + 8, Math.min(mid - h / 2, room.bottom - 8 - h));
    pos = { x: Math.max(room.left + 8, -4 - ARROW - W), y, h, at: arrowAt(mid - y, h), max: room.height - 16 };
  }
  $effect(() => {
    void at;
    place();
  });

  function away(e: PointerEvent) {
    const t = e.target as Element;
    // The strip's tiles open and close it themselves; the dropper and the color wheel are part of it.
    if (colors.dropping || el?.contains(t) || t.closest?.(".strip, .mixer, .toast")) return;
    onclose();
  }
  function key(e: KeyboardEvent) {
    // What's open in it goes first.
    if (e.key !== "Escape" || colors.mixing || colors.dropping || el?.querySelector(".pop") || (e.target as Element).closest?.(".drawer, .find")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const button = at; // closing lets go of it
    onclose();
    button.focus();
  }

  onMount(() => {
    const ro = new ResizeObserver(place);
    ro.observe(el!);
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", place);
    };
  });

  /** Opens and closes: a small growth out of the arrow. */
  const grow = (_: Element) => ({ duration: still() ? 0 : 150, easing: cubicOut, css: (t: number) => `opacity: ${t}; transform: scale(${0.9 + 0.1 * t})` });
</script>

<div
  bind:this={el}
  class="popout"
  role="dialog"
  aria-label={title}
  style:left="{pos.x}px"
  style:top="{pos.y}px"
  style:width="{W}px"
  style:min-height="{LEAST}px"
  style:max-height="{pos.max}px"
  style:transform-origin="{W + ARROW}px {pos.at}px"
  transition:grow
>
  <PopoverSkin d={popoverPath(W, pos.h, pos.at, "right")} w={W} h={pos.h} />
  <div class="head"><h2>{title}</h2>{@render action?.()}</div>
  <div class="menu inner">{@render children()}</div>
</div>

<style>
  .popout {
    position: fixed;
    isolation: isolate;
    z-index: 20;
    box-sizing: border-box;
    padding: 10px 0 14px;
    display: flex;
    flex-direction: column;
  }
  .head {
    flex: none;
    display: flex;
    align-items: center;
    height: 28px;
    margin-bottom: 2px;
    padding: 0 14px 0 18px;
  }
  .inner {
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 14px;
  }
  /* The room under the tiles is for what follows. */
  .inner > :global(.gap:last-child) {
    display: none;
  }
</style>
