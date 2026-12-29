<script lang="ts">
  // The Library sidebar's Timeline: a month at a time, days with more captures in a deeper blue.
  // Picking a day, the month or the year shows only that; picking it again shows everything.
  import { dayKey, monthGrid } from "./library";

  let { days, chosen, pick }: { days: [string, number][]; chosen: string | null; pick: (key: string | null) => void } = $props();

  const date = (key: string) => {
    const [y, m, d = 1] = key.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const say = (key: string, o: Intl.DateTimeFormatOptions) => date(key).toLocaleDateString(undefined, o);
  const captures = (n: number) => `${n} ${n === 1 ? "capture" : "captures"}`;
  /** Sunday (0) or whichever day the week starts on here. */
  const weekStart = (() => {
    const l = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 7) % 7;
  })();
  // 2023 began on a Sunday.
  const heads = Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + weekStart + i).toLocaleDateString(undefined, { weekday: "narrow" }));

  /** Read again whenever the counts are, so it moves on after midnight. */
  const today = $derived((void days, dayKey(Date.now())));
  const counts = $derived(new Map(days));
  const has = (key: string) => counts.get(key) ?? 0;
  /** The months to step through, oldest first: this one, and those with captures. */
  const months = $derived([...new Set([today, ...days.map((d) => d[0])].map((d) => d.slice(0, 7)))].sort());
  let turned = $state<string | null>(null);
  /** The month in view: the one turned to, or the chosen day's, or this one. */
  const month = $derived.by(() => {
    const want = turned ?? (chosen && chosen.length > 4 ? chosen.slice(0, 7) : null);
    return want && months.includes(want) ? want : today.slice(0, 7);
  });
  const at = $derived(months.indexOf(month));
  const year = $derived(month.slice(0, 4));
  const name = $derived(say(month, { month: "long" }));
  const here = $derived(days.filter(([k]) => k.startsWith(month)));
  const most = $derived(Math.max(1, ...here.map((d) => d[1])));
  const total = $derived(here.reduce((sum, d) => sum + d[1], 0));

  /** The day pointed at or focused, said in words under the calendar. */
  let over = $state<string | null>(null);
  const words = $derived(
    over?.startsWith(month)
      ? `${say(over, { weekday: "short", month: "short", day: "numeric" })} · ${captures(has(over))}`
      : `${captures(total)} in ${name}`,
  );
  const choose = (key: string) => pick(chosen === key ? null : key);
  function turn(by: number) {
    turned = months[at + by] ?? month;
    over = null;
  }
</script>

{#snippet step(by: number, label: string, d: string)}
  <button class="step" aria-label={label} title={label} disabled={!months[at + by]} onclick={() => turn(by)}>
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
  </button>
{/snippet}

<div class="top">
  <button class={["name", { on: chosen === month }]} aria-pressed={chosen === month} title="Show all of {name}" onclick={() => choose(month)}>{name}</button>
  <button class={["name", "year", { on: chosen === year }]} aria-pressed={chosen === year} title="Show all of {year}" onclick={() => choose(year)}>{year}</button>
  <span class="grow"></span>
  {@render step(-1, "Earlier month", "M15 5l-7 7 7 7")}
  {@render step(1, "Later month", "M9 5l7 7-7 7")}
</div>
<div class="days" role="group" aria-label="{name} {year}">
  {#each heads as h, i (i)}<span class="head" aria-hidden="true">{h}</span>{/each}
  {#each monthGrid(month, weekStart) as key, i (key ?? i)}
    {#if key}
      <button
        class={["day", { some: has(key), today: key === today, on: chosen === key }]}
        style:--busy={has(key) / most}
        disabled={!has(key) && chosen !== key}
        aria-label="{say(key, { weekday: 'long', month: 'long', day: 'numeric' })}, {captures(has(key))}"
        aria-current={key === today ? "date" : undefined}
        aria-pressed={chosen === key}
        onclick={() => choose(key)}
        onpointerenter={() => (over = key)}
        onpointerleave={() => (over = null)}
        onfocus={() => (over = key)}
        onblur={() => (over = null)}>{+key.slice(8)}</button
      >
    {:else}<span></span>{/if}
  {/each}
</div>
<p>{words}</p>

<style>
  button {
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
  }
  .top {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    height: 28px;
    padding: 0 2px 0 4px;
  }
  .grow {
    flex: 1;
  }
  .name {
    height: 24px;
    padding: 0 4px;
    border-radius: 6px;
    font-weight: 600;
    color: var(--text);
  }
  .year {
    font-weight: 400;
    color: var(--text-5);
  }
  .name:hover,
  .step:hover:not(:disabled) {
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.08));
  }
  .name.on {
    background: rgba(30, 140, 255, 0.22);
    color: var(--text);
  }
  .step {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    display: grid;
    place-items: center;
    color: var(--text-4);
  }
  .step:disabled {
    opacity: 0.3;
  }
  .days {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 2px;
    flex-shrink: 0;
    padding: 2px 2px 0;
  }
  .head {
    height: 18px;
    line-height: 18px;
    text-align: center;
    font-size: 10.5px;
    color: var(--text-5);
  }
  .day {
    height: 24px;
    border-radius: 7px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: light-dark(#8e8e94, #77777e);
  }
  .some {
    background: rgba(30, 140, 255, calc(0.1 + var(--busy) * 0.42));
    font-weight: 500;
    color: var(--text);
  }
  .some:hover {
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 60, 130, 0.35), rgba(255, 255, 255, 0.4));
  }
  .today {
    box-shadow: inset 0 0 0 1.5px var(--azure);
    font-weight: 700;
  }
  /* A solid blue, unlike elsewhere: the soft one would look like a busy day. */
  .on {
    background: #1470d8;
    box-shadow: none;
    color: #fff;
  }
  p {
    flex-shrink: 0;
    height: 16px;
    margin: 6px 0 0;
    padding: 0 8px;
    overflow: hidden;
    font-size: 11.5px;
    line-height: 16px;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
    color: var(--text-5);
  }
</style>
