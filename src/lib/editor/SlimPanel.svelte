<script lang="ts">
  // The side panel when it's closed up: a narrow strip with a tile for each part of the full menu.
  // A tile shows what's chosen now, and opens that part beside the strip, one at a time.
  import type { Component } from "svelte";
  import { noColors } from "./adjust";
  import CropPanel from "./CropPanel.svelte";
  import CutPanel from "./CutPanel.svelte";
  import EffectPicture from "./EffectPicture.svelte";
  import ImageFilters from "./ImageFilters.svelte";
  import ImageColors, { changedColors } from "./ImageColors.svelte";
  import ImageEffects, { effectOf, NO_EFFECT } from "./ImageEffects.svelte";
  import ImageRows from "./ImageRows.svelte";
  import ImageTurns from "./ImageTurns.svelte";
  import ImageSize from "./ImageSize.svelte";
  import LineUp from "./LineUp.svelte";
  import HeadIcon, { type HeadIconName } from "./panel/HeadIcon.svelte";
  import { cutSvg, dashSvg, headSvg, labelSvg, shadowSvg, softShape, softSvg, type Choice } from "./panel/icons";
  import Popout from "./panel/Popout.svelte";
  import Swatch from "./panel/Swatch.svelte";
  import { faint, quickSvg } from "./preview";
  import { AREA_FILLS, AREA_SHAPES, BLURS, HL_SHAPES, MARKS, SPOTS, WHERE } from "./props/choices";
  import { shadowNow } from "./props/shadows";
  import { colorPics, GAPS, MATHS } from "./props/stackPics";
  import StampFace from "./props/StampFace.svelte";
  import QuickStyles from "./QuickStyles.svelte";
  import SaveStyle from "./SaveStyle.svelte";
  import Shared from "./Shared.svelte";
  import { STAMP_COLOR, takesColor } from "./stamps";
  import { QUICK, type StyledTool, type Styles } from "./styles";
  import { PROPS } from "./ToolPanel.svelte";
  import { toolLabel } from "./tools";
  import WordsPanel from "./WordsPanel.svelte";
  import type { Ed } from "./ed.svelte";
  import { hasLabel, type Dash, type Head, type Tool } from "./doc";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
  const t = $derived(st.panelTool);
  const v = $derived(st.vals);

  /** What a tile shows. */
  type Face = { svg: string } | { icon: HeadIconName } | { text: string } | { colors: string[] } | { style: StyledTool } | { effect: true } | { stamp: string };
  type Item = {
    /** The part of the settings it opens (see PROPS). */
    id: string;
    name: string;
    /** Over what it opens, if that says more than the name. */
    title?: string;
    face: Face;
    /** What it opens, unless it's a part of the tool's settings. */
    body?: Component<{ ed: Ed; part?: string }>;
    /** Or what it does at once. */
    act?: () => unknown;
    on?: boolean;
    off?: boolean;
  };

  const pic = (all: Choice[], id: unknown) => ({ svg: (all.find((c) => c.id === id) ?? all[0]).svg });
  const x = (n: unknown) => Math.round((n as number) * 10) / 10;
  const color = (...keys: string[]): Face => ({ colors: keys });

  /** A tool's tiles, without its Quick Styles. */
  function tiles(t: StyledTool): Item[] {
    const line: Item = { id: "line", name: "Line", face: { svg: dashSvg(v.dash as Dash) } };
    const one = (title: string): Item => ({ id: "colors", name: "Color", title, face: color("color") });
    switch (t) {
      case "arrow":
      case "line": {
        const head = v.end !== "none" ? headSvg(v.end as Head, "end") : v.start !== "none" ? headSvg(v.start as Head, "start") : null;
        return [{ ...one("Color and shadow"), face: hasLabel(v) && v.fill ? color("color", "fill") : color("color") }, { ...line, title: "Line and ends", face: head && v.dash === "solid" ? { svg: head } : line.face }, { id: "label", name: "Label", face: { svg: labelSvg((v.label as string | undefined) ?? "none") } }];
      }
      case "stack": {
        const { gapSays, mathNow, palette, sum } = ed.stack;
        return [
          { id: "gap", name: "Gap", face: pic(GAPS, gapSays) },
          { id: "math", name: "Math", face: pic(MATHS, mathNow) },
          { id: "color", name: "Colors", face: pic(colorPics(String(st.styles.stack.color)), palette ? palette.id : "one") },
          { id: "sizes", name: "Sizes", title: "Sizes and the gap", face: { text: sum?.value ?? "A B" } },
          { id: "arrows", name: "Arrows", face: { svg: headSvg("arrow", "end") } },
        ];
      }
      case "pen":
        return [one("Color and shadow"), line];
      case "text":
        return [{ id: "colors", name: "Colors", face: color("color", "outline") }, { id: "font", name: "Font", face: { text: "Aa" } }];
      case "callout":
        return [
          { id: "colors", name: "Colors", face: color("fill", "color", "textColor") },
          { id: "shape", name: "Shape", title: "Shape and tail", face: { svg: softSvg(v.shape as string, v.tail as string) } },
          { id: "font", name: "Font", face: { text: "Aa" } },
        ];
      case "shape":
        return [{ id: "colors", name: "Colors", face: color("fill", "color") }, { id: "shape", name: "Shape", face: { svg: softShape(v.shape as string) } }];
      case "step":
        return [{ id: "colors", name: "Colors", face: color("color", "textColor") }, { id: "number", name: "Number", title: "Shape and number", face: { text: String(v.seq)[0] } }];
      case "highlighter":
        return [{ ...one("Color") }, { id: "draw", name: "Draw", title: "Draw with", face: v.draw === "shape" ? pic(HL_SHAPES, v.shape) : pic(MARKS, v.draw) }];
      case "magnify":
        return [one("Color and shadow"), { id: "zoom", name: "Zoom", title: "Shape and zoom", face: { text: `${x(v.zoom)}×` } }];
      case "spotlight":
        return [{ ...one("Surround"), face: color("dim") }, { id: "shape", name: "Shape", title: "Shape and darkness", face: pic(SPOTS, v.shape) }];
      case "blur": {
        const kind = BLURS.find((b) => b.id === v.mode) ?? BLURS[0];
        return [{ id: "kind", name: kind.name ?? kind.label, title: "Blur", face: { svg: kind.svg } }, { id: "area", name: "Area", title: "Where to blur", face: pic(HL_SHAPES, v.shape) }];
      }
      case "stamp": {
        const paint = takesColor(v.value);
        return [
          { id: "stamp", name: "Stamp", face: { stamp: v.value as string } },
          paint ? one("Color and shadow") : { id: "colors", name: "Shadow", face: { svg: shadowSvg(dir) } },
          { id: "size", name: "Size", title: "Size and opacity", face: { text: String(Math.round(v.size as number)) } },
        ];
      }
      case "fill":
        return [one("Color"), { id: "where", name: "Matching", title: "Matching colors", face: pic(WHERE, v.where) }];
      case "area": {
        const shadow: Item = { id: "shadow", name: "Shadow", face: { svg: shadowSvg(dir) } };
        if (st.selected) return [{ id: "shape", name: st.selected.type === "picture" ? "Picture" : "Piece", face: { icon: "image" } }, shadow];
        const { shape, fill } = st.styles.area;
        return [{ id: "shape", name: "Shape", title: "Select with", face: pic(AREA_SHAPES, shape) }, { id: "hole", name: "Hole", face: pic(AREA_FILLS, fill) }, shadow];
      }
    }
  }
  const dir = $derived.by(() => {
    const s = shadowNow(ed);
    return !s.now || s.mixed("dir") ? 0 : s.now.dir;
  });

  const items = $derived.by<Item[]>(() => {
    if (st.panelTab === "image")
      return [
        { id: "effects", name: "Effects", face: { effect: true }, body: ImageEffects },
        { id: "image", name: "Frame", face: { icon: "shared" }, body: ImageRows },
        { id: "turn", name: "Rotate", title: "Rotate and Flip", face: { icon: "turn" }, body: ImageTurns },
        { id: "filters", name: "Filters", face: { icon: "filters" }, body: ImageFilters },
        { id: "adjust", name: "Colors", face: { icon: "colors" }, body: ImageColors },
        { id: "size", name: "Size", face: { text: String(st.outW) }, body: ImageSize },
      ];
    const lineup: Item[] = st.many ? [{ id: "lineup", name: "Line up", title: `Line up ${st.picked.length} items`, face: { icon: "lineup" }, body: LineUp }] : [];
    if (t) return [...lineup, ...(QUICK[t].length ? [{ id: "styles", name: "Looks", face: { style: t } } satisfies Item] : []), ...tiles(t)];
    if (st.many) return [...lineup, { id: "shared", name: "Shared", title: "What they share", face: st.shared("color").length ? color("color") : { icon: "shared" }, body: Shared }];
    if (st.tool === "crop") {
      const size: Item = { id: "size", name: "Size", face: { icon: "size" }, body: CropPanel };
      return st.doc.crop
        ? [{ id: "crop", name: "Crop", face: { icon: "done" }, act: () => ed.pickTool("select") }, { id: "cancel", name: "Cancel", face: { icon: "cancel" }, act: ed.cancelCrop }, size]
        : [size];
    }
    if (st.tool === "cut") {
      const { axis } = st.cutOpts;
      return [
        { id: "cut", name: axis === "y" ? "Rows" : "Columns", title: "Cut Out", face: { svg: cutSvg(axis) }, body: CutPanel },
        { id: "cuts", name: "Cuts", face: { text: String(st.doc.cuts.length) }, body: CutPanel },
      ];
    }
    if (st.tool === "words")
      return [
        { id: "words", name: "Words", title: "Selected words", face: { text: "Abc" }, body: WordsPanel },
        { id: "copy", name: "Copy", face: { icon: "copy" }, act: ed.words.copy, off: !ed.words.selected },
        { id: "copyall", name: "Copy all", face: { icon: "copyall" }, act: ed.words.copyAll, off: !ed.words.any },
        { id: "done", name: "Done", face: { icon: "done" }, act: ed.words.toggle },
      ];
    return [{ id: "snap", name: "Snapping", face: { icon: "snap" }, act: () => (st.snap = !st.snap), on: st.snap }];
  });

  /** What it's for: the icon and name at the top. */
  const head = $derived<{ icon?: HeadIconName; tool?: Tool; name: string }>(
    st.panelTab === "image"
      ? { icon: "image", name: "Image" }
      : st.many && !t
        ? { icon: "shared", name: `${st.picked.length} items` }
        : st.tool === "words" && !t
          ? { icon: "words", name: "Grab Text" }
          : { tool: t ?? st.tool, name: toolLabel(t ?? st.tool) },
  );

  // ---- What's open -------------------------------------------------------------------------------

  let open = $state<string | null>(null);
  let btns = $state<Record<string, HTMLButtonElement | null>>({});
  const now = $derived(items.find((i) => i.id === open && !i.act) ?? null);
  const Body = $derived(now?.body ?? (t && PROPS[t]));
  const at = $derived(open ? btns[open] : null);
  /** It closes when the settings become another tool's. */
  const whose = $derived(`${st.panelTab} ${t ?? st.tool} ${st.many}`);
  $effect(() => {
    void whose;
    return () => (open = null);
  });
  const press = (i: Item) => (i.act ? i.act() : (open = open === i.id ? null : i.id));
  const look = (t: StyledTool) => st.lookOf(t) as unknown as Styles[StyledTool];
</script>

{#snippet face(f: Face)}
  {#if "svg" in f}{@html f.svg}
  {:else if "icon" in f}<HeadIcon name={f.icon} size={20} />
  {:else if "text" in f}<b class={{ long: f.text.length > 3 }}>{f.text}</b>
  {:else if "stamp" in f}<StampFace value={f.stamp} color={(v.color as string) ?? STAMP_COLOR} />
  {:else if "effect" in f}<EffectPicture canvas={(effectOf(ed) ?? NO_EFFECT).canvas} />
  {:else if "style" in f}<span class={["q", faint(f.style, look(f.style))]}>{@html quickSvg(f.style, look(f.style))}</span>
  {:else}
    <span class="stack">
      {#each f.colors as key (key)}<Swatch look={f.colors.length > 1 ? "half" : "small"} value={(v[key] as string | null) ?? null} auto={key === "textColor" && t === "step"} mixed={st.mixed(key) ? (st.shared(key) as (string | null)[]) : undefined} open={false} />{/each}
    </span>
  {/if}
{/snippet}

<div class="strip">
  <button class="full" title="Show the full menu" aria-label="Show the full menu" onclick={() => ed.view.showPanel(true)}>
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 5l-7 7 7 7M11 5l-7 7 7 7" /></svg>
  </button>
  <div class="whose"><HeadIcon name={head.icon} tool={head.tool} size={20} /><b>{head.name}</b></div>
  <hr />
  {#each items as i (i.id)}
    <div class="item">
      <button
        bind:this={btns[i.id]}
        class={{ open: open === i.id, on: i.on }}
        title={i.title ?? i.name}
        aria-label={i.title ?? i.name}
        aria-haspopup={i.act ? undefined : "dialog"}
        aria-expanded={i.act ? undefined : open === i.id}
        aria-pressed={i.on}
        disabled={i.off}
        onclick={() => press(i)}>{@render face(i.face)}</button
      >
      <span aria-hidden="true">{i.name}</span>
    </div>
  {/each}
</div>

{#snippet beside()}
  {#if open === "styles" && t}<SaveStyle {ed} {t} />
  {:else if open === "effects" && effectOf(ed) !== NO_EFFECT}<button class="link" title="Take every effect off" onclick={() => ed.s.applyEffect(NO_EFFECT)}>Remove</button>
  {:else if open === "adjust" && changedColors(ed)}<button class="link" onclick={() => ed.s.setAdjust(noColors())}>Reset all</button>{/if}
{/snippet}

{#if now && at}
  {#key now.id}
    <Popout title={now.title ?? now.name} {at} action={beside} onclose={() => (open = null)}>
      {#if now.id === "styles" && t}<QuickStyles {ed} {t} />
      {:else if Body}<Body {ed} part={now.id} />{/if}
    </Popout>
  {/key}
{/if}

<style>
  .strip {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    min-height: 0;
    padding: 4px 0 10px;
    overflow-y: auto;
    overflow-x: hidden;
  }
  .strip > * {
    flex-shrink: 0;
  }
  button {
    padding: 0;
    border: 0;
    font: inherit;
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
  .full {
    width: 40px;
    height: 24px;
    border-radius: 7px;
    display: grid;
    place-items: center;
    background: none;
    color: var(--text-4);
  }
  .full:hover {
    background: var(--tile-hover);
  }
  .whose {
    display: grid;
    justify-items: center;
    gap: 3px;
    margin-top: -4px;
    color: var(--text);
  }
  .whose b {
    font-size: 11px;
    font-weight: 600;
    line-height: 14px;
    white-space: nowrap;
  }
  hr {
    width: 40px;
    height: 1px;
    margin: 0;
    border: 0;
    background: light-dark(rgba(0, 0, 0, 0.1), rgba(255, 255, 255, 0.12));
  }
  .item {
    display: grid;
    justify-items: center;
    gap: 3px;
    font-size: 11px;
    line-height: 13px;
    white-space: nowrap;
    color: var(--text-3);
  }
  .item button {
    width: 46px;
    height: 42px;
    border-radius: 11px;
    display: grid;
    place-items: center;
    background: var(--tile);
    color: var(--text);
  }
  .item button:hover:not(:disabled) {
    background: var(--tile-hover);
  }
  .item button.on {
    background: var(--chosen);
  }
  .item button.open {
    box-shadow: 0 0 0 2px var(--azure);
  }
  .item button:disabled {
    opacity: 0.4;
  }
  .strip :global(svg) {
    margin: 0;
  }
  .item :global(svg:not([width="20"], [width="30"])) {
    width: 34px;
    height: 24px;
    overflow: visible;
  }
  .item b {
    font-size: 15px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .item b.long {
    font-size: 13px;
  }
  .q {
    display: contents;
  }
  .stack {
    display: flex;
  }
  .stack > :global(* + *) {
    margin-left: -8px;
  }
  /* A short window: the names are in their tips, then everything gets a little smaller, so all of
     a tool's tiles fit without scrolling. */
  @media (max-height: 560px) {
    .item > span:last-child {
      display: none;
    }
  }
  @media (max-height: 520px) {
    .strip {
      gap: 4px;
      padding-bottom: 6px;
    }
    .item button {
      height: 32px;
    }
  }
</style>
