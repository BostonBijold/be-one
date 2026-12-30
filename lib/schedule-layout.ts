// Pure — the Schedule page's hour-grid layout. Routines and calendar events
// share ONE column set: blocks that overlap in time sit side by side within
// their cluster, everything else gets the full width.
// See docs/features/schedule.md.

export interface TimedBlock {
  key: string;
  start: number; // minutes from local midnight of the viewed day
  end: number;
}

export interface Placed<T extends TimedBlock> {
  block: T;
  col: number;
  cols: number;
}

export function layoutBlocks<T extends TimedBlock>(blocks: T[]): Placed<T>[] {
  const sorted = [...blocks].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Placed<T>[] = [];
  let cluster: Placed<T>[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -1;

  const flush = () => {
    for (const p of cluster) p.cols = colEnds.length;
    out.push(...cluster);
    cluster = [];
    colEnds = [];
    clusterEnd = -1;
  };

  for (const block of sorted) {
    if (block.start >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= block.start);
    if (col === -1) {
      col = colEnds.length;
      colEnds.push(block.end);
    } else {
      colEnds[col] = block.end;
    }
    cluster.push({ block, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd, block.end);
  }
  flush();
  return out;
}

export function overlaps(a: TimedBlock, b: TimedBlock): boolean {
  return a.start < b.end && a.end > b.start;
}

/** Hour-aligned visible range: always covers 6 AM–9 PM, widened to fit every block. */
export function gridRange(blocks: TimedBlock[]): { start: number; end: number } {
  const starts = blocks.map((b) => b.start);
  const ends = blocks.map((b) => b.end);
  const start = Math.floor(Math.min(360, ...starts) / 60) * 60;
  const end = Math.min(24 * 60, Math.ceil(Math.max(1260, ...ends) / 60) * 60);
  return { start, end };
}
