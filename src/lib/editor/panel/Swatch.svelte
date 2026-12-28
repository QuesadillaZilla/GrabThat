<script lang="ts">
  // What a color looks like: a tile's big swatch, a small one, or a dot.
  import { getContext } from "svelte";
  import { still } from "../../motion";
  import type { Colors } from "../colors.svelte";

  let { value, mixed, open, auto = false, look = "tile" }: { value: string | null; /** Without a color it's picked by the app, not none. */ auto?: boolean; /** The selected items' colors, when they differ. */ mixed?: (string | null)[]; /** Its colors are open. */ open: boolean; look?: "tile" | "small" | "dot" | "half" } = $props();
  const colors = getContext<Colors>("colors");

  /** Stripes of the colors there are. */
  const stripes = $derived.by(() => {
    if (!mixed) return null;
    const all = [...new Set(mixed)].slice(0, 6).map((c) => c ?? "#f2f2f7");
    return `linear-gradient(90deg, ${all.map((c, i) => `${c} ${(i * 100) / all.length}% ${((i + 1) * 100) / all.length}%`).join(", ")})`;
  });
  const paint = $derived(stripes ?? (value ? `linear-gradient(${value}, ${value})` : undefined));

  /** A color from the dropper lands in it with a small bounce. */
  let sw = $state<HTMLElement>();
  let was: string | null | undefined;
  $effect(() => {
    const changed = was !== undefined && was !== value;
    was = value;
    if (!colors.landing || !(changed || open) || still()) return;
    sw?.animate([{ transform: "scale(0.4)" }, { transform: "scale(1.22)", offset: 0.55 }, { transform: "scale(1)" }], { duration: 380, easing: "ease-out" });
  });
</script>

<span bind:this={sw} class={["sw", look !== "tile" && look, { none: !auto && !mixed && value == null, auto: auto && !mixed && value == null }]} style:--paint={paint}>{#if auto && !mixed && value == null}{look === "tile" ? "Auto" : "A"}{/if}</span>

<style>
  .sw {
    flex: none;
    width: 34px;
    height: 34px;
    border-radius: 9px;
    /* A see-through color shows the checkerboard. */
    background:
      var(--paint, linear-gradient(transparent, transparent)),
      repeating-conic-gradient(#d8d8dc 0 25%, #fff 0 50%) 0 0 / 10px 10px;
    box-shadow: inset 0 0 0 1px light-dark(rgba(0, 0, 0, 0.175), rgba(255, 255, 255, 0.25));
  }
  .small {
    width: 26px;
    height: 26px;
    border-radius: 7px;
  }
  /* One of a few that overlap. */
  .half {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    outline: 2px solid light-dark(#eaeaed, #38383b);
  }
  .dot {
    width: 16px;
    height: 16px;
    border-radius: 50%;
  }
  .auto {
    display: grid;
    place-items: center;
    background: light-dark(#ffffff, #f2f2f7);
    color: #1c1c1e;
    font-size: 12px;
    font-weight: 600;
  }
  .auto.dot {
    font-size: 9px;
  }
  .none {
    background:
      linear-gradient(to top right, transparent calc(50% - 1px), #ff453a calc(50% - 1px), #ff453a calc(50% + 1px), transparent calc(50% + 1px)),
      #f2f2f7;
  }
</style>
