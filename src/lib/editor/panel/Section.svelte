<script module lang="ts">
  const KEY = "grabthat.sections";
  function read(): string[] {
    try {
      const d: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      return Array.isArray(d) ? d.filter((v) => typeof v === "string") : [];
    } catch {
      return [];
    }
  }
  /** The sections that aren't as they start: folded up, or for a `closed` one, opened. By id, and
   *  kept, so they stay the way you left them. */
  let flipped = $state.raw(read());
</script>

<script lang="ts">
  // A part of the side panel, under its heading. With an `id` it folds up to the heading.
  import { tick, type Snippet } from "svelte";
  import Caret from "./Caret.svelte";
  import HeadIcon, { type HeadIconName } from "./HeadIcon.svelte";
  import type { Tool } from "../doc";

  let {
    id,
    icon,
    tool,
    title,
    says,
    closed = false,
    action,
    children,
  }: {
    id?: string;
    icon?: HeadIconName;
    tool?: Tool;
    title: string;
    /** A few words at the right. */
    says?: string;
    /** Folded up until you open it. */
    closed?: boolean;
    action?: Snippet;
    children: Snippet;
  } = $props();
  const open = $derived(!id || flipped.includes(id) === closed);

  let el = $state<HTMLElement>();
  async function flip() {
    flipped = flipped.includes(id!) ? flipped.filter((f) => f !== id) : [...flipped, id!];
    localStorage.setItem(KEY, JSON.stringify(flipped));
    await tick();
    if (open) el?.scrollIntoView({ block: "nearest" });
  }
</script>

<section bind:this={el}>
  <div class="head">
    <h2>
      {#if id}
        <button aria-expanded={open} onclick={flip}><HeadIcon name={icon} {tool} />{title}<Caret to={open ? "down" : "right"} /></button>
      {:else}
        <HeadIcon name={icon} {tool} />{title}
      {/if}
    </h2>
    {#if says}<small>{says}</small>{/if}
    {@render action?.()}
  </div>
  {#if open}<div class="menu">{@render children()}</div>{/if}
</section>

<style>
  .head {
    display: flex;
    align-items: center;
    height: 28px;
    margin-bottom: 2px;
    padding: 0 0 0 4px;
  }
  /* The whole heading can be clicked, not only its arrow. */
  button {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    height: 28px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: none;
    font: inherit;
    letter-spacing: inherit;
    text-transform: inherit;
    color: inherit;
    text-align: left;
    white-space: nowrap;
    cursor: default;
  }
  button :global(svg:first-child) {
    margin-right: 0;
  }
  button:hover {
    color: var(--text-3);
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
  }
  small {
    margin-right: 2px;
    font-size: 12px;
    color: var(--text-4);
    white-space: nowrap;
  }
</style>
