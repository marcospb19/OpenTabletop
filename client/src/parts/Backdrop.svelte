<script lang="ts">
  // The quilted cloth behind a page, in place of its plain felt.
  import { backdrop } from "../lib/backdrop";

  /** What the lamp hangs over; the middle of the window without one. */
  let { under = null }: { under?: Element | null } = $props();

  const draw = (canvas: HTMLCanvasElement) => backdrop(canvas, () => under);
</script>

<canvas aria-hidden="true" {@attach draw}></canvas>

<style>
  canvas {
    position: fixed;
    inset: 0;
    z-index: -1;
    width: 100%;
    height: 100%;
  }
</style>
