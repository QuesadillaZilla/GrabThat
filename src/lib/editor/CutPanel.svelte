<script lang="ts">
  // Cut Out's settings: what a drag does and which way, how the next cut or space looks (or the
  // picked one), and a list of the ones on the picture. With a `part`, for a small menu.
  import type { Seam } from "./cutout";
  import type { Ed } from "./ed.svelte";
  import Section from "./panel/Section.svelte";
  import Segments from "./panel/Segments.svelte";
  import SlideBar from "./panel/SlideBar.svelte";
  import { AXES, CUTS, spaces, WAYS } from "./props/choices";
  import type { ColorOf } from "./props/colors";
  import Tiles from "./props/Tiles.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const st = $derived(ed.st);
  const o = $derived(st.cutOpts);
  const cuts = $derived(st.doc.cuts);
  /** The picked one. The settings are its own, or else the next one's. */
  const one = $derived(cuts[o.pick]);
  const adds = $derived(one ? !!one.fill : o.mode === "add");
  const axis = $derived(one?.axis ?? o.axis);
  const kind = $derived(one ? (one.fill === "stretch" ? "stretch" : "band") : o.fill);
  const long = (c: (typeof cuts)[number]) => Math.round(c.fill ? c.gap : c.size);

  const what = (c: (typeof cuts)[number]) => (c.fill ? "Space" : "Cut") + (c.axis === "x" ? ", columns" : "");

  const ways = $derived(WAYS.map((w) => ({ ...w, label: w.id === "add" ? `Add space: drag ${axis === "y" ? "up or down" : "left or right"} to push the picture apart` : "Cut out: drag across the part to remove" })));
  function setWay(id: string) {
    if (one) ed.cutTool.pick(-1);
    o.mode = id as "cut" | "add";
    ed.scene.renderUi(); // the line left on the picture is the other way's
  }
  function setKind(id: string) {
    if (id === kind) return;
    ed.colors.close();
    o.fill = id as "stretch" | "band";
    if (one) ed.cutTool.change(id === "stretch" ? { fill: id, edge: undefined, line: null } : ed.cutTool.look());
  }
  function setSeam(id: string) {
    o.seam = id as Seam;
    if (one) ed.cutTool.change(ed.cutTool.seam(one.size));
  }
  function resize(v: number) {
    if (!one) return;
    const size = Math.round(v);
    if (one.fill) return ed.cutTool.change({ gap: size }, true);
    const was = o.seam;
    o.seam = one.seam;
    const { gap } = ed.cutTool.seam(size);
    o.seam = was;
    ed.cutTool.change({ size, gap }, true);
  }
  const resized = () => (ed.s.endLive(), ed.view.fit());

  const fill: ColorOf = {
    id: "space-fill",
    label: "Fill",
    allowNone: true,
    get value() {
      return !one ? o.color : !one.fill || one.fill === "clear" || one.fill === "stretch" ? null : one.fill;
    },
    set: (c, live) => {
      o.color = c;
      if (one) ed.cutTool.change({ fill: c ?? "clear" }, live);
    },
  };
  const lineW = $derived(one?.line ? (one.lineW ?? 1) / st.px : o.lineW);
  const line: ColorOf = {
    id: "space-line",
    label: "Outline",
    allowNone: true,
    get value() {
      return one ? (one.line ?? null) : o.line;
    },
    set: (c, live) => {
      o.line = c;
      if (one) ed.cutTool.change({ line: c, lineW: lineW * st.px }, live);
    },
  };
  const edge = $derived({
    label: "Edge",
    value: one ? (one.edge ?? "straight") : o.edge,
    options: CUTS,
    pick: (id: string) => {
      o.edge = id as Seam;
      const { edge, depth, long } = ed.cutTool.look();
      if (one) ed.cutTool.change({ edge, depth, long });
    },
  });
</script>

{#snippet way()}
  <div class="compact two"><Segments named big label="What to do" value={adds ? "add" : "cut"} options={ways} onpick={setWay} /></div>
{/snippet}
{#snippet direction()}
  <div class={["compact two", { dim: one }]} inert={!!one} title={one ? "Set when it was made" : "Or right-click the picture"}>
    <Segments named big label="Direction" value={axis} options={AXES} onpick={(id) => { o.axis = id as "x" | "y"; ed.scene.renderUi(); }} />
  </div>
{/snippet}
{#snippet size()}
  {#if one}
    <SlideBar label="Size" value={long(one)} usual={long(one)} min={Math.min(long(one), Math.ceil(4 * st.px))} max={Math.max(long(one), one.fill ? 600 : Math.min(600, ed.cutTool.room(o.pick)))} unit={"\u00a0px"} onstart={ed.s.beginLive} oninput={resize} onend={resized} onback={ed.s.forgetLive} />
  {/if}
{/snippet}
{#snippet looks()}
  {#if adds}
    <div class="compact two"><Segments named label="Fill the space with" value={kind} options={spaces(axis)} onpick={setKind} /></div>
    {@render size()}
    {#if kind === "band"}
      <div class="gap"></div>
      <div class={{ snug: !line.value }}><Tiles {ed} items={[fill, line]} pics={[edge]} /></div>
      {#if line.value}
        <SlideBar label="Outline" value={lineW} usual={2} min={0.5} max={12} step={0.5} unit="pt" onstart={() => one && ed.s.beginLive()} oninput={(v) => { o.lineW = v; if (one) ed.cutTool.change({ lineW: v * st.px }, true); }} onend={() => one && ed.s.endLive()} onback={ed.s.forgetLive} />
      {/if}
    {/if}
  {:else}
    <div class="compact"><Segments named label="Edge" value={one ? one.seam : o.seam} options={CUTS} onpick={setSeam} /></div>
    {@render size()}
  {/if}
{/snippet}
{#snippet list()}
  {#each cuts as c, i (i)}
    <div class={["line", "row", { on: o.pick === i }]} role="presentation" onpointerenter={() => ed.cutTool.point(i)} onpointerleave={() => ed.cutTool.point(-1)} onfocusin={() => ed.cutTool.point(i)} onfocusout={() => ed.cutTool.point(-1)}>
      <button class="open" aria-pressed={o.pick === i} title="Change it" onclick={() => ed.cutTool.pick(i)}>
        <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d={c.fill ? "M1 5H9M5 1V9" : "M1 5H9"} /></svg>{what(c)}<b>{long(c)} px</b>
      </button>
      <button class="del" aria-label="Delete {what(c).toLowerCase()}, {long(c)} px" title={c.fill ? "Delete this space" : "Delete this cut. The part it took out comes back."} onclick={() => ed.cutTool.remove(i)}>
        <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M1 1L9 9M9 1L1 9" /></svg>
      </button>
    </div>
  {/each}
{/snippet}
{#snippet done()}{#if one}<button class="link" onclick={() => ed.cutTool.pick(-1)}>Done</button>{/if}{/snippet}
{#snippet wipe()}<button class="link" title="Delete every cut and space" onclick={() => ed.cutTool.removeAll()}>Delete all</button>{/snippet}

{#if part === "cut"}
  {@render way()}
  <div class="gap"></div>
  {@render direction()}
  <div class="gap"></div>
  {@render looks()}
{:else if part === "cuts"}
  {@render list()}
  <button class="btn" disabled={!cuts.length} onclick={() => ed.cutTool.removeAll()}>Delete all</button>
{:else}
  <Section tool="cut" title="Cut Out">{@render way()}</Section>
  <Section icon="size" title="Direction">{@render direction()}</Section>
  <Section icon="styles" title={adds ? "Space Look" : "Cut Look"} says={one ? "Selected" : adds ? "Next space" : "Next cut"} action={done}>{@render looks()}</Section>
  {#if cuts.length}<Section icon="image" title="On this picture" action={wipe}>{@render list()}</Section>{/if}
{/if}

<style>
  path {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
  }
  .compact :global(.segs.segs) {
    justify-content: space-around;
  }
  .compact :global(.segs.segs button) {
    flex: 0 1 74px;
    height: 48px;
    border-radius: 11px;
  }
  /* The same space left, between and right. The panel is 28px wider than the row. */
  .two :global(.segs.segs.segs) {
    justify-content: center;
    gap: calc((100% + 28px - 148px) / 3);
    padding-inline: 0;
  }
  .snug > :global(.gap:last-child) {
    display: none;
  }
  .line.row.row {
    padding: 0;
  }
  .line.row.row:hover {
    background: var(--tile-hover);
  }
  .line.row.row.on {
    background: var(--chosen);
  }
  .open,
  .del {
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  .open {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 4px 0 9px;
    border-radius: 8px;
  }
  .open b {
    margin-left: auto;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--text);
  }
  .del {
    flex: none;
    width: 24px;
    height: 24px;
    margin-right: 2px;
    padding: 0;
    display: grid;
    place-items: center;
    border-radius: 7px;
    color: var(--text-4);
  }
  .del:hover {
    background: var(--tile-hover);
    color: var(--text);
  }
  .open:focus-visible,
  .del:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: -1px;
  }
</style>
