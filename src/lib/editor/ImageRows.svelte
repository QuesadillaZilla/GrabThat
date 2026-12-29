<script module lang="ts">
  type Row = "edges" | "border" | "shadow" | "space";
  /** The effects whose settings show. Kept while the panel shows something else. */
  let opened = $state.raw<Row[]>([]);
  /** What each effect had when it was switched off (sizes in points), for switching it back on.
   *  Kept while the section is folded up. */
  const last = { radius: 10, tornSides: "b", edge: "rounded" as string, border: 2, padding: 28 };
</script>

<script lang="ts">
  // The effects around the whole picture, each a row that opens to its settings.
  import type { Snippet } from "svelte";
  import { SIDES } from "./effects";
  import { EDGES } from "./props/choices";
  import Segments from "./panel/Segments.svelte";
  import Caret from "./panel/Caret.svelte";
  import SlideBar from "./panel/SlideBar.svelte";
  import Switch from "./panel/Switch.svelte";
  import ColorLine from "./props/ColorLine.svelte";
  import type { ColorOf } from "./props/colors";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const c = $derived(ed.st.doc.canvas);
  const px = $derived(ed.st.px);
  const s = $derived(ed.s);


  const on = $derived<Record<Row, boolean>>({ edges: !!c.tornSides || c.radius > 0, border: c.border > 0, shadow: c.shadow, space: c.padding > 0 });
  const pt = (v: number) => `${Math.round((v / px) * 10) / 10} pt`;
  /** What a row says about itself. */
  const says = $derived<Record<Row, string>>({
    edges: c.tornSides ? `${EDGES.find((e) => e.id === c.edge)!.label}, ${c.edge === "fade" ? c.fadeSize : c.tornSize} pt` : `Rounded, ${pt(c.radius)}`,
    border: pt(c.border),
    shadow: `Softness ${c.shadowBlur} pt`,
    space: pt(c.padding),
  });

  function rounded() {
    if (c.tornSides) last.tornSides = c.tornSides;
    last.edge = "rounded";
    s.commit((d) => {
      d.canvas.tornSides = "";
      d.canvas.radius ||= last.radius * px;
    }, "fit");
  }
  function edged(kind: typeof c.edge) {
    if (c.radius) last.radius = c.radius / px;
    last.edge = kind;
    s.commit((d) => {
      d.canvas.radius = 0;
      d.canvas.edge = kind;
      d.canvas.tornSides ||= last.tornSides;
      if (kind === "fade") return;
      // Torn edges look best with a little room around them.
      d.canvas.padding = Math.max(d.canvas.padding, 16 * px);
    }, "fit");
  }

  const isOpen = (row: Row) => opened.includes(row);
  const show = (row: Row, yes: boolean) => (opened = [...opened.filter((r) => r !== row), ...(yes ? [row] : [])]);
  /** A row's switch. Switching an effect on opens its settings, and off closes them. */
  function flip(row: Row) {
    const off = on[row];
    if (row === "shadow") s.toggleShadow();
    else if (row === "edges") {
      if (!off) last.edge === "rounded" ? rounded() : edged(last.edge as typeof c.edge);
      else {
        last.edge = c.tornSides ? c.edge : "rounded";
        if (c.tornSides) last.tornSides = c.tornSides;
        if (c.radius) last.radius = c.radius / px;
        s.commit((d) => Object.assign(d.canvas, { radius: 0, tornSides: "" }), "fit");
      }
    } else {
      const key = row === "border" ? "border" : "padding";
      if (off) last[key] = c[key] / px;
      s.setCanvas(key, off ? 0 : last[key] * px);
    }
    show(row, !off);
  }

  const borderColor: ColorOf = {
    id: "image-border",
    label: "Color",
    get value() {
      return c.borderColor;
    },
    set: (color, live) => color && s.setCanvas("borderColor", color, live),
  };
  /** The padding's color, or without any, that of a page that grew to fit what's on it. */
  const spaceColor: ColorOf = {
    id: "image-space",
    label: "Color",
    allowNone: true,
    get value() {
      return c.padding > 0 ? c.background : c.beyond;
    },
    set: (color, live) => s.setCanvas(c.padding > 0 ? "background" : "beyond", color, live),
  };
</script>

<!-- A size in points, stored in image pixels unless it's `asIs`. -->
{#snippet size(label: string, key: "padding" | "radius" | "border" | "shadowBlur" | "shadowOffset" | "tornSize" | "fadeSize", min: number, max: number, step: number, asIs = false)}
  <SlideBar {label} value={c[key] / (asIs ? 1 : px)} {min} {max} {step} unit="pt" onstart={s.beginLive} oninput={(v) => s.setCanvas(key, v * (asIs ? 1 : px), true)} onend={s.endLive} onback={s.forgetLive} />
{/snippet}

{#snippet effect(row: Row, label: string, d: string, body: Snippet)}
  <div class="fx">
    <div class="top">
      <button class="name" aria-expanded={isOpen(row)} onclick={() => show(row, !isOpen(row))}>
        <i class={{ on: on[row] }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg></i>
        <b>{label}</b>
        <span class="says">{on[row] ? says[row] : "Off"}</span>
        <Caret to={isOpen(row) ? "down" : "right"} />
      </button>
      <Switch {label} on={on[row]} onflip={() => flip(row)} />
    </div>
    {#if isOpen(row)}<div class="inside">{@render body()}</div>{/if}
  </div>
{/snippet}

{#snippet edges()}
  <Segments named label="Kind of edge" value={c.tornSides ? c.edge : c.radius ? "rounded" : ""} options={EDGES} onpick={(id) => (id === "rounded" ? rounded() : edged(id as typeof c.edge))} />
  {#if c.tornSides}
    <div class="segs words" role="group" aria-label="Sides">
      {#each SIDES as side (side.id)}
        <button class={{ on: c.tornSides.includes(side.id) }} aria-pressed={c.tornSides.includes(side.id)} onclick={() => s.toggleSide(side.id)}>{side.label}</button>
      {/each}
    </div>
    {#if c.edge === "fade"}{@render size("Length", "fadeSize", 5, 300, 5, true)}
    {:else}{@render size(c.edge === "torn" ? "Roughness" : "Size", "tornSize", 2, 20, 1, true)}{/if}
  {:else}
    {@render size("Radius", "radius", 0, 48, 1)}
  {/if}
{/snippet}
{#snippet border()}
  {@render size("Width", "border", 0, 24, 0.5)}
  <ColorLine item={borderColor} />
{/snippet}
{#snippet shadow()}
  {#if c.shadow}
    {@render size("Softness", "shadowBlur", 2, 60, 1, true)}
    {@render size("Drop", "shadowOffset", 0, 30, 1, true)}
    <SlideBar label="Darkness" value={c.shadowOpacity * 100} min={5} max={100} step={5} unit="%" onstart={s.beginLive} oninput={(v) => s.setCanvas("shadowOpacity", v / 100, true)} onend={s.endLive} onback={s.forgetLive} />
  {:else}
    <p class="note">Switch it on to change it.</p>
  {/if}
{/snippet}
{#snippet space()}
  {@render size("Width", "padding", 0, 160, 2)}
  <ColorLine item={spaceColor} />
{/snippet}

{@render effect("edges", "Edges", "M4 20V11a7 7 0 0 1 7-7h9M20 9v11H9", edges)}
{@render effect("border", "Border", "M4 4h16v16H4zM8 8h8v8H8z", border)}
{@render effect("shadow", "Shadow", "M4 4h12v12H4zM8 20h12V8", shadow)}
{@render effect("space", "Space", "M8 8h8v8H8zM4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3", space)}

<style>
  .fx {
    border-radius: 10px;
    background: var(--tile);
  }
  .top {
    display: flex;
    align-items: center;
    padding-right: 9px;
  }
  .name {
    flex: 1;
    min-width: 0;
    height: 42px;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 0 10px 0 6px;
    border: 0;
    border-radius: 10px;
    background: none;
    font: inherit;
    color: var(--text-2);
    text-align: left;
    cursor: default;
  }
  .name:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: -2px;
  }
  i {
    flex: none;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    background: var(--picked);
    color: var(--text-4);
  }
  i.on {
    background: var(--chosen);
    color: var(--text);
  }
  b {
    font-weight: 600;
    color: var(--text);
  }
  .says {
    margin-left: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    color: var(--text-4);
  }
  .inside {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 2px 8px 8px;
  }
</style>
