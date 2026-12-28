<script lang="ts">
  // Smart redact in the Blur panel: find sensitive text, tick what to hide, hide it.
  import { keys } from "../platform";
  import { applyRedact, clearRedact, KIND_LABEL, scanRedact } from "./redactScan.svelte";
  import type { Ed } from "./ed.svelte";

  let { ed }: { ed: Ed } = $props();
  const redact = $derived(ed.st.redact);
  const scan = () => scanRedact(ed);
  const clear = () => clearRedact(ed);
</script>

  {#if redact.busy}
    <p class="note">Reading the text…</p>
  {:else if redact.error}
    <p class="note err">{redact.error}</p>
    <button class="btn" onclick={scan}>Try again</button>
  {:else if redact.items === null}
    <button class="btn" onclick={scan} title={keys("Emails, phone numbers, cards, IP addresses and keys  ⇧⌘R")}>Find sensitive info</button>
  {:else if redact.items.length === 0}
    <p class="note">Nothing sensitive found. Blur anything else by dragging over it.</p>
    <button class="btn" onclick={clear}>Done</button>
  {:else}
    <ul class="found">
      {#each redact.items as f, i (i)}
        <li>
          <label>
            <input type="checkbox" bind:checked={f.on} onchange={() => ed.scene.renderUi()} />
            <span class="kind">{KIND_LABEL[f.kind]}</span>
            <span class="ftext" title={f.text}>{f.text}</span>
            {#if f.covered}<span class="small">hidden</span>{/if}
          </label>
        </li>
      {/each}
    </ul>
    <div class="pair">
      <button class="btn primary" disabled={!redact.items.some((f) => f.on)} onclick={() => applyRedact(ed)}>
        Hide {redact.items.filter((f) => f.on).length} selected
      </button>
      <button class="btn" onclick={clear}>Cancel</button>
    </div>
    <p class="note">Check the image too: text the app can't read (handwriting, tiny print) isn't found.</p>
  {/if}

<style>
  .note.err {
    color: light-dark(#d70015, #ff6961);
  }
  .found {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 220px;
    overflow-y: auto;
  }
  .found label {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 4px 2px;
    min-width: 0;
    cursor: pointer;
  }
  .found .kind {
    flex-shrink: 0;
    font-size: 10px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 99px;
    background: rgba(255, 69, 58, 0.2);
    color: light-dark(#c4161c, #ff9f99);
  }
  .found .ftext {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: light-dark(#3a3a3c, #d1d1d6);
  }
  .found .small {
    font-size: 10px;
    color: var(--text-5);
  }
  .btn.primary {
    background: var(--soft);
    color: var(--text);
  }
  .btn.primary:disabled {
    opacity: 0.4;
  }
</style>
