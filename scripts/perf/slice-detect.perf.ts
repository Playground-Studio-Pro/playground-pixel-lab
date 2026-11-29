import { it } from "vitest";
import { detectSlices } from "@/engines/slice-detect";

/** Times the slice detector on a 4K pixel map of 24 screens with 1 px blended seams. See docs/development/PERFORMANCE.md. */
it("slice detector, 3840×2160, 24 screens", () => {
  const W = 3840, H = 2160;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data[i * 4 + 3] = 255;
  for (let k = 0; k < 24; k++) {
    const x0 = (k % 6) * 640, y0 = Math.floor(k / 6) * 540;
    const c = [40 + k * 9, 255 - k * 8, (k * 61) % 256];
    for (let y = y0; y < y0 + 539; y++) for (let x = x0; x < x0 + 639; x++) data.set(c, (y * W + x) * 4);
  }
  const times: number[] = [];
  let found = 0;
  for (let run = 0; run < 7; run++) {
    const start = performance.now();
    found = detectSlices({ width: W, height: H, data }).rects.length;
    times.push(performance.now() - start);
  }
  console.log(`slice detector 3840×2160: ${found} screens, median ${times.sort((a, b) => a - b)[3].toFixed(0)} ms of 7 runs`);
});
