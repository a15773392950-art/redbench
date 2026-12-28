// Store positions as fractions of the gallery width. The build knows the
// original image dimensions, so no client script or image load is needed.
const scales = [.9, .85, .95, .78];

export function masonry(works, columns) {
  const gutter = columns === 3 ? .01 : .02;
  const gap = columns === 3 ? .065 : .1;
  const span = 1 / columns - gutter;
  const lanes = Array.from({length: columns}, () => ({ bottom: 0 }));
  return works.map(({ cover }, index) => {
    const lane = lanes.reduce((a, b) => a.bottom <= b.bottom ? a : b);
    const i = lanes.indexOf(lane);
    const top = lane.bottom;
    const ratio = cover.width / cover.height;
    const prev = lanes[i - 1];
    const next = lanes[i + 1];

    // A square of side "size" and a cover of width size * sqrt(ratio)
    // have equal area. Vary that area gently, even for identical formats.
    const size = span * scales[index % scales.length];
    const preferred = size * Math.sqrt(ratio);

    // Center in the lane and limit how much a wide cover can borrow.
    const min = prev?.bottom > top ? prev.right + gutter : gutter / 2;
    const max = next?.bottom > top ? next.left - gutter : 1 - gutter / 2;
    const width = Math.min(preferred, span * 1.08, max - min);
    const center = (i + .5) / columns;
    const left = Math.max(min, Math.min(max - width, center - width / 2));
    Object.assign(lane, { left, right: left + width, bottom: top + width / ratio + gap });
    return { left, top, width };
  });
}

const percentage = n => Number((100 * n).toFixed(4));

export function workLayout(works) {
  // On phones each image occupies 94% of a row with 2.8vw margins on both sides.
  const mobileWidth = percentage((1 - 2 * .028) * .94);
  return masonry(works, 3).map(({ left, top, width }) => ({
    style: `--w3:${percentage(width)}%;--m3:${percentage(top)}% 0 0 ${percentage(left)}%`,
    sizes: `(max-width: 768px) ${mobileWidth}vw, (pointer: coarse) and (max-height: 540px) ${mobileWidth}vw, ${percentage(width * .99)}vw`
  }));
}
