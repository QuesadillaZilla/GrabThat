<!-- Frame around the area a timed capture will take, shown during the countdown (PRD IC-9).
     The window is click-through and sits a few points outside the area; it is hidden before
     the capture, so it never appears in the image. -->
<div class="frame" aria-hidden="true"></div>

<style>
  :global(html[data-view="frame"]),
  :global(html[data-view="frame"] body) {
    margin: 0;
    overflow: hidden;
    background: transparent;
  }
  .frame {
    position: fixed;
    inset: 0;
    border: 2px solid var(--azure);
    border-radius: 3px;
    /* A dark hairline on both sides keeps the blue visible on any background. */
    box-shadow:
      0 0 0 1px rgba(0, 0, 0, 0.35),
      inset 0 0 0 1px rgba(0, 0, 0, 0.35);
    animation: pulse 1s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    from {
      border-color: var(--azure);
    }
    to {
      border-color: #64b5ff;
    }
  }
</style>
