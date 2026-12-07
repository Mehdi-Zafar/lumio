export type GridFit = { columns: number; rows: number; tileWidth: number; tileHeight: number };

/**
 * Chooses the column count that gives the largest tiles of the given aspect ratio inside a
 * width × height container. Works from phone portrait to ultrawide.
 */
export function fitGrid(count: number, width: number, height: number, gap = 16, aspect = 16 / 9): GridFit {
  if (count <= 0 || width <= 0 || height <= 0) {
    return { columns: 1, rows: 1, tileWidth: Math.max(width, 0), tileHeight: Math.max(height, 0) };
  }
  let best: GridFit = { columns: 1, rows: count, tileWidth: 0, tileHeight: 0 };
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    const cellWidth = (width - gap * (columns - 1)) / columns;
    const cellHeight = (height - gap * (rows - 1)) / rows;
    if (cellWidth <= 0 || cellHeight <= 0) {
      continue;
    }
    // Largest tile of `aspect` that fits in the cell.
    const tileWidth = Math.min(cellWidth, cellHeight * aspect);
    const tileHeight = tileWidth / aspect;
    if (tileWidth * tileHeight > best.tileWidth * best.tileHeight) {
      best = { columns, rows, tileWidth, tileHeight };
    }
  }
  return best;
}
