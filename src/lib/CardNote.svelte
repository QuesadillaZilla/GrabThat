<script lang="ts">
  // The corner card when it isn't a plain capture: text that was copied, no text found, a capture
  // with a problem, or none at all (PRD IC-28). What there is lies on the card like a picture on
  // the pile; where there's nothing, its spot is empty. Card.svelte has the countdown, and the
  // styles of the words and buttons.
  import CloseX from "./CloseX.svelte";
  import { CARD_POSES, poseStyle } from "./pile";
  import PilePicture from "./PilePicture.svelte";
  import Slip from "./Slip.svelte";
  import TextScan from "./TextScan.svelte";
  import type { Action, Done } from "./Card.svelte";

  let {
    info,
    thumb,
    savedAs,
    problem,
    scanning,
    scanned,
    dragging,
    busy,
    act,
    drag,
    click,
  }: {
    info: Done;
    thumb: string | null;
    /** The name of the file just saved. */
    savedAs: string | null;
    /** What went wrong with one of the buttons, or a drag. */
    problem: string | null;
    /** Copied text is still being read off its picture, for show. */
    scanning: boolean;
    /** The slip has landed. */
    scanned: () => void;
    dragging: boolean;
    busy: boolean;
    act: (a: Action) => void;
    drag: (e: PointerEvent) => void;
    click: (e: MouseEvent) => void;
  } = $props();

  /** More than this doesn't fit beside a full-size picture. */
  const LONG = 60;

  /** Nothing was captured: "failed" can be tried again, "error" was something else. */
  const nothing = $derived(info.kind === "failed" || info.kind === "error");
  const isText = $derived(info.kind === "text");
  const wrong = $derived(savedAs ? null : (problem ?? info.problem));
  const wide = $derived((wrong?.length ?? 0) > LONG);
  const title = $derived(
    savedAs ? "Saved" : info.kind === "failed" ? "Nothing grabbed" : nothing ? "That didn't work" : scanning ? "Reading" : isText ? (info.text ? "Text copied" : "No text") : "Grabbed",
  );
</script>

{#snippet icon(d: string, size = 14)}
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>
{/snippet}

<div class={["note", { wide }]}>
  {#if nothing}
    <div class="spot warn">{@render icon("M12 6v7M12 17v.01", 34)}</div>
  {:else if isText && !info.text}
    <div class="spot">{@render icon("M5 7V5h14v2M12 5v14M4 20L20 4", 30)}</div>
  {:else}
    <div class="lie">
      {#if isText}
        {#if scanning && thumb}<TextScan {info} src={thumb} />{/if}
        <!-- Its entrance is only for a scan; the class stays, or the slip would come in again. -->
        {#if thumb || !scanning}<div class={["pic", { peel: thumb }]} style={poseStyle(0, CARD_POSES)} onanimationend={scanned}><Slip text={info.text ?? ""} /></div>{/if}
      {:else}
        <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events: mouse gestures; Edit and Save do the same by button -->
        <div class={["pic", "grab", { dragging }]} style={poseStyle(0, CARD_POSES)} data-tip="Click to edit, or drag into another app or a folder" onpointerdown={drag} onclick={click}>
          {#if thumb}<PilePicture src={thumb} w={info.width} h={info.height} perPoint={info.scale} cardW={168} cardH={104} seed={info.id} alt="Capture preview" />{/if}
        </div>
        {#if info.problem && !savedAs}<span class="badge">{@render icon("M12 6v7M12 17v.01", 18)}</span>{/if}
      {/if}
    </div>
  {/if}

  <div class="words" role="status">
    <b class={{ long: nothing }}>{#if isText && info.text && !scanning && !savedAs && !wrong}{@render icon("M5 12.5l5 5L19.5 7")}{/if}{title}</b>
    {#if wrong}
      <span class="problem" data-tip={wrong}>{wrong}</span>
    {:else if savedAs}
      <span class="file" data-tip={savedAs}>{savedAs}</span>
    {:else if isText && !info.text}
      <span class="file">Nothing to read here</span>
    {:else if isText && !scanning}
      <span>{info.lines} {info.lines === 1 ? "line" : "lines"}</span><span>{info.app}</span>
    {/if}
  </div>
</div>

<button class="close" aria-label="Dismiss" data-tip="Dismiss" onclick={() => act("dismiss")}><CloseX /></button>
<div class="actions">
  {#if nothing}
    {#if info.kind === "failed"}<button class="primary" disabled={busy} onclick={() => act("again")}>{@render icon("M19 12a7 7 0 1 1-2.1-5M19 4v4h-4")}Try Again</button>{/if}
    <button onclick={() => act("dismiss")}>OK</button>
  {:else if isText}
    <button disabled={busy} onclick={() => act("copy_image")}>{@render icon("M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 16l5-5 4 4 3-3 6 6")}Copy Image Instead</button>
  {:else}
    <button class={{ primary: savedAs }} disabled={busy} onclick={() => act("edit")}>{@render icon("M4 20l4-1 11-11-3-3L5 16z")}Edit</button>
    <button class={{ primary: !savedAs }} disabled={busy} onclick={() => act("save")}>{@render icon("M12 4v11M7 10l5 5 5-5M5 20h14")}Save</button>
    <button disabled={busy} onclick={() => act("pin")}>{@render icon("M9 4h6l-1 6 3 3H7l3-3zM12 13v7")}Pin</button>
  {/if}
</div>

<style>
  /* The front of the pile at rest, as on a plain capture. */
  .lie {
    position: absolute;
    left: 28px;
    top: -27px;
    width: 168px;
    height: 104px;
    scale: 0.9;
    transform-origin: 0 0;
  }
  .wide .lie {
    left: 14px;
    top: 13px;
    scale: 0.5;
  }
  .pic {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: 12px;
    background: light-dark(#e3e4e9, #3b3b40);
    box-shadow:
      0 0 0 1px var(--rim),
      0 8px 18px light-dark(rgba(0, 0, 0, 0.22), rgba(0, 0, 0, 0.34));
  }
  .grab {
    cursor: grab;
    transition: filter 0.15s;
  }
  .grab.dragging {
    cursor: grabbing;
    filter: opacity(0.55);
  }
  .badge {
    position: absolute;
    left: -16px;
    top: -7px;
    z-index: 5;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: #ffb340;
    color: #2a1a00;
    box-shadow: 0 3px 8px rgba(0, 0, 0, 0.33);
  }
  .wide .badge {
    transform: scale(1.6);
  }
  .spot {
    position: absolute;
    left: 14px;
    top: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 160px;
    height: 68px;
    border: 1.5px dashed var(--muted);
    border-radius: 12px;
    color: var(--muted);
  }
  .spot.warn {
    border-color: var(--tangerine);
  }
  .wide .spot {
    width: 84px;
  }
  /* "Nothing grabbed" is a little too long for the room beside the close button. */
  .note:not(.wide) .words b.long {
    font-size: 12px;
  }
  .note.wide .words {
    left: 112px;
    top: 9px;
    width: 194px;
  }
  .note.wide .words b {
    max-width: none;
  }
  .note.wide .words .problem {
    -webkit-line-clamp: 4;
    line-clamp: 4;
  }
  .note .words .file {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .lie .pic {
    animation: drop 0.4s backwards;
  }
  .lie .peel {
    animation: peel 0.5s 1.4s backwards;
  }
  .badge {
    animation: pop 0.3s 0.32s backwards;
  }
  @keyframes drop {
    from {
      opacity: 0;
      transform: translate(-14px, 27px) scale(0.6);
      animation-timing-function: cubic-bezier(0.3, 1.5, 0.5, 1);
    }
  }
  /* Off the photo, which is flat, and onto the pile. */
  @keyframes peel {
    from {
      opacity: 0;
      transform: translate(-8px, 19px);
      animation-timing-function: step-end;
    }
    8% {
      opacity: 1;
      transform: translate(-8px, 19px);
      animation-timing-function: cubic-bezier(0.35, 1.3, 0.45, 1);
    }
  }
  @keyframes pop {
    from {
      opacity: 0;
      scale: 0.4;
    }
  }
</style>
