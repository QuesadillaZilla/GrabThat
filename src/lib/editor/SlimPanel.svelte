<script lang="ts">
  // The side panel when it's closed up: a slim strip with the settings you change most for the
  // tool or the selection. Each opens its choices beside the strip; the rest are in the panel.
  import { setContext } from "svelte";
  import type { Snippet } from "svelte";
  import ColorTile from "./panel/ColorTile.svelte";
  import Dropdown from "./panel/Dropdown.svelte";
  import type { Choice } from "./panel/icons";
  import PictureSelect from "./panel/PictureSelect.svelte";
  import { AREA_SHAPES, BLURS, CALLOUTS, DASHES, ENDS, HL_SHAPES, MAGS, MARKS, SHAPES, SPOTS, STARTS, STEP_SHAPES, TAILS } from "./props/choices";
  import Num from "./props/Num.svelte";
  import StampProps from "./props/StampProps.svelte";
  import QuickStyles from "./QuickStyles.svelte";
  import { QUICK, type StyledTool } from "./styles";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
  const t = $derived(st.panelTool);
  const v = $derived(st.vals);
  setContext("menus-beside", true);

  type ColorOf = { label: string; key: string; none?: boolean };
  type PickOf = { label: string; key: string; options: Choice[] };
  type NumOf = { label: string; key: string; min: number; max: number; step: number; unit?: string; pct?: boolean };
  const one: ColorOf[] = [{ label: "Color", key: "color" }];
  const COLORS: Partial<Record<StyledTool, ColorOf[]>> = {
    arrow: one,
    line: one,
    pen: one,
    highlighter: one,
    step: one,
    shape: [{ label: "Outline", key: "color" }, { label: "Fill", key: "fill", none: true }],
    text: [{ label: "Text", key: "color" }, { label: "Fill", key: "bg", none: true }],
    callout: [{ label: "Fill", key: "fill" }, { label: "Text", key: "textColor" }],
    spotlight: [{ label: "Around", key: "dim" }],
    magnify: [{ label: "Outline", key: "color" }],
  };
  const PICKS: Partial<Record<StyledTool, PickOf[]>> = {
    arrow: [
      { label: "Start", key: "start", options: STARTS },
      { label: "Line", key: "dash", options: DASHES },
      { label: "End", key: "end", options: ENDS },
    ],
    line: [{ label: "Line", key: "dash", options: DASHES }],
    pen: [{ label: "Line", key: "dash", options: DASHES }],
    shape: [{ label: "Shape", key: "shape", options: SHAPES }],
    callout: [{ label: "Shape", key: "shape", options: CALLOUTS }, { label: "Tail", key: "tail", options: TAILS }],
    step: [{ label: "Shape", key: "shape", options: STEP_SHAPES }],
    blur: [{ label: "Type", key: "mode", options: BLURS }],
    spotlight: [{ label: "Shape", key: "shape", options: SPOTS }],
    magnify: [{ label: "Shape", key: "shape", options: MAGS }],
  };
  const width = { label: "Width", key: "width", min: 1, max: 24, step: 0.5, unit: "pt" };
  const NUMS: Partial<Record<StyledTool, NumOf>> = {
    arrow: width,
    line: width,
    pen: width,
    shape: { ...width, min: 0 },
    highlighter: { ...width, min: 4, max: 48, step: 1 },
    text: { label: "Size", key: "size", min: 8, max: 120, step: 1, unit: "pt" },
    callout: { label: "Size", key: "size", min: 8, max: 120, step: 1, unit: "pt" },
    step: { label: "Size", key: "size", min: 8, max: 60, step: 1, unit: "pt" },
    blur: { label: "Intensity", key: "intensity", min: 1, max: 10, step: 1 },
    spotlight: { label: "Darkness", key: "dimOpacity", min: 0, max: 95, step: 5, pct: true },
    magnify: { label: "Zoom", key: "zoom", min: 1.25, max: 6, step: 0.25, unit: "×" },
  };

  const colors = $derived<ColorOf[]>(
    !t ? (st.picked.some((a) => "color" in a) ? one : []) : t === "blur" ? (v.mode === "solid" ? one : []) : (COLORS[t] ?? []),
  );
  const picks = $derived<PickOf[]>(
    !t
      ? []
      : t === "highlighter"
        ? v.draw === "shape"
          ? [{ label: "Shape", key: "shape", options: HL_SHAPES }]
          : []
        : t === "area"
          ? st.selected
            ? []
            : [{ label: "Shape", key: "shape", options: AREA_SHAPES }]
          : (PICKS[t] ?? []),
  );
  const num = $derived<NumOf | null>(!t || (t === "highlighter" && v.draw === "shape") || (t === "blur" && v.mode === "solid") ? null : (NUMS[t] ?? null));
  const rows = $derived(st.cutOpts.axis === "y");
  const amount = $derived(num ? `${Math.round((v[num.key] as number) * (num.pct ? 100 : 1) * 10) / 10}${num.pct ? "%" : num.unit === "×" ? "×" : ""}` : "");

  function openImage() {
    st.panelTab = "image";
    ed.view.showPanel(true);
  }
</script>

{#snippet item(label: string, control: Snippet)}
  <div class="item">{@render control()}<span aria-hidden="true">{label}</span></div>
{/snippet}

{#snippet button(label: string, tip: string, d: string, act: () => unknown)}
  <button class="tool" title={tip} aria-label={tip} onclick={act}>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
    <span aria-hidden="true">{label}</span>
  </button>
{/snippet}

<div class="slim">
  <button class="open" title="Show all settings" aria-label="Show all settings" onclick={() => ed.view.showPanel(true)}>
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 5l-7 7 7 7M11 5l-7 7 7 7" /></svg>
  </button>

  {#if t && QUICK[t].length}
    {#snippet styles()}
      <Dropdown label="Quick Styles" width={284}>
        {#snippet face()}
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="7.5" cy="7.5" r="4" fill="#ff3b30" /><circle cx="16.5" cy="7.5" r="4" fill="#ffd60a" /><circle cx="7.5" cy="16.5" r="4" fill="#0a84ff" /><circle cx="16.5" cy="16.5" r="4" fill="#30d158" /></svg>
        {/snippet}
        {#snippet menu()}<QuickStyles {ed} {t} />{/snippet}
      </Dropdown>
    {/snippet}
    {@render item("Styles", styles)}
  {/if}

  {#if t === "highlighter" && (!st.selected || st.tool === "highlighter")}
    {#snippet mark()}<PictureSelect label="Draw with" value={(v.draw as string) ?? "pen"} options={MARKS} onpick={ed.s.pickMark} width={170} />{/snippet}
    {@render item("Draw", mark)}
  {/if}

  {#each colors as c (c.key)}
    {#snippet color()}<ColorTile compact label={c.label} value={v[c.key] as string | null} allowNone={c.none} onpick={(x) => (c.none || x) && ed.s.setProp(c.key, x)} />{/snippet}
    {@render item(c.label, color)}
  {/each}

  {#each picks as p (p.key)}
    {#snippet shape()}<PictureSelect label={p.label} value={v[p.key] as string} options={p.options} onpick={(id) => ed.s.setProp(p.key, id)} width={180} />{/snippet}
    {@render item(p.label, shape)}
  {/each}

  {#if t === "stamp"}
    {#snippet stamp()}
      <Dropdown label="Stamp" width={284}>
        {#snippet face()}
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" /></svg>
        {/snippet}
        {#snippet menu()}<StampProps {ed} />{/snippet}
      </Dropdown>
    {/snippet}
    {@render item("Stamp", stamp)}
  {/if}

  {#each num ? [num] : [] as n (n.key)}
    {#snippet size()}
      <Dropdown label="{n.label}: {amount}" width={280}>
        {#snippet face()}<span class="amount">{amount}</span>{/snippet}
        {#snippet menu()}<Num {ed} {...n} />{/snippet}
      </Dropdown>
    {/snippet}
    {@render item(n.label, size)}
  {/each}

  {#if st.tool === "crop" && st.doc.crop}
    {@render button("Crop", "Crop to this part", "M5 12.5l4.5 4.5L19 7.5", () => ed.pickTool("select"))}
    {@render button("Cancel", "Cancel cropping", "M6 6l12 12M18 6L6 18", ed.cancelCrop)}
  {:else if st.tool === "cut"}
    {@render button(rows ? "Rows" : "Columns", rows ? "Removing rows. Click for columns" : "Removing columns. Click for rows", rows ? "M3 9h18M3 15h18M4 4h16M4 20h16" : "M9 3v18M15 3v18M4 4v16M20 4v16", () => (st.cutOpts.axis = rows ? "x" : "y"))}
  {/if}

  {#if st.selected}
    {@render button("Delete", st.many ? `Delete these ${st.picked.length}` : "Delete", "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3", () => ed.s.removeSelected())}
  {/if}

  <hr />
  {@render button("Image", "Image effects and size", "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6", openImage)}
</div>

<style>
  .slim {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    min-height: 0;
    padding: 8px 0 10px;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: none;
  }
  .slim::-webkit-scrollbar {
    display: none;
  }
  .slim > * {
    flex-shrink: 0;
  }
  .item,
  .tool {
    width: 56px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }
  .item > span,
  .tool > span {
    font-size: 10.5px;
    line-height: 1.1;
    color: var(--text-4);
    white-space: nowrap;
  }
  .open,
  .tool {
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: none;
    font: inherit;
    color: var(--text-2);
    cursor: default;
  }
  .open {
    width: 40px;
    height: 26px;
    display: grid;
    place-items: center;
    color: var(--text-4);
  }
  .tool {
    padding: 6px 0 5px;
  }
  .open:hover,
  .tool:hover {
    background: light-dark(rgba(0, 0, 0, 0.056), rgba(255, 255, 255, 0.08));
  }
  .open:focus-visible,
  .tool:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: -2px;
  }
  /* Every control is the same small square; the strip has no room for their arrows. */
  .item :global(button.dd.dd) {
    flex: none;
    width: 40px;
    height: 34px;
    padding: 0;
  }
  .item :global(button.dd > .caret) {
    display: none;
  }
  .item :global(button.dd > .face svg) {
    max-width: 28px;
    height: auto;
  }
  .amount {
    font-size: 13px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  hr {
    width: 32px;
    height: 1px;
    margin: 2px 0;
    border: 0;
    background: light-dark(rgba(0, 0, 0, 0.09), rgba(255, 255, 255, 0.12));
  }
  /* A short window: the names are in their tips, then everything gets a little smaller, so the
     most a tool has (Arrow, with one selected) fits without scrolling. */
  @media (max-height: 720px) {
    .item > span,
    .tool > span {
      display: none;
    }
    .slim {
      gap: 6px;
    }
  }
  @media (max-height: 520px) {
    .slim {
      gap: 3px;
      padding: 4px 0;
    }
    .open {
      height: 20px;
    }
    .item :global(button.dd.dd) {
      height: 26px;
    }
    .tool {
      padding: 4px 0;
    }
    hr {
      margin: 1px 0;
    }
  }
</style>
