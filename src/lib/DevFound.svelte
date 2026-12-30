<script lang="ts">
  // Said once the Dev menu has been found (dev.ts), with confetti.
  import Confetti from "./editor/Confetti.svelte";
  import { CONFETTI } from "./devIcon";
  import { CLICKS } from "./dev";

  let { onclose }: { onclose: () => void } = $props();
  const open = (el: HTMLDialogElement) => el.showModal();
</script>

<dialog {@attach open} aria-labelledby="dev-title" {onclose} onkeydown={(e) => e.stopPropagation()} onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="card">
    <h2 id="dev-title">You found the Dev Menu!</h2>
    <p class="sub">{CLICKS} clicks on one icon. That's dedication.</p>
    <div class="term" aria-hidden="true">
      <p><i>›</i> <span class="typed">click icon --times {CLICKS}</span></p>
      <p class="out">Dev menu unlocked</p>
    </div>
    <p>It has its own page in Settings now, with animations to play again and the folders GrabThat keeps its files in. You can hide it there too.</p>
    <!-- svelte-ignore a11y_autofocus -->
    <div class="foot"><button autofocus onclick={onclose}>Look Around</button></div>
  </div>
  <Confetti colors={CONFETTI} y={0.42} />
</dialog>

<style>
  dialog {
    margin: auto;
    padding: 0;
    border: none;
    border-radius: 14px;
    background: light-dark(#fbfbfd, #2a2a2d);
    color: var(--text);
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
    width: 380px;
    max-width: calc(100vw - 32px);
    box-shadow:
      0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.14), rgba(255, 255, 255, 0.16)),
      0 18px 50px rgba(0, 0, 0, 0.32);
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.1);
  }
  .card {
    padding: 20px 22px 18px;
    animation: open 0.16s ease-out;
  }
  @keyframes open {
    from {
      opacity: 0;
      transform: scale(0.96);
    }
  }
  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 650;
  }
  p {
    margin: 0;
  }
  .sub {
    margin: 3px 0 14px;
    color: var(--text-5);
  }
  .term {
    margin-bottom: 14px;
    padding: 12px 14px;
    border-radius: 10px;
    background: #1c1c1f;
    color: #f2f2f7;
    font: 12px/1.7 ui-monospace, "SF Mono", Menlo, monospace;
  }
  .term i {
    font-style: normal;
    color: #1e8cff;
  }
  .typed {
    display: inline-block;
    vertical-align: bottom;
    overflow: hidden;
    white-space: nowrap;
    animation: type 0.9s steps(21) 0.35s backwards;
  }
  @keyframes type {
    from {
      max-width: 0;
    }
    to {
      max-width: 21ch;
    }
  }
  .out {
    color: #30d158;
    animation: say 0.1s linear 1.45s backwards;
  }
  @keyframes say {
    from {
      opacity: 0;
    }
  }
  .foot {
    display: flex;
    justify-content: flex-end;
    margin-top: 18px;
  }
  button {
    border: none;
    border-radius: 7px;
    padding: 6px 14px;
    font: inherit;
    font-weight: 600;
    color: var(--text);
    background: var(--soft);
  }
  button:hover {
    background: light-dark(rgba(30, 140, 255, 0.44), rgba(30, 140, 255, 0.58));
  }
  button:focus-visible {
    outline: 2px solid var(--azure);
    outline-offset: 2px;
  }
</style>
