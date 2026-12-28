<script lang="ts">
  // The Quick Styles you've saved for a tool. Click one to use it, double-click to rename it,
  // drag to change the order; right-click has the same and Remove (PRD ED-18).
  import { Menu } from "@tauri-apps/api/menu";
  import CloseX from "../CloseX.svelte";
  import { menuScale } from "../menuSize";
  import HeadIcon from "./panel/HeadIcon.svelte";
  import { faint, quickSvg, SCENES } from "./preview";
  import { NAME_MAX } from "./styleNames";
  import type { Own, StyledTool, Styles } from "./styles";
  import type { Ed } from "./ed.svelte";

  let { ed, t, mine }: { ed: Ed; t: StyledTool; /** The one in use. */ mine: Own | null } = $props();
  const st = $derived(ed.st);
  const own = $derived(ed.own.of(t));
  const look = (o: Own) => ({ ...st.styles[t], ...o.look }) as Styles[StyledTool];
  const failed = (e: unknown) => st.flash(`Couldn't save your styles: ${e}`, 5000);

  let grid = $state<HTMLElement>();

  // ---- Renaming ----------------------------------------------------------------------------------

  let editing = $state.raw<Own | null>(null);
  let draft = $state("");
  const focus = (el: HTMLInputElement) => el.select();
  function rename(o: Own) {
    editing = o;
    draft = o.name;
  }
  async function done() {
    const o = editing;
    if (!o) return;
    editing = null;
    try {
      await ed.own.rename(t, o, draft);
    } catch (e) {
      failed(e);
    }
  }

  async function forget(o: Own) {
    const at = own.indexOf(o);
    try {
      await ed.own.remove(t, o);
      const tool = t;
      st.flash(`Removed "${o.name}"`, 8000, () => {
        ed.own.putBack(tool, o, at).then(() => st.flash("Put back"), failed);
      });
    } catch (e) {
      failed(e);
    }
  }

  async function menu(e: MouseEvent, o: Own) {
    e.preventDefault();
    const m = await Menu.new({
      items: [
        { id: "rename", text: "Rename…", action: () => rename(o) },
        { id: "remove", text: "Remove", action: () => forget(o) },
      ],
    });
    await m.popup();
  }

  // ---- Changing the order (pointer events: the web view's own drag and drop is taken by file drops) ----

  let drag = $state.raw<{ o: Own; x: number; y: number; dx: number; dy: number; to: number; slots: DOMRect[] } | null>(null);
  /** A drag just ended: the click that follows isn't one. */
  let moved = false;
  const shown = $derived.by(() => {
    if (!drag || drag.to < 0) return own;
    const { o, to } = drag;
    return own.filter((x) => x !== o).toSpliced(to, 0, o);
  });

  function grab(e: PointerEvent, o: Own) {
    moved = false;
    if (e.button !== 0 || own.length < 2 || !grid) return;
    drag = { o, x: e.clientX, y: e.clientY, dx: 0, dy: 0, to: -1, slots: [...grid.children].map((c) => c.getBoundingClientRect()) };
  }
  function pull(e: PointerEvent) {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (drag.to < 0 && Math.hypot(dx, dy) < 5) return;
    moved = true;
    // The place whose middle is nearest to the pointer.
    const far = drag.slots.map((r) => Math.hypot(r.x + r.width / 2 - e.clientX, r.y + r.height / 2 - e.clientY));
    const to = far.indexOf(Math.min(...far));
    // Drawn from the place it has in the grid now, so it stays under the pointer.
    const from = drag.slots[own.indexOf(drag.o)];
    const at = drag.slots[to];
    drag = { ...drag, dx: dx + from.x - at.x, dy: dy + from.y - at.y, to };
  }
  function drop(keep: boolean) {
    const d = drag;
    drag = null;
    if (keep && d && d.to >= 0) ed.own.move(t, d.o, d.to).catch(failed);
  }

  /** The arrow keys with ⌥ move a style too. */
  function key(e: KeyboardEvent, o: Own) {
    const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!by || !e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    const to = Math.min(own.length - 1, Math.max(0, own.indexOf(o) + by));
    ed.own.move(t, o, to).catch(failed);
  }
</script>

<svelte:window
  onpointermove={pull}
  onpointerup={() => drop(true)}
  onpointercancel={() => drop(false)}
  onkeydowncapture={(e) => {
    if (e.key !== "Escape" || !drag) return;
    e.stopImmediatePropagation();
    drop(false);
  }}
/>

<h2><HeadIcon name="yours" />Your styles</h2>
<div class={["quick", t, { scenes: SCENES.includes(t) }]} style:--n={3} bind:this={grid}>
  {#each shown as o (o)}
    <div class={["own", { held: drag?.o === o && drag.to >= 0 }]} style:transform={drag?.o === o && drag.to >= 0 ? `translate(${drag.dx / menuScale()}px, ${drag.dy / menuScale()}px)` : undefined}>
      {#if editing === o}
        <div class={["q", "on", faint(t, look(o))]}>
          {@html quickSvg(t, look(o))}
          <input
            {@attach focus}
            bind:value={draft}
            maxlength={NAME_MAX}
            spellcheck="false"
            aria-label="Name of this style"
            onblur={done}
            onkeydown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") done();
              else if (e.key === "Escape") editing = null;
            }}
          />
        </div>
      {:else}
        <button
          class={["q", faint(t, look(o)), { on: mine === o }]}
          title="{o.name}. Double-click to rename"
          aria-label="{o.name}, your style"
          aria-pressed={mine === o}
          onpointerdown={(e) => grab(e, o)}
          onclick={() => {
            if (!moved) ed.s.applyQuick(t, { ...o.look });
          }}
          ondblclick={() => rename(o)}
          oncontextmenu={(e) => menu(e, o)}
          onkeydown={(e) => key(e, o)}
        >
          {@html quickSvg(t, look(o))}
          <span>{o.name}</span>
        </button>
        <button class="x" title="Remove this style" aria-label="Remove {o.name}" onclick={() => forget(o)}><CloseX /></button>
      {/if}
    </div>
  {/each}
</div>

<style>
  .own {
    position: relative;
    display: grid;
    min-width: 0;
  }
  .held {
    z-index: 2;
    opacity: 0.85;
    pointer-events: none;
  }
  .own .x {
    position: absolute;
    top: -5px;
    right: -5px;
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: light-dark(#ffffff, #55555a);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
    color: var(--text-3);
    opacity: 0;
  }
  .own .x :global(svg) {
    width: 8px;
    height: 8px;
  }
  .own:hover .x,
  .own .x:focus-visible {
    opacity: 1;
  }
  .own .x:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  input {
    width: 100%;
    box-sizing: border-box;
    height: 15px;
    margin: -1px 0;
    padding: 0 2px;
    border: 0;
    border-radius: 4px;
    outline: 1.5px solid var(--azure);
    background: none;
    color: var(--text);
    font: inherit;
    text-align: center;
  }
</style>
