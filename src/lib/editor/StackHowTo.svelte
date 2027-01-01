<script lang="ts">
  // How the Stack tool works (stack.ts): opens by itself when it's first found, with confetti, and
  // again from How It Works in its settings.
  import { keys } from "../platform";
  import { still as noMotion } from "$lib/motion";
  import Confetti from "./Confetti.svelte";
  import { colorOf, GAP as LOOK, PARTY, STACK_NAME } from "./stack";

  /** `found`: it was just found. `onstart` puts it in hand. */
  let { found = false, onclose, onstart }: { found?: boolean; onclose: () => void; onstart: () => void } = $props();
  const open = (el: HTMLDialogElement) => el.showModal();

  // The picture plays over and over: a pointer draws each arrow, then clicks the gap. All of it is
  // worked out from the time, so with Reduce Motion it's the last moment, standing still.
  const LOOP = 8.6;
  const END = 7.5;
  /** The arrows: from, to, how high, label, and when it's drawn. */
  const ARROWS = [
    { from: 41, to: 339, y: 30, text: "+A", ink: "#fff", at: 0.6, till: 1.5 },
    { from: 339, to: 215, y: 84, text: "−B", ink: "#1d1d1f", at: 2.1, till: 2.8 },
    { from: 213, to: 111, y: 84, text: "−C", ink: "#fff", at: 3.3, till: 3.9 },
  ].map((a, i) => ({ ...a, color: colorOf(i + 1), way: Math.sign(a.to - a.from) }));
  const GAP = { from: 43, to: 109, y: 84, offered: 4.0, kept: 5.2 };
  const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
  const part = (t: number, from: number, till: number) => ease((t - from) / (till - from));
  /** Where the pointer is, and when. */
  const PATH = [[0, 120, 60], ...ARROWS.flatMap((a) => [[a.at, a.from, a.y], [a.till, a.to, a.y]]), [4.3, 111, 84], [5.0, 78, 88], [5.7, 78, 88], [6.4, 190, 134]];

  const still = noMotion();
  let t = $state(still ? END : 0);
  $effect(() => {
    if (still) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function go(now) {
      t = Math.max(0, (now - start) / 1000) % LOOP;
      frame = requestAnimationFrame(go);
    });
    return () => cancelAnimationFrame(frame);
  });

  const drawn = $derived(
    ARROWS.filter((a) => t > a.at).map((a) => {
      const to = a.from + (a.to - a.from) * part(t, a.at, a.till);
      return { ...a, to, long: Math.abs(to - a.from), mid: (a.from + to) / 2 - a.way * 4, tag: part(t, a.at + (a.till - a.at) * 0.45, a.till) };
    }),
  );
  const pointer = $derived.by(() => {
    const i = PATH.findLastIndex(([at]) => at <= t);
    const [p, q] = [PATH[i], PATH[i + 1] ?? PATH[i]];
    const k = q === p ? 0 : part(t, p[0], q[0]);
    return { x: p[1] + (q[1] - p[1]) * k, y: p[2] + (q[2] - p[2]) * k };
  });
  const kept = $derived(t >= GAP.kept);
  const offered = $derived(part(t, GAP.offered, GAP.offered + 0.3) * (kept ? 1 : 0.5));
  /** It all fades before it starts again. */
  const all = $derived(1 - part(t, LOOP - 0.5, LOOP - 0.15));
  /** The ring of the click that keeps the gap. */
  const ring = $derived((t - GAP.kept + 0.1) / 0.45);
</script>

<dialog
  class={{ found }}
  {@attach open}
  aria-labelledby="stack-title"
  {onclose}
  onkeydown={(e) => e.stopPropagation()}
  onclick={(e) => e.target === e.currentTarget && onclose()}
>
  <div class="card">
    <h2 id="stack-title">{found ? `You found the ${STACK_NAME} Tool!` : STACK_NAME}</h2>
    <p class="sub">Arrows that keep count while you walk the loop.</p>

    <svg viewBox="0 0 380 150" role="img" aria-label="Two parts in a housing. A is drawn right across the housing, then B and C back left across the parts. What's left is the gap, A minus B minus C.">
      <path class="housing" d="M27 56H41V112H339V56H353V126H27Z" />
      <rect class="part" x="214" y="62" width="125" height="49" rx="2" />
      <rect class="part" x="111" y="62" width="102" height="49" rx="2" />
      <path class="edge" d="M41 56V20M339 56V20" />
      <g opacity={all}>
        <g class="gap" opacity={offered} style:--gap={LOOK.color} style:--edge={LOOK.edge}>
          <path class="under" d="M{GAP.from + 3} {GAP.y}H{GAP.to - 3}" stroke-dasharray={kept ? undefined : "4 4"} />
          <path d="M{GAP.from + 3} {GAP.y}H{GAP.to - 3}" stroke-dasharray={kept ? undefined : "4 4"} />
          <path class="tip" d="M{GAP.from} {GAP.y}l9 -5.5v11zM{GAP.to} {GAP.y}l-9 -5.5v11z" />
          <rect x="60" y={GAP.y - 10} width="32" height="20" rx="5" />
          <text x="76" y={GAP.y + 4}>Gap</text>
        </g>
        {#each drawn as a (a.text)}
          <path d="M{a.from + a.way * 1.5} {a.y - 7}V{a.y + 7}" stroke={a.color} stroke-width="3" stroke-linecap="round" />
          {#if a.long > 13}
            <path d="M{a.from} {a.y}H{a.to - a.way * 9}" stroke={a.color} stroke-width="3" />
            <path d="M{a.to} {a.y}l{-a.way * 13} -7l{a.way * 3.5} 7l{-a.way * 3.5} 7z" fill={a.color} />
          {/if}
          {#if a.tag > 0}
            <g transform="translate({a.mid} {a.y}) scale({a.tag})">
              <rect x="-15" y="-11" width="30" height="22" rx="5" fill={a.color} />
              <text y="4.5" fill={a.ink}>{a.text}</text>
            </g>
          {/if}
        {/each}
        <text class="sum" x="190" y="145" opacity={part(t, GAP.kept, GAP.kept + 0.35)}>Gap = A − B − C</text>
      </g>
      {#if !still}
        {#if ring > 0 && ring < 1}<circle class="ring" cx={pointer.x} cy={pointer.y} r={4 + ring * 12} opacity={1 - ring} />{/if}
        <path class="pointer" opacity={all} transform="translate({pointer.x} {pointer.y})" d="M0 0V13.5L3.4 10.4L5.6 15.4L7.9 14.4L5.7 9.5H10.2Z" />
      {/if}
    </svg>

    <ol>
      <li><b>Start at one side of the gap</b> and drag along each size in turn, until you reach the other side. The first arrow sets the way, across or up and down, and each one lines up with the last one's tip. Right and up are +, left and down are −.</li>
      <li><b>Letters and colors go in order.</b> Move an arrow and the ones attached to it follow. Hold {keys("⌘")} to drop it on another joint. Turn one around and its sign flips. Delete one and the rest close up.</li>
      <li><b>The gap draws itself.</b> Click it to keep it, or drag it out of the way.</li>
      <li><b>Show where they meet.</b> Turn on Extension lines in the side menu. Right-click where two arrows meet to hide or show just that one.</li>
      <li><b>Work out the gap.</b> Under Math in the side menu, choose Worst, RSS or RSS². Then fill in the table there, or type each size on its label, like <span class="eg">+A 12.5 ±0.1</span>.</li>
    </ol>

    <div class="foot">
      <button class="btn" onclick={onclose}>Close</button>
      <!-- svelte-ignore a11y_autofocus -->
      <button class="btn go" autofocus onclick={onstart}>Start a Stack</button>
    </div>
  </div>
  {#if found}<Confetti colors={PARTY} />{/if}
</dialog>

<style>
  dialog {
    margin: auto;
    padding: 0;
    border: none;
    border-radius: 14px;
    background: light-dark(#fbfbfd, #2a2a2d);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
    width: 440px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 32px);
    box-shadow:
      0 0 0 0.5px light-dark(rgba(0, 0, 0, 0.14), rgba(255, 255, 255, 0.16)),
      0 18px 50px rgba(0, 0, 0, 0.32);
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
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.22);
  }
  /* Its new button in the toolbar shows: over the top bar's edge and through the shade. */
  .found {
    top: 100px;
    max-height: calc(100vh - 112px);
  }
  .found::backdrop {
    background: rgba(0, 0, 0, 0.06);
  }
  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 650;
  }
  .sub {
    margin: 3px 0 12px;
    font-size: 13px;
    color: var(--text-5);
  }
  svg {
    display: block;
    width: 100%;
    fill: none;
  }
  .housing {
    fill: light-dark(#d5d5da, #55555a);
  }
  .part {
    fill: light-dark(#ececf0, #3c3c40);
    stroke: light-dark(#c4c4ca, #626268);
  }
  .edge {
    stroke: light-dark(#b4b4ba, #6c6c72);
    stroke-dasharray: 2 3;
  }
  text {
    font-size: 13px;
    font-weight: 700;
    text-anchor: middle;
  }
  .gap path {
    stroke: var(--gap);
    stroke-width: 3.5;
  }
  .gap .under {
    stroke: var(--edge);
    stroke-width: 5.5;
  }
  .gap .tip,
  .gap rect {
    fill: var(--gap);
    stroke: var(--edge);
    stroke-width: 1;
  }
  .gap text {
    font-size: 12px;
    fill: var(--edge);
  }
  .sum {
    fill: light-dark(#3a3a3e, #d5d5da);
  }
  .ring {
    stroke: light-dark(#0a6fe0, #64b0ff);
    stroke-width: 2;
  }
  .pointer {
    fill: #111;
    stroke: #fff;
    stroke-width: 1.2;
    stroke-linejoin: round;
  }
  @media (prefers-reduced-motion: reduce) {
    .card {
      animation: none;
    }
  }
  ol {
    margin: 14px 0 0;
    padding-left: 20px;
    font-size: 13px;
    line-height: 1.45;
  }
  li + li {
    margin-top: 7px;
  }
  li::marker {
    font-weight: 600;
    color: var(--text-5);
  }
  b {
    font-weight: 600;
  }
  .eg {
    white-space: nowrap;
    font-weight: 600;
  }
  .foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 18px;
  }
  .btn {
    border: none;
    border-radius: 7px;
    padding: 6px 14px;
    font: inherit;
    font-size: 13px;
    color: var(--text);
    background: light-dark(rgba(0, 0, 0, 0.06), rgba(255, 255, 255, 0.1));
  }
  .btn:hover {
    background: light-dark(rgba(0, 0, 0, 0.1), rgba(255, 255, 255, 0.16));
  }
  .btn.go {
    background: var(--soft);
    font-weight: 600;
  }
  .btn.go:hover {
    background: light-dark(rgba(30, 140, 255, 0.44), rgba(30, 140, 255, 0.58));
  }
  .btn:focus-visible {
    outline: 2px solid light-dark(#0a6fe0, #64b0ff);
    outline-offset: 2px;
  }
</style>
