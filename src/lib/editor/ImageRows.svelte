<script lang="ts">
  // The effects on the whole picture, each a row that opens to its settings, one at a time, and
  // turning and flipping it.
  import type { Snippet } from "svelte";
  import { SIDES } from "./effects";
  import Caret from "./panel/Caret.svelte";
  import SlideBar from "./panel/SlideBar.svelte";
  import Switch from "./panel/Switch.svelte";
  import ColorLine from "./props/ColorLine.svelte";
  import type { ColorOf } from "./props/colors";
  import type { TurnOp } from "./turn";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const c = $derived(ed.st.doc.canvas);
  const px = $derived(ed.st.px);
  const s = $derived(ed.s);

  type Row = "edges" | "border" | "shadow" | "space";
  /** The effect whose settings show. */
  let open = $state<Row | null>(null);
  /** What each effect had when it was switched off (sizes in points), for switching it back on. */
  const last = { radius: 10, tornSides: "b", torn: false, border: 2, padding: 28 };

  const on = $derived<Record<Row, boolean>>({ edges: !!c.tornSides || c.radius > 0, border: c.border > 0, shadow: c.shadow, space: c.padding > 0 });
  const pt = (v: number) => `${Math.round((v / px) * 10) / 10} pt`;
  /** What a row says about itself. */
  const says = $derived<Record<Row, string>>({
    edges: c.tornSides ? `Torn, ${c.tornSize} pt` : `Rounded, ${pt(c.radius)}`,
    border: pt(c.border),
    shadow: `Softness ${c.shadowBlur} pt`,
    space: pt(c.padding),
  });

  function rounded() {
    if (c.tornSides) last.tornSides = c.tornSides;
    last.torn = false;
    s.commit((d) => {
      d.canvas.tornSides = "";
      d.canvas.radius ||= last.radius * px;
    }, "fit");
  }
  function torn() {
    if (c.radius) last.radius = c.radius / px;
    last.torn = true;
    s.commit((d) => {
      d.canvas.radius = 0;
      d.canvas.tornSides ||= last.tornSides;
      // Torn edges look best with a little room around them.
      d.canvas.padding = Math.max(d.canvas.padding, 16 * px);
    }, "fit");
  }

  /** A row's switch. Switching an effect on opens its settings. */
  function flip(row: Row) {
    const off = on[row];
    if (row === "shadow") s.toggleShadow();
    else if (row === "edges") {
      if (!off) (last.torn ? torn : rounded)();
      else {
        last.torn = !!c.tornSides;
        if (c.tornSides) last.tornSides = c.tornSides;
        if (c.radius) last.radius = c.radius / px;
        s.commit((d) => Object.assign(d.canvas, { radius: 0, tornSides: "" }), "fit");
      }
    } else {
      const key = row === "border" ? "border" : "padding";
      if (off) last[key] = c[key] / px;
      s.setCanvas(key, off ? 0 : last[key] * px);
    }
    if (!off) open = row;
    else if (open === row) open = null;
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

  const TURNS: [TurnOp, string, string][] = [
    ["left", "Turn left", "M4 9h9a6 6 0 0 1 0 12H9M4 9l4-4M4 9l4 4"],
    ["right", "Turn right", "M20 9h-9a6 6 0 0 0 0 12h4M20 9l-4-4M20 9l-4 4"],
    ["side", "Flip sideways", "M12 3v18M9 7v10H3zM15 7v10h6z"],
    ["down", "Flip upside down", "M3 12h18M7 9h10V3zM7 15h10v6z"],
  ];
</script>

<!-- A size in points, stored in image pixels unless it's `asIs`. -->
{#snippet size(label: string, key: "padding" | "radius" | "border" | "shadowBlur" | "shadowOffset" | "tornSize", min: number, max: number, step: number, asIs = false)}
  <SlideBar {label} value={c[key] / (asIs ? 1 : px)} {min} {max} {step} unit="pt" onstart={s.beginLive} oninput={(v) => s.setCanvas(key, v * (asIs ? 1 : px), true)} onend={s.endLive} />
{/snippet}

{#snippet effect(row: Row, label: string, d: string, body: Snippet)}
  <div class="fx">
    <div class="top">
      <button class="name" aria-expanded={open === row} onclick={() => (open = open === row ? null : row)}>
        <i class={{ on: on[row] }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg></i>
        <b>{label}</b>
        <span class="says">{on[row] ? says[row] : "Off"}</span>
        <Caret to={open === row ? "down" : "right"} />
      </button>
      <Switch {label} on={on[row]} onflip={() => flip(row)} />
    </div>
    {#if open === row}<div class="inside">{@render body()}</div>{/if}
  </div>
{/snippet}

{#snippet edges()}
  <div class="segs words" role="group" aria-label="Kind of edge">
    <button class={{ on: on.edges && !c.tornSides }} aria-pressed={on.edges && !c.tornSides} onclick={rounded}>Rounded</button>
    <button class={{ on: !!c.tornSides }} aria-pressed={!!c.tornSides} onclick={torn}>Torn</button>
  </div>
  {#if c.tornSides}
    <div class="segs words" role="group" aria-label="Torn sides">
      {#each SIDES as side (side.id)}
        <button class={{ on: c.tornSides.includes(side.id) }} aria-pressed={c.tornSides.includes(side.id)} onclick={() => s.toggleSide(side.id)}>{side.label}</button>
      {/each}
    </div>
    {@render size("Roughness", "tornSize", 2, 20, 1, true)}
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
    <SlideBar label="Darkness" value={c.shadowOpacity * 100} min={5} max={100} step={5} unit="%" onstart={s.beginLive} oninput={(v) => s.setCanvas("shadowOpacity", v / 100, true)} onend={s.endLive} />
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
<div class="turns">
  {#each TURNS as [op, name, d] (op)}
    <button class="btn" title={name} aria-label={name} onclick={() => s.turn(op)}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
    </button>
  {/each}
</div>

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
  .turns {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
  }
  .turns .btn {
    display: grid;
    place-items: center;
  }
</style>
