<script lang="ts">
  // The GrabThat wordmark: Nunito Black, spaced by hand. It's artwork, not type, so no font is
  // needed; the picture is a mask, so it takes the surrounding text color in light and dark.
  // Keep it at least 96 px wide (capitals 16 px tall). Smaller than that, use the name in the
  // system font beside the glyph, as TitleStrip does.
  import wordmark from "$lib/assets/wordmark.png";

  let { width = 144 }: { width?: number } = $props();
</script>

<span role="img" aria-label="GrabThat" style:width="{width}px" style:-webkit-mask-image="url({wordmark})" style:mask-image="url({wordmark})"></span>

<style>
  span {
    display: block;
    flex: none;
    aspect-ratio: 6;
    background: currentColor;
    -webkit-mask-size: 100% 100%;
    mask-size: 100% 100%;
    pointer-events: none;
  }
</style>
