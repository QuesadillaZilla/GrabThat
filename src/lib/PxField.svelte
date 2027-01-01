<script lang="ts">
  // A box for a whole number, such as a width in pixels. Set on Return or on leaving it.
  let {
    label,
    name,
    value,
    min = 1,
    max,
    unit = "",
    onset,
    onlive,
  }: {
    label: string;
    /** For screen readers, if the label is only a letter. */
    name?: string;
    value: number;
    min?: number;
    max: number;
    unit?: string;
    onset: (v: number) => void;
    /** Also told while typing. */
    onlive?: (v: number) => void;
  } = $props();

  let text = $state("");
  $effect(() => {
    text = String(value);
  });
  const read = () => {
    const n = Math.round(parseFloat(text.replace(/[,\s]/g, "")));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
  };
  function commit() {
    const n = read();
    if (n !== null && n !== value) onset(n);
    text = String(value); // what it came to, which can differ
  }
</script>

<label class="px">
  <span>{label}</span>
  <input
    bind:value={text}
    inputmode="numeric"
    aria-label={name ?? label}
    onfocus={(e) => e.currentTarget.select()}
    oninput={() => {
      const n = read();
      if (n !== null) onlive?.(n);
    }}
    onkeydown={(e) => {
      if (e.key === "Escape") return; // the sheet around it closes
      e.stopPropagation();
      if (e.key === "Enter") {
        commit();
        e.currentTarget.select();
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const n = read() ?? value;
        text = String(Math.min(max, Math.max(min, n + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1))));
        commit();
      }
    }}
    onblur={commit}
  />
  {#if unit}<span>{unit}</span>{/if}
</label>

<style>
  .px {
    flex: 1;
    min-width: 0;
    height: 28px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 8px;
    border-radius: 7px;
    background: light-dark(rgba(0, 0, 0, 0.05), rgba(0, 0, 0, 0.3));
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
  }
  .px:focus-within {
    border-color: var(--azure);
  }
  span {
    color: var(--text-5);
    font-size: 12px;
  }
  input {
    flex: 1;
    min-width: 0;
    width: 100%;
    border: 0;
    outline: none;
    background: none;
    color: var(--text);
    font: 13px -apple-system, system-ui, sans-serif;
    font-variant-numeric: tabular-nums;
  }
</style>
