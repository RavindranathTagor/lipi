// Standalone images use the same physical limits in the editor and downloads.
// Keep the original pixel dimensions unchanged so repeated edits never distort
// the aspect ratio. A manual size overrides the imported Office point size.
const positive = value => Number.isFinite(value) && value > 0;

export function imageAspectRatio({ width, height }) {
  return positive(width) && positive(height) && positive(width / height) ? width / height : 1;
}

export function maxWidthMm(block) {
  return Math.min(85.8, 152 * imageAspectRatio(block));
}

export function hasCustomWidth(block) {
  return positive(block.widthMm);
}

export function imageWidthMm(block) {
  const max = maxWidthMm(block);
  if (hasCustomWidth(block)) return Math.min(max, block.widthMm);
  return positive(block.ptWidth) ? Math.min(max, block.ptWidth * 25.4 / 72) : max;
}
