<script lang="ts">
  // The footer's Tags button: the open capture's tags, and a popover to add or remove them, using
  // the same tags as the Library. Shown only for captures in the library.
  import { keys } from "../platform";
  import { invoke } from "@tauri-apps/api/core";
  import { tick } from "svelte";
  import { onEvent } from "../events";

  let { id }: { id: number } = $props();

  let tags = $state<string[]>([]);
  let known = $state<string[]>([]);
  let open = $state(false);
  let text = $state("");
  let active = $state(-1);
  let input = $state<HTMLInputElement>();
  let error = $state<string | null>(null);

  /** Numbered loads, so a slow answer for the last capture can't land on this one. */
  let run = 0;
  async function load() {
    const mine = ++run;
    try {
      const [t, f] = await Promise.all([
        invoke<string[]>("library_tags", { id }),
        invoke<{ tags: [string, number][] }>("library_facets"),
      ]);
      if (run !== mine) return;
      tags = t;
      known = f.tags.map(([name]) => name);
    } catch (e) {
      if (run === mine) tags = [];
      console.error("loading tags failed", e);
    }
  }

  $effect(() => {
    void id;
    open = false;
    load();
  });
  $effect(() => onEvent("library:changed", () => load()));

  const has = (t: string) => tags.some((x) => x.toLowerCase() === t.toLowerCase());

  async function change(add: string[], remove: string[]) {
    const rm = remove.map((t) => t.toLowerCase());
    tags = [...tags.filter((t) => !rm.includes(t.toLowerCase())), ...add.filter((t) => !has(t))];
    error = null;
    try {
      await invoke("library_set_tags", { ids: [id], add, remove });
    } catch (e) {
      error = String(e);
      load();
    }
  }

  const choices = $derived.by(() => {
    const q = text.trim().toLowerCase();
    const names = [...known];
    for (const t of tags) if (!names.some((n) => n.toLowerCase() === t.toLowerCase())) names.push(t);
    return names.filter((t) => !q || t.toLowerCase().includes(q));
  });
  const typedIsNew = $derived(!!text.trim() && !choices.some((t) => t.toLowerCase() === text.trim().toLowerCase()));
  const rows = $derived<{ tag: string; add: boolean }[]>([
    ...choices.map((tag) => ({ tag, add: false })),
    ...(typedIsNew ? [{ tag: text.trim().replace(/\s+/g, " "), add: true }] : []),
  ]);
  $effect(() => {
    void text;
    active = text.trim() ? 0 : -1;
  });

  function pick(r: { tag: string; add: boolean }) {
    if (r.add || !has(r.tag)) change([r.tag], []);
    else change([], [r.tag]);
    text = "";
  }

  async function toggle() {
    open = !open;
    if (open) {
      text = "";
      error = null;
      await tick();
      input?.focus();
    }
  }
</script>

<div class="wrap">
  <button class={["flat", { on: open }]} onclick={toggle} aria-haspopup="dialog" aria-expanded={open} title={tags.length ? `Tags: ${tags.join(", ")}` : "Add tags"}>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" /><circle cx="7.5" cy="7.5" r="1.3" /></svg>
    {#if tags.length}
      <span class="chips">{#each tags as t (t)}<span class="chip">{t}</span>{/each}</span>
    {:else}
      <span class="chips">Add tags</span>
    {/if}
  </button>

  {#if open}
    <div class="scrim" role="presentation" onclick={() => (open = false)}></div>
    <div class="pop" role="dialog" aria-label="Tags">
      <div class="head">Tags for this capture</div>
      <input
        bind:this={input}
        bind:value={text}
        placeholder={known.length ? "Find or add a tag" : "Add a tag, e.g. Invoices"}
        spellcheck="false"
        autocomplete="off"
        aria-label="Tag name"
        onkeydown={(e) => {
          // Typing here mustn't pick editor tools.
          e.stopPropagation();
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const n = rows.length;
            if (n) active = e.key === "ArrowDown" ? (active + 1) % n : active <= 0 ? n - 1 : active - 1;
          } else if (e.key === "Enter") {
            e.preventDefault();
            const r = rows[active];
            if (r) pick(r);
          } else if (e.key === "Escape") {
            e.preventDefault();
            open = false;
          }
        }}
      />
      <div class="list">
        {#each rows as r, i (r.add ? "+" + r.tag : r.tag)}
          <button class={["row", { act: i === active, new: r.add }]} onclick={() => pick(r)} aria-pressed={r.add ? undefined : has(r.tag)}>
            <span class={["box", { all: !r.add && has(r.tag) }]}>{r.add ? "+" : has(r.tag) ? "✓" : ""}</span>
            <span>{r.add ? `Add “${r.tag}”` : r.tag}</span>
          </button>
        {/each}
        {#if !rows.length}<p class="empty">{keys("Type a name and press Return to add a tag.")}</p>{/if}
      </div>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
    </div>
  {/if}
</div>

<style>
  button {
    border: 0;
    padding: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  .wrap {
    position: relative;
    display: flex;
    min-width: 0;
  }
  .flat {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 24px;
    padding: 0 8px;
    border-radius: 6px;
    color: var(--text-3);
    white-space: nowrap;
  }
  .flat:hover,
  .flat.on {
    background: light-dark(rgba(0, 0, 0, 0.06), rgba(255, 255, 255, 0.08));
  }
  .flat svg {
    flex-shrink: 0;
  }
  .chips {
    display: flex;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
  }
  .chip {
    padding: 1px 7px;
    border-radius: 9px;
    background: light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.1));
    color: var(--text-2);
    font-size: 11.5px;
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 40;
  }
  .pop {
    position: absolute;
    left: 0;
    bottom: calc(100% + 8px);
    z-index: 41;
    width: 240px;
    padding: 8px;
    border-radius: 12px;
    background: light-dark(rgba(250, 250, 252, 0.98), rgba(44, 44, 47, 0.98));
    -webkit-backdrop-filter: blur(20px);
    backdrop-filter: blur(20px);
    border: 1px solid light-dark(rgba(0, 0, 0, 0.084), rgba(255, 255, 255, 0.12));
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.4);
    color: var(--text-2);
    font-size: 12.5px;
  }
  .head {
    padding: 2px 4px 6px;
    font-weight: 600;
  }
  input {
    width: 100%;
    box-sizing: border-box;
    height: 28px;
    padding: 0 8px;
    border-radius: 7px;
    border: 1px solid light-dark(rgba(0, 0, 0, 0.12), rgba(255, 255, 255, 0.14));
    background: var(--bg-raised);
    color: var(--text-2);
    font: inherit;
    outline: none;
  }
  input:focus {
    border-color: rgba(30, 140, 255, 0.8);
  }
  .list {
    max-height: 220px;
    overflow-y: auto;
    margin-top: 6px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 5px 6px;
    border-radius: 6px;
    text-align: left;
  }
  .row:hover,
  .row.act {
    background: light-dark(rgba(0, 0, 0, 0.063), rgba(255, 255, 255, 0.09));
  }
  .box {
    display: grid;
    place-items: center;
    width: 14px;
    height: 14px;
    border-radius: 4px;
    border: 1px solid light-dark(rgba(0, 0, 0, 0.25), rgba(255, 255, 255, 0.3));
    font-size: 10px;
    flex-shrink: 0;
  }
  .box.all {
    background: #1e8cff;
    border-color: #1e8cff;
    color: #fff;
  }
  .row.new .box {
    border-style: dashed;
  }
  .empty,
  .err {
    margin: 6px 4px 2px;
    color: var(--text-4);
  }
  .err {
    color: #ff453a;
  }
</style>
