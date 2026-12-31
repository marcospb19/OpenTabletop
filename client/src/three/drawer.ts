// A worker that draws table tops' squares, which would stop the page for as long
// as each takes: asked for one by name, it sends back its pixels, given away rather than copied.

import { draw } from "./drawings";

onmessage = ({ data: key }: MessageEvent<string>) => {
  const square = draw(key);
  postMessage(square, { transfer: [square.colors.buffer, square.normals.buffer] });
};
