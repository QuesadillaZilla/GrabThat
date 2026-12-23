<script lang="ts" module>
  export type Sort = "taken" | "modified";

  /** The saved choice for one list (the Library or the editor's recent bar). */
  export function savedSort(key: string): Sort {
    return localStorage.getItem(key) === "modified" ? "modified" : "taken";
  }
</script>

<script lang="ts">
  // Sort captures by when they were taken or when they were last edited. Saved per list.
  let { value = $bindable(), key, compact = false }: { value: Sort; key: string; compact?: boolean } = $props();

  const CHOICES: { id: Sort; label: string; short: string }[] = [
    { id: "taken", label: "Date captured", short: "Captured" },
    { id: "modified", label: "Recently modified", short: "Modified" },
  ];

  function pick(s: Sort) {
    value = s;
    localStorage.setItem(key, s);
  }
</script>

<div class={["sort", { compact }]} role="radiogroup" aria-label="Sort by">
  <span class="label">Sort</span>
  {#each CHOICES as c (c.id)}
    <button
      role="radio"
      aria-checked={value === c.id}
      class={{ on: value === c.id }}
      title={c.id === "taken" ? "Newest captures first" : "Most recently edited first"}
      onclick={() => pick(c.id)}
    >{compact ? c.short : c.label}</button>
  {/each}
</div>

<style>
  .sort {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    font-size: 12px;
  }
  .label {
    color: var(--text-5);
    margin-right: 6px;
  }
  button {
    font: inherit;
    color: var(--text-3);
    border: 0;
    background: none;
    cursor: default;
    height: 26px;
    padding: 0 10px;
    border-radius: 7px;
    white-space: nowrap;
  }
  .compact button {
    height: 22px;
    padding: 0 8px;
    border-radius: 6px;
  }
  button:hover {
    background: light-dark(rgba(0, 0, 0, 0.049), rgba(255, 255, 255, 0.07));
  }
  button.on {
    background: light-dark(rgba(0, 0, 0, 0.098), rgba(255, 255, 255, 0.14));
    color: var(--text);
    font-weight: 500;
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 1px;
  }
</style>
