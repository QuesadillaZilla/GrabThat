<script lang="ts">
  // A choice of pictures for one property, in a row of `drops`.
  import type { Choice } from "../panel/icons";
  import PictureMenu from "../panel/PictureMenu.svelte";
  import type { Ed } from "../ed.svelte";

  let { ed, label, key, options }: { ed: Ed; label: string; key: string; options: Choice[] } = $props();
</script>

<PictureMenu {label} value={ed.st.vals[key] as string} mixed={ed.st.mixed(key)} {options} onpick={(id) => ed.s.setProp(key, id)} />
