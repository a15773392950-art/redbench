// Keep the file order numeric even when a bare "4" shares a slot with "4 2".
export function groupInfoPhotos(photos) {
  const groups = new Map();
  for (const photo of photos) {
    const match = photo.type !== 'video' && photo.filename.match(/^(\d+)(?:\s+(\d+))?\.[^.]+$/);
    const slot = match ? Number(match[1]) : null;
    // Unnumbered media each get a separate cell.
    const key = slot ?? photo;
    if (!groups.has(key)) groups.set(key, { slot, photos: [] });
    groups.get(key).photos.push({ photo, order: Number(match?.[2] || 0) });
  }
  return [...groups.values()]
    .sort((a, b) => (a.slot ?? Infinity) - (b.slot ?? Infinity))
    .map(({ slot, photos }) => ({
      slot, photos: photos.sort((a, b) => a.order - b.order).map(entry => entry.photo)
    }));
}

const percent = n => Number((100 * n).toFixed(4)) + '%';

// Lay out the back photo first. Each following rectangle covers just the corner
// of its neighbour, then the whole stack scales uniformly to its column.
function stack(photos) {
  const frames = [];
  let right = 0, bottom = 0;
  for (const photo of photos.toReversed()) {
    const ratio = photo.type === 'video' ? 16 / 9 : photo.width / photo.height;
    const width = Math.sqrt(ratio), height = width / ratio;
    const previous = frames.at(-1);
    const x = previous ? right - .24 * Math.min(width, previous.width) : 0;
    const y = previous ? bottom - .32 * Math.min(height, previous.height) : 0;
    frames.push({ photo, x, y, width, height });
    right = x + width;
    bottom = y + height;
  }
  const width = photos.length > 1 ? .95 : Math.min(.94, .62 * right);
  return {
    width, height: width * bottom / right,
    frames: frames.reverse().map(({ photo, x, y, width }, i) => ({
      photo, style: `left:${percent(x / right)};top:${percent(y / bottom)};width:${percent(width / right)};z-index:${photos.length - i}`
    }))
  };
}

// Each breakpoint uses a single CSS grid row. Percentage margins are relative
// to the column width, so even lazy images have their final positions at paint.
export function infoLayout(groups) {
  const cells = groups.map(group => {
    const cell = stack(group.photos);
    return { ...cell, style: `width:${percent(cell.width)};aspect-ratio:${cell.width}/${cell.height}` };
  });
  for (const count of [4, 3, 2]) {
    const heights = Array(count).fill(0);
    for (const cell of cells) {
      const col = heights.indexOf(Math.min(...heights));
      const left = (1 - cell.width) * col / (count - 1);
      cell.style += `;--col${count}:${col + 1};--offset${count}:${percent(heights[col])} 0 0 ${percent(left)}`;
      heights[col] += cell.height + .26;
    }
  }
  return cells;
}
