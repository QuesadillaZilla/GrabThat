<script lang="ts">
  // One burst of confetti over the whole window, from both sides of a point near the top.
  // It never takes a click, and there's none with Reduce Motion on.
  import { still } from "$lib/motion";

  let { colors, y = 0.3 }: { colors: string[]; y?: number } = $props();
  let done = $state(still());

  function burst(el: HTMLCanvasElement) {
    const [W, H] = [innerWidth, innerHeight];
    const k = devicePixelRatio;
    el.width = W * k;
    el.height = H * k;
    const c = el.getContext("2d")!;
    const r = (from: number, to: number) => from + Math.random() * (to - from);
    const bits = Array.from({ length: 130 }, (_, i) => {
      const side = i % 2 ? 1 : -1;
      const up = r(0.9, 1.45); // steep, towards the middle
      const v = r(420, 980);
      return { x: W / 2 - side * Math.min(W * 0.36, 250), y: H * y, vx: side * Math.cos(up) * v * 0.9 - side * r(0, 320), vy: -Math.sin(up) * v, w: r(5, 9), h: r(8, 14), turn: r(0, 7), spin: r(-9, 9), flip: r(0, 7), flips: r(6, 13), wait: r(0, 0.12), color: colors[i % colors.length] };
    });
    const LAST = 3.2;
    let [t, was, frame] = [0, performance.now(), 0];
    const draw = (now: number) => {
      const dt = Math.min(0.04, (now - was) / 1000);
      was = now;
      t += dt;
      c.setTransform(k, 0, 0, k, 0, 0);
      c.clearRect(0, 0, W, H);
      c.globalAlpha = Math.min(1, (LAST - t) / 0.7);
      for (const b of bits) {
        if (t < b.wait) continue;
        // Light: the air slows it, and it flutters down.
        b.vx *= 1 - 1.5 * dt;
        b.vy += (900 - 3 * Math.max(0, b.vy)) * dt - Math.min(0, b.vy) * 1.1 * dt;
        b.x += (b.vx + Math.sin(t * 5 + b.flip) * 28) * dt;
        b.y += b.vy * dt;
        c.save();
        c.translate(b.x, b.y);
        c.rotate(b.turn + b.spin * t);
        c.scale(1, Math.cos(b.flip + b.flips * t));
        c.fillStyle = b.color;
        c.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        c.restore();
      }
      if (t < LAST) frame = requestAnimationFrame(draw);
      else done = true;
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }
</script>

{#if !done}<canvas {@attach burst} aria-hidden="true"></canvas>{/if}

<style>
  canvas {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100vh;
    pointer-events: none;
  }
</style>
