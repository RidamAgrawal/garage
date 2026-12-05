const url = (n: number, hx: number, hy: number, fallback: string) =>
  `url("assets/UI Elements/Cursors/Cursor_0${n}.png") ${hx} ${hy}, ${fallback}`;

// The hotspot is the pixel that counts as the click point. CALIBRATE hx/hy to your art.
export const CURSORS = {
  arrow: url(1, 22, 17, "auto"),
  hand: url(2, 22, 17, "pointer"),
  no: url(3, 16, 16, "not-allowed"),
};
