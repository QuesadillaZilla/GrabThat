<script lang="ts">
  // The sizes of a tolerance stack in a table, a row for each arrow. The nominal and tolerance are
  // the ones on the arrow's label, so either can be typed in either place. The description is only here.
  import { still } from "../../motion";
  import { brightness } from "../preview";
  import { inOrder, marked } from "../stack";
  import { cellsOf, sized, toleranced, type Cells } from "../stackGap";
  import type { LineAnn } from "../doc";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const rows = $derived(inOrder(ed.st.doc.anns));
  const sum = $derived(ed.stack.sum);
  /** Without its unit, which the cells above have. */
  const bare = (s = "") => s.replace(/[^\d.]+$/, "");
  const band = $derived.by(() => {
    const [up, down] = (sum?.band ?? "").split("/");
    return [bare(up), bare(down ?? up)].map((s) => s.replace(/^[±+−]/, "") || "–");
  });
  /** What can be read on a color. */
  const ink = (c: string) => (brightness(c) > 0.42 ? "#1d1d1f" : "#fff");

  /** Typed, but not a size yet: a tolerance before its nominal, or a slip. It goes once the label
   *  says something else. */
  type Draft = Cells & { text?: string; wrong?: keyof Cells };
  let drafts = $state<Record<string, Draft>>({});
  const cells = (a: LineAnn) => {
    const d = drafts[a.id];
    return d && d.text === a.text ? d : { ...cellsOf(a.text), wrong: undefined };
  };

  function change(a: LineAnn, to: Partial<LineAnn>) {
    ed.s.commit((d) => Object.assign(d.anns.find((o) => o.id === a.id)!, to));
  }
  function size(a: LineAnn, which: keyof Cells, typed: string) {
    const { nominal, up, down } = cells(a);
    const now: Cells = which === "nominal" ? { nominal: typed, up, down } : { nominal, ...toleranced({ up, down }, which, typed) };
    const { words } = cellsOf(a.text);
    const text = sized(now);
    const next = marked("", a, a.stack!) + (text ? ` ${text}` : "");
    // Words there weren't a size: they become the description.
    if (text !== null && next !== a.text && !(words && !text)) change(a, { text: next, ...(words && !a.note ? { note: words } : {}) });
    if (text === null || (!now.nominal.trim() && now.up)) drafts[a.id] = { ...now, text: a.text, wrong: text === null ? which : undefined };
    else delete drafts[a.id];
  }

  let table = $state<HTMLElement>();

  // ---- Dragging a row to another place ----
  /** The one that's dragged: its place, how far it is from there, and the place it would get. */
  let drag = $state<{ id: string; from: number; y0: number; by: number; to: number; tall: number; landing: boolean } | null>(null);
  function grab(e: PointerEvent & { currentTarget: HTMLElement }, id: string, from: number) {
    if (e.button || drag || rows.length < 2) return;
    const [a, b] = [...table!.querySelectorAll("tbody tr")].map((r) => r.getBoundingClientRect().top);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag = { id, from, y0: e.clientY, by: 0, to: from, tall: b - a, landing: false };
  }
  function pull(e: PointerEvent) {
    if (!drag || drag.landing) return;
    const { from, tall, y0 } = drag;
    const last = rows.length - 1;
    drag.by = Math.max(-from * tall - 6, Math.min((last - from) * tall + 6, e.clientY - y0));
    drag.to = Math.max(0, Math.min(last, Math.round(from + drag.by / tall)));
  }
  /** It slides into its place, and then the arrows go to theirs. */
  function drop(keep: boolean) {
    if (!drag || drag.landing) return;
    if (!keep) drag.to = drag.from;
    drag.by = (drag.to - drag.from) * drag.tall;
    drag.landing = true;
    setTimeout(() => {
      if (!drag) return;
      const { id, from, to } = drag;
      drag = null;
      if (to !== from && rows[from]?.id === id) ed.stack.put(id, to);
    }, still() ? 0 : 130);
  }
  /** How far a row is moved while one is dragged. */
  const off = (id: string, i: number) => {
    if (!drag) return 0;
    if (drag.id === id) return drag.by;
    return i > drag.from && i <= drag.to ? -drag.tall : i < drag.from && i >= drag.to ? drag.tall : 0;
  };
  /** Return goes down the column, Escape puts back what was there. */
  function key(e: KeyboardEvent & { currentTarget: HTMLInputElement }, was: string) {
    e.stopPropagation();
    const el = e.currentTarget;
    if (e.key === "Escape") el.value = was;
    if (e.key !== "Enter" && e.key !== "Escape") return;
    const column = [...table!.querySelectorAll<HTMLInputElement>(`[data-column="${el.dataset.column}"]`)];
    const next = e.key === "Enter" ? column[column.indexOf(el) + 1] : null;
    el.blur();
    next?.focus();
    next?.select();
  }
</script>

{#snippet cell(a: LineAnn, column: string, value: string, hint: string, set: (v: string) => void, wrong = false)}
  <td>
    <input data-column={column} {value} placeholder={hint} aria-label="{column} of {marked('', a, a.stack!)}" aria-invalid={wrong || undefined} title={wrong ? `Not a size. Try ${column === "Nominal" ? "12.5" : "0.1"}.` : value} spellcheck="false" autocomplete="off" onchange={(e) => set(e.currentTarget.value)} onkeydown={(e) => key(e, value)} />
  </td>
{/snippet}

<svelte:window onkeydowncapture={(e) => drag && e.key === "Escape" && (e.stopPropagation(), drop(false))} />

{#if rows.length}
  <div class="sizes">
    <table bind:this={table} class={{ sorting: !!drag }}>
      <thead><tr><th aria-label="Arrow"></th><th>Description</th><th>Nominal</th><th aria-label="Plus" title="How much larger it can be. The first one typed goes for both sides.">+</th><th aria-label="Minus" title="How much smaller it can be. The first one typed goes for both sides.">−</th></tr></thead>
      <tbody>
        {#each rows as a, i (a.id)}
          <tr class={{ held: drag?.id === a.id && !drag.landing, top: drag?.id === a.id }} style:--off="{off(a.id, i)}px">
            <th scope="row" class={{ grip: rows.length > 1 && !a.locked }} title={rows.length > 1 && !a.locked ? "Drag to change the order" : undefined} onpointerdown={(e) => !a.locked && grab(e, a.id, i)} onpointermove={pull} onpointerup={() => drop(true)} onpointercancel={() => drop(false)}><span class="chip" style:background={a.color} style:color={ink(a.color)}>{marked("", a, a.stack!)}</span></th>
            {@render cell(a, "Description", a.note ?? "", "Part", (v) => v.trim() !== (a.note ?? "") && change(a, { note: v.trim() || undefined }))}
            {@render cell(a, "Nominal", cells(a).nominal, "0", (v) => size(a, "nominal", v), cells(a).wrong === "nominal")}
            {@render cell(a, "Plus", cells(a).up, "0", (v) => size(a, "up", v), cells(a).wrong === "up")}
            {@render cell(a, "Minus", cells(a).down, "0", (v) => size(a, "down", v), cells(a).wrong === "down")}
          </tr>
        {/each}
      </tbody>
      {#if sum}
        <tfoot><tr><th scope="row" colspan="2" title="Gap = {sum.formula}">Gap <small>{sum.formula}</small></th><td>{bare(sum.value) || "–"}</td><td>{band[0]}</td><td>{band[1]}</td></tr></tfoot>
      {/if}
    </table>
  </div>
{/if}

<style>
  .sizes {
    animation: open 0.22s ease-out;
  }
  @keyframes open {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .sizes {
      animation: none;
    }
  }
  table {
    width: 100%;
    table-layout: fixed;
    border-collapse: separate;
    border-spacing: 0 4px;
    margin: 2px 0 -4px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  thead th {
    box-sizing: border-box;
    padding: 0 0 0 11px;
    font-size: 11px;
    line-height: 14px;
    font-weight: 400;
    text-align: left;
    color: var(--text-5);
  }
  thead th:first-child {
    width: 41px;
  }
  thead th:nth-child(3) {
    width: 54px;
  }
  thead th:nth-child(n + 4) {
    width: 47px;
  }
  tbody th {
    padding: 0;
    font-weight: 600;
    text-align: left;
    white-space: nowrap;
    color: var(--text-2);
  }
  .sorting tbody tr > * {
    transform: translateY(var(--off));
    transition: transform 0.13s ease-out;
  }
  .sorting tbody tr.held > * {
    transition: none;
  }
  .sorting tbody tr.top > * {
    position: relative;
    z-index: 1;
  }
  .sorting tbody tr.top input {
    background: light-dark(#fff, #48484c);
  }
  .sorting tbody tr.top :is(input, .chip) {
    box-shadow: 0 3px 9px rgba(0, 0, 0, 0.25);
  }
  .sorting {
    cursor: grabbing;
  }
  /* Two rows of dots beside the letter. */
  .grip {
    position: relative;
    cursor: grab;
    touch-action: none;
  }
  .sorting .grip {
    cursor: grabbing;
  }
  .grip::before {
    content: "";
    position: absolute;
    left: 0;
    top: calc(50% - 6px);
    width: 7px;
    height: 12px;
    background: radial-gradient(circle, var(--text-4) 1px, transparent 1.4px) 0 0 / 4px 4px;
  }
  .chip {
    margin-left: 11px;
    display: grid;
    place-items: center;
    width: 28px;
    height: 20px;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 700;
  }
  td {
    padding: 0 0 0 4px;
  }
  tfoot th {
    padding: 0 0 0 4px;
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--text);
  }
  tfoot small {
    margin-left: 5px;
    font-size: 12px;
    font-weight: 400;
    color: var(--text-4);
  }
  tfoot td {
    height: 28px;
    padding-left: 11px;
    font-weight: 600;
    color: var(--text);
  }
  input {
    box-sizing: border-box;
    width: 100%;
    height: 28px;
    padding: 0 7px;
    border: 0;
    border-radius: 8px;
    background: var(--tile);
    font: inherit;
    color: var(--text);
    text-overflow: ellipsis;
  }
  input:hover {
    background: var(--tile-hover);
  }
  input::placeholder {
    color: var(--text-4);
    opacity: 0.6;
  }
  input:focus {
    outline: none;
    background: light-dark(#f5f5f7, #29292c);
    box-shadow: 0 0 0 1.5px var(--text-5);
  }
  input[aria-invalid] {
    box-shadow: inset 0 0 0 1px #ff3b30;
  }
</style>
