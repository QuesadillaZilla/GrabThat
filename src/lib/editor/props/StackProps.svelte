<script lang="ts">
  // Tolerance Stack mode's part of the side menu (stack.ts, stackGap.ts): the mode, the gap and how
  // it's worked out, and what it comes to.
  import { inStack, STACK_NAME } from "../stack";
  import type { Says, Way } from "../stackGap";
  import type { Ed } from "../ed.svelte";
  import StackTable from "./StackTable.svelte";
  import SwitchLine from "./SwitchLine.svelte";

  /** `alone`: without the section's heading, as in the small menu. */
  let { ed, alone = false }: { ed: Ed; alone?: boolean } = $props();
  const stack = $derived(ed.stack);
  const sum = $derived(stack.sum);
  const gap = $derived(stack.set.gap || !!stack.kept);
  /** There's a stack to look at, whether the next arrow joins it or not. */
  const some = $derived(ed.st.doc.anns.some(inStack));

  type Choice<T> = { id: T; name: string; tip: string };
  const SAYS: Choice<Says>[] = [
    { id: "result", name: "Result", tip: "The label says what the gap comes to, once every arrow has a size" },
    { id: "formula", name: "Formula", tip: "The label only says how the gap is worked out" },
    { id: "off", name: "Off", tip: "The label only says Gap" },
  ];
  const WAYS: Choice<Way>[] = [
    { id: "worst", name: "Worst case", tip: "Every tolerance at its limit, added up" },
    { id: "rss", name: "RSS", tip: "The root of the squares added up: what to expect of many parts" },
    { id: "rss2", name: "RSS²", tip: "The squares added up, before the root" },
  ];
  const { math, says, way } = $derived(stack.how);
  const list = (all: string[]) => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);
  const missing = $derived(
    !sum ? "Draw two or more arrows, and the gap is worked out here."
    : !sum.units ? "The sizes are in different units."
    : sum.lacks.length ? `${list(sum.lacks)} still ${sum.lacks.length > 1 ? "need" : "needs"} a size, like 12.5 ±0.1.`
    : sum.loose.length ? `Add a tolerance to ${list(sum.loose)} for the smallest and largest.`
    : "",
  );
</script>

{#snippet choice(label: string, all: Choice<string>[], now: string, pick: (id: string) => void)}
  <div class="line choice" role="group" aria-label={label}>
    {label}
    <span>{#each all as o (o.id)}<button aria-pressed={o.id === now} title={o.tip} onclick={() => pick(o.id)}>{o.name}</button>{/each}</span>
  </div>
{/snippet}

<SwitchLine label={alone ? `${STACK_NAME} mode` : "Mode"} title="Arrows go up, down, left or right. Up and right are +, down and left are −. Each is the next letter." on={stack.on} onflip={stack.flip} />
{#if stack.on || some}
  <SwitchLine label="Show the gap" title="Drawn from the first arrow's start to the last one's tip. Click it on the picture to keep it, or drag it away from the arrows." on={gap} onflip={stack.flipGap} />
  <SwitchLine label="Colors in order" title="Each letter has its own color. Off, the next arrows take the color you pick." on={stack.set.colors} onflip={stack.flipColors} />
  <SwitchLine label="Gap math" title="Works out the gap from the size of each arrow, in a table here or on their labels" on={math} onflip={() => stack.setHow({ math: !math })} />
  {#if gap}{@render choice("Gap label", math ? SAYS : SAYS.slice(1), !math && says === "result" ? "off" : says, (id) => stack.setHow({ says: id as Says }))}{/if}
  {#if math}
    {@render choice("Tolerances", WAYS, way, (id) => stack.setHow({ way: id as Way }))}
    <StackTable {ed} />
    <div class="sum" role="status">
      {#if sum}
        <div class="top"><span>Gap = {sum.formula}</span>{#if sum.value}<b>{sum.value}{#if sum.band}&nbsp;{sum.band}{/if}</b>{/if}</div>
        {#if sum.min}
          <dl>
            <div><dt>Smallest</dt><dd>{sum.min}</dd></div>
            <div><dt>Largest</dt><dd>{sum.max}</dd></div>
            {#if sum.square}<div><dt>RSS²</dt><dd>{sum.square}</dd></div>{/if}
          </dl>
        {/if}
      {/if}
      {#if missing}<p>{missing}</p>{/if}
    </div>
  {/if}
{/if}
<div class="last">
  <button class="btn" onclick={() => (stack.teaching = "help")}>How It Works</button>
  {#if math && sum && (stack.on || some)}<button class="btn" title="A spreadsheet with the picture, the table, and the gap worked out in each way with formulas" onclick={stack.toExcel}>Export to Excel…</button>{/if}
</div>

<style>
  .choice span {
    display: flex;
    padding: 2px;
    border-radius: 7px;
    background: light-dark(rgba(0, 0, 0, 0.06), rgba(0, 0, 0, 0.24));
  }
  .choice button {
    height: 20px;
    padding: 0 6px;
    border: 0;
    border-radius: 5px;
    background: none;
    font: inherit;
    font-size: 12px;
    white-space: nowrap;
    color: var(--text-4);
  }
  .choice button:hover {
    color: var(--text);
  }
  .choice button[aria-pressed="true"] {
    background: var(--chosen);
    color: var(--text);
  }
  .choice button:focus-visible {
    outline: 2px solid var(--azure);
  }
  .last {
    display: flex;
    gap: 4px;
    margin-top: 6px;
  }
  .last .btn {
    flex: 1;
  }
  .sum {
    margin-top: 8px;
    padding: 9px 10px;
    border-radius: 8px;
    background: var(--tile);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 2px 10px;
  }
  .top span {
    color: var(--text-4);
  }
  b {
    font-size: 13px;
    font-weight: 650;
  }
  dl {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    gap: 6px;
    margin: 7px 0 0;
  }
  dt {
    color: var(--text-4);
  }
  dd {
    margin: 0;
    font-weight: 600;
  }
  .sum p {
    margin: 0;
    line-height: 1.35;
    color: var(--text-4);
  }
  .sum .top ~ p {
    margin-top: 6px;
  }
</style>
