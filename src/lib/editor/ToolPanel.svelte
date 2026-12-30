<script module lang="ts">
  import type { Component } from "svelte";
  import type { Ed } from "./ed.svelte";
  import type { StyledTool } from "./styles";
  import AreaProps from "./props/AreaProps.svelte";
  import BlurProps from "./props/BlurProps.svelte";
  import CalloutProps from "./props/CalloutProps.svelte";
  import FillProps from "./props/FillProps.svelte";
  import HighlighterProps from "./props/HighlighterProps.svelte";
  import LineProps from "./props/LineProps.svelte";
  import MagnifyProps from "./props/MagnifyProps.svelte";
  import PenProps from "./props/PenProps.svelte";
  import ShapeProps from "./props/ShapeProps.svelte";
  import SpotlightProps from "./props/SpotlightProps.svelte";
  import StackProps from "./props/StackProps.svelte";
  import StampProps from "./props/StampProps.svelte";
  import StepProps from "./props/StepProps.svelte";
  import TextProps from "./props/TextProps.svelte";

  /** Each tool's settings. With a `part` they're only those, for the small menu (SlimPanel). */
  export const PROPS: Record<StyledTool, Component<{ ed: Ed; part?: string }>> = {
    arrow: LineProps,
    stack: StackProps,
    line: LineProps,
    shape: ShapeProps,
    text: TextProps,
    callout: CalloutProps,
    step: StepProps,
    stamp: StampProps,
    pen: PenProps,
    highlighter: HighlighterProps,
    blur: BlurProps,
    spotlight: SpotlightProps,
    area: AreaProps,
    fill: FillProps,
    magnify: MagnifyProps,
  };
</script>

<script lang="ts">
  // The side panel's first tab: Quick Styles and settings for the tool or the selection, and
  // what Crop, Cut Out and Move do. What you do to an item is in its right-click menu (itemMenu.ts).
  import { keys } from "../platform";
  import CropPanel from "./CropPanel.svelte";
  import CutPanel from "./CutPanel.svelte";
  import FlatPanel from "./FlatPanel.svelte";
  import LineUp from "./LineUp.svelte";
  import Section from "./panel/Section.svelte";
  import SwitchLine from "./props/SwitchLine.svelte";
  import QuickStyles from "./QuickStyles.svelte";
  import SaveStyle from "./SaveStyle.svelte";
  import Shared from "./Shared.svelte";
  import { STACK_NAME } from "./stack";
  import { QUICK } from "./styles";
  import { toolLabel } from "./tools";
  import WordsPanel from "./WordsPanel.svelte";

  let { ed }: { ed: Ed } = $props();
  const st = $derived(ed.st);
  const t = $derived(st.panelTool);
  /** The tool whose Quick Styles show, if it has any. */
  const quickTool = $derived(t && QUICK[t].length ? t : null);
  const Props = $derived(t ? PROPS[t] : null);
  /** What the settings are for. */
  const name = $derived(t === "area" && st.selected ? (st.selected.type === "picture" ? "Picture" : "Piece") : t === "stack" ? STACK_NAME : t ? toolLabel(t) : "");
  /** Whether they're for what's selected, or for the next one drawn. */
  const NEXT: Partial<Record<StyledTool, string>> = { stack: "arrow", pen: "pen line", magnify: "magnifier" };
  const says = $derived(!t ? undefined : st.many ? `${st.picked.length} selected` : st.selected ? "Selected" : t === "area" ? undefined : `Next ${NEXT[t] ?? toolLabel(t).toLowerCase()}`);
</script>

{#snippet save()}{#if quickTool}<SaveStyle {ed} t={quickTool} />{/if}{/snippet}

{#if st.many}<Section icon="lineup" title="Line up {st.picked.length} items"><LineUp {ed} /></Section>{/if}
{#if quickTool}<Section id="quick" icon="styles" title="Looks" action={save}><QuickStyles {ed} t={quickTool} /></Section>{/if}

{#if t && Props}
  <Section tool={t} title={name} {says}><Props {ed} /></Section>
  {#if t === "stack"}<Section id="stackarrows" tool="arrow" title="Arrows" says={st.mixed("width") ? "Mixed" : `${Math.round((st.vals.width as number) * 10) / 10} pt`} closed><Props {ed} part="arrows" /></Section>{/if}
{:else if st.many}
  <Section icon="shared" title="What they share"><Shared {ed} /></Section>
{:else if st.tool === "crop"}
  <Section tool="crop" title="Crop"><CropPanel {ed} /></Section>
{:else if st.tool === "cut"}
  <CutPanel {ed} />
{:else if st.tool === "words"}
  <Section icon="words" title="Selected words"><WordsPanel {ed} /></Section>
{:else}
  <Section tool="select" title="Move">
    <SwitchLine label="Snapping" title={keys("Blue guides line up with other items, pink ones with the picture's edges and middle. Hold ⌘ while you draw or drag to place something freely.")} on={st.snap} onflip={() => (st.snap = !st.snap)} />
    <p class="note">{keys("Click an item to change it here. ⇧-click, or drag a box, for several. Right-click an item for more.")}</p>
  </Section>
{/if}
{#if st.selected || st.tool === "select"}<FlatPanel {ed} />{/if}
