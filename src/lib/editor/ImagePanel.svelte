<script lang="ts">
  // The side panel's Image tab: pasting in an image, effect presets, the output size and the
  // canvas around the picture.
  import { rangeFill } from "$lib/range";
  import { keys } from "../platform";
  import { emptyDoc } from "./doc";
  import { EFFECT_PRESETS, POINT_FIELDS, SIDES, tornOutline, type EffectPreset } from "./effects";
  import ColorTile from "./panel/ColorTile.svelte";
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

  /** A slider for a canvas size in points (stored in image pixels). */
  const live = (key: "padding" | "radius" | "border") => (e: Event & { currentTarget: HTMLInputElement }) => s.setCanvas(key, +e.currentTarget.value * px, true);
  /** A slider for a canvas setting stored as shown. */
  const liveAsIs = (key: "shadowBlur" | "shadowOffset" | "shadowOpacity" | "tornSize") => (e: Event & { currentTarget: HTMLInputElement }) => s.setCanvas(key, +e.currentTarget.value, true);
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

<section>
  <h2>Add an image</h2>
  <div class="checks"><button class="btn" onclick={ed.areaTool.paste}>Paste from clipboard  <kbd>{keys("⌘V")}</kbd></button></div>
</section>
<section>
  <h2>Effects</h2>
  <div class="quick">
    {#each EFFECT_PRESETS as p (p.id)}
      <button class={["q", "fx", { on: activeEffect === p.id }]} title={p.name} aria-label="{p.name} effect" aria-pressed={activeEffect === p.id} onclick={() => s.applyEffect(p)}>
        {@render effectSvg(p, effectGeom(p))}
        <span>{p.name}</span>
      </button>
    {/each}
  </div>
</section>
<section>
  <h2>Image size</h2>
  <label class="prop">
    <span class="lbl">Scale</span>
    <input
      type="range"
      min="0.1"
      max="2"
      step="0.05"
      value={c.scale}
      {@attach rangeFill(c.scale)}
      onpointerdown={s.beginLive}
      oninput={(e) => s.setScaleLive(+e.currentTarget.value)}
      onchange={s.endLive}
    />
    <span class="num">{Math.round(c.scale * 100)}%</span>
  </label>
  <div class="prop"><span class="lbl">Output</span><span class="num wide">{st.outW} × {st.outH} px</span></div>
  <div class="prop">
    <span class="lbl">Presets</span>
    <div class="btns">
      <button class="btn" onclick={() => s.setCanvas("scale", 1)}>100%</button>
      <button class="btn" onclick={() => s.setCanvas("scale", 0.5)}>50%</button>
      <button class="btn" onclick={() => s.setCanvas("scale", Math.min(1, 1280 / st.outer.w))}>1280 wide</button>
    </div>
  </div>
</section>
<section>
  <h2>Canvas</h2>
  <label class="prop">
    <span class="lbl">Padding</span>
    <input type="range" min="0" max="160" step="2" value={c.padding / px} {@attach rangeFill(c.padding / px)} onpointerdown={s.beginLive} oninput={live("padding")} onchange={s.endLive} />
    <span class="num">{Math.round(c.padding / px)}pt</span>
  </label>
  <div class="prop">
    <span class="lbl">Background</span>
    <ColorTile compact label="Background" value={c.padding > 0 ? c.background : c.beyond} allowNone onpick={(color) => s.setCanvas(c.padding > 0 ? "background" : "beyond", color)} />
  </div>
  <label class="prop">
    <span class="lbl">Corner radius</span>
    <input type="range" min="0" max="48" step="1" value={c.radius / px} {@attach rangeFill(c.radius / px)} onpointerdown={s.beginLive} oninput={live("radius")} onchange={s.endLive} />
    <span class="num">{Math.round(c.radius / px)}pt</span>
  </label>
  <label class="prop">
    <span class="lbl">Border</span>
    <input type="range" min="0" max="24" step="0.5" value={c.border / px} {@attach rangeFill(c.border / px)} onpointerdown={s.beginLive} oninput={live("border")} onchange={s.endLive} />
    <span class="num">{Math.round((c.border / px) * 10) / 10}pt</span>
  </label>
  {#if c.border > 0}
    <div class="prop">
      <span class="lbl">Border color</span>
      <ColorTile compact label="Border color" value={c.borderColor} onpick={(color) => color && s.setCanvas("borderColor", color)} />
    </div>
  {/if}
  <div class="prop">
    <span class="lbl">Drop shadow</span>
    <button role="switch" aria-checked={c.shadow} aria-label="Drop shadow" class={["switch", { on: c.shadow }]} onclick={() => s.toggleShadow()}><span></span></button>
  </div>
  {#if c.shadow}
    <label class="prop">
      <span class="lbl">Shadow size</span>
      <input type="range" min="2" max="60" step="1" value={c.shadowBlur} {@attach rangeFill(c.shadowBlur)} onpointerdown={s.beginLive} oninput={liveAsIs("shadowBlur")} onchange={s.endLive} />
      <span class="num">{c.shadowBlur}pt</span>
    </label>
    <label class="prop">
      <span class="lbl">Shadow drop</span>
      <input type="range" min="0" max="30" step="1" value={c.shadowOffset} {@attach rangeFill(c.shadowOffset)} onpointerdown={s.beginLive} oninput={liveAsIs("shadowOffset")} onchange={s.endLive} />
      <span class="num">{c.shadowOffset}pt</span>
    </label>
    <label class="prop">
      <span class="lbl">Darkness</span>
      <input type="range" min="0.05" max="1" step="0.05" value={c.shadowOpacity} {@attach rangeFill(c.shadowOpacity)} onpointerdown={s.beginLive} oninput={liveAsIs("shadowOpacity")} onchange={s.endLive} />
      <span class="num">{Math.round(c.shadowOpacity * 100)}%</span>
    </label>
  {/if}
  <div class="prop">
    <span class="lbl">Torn edges</span>
    <div class="btns sides" role="group" aria-label="Torn edges">
      {#each SIDES as side (side.id)}
        <button class={["btn", { on: c.tornSides.includes(side.id) }]} aria-pressed={c.tornSides.includes(side.id)} onclick={() => s.toggleSide(side.id)}>{side.label}</button>
      {/each}
    </div>
  </div>
  {#if c.tornSides}
    <label class="prop">
      <span class="lbl">Roughness</span>
      <input type="range" min="2" max="20" step="1" value={c.tornSize} {@attach rangeFill(c.tornSize)} onpointerdown={s.beginLive} oninput={liveAsIs("tornSize")} onchange={s.endLive} />
      <span class="num">{c.tornSize}pt</span>
    </label>
    {#if c.radius > 0}<p class="note">Rounded corners are off while edges are torn.</p>{/if}
  {/if}
  <button class="btn wide" onclick={() => s.resetCanvas()}>Reset canvas</button>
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
  .sides {
    flex-wrap: wrap;
  }
  .sides .btn.on {
    background: var(--soft);
    color: var(--text);
  }
  .switch {
    margin-left: auto;
    width: 38px;
    height: 22px;
    border-radius: 11px;
    background: light-dark(rgba(0, 0, 0, 0.112), rgba(255, 255, 255, 0.16));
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
  .switch.on {
    background: #30d158;
  }
  .switch.on span {
    left: 18px;
  }
  @media (prefers-reduced-motion: reduce) {
    .switch span {
      transition: none;
    }
  }
</style>
