<script lang="ts">
  // The side panel's Image settings: one-click looks, the effects they're made of (each a row that
  // opens to its settings, one at a time), and the output size.
  import type { Snippet } from "svelte";
  import { emptyDoc } from "./doc";
  import { EFFECT_PRESETS, POINT_FIELDS, SIDES, tornOutline, type EffectPreset } from "./effects";
  import ColorTile from "./panel/ColorTile.svelte";
  import NumRow from "./panel/NumRow.svelte";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
  const c = $derived(ed.st.doc.canvas);
  const px = $derived(ed.st.px);
  const s = $derived(ed.s);

  /** Which preset the current canvas matches, if any. */
  const activeEffect = $derived(
    EFFECT_PRESETS.find((p) => {
      const want = { ...emptyDoc().canvas, ...p.canvas } as Record<string, unknown>;
      for (const k of POINT_FIELDS) want[k] = (want[k] as number) * px;
      const have = c as Record<string, unknown>;
      return Object.keys(want).every((k) => k === "scale" || k === "beyond" || have[k] === want[k]);
    })?.id ?? null,
  );

  /** Layout of a preset's little preview (a 60×40 sketch of the effect). */
  function effectGeom(p: EffectPreset) {
    const c = { ...emptyDoc().canvas, ...p.canvas };
    const k = 0.28;
    const pad = Math.min(c.padding * k, 9);
    const f = { x: 4 + pad, y: 4 + pad, w: 52 - pad * 2, h: 32 - pad * 2 };
    const torn = tornOutline(f, c.tornSides, Math.max(1.6, c.tornSize * k * 0.9), 7);
    const r = torn ? 0 : Math.min(c.radius * k, 6);
    return { c, k, f, torn, r };
  }

  type Row = "edges" | "border" | "shadow" | "space";
  /** The effect whose settings show. */
  let open = $state<Row | null>(null);
  /** What each effect had when it was switched off (sizes in points), for switching it back on. */
  const last = { radius: 10, tornSides: "b", torn: false, border: 2, padding: 28 };

  const on = $derived<Record<Row, boolean>>({ edges: !!c.tornSides || c.radius > 0, border: c.border > 0, shadow: c.shadow, space: c.padding > 0 });
  const pt = (v: number) => `${Math.round((v / px) * 10) / 10} pt`;
  /** What a row says about itself while it's closed. */
  const says = $derived<Record<Row, string>>({
    edges: c.tornSides ? "Torn" : "Rounded",
    border: pt(c.border),
    shadow: `${c.shadowBlur} pt`,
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

  const SIZES = $derived([
    { label: "100%", scale: 1 },
    { label: "50%", scale: 0.5 },
    { label: "1280 wide", scale: Math.min(1, 1280 / st.outer.w) },
  ]);
  const sizeNow = $derived(SIZES.find((z) => z.scale === c.scale));
</script>

{#snippet effectSvg(p: EffectPreset, { c, k, f, torn, r }: ReturnType<typeof effectGeom>)}
  <svg viewBox="0 0 60 40" aria-hidden="true">
    <defs>
      <filter id="fx-{p.id}" x="-30%" y="-30%" width="160%" height="170%">
        <feDropShadow dx="0" dy={c.shadowOffset * k * 0.5} stdDeviation={c.shadowBlur * k * 0.18} flood-color="#000" flood-opacity={c.shadowOpacity + 0.15} />
      </filter>
    </defs>
    {#if c.padding > 0 && c.background}<rect x="4" y="4" width="52" height="32" rx="2" fill={c.background} />{/if}
    {#if torn}
      <polygon points={torn.map((q) => `${q.x},${q.y}`).join(" ")} fill="#d9dde6" stroke={c.border ? c.borderColor : "none"} stroke-width={c.border * k} filter={c.shadow ? `url(#fx-${p.id})` : undefined} />
    {:else}
      <rect x={f.x} y={f.y} width={f.w} height={f.h} rx={r} fill="#d9dde6" stroke={c.border ? "#8e8e93" : "none"} stroke-width={c.border ? 1.6 : 0} filter={c.shadow ? `url(#fx-${p.id})` : undefined} />
    {/if}
    <rect x={f.x + 4} y={f.y + 4} width={Math.max(4, f.w * 0.45)} height="2.4" rx="1.2" fill="#9aa3b5" />
    <rect x={f.x + 4} y={f.y + 9} width={Math.max(4, f.w * 0.3)} height="2.4" rx="1.2" fill="#b6bdcb" />
  </svg>
{/snippet}

<!-- A size in points, stored in image pixels unless it's `asIs`. -->
{#snippet size(label: string, key: "padding" | "radius" | "border" | "shadowBlur" | "shadowOffset" | "tornSize", min: number, max: number, step: number, asIs = false)}
  <NumRow {label} value={c[key] / (asIs ? 1 : px)} {min} {max} {step} unit="pt" onstart={s.beginLive} oninput={(v) => s.setCanvas(key, v * (asIs ? 1 : px), true)} onend={s.endLive} />
{/snippet}

{#snippet effect(row: Row, label: string, d: string, body: Snippet)}
  <div class={["fxrow", { open: open === row }]}>
    <div class="top">
      <button class="name" aria-expanded={open === row} onclick={() => (open = open === row ? null : row)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
        <span>{label}</span>
        {#if on[row] && open !== row}<span class="says">{says[row]}</span>{/if}
        <svg class="caret" width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M2.5 1L5.5 4L2.5 7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>
      <button role="switch" aria-checked={on[row]} aria-label={label} class={["switch", { on: on[row] }]} onclick={() => flip(row)}><span></span></button>
    </div>
    {#if open === row}<div class="body">{@render body()}</div>{/if}
  </div>
{/snippet}

<section>
  <h2>Quick Effects</h2>
  <div class="quick">
    {#each EFFECT_PRESETS as p (p.id)}
      <button class={["q", "fx", { on: activeEffect === p.id }]} title={p.name} aria-label="{p.name} effect" aria-pressed={activeEffect === p.id} onclick={() => s.applyEffect(p)}>
        {@render effectSvg(p, effectGeom(p))}
        <span>{p.name}</span>
      </button>
    {/each}
  </div>
</section>

{#snippet edges()}
  <div class="bars">
    <div class="seg" role="group" aria-label="Kind of edge">
      <button class={{ on: on.edges && !c.tornSides }} aria-pressed={on.edges && !c.tornSides} onclick={rounded}>Rounded</button>
      <button class={{ on: !!c.tornSides }} aria-pressed={!!c.tornSides} onclick={torn}>Torn</button>
    </div>
  </div>
  {#if c.tornSides}
    <div class="bars sides" role="group" aria-label="Torn sides">
      {#each SIDES as side (side.id)}
        <button class={["btn", { on: c.tornSides.includes(side.id) }]} aria-pressed={c.tornSides.includes(side.id)} onclick={() => s.toggleSide(side.id)}>{side.label}</button>
      {/each}
    </div>
    {@render size("Roughness", "tornSize", 2, 20, 1, true)}
  {:else}
    {@render size("Radius", "radius", 0, 48, 1)}
  {/if}
{/snippet}
{#snippet border()}
  {@render size("Width", "border", 0, 24, 0.5)}
  <div class="prop">
    <span class="lbl">Color</span>
    <ColorTile compact label="Border color" value={c.borderColor} onpick={(color) => color && s.setCanvas("borderColor", color)} />
  </div>
{/snippet}
{#snippet shadow()}
  {#if c.shadow}
    {@render size("Softness", "shadowBlur", 2, 60, 1, true)}
    {@render size("Drop", "shadowOffset", 0, 30, 1, true)}
    <NumRow label="Darkness" value={c.shadowOpacity * 100} min={5} max={100} step={5} unit="%" onstart={s.beginLive} oninput={(v) => s.setCanvas("shadowOpacity", v / 100, true)} onend={s.endLive} />
  {:else}
    <p class="note">Switch it on to change it.</p>
  {/if}
{/snippet}
{#snippet space()}
  {@render size("Width", "padding", 0, 160, 2)}
  <div class="prop">
    <span class="lbl">Color</span>
    <ColorTile compact label="Background color" value={c.padding > 0 ? c.background : c.beyond} allowNone onpick={(color) => s.setCanvas(c.padding > 0 ? "background" : "beyond", color)} />
  </div>
{/snippet}

<section>
  <h2>Effects</h2>
  {@render effect("edges", "Edges", "M4 20V11a7 7 0 0 1 7-7h9M20 9v11H9", edges)}
  {@render effect("border", "Border", "M4 4h16v16H4zM8 8h8v8H8z", border)}
  {@render effect("shadow", "Shadow", "M4 4h12v12H4zM8 20h12V8", shadow)}
  {@render effect("space", "Background", "M8 8h8v8H8zM4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3", space)}
</section>

<section>
  <div class="head">
    <h2>Size</h2>
    <span class="says">{st.outW} × {st.outH} px</span>
  </div>
  <NumRow label="Scale" value={c.scale * 100} min={10} max={200} step={5} unit="%" onstart={s.beginLive} oninput={(v) => s.setScaleLive(v / 100)} onend={s.endLive} />
  <div class="bars">
    <div class="seg" role="group" aria-label="Common sizes">
      {#each SIZES as z (z.label)}
        <button class={{ on: z === sizeNow }} aria-pressed={z === sizeNow} onclick={() => s.setCanvas("scale", z.scale)}>{z.label}</button>
      {/each}
    </div>
  </div>
</section>

<style>
  .quick {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
    padding: 4px 10px 8px;
  }
  .q {
    min-width: 0;
    border-radius: 9px;
    background: light-dark(rgba(255, 255, 255, 0.7), rgba(255, 255, 255, 0.08));
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
  }
  .q :global(svg) {
    width: 100%;
    max-width: 60px;
    height: auto;
  }
  .q:hover {
    border-color: rgba(30, 140, 255, 0.8);
    background: light-dark(rgba(255, 255, 255, 0.95), rgba(255, 255, 255, 0.14));
  }
  .q.fx {
    height: auto;
    padding: 6px 2px 5px;
    flex-direction: column;
    gap: 3px;
  }
  .q.fx span {
    font-size: 10px;
    color: var(--text-3);
    white-space: nowrap;
  }
  .q.fx.on {
    border-color: var(--azure);
    background: rgba(30, 140, 255, 0.16);
  }
  .head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding-right: 12px;
  }
  .says {
    color: var(--text-5);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  /* One effect: its name (opens its settings) and a switch. */
  .fxrow + .fxrow {
    border-top: 1px solid light-dark(rgba(0, 0, 0, 0.06), rgba(255, 255, 255, 0.07));
  }
  .top {
    display: flex;
    align-items: center;
    padding-right: 12px;
  }
  .name {
    flex: 1;
    min-width: 0;
    height: 40px;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 0 10px 0 12px;
    border: 0;
    border-radius: 8px;
    background: none;
    font: inherit;
    color: var(--text-2);
    text-align: left;
    cursor: default;
  }
  .name:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: -3px;
  }
  .name > svg {
    flex-shrink: 0;
    color: var(--text-4);
  }
  .name .says {
    margin-left: auto;
  }
  .name .caret:not(.says + .caret) {
    margin-left: auto;
  }
  .caret {
    transition: transform 0.15s;
  }
  .open .caret {
    transform: rotate(90deg);
  }
  .body {
    padding-bottom: 8px;
  }
  .body .lbl {
    width: 70px;
  }
  .sides .btn {
    flex: 1;
    padding: 0;
  }
  .sides .btn.on {
    background: var(--soft);
    color: var(--text);
  }
  /* Two classes: the side panel's button reset would clear the track otherwise. */
  .top .switch {
    width: 38px;
    height: 22px;
    border-radius: 11px;
    background: light-dark(rgba(0, 0, 0, 0.16), rgba(255, 255, 255, 0.2));
    position: relative;
    flex-shrink: 0;
  }
  .switch span {
    position: absolute;
    left: 2px;
    top: 2px;
    width: 18px;
    height: 18px;
    border-radius: 9px;
    background: #fff;
    transition: left 0.15s;
  }
  .top .switch.on {
    background: var(--azure);
  }
  .switch.on span {
    left: 18px;
  }
  @media (prefers-reduced-motion: reduce) {
    .switch span,
    .caret {
      transition: none;
    }
  }
</style>
