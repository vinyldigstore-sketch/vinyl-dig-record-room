export const FRONT_FACING_ALBUM_CAPACITY = 24;

export type ShelfPlacement = {
  position: [number, number, number];
  scale: number;
  kind: 'cover' | 'spine';
  halfWidth: number;
  overflow?: boolean;
};

type ShelfRow = {
  y: number;
  minX: number;
  maxX: number;
  singleX: number;
};

const DESKTOP_ROWS: readonly ShelfRow[] = [
  { y: 4.22, minX: -3.575, maxX: 3.295, singleX: -0.14 },
  { y: 3.3, minX: -3.575, maxX: 3.295, singleX: -0.14 },
  { y: 2.38, minX: -3.575, maxX: 3.295, singleX: -0.14 },
  { y: 1.46, minX: -3.575, maxX: 3.295, singleX: -0.14 },
  { y: 0.54, minX: -3.575, maxX: 3.295, singleX: -0.14 },
];

const MOBILE_ROWS: readonly ShelfRow[] = [
  { y: 4.22, minX: -3.575, maxX: 3.295, singleX: -0.14 },
  { y: 3.3, minX: -3.575, maxX: 3.295, singleX: -0.14 },
  { y: 2.38, minX: -3.575, maxX: 3.295, singleX: -0.14 },
  { y: 1.46, minX: -3.575, maxX: 3.295, singleX: -0.14 },
  { y: 0.54, minX: -3.575, maxX: 3.295, singleX: -0.14 },
];

const JACKET_WIDTH = 0.72;
const JACKET_GAP_RATIO = 0.16;
const SPINE_WIDTH = 0.11;
const MIN_SPINE_WIDTH = 0.045;
const SPINE_GAP = 0.025;
const SPINE_SHELF_OFFSET = 0.21;

function getRowCounts(count: number, rowCount: number): number[] {
  const base = Math.floor(count / rowCount);
  const remainder = count % rowCount;
  // Row indices increase from top to bottom, so assign extras from the bottom upward.
  return Array.from({ length: rowCount }, (_, index) =>
    base + (index >= rowCount - remainder && remainder > 0 ? 1 : 0),
  );
}

function getFreeIntervals(minX: number, maxX: number, placements: ShelfPlacement[]): [number, number][] {
  const blocked = placements
    .map(({ position, halfWidth }) => [position[0] - halfWidth - SPINE_GAP, position[0] + halfWidth + SPINE_GAP] as [number, number])
    .filter(([left, right]) => right > minX && left < maxX)
    .sort((a, b) => a[0] - b[0]);
  const intervals: [number, number][] = [];
  let cursor = minX;
  for (const [left, right] of blocked) {
    if (left > cursor) intervals.push([cursor, Math.min(left, maxX)]);
    cursor = Math.max(cursor, right);
  }
  if (cursor < maxX) intervals.push([cursor, maxX]);
  return intervals.filter(([left, right]) => right - left >= MIN_SPINE_WIDTH);
}

function getSpineWidth(intervals: [number, number][], count: number): number {
  const available = intervals.reduce((sum, [left, right]) => sum + right - left, 0);
  let width = Math.min(SPINE_WIDTH, (available - SPINE_GAP * Math.max(0, count - intervals.length)) / count);
  width = Math.max(MIN_SPINE_WIDTH, width);
  while (width > MIN_SPINE_WIDTH) {
    const capacity = intervals.reduce(
      (sum, [left, right]) => sum + Math.max(0, Math.floor((right - left + SPINE_GAP) / (width + SPINE_GAP))),
      0,
    );
    if (capacity >= count) break;
    width = Math.max(MIN_SPINE_WIDTH, width - 0.005);
  }
  return width;
}

export function getShelfPlacements(albumCount: number, viewportWidth: number): ShelfPlacement[] {
  const count = Number.isFinite(albumCount) ? Math.max(0, Math.floor(albumCount)) : 0;
  if (count === 0) return [];

  const mobile = viewportWidth < 640;
  const allRows = mobile ? MOBILE_ROWS : DESKTOP_ROWS;
  // Shelf tiers are counted from the bottom: leave the lowest tier empty.
  const rows = allRows.slice(0, -1);
  const baseScale = mobile ? 0.62 : 0.76;
  const coverCount = Math.min(count, FRONT_FACING_ALBUM_CAPACITY);
  const rowCounts = getRowCounts(coverCount, rows.length);
  const placements: ShelfPlacement[] = [];

  rows.forEach((row, rowIndex) => {
    const rowCount = rowCounts[rowIndex];
    if (rowCount === 0) return;

    const cellWidth = (row.maxX - row.minX) / rowCount;
    const scale = Math.min(
      baseScale,
      (cellWidth * (1 - JACKET_GAP_RATIO)) / JACKET_WIDTH,
    );

    for (let columnIndex = 0; columnIndex < rowCount; columnIndex += 1) {
      const x = rowCount === 1
        ? row.singleX
        : row.minX + (cellWidth * (columnIndex + 0.5));
      placements.push({
        position: [x, row.y, -1.61],
        scale,
        kind: 'cover',
        // The cubby is the widest object occupying this cell, so reserve its
        // footprint when finding gaps for overflow spines.
        halfWidth: Math.min(1.35 * scale, 1.04, cellWidth * 0.92) / 2,
      });
    }
  });

  const spineCount = count - coverCount;
  if (spineCount === 0) return placements;

  const secondFromBottomRow = rows[rows.length - 1];
  const secondFromBottomCovers = placements.filter(
    (placement) => placement.position[1] === secondFromBottomRow.y,
  );
  const intervals = getFreeIntervals(
    secondFromBottomRow.minX,
    secondFromBottomRow.maxX,
    secondFromBottomCovers,
  );
  const spineWidth = getSpineWidth(intervals, spineCount);
  const spineY = secondFromBottomRow.y - SPINE_SHELF_OFFSET;
  let placedSpines = 0;

  for (const [left, right] of intervals) {
    const capacity = Math.max(0, Math.floor((right - left + SPINE_GAP) / (spineWidth + SPINE_GAP)));
    for (let index = 0; index < capacity && placedSpines < spineCount; index += 1) {
      const x = left + spineWidth / 2 + index * (spineWidth + SPINE_GAP);
      placements.push({
        position: [x, spineY, -1.76],
        scale: 1,
        kind: 'spine',
        halfWidth: spineWidth / 2,
      });
      placedSpines += 1;
    }
  }

  // Keep every album represented when the shelf's physical free gaps are exhausted.
  // Overflow is flagged for diagnostics if the shelf's physical gaps are exhausted.
  const overflowCount = spineCount - placedSpines;
  if (overflowCount > 0) {
    const rightmostCover = Math.max(
      ...secondFromBottomCovers.map(({ position, halfWidth }) => position[0] + halfWidth),
    );
    const firstX = Math.max(secondFromBottomRow.maxX, rightmostCover) + SPINE_GAP + spineWidth / 2;
    for (let index = 0; index < overflowCount; index += 1) {
      placements.push({
        position: [firstX + index * (spineWidth + SPINE_GAP), spineY, -1.76],
        scale: 1,
        kind: 'spine',
        halfWidth: spineWidth / 2,
        overflow: true,
      });
    }
    console.warn(`Record shelf overflow: ${overflowCount} spine${overflowCount === 1 ? '' : 's'} exceed the ${mobile ? 'mobile' : 'desktop'} second-from-bottom shelf bounds.`);
  }

  return placements;
}
