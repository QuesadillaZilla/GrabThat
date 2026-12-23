<script lang="ts">
  import Color from "./Color.svelte";
  import FontRow from "./FontRow.svelte";
  import Num from "./Num.svelte";
  import Opacity from "./Opacity.svelte";
  import Pick from "./Pick.svelte";
  import Shadow from "./Shadow.svelte";
  import { CALLOUTS, DASHES, ENDS, TAILS } from "./choices";
  import type { Ed } from "../ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const tail = $derived(ed.st.vals.tail);
  const callout = $derived(ed.st.single?.type === "callout" ? ed.st.single : null);

  function addTail() {
    const a = callout!;
    const last = a.tails.at(-1) ?? { x: a.x, y: a.y + a.h * 2 };
    ed.s.update(a.id, { tails: [...a.tails, { x: last.x + 60 * ed.st.px, y: last.y }] });
  }
</script>

<div class="tiles">
  <Color {ed} label="Fill" key="fill" />
  <Color {ed} label="Outline" key="color" />
  <Pick {ed} tile label="Shape" key="shape" options={CALLOUTS} />
  <Shadow {ed} />
</div>
<div class="bars">
  <Pick {ed} label="Tail" key="tail" options={TAILS} width={190} />
  <Pick {ed} label="Line" key="dash" options={DASHES} width={150} grow />
  {#if tail === "line"}<Pick {ed} label="Tail end" key="head" options={ENDS} width={150} />{/if}
</div>
<FontRow {ed} colorKey="textColor" />
<Num {ed} label="Size" key="size" min={8} max={120} step={1} unit="pt" />
<Num {ed} label="Outline" key="width" min={0} max={10} step={0.5} unit="pt" />
{#if tail === "wedge"}<Num {ed} label="Tail width" key="tailWidth" min={10} max={90} step={5} pct />{/if}
<Opacity {ed} />
{#if callout && tail === "none"}
  <p class="note">Double-click to edit the text.</p>
{:else if callout}
  <div class="prop">
    <span class="lbl">Tails</span>
    <div class="btns">
      <button class="btn" onclick={addTail}>Add</button>
      <button class="btn" disabled={callout.tails.length === 0} onclick={() => ed.s.update(callout.id, { tails: callout.tails.slice(0, -1) })}>Remove</button>
    </div>
  </div>
  <p class="note">Drag a yellow handle to point the tail somewhere else. Double-click to edit the text.</p>
{/if}
