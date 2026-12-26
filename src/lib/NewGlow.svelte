<script lang="ts">
  // The tangerine glow round a capture that's just arrived, on the corner card and in the menu's
  // pile ("D, breath", docs/MENU-AND-CARD-SPEC.md). It starts tight against the edge, then
  // spreads out and thins until it's gone. Goes inside the picture's card, over it.
  let { wait, over }: { /** Seconds before it starts. */ wait: number; over?: () => void } = $props();
</script>

<span style:animation-delay="{wait}s" aria-hidden="true" onanimationend={over}></span>

<style>
  /* Its own layer, so drawing the spread doesn't redraw the picture. */
  span {
    position: absolute;
    inset: 0;
    border-radius: 12px;
    opacity: 0;
    will-change: opacity;
    pointer-events: none;
    animation: breath 1.5s linear;
  }
  @keyframes breath {
    0% {
      opacity: 0;
      box-shadow:
        0 0 0 1px rgba(236, 94, 23, 0.4),
        0 0 3px 0 rgba(236, 94, 23, 0.32);
    }
    12.6% {
      opacity: 1;
    }
    30.4% {
      opacity: 0.9;
      box-shadow:
        0 0 0 1px rgba(236, 94, 23, 0.25),
        0 0 9px 2px rgba(236, 94, 23, 0.27);
      animation-timing-function: ease-out;
    }
    100% {
      opacity: 0;
      box-shadow:
        0 0 0 1px rgba(236, 94, 23, 0),
        0 0 18px 7px rgba(236, 94, 23, 0.08);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    span {
      animation: none;
    }
  }
</style>
