<script lang="ts">
  // The Stack tool's settings (stack.ts, stackGap.ts): the gap, the math and the colors, then the
  // sizes and what they come to. `arrows` is the part for how the arrows look.
  import Segments from "../panel/Segments.svelte";
  import PictureMenu from "../panel/PictureMenu.svelte";
  import type { Says, Way } from "../stackGap";
  import type { Ed } from "../ed.svelte";
  import Bar from "./Bar.svelte";
  import ColorLine from "./ColorLine.svelte";
  import { colorOf } from "./colors";
  import { colorPics, GAPS, MATHS, palettePic } from "./stackPics";
  import StackTable from "./StackTable.svelte";
  import SwitchLine from "./SwitchLine.svelte";

  let { ed, part }: { ed: Ed; part?: string } = $props();
  const stack = $derived(ed.stack);
  const sum = $derived(stack.sum);
  const { math } = $derived(stack.how);
  const colors = $derived(colorPics(String(ed.st.styles.stack.color)));
  const list = (all: string[]) => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);
  const missing = $derived(
    !sum ? "Draw two or more arrows, and the gap is worked out here."
    : !sum.units ? "The sizes are in different units."
    : sum.lacks.length ? `${list(sum.lacks)} still ${sum.lacks.length > 1 ? "need" : "needs"} a size, like 12.5 ±0.1.`
    : sum.loose.length ? `Add a tolerance to ${list(sum.loose)} for the smallest and largest.`
    : "",
  );
  const setGap = (id: string) => stack.pickGap(id as Says | "none");
  const setMath = (id: string) => stack.setHow(id === "off" ? { math: false } : { math: true, way: id as Way });
  const colored = $derived(stack.palette ? stack.palette.id : "one");
  const setColors = (id: string) => id !== colored && stack.pickPalette(id === "one" ? null : id);
</script>

{#snippet color()}<ColorLine item={colorOf(ed, "color", "Color")} />{/snippet}
{#snippet dashes()}<SwitchLine label="Extension lines" title="A line where each arrow meets the next. Right-click there to hide or show just one." on={stack.set.dashes} onflip={stack.flipDashes} />{/snippet}
{#snippet sizes()}
  <StackTable {ed} />
  {#if sum?.min}
    <div class="pair">
      <div class="line">Smallest<b>{sum.min}</b></div>
      <div class="line">Largest<b>{sum.max}</b></div>
    </div>
    {#if sum.square}<div class="line">RSS²<b>{sum.square}</b></div>{/if}
  {/if}
  {#if missing}<p class="note" role="status">{missing}</p>{/if}
{/snippet}
{#snippet foot()}
  <div class="foot">
    <button class="link" onclick={() => (stack.teaching = "help")}>How It Works</button>
    {#if math && sum}<button class="link" title="A spreadsheet with the picture, the table, and the gap worked out in each way with formulas" onclick={stack.toExcel}>Export to Excel…</button>{/if}
  </div>
{/snippet}

{#if part === "arrows"}
  {#if stack.set.colors && ed.st.selected}{@render color()}{/if}
  <Bar {ed} label="Width" key="width" min={1} max={24} step={0.5} unit="pt" />
  <div class="pair">
    <Bar {ed} label="Start size" key="startSize" min={0.5} max={2.5} step={0.1} unit="×" />
    <Bar {ed} label="End size" key="headSize" min={0.5} max={2.5} step={0.1} unit="×" />
  </div>
  <Bar {ed} label="Label size" key="size" min={8} max={72} step={1} unit="pt" />
  {@render dashes()}
{:else if part === "gap"}
  <Segments named label="Gap" value={stack.gapSays} options={GAPS} cols={4} onpick={setGap} />
{:else if part === "math"}
  <Segments named label="Math" value={stack.mathNow} options={MATHS} cols={4} onpick={setMath} />
{:else if part === "color"}
  <Segments named label="Colors" value={colored} options={colors} cols={3} onpick={setColors} />
  {#if !stack.set.colors}{@render color()}{/if}
{:else if part === "sizes"}
  {#if math}{@render sizes()}{:else}<p class="note">Pick a kind of math first, and the sizes go here.</p>{/if}
  {@render foot()}
{:else}
  <div class="tl" style:--n={3}>
    <PictureMenu tile label="Gap" value={stack.gapSays} options={GAPS} onpick={setGap} />
    <PictureMenu tile label="Math" value={stack.mathNow} options={MATHS} onpick={setMath} />
    <PictureMenu tile label="Colors" value={colored} options={colors} other={stack.palette ? palettePic(stack.palette) : undefined} onpick={setColors} />
  </div>
  {#if !stack.set.colors}{@render color()}{/if}
  {@render dashes()}
  {#if math}{@render sizes()}{/if}
  {@render foot()}
{/if}

<style>
  .foot {
    display: flex;
    justify-content: space-between;
    margin: 2px -4px -2px;
  }
</style>
