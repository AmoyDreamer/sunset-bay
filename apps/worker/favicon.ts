// Draw the inline 44-unit sunset from the game head as a 32-bit Windows icon.
// A single 32px bitmap also gives the 1-bit transparency mask a four-byte stride.
let cached: Uint8Array<ArrayBuffer> | undefined;

export function favicon() {
  if (cached) return cached;
  const side = 32;
  const directory = 6 + 16;
  const pixels = directory + 40;
  const mask = pixels + side * side * 4;
  const bytes = new Uint8Array(mask + side * 4);
  const view = new DataView(bytes.buffer);
  view.setUint16(2, 1, true); // icon
  view.setUint16(4, 1, true); // one image
  bytes[6] = bytes[7] = side;
  view.setUint16(10, 1, true);
  view.setUint16(12, 32, true);
  view.setUint32(14, bytes.length - directory, true);
  view.setUint32(18, directory, true);
  view.setUint32(directory, 40, true); // BITMAPINFOHEADER
  view.setUint32(directory + 4, side, true);
  view.setUint32(directory + 8, side * 2, true);
  view.setUint16(directory + 12, 1, true);
  view.setUint16(directory + 14, 32, true);
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const x = ((col + 0.5) * 44) / side - 22;
      const y = 22 - ((row + 0.5) * 44) / side;
      if (Math.hypot(Math.max(0, Math.abs(x) - 12), Math.max(0, Math.abs(y) - 12)) > 10) {
        const index = mask + 4 * row + (col >> 3);
        bytes[index] = bytes[index]! | (128 >> (col & 7));
        continue;
      }
      const stripe = y >= -1 && y <= 13 && (y + 1) % 4 < 2;
      const sun = x * x + y * y <= 17 * 17 && !stripe;
      view.setUint32(pixels + (row * side + col) * 4, sun ? 0xffffae59 : 0xff1a1931, true);
    }
  }
  cached = bytes;
  return bytes;
}
