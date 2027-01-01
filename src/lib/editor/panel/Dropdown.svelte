<script lang="ts">
  // A button that opens a floating menu under it (above it if there's no room below). The
  // menu is fixed-position so the panel's scrolling doesn't clip it; it closes on a click
  // outside, Escape, or scrolling.
  import { tick, type Snippet } from "svelte";
  import { inPanel } from "../../menuSize";

  let {
    label,
    cls = "",
    width = 220,
    updown = false,
    within,
    role = "menu",
    face,
    menu,
  }: {
    label: string;
    cls?: string;
    width?: number;
    /** Arrows both ways, as on a Mac pop-up button. */
    updown?: boolean;
    /** The menu is as wide as this (a selector) around the button, instead of `width`. */
    within?: string;
    /** What VoiceOver calls it: a "dialog" if it holds ordinary buttons, not menu items. */
    role?: "menu" | "dialog";
    face: Snippet;
    menu: Snippet<[() => void]>;
  } = $props();

  let open = $state(false);
  let btn = $state<HTMLButtonElement>();
  let pop = $state<HTMLDivElement>();
  let pos = $state({ x: 0, y: 0, w: 0, max: 0 });

  /** Keeps the menu between the top and bottom bars, which are in front of it. One that's too
   *  long for that scrolls. */
  function place() {
    if (!btn) return;
    const own = inPanel(btn);
    const r = own(btn.getBoundingClientRect());
    const room = own(btn.closest(".body")!.getBoundingClientRect());
    const top = room.top + 8;
    const bottom = room.bottom - 8;
    const h = Math.min(pop ? pop.scrollHeight + 2 : 200, bottom - top); // 2: its border
    const inside = (y: number) => Math.max(top, Math.min(y, bottom - h));
    const box = within && btn.closest(within);
    const row = box && own(box.getBoundingClientRect());
    const w = row ? row.width + 8 : width;
    const x = Math.min(Math.max(room.left + 8, row ? row.left - 4 : r.left + r.width / 2 - w / 2), room.right - w - 8);
    const up = r.bottom + 6 + h > bottom && r.top - 6 - h > top;
    pos = { x, y: inside(up ? r.top - 6 - h : r.bottom + 6), w, max: bottom - top };
  }

  function toggle() {
    open = !open;
    if (open) {
      place();
      tick().then(place); // again once the menu has its real height
    }
  }
  const close = () => (open = false);
  /** Something was picked. Focus goes back to the button if the keyboard was in the menu, so it isn't lost with it. */
  function done() {
    if (pop?.querySelector(":focus-visible")) btn?.focus();
    close();
  }

  $effect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      // A long menu's scroll bar is beside it, not in it.
      if (!pop?.contains(t) && !btn?.contains(t) && !t.closest?.(".pill-y")) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        e.preventDefault();
        close();
        btn?.focus();
      }
    };
    const scroll = (e: Event) => {
      if (!pop?.contains(e.target as Node)) close();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", close);
    };
  });
</script>

<button bind:this={btn} class={["dd", cls, { open }]} aria-label={label} aria-haspopup={role} aria-expanded={open} title={label} onclick={toggle}>
  {@render face()}
  {#if updown}
    <svg class="caret" width="9" height="13" viewBox="0 0 9 13" fill="currentColor" aria-hidden="true"><path d="M4.5 0L8 4.5H1zM4.5 13L1 8.5h7z" /></svg>
  {/if}
</button>
{#if open}
  <div bind:this={pop} class="pop" {role} aria-label={label} style:left="{pos.x}px" style:top="{pos.y}px" style:width="{pos.w}px" style:max-height="{pos.max}px">
    {@render menu(done)}
  </div>
{/if}

<style>
  /* Plain buttons: these components sit outside the editor's own button reset. */
  :where(button) {
    border: 0;
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  .dd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    color: var(--text-2);
    border-radius: 8px;
    cursor: default;
  }
  .dd:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .caret {
    flex-shrink: 0;
    color: var(--text-4);
  }
  .pop {
    position: fixed;
    z-index: 50;
    padding: 8px;
    box-sizing: border-box;
    overflow-y: auto;
    border-radius: 12px;
    background: light-dark(rgba(250, 250, 252, 0.98), rgba(44, 44, 47, 0.98));
    -webkit-backdrop-filter: blur(20px);
    backdrop-filter: blur(20px);
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.5);
    color: var(--text-2);
  }
</style>
