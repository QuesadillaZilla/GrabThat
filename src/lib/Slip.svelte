<script lang="ts">
  // Grabbed text as a slip of paper: on the corner card, in the menu's pile and in the
  // Library. It fills whatever holds it, which has the size, the tilt and the shadow.
  // Paper in both themes, so its ink is dark in both.
  // `dense` fits more on: smaller, with long lines wrapped (the Library).
  let { text, dense = false }: { text: string; dense?: boolean } = $props();
</script>

<span class={["paper", { dense }]}><span>{text}</span></span>

<style>
  .paper {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    padding: 11px 0 0 13px;
    border-radius: inherit;
    background: light-dark(#fff, #f4f1ea);
    color: #26262a;
    font: 10.5px/15px ui-monospace, Menlo, monospace;
    text-align: left;
  }
  .paper span {
    display: block;
    height: 100%;
    overflow: hidden;
    white-space: pre;
    tab-size: 2;
    mask:
      linear-gradient(#000 70%, transparent 98%),
      linear-gradient(90deg, #000 84%, transparent 97%);
    mask-composite: intersect;
  }
  .dense {
    padding: 9px 11px 0;
    background: #f4f1ea; /* on a white tile, white paper wouldn't show */
    font-size: 9.5px;
    line-height: 13px;
  }
  .dense span {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    mask: linear-gradient(#000 82%, transparent 99%);
  }
</style>
